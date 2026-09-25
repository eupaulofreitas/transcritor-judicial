# ADR-0005: Execução Assíncrona de Processamento Pesado via Cloud Run Jobs e Lease Distribuído

## Status
Aceito (Projetado e Implementado no Marco 3B)

## Contexto
O pipeline de transcrição judicial processa arquivos de áudio e vídeo de audiências que podem ter duração de 1 a 4 horas. No Marco 3A, a orquestração do pipeline pesado (download de mídia do Cloud Storage, extração e conversão FFmpeg preservando integridade espectral e espacial, segmentação em chunks de até 25 minutos, transcrição sequencial no modelo canônico `gemini-3.5-transcribe`, recomposição cronológica e persistência de subcoleções no Firestore) foi integrada e validada.

Contudo, na arquitetura monolítica síncrona HTTP anterior, o endpoint `/tasks/transcribe` mantinha a conexão aberta com o Cloud Tasks durante todo o processamento. Essa abordagem apresentava limitações críticas:
1. **Limite Estrito do Cloud Tasks**: O Google Cloud Tasks impõe um timeout máximo absoluto de 30 minutos (1.800 segundos) para requisições HTTP (`dispatchDeadline`). Para audiências que demandam mais de 30 minutos de processamento, a tarefa sofre timeout de infraestrutura gerando retentativas espúrias e trabalho duplicado.
2. **Ciclo de Vida do Cloud Run Services**: Cloud Run Services foi desenhado para atender requisições HTTP e possui timeout padrão de 5 minutos (máximo de 60 minutos), além de alocação de CPU atrelada à concorrência de requisições.

## Decisão de Arquitetura

### 1. Separação de Papéis: Dispatcher HTTP vs Runner de Cloud Run Job
- **Dispatcher HTTP (`/tasks/transcribe`)**: Atua estritamente como um despachante leve e seguro.
  1. Autentica a requisição (OIDC token do Cloud Tasks).
  2. Valida o payload (`transcriptionId`, `userId`, `jobType`).
  3. Verifica a integridade e propriedade do job no Firestore.
  4. Checa idempotência: se `completed` ou com lease ativo (`processing`), responde HTTP 200 imediatamente sem acionar o job.
  5. Dispara assincronamente a execução do Cloud Run Job via SDK oficial (`@google-cloud/run` v2).
  6. Responde HTTP 200 rápido para o Cloud Tasks, liberando a fila em milissegundos.
- **Job Runner (`src/worker/job.ts` / `src/worker/job-runner.ts`)**: Executa o processamento pesado até a conclusão como um container de lote (batch/job), sem abrir porta nem escutar servidor HTTP.

### 2. Passagem Segura de Parâmetros e Overrides
- Ao acionar `runJob`, o Dispatcher transmite exclusivamente identificadores mínimos e sanitizados via container overrides (`args` e `env`):
  - `--transcriptionId` / `TRANSCRIPTION_ID`
  - `--userId` / `USER_ID`
  - `--ownerId` / `OWNER_ID`
- **Regra de Segurança Estrita**: Nenhum segredo, URI de Storage, URL assinada, API key ou conteúdo de áudio/texto trafega nos overrides. O Job carrega o documento canônico autenticado a partir do Firestore e valida as permissões e metadados.

### 3. Responsabilidade de Retentativas (Retry Ownership)
- **Retry do Cloud Tasks**:
  - Falhas na comunicação com a API do Cloud Run ao disparar o job (erros 500, 503, indisponibilidade temporária de rede) retornam status HTTP não-2xx, fazendo o Cloud Tasks retentar o disparo com backoff exponencial.
  - Erros terminais (JSON inválido, job não encontrado, usuário não proprietário) retornam HTTP 200 com status `failed` (ACK) para encerrar a tarefa no Cloud Tasks e evitar retries inúteis.
- **Retry do Cloud Run Job**:
  - Uma vez disparado com sucesso, o ciclo de vida do workload pertence ao Cloud Run Job.
  - **Sucesso ou Erro Terminal**: O Job encerra com **exit code 0**. Em erro terminal (mídia sem áudio, corrompida, parâmetros inválidos), o status `failed` é persistido no Firestore e o processo sai com código 0 para desarmar retentativas inúteis de container.
  - **Erro Transitório** (Gemini 5xx, rate limit 429, Firestore indisponível): O erro é registrado, o lease de processamento da tentativa atual é liberado de forma limpa e o processo encerra com **exit code 1** (não-zero), permitindo que a infraestrutura nativa do Cloud Run Job execute imediatamente o próximo retry sem aguardar a expiração do TTL.

### 4. Lease Distribuído, Idempotência e Concorrência
Para evitar concorrência e custos redundantes de IA:
- Criou-se a porta `TranscriptionLeasePort` implementada atomicamente via `Firestore.runTransaction` (`FirestoreTranscriptionLeaseAdapter`) e in-memory para testes (`InMemoryTranscriptionLeaseAdapter`).
- O lease grava no documento da transcrição:
  ```json
  "processingLease": {
    "ownerId": "job-exec-uuid-token",
    "acquiredAt": "Timestamp",
    "expiresAt": "Timestamp"
  }
  ```
- **Garantia Contra Duplicidade**:
  - O lease evita **DUPLICIDADE DE PROCESSAMENTO** (nenhuma chamada concorrente a Gemini ou FFmpeg para o mesmo `transcriptionId`), e **NÃO** necessariamente a criação de execuções no Cloud Run.
  - Caso o Cloud Tasks reenvie a task antes da primeira aquisição e duas execuções sejam instanciadas no Cloud Run, ambas competem atomicamente pelo lease: apenas a primeira adquire o lease e processa; a segunda detecta o lease ativo de outro worker, emite log estruturado e encerra com exit code 0 sem processar.
- **Heartbeat Seguro (`LeaseHeartbeat`)**: Enquanto o container processa, um timer renova periodicamente o lease (a cada 2 minutos, estendendo por 15 minutos). O heartbeat é cancelado no bloco `finally` garantindo ausência de timers órfãos.
- **Liberação e Recuperação de Falhas**:
  - Ao concluir com sucesso (`completed`), falha terminal (`failed`) ou encerramento por erro transitório para retry, o worker titular libera explicitamente o lease.
  - Se o container sofrer crash inesperado (OOM, SIGKILL pelo host sem execução do `finally`), a expiração do TTL (15 minutos) permite que a próxima execução de retry recupere o job sem deixá-lo travado eternamente.
  - O `ownerId` garante que uma tentativa antiga recuperada tardiamente de um freeze jamais consiga remover o lease adquirido por uma nova tentativa.

### 5. Configuração Operacional e Menor Privilégio IAM
- **Cloud Run Job Timeout**:
  - *Limites Oficiais Google Cloud*: Timeout padrão = 10 minutos (600s); timeout máximo configurável = 168 horas (7 dias).
  - *Recomendação Operacional Inicial*: **4 horas** (14.400 segundos). Cobre a maioria dos fluxos de audiências sem atingir o teto genérico de 168h, funcionando como limite operacional inicial sujeito a monitoramento e ajuste em produção (não devendo ser assumido como garantia prévia para audiências excepcionais de 5+ horas).
- **Max Retries Recomendado**: **2 retries** (`maxRetries = 2`). Reduz o risco de reprocessamentos sucessivos em caso de inconsistência de dados, protegendo o orçamento de chamadas ao Gemini.
- **Princípio de Menor Privilégio IAM (runJob com Overrides)**:
  - `roles/run.invoker`: Contém `run.jobs.run`, mas **NÃO contém `run.jobs.runWithOverrides`**. É insuficiente para disparos parametrizados via container overrides.
  - `roles/run.jobsExecutorWithOverrides`: Contém explicitamente `run.jobs.run` e `run.jobs.runWithOverrides`.
  - *Recomendação Obrigatória*: Conceder `roles/run.jobsExecutorWithOverrides` à Service Account do Dispatcher vinculada restritivamente ao recurso do Cloud Run Job (`projects/{project}/locations/{location}/jobs/{jobName}`). Não conceder `roles/run.developer` nem papéis amplos de projeto em produção.
- **Estratégia de Build e Execução do Job**:
  - O artefato JS determinístico é gerado via build dedicado:
    `npm run build:worker` (`esbuild src/worker/job.ts --bundle --platform=node --target=node20 --packages=external --outfile=dist/worker/job.js`).
  - O comando executável do contêiner de Cloud Run Job é:
    `node dist/worker/job.js`
  - Reutiliza a mesma imagem Docker e ambiente de produção sem depender de interpretação TypeScript em runtime.

## Consequências
- **Positivas**:
  - Resolução definitiva do limite de 30 minutos do Cloud Tasks.
  - Respostas HTTP ultrarrápidas (< 50ms) no endpoint `/tasks/transcribe`.
  - Separação clara entre camada de enfileiramento (Tasks) e execução de lote (Cloud Run Jobs).
  - Idempotência distribuída robusta via transações no Firestore.
  - O mesmo repositório e imagem Docker suportam tanto o app/web worker quanto o job executável (`node dist/worker/job.js`).
- **Atenção**:
  - O provisionamento real do recurso Cloud Run Job e a concessão de IAM (`roles/run.jobsExecutorWithOverrides`) deverão ser aplicados em marcos futuros de infraestrutura antes da ativação em produção.

# ADR-0004: Infraestrutura Firebase/GCP, Autenticação, Armazenamento Privado e Fila Assíncrona

## Status
**Aprovado** (Fase F0.2 — Fundação de Nuvem)

## Contexto
A plataforma **Legal Transcriber Google** (`legal-transcriber-google`) necessita de infraestrutura de nuvem segura, escalável e compatível com sigilo probatório e exigências da LGPD.

O processamento de arquivos de áudio/vídeo jurídicos demanda:
1. Identificação inequívoca de autoria e isolamento estrito multi-tenant (dados de um advogado/escritório nunca podem ser acessados por outro).
2. Armazenamento canônico seguro de mídias de até 2 GB sem trafegar arquivos pesados desnecessariamente pelo backend web.
3. Desacoplamento entre a API web (Next.js) e o processamento assíncrono intensivo (futuro worker de transcrição com Gemini e FFmpeg).
4. Práticas modernas de segurança em nuvem (Application Default Credentials / Managed Identities em vez de arquivos JSON de service account persistentes).

## Decisão

Adotamos a seguinte arquitetura de infraestrutura Google Cloud & Firebase:

### 1. Autenticação e Autorização Desacopladas
- **Identificação**: Provida pelo **Firebase Authentication** (Google Sign-In e E-mail/Senha). O frontend adquire o Firebase ID Token criptograficamente assinado.
- **Autorização Server-Side**: O backend privilegia a validação via Firebase Admin SDK (`authenticateRequest`).
  - O `uid` é obtido exclusivamente do token decodificado;
  - Nenhuma rota privada confia em `userId` enviado pelo cliente em URLs ou corpos de requisição;
  - Toda operação exige estritamente `authenticated uid === resource.userId`.

### 2. Persistência de Dados no Cloud Firestore
- Modelagem desacoplada do domínio em `FirestoreTranscriptionRepository`:
  - Coleção raiz: `transcriptions/{jobId}`, contendo obrigatoriamente `userId`.
  - Subcoleções para granularidade probatória:
    - `transcriptions/{jobId}/speakers` (catálogo de falantes neutros).
    - `transcriptions/{jobId}/blocks` (segmentos de transcrição com timestamps).
    - `transcriptions/{jobId}/analyses` (resumos e análises futuras).
  - Regras de segurança versionadas (`firestore.rules`) com política *deny-by-default* e isolamento estrito de proprietário.

### 3. Armazenamento Privado no Google Cloud Storage (GCS)
- **Bucket Privado**: Mídias nunca são públicas nem possuem URLs permanentes.
- **Estrutura de Objetos**:
  $$\text{users/}\{uid\}\text{/transcriptions/}\{transcriptionId\}\text{/original/}\{randomUUID\}.\{ext\}$$
- **Upload Direto via Signed URLs V4**:
  - Duração efêmera de 15 minutos;
  - O navegador envia a mídia diretamente ao bucket sem sobrecarregar a memória do servidor Next.js;
  - O nome original do arquivo é preservado unicamente em metadados (`x-goog-meta-original-name`).
- **Verificação Pós-Upload**: O backend inspeciona o objeto físico no GCS (existência real, tamanho <= 2 GB e MIME type autorizado) antes de permitir que o status avance para `uploaded`.

### 4. Fila Assíncrona via Google Cloud Tasks
- Desacoplamento entre ingestão e processamento pesado.
- **Carga Mínima de Identificadores**: A tarefa carrega apenas `{ transcriptionId, userId, jobType, version }`. **É estritamente proibido trafegar mídia binária ou base64 pela fila.**
- **Idempotência**: O nome da tarefa é determinístico (`projects/.../tasks/transcribe-${transcriptionId}`), garantindo descarte natural de duplicidades pelo Cloud Tasks.
- **Worker Privado com OIDC**: O endpoint de destino futuro (Cloud Run Worker) será totalmente privado (sem invocação não autenticada), acionado via tokens OIDC assinados pela Service Account designada.

### 5. Credenciais e Identidade Gerenciada
- Não é permitida a persistência de arquivos JSON de service account no repositório ou imagens de contêiner.
- Em ambientes Google Cloud (Cloud Run), utiliza-se **Application Default Credentials (ADC)** ou **Workload Identity**.

### 6. Firebase App Check (Planejamento de Hardening)
- O enforcement não é ativado na F0.2.
- A arquitetura está preparada para integração com **Firebase App Check** backed por **reCAPTCHA Enterprise** para proteção contra abusos e bots em ambiente de produção.

## Consequências
### Positivas:
- **Segurança Probatória**: Mídias estritamente isoladas e privadas.
- **Escalabilidade**: O tráfego de grandes mídias não passa pelo servidor da aplicação web.
- **Zero Secrets no Código**: Utilização de ADC e variáveis públicas apenas para configuração client-side.
- **Resiliência e Idempotência**: Cloud Tasks garante entrega garantida sem duplicações acidentais.

### Considerações:
- Exige provisionamento prévio de bucket GCS privado e fila Cloud Tasks no projeto Google Cloud antes do deployment em produção.

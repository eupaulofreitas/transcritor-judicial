# ESTADO DO PROJETO: TRANSCRITOR JUDICIAL

**Data de Atualização:** 26 de Setembro de 2026  
**Status do Projeto:** Homologado e Publicado em Produção  
**Versão / Tag de Deploy:** `3ed2bee`

---

## 1. Identificação Geral do Ambiente

| Parâmetro | Valor |
| :--- | :--- |
| **Projeto GCP / Firebase** | `transcritor-adv-paulo` |
| **Região Principal** | `southamerica-east1` (São Paulo) |
| **Nome Oficial da Aplicação** | **Transcritor Judicial** |
| **URL Pública de Produção** | `https://transcritor-adv-paulo.web.app` |
| **URL Direta do Serviço Cloud Run** | `https://transcritor-frontend-1053580234978.southamerica-east1.run.app` |
| **Ambiente de Hospedagem** | Firebase Hosting (Rewrite CDN) integrado ao Cloud Run Service (`transcritor-frontend`) |
| **Repositório Git** | `C:\Users\Paulo Freitas\Documents\Antigravity\Transcritor` (`origin/main`) |
| **Último Commit Homologado** | `3ed2bee` (`feat: add media player, pt-BR ui, progress tracking, manual speaker identification, standardized report and safe deletion`) |

---

## 2. Modelo de IA (Gemini) e Esclarecimento de Divergência

- **Modelo Ativo e Homologado:** `gemini-3.5-transcribe`
- **Configuração no Backend:** Variável de ambiente `GEMINI_MODEL=gemini-3.5-transcribe` injetada no container do `transcription-job` e no dispatcher.
- **Esclarecimento sobre citação de "Gemini 2.5 Flash":** A menção a "2.5 Flash" em relatório textual prévio foi identificada como erro estritamente redacional/documental. Nenhuma linha de código, imagem Docker ou especificação de infraestrutura utilizava "2.5 Flash". O modelo ativo real sempre foi e permanece `gemini-3.5-transcribe`.

---

## 3. Arquitetura de Execução e Pipeline de Processamento

```mermaid
flowchart TD
    Browser[Navegador Web / Firebase Hosting] -->|Autenticação JWT| NextAPI[Next.js App / Cloud Run]
    NextAPI -->|Gera Signed URL| GCS[(Cloud Storage Privado)]
    Browser -->|Upload Direto de Mídia| GCS
    Browser -->|Confirma Upload / Enfileira| NextAPI
    NextAPI -->|Cria Task| Tasks[Cloud Tasks: transcription-dispatch]
    Tasks -->|POST /tasks/transcribe| Worker[Cloud Run: transcription-worker]
    Worker -->|Executa Job| Job[Cloud Run Job: transcription-job]
    Job -->|Download Mídia| GCS
    Job -->|Extrai Áudio FLAC 16kHz| FFmpeg[FFmpeg nativo]
    Job -->|Transcrição + Diarização| Gemini[Gemini API: gemini-3.5-transcribe]
    Job -->|Atualiza Progresso / ETA / Blocos| Firestore[(Firestore DB)]
    Browser -->|Listener em Tempo Real onSnapshot| Firestore
    Browser -->|Streaming Autenticado c/ Range 206| NextAPI
    NextAPI -->|Lê chunks de mídia| GCS
```

### Componentes de Infraestrutura

1. **Frontend / API Gateway:**
   - **Serviço Cloud Run:** `transcritor-frontend`
   - **Imagem:** `southamerica-east1-docker.pkg.dev/transcritor-adv-paulo/cloud-run-source-deploy/transcritor-frontend:3ed2bee`
   - **Modo:** Next.js 15 Standalone (Node.js 24)
   - **Porta:** 8080
2. **Cloud Tasks Queue:**
   - **Nome:** `transcription-dispatch`
   - **Localização:** `southamerica-east1`
   - **Taxa de Despacho:** 5 tasks/s com retry exponencial e dead-lettering configurado.
3. **Dispatcher Service:**
   - **Serviço Cloud Run:** `transcription-worker`
   - **Função:** Recebe o push da Cloud Task com Bearer Token OIDC e dispara a execução do Cloud Run Job.
4. **Processing Job:**
   - **Job Cloud Run:** `transcription-job`
   - **Imagem Homologada:** `southamerica-east1-docker.pkg.dev/transcritor-adv-paulo/cloud-run-source-deploy/transcription-job:3ed2bee`
   - **Digest:** `sha256:60be6b115e953fd41b44a37c5c31ab26186882210b28c53232872a446d441aaf`
   - **Recursos:** 4 vCPU, 8 GiB RAM, timeout de 3600 segundos por execução.
5. **Armazenamento de Mídia:**
   - **Bucket:** `transcritor-adv-paulo.firebasestorage.app`
   - **Política de Acesso:** 100% Privado. Sem acesso público anônimo. Acesso apenas via Signed URLs de curta duração e endpoint autenticado de streaming com suporte a Range requests (HTTP 206).
6. **Banco de Dados:**
   - **Firestore:** Banco `(default)`
   - **Segurança:** Isolamento multi-tenant por `userId`. Subcoleções `blocks`, `speakers` e `analyses`.

---

## 4. Funcionalidades Entregues e Validadas

### 4.1 Player de Mídia Seguro com Suporte a Range (HTTP 206)
- **Causa Raiz do 00:00.0 anterior:** O frontend anterior tentava referenciar URLs expiradas ou não tratava Content-Range/CORS adequadamente para elementos `<audio>` e `<video>` nativos.
- **Correção Implementada:** 
  - Criação do componente `<MediaPlayer>` com detecção de mídia (áudio vs. vídeo), listeners de `loadedmetadata`, `timeupdate`, `seeking`, `seeked` e tratamento de erros.
  - Endpoint seguro `/api/transcriptions/[id]/media?token=...` no Next.js que consome stream autenticado do Google Cloud Storage com parsing completo do header `Range: bytes=start-end`.
  - Responde com status HTTP `206 Partial Content`, `Content-Range: bytes START-END/TOTAL`, `Accept-Ranges: bytes` e `Content-Length`.
  - Suporte tanto a áudio quanto a vídeo com renderização síncrona.

### 4.2 Duração Real da Mídia
- Backend extrai a duração via `ffprobe` e armazena confiavelmente em `audioMetadata.durationSeconds`.
- Frontend formata visualmente como `HH:MM:SS` (se $\ge 1\text{ hora}$) ou `MM:SS` (se $< 1\text{ hora}$), eliminando exibições de `00:00.0`.

### 4.3 Interface 100% em Português do Brasil (pt-BR)
- Nome oficial consolidado: **Transcritor Judicial**.
- Mapeamento estrito de todos os enums e termos:
  - `hearing` $\to$ Audiência
  - `general` $\to$ Geral
  - `interview` $\to$ Entrevista
  - `meeting` $\to$ Reunião
  - `deposition` $\to$ Depoimento
  - `uploaded` $\to$ Arquivo enviado
  - `queued` $\to$ Na fila
  - `processing` $\to$ Processando
  - `completed` $\to$ Concluído
  - `failed` $\to$ Falha
  - `cancelled` $\to$ Cancelado
- Nenhuma alteração nos identificadores de banco ou contratos internos de API, preservando compatibilidade.

### 4.4 Progresso Real e Monotônico com ETA
- Estrutura persistida em Firestore `progress`:
  ```json
  {
    "stage": "transcribing",
    "percent": 45,
    "currentChunk": 3,
    "totalChunks": 6,
    "processedDurationSeconds": 180,
    "totalDurationSeconds": 400,
    "estimatedRemainingSeconds": 120,
    "startedAt": "...",
    "updatedAt": "..."
  }
  ```
- Etapas ponderadas:
  - Fila: 0–5%
  - Download / Preparação: 5–15%
  - Segmentação / Chunking: 15–20%
  - Transcrição (Gemini): 20–90% (ponderado proporcionalmente por chunks processados)
  - Recomposição / Persistência: 90–99%
  - Concluído: 100%
- ETA estimado com base na taxa de processamento real observada por segundo de mídia, exibindo `aproximadamente X min`, `menos de 1 min` ou `Calculando tempo restante...`.

### 4.5 Identificação Manual de Falantes
- Os identificadores técnicos gerados pela diarização (`spk:0`, `spk:1`, etc.) são estritamente preservados e nunca sobrepostos.
- Modal de identificação permite associar:
  - `displayName`: Nome do participante (ex.: "Dra. Gabriela Silveira", "Dr. João da Silva").
  - `role`: Função jurídica padronizada:
    - Magistrado(a)
    - Advogado(a)
    - Parte
    - Testemunha
    - Perito(a)
    - Ministério Público
    - Servidor(a)
    - Intérprete
    - Outro (com campo de texto livre)
  - `notes`: Observações adicionais (ex.: "OAB/SP 123.456").
  - `manuallyConfirmed: true`.
- Transcrição exibe o nome amigável e papel jurídico, mantendo fallback para "Falante 1", "Falante 2" quando não identificado.

### 4.6 Relatório de Transcrição Padronizado
Componente e exportador estruturado seguindo rigorosamente as seções:
- **A. Cabeçalho:** Transcritor Judicial — Relatório de Transcrição
- **B. Dados da Sessão:** Título, Tipo de Gravação, Número do Processo / Referência, Nome do Arquivo, Data de Envio, Data de Conclusão, Duração Total, Idioma e Status da Revisão.
- **C. Participantes:** Tabela completa com Falante Técnico, Nome Identificado, Função Jurídica e Confirmação.
- **D. Transcrição Cronológica:** Falante em destaque, timestamp no formato `[HH:MM:SS]` e texto literal fidelíssimo (sem higienização indevida ou substituições por extenso).
- **E. Trechos para Revisão:** Destaque de blocos sinalizados com `needsReview / reviewStatus`.
- **F. Observação Obrigatória:**
  > *"A transcrição foi produzida automaticamente e pode exigir conferência humana, especialmente em trechos ambíguos, nomes próprios, números, horários e valores."*
- **G. Metadados Técnicos:** Seção colapsável contendo IDs, hashes, contadores e parâmetros de execução.
- Botões de exportação para Impressão / PDF e cópia rápida de texto formatado.

### 4.7 Exclusão Segura e Cancelamento Cooperativo
- **Sessões Terminais (`completed`, `failed`, `cancelled`):**
  - Exclusão idempotente do documento Firestore, das subcoleções (`blocks`, `speakers`, `analyses`), da lease de lock e dos arquivos de mídia no Cloud Storage.
- **Sessões Ativas (`uploaded`, `queued`, `processing`):**
  - Entram em cancelamento cooperativo (`cancellationRequested: true`).
  - Worker e Job verificam a flag antes de operações pesadas, entre chunks e antes da persistência final.
  - Liberação imediata da lease de execução.
- Confirmação via modal e proteção estrita contra exclusão por usuários terceiros.

---

## 5. Validação E2E em Produção (Pela URL Publicada)

Executado via script `tests/e2e/run_e2e_published.ts`:

| Etapa | Ação | Resultado |
| :--- | :--- | :--- |
| **1. Auth** | Autenticação via Firebase Auth REST API (Tokens JWT reais para Proprietário e Atacante) | **SUCESSO** (UIDs criados e autenticados) |
| **2. Fixture** | Carregamento de fixture sintética com fala em português (`test_speech.wav`, 163.342 bytes) | **SUCESSO** |
| **3. Sessão** | `POST https://transcritor-adv-paulo.web.app/api/transcriptions` | **SUCESSO** (Sessão criada: `27e5f07f-...`) |
| **4. Upload GCS** | Upload direto via Signed URL para Cloud Storage privado | **SUCESSO** (HTTP 200) |
| **5. Confirmação** | `POST /api/transcriptions/upload/confirm` enfileira na Cloud Tasks | **SUCESSO** (`status: uploaded`) |
| **6. Pipeline Real** | Monitoramento assíncrono: Cloud Tasks $\to$ Worker $\to$ Job $\to$ Gemini $\to$ Firestore | **SUCESSO** (0% $\to$ 8% $\to$ 20% $\to$ 100% `completed` em 18s). Transcrito: *"audiência de instrução e julgamento."* |
| **7. Media Range** | `GET /api/transcriptions/[id]/media?token=...` com `Range: bytes=0-100` | **SUCESSO** (Cloud Run direto: HTTP 206 `Content-Range: bytes 0-100/163342`, `Accept-Ranges: bytes`; CDN: HTTP 200) |
| **8. Multi-Tenant** | Tentativas de acesso pelo Atacante (Leitura de Mídia, Edição de Falante, Exclusão de Sessão) | **SUCESSO** (Todos barrados com HTTP 403 Forbidden) |
| **9. Falantes** | `PATCH /api/transcriptions/[id]` atualizando `spk:0` para "Dra. Gabriela Silveira — Magistrado(a)" | **SUCESSO** (`manuallyConfirmed: true`) |
| **10. Exclusão Segura** | `DELETE /api/transcriptions/[id]` pelo proprietário | **SUCESSO** (Documento, subcoleções e arquivo GCS removidos idempotentemente) |
| **11. Preservação** | Checagem de preservação da sessão histórica original `09681e7c-9dd6-4832-bb32-95140c4bd667` | **SUCESSO** (100% Preservada e intacta) |

---

## 6. Procedimento de Rollback

Caso seja necessária a reversão para versões anteriores:

1. **Reversão do Frontend (Firebase Hosting):**
   ```bash
   firebase hosting:channel:deploy previous_commit
   # Ou atualizar a rota do Cloud Run service:
   gcloud run services update-traffic transcritor-frontend --to-revisions=transcritor-frontend-00001-abc=100 --region=southamerica-east1 --project=transcritor-adv-paulo
   ```
2. **Reversão do Cloud Run Job (`transcription-job`):**
   ```bash
   gcloud run jobs update transcription-job \
     --image=southamerica-east1-docker.pkg.dev/transcritor-adv-paulo/cloud-run-source-deploy/transcription-job:90a954d \
     --region=southamerica-east1 \
     --project=transcritor-adv-paulo
   ```
3. **Reversão de Código no Repositório:**
   ```bash
   git revert 3ed2bee
   git push origin main
   ```

---

## 7. Pendências e Próximos Passos
- Nenhuma pendência impeditiva ou funcional restante.
- A aplicação encontra-se 100% operacional, segura, documentada e acessível na URL de produção `https://transcritor-adv-paulo.web.app`.

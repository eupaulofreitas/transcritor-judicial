# Pipeline de Ingestão e Processamento de Mídia: Legal Transcriber

## 1. Visão Geral do Fluxo de Ingestão Resumível (F0.2)

```
[Cliente Web (Browser)]
       │
       │ 1. POST /api/transcriptions/upload/request (ID Token + Metadados Declarados)
       ▼
[Backend Next.js API]
       │
       │ 2. Autentica ID Token do Firebase e valida uid/recurso
       │ 3. Valida MIME, Tamanho (padrão 1 GB, máx 2 GB) e cria Job ('uploading')
       │ 4. Inicia Resumable Upload Session no GCS via backend (ADC/Service Account)
       │ 5. Retorna uploadUrl (session URI efêmera) ao cliente
       ▼
[Google Cloud Storage (Canônico & Bucket Privado)]
       ▲
       │ 6. Browser transmite mídia diretamente via PUT com progresso e capacidade de retomada
       │
[Cliente Web (Browser)]
       │
       │ 7. POST /api/transcriptions/upload/confirm (transcriptionId)
       ▼
[Backend Next.js API]
       │
       │ 8. Valida estritamente authenticatedUid === transcription.userId
       │ 9. Inspeciona objeto físico real no GCS (existência, tamanho físico e MIME real)
       │ 10. Atualiza status para 'uploaded'
       │ 11. Enfileira tarefa idempotente no Google Cloud Tasks (payload mínimo, sem mídia)
       ▼
[Google Cloud Tasks (Fila Assíncrona)]
       │
       │ 12. Disparo assíncrono idempotente via OIDC
       ▼
[Worker Privado Cloud Run] (Fases Futuras: FFmpeg & Gemini 3.5 Transcribe)
```

---

## 2. Regras de Ingestão e Armazenamento da V1

### 2.1 Upload Resumível do Google Cloud Storage
- **Não utilização de PUT Signed URL simples para arquivos pesados**: Arquivos de áudio e vídeo em ambiente jurídico alcançam centenas de megabytes ou gigabytes. Signed URLs simples de única tentativa falham em redes instáveis.
- **Sessão Resumível**: O backend autenticado inicia a sessão resumível no Cloud Storage (`createResumableUpload`) e retorna a URI da sessão ao cliente.
- **Transmissão Direta**: O cliente web envia os bytes diretamente ao Google Cloud Storage, reportando progresso contínuo e permitindo retentativa em caso de oscilação de conexão.
- **Bucket Privado**: O bucket permanece estritamente privado (`allUsers` não possui qualquer permissão).
- **CORS para Upload Web Direto**: O bucket deve ser configurado com o arquivo `cors.json` do repositório:
  ```bash
  gcloud storage buckets update gs://<GCS_AUDIO_BUCKET> --cors-file=cors.json
  ```
  O arquivo `cors.json` autoriza métodos `GET, PUT, POST, HEAD, OPTIONS` e expõe cabeçalhos de controle de sessão (`Location, Range, X-Goog-Resumable`, etc.).

### 2.2 Autorização e Segurança em Camadas
- **Desacoplamento de Firebase Storage Rules**: A autorização obrigatória ocorre no backend antes da geração da sessão resumível:
  `Firebase Authentication` → `Backend valida ID Token` → `Backend autoriza uid/recurso` → `Backend inicia sessão de upload`.
- **storage.rules Deny-by-Default**: Todas as operações client-side via Firebase Storage SDK permanecem bloqueadas (`allow read, write: if false;`). Não há acesso genérico direto do cliente ao bucket via SDK nesta fase.
- **firestore.rules Deny-by-Default**: Como todas as operações de transcrição passam pela API server-side do Next.js utilizando Firebase Admin SDK com Application Default Credentials (ADC), o acesso client-side às coleções de domínio é negado por padrão.
- **Validação Server-side Obrigatória**: O backend valida imperativamente:
  `authenticatedUid === transcription.userId`.

### 2.3 Restrições e Limites Centralizados
- **Arquivo Único por Sessão**: Cada `TranscriptionJob` corresponde a uma mídia canônica.
- **Tamanho Máximo V1**: Configurado inicialmente como **1 GB** (`MAX_UPLOAD_SIZE_MB=1024`), sendo configurável por ambiente e com arquitetura dimensionada para suportar até 2 GB.
- **Mídias Aceitas**: Formatos de áudio (`audio/mpeg`, `audio/wav`, `audio/aac`, `audio/m4a`, `audio/ogg`, `audio/webm`, `audio/flac`) e vídeo (`video/mp4`, `video/quicktime`, `video/webm`, `video/x-matroska`, etc.).
- **Allowlist Explícita**: A extensão do arquivo isoladamente nunca valida a mídia; apenas tipos MIME homologados são aceitos.
- **Estrutura de Paths Segura**:
  $$\text{users/}\{uid\}\text{/transcriptions/}\{transcriptionId\}\text{/original/}\{uuid\}.\{ext\}$$
  O nome original informado pelo usuário nunca integra o path de armazenamento, sendo mantido exclusivamente como metadado do objeto (`x-goog-meta-original-name`).

### 2.4 Verificação Física Pós-Upload
Antes de o pipeline avançar para `uploaded`, o backend invoca `verifyUploadedObject` no storage:
1. O arquivo deve existir fisicamente no bucket privado;
2. O tamanho real retornado pelo Cloud Storage não pode exceder o limite configurado (`MAX_UPLOAD_SIZE_MB`, padrão 1024 MB);
3. O `Content-Type` real verificado no Cloud Storage não pode divergir da allowlist autorizada.

---

## 3. Contrato da Fila Assíncrona (Google Cloud Tasks)
- **Identificadores Mínimos**: A mensagem da tarefa transporta exclusivamente:
  ```json
  {
    "transcriptionId": "uuid-da-sessao",
    "userId": "uid-do-usuario",
    "jobType": "hearing",
    "version": "1.0"
  }
  ```
- **Proibição Estrita de Mídia**: Dados binários ou codificados em base64 **nunca** trafegam pela fila.
- **Idempotência**: O nome da tarefa no Cloud Tasks é determinístico (`projects/.../tasks/transcribe-${transcriptionId}`). Se o Cloud Tasks retornar erro `ALREADY_EXISTS` (código 6 do gRPC/GCP), o adapter trata a operação como já enfileirada com sucesso idempotente. Outros erros são propagados.
- **Segurança de Execução**: Destino acionado via requisição HTTP autenticada por token OIDC da Service Account do invocador.

---

## 4. Planejamento das Fases Futuras (F0.3+)
- **FFmpeg Seguro**: Extração de áudio mono 16kHz e segmentação temporal em blocos de até 28 minutos.
- **Gemini 3.5 Transcribe**: Transcrição fonética *verbatim* e diarização de múltiplos falantes neutros.
- **Stitching da Timeline Global**: Recomposição temporal precisa de segmentos e palavras.

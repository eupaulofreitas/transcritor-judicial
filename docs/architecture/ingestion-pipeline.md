# Pipeline de Ingestão e Processamento de Mídia: Legal Transcriber

## 1. Visão Geral do Fluxo de Ingestão (F0.2)

```
[Cliente Web (Browser)]
       │
       │ 1. POST /api/transcriptions/upload/request (ID Token + Metadados Declarados)
       ▼
[Backend Next.js API]
       │
       │ 2. Valida MIME, Tamanho (máx 2 GB) e cria Job ('uploading')
       │ 3. Gera Signed URL V4 efêmera (15 min) com caminho aleatório isolado
       ▼
[Google Cloud Storage (Canônico & Privado)]
       ▲
       │ 4. Browser envia mídia diretamente via PUT (Upload com Barra de Progresso)
       │
[Cliente Web (Browser)]
       │
       │ 5. POST /api/transcriptions/upload/confirm (transcriptionId)
       ▼
[Backend Next.js API]
       │
       │ 6. Inspeciona objeto físico no GCS (existência real, MIME e tamanho)
       │ 7. Atualiza status para 'uploaded'
       │ 8. Enfileira tarefa no Google Cloud Tasks (payload mínimo, sem mídia)
       ▼
[Google Cloud Tasks (Fila Assíncrona)]
       │
       │ 9. Disparo assíncrono idempotente via OIDC
       ▼
[Worker Privado Cloud Run] (Fase Futura: FFmpeg & Gemini 3.5 Transcribe)
```

---

## 2. Regras de Ingestão da V1

### 2.1 Restrições e Limites Centralizados
- **Arquivo Único por Sessão**: Cada `TranscriptionJob` corresponde a uma mídia canônica.
- **Tamanho Máximo Inicial**: 2 GB (2048 MB), configurável via variável de ambiente `MAX_UPLOAD_SIZE_MB` sem alteração de código.
- **Mídias Aceitas**: Formatos de áudio (`audio/mpeg`, `audio/wav`, `audio/aac`, `audio/m4a`, `audio/ogg`, `audio/webm`, `audio/flac`) e vídeo (`video/mp4`, `video/quicktime`, `video/webm`, `video/x-matroska`, etc.).
- **Allowlist Explícita**: A extensão do arquivo isoladamente nunca valida a mídia; apenas tipos MIME homologados são aceitos.
- **Estrutura de Paths Segura**:
  $$\text{users/}\{uid\}\text{/transcriptions/}\{transcriptionId\}\text{/original/}\{uuid\}.\{ext\}$$
  O nome original informado pelo usuário nunca integra o path de armazenamento, sendo mantido exclusivamente como metadado do objeto.

### 2.2 Verificação Pós-Upload
Antes de o pipeline avançar para `uploaded`, o backend invoca `verifyUploadedObject` no storage:
1. O arquivo deve existir fisicamente no bucket privado;
2. O tamanho real retornado pelo Cloud Storage não pode exceder o limite de 2 GB;
3. O `Content-Type` real não pode divergir da allowlist autorizada.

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
- **Idempotência**: O nome da tarefa no Cloud Tasks é determinístico (`transcribe-${transcriptionId}`), impedindo processamentos duplicados.
- **Segurança de Execução**: Destino acionado via requisição HTTP autenticada por token OIDC da Service Account do invocador.

---

## 4. Planejamento das Fases Futuras (F0.3+)
- **FFmpeg Seguro**: Extração de áudio mono 16kHz e segmentação temporal em blocos de até 28 minutos.
- **Gemini 3.5 Transcribe**: Transcrição fonética *verbatim* e diarização de múltiplos falantes neutros.
- **Stitching da Timeline Global**: Recomposição temporal precisa de segmentos e palavras.

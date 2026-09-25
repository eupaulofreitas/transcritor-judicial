# Legal Transcriber (`legal-transcriber-google`)

Plataforma especializada na transcrição fonética precisa (*verbatim*), diarização técnica de falantes neutros e organização temporal de gravações de áudio e vídeo para advogados e operadores do direito.

---

## 🏛️ Arquitetura e Decisões Técnicas

O projeto segue os princípios de **Clean Architecture** e **Ports & Adapters**, garantindo total isolamento das regras de negócio em relação a provedores de nuvem e frameworks:

```
src/
├── domain/                    # Núcleo puro de regras, entidades e limites de mídia
│   ├── entities/              # Entidade TranscriptionJob (com userId) e agregados
│   ├── enums/                 # Status do pipeline e tipos de sessão
│   ├── errors/                # Hierarquia estrita de DomainError (Unauthorized, Forbidden, etc.)
│   └── validation/            # Schemas Zod de validação de entrada e upload
├── application/               # Orquestração de casos de uso e contratos de portas
│   ├── ports/                 # TranscriptionRepositoryPort, AudioStoragePort, JobQueuePort
│   └── use-cases/             # Create, Get, List, UpdateSpeaker, RequestUploadUrl, ConfirmUpload
├── infrastructure/            # Adaptadores concretos de nuvem e fallbacks
│   ├── auth/                  # AuthContext (Web) e authenticateRequest (Server Middleware)
│   ├── firebase/              # Firebase Client SDK e Firebase Admin SDK (ADC)
│   ├── repositories/          # FirestoreTranscriptionRepository e InMemory fallback
│   ├── storage/               # GCSAudioStorageAdapter (Resumable Uploads) e InMemory fallback
│   └── queue/                 # CloudTasksJobQueueAdapter (OIDC) e InMemory fallback
├── config/                    # Configurações de ambiente (env.ts) e limites de upload (upload-limits.ts)
└── app/                       # Next.js App Router (UI Dashboard, AuthView e Route Handlers /api)
```

### Documentos de Arquitetura (`docs/architecture/`)
- [Overview do Sistema](file:///docs/architecture/overview.md)
- [Modelo de Domínio e Falantes Neutros](file:///docs/architecture/domain-model.md)
- [Pipeline de Ingestão e Processamento](file:///docs/architecture/ingestion-pipeline.md)
- [Segurança e LGPD](file:///docs/architecture/security-and-lgpd.md)

### Decisões Arquiteturais (ADRs)
- [ADR-0001: Clean Architecture e Ports & Adapters](file:///docs/adr/ADR-0001-clean-architecture-and-ports.md)
- [ADR-0002: Transcrição e Falantes Neutros](file:///docs/adr/ADR-0002-transcription-domain-and-speaker-diarization.md)
- [ADR-0003: Processamento de Mídia, Limites do Gemini 3.5 Transcribe e Segmentação](file:///docs/adr/ADR-0003-media-processing-and-gemini-limits.md)
- [ADR-0004: Infraestrutura Firebase/GCP, Armazenamento Privado e Fila Assíncrona](file:///docs/adr/ADR-0004-firebase-gcp-infrastructure-and-async-pipeline.md)

---

## ⚡ Comandos Operacionais

### 1. Testes Automatizados (Vitest)
Executa a suíte completa de testes unitários e de integração com 100% de cobertura dos casos de uso e adapters:
```bash
npm run test
```

### 2. Verificação Estática de Tipos (TypeScript Strict)
```bash
npm run typecheck
```

### 3. Linter (ESLint 9 Flat Config)
```bash
npm run lint
```

### 4. Build de Produção (Next.js Turbopack)
```bash
npm run build
```

### 5. Execução em Desenvolvimento
```bash
npm run dev
```

> **Dados de Demonstração (Seed Opcional)**: Por padrão, o sistema inicia sem dados fictícios. Para carregar os 3 arquivos de demonstração sintéticos em desenvolvimento, defina `ENABLE_DEMO_SEED=true` nas variáveis de ambiente.

### 6. Emuladores Locais do Firebase (Opcional)
Se o Firebase CLI estiver instalado ou via `npx`:
```bash
npx -y firebase-tools emulators:start
```

---

## 🔒 Diretrizes da Fase F0.2 (Firebase/GCP Foundation)
- **Autenticação Multi-tenant**: Firebase Authentication no frontend e validação estrita de ID Token no backend.
- **Autorização Compulsória**: Toda rota valida `authenticated uid === transcription.userId`. Nenhuma rota aceita `userId` arbitrário do cliente.
- **Regras Deny-by-Default**: `storage.rules` e `firestore.rules` bloqueiam acesso direto do cliente às coleções e mídias de domínio. Toda operação é orquestrada server-side com Firebase Admin SDK (ADC).
- **Armazenamento Privado com Upload Resumível (GCS)**: Arquivos são transmitidos diretamente pelo navegador via GCS Resumable Upload sessions iniciadas pelo backend. Suporte a progresso e retomada.
- **Configuração de CORS**: Bucket privado configurado com `cors.json` (`gcloud storage buckets update gs://<BUCKET> --cors-file=cors.json`).
- **Limite V1**: Padrão de 1 GB (`MAX_UPLOAD_SIZE_MB=1024`), configurável por ambiente e com suporte a até 2 GB.
- **Verificação Pós-Upload**: Existência física, tamanho real e tipo MIME são validados antes de avançar para `uploaded`.
- **Carga Mínima no Cloud Tasks**: Fila assíncrona transporta apenas identificadores mínimos com nome determinístico para idempotência. Mídia nunca trafega pela fila. Erro `ALREADY_EXISTS` é tratado como idempotência confirmada.
- **Sem Chaves JSON Persistentes**: Uso exclusivo de Application Default Credentials (ADC) e variáveis públicas em ambiente cliente.

# Arquitetura Geral do Sistema: Legal Transcriber

## 1. Visão Geral do Produto
O **Legal Transcriber** é uma plataforma especializada na transcrição fonética precisa (*verbatim*), diarização de oradores e organização cronológica de registros em áudio e vídeo de atos orais para advogados e operadores do direito.

Nesta fase (F0.2 — Firebase/GCP Foundation), a aplicação integra a infraestrutura em nuvem segura e desacoplada:
- **Autenticação e Multi-Tenancy**: Firebase Authentication no cliente e validação estrita de ID Token no backend.
- **Isolamento de Dados**: Recursos e transcrições vinculados compulsoriamente ao `userId` do proprietário (`authenticated uid === resource.userId`).
- **Armazenamento Privado**: Google Cloud Storage acessado diretamente pelo navegador via Signed URLs V4 efêmeras (15 minutos).
- **Processamento Assíncrono**: Fila Google Cloud Tasks despachando apenas identificadores mínimos para um Cloud Run Worker privado autenticado via tokens OIDC.
- **Neutralidade de Papéis**: O sistema não assume funções processuais nem infere identidades civis automaticamente.

---

## 2. Padrão Arquitetural: Clean Architecture & Ports and Adapters

A aplicação segue rigorosamente os princípios de **Clean Architecture** (Arquitetura Hexagonal), mantendo o domínio puro e isolado de provedores de nuvem e frameworks web.

```
┌────────────────────────────────────────────────────────┐
│                        App Router                      │
│        (UI Next.js + Route Handlers /api/...)          │
│   - POST/GET /api/transcriptions                       │
│   - GET/PATCH /api/transcriptions/[id]                 │
│   - POST /api/transcriptions/upload/request            │
│   - POST /api/transcriptions/upload/confirm            │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│                    Application Layer                   │
│          (Use Cases & Contratos de Portas)             │
│   - CreateTranscriptionJobUseCase                      │
│   - GetTranscriptionJobUseCase                         │
│   - ListTranscriptionJobsUseCase                       │
│   - UpdateSpeakerDisplayNameUseCase                    │
│   - RequestUploadUrlUseCase                            │
│   - ConfirmUploadUseCase                               │
└─────────────┬────────────────────────────┬─────────────┘
              │                            │
              ▼                            ▼
┌───────────────────────────┐┌───────────────────────────┐
│       Domain Layer        ││   Infrastructure Layer    │
│ (Entidades Puras & Regras)││   (Adaptadores Concretos) │
│ - TranscriptionJob        ││ - FirestoreRepository     │
│   (contém userId obrig.)  ││ - InMemoryRepository      │
│ - TranscriptSegment       ││ - GCSAudioStorageAdapter  │
│ - Speaker (Neutro)        ││ - CloudTasksJobQueue      │
│ - DomainError             ││ - FirebaseAuthMiddleware  │
│ - UploadLimits & Schemas  ││ - InMemoryJobQueueAdapter │
└───────────────────────────┘└───────────────────────────┘
```

---

## 3. Pilha Tecnológica
- **Linguagem**: TypeScript 5.8+ em Modo Estrito (`strict: true`, target `ES2022`).
- **Framework Web**: Next.js 16 (App Router com Turbopack) e React 19.
- **Autenticação**: Firebase Web SDK (Client) + Firebase Admin SDK (Server).
- **Banco de Dados**: Cloud Firestore (estruturado com subcoleções e isolamento de proprietário).
- **Armazenamento**: Google Cloud Storage (`@google-cloud/storage`) com buckets privados e URLs assinadas V4.
- **Fila de Tarefas**: Google Cloud Tasks (`@google-cloud/tasks`) com autenticação OIDC e idempotência determinística.
- **Estilização**: Vanilla CSS com design system dark/glassmorphic e tokens em variáveis CSS nativas.
- **Validação de Contratos**: Zod.
- **Suíte de Testes**: Vitest com 100% dos testes executados em Node.js com mocks e emuladores.

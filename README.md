# Legal Transcriber (`legal-transcriber-google`)

Plataforma especializada na transcrição fonética precisa (*verbatim*), diarização técnica de falantes neutros e organização temporal de áudios e vídeos para advogados e operadores do direito.

---

## 🏛️ Arquitetura e Decisões Técnicas

O projeto adota os princípios de **Clean Architecture** e **Ports & Adapters**, garantindo total isolamento das regras de negócio em relação a provedores de nuvem e frameworks:

```
src/
├── domain/                    # Núcleo puro de regras e entidades
│   ├── entities/              # Entidade raiz TranscriptionJob e agregados
│   ├── enums/                 # Status do pipeline e tipos de sessão
│   ├── errors/                # Hierarquia estrita de DomainError
│   └── validation/            # Schemas Zod de validação de entrada
├── application/               # Orquestração de casos de uso e contratos de portas
│   ├── ports/                 # TranscriptionRepositoryPort, AudioStoragePort, SpeechToTextPort, etc.
│   └── use-cases/             # Create, Get, List e UpdateSpeakerDisplayName
├── infrastructure/            # Adaptadores concretos
│   └── repositories/          # InMemoryTranscriptionRepository e dados sintéticos de teste
├── config/                    # Validação de variáveis de ambiente com Zod (.env.example)
└── app/                       # Next.js App Router (UI Dashboard + Route Handlers)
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

---

## ⚡ Comandos Operacionais

### 1. Testes Unitários (Vitest)
Executa a suíte de testes com cobertura de domínio e casos de uso:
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

---

## 🔒 Diretrizes do MVP
- **Falantes Neutros**: Diarização técnica estrita (`speakerId`, `technicalLabel`, `displayName`), sem presunção de papéis processuais ou identidades civis.
- **Transcrição Verbatim**: Alta fidelidade fonética com timestamps por segmento e palavra.
- **Estratégia de Chunking**: Segmentação de arquivos longos (> 25–28 min) para adequação ao limite de 30 minutos com diarização do Gemini 3.5 Transcribe.
- **Dados Estritamente Sintéticos**: Mocks e fixtures sem qualquer dado real ou aparentemente real de processos, pessoas ou empresas.

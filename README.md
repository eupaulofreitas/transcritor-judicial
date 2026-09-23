# Legal Transcriber Google (`legal-transcriber-google`)

Plataforma inteligente de ingestão de mídias processuais, transcrição fonética, diarização de polos processuais e extração analítica jurídica de atos orais (audiências, depoimentos, interrogatórios e reuniões jurídicas).

---

## 🏛️ Arquitetura e Decisões Técnicas

O projeto adota os princípios de **Clean Architecture** e **Ports & Adapters**, garantindo total isolamento da lógica jurídica e regras processuais em relação a provedores de nuvem (Google Cloud Platform, Vertex AI, Firebase) e frameworks:

```
src/
├── domain/                    # Núcleo puro de regras processuais e de negócio
│   ├── entities/              # Entidade raiz TranscriptionJob e agregados
│   ├── enums/                 # Papéis processuais, status do pipeline e categorias
│   ├── errors/                # Hierarquia estrita de DomainError
│   └── validation/            # Algoritmo CNJ Módulo 97 e schemas Zod
├── application/               # Orquestração de casos de uso e contratos de portas
│   ├── ports/                 # TranscriptionRepositoryPort, AudioStoragePort, etc.
│   └── use-cases/             # Create, Get, List e UpdateSpeakerRole
├── infrastructure/            # Adaptadores concretos
│   └── repositories/          # InMemoryTranscriptionRepository e seeds de homologação
├── config/                    # Validação de variáveis de ambiente com Zod
└── app/                       # Next.js App Router (UI Dashboard + Route Handlers)
```

### Documentos de Decisão Arquitetural (ADRs)
- [ADR-0001: Clean Architecture e Ports & Adapters](file:///docs/adr/ADR-0001-clean-architecture-and-ports.md)
- [ADR-0002: Modelo de Transcrição e Diarização de Oradores](file:///docs/adr/ADR-0002-transcription-domain-and-speaker-diarization.md)
- [ADR-0003: Validação Algorítmica da Numeração Única do CNJ](file:///docs/adr/ADR-0003-cnj-validation-and-legal-integrity.md)

---

## ⚡ Comandos Operacionais

### 1. Testes Unitários (Vitest)
Executa a suíte de testes com cobertura de domínio, algoritmos CNJ e casos de uso:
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

## ⚖️ Conformidade e Diarização Jurídica
- **Validação Algorítmica CNJ**: Implementação determinística da Resolução CNJ nº 65/2008 (Módulo 97 Base 10 / ISO 7064) utilizando inteiros de precisão arbitrária (`BigInt`).
- **Mapeamento de Polos e Oradores**: Suporte nativo a Magistrados, Ministério Público, Advogados do Autor, Advogados de Defesa, Testemunhas, Réus e Peritos.
- **Preparação para Nuvem**: Portas desenhadas especificamente para futura conexão com Google Cloud Storage (mídias), Speech-to-Text v2 (reconhecimento e diarização) e Vertex AI Gemini (sumarização e contradições).

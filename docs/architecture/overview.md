# Arquitetura Geral do Sistema: Legal Transcriber

## 1. Visão Geral do Produto
O **Legal Transcriber** é uma plataforma especializada na transcrição fonética precisa (*verbatim*), diarização de oradores e organização cronológica de registros em áudio e vídeo de atos orais para advogados e operadores do direito.

Nesta V1, o produto opera como um transcritor público e acessível, com foco em:
- Alta fidelidade fonética (*verbatim* com timestamps de segmentos e palavras).
- Diarização técnica estrita de falantes.
- Neutralidade de papéis (o sistema não assume funções processuais nem infere identidades civis automaticamente).
- Desacoplamento arquitetural completo entre regras de negócio e serviços de computação em nuvem.

---

## 2. Padrão Arquitetural: Clean Architecture & Ports and Adapters

A aplicação está estruturada de acordo com os princípios da **Clean Architecture** (Arquitetura Hexagonal), assegurando que o domínio permaneça agnóstico a bancos de dados, provedores de IA ou frameworks web.

```
┌────────────────────────────────────────────────────────┐
│                        App Router                      │
│        (UI Next.js + Route Handlers /api/...)          │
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
└─────────────┬────────────────────────────┬─────────────┘
              │                            │
              ▼                            ▼
┌───────────────────────────┐┌───────────────────────────┐
│       Domain Layer        ││   Infrastructure Layer    │
│ (Entidades Puras & Regras)││   (Adaptadores Concretos) │
│ - TranscriptionJob        ││ - InMemoryRepository      │
│ - TranscriptSegment       ││ - Futuro: GCS Storage     │
│ - Speaker (Neutro)        ││ - Futuro: Gemini 3.5 STT  │
│ - DomainError             ││                           │
└───────────────────────────┘└───────────────────────────┘
```

---

## 3. Pilha Tecnológica
- **Linguagem**: TypeScript 5.8+ em Modo Estrito (`strict: true`, target `ES2022`).
- **Framework Web**: Next.js 16 (App Router) com React 19.
- **Estilização**: Vanilla CSS com design system dark/glassmorphic e tokens em variáveis CSS nativas.
- **Validação de Contratos**: Zod.
- **Suíte de Testes**: Vitest com execução em Node.js e aliases de caminho (`@/*`).

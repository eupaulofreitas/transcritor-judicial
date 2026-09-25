# ADR-0001: Arquitetura Limpa e Ports & Adapters para o Transcritor Jurídico

## Status
**Aprovado** (Fase de Fundação)

## Contexto
O projeto **Legal Transcriber Google** (`legal-transcriber-google`) é uma ferramenta pública de transcrição voltada para advogados e operadores do direito, permitindo a ingestão de áudios/vídeos, realização de transcrição fonética (*verbatim*), diarização com falantes neutros e organização temporal.

Por envolver integrações com serviços de computação em nuvem (Google Cloud Storage e Gemini 3.5 Transcribe), é imperativo que a lógica de negócio, os contratos e o ciclo de vida da transcrição permaneçam estritamente isolados de detalhes tecnológicos e de SDKs de terceiros.

## Decisão
Adotamos os princípios de **Clean Architecture** (Arquitetura Limpa) organizados no padrão **Ports and Adapters** (Hexagonal Architecture):

1. **`src/domain/`**:
   - **Entidades e Agregados**: `TranscriptionJob`, contendo estado, metadados de áudio, configuração de diarização, falantes neutros (`Speaker`) e segmentos transcritos (`TranscriptSegment`).
   - **Enums e Tipos**: Tipos determinísticos para status do pipeline (`pending`, `uploading`, `uploaded`, `processing`, `completed`, `failed`) e tipos descritivos de áudio. Falantes permanecem neutros (`speakerId`, `technicalLabel`, `displayName`).
   - **Erros de Domínio**: Hierarquia baseada em `DomainError` (`ValidationError`, `NotFoundError`, `ConflictError`, `InvalidStateTransitionError`).

2. **`src/application/`**:
   - **Portas (Ports)**: Interfaces contratuais estritas que definem operações de infraestrutura sem acoplamento:
     - `TranscriptionRepositoryPort` (persistência e consultas).
     - `AudioStoragePort` (geração de URLs assinadas e metadados de mídia).
     - `SpeechToTextPort` (transcrição direta com suporte a *verbatim*, diarização e *chunking*).
     - `AiSummarizerPort` (resumo neutro do conteúdo transcrito).
   - **Casos de Uso (Use Cases)**: Orquestração focada em uma única responsabilidade (`CreateTranscriptionJobUseCase`, `GetTranscriptionJobUseCase`, `ListTranscriptionJobsUseCase`, `UpdateSpeakerDisplayNameUseCase`).

3. **`src/infrastructure/`**:
   - **Adaptadores (Adapters)**: Implementações concretas das portas.
   - Na fase fundacional, disponibilizamos o `InMemoryTranscriptionRepository` para garantir ambiente de desenvolvimento ágil, autossuficiente e 100% testável localmente, preparando os pontos de encaixe para o Google Cloud sem antecipar custos ou credenciais.

4. **`src/app/`**:
   - Next.js App Router para delivery HTTP (Route Handlers `/api/transcriptions`) e interface de usuário para visualização da timeline e edição de nomes de falantes.

## Consequências
### Positivas:
- **Testabilidade Total**: O domínio e os casos de uso são testados em milissegundos com testes unitários em TypeScript puro via Vitest.
- **Evolução Gradual e Segura**: Os conectores do Google Cloud (GCS, Gemini 3.5 Transcribe) poderão ser plugados de forma incremental substituindo ou complementando os adaptadores existentes sem tocar em regras de negócio.
- **Independência de Framework**: Regras de negócio protegidas de alterações de versões de frameworks web ou bibliotecas de terceiros.

### Considerações:
- Exige disciplina no respeito às camadas e à direção de dependências (`UI/Infra -> Application -> Domain`).

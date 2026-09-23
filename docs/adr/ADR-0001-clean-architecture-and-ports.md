# ADR-0001: Arquitetura Limpa e Ports & Adapters para o Transcritor Jurídico

## Status
**Aprovado** (Fase de Fundação)

## Contexto
O projeto **Legal Transcriber Google** (`legal-transcriber-google`) tem como finalidade a ingestão de áudios/vídeos de atos processuais (audiências de instrução, oitivas de testemunhas, interrogatórios, sessões de mediação e consultas jurídicas), realizando a transcrição fonética, a diarização de oradores e a análise semântica jurídica.

Por envolver integrações com serviços de nuvem de alta complexidade (Google Cloud Storage, Google Cloud Speech-to-Text v2, Vertex AI / Gemini e Firebase Authentication), é imperativo que a lógica de negócio, as regras processuais e o ciclo de vida da transcrição permaneçam estritamente isolados de detalhes tecnológicos e de SDKs de terceiros.

## Decisão
Adotamos os princípios de **Clean Architecture** (Arquitetura Limpa) organizados no padrão **Ports and Adapters** (Hexagonal Architecture):

1. **`src/domain/`**:
   - **Entidades e Agregados**: `TranscriptionJob`, contendo estado, metadados de áudio, configuração de diarização e segmentos transcritos.
   - **Enums e Tipos**: Tipos determinísticos para papéis processuais (`judge`, `prosecutor`, `defense_lawyer`, `witness`, etc.), status do pipeline (`pending`, `uploading`, `uploaded`, `processing`, `completed`, `failed`) e categorias analíticas.
   - **Validações e Algoritmos Puros**: Validação matemática de numeração processual do CNJ (Módulo 97 Base 10), normalizadores e formatadores sem dependências externas.
   - **Erros de Domínio**: Hierarquia baseada em `DomainError` (`ValidationError`, `NotFoundError`, `ConflictError`, `InvalidStateTransitionError`).

2. **`src/application/`**:
   - **Portas (Ports)**: Interfaces contratuais estritas que definem operações de infraestrutura sem acoplamento:
     - `TranscriptionRepositoryPort` (persistência e consultas).
     - `AudioStoragePort` (geração de URLs assinadas e metadados de mídia).
     - `SpeechToTextPort` (submissão e polling de jobs de reconhecimento de voz).
     - `LegalAiAnalyzerPort` (extração de entidades, resumos e contradições jurídicas).
   - **Casos de Uso (Use Cases)**: Orquestração focada em uma única responsabilidade (`CreateTranscriptionJobUseCase`, `GetTranscriptionJobUseCase`, `ListTranscriptionJobsUseCase`, `UpdateSpeakerRoleUseCase`).

3. **`src/infrastructure/`**:
   - **Adaptadores (Adapters)**: Implementações concretas das portas.
   - Nesta fase fundacional, disponibilizamos o `InMemoryTranscriptionRepository` para garantir ambiente de desenvolvimento ágil, autossuficiente e 100% testável localmente, preparando os pontos de encaixe para o Google Cloud sem antecipar custos ou credenciais.

4. **`src/app/`**:
   - Next.js App Router para delivery HTTP (Route Handlers `/api/transcriptions`) e interface de usuário para visualização e acompanhamento dos atos processuais.

## Consequências
### Positivas:
- **Testabilidade Total**: O domínio e os casos de uso são testados em milissegundos com testes unitários em TypeScript puro via Vitest.
- **Evolução Gradual e Segura**: Os conectores do Google Cloud (GCS, STT v2, Vertex AI) poderão ser plugados de forma incremental substituindo ou complementando os adaptadores existentes sem tocar em uma única linha de regras de negócio.
- **Independência de Framework**: Regras de negócio protegidas de alterações de versões de frameworks web ou bibliotecas de terceiros.

### Considerações:
- Exige disciplina no respeito às camadas e à direção de dependências (`UI/Infra -> Application -> Domain`).

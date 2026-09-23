# ADR-0002: Modelo de Transcrição, Timestamps e Falantes Neutros

## Status
**Aprovado** (Fase de Fundação)

## Contexto
O motor de transcrição e diarização identifica descontinuidades acústicas e emite identificadores técnicos de voz (ex.: `SPEAKER_00`, `SPEAKER_01`).
Em uma plataforma pública e neutra de transcrição para advogados, a atribuição precipitada ou automatizada de papéis processuais (Juiz, Testemunha, Réu, Ministério Público) ou identidades civis acarretaria:
1. Risco de falsas imputações de fala ou premissas equivocadas.
2. Incompatibilidade com reuniões, consultas ou atos com dinâmica informal.
3. Violação do princípio da minimização de dados e neutralidade técnica.

## Decisão

Adotamos um modelo de domínio estritamente neutro para falantes:

1. **Tríade do Falante Neutro (`Speaker`)**:
   - `speakerId`: Identificador único no escopo da sessão.
   - `technicalLabel`: Rótulo técnico imutável retornado pelo motor (ex.: `SPEAKER_00`).
   - `displayName`: Rótulo de apresentação legível para o usuário, inicializado como neutro (ex.: `Falante 1`, `Falante 2`) e livremente customizável pelo usuário.

2. **Diarização Granular em Segmentos (`TranscriptSegment`)**:
   - Cada segmento contém identificador único, `speakerId`, `technicalLabel`, `displayName`, carimbos de tempo inicial e final (`startTime`, `endTime`) com precisão decimal, texto fidedigno (*verbatim*) e pontuação de confiança.

3. **Renomeação de Falantes Sob Demanda**:
   - O caso de uso `UpdateSpeakerDisplayNameUseCase` propaga qualquer alteração de `displayName` feita pelo usuário para a lista de falantes e para todos os segmentos correspondentes.
   - O sistema **não** impõe papéis fixos ou identidades na V1. A categorização ou qualificação manual poderá ser feita pelo usuário sem restrições ou validações prévias.

## Consequências
- Modelo simples, robusto e compatível com qualquer gravação (audiências, reuniões, consultas, interrogatórios).
- Zero presunção ou risco jurídico de classificação incorreta pelo sistema.
- Interface intuitiva onde o usuário pode ler o texto e renomear os participantes conforme desejar.

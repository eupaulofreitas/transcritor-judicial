# ADR-0002: Modelo de Transcrição Jurídica e Diarização de Oradores

## Status
**Aprovado** (Fase de Fundação)

## Contexto
Atos processuais orais no ordenamento jurídico brasileiro (audiências, oitivas, interrogatórios e acareações) distinguem-se de reuniões convencionais por possuírem:
1. **Pessoas com Atribuições Processuais Estritas**: Juiz/Magistrado, Promotor de Justiça, Defensor/Advogado de Defesa, Advogado do Autor, Testemunha/Informante, Réu/Acusado, Autor/Vítima, Perito Oficial e Escrevente/Conciliador.
2. **Relevância Probatória da Fala**: A transcrição deve registrar com precisão milimétrica de tempo quem proferiu cada declaração, permitindo vincular confissões, contradições e pedidos orais a momentos exatos do registro sonoro.
3. **Desacoplamento Acústico vs. Procedimental**: Modelos de Speech-to-Text identificam apenas marcadores acústicos anônimos (`SPEAKER_01`, `SPEAKER_02`), cabendo à camada de inteligência e ao operador jurídico mapear essas tags para os sujeitos processuais reais.

## Decisão
Estruturamos as seguintes entidades e contratos de domínio:

1. **Separação de Papéis Processuais (`SpeakerRole`)**:
   - `judge`: Magistrado presidente do ato.
   - `prosecutor`: Membro do Ministério Público.
   - `defense_lawyer`: Advogado de defesa ou Defensor Público.
   - `plaintiff_lawyer`: Advogado do autor ou assistente de acusação.
   - `witness`: Testemunha compromissada ou informante.
   - `defendant`: Réu ou investigado.
   - `plaintiff`: Autor da ação ou vítima.
   - `expert`: Perito judicial nomeado.
   - `clerk`: Escrevente de sala ou mediador.
   - `unknown`: Orador ainda não identificado.

2. **Diarização Granular em Segmentos (`TranscriptSegment`)**:
   - Cada segmento contém identificador único, `speakerTag` original da diarização acústica, `speakerRole` atribuído, `speakerName` opcional, marcação temporal inicial (`startTime`) e final (`endTime`) em segundos fracionários, texto transcrito, pontuação de confiança (0.0 a 1.0) e carimbo de palavras individuais (`WordTimestamp`).

3. **Mapeamento Flexível de Oradores**:
   - O método `job.updateSpeakerRole(speakerTag, role, name)` propaga a alteração instantaneamente para o catálogo de oradores detectados e para todos os segmentos históricos do job, garantindo coerência visual e probatória.

4. **Camada de Inteligência e Extração Jurídica (`LegalAnalysis`)**:
   - Estrutura padronizada para resumos concisos do ato, tópicos cronológicos com intervalos temporais (`keyTopics`), menção a entidades jurídicas (`LegalEntity` com números de processo, leis e pessoas) e declarações probatórias críticas (`KeyStatement` com classificação em confissão, contradição, alegação ou fato relevante).

## Consequências
- A interface de usuário pode renderizar transcrições em formato de chat ou de ata de audiência com cores e emblemas específicos para cada função processual.
- As buscas textuais e a futura indexação vetorial (RAG) podem filtrar declarações por polo ou por função do declarante.

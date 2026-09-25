# ADR-0003: Processamento de Mídia, Limites do Gemini 3.5 Transcribe e Segmentação

## Status
**Aprovado** (Fase de Fundação / Planejamento Arquitetural)

## Contexto
O motor planejado para transcrição fonética e diarização é o **`gemini-3.5-transcribe`**.
As especificações técnicas do motor determinam que:
1. A transcrição deve operar em modo **verbatim** estrito, reproduzindo a fala fielmente.
2. A diarização de falantes e a geração de carimbos de tempo (*timestamps*) por palavra e segmento são requisitos mandatórios para a usabilidade jurídica.
3. Requisições ao `gemini-3.5-transcribe` com diarização e timestamps habilitados possuem um limite máximo estrito de **30 minutos de áudio**.
4. Mídias de audiências, oitivas e reuniões jurídicas frequentemente ultrapassam esse limite (durações de 1 a 3 horas são comuns).
5. Mídias enviadas podem conter faixas de vídeo que sobrecarregam o tráfego e não são consumidas pelo motor de áudio.

## Decisão

Adotamos a seguinte arquitetura de ingestão, normalização e segmentação de mídia:

1. **Segmentação Obrigatória para Mídias Longas**:
   - Mídias com duração superior a aproximadamente **25 a 28 minutos** deverão ser segmentadas (*chunking*) em blocos seguros antes do envio ao motor de transcrição.
   - O intervalo de 25–28 minutos garante margem de segurança contra overheads e variações no cálculo de duração do codec.

2. **Extração de Áudio e Uso Estrito do FFmpeg**:
   - Quando o arquivo original for vídeo, sua faixa de áudio deverá ser extraída previamente pelo worker.
   - O uso do utilitário `ffmpeg` é permitido no worker **exclusivamente** para:
     a) Extração da faixa de áudio de arquivos de vídeo;
     b) Normalização do áudio (taxa de amostragem de 16kHz, canal mono);
     c) Segmentação temporal (*chunking*) sem re-codificação destrutiva.

3. **Canonicidade no Google Cloud Storage (GCS)**:
   - O arquivo original do usuário é mantido canônico e imutável no Google Cloud Storage.
   - Chunks e arquivos temporários são tratados como artefatos efêmeros e descartados após o processamento.

4. **Recomposição da Timeline Global (*Global Timeline Stitching*)**:
   - Cada bloco de transcrição retorna timestamps relativos ao início do seu segmento (`00:00.0` a `25:00.0`).
   - O worker converte todos os timestamps dos segmentos para a timeline unificada global do arquivo canônico com base no deslocamento temporal (*offset*) do chunk.

5. **Tratamento Neutro e Descontínuo de Falantes entre Segmentos**:
   - Identificadores de falantes (ex.: `SPEAKER_00`, `SPEAKER_01`) gerados pelo motor podem variar entre blocos segmentados.
   - O sistema **não** realizará reconciliação automática de falantes entre blocos por inferência probabilística, evitando erros de atribuição de fala.
   - O usuário poderá renomear falantes e, em fase futura, utilizar funcionalidade explícita de mesclagem (*merge*).

6. **Idempotência**:
   - O pipeline deverá ser estritamente idempotente, garantindo que reprocessamentos acidentais ou retomadas de workers não criem registros duplicados no domínio.

## Consequências
- Suporte escalável a áudios de qualquer duração, contornando a restrição de 30 minutos da API sem perda de diarização ou timestamps.
- Fidelidade probatória absoluta pela ausência de inferências cegas entre blocos.
- Eficiência de custos e rede pelo descarte do tráfego de vídeo desnecessário para o motor.

## Adendo de Especificação Técnica (Marco 1 — Setembro de 2026)
1. **SDK Oficial e Modelo Confirmados**:
   - SDK: `@google/genai` (versão 2.24.0+).
   - Modelo: `gemini-3.5-transcribe` via Gemini Interactions API e Gemini Files API.
2. **Configuração Canônica na Interactions API**:
   - `generation_config.transcription_config.mode`:
     - `type = "verbatim"` obrigatório (modo `smart` expressamente vedado para manter disfluências e literalidade).
     - `diarization_mode = "speaker"` obrigatório (preservação estrita dos rótulos técnicos de falantes emitidos pelo modelo).
     - `timestamp_granularities = ["word"]` habilitado (precisão temporal de palavras e montagem contínua de blocos).
   - `speech_config`: expressamente vedado para transcrição (campo exclusivo de síntese de voz / Text-to-Speech no SDK).
   - `response_modalities`: omitido por ser campo depreciado no SDK e desnecessário na Interactions API com modelo especializado de áudio.
3. **Escopo do Marco 1**:
   - O adapter `GeminiSpeechToTextAdapter` opera isoladamente sobre uma única unidade de mídia de até 30 minutos.
   - A extração por FFmpeg e o algoritmo de segmentação e recomposição temporal (*chunking*) permanecem definidos para o Marco posterior de orquestração assíncrona.

## Adendo de Especificação Técnica (Marco 2B — Setembro de 2026)
1. **Gemini Transcribe Opera Exclusivamente com Áudio**:
   - O modelo `gemini-3.5-transcribe` destina-se estritamente à transcrição fonética de streams de áudio. Containers de vídeo (como `video/mp4`, `video/quicktime`, `video/webm`, `video/x-matroska`, `video/avi`) não devem ser transmitidos ao modelo.
2. **Extração de Áudio e Formato Lossless Intermediário**:
   - Arquivos de vídeo têm a faixa de áudio extraída tecnicamente via FFmpeg (`-vn -c:a flac`).
   - O formato intermediário adotado é **FLAC** (`audio/flac`), garantindo compressão sem perdas (*lossless*), conformidade com os tipos MIME aceitos pelo Gemini e máxima integridade da evidência fonética.
3. **Vedação a Speech Enhancement e Filtros Destrutivos**:
   - É estritamente vedada a aplicação de normalização de volume, filtros de voz, cancelamento de ruído (*denoise*), alteração de velocidade ou qualquer processamento psicoacústico artificial. A taxa de amostragem (*sample rate*) e canais da fonte são preservados integralmente.
4. **Comportamento para Áudio Já Compatível**:
   - Se a mídia de entrada já for um arquivo puramente de áudio compatível diretamente com o Gemini (ex.: WAV, MP3, FLAC, OGG, AAC, M4A), a camada de preparação valida os metadados técnicos sem realizar transcodificação desnecessária (`isDerived = false`).
5. **Inspeção Real de Duração e Limite de 30 Minutos**:
   - A duração é aferida exclusivamente por inspeção do stream técnico via FFprobe (nunca confiando em dados declarados pelo cliente).
   - Quando `diarization_mode: 'speaker'` ou `timestamp_granularities: ['word']` estiverem ativos, arquivos com duração superior a 1800 segundos (30 minutos) resultam no erro explícito de domínio `MEDIA_REQUIRES_CHUNKING`. O fatiamento temporal contínuo (*chunking*) permanece como escopo do marco subsequente de orquestração assíncrona.
6. **Compatibilidade de Binários e Ambiente de Execução (Cloud Run)**:
   - Os binários `ffmpeg` e `ffprobe` empacotados via `@ffmpeg-installer/ffmpeg` e `@ffprobe-installer/ffprobe` foram validados localmente no ambiente de desenvolvimento (Windows x64) e no build de compilação Next.js.
   - A resolução dos binários para Linux x64 no container de produção é uma expectativa arquitetural suportada pelas dependências opcionais dos pacotes instaladores. A execução real e a compatibilidade em tempo de execução no runtime Linux do Cloud Run permanecem formalmente pendentes de validação nos marcos subsequentes de implantação/worker, não sendo tratadas como homologadas neste marco.



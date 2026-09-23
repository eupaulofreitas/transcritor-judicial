# Pipeline de Ingestão e Processamento de Mídia: Legal Transcriber

## 1. Visão Geral do Fluxo

```
[Cliente Web] ──(Upload via Signed URL)──► [Google Cloud Storage (Canônico)]
                                                        │
                                                        ▼
                                             [Worker de Processamento]
                                             (FFmpeg Seguro & Normalização)
                                                        │
                                          ┌─────────────┴─────────────┐
                                  (Duração <= 25m)            (Duração > 25m)
                                          │                           │
                                          ▼                           ▼
                                    [Envio Direto]          [Chunking em Blocos de 25m]
                                          │                           │
                                          └─────────────┬─────────────┘
                                                        │
                                                        ▼
                                            [Gemini 3.5 Transcribe]
                                            (Modo Verbatim + Diarização)
                                                        │
                                                        ▼
                                            [Stitching da Timeline Global]
                                            (Preservação de Speakers Neutros)
                                                        │
                                                        ▼
                                            [Resultado Consolidado & Notificação]
```

---

## 2. Decisões do Motor de Transcrição e Limites de Mídia

### 2.1 Motor Planejado: `gemini-3.5-transcribe`
- **Modo**: *Verbatim* estrito (reprodução literal da fala sem edições estéticas, omissões ou paráfrases).
- **Recursos Obrigatórios**: Diarização de múltiplos falantes e carimbos de tempo (*timestamps*) por palavra e segmento.

### 2.2 Limitações de Duração e Janela de Processamento
- O motor `gemini-3.5-transcribe` limita requisições de áudio com diarização ativa e timestamps a **30 minutos**.
- **Regra de Segmentação**: Qualquer mídia com duração superior a aproximadamente **25 a 28 minutos** é dividida em blocos menores (*chunks*) antes da submissão ao motor.

---

## 3. Diretrizes de Engenharia e Processamento

### 3.1 Tratamento de Vídeo e Extração de Faixa de Áudio
- Quando o arquivo ingerido for vídeo (`mp4`, `mkv`, `mov`, etc.), a faixa de áudio deve ser extraída previamente pelo worker.
- O arquivo original enviado pelo usuário é mantido canônico e imutável no Google Cloud Storage (`GCS`).

### 3.2 Uso Autorizado do FFmpeg
- O uso de `ffmpeg` é permitido exclusivamente no worker assíncrono para:
  1. Extração da faixa de áudio a partir de arquivos de vídeo.
  2. Normalização para áudio monocanal (`mono`), 16.000 Hz (`16kHz`), PCM 16-bit ou AAC otimizado.
  3. Divisão segmentada (*chunking*) em intervalos de tempo sem perda de quadros.

### 3.3 Recomposição da Timeline Global (*Timeline Stitching*)
- Cada chunk processado retorna marcas temporais relativas ao início daquele arquivo parcial (`00:00.0` a `25:00.0`).
- O worker converte matematicamente todos os timestamps locais para a **timeline global** do arquivo canônico:
  $$\text{timestamp\_global} = \text{offset\_chunk} + \text{timestamp\_relativo}$$

### 3.4 Descontinuidade de Speakers entre Chunks
- A diarização de cada bloco opera de forma independente; portanto, os rótulos de falantes (ex.: `SPEAKER_00` do Bloco 1 e `SPEAKER_00` do Bloco 2) podem pertencer a pessoas distintas.
- **Regra de Ouro**: O sistema **não** tenta reconciliar ou unificar falantes entre blocos por inferência probabilística. Cada bloco mantém seus identificadores técnicos explícitos.
- O usuário tem a prerrogativa manual de renomear falantes e, futuramente, utilizar a ferramenta de mesclagem (*merge*) orientada por ação explícita.

### 3.5 Idempotência e Resiliência
- Cada etapa do pipeline deve ser idempotente:
  - Verificação de hash de conteúdo (`sha256`) e chave de idempotência (`jobId + chunkIndex`).
  - Em caso de falha de conexão ou reinicialização do worker, o processamento pode ser retomado a partir do último chunk não concluído sem duplicação de dados.

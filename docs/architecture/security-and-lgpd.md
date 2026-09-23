# Segurança da Informação e Privacidade (LGPD): Legal Transcriber

## 1. Princípio da Minimização de Dados (Art. 6º, III, LGPD)
O **Legal Transcriber** é projetado para operar com o mínimo estritamente necessário de dados pessoais:
- **Ausência de Dados Obrigatórios Sensíveis**: O sistema não requer CPF, RG, número de processo judicial, comarca ou qualificação das partes para transcrever o áudio.
- **Falantes Técnicos e Neutros**: A identificação inicial de falantes é técnica (`SPEAKER_00`, `SPEAKER_01`). Nomes e identidades só são persistidos se o próprio usuário optar voluntariamente por informá-los.
- **Isolamento de Metadados**: O campo `caseReference` é um identificador arbitrário do usuário, sem conexão forçada com bases governamentais ou judiciais públicas.

---

## 2. Segurança no Armazenamento e Transporte de Mídia

### 2.1 URLs Assinadas e Acesso Temporário (*Signed URLs*)
- Mídias não são expostas publicamente.
- O upload e download de arquivos operam via URLs assinadas do Google Cloud Storage com validade curta (máximo de 15 minutos).
- Acesso *deny-by-default* aos buckets de armazenamento canônico.

### 2.2 Criptografia
- **Em Trânsito**: Todas as comunicações (cliente-servidor, servidor-GCS, servidor-Gemini) são trafegadas exclusivamente sob TLS 1.3 / HTTPS.
- **Em Repouso**: Dados persistidos no Google Cloud Storage e em bancos relacionais utilizam criptografia padrão AES-256 gerenciada por chaves da nuvem (GCP KMS).

---

## 3. Gestão do Ciclo de Vida e Exclusão de Dados
- **Direito de Eliminação**: O usuário pode solicitar a qualquer momento a exclusão integral do arquivo de áudio canônico, dos chunks temporários e da transcrição textual gerada.
- **Limpeza de Arquivos Temporários**: O worker assíncrono remove qualquer arquivo intermediário ou extraído via FFmpeg no disco efêmero imediatamente após a conclusão do upload para o motor de transcrição.
- **Idempotência sem Retenção Indesejada**: Tentativas abortadas ou canceladas possuem rotina de expiração automatizada para evitar acúmulo de arquivos órfãos.

# Segurança da Informação e Privacidade (LGPD): Legal Transcriber

## 1. Princípio da Minimização de Dados (Art. 6º, III, LGPD)
O **Legal Transcriber** é projetado para operar com o mínimo estritamente necessário de dados pessoais:
- **Ausência de Dados Obrigatórios Sensíveis**: O sistema não requer CPF, RG, número de processo judicial, comarca ou qualificação das partes para transcrever o áudio.
- **Falantes Técnicos e Neutros**: A identificação inicial de falantes é técnica (`SPEAKER_00`, `SPEAKER_01`). Nomes e identidades só são persistidos se o próprio usuário optar voluntariamente por informá-los.
- **Isolamento de Metadados**: O campo `caseReference` é um identificador arbitrário do usuário, sem conexão forçada com bases governamentais ou judiciais públicas.

---

## 2. Autenticação e Autorização Multi-tenant
- **Firebase Authentication**: Suporta Google Sign-In e E-mail/Senha. Credenciais nunca são armazenadas diretamente em nossa aplicação.
- **Validação de ID Token no Backend**: O backend (`authenticateRequest`) valida a assinatura criptográfica do ID Token antes de qualquer operação protegida.
- **Proibição de Confiança em Parâmetros de Cliente**: Nenhum endpoint privado permite que o cliente envie `userId` para obter dados. O identificador do usuário é extraído compulsoriamente do token validado.
- **Invariante de Posse (`authenticated uid === resource.userId`)**: Todas as ações sobre transcrições, falantes ou uploads validam a posse do recurso, rejeitando acessos indevidos com `ForbiddenError` (HTTP 403).

---

## 3. Segurança no Armazenamento e Transporte de Mídia

### 3.1 URLs Assinadas e Acesso Temporário (*Signed URLs V4*)
- Mídias nunca são públicas e o bucket possui acesso público expressamente bloqueado (*Public Access Prevention: enforced*).
- O upload opera via Signed URLs V4 do Google Cloud Storage com validade curta de 15 minutos, geradas sob demanda após validação prévia de tipo MIME e tamanho declarado.
- **Sanitização de Paths**: O path do arquivo é aleatório e isolado por usuário:
  $$\text{users/}\{uid\}\text{/transcriptions/}\{transcriptionId\}\text{/original/}\{uuid\}.\{ext\}$$
- O nome original do arquivo informado pelo usuário é preservado exclusivamente como metadado do objeto (`x-goog-meta-original-name`), eliminando riscos de path traversal ou injeção de caracteres.

### 3.2 Verificação Pós-Upload
- O status do arquivo só avança para `uploaded` após verificação física no Google Cloud Storage:
  1. Confirmação de existência do objeto;
  2. Validação do tamanho real do arquivo gravado (não pode exceder 2 GB);
  3. Validação do cabeçalho `Content-Type` real gravado contra a allowlist explícita de áudio e vídeo.

### 3.3 Criptografia
- **Em Trânsito**: Todas as comunicações (cliente-servidor, browser-GCS, Cloud Tasks-Cloud Run) são trafegadas exclusivamente sob TLS 1.3 / HTTPS.
- **Em Repouso**: Dados persistidos no Google Cloud Storage e no Cloud Firestore utilizam criptografia AES-256 gerenciada por chaves da nuvem (GCP KMS).

---

## 4. Segurança na Fila de Tarefas (Cloud Tasks)
- **Zero Mídia na Fila**: O Google Cloud Tasks trafega exclusivamente identificadores mínimos (`transcriptionId`, `userId`, `jobType`). É terminantemente proibido o envio de dados binários ou base64 na mensagem.
- **Invocação Privada com OIDC**: O endpoint de execução (Cloud Run Worker) será configurado como estritamente privado (`ingress: internal-and-cloud-load-balancing` ou autenticação exigida), recebendo tokens OpenID Connect (OIDC) assinados por Service Account dedicada.

---

## 5. Gestão de Credenciais em Nuvem
- **Proibição de Chaves JSON Persistentes**: Não são utilizadas nem commitadas chaves estáticas de service account.
- **Application Default Credentials (ADC)** e **Workload Identity**: Em produção, todos os componentes server-side utilizam identidade gerenciada do Google Cloud.

---

## 6. Preparação para Firebase App Check com reCAPTCHA Enterprise
Para a fase posterior de hardening e proteção contra abusos:
- **Arquitetura Preparada**: O backend e as Security Rules do Firestore e Storage foram estruturados para receber o cabeçalho `X-Firebase-AppCheck`.
- **Provedor**: Será integrado o **reCAPTCHA Enterprise** para clientes web, garantindo que requisições originem exclusivamente de clientes legítimos da plataforma.
- **Sem Mecanismos Legados**: Não serão adotados tokens estáticos ou chaves compartilhadas temporárias para emular o App Check.

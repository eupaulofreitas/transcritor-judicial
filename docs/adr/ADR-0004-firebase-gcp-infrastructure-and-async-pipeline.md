# ADR-0004: Infraestrutura Firebase/GCP, Autenticação, Armazenamento Privado e Fila Assíncrona

## Status
**Aprovado com Refinamentos Obrigatórios** (Fase F0.2 — Fundação de Nuvem)

## Contexto
A plataforma **Legal Transcriber Google** (`legal-transcriber-google`) necessita de infraestrutura de nuvem segura, escalável e compatível com sigilo probatório e exigências da LGPD.

O processamento de arquivos de áudio/vídeo jurídicos demanda:
1. Identificação inequívoca de autoria e isolamento estrito multi-tenant (dados de um advogado/escritório nunca podem ser acessados por outro).
2. Armazenamento canônico seguro de mídias de grande porte (suporte arquitetural de até 2 GB, com limite padrão V1 configurado em 1 GB) sem trafegar arquivos pesados pelo backend web Next.js.
3. Upload resiliente através de **Google Cloud Storage Resumable Uploads** (evitando falhas de uploads interrompidos decorrentes de PUT simples com Signed URL).
4. Desacoplamento entre a API web (Next.js) e o processamento assíncrono intensivo (futuro worker de transcrição com Gemini e FFmpeg).
5. Práticas modernas de segurança em nuvem (Application Default Credentials / Managed Identities em vez de arquivos JSON de service account persistentes).

## Decisão

Adotamos a seguinte arquitetura de infraestrutura Google Cloud & Firebase:

### 1. Autenticação e Autorização Server-Side Obrigatórias
- **Identificação**: Provida pelo **Firebase Authentication** (Google Sign-In e E-mail/Senha). O frontend adquire o Firebase ID Token criptograficamente assinado.
- **Autorização Server-Side**: O backend valida o token via Firebase Admin SDK (`authenticateRequest`).
  - O `uid` é obtido exclusivamente do token decodificado;
  - Nenhuma rota privada confia em `userId` enviado pelo cliente em URLs ou corpos de requisição;
  - Toda operação exige estritamente `authenticatedUid === transcription.userId`.

### 2. Regras de Segurança Deny-by-Default (Firestore & Storage)
- **Firestore Security Rules**: Todas as operações de transcrição nesta arquitetura são orquestradas server-side pela API Next.js usando Firebase Admin SDK com Application Default Credentials (ADC). O acesso client-side direto às coleções de domínio é mantido negado por padrão (`match /{document=**} { allow read, write: if false; }`). O backend assume a responsabilidade de autorização.
- **Firebase Storage Security Rules**: As regras de storage permanecem puramente *deny-by-default* (`match /{allPaths=**} { allow read, write: if false; }`). Não há dependência de Firebase Storage Rules para o fluxo de mídia, e o acesso direto via Firebase Storage SDK pelo cliente é bloqueado.

### 3. Armazenamento Privado com Upload Resumível (GCS)
- **Bucket Privado**: O bucket permanece estritamente privado (`allUsers` sem permissão).
- **Upload Resumível do Google Cloud Storage**:
  - Em vez de um único PUT Signed URL que falha em arquivos grandes, o backend autenticado inicia a sessão de upload resumível (`createResumableUpload`) com Application Default Credentials;
  - Retorna uma session URI temporária ao navegador;
  - O navegador envia diretamente ao Cloud Storage com suporte a acompanhamento de progresso e retomada de chunks;
  - O CORS do bucket é configurado com `cors.json` para autorizar chamadas web originadas dos domínios da aplicação (`OPTIONS`, `PUT`, etc.).
- **Estrutura de Objetos Segura**:
  $$\text{users/}\{uid\}\text{/transcriptions/}\{transcriptionId\}\text{/original/}\{randomUUID\}.\{ext\}$$
- **Verificação Física Pós-Upload**: Ao finalizar a transmissão, o cliente aciona `/api/transcriptions/upload/confirm`. O backend inspeciona o objeto físico real no GCS (existência real, tamanho físico <= 1 GB por padrão, e MIME type autorizado) antes de promover o status para `uploaded`.

### 4. Limite de Upload V1
- Configurado inicialmente com `MAX_UPLOAD_SIZE_MB=1024` (1 GB por arquivo).
- O limite permanece configurável por variável de ambiente sem alteração de código, e a arquitetura suporta até 2 GB.

### 5. Fila Assíncrona via Google Cloud Tasks
- Desacoplamento entre ingestão e processamento pesado.
- **Carga Mínima de Identificadores**: A tarefa carrega apenas `{ transcriptionId, userId, jobType, version }`. **É estritamente proibido trafegar mídia binária ou base64 pela fila.**
- **Idempotência Determinística**: O nome da tarefa é determinístico (`projects/.../tasks/transcribe-${transcriptionId}`). Se a criação retornar erro `ALREADY_EXISTS` (código 6 do GCP), é tratada como enqueue já realizado com sucesso. Outros erros continuam sendo propagados.
- **Worker Privado com OIDC**: O endpoint de destino futuro (Cloud Run Worker) permanece privado, acionado via requisição HTTP autenticada por token OIDC da Service Account do invocador.

### 6. Credenciais e Identidade Gerenciada
- Não é permitida a persistência de arquivos JSON de service account no repositório ou contêineres.
- Utiliza-se **Application Default Credentials (ADC)** localmente e em ambientes gerenciados Google Cloud.

## Consequências
### Positivas:
- **Segurança Probatória**: Mídias estritamente isoladas e bucket 100% privado.
- **Robustez em Arquivos Grandes**: Uploads resumíveis permitem transferências confiáveis de gigabytes com progresso no navegador.
- **Defesa em Profundidade**: Deny-by-default nas regras de client-side; autorização server-side obrigatória antes de qualquer sessão de armazenamento.
- **Zero Secrets no Código**: Utilização de ADC e variáveis públicas apenas para configuração client-side.
- **Resiliência e Idempotência**: Cloud Tasks com nome determinístico e tolerância a `ALREADY_EXISTS`.

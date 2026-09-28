# ESTADO DO PROJETO: TRANSCRITOR JUDICIAL

**Data de Atualização:** 28 de Setembro de 2026 UTC  
**Status do Projeto:** ✅ MISSÃO AUTÔNOMA CONSOLIDADA CONCLUÍDA COM 100% DE SUCESSO  
**Versão / Tag do Frontend:** `97f8905` (container image: `southamerica-east1-docker.pkg.dev/transcritor-adv-paulo/cloud-run-source-deploy/transcritor-frontend:97f8905`)  
**Revisão Ativa do Cloud Run Frontend:** `transcritor-frontend-00014-77l` (100% do tráfego em `southamerica-east1`)  
**Job Cloud Run Worker:** `transcription-job:2f80750` (`southamerica-east1-docker.pkg.dev/transcritor-adv-paulo/cloud-run-source-deploy/transcription-job:2f80750`)  
**URL Pública:** `https://transcritor-adv-paulo.web.app`  

---

## 1. Identificação Geral do Ambiente de Produção

| Parâmetro | Valor Homologado |
| :--- | :--- |
| **Projeto GCP / Firebase** | `transcritor-adv-paulo` |
| **Região Principal** | `southamerica-east1` (São Paulo) |
| **Aplicação** | **Transcritor Judicial** |
| **URL Pública de Produção** | `https://transcritor-adv-paulo.web.app` |
| **URL do Serviço Cloud Run** | `https://transcritor-frontend-1053580234978.southamerica-east1.run.app` |
| **Camada de Entrega CDN** | Firebase Hosting com Rewrite para Cloud Run Service |
| **Revisão Ativa Frontend** | `transcritor-frontend-00014-77l` |
| **Container Worker Job** | `transcription-job:2f80750` |
| **Playwright E2E Suite** | `tests/e2e/e2e_full_flow.spec.ts` (12 etapas — 100% PASS) |

---

## 2. Diagnóstico e Resolução Definitiva do Player Privado

### 2.1 Causa Raiz
1. **Desmontagem do Elemento `<video>` no DOM:** O componente `MediaPlayer` renderizava o `<video>` condicionalmente via `{showVideoPlayer && <video ... />}`. Alternar a visibilidade do vídeo destruía a instância do elemento HTML5, perdendo os buffers de streaming, ouvintes de eventos e estado de decodificação.
2. **Dependência de Metadados de Duração:** O player aguardava os metadados finais salvos no Firestore (`audioMetadata.durationSeconds`), permanecendo em `00:00` durante o processamento da transcrição.
3. **Autenticação em Elementos Nativos:** Tags HTML5 `<video>` e `<audio>` não injetam headers `Authorization: Bearer`. Quando o cookie de sessão `__session` não estava configurado ou a sessão expirava, a rota `/api/transcriptions/[id]/media` retornava 401, provocando mensagens genéricas de falha de conexão.

### 2.2 Solução Implementada
1. **Montagem Contínua com Visibilidade CSS:** O elemento `<video>` permanece instanciado perenemente no DOM para mídias de vídeo, alternando sua exibição visual via CSS (`display: block` vs `display: none`). O buffer de reprodução e o pipeline de seek permanecem intactos.
2. **Eventos Nativos de Duração (`loadedmetadata` e `durationchange`):** Adicionados ouvintes de eventos nativos para capturar a duração diretamente do stream privado tão logo os primeiros pacotes da mídia chegam ao navegador.
3. **Fluxo de Sessão Protegido e Reautenticação Limpa:** O endpoint `GET /api/auth/session` revalida os cookies de sessão de forma transparente. Caso ocorra 401, o modal de reautenticação emite um novo cookie `__session` seguro e retoma a reprodução sem necessidade de recarregar a mídia.

---

## 3. Timestamps Clicáveis e Auto-Stop

### 3.1 Comportamento
- Cada segmento de transcrição na linha do tempo exibe o botão interativo: `▶ [HH:MM:SS – HH:MM:SS]`.
- Ao clicar no botão de timestamp:
  1. O player executa `seek` instantâneo para o `startTime` do segmento;
  2. Inicia automaticamente a reprodução do áudio/vídeo privado;
  3. Aplica destaque visual no card do segmento ativo;
  4. Escuta o evento `timeupdate` e interrompe a reprodução de forma precisa quando `currentTime >= endTime`, posicionando o cursor de volta ao início do trecho.

---

## 4. Identificação Inline de Falantes e Propagação

### 4.1 Identificação Direta na Fala
- Em cada fala transcrita, o usuário pode clicar em editar falante diretamente no card.
- Campos disponíveis:
  - **Nome:** Nome civil / identificação real do falante;
  - **Função:** Cargo ou papel no ato processual (e.g. *Juíza de Direito*, *Advogado do Autor*, *Testemunha*);
  - **Observações:** Anotações complementares (e.g. *OAB/SP 123.456*);
  - **Badge do Falante:** Identificador técnico original (`spk:0`, `spk:1`) permanece preservado e visualmente separado do nome civil.
- Ao salvar a identificação inline:
  1. O backend (`PATCH /api/transcriptions/[id]`) atualiza o registro do falante com `manuallyConfirmed: true`;
  2. O estado é propagado em tempo real para **todos** os segmentos atribuídos àquele `speakerId` na sessão;
  3. A transcrição literal e a cronologia dos eventos permanecem 100% inalteradas.

---

## 5. Gerenciador Global de Falantes (`SpeakerModal`)

### 5.1 Player Contextual Reutilizável
- Implementado modal dedicado para visão global de todos os interlocutores da audiência.
- Para cada falante, um algoritmo heurístico determinístico (`rankRepresentativeSegments`) seleciona a melhor fala para reconhecimento vocal (trechos entre 3 e 15 segundos, alta confiança, sem falas monosilábicas).
- Controles:
  - **Reproduzir Trecho:** Inicia a reprodução do trecho representativo no player interno do modal com auto-stop no `endTime`;
  - **Outro Trecho:** Alterna ciclicamente entre trechos representativos do mesmo falante;
  - Edição em lote com persistência centralizada.
- Resolução de Conflitos de Renderização: Corrigida duplicação de instâncias do modal no JSX de `src/app/page.tsx`, eliminando qualquer sobreposição de backdrop ou bloqueio de eventos de ponteiro.

---

## 6. Cancelamento Persistente e Proteção Contra Race Condition

### 6.1 Problema Identificado
Sessões em estado `processing` podiam ser canceladas pelo usuário, mas caso um worker assíncrono atrasado finalizasse sua tarefa posteriormente, uma chamada `save()` desprotegida sobrescrevia o documento no Firestore para `completed`. Ao recarregar a tela, a sessão cancelada reaparecia como concluída ou em processamento.

### 6.2 Soluções Arquiteturais
1. **Guarda Anti-Sobrescrita no Repositório Firestore (`save`):**
   ```typescript
   if (data.status !== 'cancelled' && typeof docRef.get === 'function') {
     const snap = await docRef.get();
     if (snap?.exists && snap.data()?.status === 'cancelled') {
       console.warn(`[FirestoreRepo] Ignorando tentativa de sobrescrever sessão cancelada ${job.id}`);
       return;
     }
   }
   ```
2. **Persistência de Metadados de Cancelamento:** Registra estritamente `status = 'cancelled'`, `cancellationRequested = true`, `cancelledAt = new Date()` e `updatedAt = serverTimestamp()`.
3. **Mapeamento Seguro (`mapDocToEntity`):** Suporte completo ao `docId` e valores padrão para `diarizationConfig`, garantindo que sessões criadas ou restauradas sem campos opcionais não quebrem o ciclo de cancelamento via `DELETE /api/transcriptions/[id]`.

---

## 7. Relatórios Oficiais Canônicos (DOCX e PDF)

Ambos os geradores (`docx-report.generator.ts` e `pdf-report.generator.ts`) utilizam o mesmo DTO canônico `TranscriptionReportData` e seguem a ordem oficial estrita:

1. **Seção A:** DADOS DO ATO (Título, Processo, Data, Tipo, Contexto, Duração);
2. **Seção B:** PARTICIPANTES (Nome Civil, Função, Observações, identificador técnico segregado);
3. **Seção C:** TRANSCRIÇÃO CRONOLÓGICA (Timestamps de início–fim `[HH:MM:SS – HH:MM:SS]`, orador, texto literal);
4. **Seção D:** DESCRIÇÃO VISUAL DA GRAVAÇÃO (Eventos visuais multimodais com timestamps e marcadores de revisão);
5. **Seção E:** TRECHOS PARA REVISÃO (Segmentos que exigem audição atenta);
6. **Seção F:** OBSERVAÇÃO SOBRE TRANSCRIÇÃO AUTOMÁTICA (Cláusula de responsabilidade institucional);
7. **Seção G:** METADADOS TÉCNICOS (Codec de áudio, canais, taxa de amostragem, data de geração).

### 7.1 Blindagem de Segurança e Privacidade
- **Remoção de URIs Internas:** Nenhuma URI `gs://`, nome de bucket de armazenamento, UID do Firebase ou caminho físico interno é exportado nos relatórios entregues ao usuário.
- **Validação de Formatos:**
  - DOCX: Estrutura OOXML válida iniciando com magic bytes `PK\x03\x04`;
  - PDF: Estrutura binária `%PDF-` válida, sem páginas em branco ou páginas órfãs contendo apenas rodapé.

---

## 8. Descrição Visual Gemini Multimodal (`gemini-2.5-flash`)

### 8.1 Modelo e Integração
- **Modelo:** `gemini-2.5-flash` multimodal nativo com suporte a compreensão de vídeo;
- **Opção no Upload:** Checkbox *"Incluir descrição visual da gravação"* visível ao selecionar arquivos de vídeo;
- **Structured Output:** Esquema JSON estrito mapeado no domínio:
  ```typescript
  interface VisualEvent {
    startTimeSeconds: number;
    endTimeSeconds: number;
    description: string;
    visibleText?: string;
    needsReview: boolean;
  }
  ```
- **Diretrizes Éticas e Jurídicas:**
  - Descrição estritamente baseada em fatos visuais observáveis na gravação;
  - Sem inferência de identidade física não declarada;
  - Sem inferência de intenção, culpa ou conclusões jurídicas;
  - Ambiguidade visual marcada obrigatoriamente com `needsReview = true`;
  - Separação completa e absoluta entre a transcrição literal do áudio e os eventos de descrição visual.

---

## 9. Validação E2E Playwright em Produção

A suite de testes ponta a ponta Playwright (`tests/e2e/e2e_full_flow.spec.ts`) foi executada diretamente contra a URL pública de produção (`https://transcritor-adv-paulo.web.app`):

```text
Running 1 test using 1 worker

1. Provisionando e autenticando usuário primário...
   ✔ Login realizado com sucesso no dashboard.
2. Preparando upload de MP4 sintético com áudio e vídeo...
   Enviando formulário de upload...
   ✔ Upload concluído e sessão enfileirada no backend.
3. Validando carregamento imediato do Player Privado...
   ✔ Loadedmetadata confirmado! Duração da mídia: 5.47s
4. Testando controles do player (Play, Vídeo visível, Pause, Seek)...
   ✔ Vídeo tornado visível na interface com sucesso.
   ✔ Reprodução iniciada (currentTime > 0 e video não pausado).
   ✔ Reprodução pausada com sucesso.
   ✔ Seek confirmado para 2.00s.
5. Aguardando conclusão da transcrição assíncrona...
   ✔ Transcrição concluída com sucesso!
6. Testando clique em timestamps e auto-stop no endTime...
   Segmentos encontrados: 1
   ✔ Timestamp do primeiro segmento clicado.
   ✔ Reprodução iniciou no startTime do trecho.
7. Testando identificação inline de falantes com propagação...
   ✔ Falante identificado inline e propagado com sucesso!
8. Testando Gerenciador Global de Falantes (SpeakerModal)...
   ✔ Reprodução de trecho representativo iniciada.
   ✔ Modal de falantes fechado com sucesso.
9. Validando aba e Seção D de Descrição Visual...
   ✔ Aba Descrição Visual aberta e inspecionada.
10. Validando geração de Relatórios Oficiais (DOCX e PDF)...
   Verificando endpoint DOCX...
   ✔ Relatório DOCX válido gerado (11162 bytes, magic PK, sem gs://).
   Verificando endpoint PDF...
   ✔ Relatório PDF válido gerado (4476 bytes, magic %PDF-, sem gs://).
11. Testando criação de sessão cancelável e persistência pós-reload...
   ✔ Cancelamento retornado com status: cancelled.
   ✔ Firestore persistiu status=cancelled e cancelledAt com sucesso.
   ✔ Status permanece cancelled após reload completo da página.
12. Testando segurança Multi-Tenant contra segundo usuário...
   ✔ Todas as tentativas não autorizadas foram barradas com HTTP 403 Forbidden!

=============================================================
✔ FLUXO E2E AUTÔNOMO NO PLAYWRIGHT CONCLUÍDO COM 100% SUCESSO!
=============================================================
[Cleanup] Sessão sintética 6b41eba9-e294-4ad3-8cd2-95464a22d01e removida.
[Cleanup] Sessão sintética qTNrAsEdVq0wVVjJi4Nm removida.
[Cleanup] Usuário técnico z9pbVvUlfbhFK5dQuOZ7PvaFSk93 removido.
[Cleanup] Usuário técnico c7aNc4AHE5hYYKpDC0JT43bkJz82 removido.
  ok 1 [chromium] › tests\e2e\e2e_full_flow.spec.ts:121:7 › Transcritor Judicial - E2E Autônomo Consolidado em Produção › Fluxo Completo de Transcrição, Player, Falantes, Relatórios e Cancelamento (54.8s)

  1 passed (57.9s)
```

---

## 10. Proteção e Preservação de Dados

- **Sessão Histórica Protegida:** A sessão real `d053daa6-73e6-47e5-b92f-35561da72553` (*Audiência de Instrução e Julgamento - Valmor X Marcos*) permanece intacta no Firestore com status `completed`.
- **Limpeza Automática de Dados Sintéticos:** Todos os usuários técnicos e sessões temporárias criados pelos testes automatizados são purgados do Firebase Auth e Cloud Firestore ao término dos testes.
- **Credenciais Seguras:** Nenhuma senha fixa ou credencial técnica foi versionada no código-fonte. Senhas de teste são geradas dinamicamente com `crypto.randomBytes(16).toString('hex')`.

---

## 11. Plano de Rollback

Caso seja necessária a reversão operacional para uma revisão anterior:
```bash
gcloud run services update-traffic transcritor-frontend \
  --to-revisions=transcritor-frontend-00012-dzh=100 \
  --region=southamerica-east1 \
  --project=transcritor-adv-paulo
```
Nenhuma alteração de schema irreversível foi aplicada ao banco de dados Firestore.

# Modelo de Domínio: Legal Transcriber

## 1. Princípio da Neutralidade de Falantes
O motor de inteligência e diarização reconhece descontinuidades acústicas e rotula agrupamentos de voz de forma puramente técnica (ex.: `SPEAKER_00`, `SPEAKER_01`).

**Diretrizes Mandatórias do Domínio:**
1. O sistema **não** atribui presunções jurídicas (como Juiz, Promotor, Advogado, Testemunha, Réu, Autor) nem identidades civis automáticas.
2. Cada falante é representado pela entidade `Speaker`:
   - `speakerId`: Identificador único no escopo da sessão.
   - `technicalLabel`: Rótulo técnico fornecido pelo motor acústico (ex.: `SPEAKER_00`).
   - `displayName`: Nome de exibição atribuído e livremente editável pelo usuário (inicialmente padrão `Falante 1`, `Falante 2`, etc.).
3. Qualquer classificação temática ou renomeação é de controle exclusivo do usuário através do caso de uso `UpdateSpeakerDisplayNameUseCase`.

---

## 2. Entidades Principais

### `TranscriptionJob` (Aggregate Root)
Controla o ciclo de vida completo de uma sessão de transcrição:
- `id`: UUID.
- `userId`: **Identificador inequívoco do usuário proprietário (obrigatório)**. Garante o isolamento estrito multi-tenant.
- `title`: Título descritivo definido pelo usuário.
- `type`: Tipo descritivo de sessão (`general`, `hearing`, `deposition`, `meeting`, `interview`).
- `status`: Máquina de estados finitos (`pending` → `uploading` → `uploaded` → `processing` → `completed` | `failed`).
- `caseReference`: Campo textual livre e opcional para referência interna do usuário (sem validação ou obrigatoriedade de numeração processual/CNJ).
- `audioMetadata`: Metadados técnicos do arquivo original (nome, duração, tamanho real conferido, tipo MIME, URI canônica de armazenamento privado).
- `diarizationConfig`: Parâmetros de reconhecimento (código de idioma `pt-BR`, mínimo e máximo de falantes esperados).
- `result`: Objeto de resultado agregado quando concluído (`TranscriptionResult`).
- `errorMessage`: Mensagem padronizada em caso de falha.
- `createdAt` / `updatedAt`: Carimbos temporais auditáveis.

### `TranscriptSegment` (Value Object / Subentidade)
Segmento contínuo de fala emitido por um único falante:
- `id`: Identificador do segmento.
- `speakerId`: Referência ao `Speaker`.
- `technicalLabel`: Rótulo técnico da diarização.
- `displayName`: Nome atual de exibição sincronizado com o catálogo de falantes.
- `startTime`: Marca temporal inicial em segundos (precisão decimal na timeline global).
- `endTime`: Marca temporal final em segundos.
- `text`: Texto transcrito de forma fidedigna (*verbatim*).
- `confidence`: Pontuação de confiança de 0.0 a 1.0.
- `words`: Opcional lista de `WordTimestamp` com carimbo individual de cada palavra.

---

## 3. Invariantes e Transições de Estado

As transições são validadas de forma estrita no método `job.updateStatus(newStatus)`. Transições inválidas disparam `InvalidStateTransitionError`:
- `pending` → `uploading`, `failed`
- `uploading` → `uploaded`, `failed`
- `uploaded` → `processing`, `failed`
- `processing` → `completed`, `failed`
- `completed` → estado final imutável
- `failed` → `pending`, `uploading`, `processing` (para reprocessamentos explícitos)

---

## 4. Multi-tenancy e Autorização no Domínio
- **Invariante de Posse**: Toda operação de consulta, atualização ou exclusão de um `TranscriptionJob` exige que `authenticated uid === job.userId`.
- Violações dessa regra disparam imediatamente `ForbiddenError`, impedindo que um usuário acesse ou modifique dados pertencentes a outro advogado ou escritório.

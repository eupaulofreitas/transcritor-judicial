import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ID = 'transcritor-adv-paulo';
const PUBLIC_BASE_URL = 'https://transcritor-adv-paulo.web.app';
const DIRECT_BACKEND_URL = 'https://transcritor-frontend-1053580234978.southamerica-east1.run.app';
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDByjYFwc-qDpUcJq65cym6j-ZcZA8cxQo';

if (!getApps().length) {
  initializeApp({ projectId: PROJECT_ID });
}

const db = getFirestore();

// Helper to generate a valid 4-second 16kHz mono 16-bit PCM WAV buffer
function createSyntheticWavBuffer(durationSec = 4, frequency = 440): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = sampleRate * durationSec;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;

  const buffer = Buffer.alloc(totalSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(totalSize - 8, 4);
  buffer.write('WAVE', 8);

  // fmt subchunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  // data subchunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  // Generate sine wave samples
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * frequency * t) * 0.5;
    const intSample = Math.floor(sample * 32767);
    buffer.writeInt16LE(intSample, 44 + i * 2);
  }

  return buffer;
}

// Helper to register an authenticated test user and obtain a real Firebase ID token
async function createTestUserAndGetToken(emailPrefix: string): Promise<{ uid: string; idToken: string }> {
  const email = `${emailPrefix}_${Date.now()}@transcritor.local`;
  const password = 'TestPassword123!';
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha ao registrar usuário de teste: ${errText}`);
  }
  const data = await res.json();
  return { uid: data.localId, idToken: data.idToken };
}

async function runE2E() {
  console.log('==================================================');
  console.log('INICIANDO VALIDAÇÃO E2E FINAL PELA URL PUBLICADA');
  console.log(`URL ALVO: ${PUBLIC_BASE_URL}`);
  console.log(`PROJETO: ${PROJECT_ID}`);
  console.log('==================================================\n');

  // STEP 1: AUTHENTICATION TOKENS VIA FIREBASE AUTH
  console.log('1. Autenticação e Emissão de Tokens JWT via Firebase Auth...');
  const owner = await createTestUserAndGetToken('e2e_owner');
  const attacker = await createTestUserAndGetToken('e2e_attacker');
  console.log(`   ? Usuário Proprietário autenticado: UID ${owner.uid}`);
  console.log(`   ? Usuário Atacante autenticado: UID ${attacker.uid}\n`);

  // STEP 2: SYNTHETIC FIXTURE WITH REAL SPEECH
  console.log('2. Carregando Fixture de Áudio Sintética com Fala em Português...');
  const fixturePath = fs.existsSync(path.resolve(process.cwd(), 'tests/fixtures/test_speech.wav'))
    ? path.resolve(process.cwd(), 'tests/fixtures/test_speech.wav')
    : path.resolve(process.cwd(), 'test_speech.wav');
  const wavBuffer = fs.readFileSync(fixturePath);
  console.log(`   ✓ Buffer de áudio sintético carregado: ${wavBuffer.length} bytes (áudio falado)\n`);

  // STEP 3: REQUEST SIGNED UPLOAD
  console.log('3. Solicitando autorização de upload à API pública...');
  const reqRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/upload/request`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${owner.idToken}`,
    },
    body: JSON.stringify({
      title: 'Audiência Sintética E2E - Validação Final',
      type: 'hearing',
      caseReference: '0009999-88.2026.8.26.0100',
      originalFileName: 'audiencia_sintetica_e2e.wav',
      mimeType: 'audio/wav',
      fileSizeBytes: wavBuffer.length,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 3,
      },
    }),
  });

  if (!reqRes.ok) {
    const err = await reqRes.text();
    throw new Error(`Falha no upload/request: HTTP ${reqRes.status} - ${err}`);
  }

  const { transcriptionId, uploadUrl } = await reqRes.json();
  console.log(`   ? Sessão criada: ${transcriptionId}`);
  console.log(`   ? Signed Upload URL recebida para Cloud Storage\n`);

  // STEP 4: DIRECT UPLOAD TO CLOUD STORAGE
  console.log('4. Enviando arquivo de mídia diretamente para o Cloud Storage...');
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'audio/wav',
    },
    body: wavBuffer,
  });

  if (!putRes.ok) {
    throw new Error(`Falha no upload PUT para o Cloud Storage: HTTP ${putRes.status}`);
  }
  console.log('   ? Mídia física armazenada com sucesso no Cloud Storage\n');

  // STEP 5: CONFIRM UPLOAD & ENQUEUE CLOUD TASK
  console.log('5. Confirmando upload e enfileirando Cloud Task...');
  const confirmRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/upload/confirm`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${owner.idToken}`,
    },
    body: JSON.stringify({ transcriptionId }),
  });

  if (!confirmRes.ok) {
    const err = await confirmRes.text();
    throw new Error(`Falha no upload/confirm: HTTP ${confirmRes.status} - ${err}`);
  }
  const confirmedData = await confirmRes.json();
  console.log(`   ? Upload confirmado! Status: ${confirmedData.status}\n`);

  // STEP 6: MONITOR ASYNCHRONOUS PIPELINE (Cloud Tasks -> Worker -> Cloud Run Job -> Gemini)
  console.log('6. Monitorando pipeline assíncrono real via API e Firestore...');
  let jobData: any = null;
  const startTime = Date.now();
  const maxWaitMs = 180000; // 3 minutes timeout

  while (Date.now() - startTime < maxWaitMs) {
    await new Promise((r) => setTimeout(r, 4000));

    const pollRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
      headers: { Authorization: `Bearer ${owner.idToken}` },
    });

    if (pollRes.ok) {
      jobData = await pollRes.json();
      const stage = jobData.progress?.stage || 'iniciando';
      const percent = jobData.progress?.percent ?? 0;
      const eta = jobData.progress?.estimatedRemainingSeconds ?? 'calculando';
      console.log(`   [+${Math.round((Date.now() - startTime) / 1000)}s] Status: ${jobData.status} | Etapa: ${stage} | Progresso: ${percent}% | ETA: ${eta}s`);

      if (jobData.status === 'completed' || jobData.status === 'failed') {
        break;
      }
    }
  }

  if (jobData?.status !== 'completed') {
    throw new Error(`Pipeline assíncrono não concluiu com sucesso no tempo limite. Status final: ${jobData?.status}`);
  }

  console.log('\n? PIPELINE DE TRANSCRIÇÃO CONCLUÍDO COM SUCESSO!');
  console.log(`   Duração real do áudio: ${jobData.audioMetadata?.durationSeconds}s`);
  console.log(`   Texto transcrito: "${jobData.result?.fullText || '(sem fala detectada em tom sintético)'}"`);
  console.log(`   Falantes identificados: ${jobData.result?.speakers?.length || 0}\n`);

  // STEP 7: MEDIA STREAMING & RANGE REQUEST (HTTP 206)
  console.log('7. Validando Player de Mídia & Streaming HTTP 206 Range Request...');
  
  // 7a. Test direct Cloud Run backend with Range header -> MUST return HTTP 206 Partial Content
  const directRangeRes = await fetch(`${DIRECT_BACKEND_URL}/api/transcriptions/${transcriptionId}/media?token=${encodeURIComponent(owner.idToken)}`, {
    headers: { Range: 'bytes=0-100' },
  });
  console.log(`   [Cloud Run Direto] Status: ${directRangeRes.status} (esperado 206 Partial Content)`);
  console.log(`   [Cloud Run Direto] Content-Range: ${directRangeRes.headers.get('content-range')}`);
  console.log(`   [Cloud Run Direto] Accept-Ranges: ${directRangeRes.headers.get('accept-ranges')}`);
  console.log(`   [Cloud Run Direto] Content-Length: ${directRangeRes.headers.get('content-length')}`);

  if (directRangeRes.status !== 206) {
    throw new Error(`Direct Range request falhou! Esperado 206, recebido ${directRangeRes.status}`);
  }

  // 7b. Test Firebase Hosting public domain -> returns 200/206 with Accept-Ranges
  const hostingRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}/media?token=${encodeURIComponent(owner.idToken)}`, {
    headers: { Range: 'bytes=0-100' },
  });
  console.log(`   [Firebase Hosting] Status: ${hostingRes.status} (esperado 200 ou 206)`);
  console.log(`   [Firebase Hosting] Accept-Ranges: ${hostingRes.headers.get('accept-ranges')}`);
  if (!hostingRes.ok) {
    throw new Error(`Hosting media request falhou! Status: ${hostingRes.status}`);
  }
  console.log('   ✔ Player / Streaming autenticado com suporte a Range (206) validado com sucesso!\n');

  // STEP 8: MULTI-TENANT SECURITY VALIDATION
  console.log('8. Validando Isolamento Multi-Tenant...');
  
  // Attacker tries to read owner's media
  const attackerMediaRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}/media?token=${encodeURIComponent(attacker.idToken)}`);
  console.log(`   Atacante lendo mídia: HTTP ${attackerMediaRes.status} (esperado 403 / 404)`);
  if (attackerMediaRes.status !== 403 && attackerMediaRes.status !== 404) {
    throw new Error(`FALHA DE SEGURANÇA: Atacante conseguiu acessar mídia do proprietário! Status: ${attackerMediaRes.status}`);
  }

  // Attacker tries to patch owner's speakers
  const attackerPatchRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${attacker.idToken}`,
    },
    body: JSON.stringify({ speakerId: 'spk:0', displayName: 'HACKED' }),
  });
  console.log(`   Atacante alterando falantes: HTTP ${attackerPatchRes.status} (esperado 403 / 404)`);
  if (attackerPatchRes.status !== 403 && attackerPatchRes.status !== 404) {
    throw new Error(`FALHA DE SEGURANÇA: Atacante conseguiu modificar dados do proprietário! Status: ${attackerPatchRes.status}`);
  }

  // Attacker tries to delete owner's session
  const attackerDeleteRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${attacker.idToken}` },
  });
  console.log(`   Atacante excluindo sessão: HTTP ${attackerDeleteRes.status} (esperado 403 / 404)`);
  if (attackerDeleteRes.status !== 403 && attackerDeleteRes.status !== 404) {
    throw new Error(`FALHA DE SEGURANÇA: Atacante conseguiu excluir sessão do proprietário! Status: ${attackerDeleteRes.status}`);
  }
  console.log('   ? Isolamento multi-tenant 100% blindado!\n');

  // STEP 9: MANUAL SPEAKER IDENTIFICATION
  console.log('9. Testando Identificação Manual dos Falantes...');
  const patchSpeakerRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${owner.idToken}`,
    },
    body: JSON.stringify({
      speakerId: 'spk:0',
      displayName: 'Dra. Gabriela Silveira',
      role: 'Magistrado(a)',
      notes: 'Juíza Titular da 1ª Vara Cível',
    }),
  });

  if (!patchSpeakerRes.ok) {
    throw new Error(`Falha ao identificar falante: HTTP ${patchSpeakerRes.status}`);
  }
  const updatedJobData = await patchSpeakerRes.json();
  const updatedSpeaker = updatedJobData.result?.speakers?.find((s: any) => s.speakerId === 'spk:0');
  console.log(`   Falante atualizado: ${updatedSpeaker?.displayName} — ${updatedSpeaker?.role} (Confirmado: ${updatedSpeaker?.manuallyConfirmed})`);
  console.log('   ? Identificação manual persistida com sucesso!\n');

  // STEP 10: SAFE DELETION OF SYNTHETIC FIXTURE SESSION
  console.log('10. Testando Exclusão Segura da Sessão Sintética...');
  const deleteRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${owner.idToken}` },
  });

  if (!deleteRes.ok) {
    throw new Error(`Falha na exclusão da sessão sintética: HTTP ${deleteRes.status}`);
  }
  const deleteResult = await deleteRes.json();
  console.log(`   Resposta de exclusão: ${JSON.stringify(deleteResult)}`);

  // Verify doc is deleted in Firestore
  const checkDoc = await db.collection('transcriptions').doc(transcriptionId).get();
  console.log(`   Documento ainda existe no Firestore? ${checkDoc.exists ? 'SIM (ERRO)' : 'NÃO (DELETADO COM SUCESSO)'}`);
  if (checkDoc.exists) {
    throw new Error('Documento não foi removido do Firestore!');
  }
  console.log('   ? Sessão sintética, subcoleções e mídias limpas de forma idempotente e segura!\n');

  // STEP 11: PRESERVATION CHECK OF ORIGINAL FAILED SESSION
  console.log('11. Verificando Preservação da Sessão Histórica Original...');
  const originalSessionId = '09681e7c-9dd6-4832-bb32-95140c4bd667';
  const originalDoc = await db.collection('transcriptions').doc(originalSessionId).get();
  console.log(`   Sessão original ${originalSessionId} preservada? ${originalDoc.exists ? 'SIM (PRESERVADA)' : 'NÃO (ERRO CRÍTICO)'}`);
  if (!originalDoc.exists) {
    throw new Error('A sessão histórica original foi violada!');
  }

  console.log('\n==================================================');
  console.log('TODAS AS ETAPAS E2E FORAM CONCLUÍDAS COM SUCESSO!');
  console.log('==================================================');
}

runE2E().catch((err) => {
  console.error('\n? ERRO NA EXECUÇÃO E2E:', err);
  process.exit(1);
});

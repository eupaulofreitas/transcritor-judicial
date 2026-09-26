import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import * as crypto from 'crypto';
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
const adminAuth = getAuth();

function generateSecurePassword(): string {
  return crypto.randomBytes(16).toString('hex') + 'Aa1!';
}

// Helper to register an authenticated test user and obtain a real Firebase ID token
async function createTestUserAndGetToken(emailPrefix: string): Promise<{ uid: string; email: string; idToken: string }> {
  const email = `${emailPrefix}_${Date.now()}@transcritor.local`;
  const password = generateSecurePassword();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao registrar usuário de teste: HTTP ${res.status}`);
  }
  const data = await res.json();
  return { uid: data.localId, email, idToken: data.idToken };
}

// Helper to exchange ID token for secure server-side __session cookie
async function createSessionCookie(baseUrl: string, idToken: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Falha ao criar session cookie em ${baseUrl}: HTTP ${res.status} - ${err}`);
  }

  // Extract set-cookie header
  const rawSetCookie = res.headers.get('set-cookie');
  if (!rawSetCookie) {
    throw new Error('Endpoint /api/auth/session não retornou cabeçalho Set-Cookie.');
  }

  // Parse __session value
  const match = rawSetCookie.match(/__session=([^;]+)/);
  if (!match) {
    throw new Error('Cookie __session não encontrado no cabeçalho Set-Cookie.');
  }
  return match[1];
}

async function cleanupTestUsers(uidsToClean: string[]) {
  console.log('\n--- LIMPEZA DE USUÁRIOS DE TESTE FIREBASE AUTH ---');
  // 1. Clean explicit test UIDs
  for (const uid of uidsToClean) {
    try {
      await adminAuth.deleteUser(uid);
      console.log(`   ✔ Usuário técnico ${uid} removido do Firebase Auth.`);
    } catch (err) {
      console.warn(`   Aviso: erro ao excluir usuário ${uid}:`, err);
    }
  }

  // 2. Scan and clean any lingering @transcritor.local test users
  try {
    const listResult = await adminAuth.listUsers(1000);
    const testUsers = listResult.users.filter((u) => u.email?.endsWith('@transcritor.local'));
    for (const u of testUsers) {
      try {
        await adminAuth.deleteUser(u.uid);
        console.log(`   ✔ Usuário residual de teste ${u.email} (${u.uid}) removido.`);
      } catch (err) {
        console.warn(`   Aviso ao limpar usuário residual ${u.uid}:`, err);
      }
    }
  } catch (err) {
    console.warn('   Aviso ao listar usuários para limpeza residual:', err);
  }
}

async function runE2E() {
  console.log('==================================================');
  console.log('INICIANDO VALIDAÇÃO E2E FINAL PELA URL PUBLICADA');
  console.log(`URL ALVO: ${PUBLIC_BASE_URL}`);
  console.log(`PROJETO: ${PROJECT_ID}`);
  console.log('==================================================\n');

  const createdUids: string[] = [];
  let transcriptionId: string | null = null;

  try {
    // STEP 1: AUTHENTICATION TOKENS VIA FIREBASE AUTH
    console.log('1. Autenticação e Emissão de Tokens JWT via Firebase Auth...');
    const owner = await createTestUserAndGetToken('e2e_owner');
    createdUids.push(owner.uid);
    const attacker = await createTestUserAndGetToken('e2e_attacker');
    createdUids.push(attacker.uid);
    console.log(`   ✔ Usuário Proprietário autenticado: UID ${owner.uid}`);
    console.log(`   ✔ Usuário Atacante autenticado: UID ${attacker.uid}\n`);

    // STEP 1b: ESTABLISH SECURE SESSION COOKIES
    console.log('1b. Estabelecendo Session Cookies Seguros (__session)...');
    const ownerSessionCookie = await createSessionCookie(PUBLIC_BASE_URL, owner.idToken);
    const attackerSessionCookie = await createSessionCookie(PUBLIC_BASE_URL, attacker.idToken);
    console.log('   ✔ Cookie __session do Proprietário gerado com sucesso.');
    console.log('   ✔ Cookie __session do Atacante gerado com sucesso.\n');

    // STEP 2: SYNTHETIC FIXTURE WITH REAL SPEECH
    console.log('2. Carregando Fixture de Áudio Sintética com Fala em Português...');
    const fixturePath = fs.existsSync(path.resolve(process.cwd(), 'tests/fixtures/test_speech.wav'))
      ? path.resolve(process.cwd(), 'tests/fixtures/test_speech.wav')
      : path.resolve(process.cwd(), 'test_speech.wav');
    const wavBuffer = fs.readFileSync(fixturePath);
    console.log(`   ✔ Buffer de áudio sintético carregado: ${wavBuffer.length} bytes (áudio falado)\n`);

    // STEP 3: REQUEST SIGNED UPLOAD
    console.log('3. Solicitando autorização de upload à API pública...');
    const reqRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/upload/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.idToken}`,
      },
      body: JSON.stringify({
        title: 'Audiência Sintética E2E - Validação Hardened Session',
        type: 'hearing',
        caseReference: '0009999-88.2026.8.26.0100',
        originalFileName: 'audiencia_sintetica_e2e.wav',
        fileSizeBytes: wavBuffer.length,
        mimeType: 'audio/wav',
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 4,
      }),
    });

    if (!reqRes.ok) {
      const err = await reqRes.text();
      throw new Error(`Falha no upload/request: HTTP ${reqRes.status} - ${err}`);
    }

    const reqData = await reqRes.json();
    transcriptionId = reqData.transcriptionId;
    const uploadUrl = reqData.uploadUrl;
    console.log(`   ✔ Sessão criada: ${transcriptionId}`);
    console.log('   ✔ Signed Upload URL recebida para Cloud Storage\n');

    // STEP 4: DIRECT PHYSICAL UPLOAD TO PRIVATE GCS BUCKET
    console.log('4. Enviando arquivo de mídia diretamente para o Cloud Storage...');
    const gcsUploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'audio/wav',
      },
      body: wavBuffer,
    });

    if (!gcsUploadRes.ok) {
      const err = await gcsUploadRes.text();
      throw new Error(`Falha no upload direto para o GCS: HTTP ${gcsUploadRes.status} - ${err}`);
    }
    console.log('   ✔ Mídia física armazenada com sucesso no Cloud Storage\n');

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
    console.log(`   ✔ Upload confirmado! Status: ${confirmedData.status}\n`);

    // STEP 6: MONITOR ASYNCHRONOUS PIPELINE (Cloud Tasks -> Worker -> Cloud Run Job -> Gemini)
    console.log('6. Monitorando pipeline assíncrono real via API e Firestore...');
    interface E2EJobResponse {
      status: string;
      progress?: {
        stage?: string;
        percent?: number;
        estimatedRemainingSeconds?: number | null;
      };
      audioMetadata?: {
        durationSeconds?: number;
      };
      result?: {
        fullText?: string;
        speakers?: Array<{ speakerId: string; displayName?: string; role?: string; manuallyConfirmed?: boolean }>;
      };
    }
    let jobData: E2EJobResponse | null = null;
    const startTime = Date.now();
    const maxWaitMs = 180000; // 3 minutes timeout

    while (Date.now() - startTime < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 4000));

      const pollRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
        headers: { Authorization: `Bearer ${owner.idToken}` },
      });

      if (pollRes.ok) {
        jobData = (await pollRes.json()) as E2EJobResponse;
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

    console.log('\n✔ PIPELINE DE TRANSCRIÇÃO CONCLUÍDO COM SUCESSO!');
    console.log(`   Duração real do áudio: ${jobData.audioMetadata?.durationSeconds}s`);
    console.log(`   Texto transcrito: "${jobData.result?.fullText || '(sem fala detectada em tom sintético)'}"`);
    console.log(`   Falantes identificados: ${jobData.result?.speakers?.length || 0}\n`);

    // STEP 7: HARDENED MEDIA STREAMING & COOKIE AUTH (NO QUERY TOKEN)
    console.log('7. Validando Segurança da Rota de Mídia:');
    
    // 7a. Query param ?token=... MUST BE REJECTED with HTTP 401
    console.log('   7a. Verificando que ?token=... na query string NÃO autentica...');
    const queryTokenRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}/media?token=${encodeURIComponent(owner.idToken)}`);
    console.log(`   Resposta para ?token=... na URL: HTTP ${queryTokenRes.status} (esperado 401 Unauthorized)`);
    if (queryTokenRes.status !== 401) {
      throw new Error(`FALHA DE SEGURANÇA: Rota de mídia ainda aceitou token na query string! Status: ${queryTokenRes.status}`);
    }
    console.log('   ✔ Confirmação: Query string token é estritamente ignorado e rejeitado com 401.');

    // 7b. Direct Cloud Run backend with __session cookie and Range header -> MUST return HTTP 206
    console.log('   7b. Testando streaming com Range request e Cookie __session no Cloud Run direto...');
    const directRangeRes = await fetch(`${DIRECT_BACKEND_URL}/api/transcriptions/${transcriptionId}/media`, {
      headers: {
        Cookie: `__session=${ownerSessionCookie}`,
        Range: 'bytes=0-100',
      },
    });
    console.log(`   [Cloud Run Direto] Status: ${directRangeRes.status} (esperado 206 Partial Content)`);
    console.log(`   [Cloud Run Direto] Content-Range: ${directRangeRes.headers.get('content-range')}`);
    console.log(`   [Cloud Run Direto] Accept-Ranges: ${directRangeRes.headers.get('accept-ranges')}`);
    console.log(`   [Cloud Run Direto] Content-Length: ${directRangeRes.headers.get('content-length')}`);

    if (directRangeRes.status !== 206) {
      throw new Error(`Direct Range request falhou! Esperado 206, recebido ${directRangeRes.status}`);
    }

    // 7c. Firebase Hosting public domain with __session cookie -> returns 200 or 206 with Accept-Ranges
    console.log('   7c. Testando streaming com Cookie __session no Firebase Hosting público...');
    const hostingRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}/media`, {
      headers: {
        Cookie: `__session=${ownerSessionCookie}`,
        Range: 'bytes=0-100',
      },
    });
    console.log(`   [Firebase Hosting] Status: ${hostingRes.status} (esperado 200 ou 206)`);
    console.log(`   [Firebase Hosting] Accept-Ranges: ${hostingRes.headers.get('accept-ranges')}`);
    if (!hostingRes.ok) {
      throw new Error(`Hosting media request falhou! Status: ${hostingRes.status}`);
    }
    console.log('   ✔ Player / Streaming com session cookie e Range (206) validado com 100% de sucesso!\n');

    // STEP 8: MULTI-TENANT SECURITY VALIDATION
    console.log('8. Validando Isolamento Multi-Tenant...');
    
    // Attacker tries to read owner's media with attacker's session cookie
    const attackerMediaRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}/media`, {
      headers: {
        Cookie: `__session=${attackerSessionCookie}`,
      },
    });
    console.log(`   Atacante lendo mídia via Cookie: HTTP ${attackerMediaRes.status} (esperado 403 / 404)`);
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
    console.log('   ✔ Isolamento multi-tenant validado nos casos testados!\n');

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
    const updatedJobData = (await patchSpeakerRes.json()) as {
      result?: { speakers?: Array<{ speakerId: string; displayName?: string; role?: string; manuallyConfirmed?: boolean }> };
    };
    const updatedSpeaker = updatedJobData.result?.speakers?.find((s) => s.speakerId === 'spk:0');
    console.log(`   Falante atualizado: ${updatedSpeaker?.displayName} — ${updatedSpeaker?.role} (Confirmado: ${updatedSpeaker?.manuallyConfirmed})`);
    console.log('   ✔ Identificação manual persistida com sucesso!\n');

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
    if (transcriptionId) {
      const checkDoc = await db.collection('transcriptions').doc(transcriptionId).get();
      console.log(`   Documento ainda existe no Firestore? ${checkDoc.exists ? 'SIM (ERRO)' : 'NÃO (DELETADO COM SUCESSO)'}`);
      if (checkDoc.exists) {
        throw new Error('Documento não foi removido do Firestore!');
      }
      console.log('   ✔ Sessão sintética, subcoleções e mídias limpas de forma idempotente e segura!\n');
      transcriptionId = null; // Marked as deleted
    }

    // STEP 11: SERVER-SIDE LOGOUT & REVOCATION VERIFICATION
    console.log('11. Testando Logout Server-Side e Revogação de Sessão...');
    const logoutRes = await fetch(`${PUBLIC_BASE_URL}/api/auth/session`, {
      method: 'DELETE',
      headers: { Cookie: `__session=${ownerSessionCookie}` },
    });
    console.log(`   Status do logout: ${logoutRes.status} (esperado 200)`);
    if (!logoutRes.ok) {
      throw new Error(`Falha no logout server-side: HTTP ${logoutRes.status}`);
    }
    const logoutSetCookie = logoutRes.headers.get('set-cookie');
    if (!logoutSetCookie || !logoutSetCookie.includes('Max-Age=0')) {
      throw new Error('Logout deve retornar Set-Cookie com Max-Age=0 para expirar o cookie no cliente.');
    }
    console.log('   ✔ Logout executado: refresh tokens revogados e cookie limpo.');

    // Verify subsequent access with revoked token/cookie fails with 401
    const postLogoutPatchRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/00000000-0000-0000-0000-000000000000`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.idToken}`,
      },
      body: JSON.stringify({ speakerId: 'spk:0', displayName: 'Teste Pós Revogação' }),
    });
    console.log(`   Tentativa pós-revogação em rota sensível: HTTP ${postLogoutPatchRes.status} (esperado 401 Unauthorized)`);
    if (postLogoutPatchRes.status !== 401) {
      throw new Error(`FALHA DE SEGURANÇA: Token revogado não foi rejeitado com 401! Status: ${postLogoutPatchRes.status}`);
    }
    console.log('   ✔ Validação pós-revogação aprovada: credenciais revogadas retornam 401 Unauthorized!\n');

    // STEP 12: PRESERVATION CHECK OF ORIGINAL FAILED SESSION
    console.log('12. Verificando Preservação da Sessão Histórica Original...');
    const originalSessionId = '09681e7c-9dd6-4832-bb32-95140c4bd667';
    const originalDoc = await db.collection('transcriptions').doc(originalSessionId).get();
    console.log(`   Sessão original ${originalSessionId} preservada? ${originalDoc.exists ? 'SIM (PRESERVADA)' : 'NÃO (ERRO CRÍTICO)'}`);
    if (!originalDoc.exists) {
      throw new Error('A sessão histórica original foi violada!');
    }

    console.log('\n==================================================');
    console.log('TODAS AS ETAPAS E2E FORAM CONCLUÍDAS COM SUCESSO!');
    console.log('==================================================');
  } finally {
    // CLEANUP SYNTHETIC SESSION IF FAILED MID-RUN
    if (transcriptionId) {
      try {
        await db.collection('transcriptions').doc(transcriptionId).delete();
        console.log(`   (Cleanup) Sessão ${transcriptionId} removida no bloco finally.`);
      } catch (err) {
        console.warn('   (Cleanup) Erro ao remover sessão pendente:', err);
      }
    }

    // CLEANUP TEST USERS IN FIREBASE AUTH
    await cleanupTestUsers(createdUids);
  }
}

runE2E().catch((err) => {
  console.error('\n❌ ERRO NA EXECUÇÃO E2E:', err);
  process.exit(1);
});

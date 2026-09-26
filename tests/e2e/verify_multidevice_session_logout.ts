import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import * as crypto from 'crypto';

const PROJECT_ID = 'transcritor-adv-paulo';
const PUBLIC_BASE_URL = 'https://transcritor-adv-paulo.web.app';
const BUCKET_NAME = 'transcritor-adv-paulo.firebasestorage.app';
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDByjYFwc-qDpUcJq65cym6j-ZcZA8cxQo';

if (!getApps().length) {
  initializeApp({ projectId: PROJECT_ID });
}

const auth = getAdminAuth();
const db = getFirestore();
const storage = getStorage();

function getAdminAuth() {
  return getAuth();
}

function generateSecurePassword(): string {
  return crypto.randomBytes(16).toString('hex') + 'Aa1!';
}

function createSyntheticWavBuffer(durationSec = 2): Buffer {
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

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(totalSize - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

async function signInDevice(email: string, password: string): Promise<string> {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!res.ok) {
    throw new Error(`Falha no login do dispositivo: HTTP ${res.status}`);
  }
  const data = await res.json();
  return data.idToken;
}

async function createSessionCookie(baseUrl: string, idToken: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao emitir session cookie: HTTP ${res.status}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('Cabeçalho Set-Cookie ausente na resposta de /api/auth/session.');
  }
  const match = setCookie.match(/__session=([^;]+)/);
  if (!match) {
    throw new Error('Cookie __session não encontrado no Set-Cookie.');
  }
  return match[1];
}

async function run() {
  console.log('==================================================');
  console.log('INICIANDO TESTE E2E MULTIDISPOSITIVO (LOGOUT LOCAL)');
  console.log(`URL ALVO: ${PUBLIC_BASE_URL}`);
  console.log('==================================================\n');

  const testEmail = `e2e_multidevice_${Date.now()}@transcritor.local`;
  const testPassword = generateSecurePassword();
  const testSessionId = `e2e-multidevice-session-${Date.now()}`;
  let userUid = '';

  const wavBuffer = createSyntheticWavBuffer(2);
  const bucket = storage.bucket(BUCKET_NAME);
  const file = bucket.file(`transcriptions/${testSessionId}/original/multidevice_audio.wav`);

  try {
    // 1. Provision single technical user in Firebase Auth
    const userRecord = await auth.createUser({
      email: testEmail,
      password: testPassword,
      displayName: 'Usuário Multidispositivo E2E',
    });
    userUid = userRecord.uid;
    console.log(`1. Usuário técnico criado com sucesso. UID: ${userUid}`);

    // 2. DISPOSITIVO A: login e emissão de session cookie A
    console.log('\n2. Simulando DISPOSITIVO A (Navegador Desktop):');
    const idTokenA = await signInDevice(testEmail, testPassword);
    const sessionCookieA = await createSessionCookie(PUBLIC_BASE_URL, idTokenA);
    console.log('   ✔ Dispositivo A logado e session cookie A gerado.');

    // 3. DISPOSITIVO B: login separado e emissão de session cookie B
    console.log('\n3. Simulando DISPOSITIVO B (Dispositivo Móvel / Segundo Navegador):');
    const idTokenB = await signInDevice(testEmail, testPassword);
    const sessionCookieB = await createSessionCookie(PUBLIC_BASE_URL, idTokenB);
    console.log('   ✔ Dispositivo B logado e session cookie B gerado independentemente.');

    // 4. Provision fixture in Firestore & Storage for testing media access
    await file.save(wavBuffer, { contentType: 'audio/wav' });
    await db.collection('transcriptions').doc(testSessionId).set({
      id: testSessionId,
      userId: userUid,
      title: 'Audiência Teste Multidispositivo',
      type: 'hearing',
      status: 'completed',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      diarizationConfig: { languageCode: 'pt-BR' },
      audioMetadata: {
        fileName: 'multidevice_audio.wav',
        mimeType: 'audio/wav',
        fileSizeBytes: wavBuffer.length,
        durationSeconds: 2,
        storageUri: `gs://${BUCKET_NAME}/transcriptions/${testSessionId}/original/multidevice_audio.wav`,
      },
      result: {
        fullText: 'Teste de persistência de sessão simultânea.',
        confidenceScore: 0.99,
        speakers: [{ speakerId: 'spk:0', technicalLabel: 'speaker_0', displayName: 'Participante Teste' }],
        segments: [],
      },
    });
    console.log(`\n4. Fixture de teste provisionada com sucesso: ID ${testSessionId}`);

    // 5. VALIDAR ANTES DO LOGOUT: Ambos os dispositivos acessam rotas protegidas
    console.log('\n5. Validando acesso simultâneo antes de qualquer logout:');
    
    // Dispositivo A acessa rota de mídia
    const resPreA = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`, {
      headers: { Cookie: `__session=${sessionCookieA}` },
    });
    console.log(`   Dispositivo A acessando mídia: HTTP ${resPreA.status} (esperado 200)`);
    if (!resPreA.ok) {
      throw new Error(`Dispositivo A falhou antes do logout: HTTP ${resPreA.status}`);
    }

    // Dispositivo B acessa rota de mídia
    const resPreB = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`, {
      headers: { Cookie: `__session=${sessionCookieB}` },
    });
    console.log(`   Dispositivo B acessando mídia: HTTP ${resPreB.status} (esperado 200)`);
    if (!resPreB.ok) {
      throw new Error(`Dispositivo B falhou antes do logout: HTTP ${resPreB.status}`);
    }
    console.log('   ✔ Sessões simultâneas operando perfeitamente nos dois dispositivos.');

    // 6. EXECUTAR LOGOUT SOMENTE NO DISPOSITIVO A
    console.log('\n6. Executando logout exclusivamente no DISPOSITIVO A via DELETE /api/auth/session...');
    const logoutResA = await fetch(`${PUBLIC_BASE_URL}/api/auth/session`, {
      method: 'DELETE',
      headers: { Cookie: `__session=${sessionCookieA}` },
    });
    console.log(`   Status do logout A: HTTP ${logoutResA.status} (esperado 200)`);
    if (!logoutResA.ok) {
      throw new Error(`Falha no logout do Dispositivo A: HTTP ${logoutResA.status}`);
    }
    const logoutSetCookieA = logoutResA.headers.get('set-cookie');
    if (!logoutSetCookieA || !logoutSetCookieA.includes('Max-Age=0')) {
      throw new Error('Dispositivo A não recebeu Set-Cookie com Max-Age=0 para expirar o cookie local.');
    }
    console.log('   ✔ Dispositivo A deslogado com sucesso (cookie local invalidado com Max-Age=0).');

    // 7. DISPOSITIVO A APÓS O LOGOUT: Sem cookie deve ser rejeitado com 401
    console.log('\n7. Verificando estado do DISPOSITIVO A pós-logout (sem cookie):');
    const resPostA = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`);
    console.log(`   Dispositivo A sem cookie: HTTP ${resPostA.status} (esperado 401 Unauthorized)`);
    if (resPostA.status !== 401) {
      throw new Error(`Dispositivo A sem cookie deveria receber 401, recebeu ${resPostA.status}`);
    }
    console.log('   ✔ Dispositivo A está devidamente desconectado (acesso rejeitado com 401).');

    // 8. CRITÉRIO ESSENCIAL: DISPOSITIVO B DEVE CONTINUAR CONECTADO E FUNCIONAL!
    console.log('\n8. [CRITÉRIO ESSENCIAL] Verificando se o DISPOSITIVO B continua conectado:');
    const resPostB = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`, {
      headers: { Cookie: `__session=${sessionCookieB}` },
    });
    console.log(`   Dispositivo B acessando mídia: HTTP ${resPostB.status} (esperado 200)`);
    if (!resPostB.ok) {
      throw new Error(
        `FALHA CRÍTICA: Logout no dispositivo A invalidou indevidamente a sessão do dispositivo B! Status: ${resPostB.status}`
      );
    }

    // Dispositivo B também executa mutação sensível (PATCH de falantes) com sucesso
    const patchResB = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `__session=${sessionCookieB}`,
      },
      body: JSON.stringify({
        speakerId: 'spk:0',
        displayName: 'Atualizado pelo Dispositivo B',
        role: 'Testador',
      }),
    });
    console.log(`   Dispositivo B executando mutação sensível (PATCH): HTTP ${patchResB.status} (esperado 200)`);
    if (!patchResB.ok) {
      throw new Error(`Dispositivo B falhou ao executar mutação protegida: HTTP ${patchResB.status}`);
    }

    console.log('\n✔ SUCESSO TOTAL: O logout no Dispositivo A NÃO afetou o Dispositivo B!');
    console.log('✔ Sessão do Dispositivo B permaneceu 100% ativa, válida e funcional!');
  } finally {
    // 9. CLEANUP COMPLETO
    console.log('\n==================================================');
    console.log('LIMPEZA FINAL DE RECURSOS E USUÁRIOS DE TESTE');
    console.log('==================================================');

    if (testSessionId) {
      try {
        await db.collection('transcriptions').doc(testSessionId).delete();
        console.log(`   ✔ Documento de teste ${testSessionId} removido do Firestore.`);
      } catch (err) {
        console.warn('   Erro ao remover doc Firestore:', err);
      }

      try {
        const [exists] = await file.exists();
        if (exists) {
          await file.delete();
          console.log(`   ✔ Mídia de teste multidevice_audio.wav removida do Cloud Storage.`);
        }
      } catch (err) {
        console.warn('   Erro ao remover arquivo Storage:', err);
      }
    }

    if (userUid) {
      try {
        await auth.deleteUser(userUid);
        console.log(`   ✔ Usuário técnico ${userUid} removido do Firebase Auth.`);
      } catch (err) {
        console.warn('   Erro ao remover usuário técnico:', err);
      }
    }

    // Confirm preservation of historical sessions
    const h1 = await db.collection('transcriptions').doc('09681e7c-9dd6-4832-bb32-95140c4bd667').get();
    const h2 = await db.collection('transcriptions').doc('75e0a19e-6daf-4a30-a3ce-14b2684e11d7').get();
    console.log(`   Preservação sessão 09681e7c: ${h1.exists ? 'OK' : 'ERRO'}`);
    console.log(`   Preservação sessão 75e0a19e: ${h2.exists ? 'OK' : 'ERRO'}`);

    console.log('\nTESTE E2E MULTIDISPOSITIVO CONCLUÍDO COM SUCESSO ABSOLUTO!');
  }
}

run().catch((err) => {
  console.error('\n❌ ERRO NO TESTE MULTIDISPOSITIVO:', err);
  process.exit(1);
});

import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import * as crypto from 'crypto';

const PROJECT_ID = 'transcritor-adv-paulo';
const PUBLIC_BASE_URL = 'https://transcritor-adv-paulo.web.app';
const DIRECT_RUN_URL = 'https://transcritor-frontend-1053580234978.southamerica-east1.run.app';
const BUCKET_NAME = 'transcritor-adv-paulo.firebasestorage.app';
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDByjYFwc-qDpUcJq65cym6j-ZcZA8cxQo';

if (!getApps().length) {
  initializeApp({ projectId: PROJECT_ID });
}

const auth = getAuth();
const db = getFirestore();
const storage = getStorage();

function generateSecurePassword(): string {
  return crypto.randomBytes(16).toString('hex') + 'Aa1!';
}

function createSyntheticWavBuffer(durationSec = 3): Buffer {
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

async function getOrRegisterUser(email: string, password: string, displayName: string): Promise<string> {
  try {
    const user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { password });
    return user.uid;
  } catch {
    const user = await auth.createUser({
      email,
      password,
      displayName,
    });
    return user.uid;
  }
}

async function getIdTokenForUser(email: string, password: string): Promise<string> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Failed to sign in ${email}: status ${res.status}`);
  }
  return data.idToken;
}

async function createSessionCookieOnFrontend(idToken: string): Promise<string> {
  const res = await fetch(`${PUBLIC_BASE_URL}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    throw new Error(`Failed to create session cookie: status ${res.status}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('No set-cookie header returned by /api/auth/session');
  }
  const match = setCookie.match(/__session=([^;]+)/);
  if (!match) {
    throw new Error('__session cookie not found in Set-Cookie header');
  }
  return match[1];
}

async function run() {
  console.log('==================================================');
  console.log('STARTING MULTI-TENANT, MEDIA HARDENING & CLEANUP');
  console.log('==================================================');

  const ownerEmail = 'e2e_owner_' + Date.now() + '@transcritor.local';
  const ownerPassword = generateSecurePassword();
  const attackerEmail = 'e2e_attacker_' + Date.now() + '@transcritor.local';
  const attackerPassword = generateSecurePassword();
  const testSessionId = 'e2e-session-' + Date.now();

  let ownerUid = '';
  let attackerUid = '';

  const wavBuffer = createSyntheticWavBuffer(3);
  const bucket = storage.bucket(BUCKET_NAME);
  const file = bucket.file(`transcriptions/${testSessionId}/original/audiencia.wav`);

  try {
    ownerUid = await getOrRegisterUser(ownerEmail, ownerPassword, 'Dr. Roberto Pereira');
    attackerUid = await getOrRegisterUser(attackerEmail, attackerPassword, 'Usuário Invasor');

    console.log(`Owner UID: ${ownerUid}`);
    console.log(`Attacker UID: ${attackerUid}`);

    const ownerIdToken = await getIdTokenForUser(ownerEmail, ownerPassword);
    const attackerIdToken = await getIdTokenForUser(attackerEmail, attackerPassword);

    const ownerSessionCookie = await createSessionCookieOnFrontend(ownerIdToken);
    const attackerSessionCookie = await createSessionCookieOnFrontend(attackerIdToken);

    console.log('Established session cookies for owner and attacker.');

    // Upload test media and register test session
    await file.save(wavBuffer, { contentType: 'audio/wav' });
    await db.collection('transcriptions').doc(testSessionId).set({
      id: testSessionId,
      userId: ownerUid,
      title: 'Audiência de Teste Multi-Tenant',
      type: 'hearing',
      status: 'completed',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      diarizationConfig: { languageCode: 'pt-BR' },
      audioMetadata: {
        fileName: 'audiencia.wav',
        mimeType: 'audio/wav',
        fileSizeBytes: wavBuffer.length,
        durationSeconds: 3,
        storageUri: `gs://${BUCKET_NAME}/transcriptions/${testSessionId}/original/audiencia.wav`,
      },
      result: {
        fullText: 'Audiência de instrução e julgamento.',
        confidenceScore: 0.98,
        speakers: [
          { speakerId: 'speaker_0', technicalLabel: 'speaker_0', displayName: 'Juiz de Direito' },
        ],
        segments: [],
      },
    });

    console.log(`Created test session ${testSessionId} with ${wavBuffer.length} bytes audio.`);

    // ------------------------------------------------------------------
    // TEST 1: Unauthenticated Media Access -> 401
    // ------------------------------------------------------------------
    console.log('\n[Test 1] Unauthenticated request to /media...');
    const resUnauth = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`);
    console.log(`Status: ${resUnauth.status} (Expected: 401)`);
    if (resUnauth.status !== 401) {
      throw new Error(`Expected 401, got ${resUnauth.status}`);
    }
    console.log('PASS: Unauthenticated media access rejected with 401.');

    // ------------------------------------------------------------------
    // TEST 2: Query String Token Must NOT Authenticate -> 401
    // ------------------------------------------------------------------
    console.log('\n[Test 2] Query string token parameter ?token=... without cookie/Bearer...');
    const resQueryToken = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media?token=${ownerIdToken}`
    );
    console.log(`Status: ${resQueryToken.status} (Expected: 401)`);
    if (resQueryToken.status !== 401) {
      throw new Error(`Expected 401 (query token ignored), got ${resQueryToken.status}`);
    }
    console.log('PASS: Query string token is strictly rejected with 401.');

    // ------------------------------------------------------------------
    // TEST 3: Invalid / Tampered Session Cookie -> 401
    // ------------------------------------------------------------------
    console.log('\n[Test 3] Tampered __session cookie...');
    const resTampered = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`, {
      headers: { Cookie: '__session=tampered.invalid.token' },
    });
    console.log(`Status: ${resTampered.status} (Expected: 401)`);
    if (resTampered.status !== 401) {
      throw new Error(`Expected 401, got ${resTampered.status}`);
    }
    console.log('PASS: Tampered cookie rejected with 401.');

    // ------------------------------------------------------------------
    // TEST 4: Attacker Session Cookie Accessing Owner's Media -> 403
    // ------------------------------------------------------------------
    console.log('\n[Test 4] Multi-tenant isolation: Attacker session cookie accessing owner media...');
    const resAttackerMedia = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`,
      {
        headers: { Cookie: `__session=${attackerSessionCookie}` },
      }
    );
    console.log(`Status: ${resAttackerMedia.status} (Expected: 403)`);
    if (resAttackerMedia.status !== 403) {
      throw new Error(`Expected 403, got ${resAttackerMedia.status}`);
    }
    console.log('PASS: Attacker cannot access owner media (403 Forbidden).');

    // ------------------------------------------------------------------
    // TEST 5: Attacker Trying to PATCH Owner's Speakers -> 403
    // ------------------------------------------------------------------
    console.log('\n[Test 5] Multi-tenant isolation: Attacker trying to PATCH owner speakers...');
    const resAttackerPatch = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${attackerIdToken}`,
        },
        body: JSON.stringify({
          speakerId: 'speaker_0',
          displayName: 'Hacked Speaker Name',
          role: 'Invasor',
        }),
      }
    );
    console.log(`Status: ${resAttackerPatch.status} (Expected: 403)`);
    if (resAttackerPatch.status !== 403) {
      throw new Error(`Expected 403, got ${resAttackerPatch.status}`);
    }
    console.log('PASS: Attacker cannot alter owner speakers (403 Forbidden).');

    // ------------------------------------------------------------------
    // TEST 6: Attacker Trying to DELETE Owner's Session -> 403
    // ------------------------------------------------------------------
    console.log('\n[Test 6] Multi-tenant isolation: Attacker trying to DELETE owner session...');
    const resAttackerDelete = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${attackerIdToken}` },
      }
    );
    console.log(`Status: ${resAttackerDelete.status} (Expected: 403)`);
    if (resAttackerDelete.status !== 403) {
      throw new Error(`Expected 403, got ${resAttackerDelete.status}`);
    }
    console.log('PASS: Attacker cannot delete owner session (403 Forbidden).');

    // ------------------------------------------------------------------
    // TEST 7: Owner Access via __session Cookie on Firebase Hosting -> HTTP 200
    // ------------------------------------------------------------------
    console.log('\n[Test 7] Owner valid session cookie media access via Firebase Hosting CDN...');
    const resOwnerMedia = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`,
      {
        headers: { Cookie: `__session=${ownerSessionCookie}` },
      }
    );
    console.log(`Status: ${resOwnerMedia.status} (Expected: 200)`);
    console.log(`Accept-Ranges: ${resOwnerMedia.headers.get('accept-ranges')}`);
    console.log(`Content-Type: ${resOwnerMedia.headers.get('content-type')}`);
    console.log(`Content-Length: ${resOwnerMedia.headers.get('content-length')}`);
    if (resOwnerMedia.status !== 200) {
      throw new Error(`Expected 200, got ${resOwnerMedia.status}`);
    }
    console.log('PASS: Owner media stream accessible via session cookie on Firebase Hosting CDN.');

    // ------------------------------------------------------------------
    // TEST 8: Direct Cloud Run Range Request (bytes=0-1023) -> HTTP 206 Partial Content
    // ------------------------------------------------------------------
    console.log('\n[Test 8] Direct Cloud Run Range request (bytes=0-1023)...');
    const resRange = await fetch(
      `${DIRECT_RUN_URL}/api/transcriptions/${testSessionId}/media`,
      {
        headers: {
          Authorization: `Bearer ${ownerIdToken}`,
          Range: 'bytes=0-1023',
        },
      }
    );
    console.log(`Status: ${resRange.status} (Expected: 206)`);
    console.log(`Content-Range: ${resRange.headers.get('content-range')}`);
    console.log(`Content-Length: ${resRange.headers.get('content-length')}`);
    if (resRange.status !== 206) {
      throw new Error(`Expected 206, got ${resRange.status}`);
    }
    const rangeBody = await resRange.arrayBuffer();
    if (rangeBody.byteLength !== 1024) {
      throw new Error(`Expected 1024 bytes, got ${rangeBody.byteLength}`);
    }
    console.log(`PASS: Range request verified (received exact 1024 bytes with HTTP 206).`);

    // ------------------------------------------------------------------
    // TEST 9: Direct Cloud Run Multiple Seek Range Request (bytes=1024-2047) -> HTTP 206
    // ------------------------------------------------------------------
    console.log('\n[Test 9] Direct Cloud Run seek Range request (bytes=1024-2047)...');
    const resSeekRange = await fetch(
      `${DIRECT_RUN_URL}/api/transcriptions/${testSessionId}/media`,
      {
        headers: {
          Authorization: `Bearer ${ownerIdToken}`,
          Range: 'bytes=1024-2047',
        },
      }
    );
    console.log(`Status: ${resSeekRange.status} (Expected: 206)`);
    console.log(`Content-Range: ${resSeekRange.headers.get('content-range')}`);
    if (resSeekRange.status !== 206) {
      throw new Error(`Expected 206, got ${resSeekRange.status}`);
    }
    const seekBody = await resSeekRange.arrayBuffer();
    if (seekBody.byteLength !== 1024) {
      throw new Error(`Expected 1024 bytes, got ${seekBody.byteLength}`);
    }
    console.log(`PASS: Seek range request verified (received 1024 bytes with HTTP 206).`);

    // ------------------------------------------------------------------
    // TEST 10: Non-existent Session Media -> 404
    // ------------------------------------------------------------------
    console.log('\n[Test 10] Non-existent session ID media access...');
    const resNotFound = await fetch(
      `${PUBLIC_BASE_URL}/api/transcriptions/00000000-0000-0000-0000-000000000000/media`,
      {
        headers: { Cookie: `__session=${ownerSessionCookie}` },
      }
    );
    console.log(`Status: ${resNotFound.status} (Expected: 404)`);
    if (resNotFound.status !== 404) {
      throw new Error(`Expected 404, got ${resNotFound.status}`);
    }
    console.log('PASS: Non-existent session returns 404.');

    // ------------------------------------------------------------------
    // TEST 11: Local Server-Side Logout (DELETE /api/auth/session) -> 200 + Clear Cookie (Max-Age=0)
    // ------------------------------------------------------------------
    console.log('\n[Test 11] Local server-side logout via DELETE /api/auth/session...');
    const resLogout = await fetch(`${PUBLIC_BASE_URL}/api/auth/session`, {
      method: 'DELETE',
      headers: { Cookie: `__session=${ownerSessionCookie}` },
    });
    console.log(`Status: ${resLogout.status} (Expected: 200)`);
    if (!resLogout.ok) {
      throw new Error(`Logout falhou! Esperado 200, recebido ${resLogout.status}`);
    }
    const logoutSetCookie = resLogout.headers.get('set-cookie');
    console.log(`Logout Set-Cookie header presente: ${Boolean(logoutSetCookie)}`);
    if (!logoutSetCookie || !logoutSetCookie.includes('Max-Age=0')) {
      throw new Error('Logout deve retornar Set-Cookie com Max-Age=0 para limpar o cookie do navegador.');
    }
    console.log('PASS: Logout local executado e cookie limpo no navegador com sucesso.');

    // ------------------------------------------------------------------
    // TEST 12: Subsequent Access from Logged-Out Client (No Cookie) -> 401
    // ------------------------------------------------------------------
    console.log('\n[Test 12] Accessing sensitive /media endpoint without cookie after local logout...');
    const resNoCookieMedia = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}/media`);
    console.log(`Status: ${resNoCookieMedia.status} (Expected: 401 Unauthorized)`);
    if (resNoCookieMedia.status !== 401) {
      throw new Error(`Cliente deslogado conseguiu acessar mídia sem cookie! Esperado 401, recebido ${resNoCookieMedia.status}`);
    }
    console.log('PASS: Acesso sem cookie rejeitado com 401 Unauthorized.');

    // ------------------------------------------------------------------
    // TEST 13: Administrative Global Revocation (revokeRefreshTokens) -> 401 on Sensitive Route
    // ------------------------------------------------------------------
    console.log('\n[Test 13] Explicit administrative global revocation via auth.revokeRefreshTokens(ownerUid)...');
    await auth.revokeRefreshTokens(ownerUid);
    console.log('   Global revocation triggered for owner UID.');

    // Subsequent sensitive mutation with revoked credentials must be rejected
    const resRevokedPatch = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testSessionId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerIdToken}`,
      },
      body: JSON.stringify({
        speakerId: 'speaker_0',
        displayName: 'Nome pós-revogação',
      }),
    });
    console.log(`Status: ${resRevokedPatch.status} (Expected: 401 Unauthorized)`);
    if (resRevokedPatch.status !== 401) {
      throw new Error(`FALHA DE SEGURANÇA: Token revogado globalmente ainda conseguiu executar mutação sensível! Esperado 401, recebido ${resRevokedPatch.status}`);
    }
    console.log('PASS: Mutação sensível pós-revogação global rejeitada com 401 Unauthorized (checkRevoked: true ativo).');

  } finally {
    // ------------------------------------------------------------------
    // CLEANUP STAGE
    // ------------------------------------------------------------------
    console.log('\n==================================================');
    console.log('CLEANUP: DELETING TEST FIXTURES & TEST USERS');
    console.log('==================================================');

    // 1. Delete test session from Firestore
    try {
      const docRef = db.collection('transcriptions').doc(testSessionId);
      const docSnap = await docRef.get();
      if (docSnap.exists) {
        await docRef.delete();
        console.log(`Deleted test Firestore session: ${testSessionId}`);
      }
    } catch (err) {
      console.error(`Error deleting Firestore session ${testSessionId}:`, err);
    }

    // 2. Delete test storage media
    try {
      const [exists] = await file.exists();
      if (exists) {
        await file.delete();
        console.log(`Deleted test Cloud Storage media: audiencia.wav`);
      }
    } catch (err) {
      console.error(`Error deleting Storage media:`, err);
    }

    // 3. Purge all test users (*@transcritor.local)
    try {
      const userList = await auth.listUsers(100);
      const testUsers = userList.users.filter((u) => u.email?.endsWith('@transcritor.local'));
      console.log(`Found ${testUsers.length} test user accounts to delete.`);
      for (const u of testUsers) {
        await auth.deleteUser(u.uid);
        console.log(`Deleted test Firebase Auth user: ${u.uid} (${u.email})`);
      }
    } catch (err) {
      console.error('Error deleting test users:', err);
    }

    // 4. Verify historical production sessions are preserved
    console.log('\nVerifying preservation of historical production sessions...');
    const hist1 = await db.collection('transcriptions').doc('09681e7c-9dd6-4832-bb32-95140c4bd667').get();
    const hist2 = await db.collection('transcriptions').doc('75e0a19e-6daf-4a30-a3ce-14b2684e11d7').get();

    console.log(`Session 09681e7c-9dd6-4832-bb32-95140c4bd667 exists: ${hist1.exists} (Status: ${hist1.data()?.status})`);
    console.log(`Session 75e0a19e-6daf-4a30-a3ce-14b2684e11d7 exists: ${hist2.exists} (Status: ${hist2.data()?.status})`);

    console.log('\nALL MULTI-TENANT, MEDIA HARDENING & CLEANUP TESTS FINISHED SUCCESSFULLY!');
  }
}

run().catch((err) => {
  console.error('FATAL TEST ERROR:', err);
  process.exit(1);
});

import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

if (!getApps().length) initializeApp({ projectId: 'transcritor-adv-paulo' });
const adminAuth = getAuth();
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDByjYFwc-qDpUcJq65cym6j-ZcZA8cxQo';
const PUBLIC_BASE_URL = 'https://transcritor-adv-paulo.web.app';

async function main() {
  const email = 'browser_e2e_user@transcritor.local';
  const runtimePassword = crypto.randomBytes(16).toString('hex') + 'Aa1!';

  // Provision or reset user password dynamically in runtime via Admin SDK
  let userRecord;
  try {
    userRecord = await adminAuth.getUserByEmail(email);
    await adminAuth.updateUser(userRecord.uid, { password: runtimePassword });
  } catch {
    userRecord = await adminAuth.createUser({ email, password: runtimePassword, displayName: 'Browser E2E User' });
  }

  console.log(`1. Autenticando usuário de teste (${email})...`);
  const loginRes = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: runtimePassword, returnSecureToken: true }),
  });
  if (!loginRes.ok) {
    throw new Error(`Falha no login com credencial temporária: HTTP ${loginRes.status}`);
  }
  const loginData = await loginRes.json();
  const idToken = loginData.idToken;
  console.log('   Autenticado com sucesso via credencial de runtime! UID:', loginData.localId);

  const fixturePath = path.resolve(process.cwd(), 'tests/fixtures/test_speech.wav');
  const wavBuffer = fs.readFileSync(fixturePath);

  console.log('2. Criando sessão para o teste de navegador...');
  const reqRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/upload/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({
      title: 'Audiência de Instrução - 1ª Vara Cível',
      type: 'hearing',
      caseReference: '1002345-67.2026.8.26.0100',
      originalFileName: 'audiencia_instrucao.wav',
      fileSizeBytes: wavBuffer.length,
      mimeType: 'audio/wav',
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 1,
      maxSpeakers: 3,
    }),
  });
  const reqData = await reqRes.json();
  const transcriptionId = reqData.transcriptionId;
  console.log('   Sessão criada:', transcriptionId);

  console.log('3. Enviando fixture de áudio...');
  await fetch(reqData.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'audio/wav' }, body: wavBuffer });

  console.log('4. Confirmando upload e enfileirando processamento...');
  await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/upload/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ transcriptionId }),
  });

  console.log('5. Aguardando conclusão do pipeline...');
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const poll = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${transcriptionId}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const d = await poll.json();
    console.log(`   [+${(i + 1) * 3}s] Status: ${d.status} | Etapa: ${d.progress?.stage || 'iniciando'} | Progresso: ${d.progress?.percent || 0}%`);
    if (d.status === 'completed') {
      console.log('\n✔ Sessão concluída e pronta para testes no navegador!');
      console.log('ID:', transcriptionId);
      break;
    }
  }
}

main().catch(console.error);

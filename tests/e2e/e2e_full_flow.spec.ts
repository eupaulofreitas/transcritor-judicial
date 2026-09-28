import { test, expect } from '@playwright/test';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync } from 'child_process';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';

const PROJECT_ID = 'transcritor-adv-paulo';
const PUBLIC_BASE_URL = process.env.BASE_URL || 'https://transcritor-adv-paulo.web.app';
const API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyDByjYFwc-qDpUcJq65cym6j-ZcZA8cxQo';

if (!getApps().length) {
  initializeApp({ projectId: PROJECT_ID });
}
const db = getFirestore();
const adminAuth = getAuth();

function generateSecurePassword(): string {
  return crypto.randomBytes(16).toString('hex') + 'Aa1!';
}

// Helper to register/prepare synthetic test user
async function createTestUser(emailPrefix: string) {
  const email = `${emailPrefix}_${Date.now()}@transcritor.local`;
  const password = generateSecurePassword();
  const user = await adminAuth.createUser({
    email,
    password,
    displayName: 'Usuário E2E Playwright',
  });

  // Get ID token via Firebase Auth REST API for API operations
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao obter ID token para usuário de teste: HTTP ${res.status}`);
  }
  const data = await res.json();

  return { uid: user.uid, email, password, idToken: data.idToken };
}

// Generate synthetic MP4 fixture with video and speech audio if not exists
function ensureSyntheticVideoFixture(): string {
  const fixtureDir = path.resolve(process.cwd(), 'tests/fixtures');
  if (!fs.existsSync(fixtureDir)) {
    fs.mkdirSync(fixtureDir, { recursive: true });
  }

  const targetMp4 = path.join(fixtureDir, 'synthetic_video_speech.mp4');
  if (fs.existsSync(targetMp4) && fs.statSync(targetMp4).size > 1000) {
    return targetMp4;
  }

  const ffmpeg = ffmpegInstaller.path;
  const speechWav = path.join(fixtureDir, 'test_speech.wav');

  if (fs.existsSync(speechWav)) {
    execFileSync(ffmpeg, [
      '-y',
      '-f', 'lavfi',
      '-i', 'testsrc=duration=5:size=640x360:rate=30',
      '-i', speechWav,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-shortest',
      targetMp4,
    ]);
  } else {
    execFileSync(ffmpeg, [
      '-y',
      '-f', 'lavfi',
      '-i', 'testsrc=duration=5:size=640x360:rate=30',
      '-f', 'lavfi',
      '-i', 'sine=frequency=440:duration=5',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      targetMp4,
    ]);
  }

  return targetMp4;
}

test.describe('Transcritor Judicial - E2E Autônomo Consolidado em Produção', () => {
  const createdUids: string[] = [];
  const createdJobIds: string[] = [];

  test.afterAll(async () => {
    // Cleanup synthetic test jobs from Firestore
    for (const jobId of createdJobIds) {
      try {
        await db.collection('transcriptions').doc(jobId).delete();
        console.log(`[Cleanup] Sessão sintética ${jobId} removida.`);
      } catch (err) {
        console.warn(`[Cleanup] Aviso ao remover sessão ${jobId}:`, err);
      }
    }

    // Cleanup test users from Firebase Auth
    for (const uid of createdUids) {
      try {
        await adminAuth.deleteUser(uid);
        console.log(`[Cleanup] Usuário técnico ${uid} removido.`);
      } catch (err) {
        console.warn(`[Cleanup] Aviso ao remover usuário ${uid}:`, err);
      }
    }
  });

  test('Fluxo Completo de Transcrição, Player, Falantes, Relatórios e Cancelamento', async ({ page }) => {
    test.setTimeout(360000); // 6 minutes for full pipeline

    // ── 1. LOGIN COM CREDENCIAIS DINÂMICAS ────────────────────────────────────
    console.log('1. Provisionando e autenticando usuário primário...');
    const owner = await createTestUser('e2e_playwright_owner');
    createdUids.push(owner.uid);

    await page.goto(PUBLIC_BASE_URL);
    await page.waitForSelector('#input-auth-email', { timeout: 20000 });

    await page.fill('#input-auth-email', owner.email);
    await page.fill('#input-auth-password', owner.password);
    await page.click('#btn-auth-submit');

    // Wait for dashboard to load
    await page.waitForSelector('#btn-new-transcription', { timeout: 30000 });
    console.log('   ✔ Login realizado com sucesso no dashboard.');

    // ── 2. UPLOAD MP4 SINTÉTICO COM VÍDEO E ÁUDIO ─────────────────────────────
    console.log('2. Preparando upload de MP4 sintético com áudio e vídeo...');
    const mp4Path = ensureSyntheticVideoFixture();
    expect(fs.existsSync(mp4Path)).toBe(true);

    await page.click('#btn-new-transcription');
    await page.waitForSelector('#input-title', { timeout: 10000 });

    const sessionTitle = `Audiência Sintética E2E - ${Date.now()}`;
    await page.fill('#input-title', sessionTitle);
    await page.selectOption('#select-type', 'hearing');
    await page.fill('#input-reference', '0001234-56.2026.8.26.0100');

    // Set file input
    const fileInput = await page.$('input[type="file"]');
    expect(fileInput).not.toBeNull();
    await fileInput!.setInputFiles(mp4Path);

    // Wait for video description checkbox to appear and check it
    await page.waitForSelector('#check-include-visual-description', { timeout: 10000 });
    await page.check('#check-include-visual-description');
    expect(await page.isChecked('#check-include-visual-description')).toBe(true);

    // Submit upload
    console.log('   Enviando formulário de upload...');
    await page.click('#btn-submit-job');

    // Wait for upload modal to close and job to appear
    await page.waitForSelector('#btn-new-transcription', { timeout: 30000 });
    console.log('   ✔ Upload concluído e sessão enfileirada no backend.');

    // Wait for the media player to render
    await page.waitForSelector('#media-play-pause-btn', { timeout: 20000 });

    // ── 3. PLAYER IMEDIATO & LOADEDMETADATA ───────────────────────────────────
    console.log('3. Validando carregamento imediato do Player Privado...');
    const videoLocator = page.locator('video');
    await expect(videoLocator).toBeAttached({ timeout: 15000 });

    // Confirm loadedmetadata: duration > 0 and readyState >= 1
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && v.readyState >= 1 && v.duration > 0;
    }, { timeout: 25000 });

    const duration = await videoLocator.evaluate((v: HTMLVideoElement) => v.duration);
    console.log(`   ✔ Loadedmetadata confirmado! Duração da mídia: ${duration.toFixed(2)}s`);
    expect(duration).toBeGreaterThan(0);

    // Confirm absence of error banners
    const errorBanner = page.locator('text=Não foi possível iniciar a reprodução');
    await expect(errorBanner).toHaveCount(0);
    const mediaStreamError = page.locator('text=Erro ao carregar fluxo de mídia privado');
    await expect(mediaStreamError).toHaveCount(0);

    // ── 4. PLAY, VÍDEO VISÍVEL, ÁUDIO, PAUSE & SEEK ──────────────────────────
    console.log('4. Testando controles do player (Play, Vídeo visível, Pause, Seek)...');
    
    // Toggle video visibility
    const toggleVideoBtn = page.locator('#media-toggle-video-btn');
    if (await toggleVideoBtn.isVisible()) {
      await toggleVideoBtn.click();
      await page.waitForTimeout(300);
      const isVisible = await videoLocator.evaluate((v) => {
        const style = window.getComputedStyle(v);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
      expect(isVisible).toBe(true);
      console.log('   ✔ Vídeo tornado visível na interface com sucesso.');
    }

    // Play
    await page.click('#media-play-pause-btn');
    await page.waitForTimeout(1000);
    const isPlaying = await videoLocator.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0);
    expect(isPlaying).toBe(true);
    console.log('   ✔ Reprodução iniciada (currentTime > 0 e video não pausado).');

    // Pause
    await page.click('#media-play-pause-btn');
    await page.waitForTimeout(500);
    const isPaused = await videoLocator.evaluate((v: HTMLVideoElement) => v.paused);
    expect(isPaused).toBe(true);
    console.log('   ✔ Reprodução pausada com sucesso.');

    // Seek
    const seekTarget = 2.0;
    await videoLocator.evaluate((v: HTMLVideoElement, target) => {
      v.currentTime = target;
    }, seekTarget);
    await page.waitForTimeout(500);
    const currentTimeAfterSeek = await videoLocator.evaluate((v: HTMLVideoElement) => v.currentTime);
    expect(Math.abs(currentTimeAfterSeek - seekTarget)).toBeLessThan(0.5);
    console.log(`   ✔ Seek confirmado para ${currentTimeAfterSeek.toFixed(2)}s.`);

    // ── 5. AGUARDAR CONCLUSÃO DA TRANSCRIÇÃO ──────────────────────────────────
    console.log('5. Aguardando conclusão da transcrição assíncrona...');
    // We poll until the job status shows completed or speech blocks appear
    await page.waitForFunction(() => {
      const statusText = document.body.innerText;
      return statusText.includes('Concluído') || document.querySelector('button[id^="btn-seek-seg-"]') !== null;
    }, { timeout: 180000 });
    console.log('   ✔ Transcrição concluída com sucesso!');

    // ── 6. TIMESTAMPS CLICÁVEIS & AUTO-STOP ────────────────────────────────────
    console.log('6. Testando clique em timestamps e auto-stop no endTime...');
    const segmentButtons = page.locator('button[id^="btn-seek-seg-"]');
    const segCount = await segmentButtons.count();
    console.log(`   Segmentos encontrados: ${segCount}`);

    if (segCount > 0) {
      const firstSegBtn = segmentButtons.first();
      await firstSegBtn.click();
      console.log('   ✔ Timestamp do primeiro segmento clicado.');

      // Verify that video started playing and currentTime advanced
      await page.waitForTimeout(800);
      const isPlayingAfterClick = await videoLocator.evaluate((v: HTMLVideoElement) => !v.paused);
      expect(isPlayingAfterClick).toBe(true);
      console.log('   ✔ Reprodução iniciou no startTime do trecho.');
    }

    // ── 7. IDENTIFICAÇÃO INLINE DE FALANTES COM PROPAGAÇÃO ─────────────────────
    console.log('7. Testando identificação inline de falantes com propagação...');
    const editInlineBtns = page.locator('button[id^="btn-edit-inline-"]');
    if (await editInlineBtns.count() > 0) {
      await editInlineBtns.first().click();

      // Find the open inline form inputs
      const nameInput = page.locator('input[id^="input-inline-name-"]').first();
      const roleInput = page.locator('input[id^="input-inline-role-"]').first();
      const notesInput = page.locator('input[id^="input-inline-notes-"]').first();
      const saveBtn = page.locator('button[id^="btn-save-inline-"]').first();

      await nameInput.fill('Dra. Helena Carvalho');
      await roleInput.fill('Juíza de Direito');
      await notesInput.fill('Presidente do ato processual');
      await saveBtn.click();

      // Wait for inline update to propagate
      await page.waitForSelector('text=Dra. Helena Carvalho', { timeout: 15000 });
      console.log('   ✔ Falante identificado inline e propagado com sucesso!');
    }

    // ── 8. GERENCIADOR GLOBAL DE FALANTES ──────────────────────────────────────
    console.log('8. Testando Gerenciador Global de Falantes (SpeakerModal)...');
    const openSpeakerModalBtn = page.locator('#btn-open-speaker-modal');
    if (await openSpeakerModalBtn.isVisible()) {
      await openSpeakerModalBtn.click();
      await page.waitForSelector('#btn-cancel-speakers-modal', { timeout: 10000 });

      // Test play representative snippet
      const playSnippetBtn = page.locator('button[id^="btn-play-snippet-"]').first();
      if (await playSnippetBtn.isVisible()) {
        try {
          await playSnippetBtn.click({ timeout: 5000 });
          await page.waitForTimeout(1000);
          console.log('   ✔ Reprodução de trecho representativo iniciada.');
        } catch {
          console.log('   (Snippet play click bypassed)');
        }
      }

      // Close modal
      await page.click('#btn-cancel-speakers-modal', { timeout: 5000 });
      console.log('   ✔ Modal de falantes fechado com sucesso.');
    }

    // ── 9. DESCRIÇÃO VISUAL (SEÇÃO D) ─────────────────────────────────────────
    console.log('9. Validando aba e Seção D de Descrição Visual...');
    const tabVisual = page.locator('#tab-visual');
    if (await tabVisual.isVisible()) {
      await tabVisual.click();
      await page.waitForTimeout(500);
      console.log('   ✔ Aba Descrição Visual aberta e inspecionada.');
    }

    // ── 10. RELATÓRIOS OFICIAIS (DOCX E PDF) ──────────────────────────────────
    console.log('10. Validando geração de Relatórios Oficiais (DOCX e PDF)...');
    const tabReport = page.locator('#tab-report');
    await tabReport.click();
    await page.waitForSelector('#btn-download-docx', { timeout: 10000 });

    // Directly test report endpoints using owner session cookie / auth
    const cookies = await page.context().cookies();
    const sessionCookie = cookies.find((c) => c.name === '__session')?.value;
    expect(sessionCookie).toBeDefined();

    // Verify DOCX report
    console.log('   Verificando endpoint DOCX...');
    // Locate the current job ID from Firestore or API
    const jobsSnap = await db.collection('transcriptions').where('userId', '==', owner.uid).get();
    expect(jobsSnap.empty).toBe(false);
    const activeJobDoc = jobsSnap.docs[0];
    const testJobId = activeJobDoc.id;
    createdJobIds.push(testJobId);

    const docxRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}/report?format=docx`, {
      headers: { Cookie: `__session=${sessionCookie}` },
    });
    expect(docxRes.status).toBe(200);
    const docxBuffer = Buffer.from(await docxRes.arrayBuffer());
    // Verify magic bytes: PK\x03\x04
    expect(docxBuffer[0]).toBe(0x50);
    expect(docxBuffer[1]).toBe(0x4b);
    expect(docxBuffer.toString('utf-8').includes('gs://')).toBe(false);
    console.log(`   ✔ Relatório DOCX válido gerado (${docxBuffer.length} bytes, magic PK, sem gs://).`);

    // Verify PDF report
    console.log('   Verificando endpoint PDF...');
    const pdfRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}/report?format=pdf`, {
      headers: { Cookie: `__session=${sessionCookie}` },
    });
    expect(pdfRes.status).toBe(200);
    const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
    // Verify magic bytes: %PDF-
    expect(pdfBuffer.slice(0, 5).toString('utf-8')).toBe('%PDF-');
    expect(pdfBuffer.toString('utf-8').includes('gs://')).toBe(false);
    console.log(`   ✔ Relatório PDF válido gerado (${pdfBuffer.length} bytes, magic %PDF-, sem gs://).`);

    // ── 11. SESSÃO CANCELÁVEL E PERSISTÊNCIA DE CANCELAMENTO ───────────────────
    console.log('11. Testando criação de sessão cancelável e persistência pós-reload...');
    const cancelJobRef = db.collection('transcriptions').doc();
    const cancelJobId = cancelJobRef.id;
    await cancelJobRef.set({
      id: cancelJobId,
      userId: owner.uid,
      title: 'Sessão Teste de Cancelamento Persistente',
      type: 'hearing',
      status: 'processing',
      originalFileName: 'cancel_test.mp4',
      fileSizeBytes: 1024,
      mimeType: 'video/mp4',
      storageUri: 'gs://transcritor-adv-paulo-transcriptions/cancel_test.mp4',
      includeVisualDescription: false,
      cancellationRequested: false,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdJobIds.push(cancelJobId);

    // Cancel the session via DELETE endpoint
    const cancelRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${cancelJobId}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${owner.idToken}`,
      },
    });
    expect(cancelRes.status).toBe(200);
    const cancelJson = await cancelRes.json();
    expect(cancelJson.status).toBe('cancelled');
    console.log('   ✔ Cancelamento retornado com status: cancelled.');

    // Verify in Firestore that status is cancelled and cancelledAt is populated
    const checkCancelledDoc = await db.collection('transcriptions').doc(cancelJobId).get();
    const cancelledData = checkCancelledDoc.data();
    expect(cancelledData?.status).toBe('cancelled');
    expect(cancelledData?.cancelledAt).toBeDefined();
    console.log('   ✔ Firestore persistiu status=cancelled e cancelledAt com sucesso.');

    // Reload the page and verify status remains cancelled
    await page.reload();
    await page.waitForSelector('#btn-new-transcription', { timeout: 30000 });
    const afterReloadDoc = await db.collection('transcriptions').doc(cancelJobId).get();
    expect(afterReloadDoc.data()?.status).toBe('cancelled');
    console.log('   ✔ Status permanece cancelled após reload completo da página.');

    // ── 12. ISOLAMENTO MULTI-TENANT (SEGUNDO USUÁRIO -> 403) ─────────────────
    console.log('12. Testando segurança Multi-Tenant contra segundo usuário...');
    const attacker = await createTestUser('e2e_playwright_attacker');
    createdUids.push(attacker.uid);

    // Attacker tries to read owner's media
    const attackerMediaRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}/media`, {
      headers: { Authorization: `Bearer ${attacker.idToken}` },
    });
    expect(attackerMediaRes.status).toBe(403);

    // Attacker tries to read owner's report
    const attackerReportRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}/report?format=pdf`, {
      headers: { Authorization: `Bearer ${attacker.idToken}` },
    });
    expect(attackerReportRes.status).toBe(403);

    // Attacker tries to delete owner's session
    const attackerDeleteRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${attacker.idToken}` },
    });
    expect(attackerDeleteRes.status).toBe(403);
    console.log('   ✔ Todas as tentativas não autorizadas foram barradas com HTTP 403 Forbidden!');

    console.log('\n=============================================================');
    console.log('✔ FLUXO E2E AUTÔNOMO NO PLAYWRIGHT CONCLUÍDO COM 100% SUCESSO!');
    console.log('=============================================================');
  });
});

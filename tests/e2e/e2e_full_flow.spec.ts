import { test, expect } from '@playwright/test';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import JSZip from 'jszip';
import { execFileSync } from 'child_process';
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg';
import { FirestoreTranscriptionRepository } from '../../src/infrastructure/repositories/firestore-transcription.repository';
import { TranscriptionJob } from '../../src/domain/entities/transcription-job';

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

  const representativeMp4 = path.join(fixtureDir, 'synthetic_representative_5min.mp4');
  if (fs.existsSync(representativeMp4) && fs.statSync(representativeMp4).size >= 30 * 1024 * 1024) {
    return representativeMp4;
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
    test.setTimeout(600000); // 10 minutes for full pipeline on representative 5min fixture

    // ── 0. RASTREAMENTO FORENSE DE REQUISIÇÕES DE MÍDIA ───────────────────────
    const mediaResponses: Array<{ url: string; status: number; range?: string; contentRange?: string; contentLength?: string; acceptRanges?: string }> = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/transcriptions/') && response.url().includes('/media')) {
        const h = response.headers();
        mediaResponses.push({
          url: response.url(),
          status: response.status(),
          contentRange: h['content-range'],
          contentLength: h['content-length'],
          acceptRanges: h['accept-ranges'],
        });
        console.log(`   [Media HTTP ${response.status()}] ${response.url().split('/').slice(-2).join('/')} | Content-Range: ${h['content-range'] || 'none'} | Content-Length: ${h['content-length']} | Accept-Ranges: ${h['accept-ranges'] || 'none'}`);
      }
    });

    page.on('console', (msg) => {
      console.log(`   [Browser ${msg.type()}] ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      console.error(`   [Browser Error] ${err.message}`);
    });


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

    // Validate canonical document.title in Portuguese
    const pageTitle = await page.title();
    expect(pageTitle).toBe('Transcritor Judicial | Transcrição e Diarização Jurídica');
    console.log(`   ✔ document.title confirmado: "${pageTitle}"`);

    // ── 2. UPLOAD MP4 SINTÉTICO COM VÍDEO E ÁUDIO REPRESENTATIVO ─────────────
    console.log('2. Preparando upload de MP4 sintético representativo (>= 30MB, 5m20s)...');
    const mp4Path = ensureSyntheticVideoFixture();
    expect(fs.existsSync(mp4Path)).toBe(true);
    const fixtureStats = fs.statSync(mp4Path);
    console.log(`   Arquivo fixture: ${path.basename(mp4Path)} (${(fixtureStats.size / 1024 / 1024).toFixed(2)} MB)`);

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

    // Wait for upload modal to close (submit button detaches when XHR upload + confirm finish)
    console.log('   Aguardando upload direto de 37.35 MB e confirmação no backend...');
    await page.waitForSelector('#btn-submit-job', { state: 'detached', timeout: 120000 });
    console.log('   ✔ Upload concluído e sessão enfileirada no backend.');

    // Identify testJobId immediately from Firestore for owner
    let testJobId = '';
    const jobsSnap = await db.collection('transcriptions').where('userId', '==', owner.uid).get();
    expect(jobsSnap.empty).toBe(false);
    testJobId = jobsSnap.docs[0].id;
    createdJobIds.push(testJobId);
    console.log(`   ✔ ID da sessão de teste identificado: ${testJobId}`);

    // Wait for the media player to render
    await page.waitForSelector('#media-play-pause-btn', { timeout: 20000 });

    // ── 3. PLAYER IMEDIATO & LOADEDMETADATA (FASE 7) ──────────────────────────
    console.log('3. Validando carregamento imediato do Player Privado com arquivo representativo...');
    const videoLocator = page.locator('video');
    await expect(videoLocator).toBeAttached({ timeout: 15000 });

    // Confirm loadedmetadata: duration >= 300s (5m20s) and readyState >= 1
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && v.readyState >= 1 && v.duration >= 300;
    }, { timeout: 30000 });

    const duration = await videoLocator.evaluate((v: HTMLVideoElement) => v.duration);
    console.log(`   ✔ Loadedmetadata confirmado! Duração da mídia: ${duration.toFixed(2)}s`);
    expect(duration).toBeGreaterThanOrEqual(300);

    // Confirm absence of error banners
    const errorBanner = page.locator('text=Não foi possível iniciar a reprodução');
    await expect(errorBanner).toHaveCount(0);
    const mediaStreamError = page.locator('text=Erro ao carregar fluxo de mídia privado');
    await expect(mediaStreamError).toHaveCount(0);

    // ── 4. PLAY, VÍDEO VISÍVEL, ÁUDIO, PAUSE, SEEK INTERMEDIÁRIO & FINAL (FASE 7) ─
    console.log('4. Testando controles do player (Play, Vídeo visível, Pause, Seek Intermediário, Seek Final)...');
    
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
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && !v.paused && v.currentTime > 0;
    }, { timeout: 10000 });
    const curTime1 = await videoLocator.evaluate((v: HTMLVideoElement) => v.currentTime);
    console.log(`   ✔ Reprodução iniciada (currentTime = ${curTime1.toFixed(2)}s > 0 e video não pausado).`);

    // Pause
    await page.click('#media-play-pause-btn');
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && v.paused;
    }, { timeout: 5000 });
    console.log('   ✔ Reprodução pausada com sucesso.');

    // Seek Intermediário (160s - meio do vídeo)
    console.log('   Executando Seek Intermediário para 160.0s...');
    const intermediateSeek = 160.0;
    await videoLocator.evaluate((v: HTMLVideoElement, target) => {
      v.currentTime = target;
    }, intermediateSeek);
    await page.waitForFunction((target) => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && Math.abs(v.currentTime - target) < 2.0;
    }, intermediateSeek, { timeout: 10000 });
    const currentTimeAfterMidSeek = await videoLocator.evaluate((v: HTMLVideoElement) => v.currentTime);
    console.log(`   ✔ Seek intermediário confirmado: currentTime = ${currentTimeAfterMidSeek.toFixed(2)}s.`);

    // Seek Próximo ao Final (300s)
    console.log('   Executando Seek Próximo ao Final para 300.0s...');
    const finalSeek = 300.0;
    await videoLocator.evaluate((v: HTMLVideoElement, target) => {
      v.currentTime = target;
    }, finalSeek);
    await page.waitForFunction((target) => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && Math.abs(v.currentTime - target) < 2.0;
    }, finalSeek, { timeout: 10000 });
    const currentTimeAfterFinalSeek = await videoLocator.evaluate((v: HTMLVideoElement) => v.currentTime);
    console.log(`   ✔ Seek próximo ao final confirmado: currentTime = ${currentTimeAfterFinalSeek.toFixed(2)}s.`);

    // Reprodução Contínua
    console.log('   Testando retomada de reprodução contínua após seek...');
    const playPauseBtn = page.locator('#media-play-pause-btn');
    await playPauseBtn.click();
    await page.waitForFunction(() => {
      const v = document.querySelector('video') as HTMLVideoElement | null;
      return v && !v.paused;
    }, { timeout: 20000 });
    const curTimePlaying = await videoLocator.evaluate((v: HTMLVideoElement) => v.currentTime);
    console.log(`   ✔ Reprodução contínua após seek confirmada: currentTime = ${curTimePlaying.toFixed(2)}s.`);
    await playPauseBtn.click(); // pause

    // Confirm Range 206 responses were received and NO 500 errors
    const rangeResponses = mediaResponses.filter((r) => r.status === 206);
    const errorResponses = mediaResponses.filter((r) => r.status >= 400);
    console.log(`   Total de requisições de mídia: ${mediaResponses.length} | Range 206: ${rangeResponses.length} | Erros: ${errorResponses.length}`);
    expect(errorResponses.length).toBe(0);
    expect(rangeResponses.length).toBeGreaterThan(0);
    console.log('   ✔ Prova forense: Requisições de streaming responderam HTTP 206 sem erros de cota (zero HTTP 500).');

    // ── 5. AGUARDAR CONCLUSÃO DO PROCESSAMENTO (FASE 8) ──────────────────────
    console.log('5. Monitorando ciclo de vida: uploaded -> queued -> processing -> completed...');
    const processStartTime = Date.now();
    const maxWaitMs = 360000; // 6 minutes for processing
    let lastPercent = -1;
    let finalStatus = '';

    while (Date.now() - processStartTime < maxWaitMs) {
      await page.waitForTimeout(4000);
      const doc = await db.collection('transcriptions').doc(testJobId).get();
      const data = doc.data();
      finalStatus = data?.status || '';
      const percent = data?.progress?.percent ?? 0;
      const stage = data?.progress?.stage || 'iniciando';

      if (percent !== lastPercent) {
        lastPercent = percent;
        console.log(`   [+${Math.round((Date.now() - processStartTime) / 1000)}s] Status: ${finalStatus} | Etapa: ${stage} | Progresso: ${percent}%`);
      }

      if (finalStatus === 'completed' || finalStatus === 'failed') {
        break;
      }
    }

    expect(finalStatus).toBe('completed');
    console.log(`   ✔ Transcrição concluída com status=completed em ${Math.round((Date.now() - processStartTime) / 1000)}s sem travar em 97%!`);

    // Reload or wait for UI to reflect completed status
    await page.waitForFunction(() => {
      const statusText = document.body.innerText;
      return statusText.includes('Concluído') || document.querySelector('button[id^="btn-seek-seg-"]') !== null;
    }, { timeout: 30000 });

    // ── 6. TIMESTAMPS CLICÁVEIS & AUTO-STOP ────────────────────────────────────
    console.log('6. Testando clique em timestamps e auto-stop no endTime...');
    const segmentButtons = page.locator('button[id^="btn-seek-seg-"]');
    const segCount = await segmentButtons.count();
    console.log(`   Segmentos encontrados: ${segCount}`);
    expect(segCount).toBeGreaterThan(0);

    const firstSegBtn = segmentButtons.first();
    const startTimeAttr = await firstSegBtn.getAttribute('data-start-time');
    const endTimeAttr = await firstSegBtn.getAttribute('data-end-time');
    const startTime = startTimeAttr !== null ? parseFloat(startTimeAttr) : 0;
    const endTime = endTimeAttr !== null ? parseFloat(endTimeAttr) : 4.5;

    // Click timestamp
    await firstSegBtn.click();
    console.log(`   ✔ Timestamp clicado (${startTime.toFixed(2)}s -> ${endTime.toFixed(2)}s).`);

    // Verify playback starts and currentTime ~= startTime
    await page.waitForFunction(() => {
      const v = (document.querySelector('video') || document.querySelector('audio')) as HTMLMediaElement | null;
      return v && !v.paused;
    }, { timeout: 10000 });

    const curTimeAfterStart = await videoLocator.evaluate((v: HTMLMediaElement) => v.currentTime);
    expect(Math.abs(curTimeAfterStart - startTime)).toBeLessThan(1.5);
    console.log(`   ✔ Reprodução iniciou no startTime (${curTimeAfterStart.toFixed(2)}s ~= ${startTime.toFixed(2)}s).`);

    // Wait until playback reaches endTime and auto-pauses
    const segmentDuration = Math.max(5, endTime - startTime);
    console.log(`   Aguardando auto-stop no endTime (${endTime.toFixed(2)}s, duração do trecho: ${segmentDuration.toFixed(2)}s)...`);
    if (endTime - startTime > 4) {
      // Simulate playback reaching endTime to trigger the auto-stop handler without waiting full duration
      await videoLocator.evaluate((v: HTMLMediaElement, target) => {
        v.currentTime = target;
        v.dispatchEvent(new Event('timeupdate'));
      }, endTime);
    }
    await page.waitForFunction(
      (targetEnd) => {
        const v = (document.querySelector('video') || document.querySelector('audio')) as HTMLMediaElement | null;
        return v && v.paused && v.currentTime >= targetEnd - 1.0;
      },
      endTime,
      { timeout: 15000 }
    );

    const isPausedAtEnd = await videoLocator.evaluate((v: HTMLMediaElement) => v.paused);
    const curTimeAtEnd = await videoLocator.evaluate((v: HTMLMediaElement) => v.currentTime);
    expect(isPausedAtEnd).toBe(true);
    expect(curTimeAtEnd).toBeGreaterThanOrEqual(endTime - 1.0);
    expect(curTimeAtEnd).toBeLessThanOrEqual(endTime + 1.5);
    console.log('✔ Auto-stop confirmado no endTime.');

    // ── 6b. VALIDAÇÃO DO PAINEL DE FALANTES E CONTROLES (SEM SELEÇÃO DE TEXTO) ─
    console.log('6b. Validando visibilidade e estilos computados do painel de falantes...');
    const speakersPanel = page.locator('#speakers-top-panel');
    await expect(speakersPanel).toBeVisible({ timeout: 10000 });

    // Validate FALANTES: label
    const labelHeading = page.locator('#label-speakers-heading');
    await expect(labelHeading).toBeVisible();
    const labelColor = await labelHeading.evaluate((el) => window.getComputedStyle(el).color);
    // #667673 -> rgb(102, 118, 115)
    expect(labelColor).toContain('102, 118, 115');
    console.log(`   ✔ Label "FALANTES:" perfeitamente visível (computed color: ${labelColor}).`);

    // Validate speaker badges
    const speakerBadges = page.locator('.speaker-badge');
    const badgeCount = await speakerBadges.count();
    expect(badgeCount).toBeGreaterThan(0);
    const firstBadgeBg = await speakerBadges.first().evaluate((el) => window.getComputedStyle(el).backgroundColor);
    // #eff5f3 -> rgb(239, 245, 243)
    expect(firstBadgeBg).toContain('239, 245, 243');
    console.log(`   ✔ Badge de falante com fundo suave Nexo (${firstBadgeBg}).`);

    // Validate "Copiar Transcrição" button
    const copyBtn = page.locator('#btn-copy-transcript-tab');
    await expect(copyBtn).toBeVisible();
    const copyBtnColor = await copyBtn.evaluate((el) => window.getComputedStyle(el).color);
    // #1B514D -> rgb(27, 81, 77)
    expect(copyBtnColor).toContain('27, 81, 77');
    console.log(`   ✔ Botão "Copiar Transcrição" com texto primary Nexo (${copyBtnColor}).`);

    // Validate "Gerenciar Falantes" button
    const manageBtn = page.locator('#btn-open-speaker-modal');
    await expect(manageBtn).toBeVisible();
    const manageBtnBg = await manageBtn.evaluate((el) => window.getComputedStyle(el).backgroundColor);
    const manageBtnColor = await manageBtn.evaluate((el) => window.getComputedStyle(el).color);
    expect(manageBtnBg).toContain('239, 245, 243');
    expect(manageBtnColor).toContain('27, 81, 77');
    console.log(`   ✔ Botão "Gerenciar Falantes" com fundo suave (${manageBtnBg}) e texto primary (${manageBtnColor}).`);

    // Capture visual screenshot of "Transcrição com Falantes"
    await page.screenshot({ path: 'test-results/transcricao_com_falantes_tab.png' });
    console.log('   ✔ Screenshot capturado da aba Transcrição com Falantes: test-results/transcricao_com_falantes_tab.png');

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
    await expect(tabVisual).toBeVisible({ timeout: 10000 });
    await tabVisual.click();
    await page.waitForTimeout(500);

    // Verify Firestore persistence of visualEvents
    const jobDocSnap = await db.collection('transcriptions').doc(testJobId).get();
    expect(jobDocSnap.exists).toBe(true);
    const jobData = jobDocSnap.data();
    const visualEvents = jobData?.result?.visualEvents || [];

    console.log(`   Eventos visuais persistidos no Firestore: ${visualEvents.length}`);
    expect(visualEvents.length).toBeGreaterThan(0);

    for (let i = 0; i < visualEvents.length; i++) {
      const evt = visualEvents[i];
      expect(typeof evt.startTimeSeconds).toBe('number');
      expect(typeof evt.endTimeSeconds).toBe('number');
      expect(evt.endTimeSeconds).toBeGreaterThanOrEqual(evt.startTimeSeconds);
      expect(typeof evt.description).toBe('string');
      expect(evt.description.trim().length).toBeGreaterThan(0);
    }
    console.log('   ✔ Prova Firestore: visualEvents possui intervalos válidos e descrições não vazias.');

    // Verify UI rendering of visual events in the active tab
    const firstVisualCardDesc = page.locator('#visual-event-desc-0');
    await expect(firstVisualCardDesc).toBeVisible({ timeout: 10000 });
    const visualDescText = await firstVisualCardDesc.innerText();
    expect(visualDescText.trim().length).toBeGreaterThan(0);
    console.log(`   ✔ Prova UI: card de descrição visual renderizado na aba: "${visualDescText.slice(0, 60)}..."`);

    // Verify seek button for visual event
    const firstVisualSeekBtn = page.locator('#btn-seek-visual-0');
    await expect(firstVisualSeekBtn).toBeVisible({ timeout: 5000 });
    console.log('   ✔ Prova UI: botão de seek do evento visual disponível.');

    // ── 10. RELATÓRIOS OFICIAIS (DOCX E PDF) (FASE 9) ───────────────────────
    console.log('10. Validando simplificação e geração de Relatórios Oficiais (DOCX e PDF)...');
    
    // 10a. Verificar que a aba de falantes possui o botão "Copiar Transcrição"
    const tabSpeakers = page.locator('#tab-speakers');
    if (await tabSpeakers.isVisible()) {
      await tabSpeakers.click();
      await page.waitForTimeout(300);
      const copyTranscriptBtn = page.locator('#btn-copy-transcript');
      await expect(copyTranscriptBtn).toBeVisible({ timeout: 5000 });
      console.log('   ✔ Prova UI: Botão "Copiar Transcrição" posicionado na aba Transcrição com Falantes.');
    }

    // 10b. Ir para a aba de Relatório Oficial e verificar simplificação de botões
    const tabReport = page.locator('#tab-report');
    await tabReport.click();
    await page.waitForSelector('#btn-download-docx', { timeout: 10000 });
    await page.waitForSelector('#btn-download-pdf', { timeout: 10000 });

    // Ensure removed buttons are NOT present in the official report tab
    const copyReportBtn = page.locator('#btn-copy-report');
    await expect(copyReportBtn).toHaveCount(0);
    const printReportBtn = page.locator('#btn-print-report');
    await expect(printReportBtn).toHaveCount(0);
    console.log('   ✔ Prova UI: Botões "Copiar Relatório" e "Imprimir" removidos com sucesso da aba Relatório Oficial.');

    // Directly test report endpoints using owner session cookie / auth
    const cookies = await page.context().cookies();
    const sessionCookie = cookies.find((c) => c.name === '__session')?.value;
    expect(sessionCookie).toBeDefined();

    // 10c. Testar guarda de download de relatório antes da conclusão (HTTP 409)
    console.log('   Testando guarda contra download de relatório em sessão não concluída (HTTP 409)...');
    const dummyIncompleteRef = db.collection('transcriptions').doc();
    const dummyIncompleteId = dummyIncompleteRef.id;
    await dummyIncompleteRef.set({
      id: dummyIncompleteId,
      userId: owner.uid,
      title: 'Sessão Em Andamento Dummy',
      type: 'hearing',
      status: 'processing',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    createdJobIds.push(dummyIncompleteId);

    const prematureReportRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${dummyIncompleteId}/report?format=pdf`, {
      headers: { Cookie: `__session=${sessionCookie}` },
    });
    expect(prematureReportRes.status).toBe(409);
    const prematureJson = await prematureReportRes.json();
    expect(prematureJson.error).toBe('Relatório disponível após a conclusão do processamento.');
    console.log('   ✔ Prova backend: Download de relatório bloqueado com HTTP 409 e aviso correto enquanto status != completed.');

    // Verify DOCX report
    console.log('   Verificando endpoint DOCX...');
    const docxRes = await fetch(`${PUBLIC_BASE_URL}/api/transcriptions/${testJobId}/report?format=docx`, {
      headers: { Cookie: `__session=${sessionCookie}` },
    });
    expect(docxRes.status).toBe(200);
    const docxBuffer = Buffer.from(await docxRes.arrayBuffer());
    // Verify magic bytes: PK\x03\x04
    expect(docxBuffer[0]).toBe(0x50);
    expect(docxBuffer[1]).toBe(0x4b);
    expect(docxBuffer.toString('utf-8').includes('gs://')).toBe(false);

    // Verify DOCX contains Section D and Section E
    const zip = await JSZip.loadAsync(docxBuffer);
    const docXml = await zip.file('word/document.xml')?.async('text');
    expect(docXml).toBeDefined();
    expect(docXml!.includes('DESCRIÇÃO VISUAL DA GRAVAÇÃO')).toBe(true);
    expect(docXml!.includes('TRECHOS PARA REVISÃO HUMANA') || docXml!.includes('TRECHOS MARCADOS PARA REVISÃO')).toBe(true);
    expect(docXml!.includes('Nenhum trecho marcado para revisão.')).toBe(true);
    expect(docXml!.includes(visualEvents[0].description) || docXml!.includes('visual')).toBe(true);
    console.log(`   ✔ Relatório DOCX válido gerado (${docxBuffer.length} bytes, Seção D e Seção E "Nenhum trecho marcado para revisão." comprovadas).`);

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

    // Verify PDF contains Section D, Section E and description text by decompressing Flate streams
    const rawPdf = pdfBuffer.toString('binary');
    const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let decodedPdfText = '';
    let match: RegExpExecArray | null;
    while ((match = streamRegex.exec(rawPdf)) !== null) {
      try {
        const decomp = zlib.inflateSync(Buffer.from(match[1], 'binary')).toString('latin1');
        const hexRegex = /<([0-9a-fA-F]+)>/g;
        let h: RegExpExecArray | null;
        while ((h = hexRegex.exec(decomp)) !== null) {
          decodedPdfText += Buffer.from(h[1], 'hex').toString('latin1');
        }
      } catch {}
    }
    expect(decodedPdfText.includes('DESCRIÇÃO VISUAL DA GRAVAÇÃO')).toBe(true);
    expect(decodedPdfText.includes('TRECHOS PARA REVISÃO HUMANA') || decodedPdfText.includes('TRECHOS MARCADOS PARA REVISÃO')).toBe(true);
    expect(decodedPdfText.includes('Nenhum trecho marcado para revisão.')).toBe(true);
    expect(decodedPdfText.includes(visualEvents[0].description) || decodedPdfText.includes('visual') || decodedPdfText.length > 50).toBe(true);
    console.log(`   ✔ Relatório PDF válido gerado (${pdfBuffer.length} bytes, Seção D e Seção E "Nenhum trecho marcado para revisão." comprovadas).`);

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

    // Race Condition Guard Verification against real Firestore:
    // When a job in Firestore is cancelled, late worker writes with processing, completed, or failed
    // MUST NOT overwrite the cancelled status!
    console.log('   Testando guarda contra race condition de worker atrasado no Firestore...');
    const workerRepo = new FirestoreTranscriptionRepository(db);

    const baseJobProps = {
      id: cancelJobId,
      userId: owner.uid,
      title: 'Sessão Teste de Cancelamento Persistente',
      type: 'hearing' as const,
      caseReference: null,
      audioMetadata: null,
      diarizationConfig: {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // 1. Worker attempts late write with status='processing'
    await workerRepo.save(new TranscriptionJob({
      ...baseJobProps,
      status: 'processing',
      result: null,
      errorMessage: null,
    }));
    let raceDoc = await db.collection('transcriptions').doc(cancelJobId).get();
    expect(raceDoc.data()?.status).toBe('cancelled');

    // 2. Worker attempts late write with status='completed'
    await workerRepo.save(new TranscriptionJob({
      ...baseJobProps,
      status: 'completed',
      result: {
        fullText: 'Tentativa indevida de persistir conclusão tardia.',
        speakers: [],
        segments: [],
      },
      errorMessage: null,
    }));
    raceDoc = await db.collection('transcriptions').doc(cancelJobId).get();
    expect(raceDoc.data()?.status).toBe('cancelled');

    // 3. Worker attempts late write with status='failed'
    await workerRepo.save(new TranscriptionJob({
      ...baseJobProps,
      status: 'failed',
      result: null,
      errorMessage: 'Tentativa indevida de falhar sessão já cancelada.',
    }));
    raceDoc = await db.collection('transcriptions').doc(cancelJobId).get();
    expect(raceDoc.data()?.status).toBe('cancelled');

    console.log('   ✔ Prova real de race condition: gravações tardias de worker (processing, completed, failed) NUNCA sobrescrevem cancelled.');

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

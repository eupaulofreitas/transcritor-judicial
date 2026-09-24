import { describe, it, expect, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/tasks/transcribe/route';
import {
  defaultTranscriptionRepository,
} from '@/infrastructure/repositories/in-memory-transcription.repository';
import {
  defaultInMemoryAudioStorage,
} from '@/infrastructure/adapters';
import { TranscriptionJob } from '@/domain/entities/transcription-job';

describe('HTTP Route POST /tasks/transcribe', () => {
  const ownerUserId = 'user-http-owner';
  const otherUserId = 'user-http-other';
  const testJobId = 'job-http-test-01';
  const storageUri = `gs://transcritor-adv-paulo.firebasestorage.app/users/${ownerUserId}/transcriptions/${testJobId}/original/sample.mp3`;

  beforeEach(async () => {
    // Clear in-memory repository
    const all = await defaultTranscriptionRepository.findAll();
    for (const item of all.items) {
      await defaultTranscriptionRepository.delete(item.id);
    }

    // Seed test job
    await defaultTranscriptionRepository.save(
      new TranscriptionJob({
        id: testJobId,
        userId: ownerUserId,
        title: 'Depoimento HTTP Test',
        type: 'deposition',
        status: 'uploaded',
        caseReference: null,
        audioMetadata: {
          fileName: 'sample.mp3',
          durationSeconds: 0,
          mimeType: 'audio/mpeg',
          fileSizeBytes: 1024,
          storageUri,
          channels: 1,
          sampleRateHertz: 16000,
        },
        diarizationConfig: {
          languageCode: 'pt-BR',
          enableSpeakerDiarization: true,
          minSpeakers: 1,
          maxSpeakers: 3,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    defaultInMemoryAudioStorage.simulateUpload(
      storageUri,
      Buffer.alloc(1024),
      'audio/mpeg',
      'sample.mp3'
    );
  });

  function createJsonRequest(body: unknown): NextRequest {
    return new NextRequest('http://localhost:8080/tasks/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }

  it('should return 200 with processing status for valid payload', async () => {
    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
      version: '1.0',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.status).toBe('processing');
    expect(json.idempotent).toBe(false);
  });

  it('should return 400 for malformed JSON request', async () => {
    const req = new NextRequest('http://localhost:8080/tasks/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'invalid-json-content',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.code).toBe('INVALID_JSON');
  });

  it('should return 400 with details for missing required fields', async () => {
    const req = createJsonRequest({
      transcriptionId: testJobId,
      // userId is missing
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.code).toBe('VALIDATION_ERROR');
    expect(json.details?.userId).toBeDefined();
  });

  it('should return 404 when transcriptionId does not exist', async () => {
    const req = createJsonRequest({
      transcriptionId: 'non-existent-id',
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(404);

    const json = await res.json();
    expect(json.code).toBe('NOT_FOUND');
    expect(json.entityName).toBe('TranscriptionJob');
  });

  it('should return 403 on userId mismatch', async () => {
    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: otherUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(403);

    const json = await res.json();
    expect(json.code).toBe('FORBIDDEN');
  });

  it('should return 404 when storage object is missing', async () => {
    await defaultInMemoryAudioStorage.deleteAudio(storageUri);

    const req = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });

    const res = await POST(req);
    expect(res.status).toBe(404);

    const json = await res.json();
    expect(json.code).toBe('NOT_FOUND');
    expect(json.entityName).toBe('AudioFile');
  });

  it('should return 200 idempotent on retry without error', async () => {
    // First invocation
    const req1 = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);

    // Second invocation (retry)
    const req2 = createJsonRequest({
      transcriptionId: testJobId,
      userId: ownerUserId,
      jobType: 'deposition',
    });
    const res2 = await POST(req2);
    expect(res2.status).toBe(200);

    const json2 = await res2.json();
    expect(json2.success).toBe(true);
    expect(json2.idempotent).toBe(true);
    expect(json2.status).toBe('processing');
  });
});

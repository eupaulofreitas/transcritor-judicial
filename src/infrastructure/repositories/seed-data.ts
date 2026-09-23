import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';

export async function seedInitialTranscriptions(
  repository: TranscriptionRepositoryPort,
  userId: string = 'demo-user-001'
): Promise<void> {
  const existing = await repository.findAll({ userId });
  if (existing.total > 0) {
    return;
  }

  // Demonstração 01: Áudio Concluído com 2 falantes
  const demo01 = new TranscriptionJob({
    id: 'demo-job-0001-aaaa-bbbb-ccccdddd0001',
    userId,
    title: 'Arquivo de demonstração 01',
    type: 'general',
    status: 'completed',
    caseReference: 'REF-DEMO-001',
    audioMetadata: {
      fileName: 'demonstracao_01.mp3',
      durationSeconds: 120,
      mimeType: 'audio/mp3',
      fileSizeBytes: 1920000,
      storageUri: 'gs://demo-bucket/demonstracao_01.mp3',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 2,
      maxSpeakers: 2,
    },
    result: {
      fullText:
        'Iniciando gravação de teste para verificação do motor de transcrição. Confirmamos o recebimento dos dados de demonstração sem menção a dados reais.',
      speakers: [
        {
          speakerId: 'spk-001',
          technicalLabel: 'SPEAKER_00',
          displayName: 'Falante 1',
        },
        {
          speakerId: 'spk-002',
          technicalLabel: 'SPEAKER_01',
          displayName: 'Falante 2',
        },
      ],
      segments: [
        {
          id: 'seg-demo-01',
          speakerId: 'spk-001',
          technicalLabel: 'SPEAKER_00',
          displayName: 'Falante 1',
          startTime: 0.0,
          endTime: 6.5,
          text: 'Iniciando gravação de teste para verificação do motor de transcrição.',
          confidence: 0.98,
          words: [
            { word: 'Iniciando', startTime: 0.0, endTime: 0.8, confidence: 0.99 },
            { word: 'gravação', startTime: 0.8, endTime: 1.5, confidence: 0.98 },
            { word: 'de', startTime: 1.5, endTime: 1.7, confidence: 0.99 },
            { word: 'teste', startTime: 1.7, endTime: 2.2, confidence: 0.98 },
          ],
        },
        {
          id: 'seg-demo-02',
          speakerId: 'spk-002',
          technicalLabel: 'SPEAKER_01',
          displayName: 'Falante 2',
          startTime: 7.0,
          endTime: 14.2,
          text: 'Confirmamos o recebimento dos dados de demonstração sem menção a dados reais.',
          confidence: 0.96,
          words: [],
        },
      ],
      summary: 'Registro sintético para teste de ponta a ponta do pipeline de transcrição.',
    },
    errorMessage: null,
    createdAt: new Date(Date.now() - 3600 * 1000 * 2),
    updatedAt: new Date(Date.now() - 3600 * 1000 * 2),
  });

  // Demonstração 02: Áudio Curto com 1 falante
  const demo02 = new TranscriptionJob({
    id: 'demo-job-0002-aaaa-bbbb-ccccdddd0002',
    userId,
    title: 'Arquivo de demonstração 02',
    type: 'interview',
    status: 'completed',
    caseReference: 'REF-DEMO-002',
    audioMetadata: {
      fileName: 'demonstracao_02.wav',
      durationSeconds: 45,
      mimeType: 'audio/wav',
      fileSizeBytes: 720000,
      storageUri: 'gs://demo-bucket/demonstracao_02.wav',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 1,
      maxSpeakers: 2,
    },
    result: {
      fullText: 'Exemplo de fala contínua com pontuação e carimbos de tempo preservados.',
      speakers: [
        {
          speakerId: 'spk-001',
          technicalLabel: 'SPEAKER_00',
          displayName: 'Falante 1',
        },
      ],
      segments: [
        {
          id: 'seg-demo-10',
          speakerId: 'spk-001',
          technicalLabel: 'SPEAKER_00',
          displayName: 'Falante 1',
          startTime: 0.0,
          endTime: 5.2,
          text: 'Exemplo de fala contínua com pontuação e carimbos de tempo preservados.',
          confidence: 0.97,
          words: [],
        },
      ],
      summary: 'Gravação monotemática para homologação do modelo de segmentação.',
    },
    errorMessage: null,
    createdAt: new Date(Date.now() - 3600 * 1000 * 12),
    updatedAt: new Date(Date.now() - 3600 * 1000 * 12),
  });

  // Demonstração 03: Processamento em andamento
  const demo03 = new TranscriptionJob({
    id: 'demo-job-0003-aaaa-bbbb-ccccdddd0003',
    userId,
    title: 'Arquivo de demonstração 03',
    type: 'meeting',
    status: 'processing',
    caseReference: null,
    audioMetadata: {
      fileName: 'demonstracao_03.m4a',
      durationSeconds: 300,
      mimeType: 'audio/m4a',
      fileSizeBytes: 4800000,
      storageUri: 'gs://demo-bucket/demonstracao_03.m4a',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 2,
      maxSpeakers: 4,
    },
    result: null,
    errorMessage: null,
    createdAt: new Date(Date.now() - 300 * 1000),
    updatedAt: new Date(Date.now() - 300 * 1000),
  });

  await repository.save(demo01);
  await repository.save(demo02);
  await repository.save(demo03);
}

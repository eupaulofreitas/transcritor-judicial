import { TranscriptionJob } from '@/domain/entities/transcription-job';
import { TranscriptionRepositoryPort } from '@/application/ports/transcription-repository.port';

export async function seedInitialTranscriptions(
  repository: TranscriptionRepositoryPort
): Promise<void> {
  const existing = await repository.findAll();
  if (existing.total > 0) {
    return;
  }

  // Seed 1: Audiência de Instrução e Julgamento - 1ª Vara Cível de São Paulo
  const job1 = new TranscriptionJob({
    id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    caseId: 'f1e2d3c4-b5a6-4f7e-8d9c-0b1a2f3e4d5c',
    caseNumber: '5001234-83.2024.8.26.0100',
    title: 'Audiência de Instrução e Julgamento - Ação Indenizatória',
    type: 'hearing',
    status: 'completed',
    audioMetadata: {
      fileName: 'audiencia_instrucao_5001234.mp3',
      durationSeconds: 1845,
      mimeType: 'audio/mp3',
      fileSizeBytes: 29520000,
      storageUri: 'gs://legal-transcriber-raw/audio/2026/09/audiencia_instrucao_5001234.mp3',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 3,
      maxSpeakers: 5,
    },
    result: {
      fullText:
        'Declaro aberta a presente audiência de instrução e julgamento relativa aos autos número 5001234-83.2024.8.26.0100. Pela ordem, passo a palavra ao procurador do autor para esclarecer os pontos controvertidos da inicial. Excelência, reiteramos que a rescisão contratual foi unilateral e arbitrária.',
      detectedSpeakers: [
        { speakerTag: 'SPEAKER_01', assignedRole: 'judge', assignedName: 'Dr. Roberto Silveira (Magistrado)' },
        { speakerTag: 'SPEAKER_02', assignedRole: 'plaintiff_lawyer', assignedName: 'Dra. Camila Nogueira (OAB/SP 312.450)' },
        { speakerTag: 'SPEAKER_03', assignedRole: 'defense_lawyer', assignedName: 'Dr. Marcos Albuquerque (OAB/SP 198.712)' },
      ],
      segments: [
        {
          id: 'seg-1',
          speakerTag: 'SPEAKER_01',
          speakerRole: 'judge',
          speakerName: 'Dr. Roberto Silveira (Magistrado)',
          startTime: 0.0,
          endTime: 12.4,
          text: 'Declaro aberta a presente audiência de instrução e julgamento relativa aos autos número 5001234-83.2024.8.26.0100.',
          confidence: 0.98,
          words: [
            { word: 'Declaro', startTime: 0.0, endTime: 0.8, confidence: 0.99 },
            { word: 'aberta', startTime: 0.8, endTime: 1.3, confidence: 0.98 },
            { word: 'a', startTime: 1.3, endTime: 1.4, confidence: 0.99 },
            { word: 'audiência', startTime: 1.4, endTime: 2.1, confidence: 0.97 },
          ],
        },
        {
          id: 'seg-2',
          speakerTag: 'SPEAKER_01',
          speakerRole: 'judge',
          speakerName: 'Dr. Roberto Silveira (Magistrado)',
          startTime: 12.8,
          endTime: 21.0,
          text: 'Pela ordem, passo a palavra ao procurador do autor para esclarecer os pontos controvertidos da inicial.',
          confidence: 0.96,
          words: [],
        },
        {
          id: 'seg-3',
          speakerTag: 'SPEAKER_02',
          speakerRole: 'plaintiff_lawyer',
          speakerName: 'Dra. Camila Nogueira (OAB/SP 312.450)',
          startTime: 21.5,
          endTime: 38.2,
          text: 'Excelência, reiteramos que a rescisão contratual operada pela ré ocorreu sem qualquer notificação prévia de 30 dias.',
          confidence: 0.95,
          words: [],
        },
        {
          id: 'seg-4',
          speakerTag: 'SPEAKER_03',
          speakerRole: 'defense_lawyer',
          speakerName: 'Dr. Marcos Albuquerque (OAB/SP 198.712)',
          startTime: 38.6,
          endTime: 55.0,
          text: 'A defesa contradita afirmando que os e-mails de cobrança e inadimplemento foram reiteradamente enviados no mês de março.',
          confidence: 0.94,
          words: [],
        },
      ],
      analysis: {
        summary:
          'Audiência de instrução cível com sustentação preliminar das partes sobre rescisão imotivada de contrato de prestação de serviços. O patrono do autor alega ausência de aviso prévio de 30 dias, ao passo que a defesa argui exceção do contrato não cumprido por inadimplemento anterior.',
        keyTopics: [
          { topic: 'Abertura e Qualificação', timeRanges: [{ start: 0, end: 12.4 }] },
          { topic: 'Alegação de Rescisão Imotivada', timeRanges: [{ start: 21.5, end: 38.2 }] },
          { topic: 'Contraponto da Defesa - Inadimplemento', timeRanges: [{ start: 38.6, end: 55.0 }] },
        ],
        entities: [
          { name: '5001234-83.2024.8.26.0100', type: 'process_number', mentionCount: 1 },
          { name: 'Dra. Camila Nogueira', type: 'person', mentionCount: 1 },
          { name: 'Dr. Marcos Albuquerque', type: 'person', mentionCount: 1 },
        ],
        statements: [
          {
            speakerTag: 'SPEAKER_02',
            speakerRole: 'plaintiff_lawyer',
            quote: 'A rescisão contratual operada pela ré ocorreu sem qualquer notificação prévia de 30 dias.',
            timestamp: 21.5,
            category: 'allegation',
            relevanceScore: 0.95,
          },
          {
            speakerTag: 'SPEAKER_03',
            speakerRole: 'defense_lawyer',
            quote: 'Os e-mails de cobrança e inadimplemento foram reiteradamente enviados no mês de março.',
            timestamp: 38.6,
            category: 'contradiction',
            relevanceScore: 0.88,
          },
        ],
      },
    },
    errorMessage: null,
    createdAt: new Date(Date.now() - 3600 * 1000 * 4),
    updatedAt: new Date(Date.now() - 3600 * 1000 * 4),
  });

  // Seed 2: Oitiva de Testemunha
  const job2 = new TranscriptionJob({
    id: 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e',
    caseId: 'f1e2d3c4-b5a6-4f7e-8d9c-0b1a2f3e4d5c',
    caseNumber: '0010982-62.2023.5.02.0042',
    title: 'Oitiva de Testemunha Chave - Reclamatória Trabalhista',
    type: 'deposition',
    status: 'completed',
    audioMetadata: {
      fileName: 'testemunha_silva_trabalhista.wav',
      durationSeconds: 1220,
      mimeType: 'audio/wav',
      fileSizeBytes: 39040000,
      storageUri: 'gs://legal-transcriber-raw/audio/2026/09/testemunha_silva_trabalhista.wav',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 2,
      maxSpeakers: 4,
    },
    result: {
      fullText:
        'A testemunha foi advertida e compromissada na forma da lei. Testemunha, o reclamante realizava horas extras habituais além da 8ª diária? Sim, com certeza, nós saíamos habitualmente às 21 horas.',
      detectedSpeakers: [
        { speakerTag: 'SPEAKER_01', assignedRole: 'judge', assignedName: 'Magistrado do Trabalho' },
        { speakerTag: 'SPEAKER_02', assignedRole: 'witness', assignedName: 'Sr. João da Silva (Testemunha)' },
      ],
      segments: [
        {
          id: 'seg-10',
          speakerTag: 'SPEAKER_01',
          speakerRole: 'judge',
          speakerName: 'Magistrado do Trabalho',
          startTime: 0.0,
          endTime: 8.5,
          text: 'A testemunha foi advertida e compromissada na forma da lei.',
          confidence: 0.99,
          words: [],
        },
        {
          id: 'seg-11',
          speakerTag: 'SPEAKER_01',
          speakerRole: 'judge',
          speakerName: 'Magistrado do Trabalho',
          startTime: 9.0,
          endTime: 16.2,
          text: 'Testemunha, o reclamante realizava horas extras habituais além da 8ª diária?',
          confidence: 0.97,
          words: [],
        },
        {
          id: 'seg-12',
          speakerTag: 'SPEAKER_02',
          speakerRole: 'witness',
          speakerName: 'Sr. João da Silva (Testemunha)',
          startTime: 16.8,
          endTime: 25.4,
          text: 'Sim, com certeza, nós saíamos habitualmente às 21 horas e não tínhamos intervalo de uma hora.',
          confidence: 0.94,
          words: [],
        },
      ],
      analysis: {
        summary:
          'Depoimento testemunhal presencial corroborando jornada extraordinária até as 21h sem usufruto integral do intervalo intrajornada.',
        keyTopics: [
          { topic: 'Compromisso Legal', timeRanges: [{ start: 0, end: 8.5 }] },
          { topic: 'Jornada Extraordinária e Intervalo', timeRanges: [{ start: 9.0, end: 25.4 }] },
        ],
        entities: [
          { name: 'Sr. João da Silva', type: 'person', mentionCount: 1 },
          { name: '0010982-62.2023.5.02.0042', type: 'process_number', mentionCount: 1 },
        ],
        statements: [
          {
            speakerTag: 'SPEAKER_02',
            speakerRole: 'witness',
            quote: 'Nós saíamos habitualmente às 21 horas e não tínhamos intervalo de uma hora.',
            timestamp: 16.8,
            category: 'relevant_fact',
            relevanceScore: 0.97,
          },
        ],
      },
    },
    errorMessage: null,
    createdAt: new Date(Date.now() - 3600 * 1000 * 24),
    updatedAt: new Date(Date.now() - 3600 * 1000 * 24),
  });

  // Seed 3: Processamento em andamento
  const job3 = new TranscriptionJob({
    id: 'c3d4e5f6-a7b8-4c9d-0e1f-2a3b4c5d6e7f',
    caseId: null,
    caseNumber: '1004555-89.2025.8.26.0001',
    title: 'Interrogatório de Custódia - 2ª Vara Criminal',
    type: 'interrogation',
    status: 'processing',
    audioMetadata: {
      fileName: 'custodia_2026_09_23.m4a',
      durationSeconds: 2400,
      mimeType: 'audio/m4a',
      fileSizeBytes: 42000000,
      storageUri: 'gs://legal-transcriber-raw/audio/2026/09/custodia_2026_09_23.m4a',
      channels: 1,
      sampleRateHertz: 16000,
    },
    diarizationConfig: {
      languageCode: 'pt-BR',
      enableSpeakerDiarization: true,
      minSpeakers: 2,
      maxSpeakers: 5,
    },
    result: null,
    errorMessage: null,
    createdAt: new Date(Date.now() - 600 * 1000),
    updatedAt: new Date(Date.now() - 600 * 1000),
  });

  await repository.save(job1);
  await repository.save(job2);
  await repository.save(job3);
}

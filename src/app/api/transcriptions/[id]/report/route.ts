import { NextRequest, NextResponse } from 'next/server';
import { getTranscriptionRepository } from '@/infrastructure/adapters';
import { authenticateRequest } from '@/infrastructure/auth/auth.middleware';
import { TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  buildTranscriptionReportData,
  buildReportFileName,
} from '@/domain/report/transcription-report.dto';
import { generateDocxReport } from '@/infrastructure/reports/docx-report.generator';
import { generatePdfReport } from '@/infrastructure/reports/pdf-report.generator';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@/domain/errors/domain-errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const authUser = await authenticateRequest(request);
    const { id } = await context.params;

    const { searchParams } = new URL(request.url);
    const format = (searchParams.get('format') || 'docx').toLowerCase();

    if (format !== 'docx' && format !== 'pdf') {
      return NextResponse.json(
        { error: 'Formato inválido. Os formatos suportados são "docx" e "pdf".' },
        { status: 400 }
      );
    }

    const repository = getTranscriptionRepository();
    const job = await repository.findById(id);

    if (!job) {
      return NextResponse.json(
        { error: `Trabalho de transcrição ${id} não encontrado.` },
        { status: 404 }
      );
    }

    // Strict multi-tenant verification: authenticated uid must match job owner
    if (job.userId !== authUser.uid) {
      return NextResponse.json(
        { error: 'Acesso negado: você não tem permissão para acessar este relatório.' },
        { status: 403 }
      );
    }

    if (job.status !== 'completed') {
      return NextResponse.json(
        { error: 'Relatório disponível após a conclusão do processamento.' },
        { status: 409 }
      );
    }

    const jobProps =
      'toJSON' in job && typeof (job as { toJSON?: () => unknown }).toJSON === 'function'
        ? ((job as { toJSON: () => unknown }).toJSON() as TranscriptionJobProps)
        : (job as unknown as TranscriptionJobProps);
    const reportData = buildTranscriptionReportData(jobProps);
    const fileName = buildReportFileName(jobProps, format as 'docx' | 'pdf');

    let buffer: Buffer;
    let contentType: string;

    if (format === 'docx') {
      buffer = await generateDocxReport(reportData);
      contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    } else {
      buffer = await generatePdfReport(reportData);
      contentType = 'application/pdf';
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': String(buffer.length),
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json({ error: error.message }, { status: 401 });
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof NotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: 400 });
    }

    console.error('Erro ao gerar relatório de transcrição:', error);
    return NextResponse.json(
      { error: 'Erro interno ao gerar o arquivo de relatório.' },
      { status: 500 }
    );
  }
}

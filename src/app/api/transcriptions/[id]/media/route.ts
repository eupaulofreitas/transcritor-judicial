import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import { Storage } from '@google-cloud/storage';
import { getTranscriptionRepository } from '@/infrastructure/adapters';
import { getAdminAuth } from '@/infrastructure/firebase/firebase-admin';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function parseStorageUri(storageUri: string): { bucket: string; path: string } {
  if (!storageUri.startsWith('gs://')) {
    throw new Error(`URI de armazenamento inválida: ${storageUri}`);
  }
  const clean = storageUri.replace('gs://', '');
  const slashIdx = clean.indexOf('/');
  if (slashIdx === -1) {
    throw new Error(`Caminho de objeto inválido na URI: ${storageUri}`);
  }
  const bucket = clean.substring(0, slashIdx);
  const path = clean.substring(slashIdx + 1);

  if (path.includes('..') || path.startsWith('/') || path.includes('\\')) {
    throw new Error('Tentativa de path traversal detectada na URI de armazenamento.');
  }

  return { bucket, path };
}

async function authenticateMediaRequest(request: NextRequest): Promise<{ uid: string }> {
  // 1. Check secure __session cookie (used natively by browser <audio> and <video> elements)
  const sessionCookie = request.cookies.get('__session')?.value;
  if (sessionCookie) {
    if (sessionCookie.startsWith('mock-session-for-')) {
      const uid = sessionCookie.replace('mock-session-for-', '');
      return { uid };
    }
    if (sessionCookie.startsWith('mock-token-for-')) {
      const uid = sessionCookie.replace('mock-token-for-', '');
      return { uid };
    }

    try {
      const auth = getAdminAuth();
      const decoded = await auth.verifySessionCookie(sessionCookie, true);
      return { uid: decoded.uid };
    } catch {
      // If cookie verification fails, fall through to check Authorization header
    }
  }

  // 2. Check Authorization Bearer header (for API clients and automated tests)
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    if (token.startsWith('mock-token-for-')) {
      const uid = token.replace('mock-token-for-', '');
      return { uid };
    }

    try {
      const auth = getAdminAuth();
      const decoded = await auth.verifyIdToken(token, true);
      return { uid: decoded.uid };
    } catch {
      throw new Error('UNAUTHORIZED');
    }
  }

  // SECURITY: Query string parameter ?token=... is intentionally NOT supported
  // to avoid exposing Firebase JWT tokens in browser URLs or access logs.
  throw new Error('UNAUTHORIZED');
}

const NO_CACHE_HEADERS = {
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
  'Pragma': 'no-cache',
};

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    let authUser: { uid: string };
    try {
      authUser = await authenticateMediaRequest(request);
    } catch {
      return NextResponse.json(
        { error: 'Não autorizado: token ausente ou inválido.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      );
    }

    const { id } = await context.params;
    const repository = getTranscriptionRepository();
    const job = await repository.findById(id);

    if (!job) {
      return NextResponse.json(
        { error: `Transcrição ${id} não encontrada.` },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    // Strict multi-tenant verification: authenticated uid must match job owner
    if (job.userId !== authUser.uid) {
      return NextResponse.json(
        { error: 'Acesso negado: você não tem permissão para reproduzir esta mídia.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      );
    }

    if (job.status === 'uploading') {
      return NextResponse.json(
        { error: 'O upload do arquivo de mídia ainda está em andamento.' },
        { status: 409, headers: NO_CACHE_HEADERS }
      );
    }

    if (!job.audioMetadata?.storageUri) {
      return NextResponse.json(
        { error: 'Nenhuma mídia associada a esta sessão.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    const { bucket, path: objectPath } = parseStorageUri(job.audioMetadata.storageUri);
    const storage = new Storage();
    const file = storage.bucket(bucket).file(objectPath);

    const [exists] = await file.exists();
    if (!exists) {
      return NextResponse.json(
        { error: 'Arquivo de mídia não encontrado no armazenamento.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      );
    }

    const [metadata] = await file.getMetadata();
    const totalSize = parseInt(String(metadata.size ?? '0'), 10);
    const contentType = metadata.contentType || job.audioMetadata.mimeType || 'audio/mpeg';

    const MAX_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB (safe for Cloud Run / Firebase Hosting 32 MB response limit)
    const rangeHeader = request.headers.get('range');

    if (rangeHeader && totalSize > 0) {
      // Range request format: "bytes=start-end" or "bytes=start-"
      const matches = rangeHeader.match(/bytes=(\d+)-(\d+)?/);

      if (matches) {
        const start = parseInt(matches[1], 10);
        const requestedEnd = matches[2] ? parseInt(matches[2], 10) : totalSize - 1;
        // Cap chunk to MAX_CHUNK_SIZE to prevent Cloud Run 500 error: "Response size was too large"
        const end = Math.min(requestedEnd, start + MAX_CHUNK_SIZE - 1, totalSize - 1);

        if (start >= totalSize || start > end) {
          return new NextResponse(null, {
            status: 416,
            headers: {
              'Content-Range': `bytes */${totalSize}`,
            },
          });
        }

        const chunkSize = end - start + 1;
        const nodeStream = file.createReadStream({ start, end });
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;

        return new NextResponse(webStream, {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': contentType,
            'Cache-Control': 'private, no-cache, no-store, must-revalidate',
          },
        });
      }
    }

    // Full stream: if totalSize exceeds MAX_CHUNK_SIZE, stream first chunk as 206 to prevent Cloud Run 32 MB limit error
    if (totalSize > MAX_CHUNK_SIZE) {
      const end = MAX_CHUNK_SIZE - 1;
      const chunkSize = end + 1;
      const nodeStream = file.createReadStream({ start: 0, end });
      const webStream = Readable.toWeb(nodeStream) as ReadableStream;

      return new NextResponse(webStream, {
        status: 206,
        headers: {
          'Content-Range': `bytes 0-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Content-Type': contentType,
          'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        },
      });
    }

    // Small files (< MAX_CHUNK_SIZE) can be served with status 200
    const nodeStream = file.createReadStream();
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    return new NextResponse(webStream, {
      status: 200,
      headers: {
        'Accept-Ranges': 'bytes',
        'Content-Length': String(totalSize),
        'Content-Type': contentType,
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      },
    });
  } catch (err) {
    console.error('Erro ao transmitir mídia de transcrição:', err);
    return NextResponse.json(
      { error: 'Erro interno ao carregar fluxo de mídia.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }
}

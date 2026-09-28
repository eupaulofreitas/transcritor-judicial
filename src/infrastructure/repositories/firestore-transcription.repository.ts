import { Firestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { TranscriptionJob, TranscriptionJobProps } from '@/domain/entities/transcription-job';
import {
  TranscriptionFilter,
  TranscriptionRepositoryPort,
} from '@/application/ports/transcription-repository.port';
import { getAdminFirestore } from '@/infrastructure/firebase/firebase-admin';

export class FirestoreTranscriptionRepository implements TranscriptionRepositoryPort {
  private readonly db: Firestore;

  constructor(customDb?: Firestore) {
    this.db = customDb ?? getAdminFirestore();
  }

  public async save(job: TranscriptionJob): Promise<void> {
    const docRef = this.db.collection('transcriptions').doc(job.id);
    const data = job.toJSON();

    // RACE CONDITION GUARD: If the session in Firestore is ALREADY cancelled,
    // a late worker or process saving status !== 'cancelled' MUST NOT overwrite it!
    if (data.status !== 'cancelled' && typeof docRef.get === 'function') {
      try {
        const snap = await docRef.get();
        if (snap?.exists && snap.data()?.status === 'cancelled') {
          console.warn(`[FirestoreRepo] Ignorando tentativa de sobrescrever sessão cancelada ${job.id} com status=${data.status}`);
          return;
        }
      } catch (checkErr) {
        console.warn(`[FirestoreRepo] Falha não impeditiva ao verificar status prévio de ${job.id}:`, checkErr);
      }
    }

    const sanitizeFirestoreData = <T>(obj: T): T => {
      if (obj === null || obj === undefined) {
        return null as unknown as T;
      }
      if (Array.isArray(obj)) {
        return obj.map((item) => sanitizeFirestoreData(item)) as unknown as T;
      }
      if (typeof obj === 'object') {
        if (
          obj instanceof Timestamp ||
          obj instanceof Date ||
          ('_methodName' in (obj as Record<string, unknown>))
        ) {
          return obj;
        }
        const clean: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
          if (value !== undefined) {
            clean[key] = sanitizeFirestoreData(value);
          }
        }
        return clean as T;
      }
      return obj;
    };

    const firestoreData: Record<string, unknown> = sanitizeFirestoreData({
      id: data.id,
      userId: data.userId,
      title: data.title,
      type: data.type,
      status: data.status,
      caseReference: data.caseReference ?? null,
      context: data.context ?? null,
      eventDate: data.eventDate ?? null,
      audioMetadata: data.audioMetadata ?? null,
      diarizationConfig: data.diarizationConfig,
      result: data.result ? sanitizeFirestoreData(data.result) : null,
      progress: data.progress
        ? {
            ...data.progress,
            startedAt: Timestamp.fromDate(new Date(data.progress.startedAt)),
            updatedAt: Timestamp.fromDate(new Date(data.progress.updatedAt)),
          }
        : null,
      cancellationRequested: data.cancellationRequested ?? false,
      deletionRequested: data.deletionRequested ?? false,
      cancelledAt: data.cancelledAt ? Timestamp.fromDate(new Date(data.cancelledAt)) : null,
      completedAt: data.completedAt ? Timestamp.fromDate(new Date(data.completedAt)) : null,
      errorMessage: data.errorMessage ?? null,
      includeVisualDescription: data.includeVisualDescription ?? false,
      visualDescriptionStatus: data.visualDescriptionStatus ?? null,
      createdAt: Timestamp.fromDate(data.createdAt),
      updatedAt: FieldValue.serverTimestamp(),
    });


    const subOps: Array<{ ref: FirebaseFirestore.DocumentReference; data: unknown }> = [];
    const obsoleteDocRefs: FirebaseFirestore.DocumentReference[] = [];

    // Store granular subcollections when result is present
    if (data.result) {
      // Find existing documents in subcollections to remove obsolete/orphan docs from previous partial attempts
      try {
        const getExistingDocRefs = async (collectionName: string): Promise<FirebaseFirestore.DocumentReference[]> => {
          const coll = docRef.collection(collectionName);
          if (typeof coll.listDocuments === 'function') {
            return await coll.listDocuments();
          }
          if (typeof coll.select === 'function') {
            const snap = await coll.select().get();
            return snap.docs.map((d: FirebaseFirestore.QueryDocumentSnapshot) => d.ref);
          }
          if (typeof coll.get === 'function') {
            const snap = await coll.get();
            return snap.docs.map((d: FirebaseFirestore.QueryDocumentSnapshot) => d.ref);
          }
          return [];
        };

        const [existingBlockRefs, existingSpeakerRefs] = await Promise.all([
          getExistingDocRefs('blocks'),
          getExistingDocRefs('speakers'),
        ]);

        const newBlockIds = new Set(data.result.segments?.map(s => s.id) ?? []);
        for (const ref of existingBlockRefs) {
          if (!newBlockIds.has(ref.id)) {
            obsoleteDocRefs.push(ref);
          }
        }

        const newSpeakerIds = new Set(data.result.speakers?.map(s => s.speakerId) ?? []);
        for (const ref of existingSpeakerRefs) {
          if (!newSpeakerIds.has(ref.id)) {
            obsoleteDocRefs.push(ref);
          }
        }
      } catch {
        // Safe fallback in environments where subcollection querying is unsupported
      }

      if (data.result.speakers) {
        for (const speaker of data.result.speakers) {
          subOps.push({
            ref: docRef.collection('speakers').doc(speaker.speakerId),
            data: sanitizeFirestoreData(speaker),
          });
        }
      }

      if (data.result.segments) {
        for (const segment of data.result.segments) {
          subOps.push({
            ref: docRef.collection('blocks').doc(segment.id),
            data: sanitizeFirestoreData(segment),
          });
        }
      }

      if (data.result.summary) {
        subOps.push({
          ref: docRef.collection('analyses').doc('summary'),
          data: {
            type: 'summary',
            content: data.result.summary,
            updatedAt: FieldValue.serverTimestamp(),
          },
        });
      }
    }

    type BatchOp =
      | { type: 'set'; ref: FirebaseFirestore.DocumentReference; data: unknown }
      | { type: 'delete'; ref: FirebaseFirestore.DocumentReference };

    const allOps: BatchOp[] = [
      ...obsoleteDocRefs.map(ref => ({ type: 'delete' as const, ref })),
      ...subOps.map(op => ({ type: 'set' as const, ref: op.ref, data: op.data })),
    ];

    const BATCH_LIMIT = 400; // Safe threshold well within Firestore's 500-write limit

    if (allOps.length + 1 <= BATCH_LIMIT) {
      const batch = this.db.batch();
      for (const op of allOps) {
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else {
          batch.set(op.ref, op.data as FirebaseFirestore.DocumentData, { merge: true });
        }
      }
      batch.set(docRef, firestoreData, { merge: true });
      await batch.commit();
      return;
    }

    // For large collections of segments and deletes, chunk writes into batches.
    // The main document with updated status is persisted in the LAST batch.
    // If any previous subcollection batch fails, status completed is never committed.
    for (let i = 0; i < allOps.length; i += BATCH_LIMIT) {
      const chunk = allOps.slice(i, i + BATCH_LIMIT);
      const isLastChunk = i + BATCH_LIMIT >= allOps.length;

      const batch = this.db.batch();
      for (const op of chunk) {
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else {
          batch.set(op.ref, op.data as FirebaseFirestore.DocumentData, { merge: true });
        }
      }

      if (isLastChunk) {
        batch.set(docRef, firestoreData, { merge: true });
      }

      await batch.commit();
    }
  }

  public async findById(id: string): Promise<TranscriptionJob | null> {
    const docRef = this.db.collection('transcriptions').doc(id);
    const snapshot = await docRef.get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();
    if (!data) {
      return null;
    }

    return this.mapDocToEntity(data, snapshot.id);
  }

  public async findAll(
    filter?: TranscriptionFilter
  ): Promise<{ items: TranscriptionJob[]; total: number }> {
    let query: FirebaseFirestore.Query = this.db.collection('transcriptions');

    if (filter?.userId) {
      query = query.where('userId', '==', filter.userId);
    }

    if (filter?.status) {
      query = query.where('status', '==', filter.status);
    }

    if (filter?.type) {
      query = query.where('type', '==', filter.type);
    }

    // Default sorting by createdAt descending
    query = query.orderBy('createdAt', 'desc');

    const snapshot = await query.get();
    let allItems = snapshot.docs.map(doc => this.mapDocToEntity(doc.data(), doc.id));

    if (filter?.search) {
      const q = filter.search.toLowerCase();
      allItems = allItems.filter(
        item =>
          item.title.toLowerCase().includes(q) ||
          (item.caseReference && item.caseReference.toLowerCase().includes(q))
      );
    }

    const total = allItems.length;
    const offset = filter?.offset ?? 0;
    const limit = filter?.limit ?? 20;
    const paginated = allItems.slice(offset, offset + limit);

    return {
      items: paginated,
      total,
    };
  }

  public async delete(id: string): Promise<void> {
    const docRef = this.db.collection('transcriptions').doc(id);

    // Recursively clean subcollections (blocks, speakers, analyses)
    const subcollections = ['blocks', 'speakers', 'analyses'];
    for (const subName of subcollections) {
      try {
        const subColl = docRef.collection(subName);
        const snap = await subColl.get();
        if (!snap.empty) {
          const batch = this.db.batch();
          snap.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
      } catch {
        // Safe fallback if subcollection does not exist
      }
    }

    // Clean any lingering lease document
    try {
      await this.db.collection('transcription_leases').doc(id).delete();
    } catch {
      // Safe fallback
    }

    // Delete the main document
    await docRef.delete();
  }

  private mapDocToEntity(data: FirebaseFirestore.DocumentData, docId?: string): TranscriptionJob {
    const createdAt =
      data.createdAt instanceof Timestamp
        ? data.createdAt.toDate()
        : new Date(data.createdAt || Date.now());

    const updatedAt =
      data.updatedAt instanceof Timestamp
        ? data.updatedAt.toDate()
        : new Date(data.updatedAt || Date.now());

    let progress = null;
    if (data.progress) {
      progress = {
        stage: data.progress.stage,
        percent: data.progress.percent ?? 0,
        currentChunk: data.progress.currentChunk,
        totalChunks: data.progress.totalChunks,
        processedDurationSeconds: data.progress.processedDurationSeconds,
        totalDurationSeconds: data.progress.totalDurationSeconds,
        estimatedRemainingSeconds: data.progress.estimatedRemainingSeconds,
        startedAt:
          data.progress.startedAt instanceof Timestamp
            ? data.progress.startedAt.toDate()
            : new Date(data.progress.startedAt || Date.now()),
        updatedAt:
          data.progress.updatedAt instanceof Timestamp
            ? data.progress.updatedAt.toDate()
            : new Date(data.progress.updatedAt || Date.now()),
        message: data.progress.message,
      };
    }

    const props: TranscriptionJobProps = {
      id: data.id || docId || '',
      userId: data.userId,
      title: data.title || 'Sessão sem título',
      type: data.type || 'hearing',
      status: data.status || 'uploaded',
      caseReference: data.caseReference ?? null,
      context: data.context ?? null,
      eventDate: data.eventDate ?? null,
      audioMetadata: data.audioMetadata ?? null,
      diarizationConfig: data.diarizationConfig ?? {
        languageCode: 'pt-BR',
        enableSpeakerDiarization: true,
        minSpeakers: 1,
        maxSpeakers: 6,
      },
      result: data.result ?? null,
      progress,
      cancellationRequested: data.cancellationRequested ?? false,
      deletionRequested: data.deletionRequested ?? false,
      cancelledAt: data.cancelledAt instanceof Timestamp
        ? data.cancelledAt.toDate()
        : data.cancelledAt
        ? new Date(data.cancelledAt)
        : null,
      completedAt: data.completedAt instanceof Timestamp
        ? data.completedAt.toDate()
        : data.completedAt
        ? new Date(data.completedAt)
        : null,
      errorMessage: data.errorMessage ?? null,
      includeVisualDescription: Boolean(data.includeVisualDescription),
      visualDescriptionStatus: data.visualDescriptionStatus ?? null,
      createdAt,
      updatedAt,
    };

    return new TranscriptionJob(props);
  }
}


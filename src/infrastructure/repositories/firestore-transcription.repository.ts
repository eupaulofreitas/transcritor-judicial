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

    const firestoreData = {
      id: data.id,
      userId: data.userId,
      title: data.title,
      type: data.type,
      status: data.status,
      caseReference: data.caseReference ?? null,
      audioMetadata: data.audioMetadata ?? null,
      diarizationConfig: data.diarizationConfig,
      result: data.result ?? null,
      errorMessage: data.errorMessage ?? null,
      createdAt: Timestamp.fromDate(data.createdAt),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const batch = this.db.batch();
    batch.set(docRef, firestoreData, { merge: true });

    // Store granular subcollections when result is present
    if (data.result) {
      if (data.result.speakers) {
        for (const speaker of data.result.speakers) {
          const spkRef = docRef.collection('speakers').doc(speaker.speakerId);
          batch.set(spkRef, speaker, { merge: true });
        }
      }

      if (data.result.segments) {
        for (const segment of data.result.segments) {
          const segRef = docRef.collection('blocks').doc(segment.id);
          batch.set(segRef, segment, { merge: true });
        }
      }

      if (data.result.summary) {
        const analysisRef = docRef.collection('analyses').doc('summary');
        batch.set(
          analysisRef,
          {
            type: 'summary',
            content: data.result.summary,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    await batch.commit();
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

    return this.mapDocToEntity(data);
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
    let allItems = snapshot.docs.map(doc => this.mapDocToEntity(doc.data()));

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
    await docRef.delete();
  }

  private mapDocToEntity(data: FirebaseFirestore.DocumentData): TranscriptionJob {
    const createdAt =
      data.createdAt instanceof Timestamp
        ? data.createdAt.toDate()
        : new Date(data.createdAt || Date.now());

    const updatedAt =
      data.updatedAt instanceof Timestamp
        ? data.updatedAt.toDate()
        : new Date(data.updatedAt || Date.now());

    const props: TranscriptionJobProps = {
      id: data.id,
      userId: data.userId,
      title: data.title,
      type: data.type,
      status: data.status,
      caseReference: data.caseReference ?? null,
      audioMetadata: data.audioMetadata ?? null,
      diarizationConfig: data.diarizationConfig,
      result: data.result ?? null,
      errorMessage: data.errorMessage ?? null,
      createdAt,
      updatedAt,
    };

    return new TranscriptionJob(props);
  }
}

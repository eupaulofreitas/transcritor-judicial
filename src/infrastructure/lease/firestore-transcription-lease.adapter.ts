import { Firestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import {
  TranscriptionLeasePort,
  ProcessingLease,
  AcquireLeaseResult,
} from '@/application/ports/transcription-lease.port';
import { getAdminFirestore } from '@/infrastructure/firebase/firebase-admin';

export class FirestoreTranscriptionLeaseAdapter implements TranscriptionLeasePort {
  private readonly db: Firestore;

  constructor(customDb?: Firestore) {
    this.db = customDb ?? getAdminFirestore();
  }

  public async acquireLease(
    transcriptionId: string,
    ownerId: string,
    ttlSeconds = 900
  ): Promise<AcquireLeaseResult> {
    return await this.db.runTransaction(async transaction => {
      const docRef = this.db.collection('transcriptions').doc(transcriptionId);
      const snapshot = await transaction.get(docRef);

      if (!snapshot.exists) {
        return { acquired: false, reason: 'not_found' };
      }

      const data = snapshot.data() || {};
      if (data.status === 'completed') {
        return { acquired: false, reason: 'already_completed' };
      }

      const now = new Date();
      const currentLease = data.processingLease;

      if (currentLease && currentLease.ownerId && currentLease.expiresAt) {
        const expiresAt: Date =
          typeof currentLease.expiresAt.toDate === 'function'
            ? currentLease.expiresAt.toDate()
            : new Date(currentLease.expiresAt);

        // Se o lease ainda for válido no tempo e pertencer a OUTRO worker, rejeita aquisição
        if (expiresAt.getTime() > now.getTime() && currentLease.ownerId !== ownerId) {
          const acquiredAt: Date =
            typeof currentLease.acquiredAt?.toDate === 'function'
              ? currentLease.acquiredAt.toDate()
              : new Date(currentLease.acquiredAt || now);

          return {
            acquired: false,
            reason: 'already_leased',
            lease: {
              ownerId: currentLease.ownerId,
              acquiredAt,
              expiresAt,
            },
          };
        }
      }

      const newExpiresAt = new Date(now.getTime() + ttlSeconds * 1000);

      const updatePayload: Record<string, unknown> = {
        processingLease: {
          ownerId,
          acquiredAt: Timestamp.fromDate(now),
          expiresAt: Timestamp.fromDate(newExpiresAt),
        },
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (data.status === 'uploaded' || data.status === 'failed' || data.status === 'pending') {
        updatePayload.status = 'processing';
      }

      transaction.update(docRef, updatePayload);

      return {
        acquired: true,
        lease: {
          ownerId,
          acquiredAt: now,
          expiresAt: newExpiresAt,
        },
      };
    });
  }

  public async renewLease(
    transcriptionId: string,
    ownerId: string,
    extensionSeconds = 900
  ): Promise<boolean> {
    return await this.db.runTransaction(async transaction => {
      const docRef = this.db.collection('transcriptions').doc(transcriptionId);
      const snapshot = await transaction.get(docRef);

      if (!snapshot.exists) {
        return false;
      }

      const data = snapshot.data() || {};
      const currentLease = data.processingLease;

      if (currentLease && currentLease.ownerId === ownerId) {
        const now = new Date();
        const newExpiresAt = new Date(now.getTime() + extensionSeconds * 1000);

        transaction.update(docRef, {
          'processingLease.expiresAt': Timestamp.fromDate(newExpiresAt),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return true;
      }

      return false;
    });
  }

  public async releaseLease(
    transcriptionId: string,
    ownerId: string
  ): Promise<boolean> {
    return await this.db.runTransaction(async transaction => {
      const docRef = this.db.collection('transcriptions').doc(transcriptionId);
      const snapshot = await transaction.get(docRef);

      if (!snapshot.exists) {
        return false;
      }

      const data = snapshot.data() || {};
      const currentLease = data.processingLease;

      // Segurança: nunca permite que um worker anterior desfaça o lease adquirido por outro owner
      if (currentLease && currentLease.ownerId === ownerId) {
        transaction.update(docRef, {
          processingLease: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return true;
      }

      return false;
    });
  }

  public async getLease(transcriptionId: string): Promise<ProcessingLease | null> {
    const docRef = this.db.collection('transcriptions').doc(transcriptionId);
    const snapshot = await docRef.get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data() || {};
    const lease = data.processingLease;

    if (!lease || !lease.ownerId || !lease.expiresAt) {
      return null;
    }

    const expiresAt: Date =
      typeof lease.expiresAt.toDate === 'function'
        ? lease.expiresAt.toDate()
        : new Date(lease.expiresAt);

    const acquiredAt: Date =
      typeof lease.acquiredAt?.toDate === 'function'
        ? lease.acquiredAt.toDate()
        : new Date(lease.acquiredAt || new Date());

    return {
      ownerId: lease.ownerId,
      acquiredAt,
      expiresAt,
    };
  }
}

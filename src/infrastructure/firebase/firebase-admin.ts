import { initializeApp, getApps, getApp, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

function getFirebaseProjectId(): string | undefined {
  return (
    process.env.GCP_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  );
}

export function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const projectId = getFirebaseProjectId();

  // In Google Cloud environments (Cloud Run, Compute Engine),
  // initializeApp with projectId uses Application Default Credentials (ADC) automatically.
  return initializeApp({
    projectId,
  });
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

let adminFirestoreInstance: Firestore | null = null;

export function getAdminFirestore(): Firestore {
  if (!adminFirestoreInstance) {
    const db = getFirestore(getAdminApp());
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Ignore if settings were already initialized in this process
    }
    adminFirestoreInstance = db;
  }
  return adminFirestoreInstance;
}

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getAuth } from 'firebase-admin/auth';

export function services() {
  const admin = getApps()[0] || initializeApp({
    ...(process.env.FIREBASE_SERVICE_ACCOUNT_JSON
      ? { credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) }
      : {}),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
  return { db: getFirestore(admin), messaging: getMessaging(admin), auth: getAuth(admin) };
}

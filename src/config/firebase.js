import { readFileSync } from 'node:fs';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

function buildOptions() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const value = raw.trim();
    const json = value.startsWith('{') ? JSON.parse(value) : JSON.parse(readFileSync(value, 'utf8'));
    return { credential: cert(json), projectId: json.project_id };
  }

  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
  if (FIREBASE_PROJECT_ID && FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY) {
    return {
      credential: cert({
        projectId: FIREBASE_PROJECT_ID,
        clientEmail: FIREBASE_CLIENT_EMAIL,
        privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
      projectId: FIREBASE_PROJECT_ID,
    };
  }

  if (FIREBASE_PROJECT_ID) return { projectId: FIREBASE_PROJECT_ID };
  return { credential: applicationDefault() };
}

let app;
export function getFirebaseApp() {
  if (!app) app = getApps().length ? getApps()[0] : initializeApp(buildOptions());
  return app;
}

export function getFirebaseAuth() {
  return getAuth(getFirebaseApp());
}

export async function verifyIdToken(token) {
  return getFirebaseAuth().verifyIdToken(token);
}

export function classifyVerifyError(err) {
  const code = typeof err?.code === 'string' ? err.code : '';
  const message = String(err?.message || '');

  if (code === 'auth/id-token-expired') {
    return { status: 401, code: 'TOKEN_EXPIRED', message: 'Your sign-in has expired. Please sign in again.' };
  }
  if (code === 'auth/id-token-revoked') {
    return { status: 401, code: 'TOKEN_REVOKED', message: 'Your sign-in was revoked. Please sign in again.' };
  }
  if (code === 'auth/user-disabled') {
    return { status: 403, code: 'USER_DISABLED', message: 'This account has been disabled.' };
  }
  if (code.startsWith('auth/')) {
    if (/audience|"aud"|project/i.test(message)) {
      return { status: 401, code: 'TOKEN_PROJECT_MISMATCH', message: 'This sign-in token belongs to a different Firebase project.' };
    }
    return { status: 401, code: 'INVALID_TOKEN', message: 'Invalid Firebase token. Please sign in again.' };
  }

  return { status: 503, code: 'FIREBASE_UNAVAILABLE', message: 'Sign-in service is temporarily unavailable. Please try again later.' };
}

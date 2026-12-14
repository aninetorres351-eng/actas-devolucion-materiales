import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const PRIMARY_APP_NAME = '[DEFAULT]';
const LEGACY_APP_NAME = 'actas-legacy-auth';
const LEGACY_PROJECT_ID = 'actas-devolucion-materiales';

const existingPrimary = getApps().find((a) => a.name === PRIMARY_APP_NAME);
const adminApp = existingPrimary
  ? getApp(PRIMARY_APP_NAME)
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);

const existingLegacy = getApps().find((a) => a.name === LEGACY_APP_NAME);
const legacyAuth =
  firebaseConfig.projectId !== LEGACY_PROJECT_ID
    ? getAuth(
        existingLegacy
          ? getApp(LEGACY_APP_NAME)
          : initializeApp({ projectId: LEGACY_PROJECT_ID }, LEGACY_APP_NAME)
      )
    : adminAuth;

export async function verifyFirebaseBearerToken(token: string): Promise<DecodedIdToken> {
  if (legacyAuth !== adminAuth) {
    try {
      return await legacyAuth.verifyIdToken(token);
    } catch {
      return await adminAuth.verifyIdToken(token);
    }
  }
  return await adminAuth.verifyIdToken(token);
}

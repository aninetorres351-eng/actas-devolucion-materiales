import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

function readViteEnv(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') {
    return fallback;
  }
  return trimmed;
}

export const firebaseConfig = {
  apiKey: readViteEnv(
    import.meta.env.VITE_FIREBASE_API_KEY,
    'AIzaSyB-KkxsDkXNwhCpL76j2p0gptLCSeuN5Y4'
  ),
  authDomain: 'actas-devolucion-materiales.firebaseapp.com',
  projectId: 'actas-devolucion-materiales',
  storageBucket: readViteEnv(
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    'actas-devolucion-materiales.firebasestorage.app'
  ),
  messagingSenderId: readViteEnv(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    '389780909488'
  ),
  appId: readViteEnv(
    import.meta.env.VITE_FIREBASE_APP_ID,
    '1:389780909488:web:c8aca119a5db3ed2037a75'
  ),
  measurementId: readViteEnv(
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
    'G-9P01Y4RG99'
  ),
};

export const GOOGLE_REDIRECT_PENDING_KEY = 'ltorres_google_redirect_pending';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

export const auth = getAuth(app);
export const authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('No se pudo configurar browserLocalPersistence en Firebase Auth:', err);
});
export const db = getFirestore(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para acceder a la base de datos.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

export const ACTAS_COLLECTION = 'actas_devolucion';
export const ADJUNTOS_SUBCOLLECTION = 'adjuntos';
export const PERFILES_COLLECTION = 'perfiles_usuarios';
export const SISTEMA_COLLECTION = 'sistema';
export const CONFIG_DOC_ID = 'configuracion';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Por favor verifica tu configuración de Firebase (cliente sin conexión).');
    }
  }
}

void testConnection();

/**
 * Crea una instancia secundaria temporal de Firebase Auth para crear usuarios
 * sin cerrar la sesión activa de la administradora.
 */
export async function withSecondaryAuth<T>(fn: (secondaryAuth: Auth) => Promise<T>): Promise<T> {
  const secondaryName = `secondary-auth-${Date.now()}`;
  const secondaryApp: FirebaseApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    return await fn(secondaryAuth);
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

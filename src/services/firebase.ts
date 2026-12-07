import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
  signInAnonymously
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  getDocFromServer,
  Timestamp
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const STOCKCREPELOCKS_CONFIG = {
  apiKey: "AIzaSyDI6VR6Sk0z8eJxgAg_9mo7BAbzwBa5Z08",
  authDomain: "stockcrepelocks.firebaseapp.com",
  databaseURL: "https://stockcrepelocks-default-rtdb.firebaseio.com",
  projectId: "stockcrepelocks",
  storageBucket: "stockcrepelocks.firebasestorage.app",
  messagingSenderId: "297475436397",
  appId: "1:297475436397:web:12cba057765a357d46b464",
  measurementId: "G-8XZHYS3Y2C",
  firestoreDatabaseId: "(default)",
};

export const isProductionHostingDomain =
  typeof window !== 'undefined' &&
  [
    'crepelocks-boletos.web.app',
    'crepelocks-boletos.firebaseapp.com',
    'stockcrepelocks.web.app',
    'stockcrepelocks.firebaseapp.com',
  ].includes(window.location.hostname);

const activeConfig = isProductionHostingDomain ? STOCKCREPELOCKS_CONFIG : firebaseConfig;

// Initialize Firebase
export const app = !getApps().length ? initializeApp(activeConfig) : getApps()[0];

// Export Firestore with explicit database ID if defined for its project, or default database
const dbId = activeConfig.firestoreDatabaseId;
const shouldUseExplicitDbId =
  Boolean(dbId) &&
  dbId !== '(default)' &&
  (!dbId.startsWith('ai-studio-') || activeConfig.projectId === 'coastal-plate-llxdt');

export const firebaseTargetInfo = {
  projectId: activeConfig.projectId || '(desconhecido)',
  databaseId: shouldUseExplicitDbId ? dbId : '(default)',
};

export const db = shouldUseExplicitDbId
  ? getFirestore(app, dbId)
  : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export let lastConnectionError: string | null = null;

// Test connection as required by Firebase skill
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    lastConnectionError = null;
    return true;
  } catch (error) {
    lastConnectionError = error instanceof Error ? error.message : String(error);
    console.warn('Firebase connection check failed:', lastConnectionError);
    return false;
  }
}

export {
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  signInAnonymously,
  type User,
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  Timestamp
};

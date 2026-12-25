import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const PRIMARY_ADMIN_EMAIL = 'noreply.jeetbuzzaff@gmail.com';
export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const app = initializeApp(firebaseConfig);
const dbId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-a3d6b4b7-61f3-4277-9f7b-7b9532663ad0';

export const db = getFirestore(app, dbId);
export const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope(SHEETS_SCOPE);
provider.setCustomParameters({
  prompt: 'select_account',
  login_hint: PRIMARY_ADMIN_EMAIL,
});

// Strict in-memory token cache (never stored in localStorage / sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let redirectChecked = false;

export function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function formatAuthErrorBn(error: unknown): {
  code: string;
  message: string;
  canTryRedirect: boolean;
} {
  const errObj = error as { code?: string; message?: string } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : 'unknown';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const inFrame = typeof window !== 'undefined' ? isInIframe() : false;

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `এই ডোমেইনটি (${host}) Firebase-এ অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains-এ "${host}" যোগ করুন।`,
        canTryRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: inFrame
          ? 'ব্রাউজার পপ-আপ ব্লক করেছে। অ্যাড্রেস বার থেকে পপ-আপ অনুমতি দিন অথবা অ্যাপটি নতুন ট্যাবে খুলে লগইন করুন।'
          : 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন অথবা নিচের রিডাইরেক্ট বাটনে ক্লিক করুন।',
        canTryRedirect: !inFrame,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: inFrame
          ? 'লগইন পপ-আপটি বন্ধ হয়ে গেছে। আবার চেষ্টা করুন, অথবা প্রিভিউর বাইরে নতুন ট্যাবে অ্যাপটি খুলে লগইন করুন।'
          : 'লগইন পপ-আপটি সম্পন্ন হওয়ার আগেই বন্ধ করা হয়েছে। আবার চেষ্টা করুন অথবা নিচের রিডাইরেক্ট বাটন ব্যবহার করুন।',
        canTryRedirect: !inFrame,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'আগের লগইন পপ-আপটি এখনো খোলা আছে বা বাতিল হয়েছে। সব পপ-আপ বন্ধ করে আবার ক্লিক করুন।',
        canTryRedirect: !inFrame,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message: 'Firebase Console-এ Google Sign-In চালু করা নেই। Authentication → Sign-in method থেকে Google সক্রিয় করুন।',
        canTryRedirect: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'ইন্টারনেট বা নেটওয়ার্ক সংযোগে সমস্যা হয়েছে। সংযোগ যাচাই করে আবার চেষ্টা করুন।',
        canTryRedirect: false,
      };
    case 'auth/web-storage-unsupported':
      return {
        code,
        message: 'এই ব্রাউজারে কুকি বা স্টোরেজ বন্ধ আছে। থার্ড-পার্টি কুকি অনুমতি দিয়ে আবার চেষ্টা করুন।',
        canTryRedirect: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message: 'এই ইমেইলটি অন্য একটি লগইন পদ্ধতিতে নিবন্ধিত আছে।',
        canTryRedirect: false,
      };
    case 'auth/user-disabled':
      return {
        code,
        message: 'এই অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।',
        canTryRedirect: false,
      };
    default:
      return {
        code,
        message: `Google লগইন সম্পন্ন হয়নি (ত্রুটি কোড: ${code})। ${
          inFrame ? 'নতুন ট্যাবে অ্যাপটি খুলে চেষ্টা করুন।' : 'আবার চেষ্টা করুন অথবা রিডাইরেক্ট লগইন ব্যবহার করুন।'
        }`,
        canTryRedirect: !inFrame,
      };
  }
}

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
  path: string | null,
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
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function initAuth(
  onAuthChange: (user: User | null, accessToken: string | null) => void,
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      onAuthChange(user, cachedAccessToken);
    } else if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthChange(null, null);
    }
  });
}

export async function consumeRedirectAuthResult(): Promise<{
  user: User;
  accessToken: string | null;
} | null> {
  if (redirectChecked || isInIframe()) return null;
  redirectChecked = true;
  const result = await getRedirectResult(auth);
  if (!result) return null;
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedAccessToken = credential?.accessToken || null;
  return { user: result.user, accessToken: cachedAccessToken };
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string | null }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    cachedAccessToken = credential?.accessToken || null;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function googleSignInRedirect(): Promise<void> {
  isSigningIn = true;
  await signInWithRedirect(auth, provider);
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function isPrimaryAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase(),
  );
}

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import { OperationType, handleFirestoreError } from '../services/errorHandling';
import { StaffRole, StaffUserProfile } from '../types/refund';

const BOOTSTRAP_ADMIN_EMAIL = 'MuhammadPPKN@gmail.com';

// Cache token OAuth Google Workspace hanya di memori (tidak pernah disimpan di localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  staffProfile: StaffUserProfile | null;
  staffRole: StaffRole | null;
  isAuthorizedPic: boolean;
  authLoading: boolean;
  authError: string | null;
  workspaceAccessToken: string | null;
  needsWorkspaceAuth: boolean;
  signInWithGoogle: () => Promise<string | null>;
  connectWorkspaceSheets: () => Promise<string | null>;
  invalidateWorkspaceToken: () => void;
  signOutUser: () => Promise<void>;
  refreshAuthorization: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(
  undefined
);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [staffProfile, setStaffProfile] = useState<StaffUserProfile | null>(
    null
  );
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [workspaceAccessToken, setWorkspaceAccessToken] = useState<
    string | null
  >(null);

  const loadUserAuthorization = async (currentUser: User | null) => {
    if (!currentUser || !currentUser.emailVerified) {
      setIsAdmin(false);
      setStaffProfile(null);
      return;
    }

    let adminFlag =
      currentUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();

    if (!adminFlag) {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
        adminFlag = adminSnap.exists();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.GET,
          `admins/${currentUser.uid}`
        );
      }
    }

    let loadedStaff: StaffUserProfile | null = null;
    try {
      const staffSnap = await getDoc(doc(db, 'staffUsers', currentUser.uid));
      if (staffSnap.exists()) {
        const data = staffSnap.data();
        loadedStaff = {
          uid: staffSnap.id,
          email: String(data.email ?? ''),
          displayName: String(data.displayName ?? ''),
          role: (data.role as StaffRole) ?? 'CS',
          active: Boolean(data.active),
        };
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.GET,
        `staffUsers/${currentUser.uid}`
      );
    }

    setIsAdmin(adminFlag);
    setStaffProfile(loadedStaff);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        if (cachedAccessToken) {
          setWorkspaceAccessToken(cachedAccessToken);
        } else if (!isSigningIn) {
          cachedAccessToken = null;
          setWorkspaceAccessToken(null);
        }
      } else {
        cachedAccessToken = null;
        setWorkspaceAccessToken(null);
      }

      try {
        await loadUserAuthorization(nextUser);
      } catch (err) {
        console.error('Gagal memeriksa otorisasi PIC:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = async (): Promise<string | null> => {
    setAuthLoading(true);
    setAuthError(null);
    isSigningIn = true;
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      cachedAccessToken = token;
      setWorkspaceAccessToken(token);
      return token;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan akun Google.';
      setAuthError(msg);
      return null;
    } finally {
      isSigningIn = false;
      setAuthLoading(false);
    }
  };

  const connectWorkspaceSheets = async (): Promise<string | null> => {
    setAuthLoading(true);
    setAuthError(null);
    isSigningIn = true;
    try {
      const result = auth.currentUser
        ? await reauthenticateWithPopup(auth.currentUser, googleProvider)
        : await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      if (!token) {
        throw new Error(
          'Token akses Google Sheets tidak diperoleh dari sesi Google.'
        );
      }
      cachedAccessToken = token;
      setWorkspaceAccessToken(token);
      return token;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan izin Google Sheets.';
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      isSigningIn = false;
      setAuthLoading(false);
    }
  };

  const invalidateWorkspaceToken = () => {
    cachedAccessToken = null;
    setWorkspaceAccessToken(null);
  };

  const signOutUser = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOut(auth);
      cachedAccessToken = null;
      setWorkspaceAccessToken(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal keluar.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const refreshAuthorization = async () => {
    await loadUserAuthorization(auth.currentUser);
  };

  const staffRole: StaffRole | null = useMemo(() => {
    if (isAdmin) return 'ADMIN';
    if (staffProfile?.active) return staffProfile.role;
    return null;
  }, [isAdmin, staffProfile]);

  const isAuthorizedPic = Boolean(
    user && user.emailVerified && (isAdmin || staffProfile?.active)
  );

  const needsWorkspaceAuth = !user || !workspaceAccessToken;

  const value: FirebaseContextValue = {
    user,
    authReady,
    isAdmin,
    staffProfile,
    staffRole,
    isAuthorizedPic,
    authLoading,
    authError,
    workspaceAccessToken,
    needsWorkspaceAuth,
    signInWithGoogle,
    connectWorkspaceSheets,
    invalidateWorkspaceToken,
    signOutUser,
    refreshAuthorization,
  };

  return (
    <FirebaseContext.Provider value={value}>
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase harus digunakan di dalam FirebaseProvider.');
  }
  return ctx;
}

import {
  db,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { SystemUser, DEFAULT_ADMIN_USER, UserRole, StoreId } from '../types';

const USERS_STORAGE_KEY = 'stockcrepelocks_system_users_v2';
const SESSION_STORAGE_KEY = 'stockcrepelocks_active_session_v2';

// Clean object of undefined values before saving to Firestore
const cleanData = (data: Record<string, any> | object): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) {
      result[k] = v;
    }
  }
  return result;
};

// Get cached users from local storage
export function getLocalUsers(): SystemUser[] {
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to parse local users:', e);
  }
  return [DEFAULT_ADMIN_USER];
}

// Save users to local storage
export function saveLocalUsers(users: SystemUser[]): void {
  try {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch (e) {
    console.warn('Failed to save local users:', e);
  }
}

// Get active session user
export function getActiveSession(): SystemUser | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as SystemUser;
    }
  } catch (e) {
    console.warn('Failed to get active session:', e);
  }
  return null;
}

// Set active session user
export function setActiveSession(user: SystemUser | null): void {
  try {
    if (user) {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch (e) {
    console.warn('Failed to set active session:', e);
  }
}

// Initialize System Auth: ensures master admin exists in Firestore & localStorage
export async function initSystemAuth(): Promise<void> {
  const localUsers = getLocalUsers();
  const hasAdmin = localUsers.some((u) => u.email.toLowerCase() === DEFAULT_ADMIN_USER.email.toLowerCase());

  if (!hasAdmin) {
    localUsers.unshift(DEFAULT_ADMIN_USER);
    saveLocalUsers(localUsers);
  }

  // Also seed into Firestore so it syncs across devices
  try {
    const adminDocRef = doc(db, 'system_users', DEFAULT_ADMIN_USER.id);
    await setDoc(
      adminDocRef,
      cleanData({
        email: DEFAULT_ADMIN_USER.email.toLowerCase(),
        name: DEFAULT_ADMIN_USER.name,
        role: DEFAULT_ADMIN_USER.role,
        assignedStore: DEFAULT_ADMIN_USER.assignedStore,
        password: DEFAULT_ADMIN_USER.password,
        createdAt: DEFAULT_ADMIN_USER.createdAt,
        updatedAt: new Date().toISOString(),
      }),
      { merge: true }
    );
  } catch (err) {
    // If offline or rule issue, local user is still intact
    console.warn('Could not seed admin to Firestore (offline or pending setup):', err);
  }
}

// Subscribe to real-time users from Firestore with localStorage fallback
export function subscribeUsers(
  onUsersUpdate: (users: SystemUser[]) => void
): () => void {
  const usersRef = collection(db, 'system_users');

  const unsubscribe = onSnapshot(
    usersRef,
    (snapshot) => {
      if (!snapshot.empty) {
        const firestoreUsers: SystemUser[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          firestoreUsers.push({
            id: docSnap.id,
            email: data.email || '',
            name: data.name || '',
            role: (data.role as UserRole) || 'gerente',
            assignedStore: (data.assignedStore as StoreId | 'all') || 'all',
            password: data.password || '',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          });
        });

        // Ensure default admin is present
        const hasAdmin = firestoreUsers.some(
          (u) => u.email.toLowerCase() === DEFAULT_ADMIN_USER.email.toLowerCase()
        );
        if (!hasAdmin) {
          firestoreUsers.unshift(DEFAULT_ADMIN_USER);
        }

        saveLocalUsers(firestoreUsers);
        onUsersUpdate(firestoreUsers);
      } else {
        // Fallback to local
        const local = getLocalUsers();
        onUsersUpdate(local);
      }
    },
    (error) => {
      console.warn('Firestore users subscription error, falling back to local:', error);
      const local = getLocalUsers();
      onUsersUpdate(local);
    }
  );

  return unsubscribe;
}

// Login verification
export async function authenticateWithEmailPassword(
  email: string,
  pass: string,
  userList: SystemUser[]
): Promise<SystemUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedPassword = pass.trim();

  // Find user in provided list or local storage
  const usersToSearch = userList.length > 0 ? userList : getLocalUsers();
  const matchedUser = usersToSearch.find(
    (u) => u.email.trim().toLowerCase() === normalizedEmail
  );

  if (!matchedUser) {
    throw new Error('E-mail não cadastrado no sistema.');
  }

  if (matchedUser.password !== trimmedPassword) {
    throw new Error('Senha incorreta. Verifique e tente novamente.');
  }

  setActiveSession(matchedUser);
  return matchedUser;
}

// Create new user (Gerente, Dono, or Admin)
export async function createSystemUser(data: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  assignedStore: StoreId | 'all';
}): Promise<SystemUser> {
  const normalizedEmail = data.email.trim().toLowerCase();
  const currentUsers = getLocalUsers();

  if (currentUsers.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    throw new Error(`Já existe um usuário com o e-mail "${normalizedEmail}".`);
  }

  const newId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const newUser: SystemUser = {
    id: newId,
    name: data.name.trim(),
    email: normalizedEmail,
    password: data.password.trim(),
    role: data.role,
    assignedStore: data.role === 'gerente' ? data.assignedStore : 'all',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Update local
  const updated = [...currentUsers, newUser];
  saveLocalUsers(updated);

  // Sync with Firestore
  try {
    const userDocRef = doc(db, 'system_users', newId);
    await setDoc(userDocRef, cleanData(newUser));
  } catch (err) {
    console.error('Failed to create user in Firestore:', err);
    handleFirestoreError(err, OperationType.CREATE, `system_users/${newId}`);
  }

  return newUser;
}

// Update existing user (e.g. change password, update role, update store)
export async function updateSystemUser(
  id: string,
  updates: Partial<SystemUser>
): Promise<void> {
  const currentUsers = getLocalUsers();
  const updatedUsers = currentUsers.map((u) => {
    if (u.id === id) {
      return {
        ...u,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
    }
    return u;
  });

  saveLocalUsers(updatedUsers);

  // If active session is the updated user, sync session
  const currentSession = getActiveSession();
  if (currentSession && currentSession.id === id) {
    setActiveSession({
      ...currentSession,
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  }

  // Sync to Firestore
  try {
    const userDocRef = doc(db, 'system_users', id);
    await updateDoc(
      userDocRef,
      cleanData({
        ...updates,
        updatedAt: new Date().toISOString(),
      })
    );
  } catch (err) {
    console.error('Failed to update user in Firestore:', err);
    // Don't throw if master admin local fallback
    if (id !== DEFAULT_ADMIN_USER.id) {
      handleFirestoreError(err, OperationType.UPDATE, `system_users/${id}`);
    }
  }
}

// Delete user (prevents deleting master admin)
export async function deleteSystemUser(id: string): Promise<void> {
  if (id === DEFAULT_ADMIN_USER.id) {
    throw new Error('O usuário Administrador Master padrão não pode ser excluído.');
  }

  const currentUsers = getLocalUsers();
  const updated = currentUsers.filter((u) => u.id !== id);
  saveLocalUsers(updated);

  try {
    const userDocRef = doc(db, 'system_users', id);
    await deleteDoc(userDocRef);
  } catch (err) {
    console.error('Failed to delete user in Firestore:', err);
    handleFirestoreError(err, OperationType.DELETE, `system_users/${id}`);
  }
}

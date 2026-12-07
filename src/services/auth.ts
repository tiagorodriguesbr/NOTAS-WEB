import {
  db,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
} from './firebase';
import { getDocs } from 'firebase/firestore';
import { SystemUser, DEFAULT_ADMIN_USER, UserRole, StoreId } from '../types';

const USERS_STORAGE_KEY = 'stockcrepelocks_system_users_v2';
const SESSION_STORAGE_KEY = 'stockcrepelocks_active_session_v2';
const DELETED_USERS_KEY = 'stockcrepelocks_deleted_users_v1';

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

const toFirestoreUserPayload = (user: SystemUser): Record<string, unknown> => {
  const { pendingSync: _p, syncedToCloud: _s, ...rest } = user;
  return cleanData(rest);
};

function getDeletedUserIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveDeletedUserIds(ids: string[]): void {
  try {
    localStorage.setItem(DELETED_USERS_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore
  }
}

function markUserDeleted(id: string): void {
  const current = getDeletedUserIds();
  if (!current.includes(id)) {
    saveDeletedUserIds([...current, id]);
  }
}

function unmarkUserDeleted(id: string): void {
  const current = getDeletedUserIds();
  if (current.includes(id)) {
    saveDeletedUserIds(current.filter((item) => item !== id));
  }
}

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

// Initialize System Auth: ensures master admin and any unsynced local users exist in Firestore & localStorage
export async function initSystemAuth(): Promise<void> {
  const localUsers = getLocalUsers();
  const hasAdmin = localUsers.some(
    (u) => u.email.toLowerCase() === DEFAULT_ADMIN_USER.email.toLowerCase()
  );

  if (!hasAdmin) {
    localUsers.unshift(DEFAULT_ADMIN_USER);
    saveLocalUsers(localUsers);
  }

  try {
    const snapshot = await getDocs(collection(db, 'system_users'));
    const remoteIds = new Set<string>();
    snapshot.forEach((d) => remoteIds.add(d.id));

    if (!remoteIds.has(DEFAULT_ADMIN_USER.id)) {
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
    }

    const deletedIds = getDeletedUserIds();
    for (const lu of localUsers) {
      if (lu.id === DEFAULT_ADMIN_USER.id || deletedIds.includes(lu.id)) continue;
      if (!remoteIds.has(lu.id) && (lu.pendingSync || !lu.syncedToCloud)) {
        await setDoc(doc(db, 'system_users', lu.id), toFirestoreUserPayload(lu), {
          merge: true,
        });
      }
    }
  } catch (err) {
    console.warn('Could not sync system users to Firestore (offline or pending setup):', err);
  }
}

// Subscribe to real-time users from Firestore with localStorage fallback & unsynced rescue
export function subscribeUsers(
  onUsersUpdate: (users: SystemUser[]) => void
): () => void {
  const usersRef = collection(db, 'system_users');
  let isSyncingPending = false;

  const unsubscribe = onSnapshot(
    usersRef,
    async (snapshot) => {
      const deletedIds = getDeletedUserIds();
      const localUsers = getLocalUsers();

      if (snapshot.empty) {
        onUsersUpdate(localUsers);
        return;
      }

      const remoteMap = new Map<string, SystemUser>();
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        remoteMap.set(docSnap.id, {
          id: docSnap.id,
          email: data.email || '',
          name: data.name || '',
          role: (data.role as UserRole) || 'gerente',
          assignedStore: (data.assignedStore as StoreId | 'all') || 'all',
          password: data.password || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          pendingSync: false,
          syncedToCloud: true,
        });
      });

      // Retry pending deletes
      const remainingDeleted: string[] = [];
      for (const delId of deletedIds) {
        if (remoteMap.has(delId)) {
          remainingDeleted.push(delId);
          remoteMap.delete(delId);
          deleteDoc(doc(db, 'system_users', delId)).catch(() => {
            // retry later
          });
        }
      }
      if (remainingDeleted.length !== deletedIds.length) {
        saveDeletedUserIds(remainingDeleted);
      }

      const mergedMap = new Map<string, SystemUser>(remoteMap);
      const usersToPush: SystemUser[] = [];

      for (const lu of localUsers) {
        if (remainingDeleted.includes(lu.id)) continue;
        const remote = remoteMap.get(lu.id);

        if (!remote) {
          if (lu.pendingSync || (!lu.syncedToCloud && lu.id !== DEFAULT_ADMIN_USER.id)) {
            const candidate: SystemUser = { ...lu, pendingSync: true };
            mergedMap.set(lu.id, candidate);
            usersToPush.push(candidate);
          }
        } else if (
          lu.pendingSync ||
          (lu.updatedAt && remote.updatedAt && lu.updatedAt > remote.updatedAt)
        ) {
          const candidate: SystemUser = { ...remote, ...lu, pendingSync: true };
          mergedMap.set(lu.id, candidate);
          usersToPush.push(candidate);
        }
      }

      const firestoreUsers = Array.from(mergedMap.values());

      // Ensure default admin is present
      const hasAdmin = firestoreUsers.some(
        (u) => u.email.toLowerCase() === DEFAULT_ADMIN_USER.email.toLowerCase()
      );
      if (!hasAdmin) {
        firestoreUsers.unshift(DEFAULT_ADMIN_USER);
      }

      saveLocalUsers(firestoreUsers);
      onUsersUpdate(firestoreUsers);

      if (usersToPush.length > 0 && !isSyncingPending) {
        isSyncingPending = true;
        try {
          for (const pendingUser of usersToPush) {
            await setDoc(
              doc(db, 'system_users', pendingUser.id),
              toFirestoreUserPayload(pendingUser),
              { merge: true }
            );
            const updatedLocal = getLocalUsers().map((u) =>
              u.id === pendingUser.id
                ? { ...u, pendingSync: false, syncedToCloud: true }
                : u
            );
            saveLocalUsers(updatedLocal);
          }
          onUsersUpdate(getLocalUsers());
        } catch (err) {
          console.warn('Pending users sync deferred:', err);
        } finally {
          isSyncingPending = false;
        }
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
  const now = new Date().toISOString();
  const newUser: SystemUser = {
    id: newId,
    name: data.name.trim(),
    email: normalizedEmail,
    password: data.password.trim(),
    role: data.role,
    assignedStore: data.role === 'gerente' ? data.assignedStore : 'all',
    createdAt: now,
    updatedAt: now,
  };

  unmarkUserDeleted(newId);

  let synced = false;
  try {
    const userDocRef = doc(db, 'system_users', newId);
    await setDoc(userDocRef, toFirestoreUserPayload(newUser));
    synced = true;
  } catch (err) {
    console.warn('Failed to create user in Firestore (saved locally with pendingSync):', err);
  }

  const userToSave: SystemUser = synced
    ? { ...newUser, pendingSync: false, syncedToCloud: true }
    : { ...newUser, pendingSync: true, syncedToCloud: false };

  saveLocalUsers([...currentUsers, userToSave]);
  return userToSave;
}

// Update existing user (e.g. change password, update role, update store)
export async function updateSystemUser(
  id: string,
  updates: Partial<SystemUser>
): Promise<void> {
  const currentUsers = getLocalUsers();
  const now = new Date().toISOString();
  const existing = currentUsers.find((u) => u.id === id);

  let synced = false;
  try {
    const userDocRef = doc(db, 'system_users', id);
    const payload = existing
      ? toFirestoreUserPayload({ ...existing, ...updates, updatedAt: now })
      : cleanData({ ...updates, updatedAt: now });
    await setDoc(userDocRef, payload, { merge: true });
    synced = true;
  } catch (err) {
    console.warn('Failed to update user via setDoc, trying updateDoc:', err);
    try {
      await updateDoc(doc(db, 'system_users', id), cleanData({ ...updates, updatedAt: now }));
      synced = true;
    } catch (err2) {
      console.warn('Failed to update user in Firestore (marked pendingSync):', err2);
    }
  }

  const updatedUsers = currentUsers.map((u) => {
    if (u.id === id) {
      return {
        ...u,
        ...updates,
        updatedAt: now,
        pendingSync: !synced,
        syncedToCloud: synced ? true : u.syncedToCloud,
      };
    }
    return u;
  });

  saveLocalUsers(updatedUsers);

  const currentSession = getActiveSession();
  if (currentSession && currentSession.id === id) {
    setActiveSession({
      ...currentSession,
      ...updates,
      updatedAt: now,
    });
  }
}

// Delete user (prevents deleting master admin)
export async function deleteSystemUser(id: string): Promise<void> {
  if (id === DEFAULT_ADMIN_USER.id) {
    throw new Error('O usuário Administrador Master padrão não pode ser excluído.');
  }

  markUserDeleted(id);
  const currentUsers = getLocalUsers();
  const updated = currentUsers.filter((u) => u.id !== id);
  saveLocalUsers(updated);

  try {
    const userDocRef = doc(db, 'system_users', id);
    await deleteDoc(userDocRef);
    unmarkUserDeleted(id);
  } catch (err) {
    console.warn('Failed to delete user in Firestore (queued for retry):', err);
  }
}

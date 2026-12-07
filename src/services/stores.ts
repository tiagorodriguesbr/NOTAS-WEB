import {
  db,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  firebaseTargetInfo,
} from './firebase';
import { getDocs } from 'firebase/firestore';
import {
  StoreInfo,
  DEFAULT_STORES,
  STORE_COLOR_PRESETS,
  DEFAULT_STORE_TARGETS,
} from '../types';

const STORES_STORAGE_KEY = 'stockcrepelocks_stores_v1';
const DELETED_STORES_KEY = 'stockcrepelocks_deleted_stores_v1';
const DEFAULT_STORE_IDS = new Set(DEFAULT_STORES.map((s) => s.id));

let lastStoreSyncError: string | null = null;

export function getStoreSyncDiagnostic(): {
  projectId: string;
  databaseId: string;
  lastError: string | null;
} {
  return {
    projectId: firebaseTargetInfo.projectId,
    databaseId: firebaseTargetInfo.databaseId,
    lastError: lastStoreSyncError,
  };
}

const cleanData = (data: Record<string, any> | object): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) {
      result[k] = v;
    }
  }
  return result;
};

const toFirestoreStorePayload = (store: StoreInfo): Record<string, unknown> => {
  const { pendingSync: _p, syncedToCloud: _s, ...rest } = store;
  return cleanData(rest);
};

function getDeletedStoreIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_STORES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveDeletedStoreIds(ids: string[]): void {
  try {
    localStorage.setItem(DELETED_STORES_KEY, JSON.stringify(Array.from(new Set(ids))));
  } catch {
    // ignore
  }
}

function markStoreDeleted(id: string): void {
  const current = getDeletedStoreIds();
  if (!current.includes(id)) {
    saveDeletedStoreIds([...current, id]);
  }
}

function unmarkStoreDeleted(id: string): void {
  const current = getDeletedStoreIds();
  if (current.includes(id)) {
    saveDeletedStoreIds(current.filter((item) => item !== id));
  }
}

export function getLocalStores(): StoreInfo[] {
  try {
    const raw = localStorage.getItem(STORES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to parse local stores:', e);
  }
  return DEFAULT_STORES;
}

export function saveLocalStores(stores: StoreInfo[]): void {
  try {
    localStorage.setItem(STORES_STORAGE_KEY, JSON.stringify(stores));
  } catch (e) {
    console.warn('Failed to save local stores:', e);
  }
}

function sortStores(list: StoreInfo[]): StoreInfo[] {
  const defaultOrder = DEFAULT_STORES.map((s) => s.id);
  return [...list].sort((a, b) => {
    const idxA = defaultOrder.indexOf(a.id);
    const idxB = defaultOrder.indexOf(b.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

function generateStoreSlug(name: string, existingIds: string[]): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/^loja\s+/i, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || `loja_${Date.now()}`;

  let candidate = base;
  let counter = 2;
  while (existingIds.includes(candidate)) {
    candidate = `${base}_${counter}`;
    counter++;
  }
  return candidate;
}

function isLocalCustomizationUnsynced(localStore: StoreInfo, remoteStore?: StoreInfo): boolean {
  if (localStore.pendingSync) return true;
  if (localStore.syncedToCloud) return false;

  // Store was created or edited locally before syncedToCloud tracking existed
  if (!DEFAULT_STORE_IDS.has(localStore.id)) {
    return true;
  }

  // Default store that was customized locally (e.g. renamed "Loja Urca" -> "Loja Urca Nova")
  const defaultDef = DEFAULT_STORES.find((d) => d.id === localStore.id);
  const localDiffersFromDefault =
    defaultDef &&
    (localStore.name !== defaultDef.name ||
      localStore.tag !== defaultDef.tag ||
      localStore.description !== defaultDef.description ||
      localStore.badgeBg !== defaultDef.badgeBg);

  if (localDiffersFromDefault && remoteStore) {
    const remoteStillDefault =
      defaultDef &&
      remoteStore.name === defaultDef.name &&
      remoteStore.tag === defaultDef.tag;
    if (remoteStillDefault) return true;
  }

  return false;
}

// Seed & reconcile stores between localStorage and Firestore
export async function initStores(): Promise<void> {
  const localRaw = localStorage.getItem(STORES_STORAGE_KEY);
  if (!localRaw) {
    saveLocalStores(DEFAULT_STORES);
  }

  const localStores = getLocalStores();
  const deletedIds = getDeletedStoreIds();

  try {
    const snapshot = await getDocs(collection(db, 'stores'));

    if (snapshot.empty) {
      // Seed Firestore using current local stores (preserves custom stores created locally!)
      const seededStores: StoreInfo[] = [];
      for (const store of localStores) {
        if (deletedIds.includes(store.id)) continue;
        const now = new Date().toISOString();
        const payload: StoreInfo = {
          ...store,
          createdAt: store.createdAt || now,
          updatedAt: store.updatedAt || now,
        };
        await setDoc(doc(db, 'stores', store.id), toFirestoreStorePayload(payload), {
          merge: true,
        });
        seededStores.push({ ...payload, pendingSync: false, syncedToCloud: true });
      }
      if (seededStores.length > 0) {
        saveLocalStores(sortStores(seededStores));
      }
      return;
    }

    // Firestore already has stores: push any unsynced/custom local stores up to Firestore
    const remoteMap = new Map<string, StoreInfo>();
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      remoteMap.set(docSnap.id, {
        id: docSnap.id,
        name: data.name || docSnap.id,
        tag: data.tag || docSnap.id.slice(0, 3).toUpperCase(),
        color: data.color || STORE_COLOR_PRESETS[0].color,
        badgeBg: data.badgeBg || STORE_COLOR_PRESETS[0].badgeBg,
        badgeText: data.badgeText || STORE_COLOR_PRESETS[0].badgeText,
        description: data.description || '',
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    });

    for (const localStore of localStores) {
      if (deletedIds.includes(localStore.id)) continue;
      const remoteStore = remoteMap.get(localStore.id);
      if (!remoteStore && isLocalCustomizationUnsynced(localStore)) {
        const now = new Date().toISOString();
        await setDoc(
          doc(db, 'stores', localStore.id),
          toFirestoreStorePayload({
            ...localStore,
            createdAt: localStore.createdAt || now,
            updatedAt: localStore.updatedAt || now,
          }),
          { merge: true }
        );
      } else if (remoteStore && isLocalCustomizationUnsynced(localStore, remoteStore)) {
        await setDoc(
          doc(db, 'stores', localStore.id),
          toFirestoreStorePayload({
            ...localStore,
            updatedAt: localStore.updatedAt || new Date().toISOString(),
          }),
          { merge: true }
        );
      }
    }
  } catch (err) {
    console.warn('Could not sync stores with Firestore (offline or pending setup):', err);
  }
}

export function subscribeStores(
  onStoresUpdate: (stores: StoreInfo[]) => void
): () => void {
  const storesRef = collection(db, 'stores');
  let isSyncingPending = false;

  const unsubscribe = onSnapshot(
    storesRef,
    async (snapshot) => {
      const deletedIds = getDeletedStoreIds();
      const localStores = getLocalStores();
      const localMap = new Map(localStores.map((s) => [s.id, s]));

      if (snapshot.empty) {
        onStoresUpdate(localStores);
        if (!snapshot.metadata.fromCache && !isSyncingPending) {
          isSyncingPending = true;
          initStores().finally(() => {
            isSyncingPending = false;
          });
        }
        return;
      }

      const remoteMap = new Map<string, StoreInfo>();
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        remoteMap.set(docSnap.id, {
          id: docSnap.id,
          name: data.name || docSnap.id,
          tag: data.tag || docSnap.id.slice(0, 3).toUpperCase(),
          color: data.color || STORE_COLOR_PRESETS[0].color,
          badgeBg: data.badgeBg || STORE_COLOR_PRESETS[0].badgeBg,
          badgeText: data.badgeText || STORE_COLOR_PRESETS[0].badgeText,
          description: data.description || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
          pendingSync: false,
          syncedToCloud: true,
        });
      });

      // Retry pending deletes if a locally deleted store is still in Firestore
      const remainingDeletedIds: string[] = [];
      for (const delId of deletedIds) {
        if (remoteMap.has(delId)) {
          remainingDeletedIds.push(delId);
          remoteMap.delete(delId);
          deleteDoc(doc(db, 'stores', delId)).catch(() => {
            // keep for next retry
          });
        }
      }
      if (remainingDeletedIds.length !== deletedIds.length) {
        saveDeletedStoreIds(remainingDeletedIds);
      }

      const mergedMap = new Map<string, StoreInfo>(remoteMap);
      const storesToPushToFirestore: StoreInfo[] = [];

      // Check local stores for unsynced creations or edits (including legacy custom stores)
      for (const localStore of localStores) {
        if (remainingDeletedIds.includes(localStore.id)) continue;

        const remoteStore = remoteMap.get(localStore.id);
        if (!remoteStore) {
          if (isLocalCustomizationUnsynced(localStore)) {
            const candidate: StoreInfo = {
              ...localStore,
              pendingSync: true,
            };
            mergedMap.set(localStore.id, candidate);
            storesToPushToFirestore.push(candidate);
          }
        } else if (isLocalCustomizationUnsynced(localStore, remoteStore)) {
          const candidate: StoreInfo = {
            ...remoteStore,
            ...localStore,
            pendingSync: true,
          };
          mergedMap.set(localStore.id, candidate);
          storesToPushToFirestore.push(candidate);
        } else if (
          localStore.pendingSync &&
          localStore.updatedAt &&
          remoteStore.updatedAt &&
          localStore.updatedAt > remoteStore.updatedAt
        ) {
          const candidate: StoreInfo = { ...localStore, pendingSync: true };
          mergedMap.set(localStore.id, candidate);
          storesToPushToFirestore.push(candidate);
        }
      }

      // Ensure at least default stores exist if everything got emptied
      if (mergedMap.size === 0) {
        for (const def of DEFAULT_STORES) {
          mergedMap.set(def.id, def);
        }
      }

      const sorted = sortStores(Array.from(mergedMap.values()));
      saveLocalStores(sorted);
      onStoresUpdate(sorted);

      // Push any pending/legacy custom stores to Firestore in background
      if (storesToPushToFirestore.length > 0 && !isSyncingPending) {
        isSyncingPending = true;
        try {
          for (const pending of storesToPushToFirestore) {
            const now = new Date().toISOString();
            const payload: StoreInfo = {
              ...pending,
              createdAt: pending.createdAt || now,
              updatedAt: pending.updatedAt || now,
            };
            await setDoc(doc(db, 'stores', pending.id), toFirestoreStorePayload(payload), {
              merge: true,
            });
            const latest = getLocalStores().map((s) =>
              s.id === pending.id
                ? { ...s, pendingSync: false, syncedToCloud: true }
                : s
            );
            saveLocalStores(latest);
          }
          onStoresUpdate(getLocalStores());
        } catch (err) {
          console.warn('Pending store sync retry deferred:', err);
        } finally {
          isSyncingPending = false;
        }
      }

      // Keep local reference to prevent unused warning
      void localMap;
    },
    (error) => {
      console.warn('Firestore stores subscription error, falling back to local:', error);
      onStoresUpdate(getLocalStores());
    }
  );

  return unsubscribe;
}

export async function createStore(data: {
  name: string;
  tag: string;
  description?: string;
  colorKey?: string;
  cmvTarget?: number;
  cmvWarningThreshold?: number;
  ownerId?: string;
}): Promise<StoreInfo> {
  const currentStores = getLocalStores();
  const trimmedName = data.name.trim();

  if (!trimmedName) {
    throw new Error('Informe o nome da loja.');
  }

  if (currentStores.some((s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
    throw new Error(`Já existe uma loja chamada "${trimmedName}".`);
  }

  const preset =
    STORE_COLOR_PRESETS.find((p) => p.key === data.colorKey) ||
    STORE_COLOR_PRESETS[currentStores.length % STORE_COLOR_PRESETS.length];

  const newId = generateStoreSlug(
    trimmedName,
    currentStores.map((s) => s.id)
  );
  const cleanTag =
    data.tag
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 5) || trimmedName.slice(0, 3).toUpperCase();

  const now = new Date().toISOString();
  const newStore: StoreInfo = {
    id: newId,
    name: trimmedName,
    tag: cleanTag,
    color: preset.color,
    badgeBg: preset.badgeBg,
    badgeText: preset.badgeText,
    description: data.description?.trim() || `Unidade ${trimmedName}`,
    createdAt: now,
    updatedAt: now,
  };

  unmarkStoreDeleted(newId);

  let syncedToFirestore = false;
  try {
    await setDoc(doc(db, 'stores', newId), toFirestoreStorePayload(newStore));
    syncedToFirestore = true;
    lastStoreSyncError = null;
  } catch (err) {
    lastStoreSyncError = err instanceof Error ? err.message : String(err);
    console.warn('Failed to create store in Firestore (saved locally with pendingSync):', err);
  }

  const storeToSave: StoreInfo = syncedToFirestore
    ? { ...newStore, pendingSync: false, syncedToCloud: true }
    : { ...newStore, pendingSync: true, syncedToCloud: false };

  const updated = sortStores([...currentStores, storeToSave]);
  saveLocalStores(updated);

  // Persist initial CMV target for the new store
  const targetVal = data.cmvTarget ?? DEFAULT_STORE_TARGETS.botafogo.cmvTarget;
  const warningVal = data.cmvWarningThreshold ?? DEFAULT_STORE_TARGETS.botafogo.cmvWarningThreshold;
  try {
    await setDoc(
      doc(db, 'store_settings', newId),
      cleanData({
        storeId: newId,
        cmvTarget: targetVal,
        cmvWarningThreshold: warningVal,
        ownerId: data.ownerId || 'admin@admin.com',
        updatedAt: now,
      })
    );
  } catch (err) {
    console.warn('Failed to save initial CMV target for store:', err);
  }

  return storeToSave;
}

export async function updateStore(
  id: string,
  updates: Partial<StoreInfo> & { colorKey?: string }
): Promise<boolean> {
  const currentStores = getLocalStores();
  const existing = currentStores.find((s) => s.id === id);
  const preset = updates.colorKey
    ? STORE_COLOR_PRESETS.find((p) => p.key === updates.colorKey)
    : undefined;

  const now = new Date().toISOString();
  const finalUpdates: Partial<StoreInfo> = {
    ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
    ...(updates.tag !== undefined
      ? {
          tag: updates.tag
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 5),
        }
      : {}),
    ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
    ...(preset
      ? {
          color: preset.color,
          badgeBg: preset.badgeBg,
          badgeText: preset.badgeText,
        }
      : {}),
    updatedAt: now,
  };

  const mergedStore: StoreInfo = {
    ...(existing || {
      id,
      name: updates.name?.trim() || id,
      tag: updates.tag?.trim().toUpperCase() || id.slice(0, 3).toUpperCase(),
      color: STORE_COLOR_PRESETS[0].color,
      badgeBg: STORE_COLOR_PRESETS[0].badgeBg,
      badgeText: STORE_COLOR_PRESETS[0].badgeText,
      description: '',
    }),
    ...finalUpdates,
  };

  let syncedToFirestore = false;
  try {
    await setDoc(doc(db, 'stores', id), toFirestoreStorePayload(mergedStore), {
      merge: true,
    });
    syncedToFirestore = true;
    lastStoreSyncError = null;
  } catch (err) {
    lastStoreSyncError = err instanceof Error ? err.message : String(err);
    console.warn('Failed to setDoc store update in Firestore:', err);
    try {
      await updateDoc(doc(db, 'stores', id), cleanData(finalUpdates));
      syncedToFirestore = true;
      lastStoreSyncError = null;
    } catch (err2) {
      lastStoreSyncError = err2 instanceof Error ? err2.message : String(err2);
      console.warn('Fallback updateDoc store failed:', err2);
    }
  }

  const updatedList = currentStores.map((s) =>
    s.id === id
      ? {
          ...mergedStore,
          pendingSync: !syncedToFirestore,
          syncedToCloud: syncedToFirestore ? true : s.syncedToCloud,
        }
      : s
  );
  saveLocalStores(updatedList);
  return syncedToFirestore;
}

export async function deleteStore(id: string): Promise<boolean> {
  const currentStores = getLocalStores();
  if (currentStores.length <= 1) {
    throw new Error('É necessário manter pelo menos 1 loja cadastrada no sistema.');
  }

  markStoreDeleted(id);
  const updated = currentStores.filter((s) => s.id !== id);
  saveLocalStores(updated);

  try {
    await deleteDoc(doc(db, 'stores', id));
    unmarkStoreDeleted(id);
    return true;
  } catch (err) {
    console.warn('Failed to delete store from Firestore (queued for retry):', err);
    return false;
  }
}

export async function syncStoresNow(): Promise<{
  ok: boolean;
  syncedCount: number;
  projectId: string;
  databaseId: string;
  error?: string;
}> {
  const localStores = getLocalStores();
  const deletedIds = getDeletedStoreIds();
  let syncedCount = 0;

  try {
    const now = new Date().toISOString();
    const updatedLocal: StoreInfo[] = [];

    for (const store of localStores) {
      if (deletedIds.includes(store.id)) continue;
      const payload: StoreInfo = {
        ...store,
        createdAt: store.createdAt || now,
        updatedAt: store.updatedAt || now,
      };
      await setDoc(doc(db, 'stores', store.id), toFirestoreStorePayload(payload), {
        merge: true,
      });
      updatedLocal.push({
        ...payload,
        pendingSync: false,
        syncedToCloud: true,
      });
      syncedCount++;
    }

    for (const delId of deletedIds) {
      await deleteDoc(doc(db, 'stores', delId));
    }
    saveDeletedStoreIds([]);
    if (updatedLocal.length > 0) {
      saveLocalStores(sortStores(updatedLocal));
    }

    return {
      ok: true,
      syncedCount,
      projectId: firebaseTargetInfo.projectId,
      databaseId: firebaseTargetInfo.databaseId,
    };
  } catch (err) {
    return {
      ok: false,
      syncedCount,
      projectId: firebaseTargetInfo.projectId,
      databaseId: firebaseTargetInfo.databaseId,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

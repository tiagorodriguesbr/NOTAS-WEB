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
import { getDocs } from 'firebase/firestore';
import {
  StoreInfo,
  DEFAULT_STORES,
  STORE_COLOR_PRESETS,
  DEFAULT_STORE_TARGETS,
} from '../types';

const STORES_STORAGE_KEY = 'stockcrepelocks_stores_v1';
const STORES_SEEDED_KEY = 'stockcrepelocks_stores_seeded_v1';

const cleanData = (data: Record<string, any> | object): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) {
      result[k] = v;
    }
  }
  return result;
};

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

function generateStoreSlug(name: string, existingIds: string[]): string {
  const base = name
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

// Seed default stores once if neither localStorage nor Firestore has stores yet
export async function initStores(): Promise<void> {
  const alreadySeeded = localStorage.getItem(STORES_SEEDED_KEY) === 'true';
  const localRaw = localStorage.getItem(STORES_STORAGE_KEY);

  if (!localRaw) {
    saveLocalStores(DEFAULT_STORES);
  }

  if (alreadySeeded) return;

  try {
    const snapshot = await getDocs(collection(db, 'stores'));
    if (snapshot.empty) {
      for (const store of DEFAULT_STORES) {
        await setDoc(
          doc(db, 'stores', store.id),
          cleanData({
            ...store,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
          { merge: true }
        );
      }
    }
    localStorage.setItem(STORES_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Could not seed default stores to Firestore (offline or pending setup):', err);
  }
}

export function subscribeStores(
  onStoresUpdate: (stores: StoreInfo[]) => void
): () => void {
  const storesRef = collection(db, 'stores');

  const unsubscribe = onSnapshot(
    storesRef,
    async (snapshot) => {
      if (!snapshot.empty) {
        const list: StoreInfo[] = [];
        const remoteIds = new Set<string>();
        snapshot.forEach((docSnap) => {
          remoteIds.add(docSnap.id);
          const data = docSnap.data();
          list.push({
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

        // Keep any locally created stores that haven't finished syncing to Firestore yet
        const localPending = getLocalStores().filter(
          (s) => s.pendingSync && !remoteIds.has(s.id)
        );
        for (const pending of localPending) {
          list.push(pending);
          try {
            const { pendingSync: _ignore, ...toSave } = pending;
            await setDoc(doc(db, 'stores', pending.id), cleanData(toSave));
          } catch {
            // Keep pendingSync for next retry
          }
        }

        // Sort so default order appears first, then creation date
        const defaultOrder = DEFAULT_STORES.map((s) => s.id);
        list.sort((a, b) => {
          const idxA = defaultOrder.indexOf(a.id);
          const idxB = defaultOrder.indexOf(b.id);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return (a.createdAt || '').localeCompare(b.createdAt || '');
        });

        saveLocalStores(list);
        onStoresUpdate(list);
      } else {
        onStoresUpdate(getLocalStores());
      }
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

  let syncedToFirestore = false;
  // Persist store document to Firestore
  try {
    await setDoc(doc(db, 'stores', newId), cleanData(newStore));
    syncedToFirestore = true;
  } catch (err) {
    console.warn('Failed to create store in Firestore (saved locally with pendingSync):', err);
  }

  const storeToCache: StoreInfo = syncedToFirestore ? newStore : { ...newStore, pendingSync: true };
  const updated = [...currentStores, storeToCache];
  saveLocalStores(updated);

  // Persist initial CMV target for the new store if provided
  const targetVal = data.cmvTarget ?? DEFAULT_STORE_TARGETS.botafogo.cmvTarget;
  const warningVal = data.cmvWarningThreshold ?? DEFAULT_STORE_TARGETS.botafogo.cmvWarningThreshold;
  try {
    await setDoc(
      doc(db, 'store_settings', newId),
      cleanData({
        storeId: newId,
        cmvTarget: targetVal,
        cmvWarningThreshold: warningVal,
        ownerId: data.ownerId || 'admin',
        updatedAt: now,
      })
    );
  } catch (err) {
    console.warn('Failed to save initial CMV target for store:', err);
  }

  return newStore;
}

export async function updateStore(
  id: string,
  updates: Partial<StoreInfo> & { colorKey?: string }
): Promise<void> {
  const currentStores = getLocalStores();
  const preset = updates.colorKey
    ? STORE_COLOR_PRESETS.find((p) => p.key === updates.colorKey)
    : undefined;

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
    updatedAt: new Date().toISOString(),
  };

  const updated = currentStores.map((s) => (s.id === id ? { ...s, ...finalUpdates } : s));
  saveLocalStores(updated);

  try {
    await setDoc(doc(db, 'stores', id), cleanData({ ...updated.find((s) => s.id === id), ...finalUpdates }), {
      merge: true,
    });
  } catch (err) {
    console.warn('Failed to update store in Firestore:', err);
    try {
      await updateDoc(doc(db, 'stores', id), cleanData(finalUpdates));
    } catch (err2) {
      console.warn('Fallback updateDoc store failed:', err2);
    }
  }
}

export async function deleteStore(id: string): Promise<void> {
  const currentStores = getLocalStores();
  if (currentStores.length <= 1) {
    throw new Error('É necessário manter pelo menos 1 loja cadastrada no sistema.');
  }

  const updated = currentStores.filter((s) => s.id !== id);
  saveLocalStores(updated);

  try {
    await deleteDoc(doc(db, 'stores', id));
  } catch (err) {
    console.warn('Failed to delete store from Firestore:', err);
    handleFirestoreError(err, OperationType.DELETE, `stores/${id}`);
  }
}

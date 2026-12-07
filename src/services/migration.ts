import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, collection, doc, getDocs, setDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { STOCKCREPELOCKS_CONFIG } from './firebase';
import { getLocalStores } from './stores';
import { DEFAULT_STORES, Invoice } from '../types';

export interface MigrationResult {
  ok: boolean;
  counts: {
    invoices: number;
    monthly_sales: number;
    store_settings: number;
    system_users: number;
    stores: number;
  };
  totalSourceInvoices: number;
  error?: string;
}

function getLegacySourceDb() {
  const existing = getApps().find((a) => a.name === 'legacy_coastal_source');
  const app = existing || initializeApp(firebaseConfig, 'legacy_coastal_source');
  const dbId = firebaseConfig.firestoreDatabaseId;
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

function getTargetStockcrepelocksDb() {
  const existing = getApps().find((a) => a.name === 'prod_stockcrepelocks_target');
  const app = existing || initializeApp(STOCKCREPELOCKS_CONFIG, 'prod_stockcrepelocks_target');
  return getFirestore(app);
}

const cleanObject = (obj: Record<string, any>): Record<string, unknown> => {
  const res: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) {
      res[k] = v;
    }
  }
  return res;
};

export async function migrateLegacyDataToStockcrepelocks(
  memoryInvoices: Invoice[] = []
): Promise<MigrationResult> {
  const counts = {
    invoices: 0,
    monthly_sales: 0,
    store_settings: 0,
    system_users: 0,
    stores: 0,
  };
  let totalSourceInvoices = 0;
  let currentStep = 'inicializando bancos';

  try {
    const sourceDb = getLegacySourceDb();
    const targetDb = getTargetStockcrepelocksDb();

    // 1. Copy invoices, monthly_sales, store_settings, system_users (only if missing on target)
    const collectionsToCopy: Array<'invoices' | 'monthly_sales' | 'store_settings' | 'system_users'> = [
      'invoices',
      'monthly_sales',
      'store_settings',
      'system_users',
    ];

    const targetInvoiceIds = new Set<string>();

    for (const colName of collectionsToCopy) {
      currentStep = `lendo origem (${firebaseConfig.projectId}/${colName})`;
      const sourceSnap = await getDocs(collection(sourceDb, colName));

      currentStep = `lendo destino (${STOCKCREPELOCKS_CONFIG.projectId}/${colName})`;
      const targetSnap = await getDocs(collection(targetDb, colName));

      if (colName === 'invoices') {
        totalSourceInvoices = sourceSnap.size;
      }

      const targetIds = new Set<string>();
      targetSnap.forEach((d) => {
        targetIds.add(d.id);
        if (colName === 'invoices') targetInvoiceIds.add(d.id);
      });

      currentStep = `gravando destino (${STOCKCREPELOCKS_CONFIG.projectId}/${colName})`;
      for (const docSnap of sourceSnap.docs) {
        if (!targetIds.has(docSnap.id)) {
          await setDoc(doc(targetDb, colName, docSnap.id), docSnap.data(), { merge: true });
          counts[colName]++;
          if (colName === 'invoices') targetInvoiceIds.add(docSnap.id);
        }
      }
    }

    // Fallback: also copy any in-memory invoices currently visible in UI if not yet in target
    for (const inv of memoryInvoices) {
      if (!targetInvoiceIds.has(inv.id)) {
        currentStep = `gravando nota em memória (${inv.id})`;
        const { id, ...rest } = inv;
        const docRef = id.startsWith('local_')
          ? doc(collection(targetDb, 'invoices'))
          : doc(targetDb, 'invoices', id);
        await setDoc(docRef, cleanObject(rest), { merge: true });
        counts.invoices++;
        targetInvoiceIds.add(docRef.id);
      }
    }

    // 2. Reconcile stores from both legacy sourceDb and current browser localStorage
    currentStep = `lendo lojas (${STOCKCREPELOCKS_CONFIG.projectId}/stores)`;
    const targetStoresSnap = await getDocs(collection(targetDb, 'stores'));
    const targetStoreMap = new Map<string, Record<string, any>>();
    targetStoresSnap.forEach((d) => targetStoreMap.set(d.id, d.data()));

    try {
      currentStep = `lendo lojas origem (${firebaseConfig.projectId}/stores)`;
      const sourceStoresSnap = await getDocs(collection(sourceDb, 'stores'));

      for (const docSnap of sourceStoresSnap.docs) {
        const srcData = docSnap.data();
        const existingTarget = targetStoreMap.get(docSnap.id);
        const defaultDef = DEFAULT_STORES.find((d) => d.id === docSnap.id);

        const targetStillDefault =
          !existingTarget ||
          (defaultDef &&
            existingTarget.name === defaultDef.name &&
            existingTarget.tag === defaultDef.tag);

        const srcCustomized =
          !defaultDef ||
          srcData.name !== defaultDef.name ||
          srcData.tag !== defaultDef.tag ||
          srcData.description !== defaultDef.description;

        if (!existingTarget || (srcCustomized && targetStillDefault)) {
          currentStep = `gravando loja (${docSnap.id}) em ${STOCKCREPELOCKS_CONFIG.projectId}`;
          await setDoc(doc(targetDb, 'stores', docSnap.id), srcData, { merge: true });
          counts.stores++;
        }
      }
    } catch (storeErr) {
      console.warn('Skipping sourceDb stores read, using localStorage stores:', storeErr);
    }

    // Also preserve any custom/renamed stores in localStorage (e.g. URCA ANTIGA, Loja Urca Nova)
    const localStores = getLocalStores();
    for (const ls of localStores) {
      const existingTarget = targetStoreMap.get(ls.id);
      const defaultDef = DEFAULT_STORES.find((d) => d.id === ls.id);
      const isCustomOrRenamed =
        !defaultDef ||
        ls.name !== defaultDef.name ||
        ls.tag !== defaultDef.tag ||
        ls.description !== defaultDef.description;

      if (!existingTarget || isCustomOrRenamed) {
        currentStep = `gravando loja local (${ls.id}) em ${STOCKCREPELOCKS_CONFIG.projectId}`;
        const { pendingSync: _p, syncedToCloud: _s, ...cleanStore } = ls;
        await setDoc(
          doc(targetDb, 'stores', ls.id),
          cleanObject({
            ...cleanStore,
            updatedAt: cleanStore.updatedAt || new Date().toISOString(),
          }),
          { merge: true }
        );
        counts.stores++;
      }
    }

    return {
      ok: true,
      counts,
      totalSourceInvoices: Math.max(totalSourceInvoices, memoryInvoices.length),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      counts,
      totalSourceInvoices,
      error: `[Etapa: ${currentStep}] ${msg}`,
    };
  }
}

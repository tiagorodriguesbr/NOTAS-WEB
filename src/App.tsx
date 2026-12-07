import React, { useState, useEffect, useMemo } from 'react';
import {
  FileSpreadsheet,
  Plus,
  QrCode,
  Download,
  Building2,
  Calendar,
  LogOut,
  LogIn,
  CheckCircle2,
  Cloud,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  FileDown,
  Upload,
  ChevronDown,
  Users,
  KeyRound,
  Shield,
  UserCheck,
  Lock,
  Store,
  Database,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  testConnection,
  handleFirestoreError,
  OperationType,
  User,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  isProductionHostingDomain,
} from './services/firebase';
import { migrateLegacyDataToStockcrepelocks } from './services/migration';
import {
  initSystemAuth,
  subscribeUsers,
  authenticateWithEmailPassword,
  createSystemUser,
  updateSystemUser,
  deleteSystemUser,
  getActiveSession,
  setActiveSession,
  getLocalUsers,
} from './services/auth';
import {
  initStores,
  subscribeStores,
  getLocalStores,
  createStore,
  updateStore,
  deleteStore,
  syncStoresNow,
} from './services/stores';
import {
  Invoice,
  StoreId,
  StoreInfo,
  InvoiceStatus,
  MonthFilterMode,
  MonthlySales,
  StoreCmvTarget,
  DEFAULT_STORE_TARGETS,
  SystemUser,
  DEFAULT_ADMIN_USER,
  UserRole,
} from './types';
import { ExcelTopCards } from './components/ExcelTopCards';
import { CmvPanel } from './components/CmvPanel';
import { ExcelSpreadsheet } from './components/ExcelSpreadsheet';
import { InvoiceModal } from './components/InvoiceModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { LoginModal } from './components/LoginModal';
import { UserManagementModal } from './components/UserManagementModal';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { StoreManagementModal } from './components/StoreManagementModal';
import { generateInvoiceReportPDF, exportToCSV } from './utils/pdfExport';
import { INITIAL_SAMPLE_INVOICES } from './utils/sampleData';
import { getCurrentYearMonth, getEffectiveStatus } from './utils/formatters';
import { normalizeBarcode, checkDuplicateBarcode } from './utils/barcode';


export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [firebaseConnected, setFirebaseConnected] = useState<boolean | null>(null);

  // Dynamic Stores state (default 4 + user-created stores)
  const [stores, setStores] = useState<StoreInfo[]>(() => getLocalStores());
  const [isStoreManagementModalOpen, setIsStoreManagementModalOpen] = useState(false);

  // System Users & RBAC Authentication (Master login: admin@admin.com / 123456)
  const [systemUsers, setSystemUsers] = useState<SystemUser[]>(getLocalUsers());
  const [activeSystemUser, setActiveSystemUser] = useState<SystemUser | null>(() => {
    return getActiveSession() || DEFAULT_ADMIN_USER;
  });
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isUserManagementModalOpen, setIsUserManagementModalOpen] = useState(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState(false);

  // Invoices state
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(true);
  const [isMigratingLegacy, setIsMigratingLegacy] = useState(false);
  const [restoreNotice, setRestoreNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Monthly Sales state: key = `${storeId}_${month}`
  const [salesMap, setSalesMap] = useState<Record<string, { storeSales: number; ifoodSales: number }>>({});

  // Store CMV Targets state (customizable per store)
  const [storeTargets, setStoreTargets] = useState<Record<StoreId, StoreCmvTarget>>(DEFAULT_STORE_TARGETS);

  // Filters state (two-way bound across header, top switcher, and Excel tabs)
  const [currentStoreId, setCurrentStoreId] = useState<StoreId | 'all'>(() => getLocalStores()[0]?.id || 'botafogo');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentYearMonth());
  const [monthFilterMode, setMonthFilterMode] = useState<MonthFilterMode>('entry');
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'all'>('all');

  // Modal states
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [invoiceToEdit, setInvoiceToEdit] = useState<Invoice | null>(null);
  const [isScannerModalOpen, setIsScannerModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [scannedCodeBuffer, setScannedCodeBuffer] = useState<{
    code: string;
    extra?: { detectedInvoiceCode?: string; detectedAmount?: number; detectedDueDate?: string };
  } | null>(null);

  // Helper to remove any undefined fields before sending to Firestore
  const sanitizePayload = <T extends Record<string, unknown>>(data: T): Record<string, unknown> => {
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined && value !== null) {
        cleaned[key] = value;
      }
    }
    return cleaned;
  };

  const LOCAL_STORAGE_INVOICES_KEY = 'planilha_fiscal_local_invoices_v1';
  const LOCAL_STORAGE_SALES_KEY = 'planilha_fiscal_monthly_sales_v1';
  const LOCAL_STORAGE_TARGETS_KEY = 'planilha_fiscal_store_targets_v1';

  // 1. Initialize system users & dynamic stores and subscribe to Firestore
  useEffect(() => {
    initSystemAuth();
    initStores();

    const unsubUsers = subscribeUsers((users) => {
      setSystemUsers(users);
      // Synchronize active session if user credentials/name/password changed
      const current = getActiveSession();
      if (current) {
        const found = users.find(
          (u) => u.id === current.id || u.email.toLowerCase() === current.email.toLowerCase()
        );
        if (found) {
          setActiveSystemUser(found);
          setActiveSession(found);
        }
      }
    });

    const unsubStores = subscribeStores((updatedStores) => {
      setStores(updatedStores);
    });

    return () => {
      unsubUsers();
      unsubStores();
    };
  }, []);

  // Ensure currentStoreId remains valid if a store is deleted
  useEffect(() => {
    if (currentStoreId !== 'all' && stores.length > 0 && !stores.some((s) => s.id === currentStoreId)) {
      setCurrentStoreId(stores[0].id);
    }
  }, [stores, currentStoreId]);

  // 2. Lock / Focus store for Gerente if assigned to a specific store
  useEffect(() => {
    if (activeSystemUser && activeSystemUser.role === 'gerente' && activeSystemUser.assignedStore !== 'all') {
      setCurrentStoreId(activeSystemUser.assignedStore);
    }
  }, [activeSystemUser]);

  // 3. Firebase connection test, local storage recovery & pending local-to-cloud sync
  useEffect(() => {
    const syncPendingLocalInvoices = async (ownerId: string) => {
      try {
        const storedInvoices = localStorage.getItem(LOCAL_STORAGE_INVOICES_KEY);
        if (!storedInvoices) return;
        const localInvoices: Invoice[] = JSON.parse(storedInvoices);
        if (!Array.isArray(localInvoices) || localInvoices.length === 0) return;

        const remainingLocal: Invoice[] = [];
        for (const locInv of localInvoices) {
          if (locInv.id.startsWith('local_')) {
            try {
              const { id: _ignore, ...toSave } = locInv;
              const newDocRef = doc(collection(db, 'invoices'));
              await setDoc(
                newDocRef,
                sanitizePayload({
                  ...toSave,
                  ownerId: locInv.ownerId && locInv.ownerId !== 'local_user' ? locInv.ownerId : ownerId,
                  createdAt: locInv.createdAt || new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                })
              );
            } catch {
              remainingLocal.push(locInv);
            }
          }
        }
        if (remainingLocal.length > 0) {
          localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(remainingLocal));
        } else {
          localStorage.removeItem(LOCAL_STORAGE_INVOICES_KEY);
        }
      } catch (e) {
        console.warn('Syncing local invoices to Firestore:', e);
      }
    };

    const syncPendingLocalTargetsAndSales = async (ownerId: string) => {
      try {
        const storedTargets = localStorage.getItem(LOCAL_STORAGE_TARGETS_KEY);
        if (storedTargets) {
          const parsedTargets = JSON.parse(storedTargets) as Record<string, StoreCmvTarget>;
          for (const [storeKey, targetObj] of Object.entries(parsedTargets || {})) {
            if (targetObj && typeof targetObj.cmvTarget === 'number') {
              await setDoc(
                doc(db, 'store_settings', storeKey),
                sanitizePayload({
                  storeId: storeKey,
                  cmvTarget: targetObj.cmvTarget,
                  cmvWarningThreshold: targetObj.cmvWarningThreshold,
                  ownerId,
                  updatedAt: new Date().toISOString(),
                }),
                { merge: true }
              );
            }
          }
        }
        const storedSales = localStorage.getItem(LOCAL_STORAGE_SALES_KEY);
        if (storedSales) {
          const parsedSales = JSON.parse(storedSales) as Record<
            string,
            { storeSales: number; ifoodSales: number }
          >;
          for (const [saleKey, saleVal] of Object.entries(parsedSales || {})) {
            const sepIdx = saleKey.lastIndexOf('_');
            if (sepIdx > 0 && saleVal) {
              const storeId = saleKey.slice(0, sepIdx);
              const month = saleKey.slice(sepIdx + 1);
              if (/^\d{4}-\d{2}$/.test(month)) {
                await setDoc(
                  doc(db, 'monthly_sales', saleKey),
                  sanitizePayload({
                    storeId,
                    month,
                    storeSales: Number(saleVal.storeSales) || 0,
                    ifoodSales: Number(saleVal.ifoodSales) || 0,
                    ownerId,
                    updatedAt: new Date().toISOString(),
                  }),
                  { merge: true }
                );
              }
            }
          }
        }
      } catch {
        // Ignore offline target/sales sync errors
      }
    };

    testConnection().then((connected) => {
      setFirebaseConnected(connected);
      if (connected) {
        const defaultOwner = activeSystemUser?.email || 'admin@admin.com';
        syncPendingLocalInvoices(defaultOwner);
        syncPendingLocalTargetsAndSales(defaultOwner);
      }
    });

    // Load initial local invoices, sales, and store targets from localStorage
    try {
      const storedInvoices = localStorage.getItem(LOCAL_STORAGE_INVOICES_KEY);
      if (storedInvoices) {
        const parsed = JSON.parse(storedInvoices);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setInvoices(parsed);
          setIsLoadingInvoices(false);
        }
      }
      const storedSales = localStorage.getItem(LOCAL_STORAGE_SALES_KEY);
      if (storedSales) {
        const parsedSales = JSON.parse(storedSales);
        if (parsedSales && typeof parsedSales === 'object') {
          setSalesMap(parsedSales);
        }
      }
      const storedTargets = localStorage.getItem(LOCAL_STORAGE_TARGETS_KEY);
      if (storedTargets) {
        const parsedTargets = JSON.parse(storedTargets);
        if (parsedTargets && typeof parsedTargets === 'object') {
          setStoreTargets((prev) => ({ ...prev, ...parsedTargets }));
        }
      }
    } catch {
      // Ignore JSON parse errors
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setAuthLoading(false);

      if (user) {
        await syncPendingLocalInvoices(user.uid);
      }
    });

    return () => unsubscribe();
  }, []);

  // 4. Real-time Firestore sync for invoices (company-wide shared database across branches)
  useEffect(() => {
    setIsLoadingInvoices(true);
    const path = 'invoices';
    const q = collection(db, path);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Invoice[] = [];
        snapshot.forEach((docSnap) => {
          list.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<Invoice, 'id'>),
          });
        });

        let localPending: Invoice[] = [];
        const stored = localStorage.getItem(LOCAL_STORAGE_INVOICES_KEY);
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) {
              localPending = parsed.filter((inv) => inv?.id?.startsWith('local_'));
            }
          } catch {
            // ignore
          }
        }

        if (list.length > 0 || localPending.length > 0) {
          setInvoices([...localPending, ...list]);
        } else if (
          isProductionHostingDomain &&
          !snapshot.metadata.fromCache &&
          localStorage.getItem('stockcrepelocks_migrated_v1') !== 'true'
        ) {
          localStorage.setItem('stockcrepelocks_migrated_v1', 'true');
          migrateLegacyDataToStockcrepelocks().then((res) => {
            if (!res.ok) {
              localStorage.removeItem('stockcrepelocks_migrated_v1');
            }
          });
        }
        setIsLoadingInvoices(false);
      },
      (error) => {
        setIsLoadingInvoices(false);
        console.warn('Firestore invoices subscription warning:', error);
      }
    );

    return () => unsubscribe();
  }, []);

  const handleRestoreLegacyData = async () => {
    setIsMigratingLegacy(true);
    setRestoreNotice(null);
    try {
      const res = await migrateLegacyDataToStockcrepelocks(invoices);
      if (res.ok) {
        localStorage.setItem('stockcrepelocks_migrated_v1', 'true');
        setRestoreNotice({
          type: 'success',
          message: `Restauração concluída! Copiados para stockcrepelocks: ${res.counts.invoices} nota(s), ${res.counts.stores} loja(s), ${res.counts.monthly_sales} venda(s), ${res.counts.store_settings} meta(s) e ${res.counts.system_users} usuário(s).`,
        });
      } else {
        setRestoreNotice({
          type: 'error',
          message: `Não foi possível restaurar automaticamente: ${res.error}`,
        });
      }
    } finally {
      setIsMigratingLegacy(false);
    }
  };

  // 5. Real-time Firestore sync for monthly sales
  useEffect(() => {
    const path = 'monthly_sales';
    const q = collection(db, path);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const map: Record<string, { storeSales: number; ifoodSales: number }> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.storeId && data.month) {
            const key = `${data.storeId}_${data.month}`;
            map[key] = {
              storeSales: Number(data.storeSales) || 0,
              ifoodSales: Number(data.ifoodSales) || 0,
            };
          }
        });
        setSalesMap((prev) => ({ ...prev, ...map }));
      },
      (error) => {
        console.warn('Monthly sales onSnapshot:', error);
      }
    );

    return () => unsubscribe();
  }, []);

  // 6. Real-time Firestore sync for customizable store targets
  useEffect(() => {
    const path = 'store_settings';
    const q = collection(db, path);

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const map: Record<StoreId, StoreCmvTarget> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (data.storeId) {
            map[data.storeId as StoreId] = {
              storeId: data.storeId as StoreId,
              cmvTarget: Number(data.cmvTarget) || 28,
              cmvWarningThreshold: Number(data.cmvWarningThreshold) || 33,
            };
          }
        });
        setStoreTargets((prev) => ({ ...prev, ...map }));
      },
      (error) => {
        console.warn('Store targets onSnapshot:', error);
      }
    );

    return () => unsubscribe();
  }, []);

  // System User Authentication & Management Handlers
  const handleSystemLogin = async (email: string, pass: string) => {
    const user = await authenticateWithEmailPassword(email, pass, systemUsers);
    setActiveSystemUser(user);
    if (user.role === 'gerente' && user.assignedStore !== 'all') {
      setCurrentStoreId(user.assignedStore);
    }
  };

  const handleSystemLogout = () => {
    setActiveSession(null);
    setActiveSystemUser(null);
    setIsLoginModalOpen(true);
  };

  const handleCreateNewUser = async (data: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    assignedStore: StoreId | 'all';
  }) => {
    await createSystemUser(data);
  };

  const handleUpdateUser = async (id: string, updates: Partial<SystemUser>) => {
    await updateSystemUser(id, updates);
  };

  const handleDeleteUser = async (id: string) => {
    await deleteSystemUser(id);
  };

  const handleUpdateCurrentPassword = async (newPass: string) => {
    if (!activeSystemUser) return;
    await updateSystemUser(activeSystemUser.id, { password: newPass });
  };

  // Store Management Handlers (Create, Update, Delete stores)
  const handleCreateStore = async (data: {
    name: string;
    tag: string;
    description?: string;
    colorKey?: string;
    cmvTarget?: number;
    cmvWarningThreshold?: number;
  }) => {
    const ownerId = activeSystemUser?.email || currentUser?.uid || 'admin@admin.com';
    const created = await createStore({ ...data, ownerId });
    setStores(getLocalStores());

    const newTarget: StoreCmvTarget = {
      storeId: created.id,
      cmvTarget: data.cmvTarget ?? 28,
      cmvWarningThreshold: data.cmvWarningThreshold ?? 33,
    };
    setStoreTargets((prev) => {
      const updated = { ...prev, [created.id]: newTarget };
      try {
        localStorage.setItem(LOCAL_STORAGE_TARGETS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    return created;
  };

  const handleUpdateStore = async (
    id: string,
    updates: Partial<StoreInfo> & { colorKey?: string }
  ): Promise<boolean> => {
    const synced = await updateStore(id, updates);
    setStores(getLocalStores());
    return synced;
  };

  const handleDeleteStore = async (id: string) => {
    await deleteStore(id);
    const remaining = getLocalStores();
    setStores(remaining);
    if (currentStoreId === id) {
      setCurrentStoreId(remaining[0]?.id || 'all');
    }
  };


  // Available months collected from invoices + current month
  const availableMonths = useMemo(() => {
    const monthsSet = new Set<string>();
    monthsSet.add(getCurrentYearMonth());

    invoices.forEach((inv) => {
      if (inv.entryDate && inv.entryDate.length >= 7) {
        monthsSet.add(inv.entryDate.slice(0, 7));
      }
      if (inv.dueDate && inv.dueDate.length >= 7) {
        monthsSet.add(inv.dueDate.slice(0, 7));
      }
    });

    const [currY, currM] = getCurrentYearMonth().split('-').map(Number);
    const prev = new Date(currY, currM - 2, 1);
    monthsSet.add(`${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`);
    const next = new Date(currY, currM, 1);
    monthsSet.add(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);

    return Array.from(monthsSet).sort().reverse();
  }, [invoices]);

  // Invoices filtered by active store
  const storeInvoices = useMemo(() => {
    if (currentStoreId === 'all') return invoices;
    return invoices.filter((i) => i.storeId === currentStoreId);
  }, [invoices, currentStoreId]);

  // Computed active store sales for the selected month
  const activeMonthSales = useMemo(() => {
    if (currentStoreId === 'all') {
      let totalStore = 0;
      let totalIfood = 0;
      stores.forEach((s) => {
        const k = `${s.id}_${selectedMonth}`;
        if (salesMap[k]) {
          totalStore += salesMap[k].storeSales || 0;
          totalIfood += salesMap[k].ifoodSales || 0;
        }
      });
      return { storeSales: totalStore, ifoodSales: totalIfood };
    }
    const key = `${currentStoreId}_${selectedMonth}`;
    return salesMap[key] || { storeSales: 0, ifoodSales: 0 };
  }, [currentStoreId, selectedMonth, salesMap, stores]);

  // Handle updating sales from CMV Panel
  const handleUpdateSales = async (storeSales: number, ifoodSales: number) => {
    const targetStore = currentStoreId === 'all' ? (stores[0]?.id || 'botafogo') : currentStoreId;
    const key = `${targetStore}_${selectedMonth}`;

    setSalesMap((prev) => {
      const updated = {
        ...prev,
        [key]: { storeSales, ifoodSales },
      };
      try {
        localStorage.setItem(LOCAL_STORAGE_SALES_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });

    const ownerId = currentUser?.uid || activeSystemUser?.email || 'admin@admin.com';
    try {
      const saleId = `${targetStore}_${selectedMonth}`;
      const docRef = doc(db, 'monthly_sales', saleId);
      await setDoc(docRef, sanitizePayload({
        storeId: targetStore,
        month: selectedMonth,
        storeSales,
        ifoodSales,
        ownerId,
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      console.warn('Failed to save monthly sales:', err);
    }
  };

  // Atomically save all store custom CMV targets (updates state, localStorage, and Firestore)
  const handleSaveAllStoreTargets = async (newTargets: Record<StoreId, StoreCmvTarget>) => {
    setStoreTargets(newTargets);
    try {
      localStorage.setItem(LOCAL_STORAGE_TARGETS_KEY, JSON.stringify(newTargets));
    } catch {
      // ignore
    }

    const ownerId = currentUser?.uid || activeSystemUser?.email || 'admin@admin.com';
    for (const [storeKey, targetObj] of Object.entries(newTargets)) {
      try {
        const docRef = doc(db, 'store_settings', storeKey);
        await setDoc(docRef, sanitizePayload({
          storeId: storeKey,
          cmvTarget: targetObj.cmvTarget,
          cmvWarningThreshold: targetObj.cmvWarningThreshold,
          ownerId,
          updatedAt: new Date().toISOString(),
        }));
      } catch (err) {
        console.warn('Failed to save store setting to Firestore:', err);
      }
    }
  };

  // Google Login / Sign out
  const handleGoogleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      console.error('Google sign in error:', err);
      const msg = err instanceof Error ? err.message : String(err);
      alert(`Não foi possível entrar com o Google: ${msg}`);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
    } catch (err) {
      console.error('Sign out error:', err);
    }
  };

  // Seed initial sample data if requested
  const handleSeedSampleData = async () => {
    try {
      if (currentUser) {
        for (const sample of INITIAL_SAMPLE_INVOICES) {
          const newDocRef = doc(collection(db, 'invoices'));
          await setDoc(newDocRef, sanitizePayload({
            ...sample,
            ownerId: currentUser.uid,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }));
        }
      } else {
        const seeded: Invoice[] = INITIAL_SAMPLE_INVOICES.map((sample, idx) => ({
          ...sample,
          id: `local_sample_${Date.now()}_${idx}`,
          ownerId: 'local_user',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }));
        const combined = [...seeded, ...invoices];
        setInvoices(combined);
        localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(combined));
      }
      alert('13 Notas fiscais demonstrativas carregadas com sucesso para as 4 lojas!');
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
      alert('Não foi possível carregar os dados de exemplo.');
    }
  };

  // Create or Update Single Invoice
  const handleSaveInvoice = async (
    invoiceData: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => {
    const ownerId = activeSystemUser?.email || currentUser?.email || currentUser?.uid || 'admin@admin.com';
    const payload = sanitizePayload({
      ...invoiceData,
      ownerId,
      updatedAt: new Date().toISOString(),
    });

    try {
      if (existingId && !existingId.startsWith('local_')) {
        const docRef = doc(db, 'invoices', existingId);
        await updateDoc(docRef, payload);
      } else {
        const newDocRef = doc(collection(db, 'invoices'));
        await setDoc(newDocRef, {
          ...payload,
          createdAt: new Date().toISOString(),
        });
      }
    } catch (err: unknown) {
      console.warn('Writing invoice directly to Firestore fallback to local:', err);
      let updatedList: Invoice[];
      if (existingId) {
        updatedList = invoices.map((inv) =>
          inv.id === existingId
            ? { ...inv, ...payload, updatedAt: new Date().toISOString() }
            : inv
        );
      } else {
        const newLocalInv: Invoice = {
          id: `local_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
          ...(invoiceData as any),
          ownerId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        updatedList = [newLocalInv, ...invoices];
      }
      setInvoices(updatedList);
      localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(updatedList));
    }
  };

  // Bulk Import Invoices
  const handleBulkImportInvoices = async (
    invoicesToImport: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]
  ) => {
    const ownerId = activeSystemUser?.email || currentUser?.email || currentUser?.uid || 'admin@admin.com';
    try {
      for (const inv of invoicesToImport) {
        const newDocRef = doc(collection(db, 'invoices'));
        await setDoc(newDocRef, sanitizePayload({
          ...inv,
          ownerId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }));
      }
    } catch {
      const newItems: Invoice[] = invoicesToImport.map((inv, idx) => ({
        ...inv,
        id: `local_imp_${Date.now()}_${idx}`,
        ownerId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      const updated = [...newItems, ...invoices];
      setInvoices(updated);
      localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(updated));
    }
  };

  // Inline Cell Update
  const handleInlineUpdate = async (id: string, updates: Partial<Invoice>) => {
    const sanitizedUpdates = sanitizePayload({
      ...updates,
      updatedAt: new Date().toISOString(),
    });

    try {
      if (!id.startsWith('local_')) {
        const docRef = doc(db, 'invoices', id);
        await updateDoc(docRef, sanitizedUpdates);
      } else {
        throw new Error('Local invoice');
      }
    } catch {
      const updatedList = invoices.map((inv) =>
        inv.id === id ? { ...inv, ...sanitizedUpdates } : inv
      );
      setInvoices(updatedList);
      localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(updatedList));
    }
  };

  // Delete Invoice
  const handleDeleteInvoice = async (id: string) => {
    try {
      if (!id.startsWith('local_')) {
        const docRef = doc(db, 'invoices', id);
        await deleteDoc(docRef);
      } else {
        throw new Error('Local invoice');
      }
    } catch {
      const updatedList = invoices.filter((inv) => inv.id !== id);
      setInvoices(updatedList);
      localStorage.setItem(LOCAL_STORAGE_INVOICES_KEY, JSON.stringify(updatedList));
    }
  };

  // Barcode captured from scanner
  const handleBarcodeCaptured = (
    barcode: string,
    extraData?: { detectedInvoiceCode?: string; detectedAmount?: number; detectedDueDate?: string }
  ) => {
    setScannedCodeBuffer({
      code: barcode,
      extra: extraData,
    });
    setInvoiceToEdit(null);
    setIsInvoiceModalOpen(true);
  };

  // Export PDF Handler
  const handleExportPDF = () => {
    const filteredForMonth = storeInvoices.filter((inv) => {
      const targetDate = monthFilterMode === 'entry' ? inv.entryDate : inv.dueDate;
      return targetDate && targetDate.startsWith(selectedMonth);
    });

    if (filteredForMonth.length === 0) {
      alert('Não há notas fiscais cadastradas para o mês e critérios selecionados.');
      return;
    }

    generateInvoiceReportPDF({
      invoices: filteredForMonth,
      storeId: currentStoreId,
      selectedMonth,
      monthFilterMode,
      userEmail: currentUser?.email || activeSystemUser?.email || 'Usuário Local',
      storeSales: activeMonthSales.storeSales,
      ifoodSales: activeMonthSales.ifoodSales,
      storesList: stores,
    });
  };

  // Export CSV Handler
  const handleExportCSV = () => {
    exportToCSV(storeInvoices, currentStoreId, selectedMonth, stores);
  };

  const activeStoreObj = stores.find((s) => s.id === currentStoreId);
  const canManageStores = !activeSystemUser || activeSystemUser.role !== 'gerente';

  return (
    <div className="min-h-screen bg-slate-100/90 text-slate-800 flex flex-col font-sans">
      {/* 1. TOP APPLICATION NAVIGATION HEADER */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
          {/* Brand & Store Selector */}
          <div className="flex items-center gap-3">
            <div className="bg-emerald-600 p-2 rounded-lg text-white shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base tracking-tight text-white leading-tight">
                  Planilha Fiscal
                </h1>
                <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-semibold px-2 py-0.5 rounded border border-emerald-500/30">
                  Multilojas & CMV
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Gestão de Notas Fiscais, CMV Operacional & CMV Financeiro
              </p>
            </div>
          </div>

          {/* Quick Interactive Store Selector in Header & Auth */}
          <div className="flex items-center gap-3 flex-wrap">
            {/* INTERACTIVE STORE SELECTOR DROPDOWN IN HEADER */}
            <div className="flex items-center bg-slate-800 border-2 border-emerald-500/60 rounded-lg px-2.5 py-1 text-xs">
              <Building2 className="w-4 h-4 text-emerald-400 mr-2 shrink-0" />
              <label htmlFor="top-store-select" className="text-slate-400 mr-1.5 font-medium hidden sm:inline">
                Loja:
              </label>
              <select
                id="top-store-select"
                value={currentStoreId}
                onChange={(e) => {
                  if (activeSystemUser?.role === 'gerente' && activeSystemUser.assignedStore !== 'all') {
                    if (e.target.value !== activeSystemUser.assignedStore) {
                      alert(`Seu acesso de Gerente está atribuído à ${stores.find(s => s.id === activeSystemUser.assignedStore)?.name || activeSystemUser.assignedStore}.`);
                      return;
                    }
                  }
                  setCurrentStoreId(e.target.value as StoreId | 'all');
                }}
                className="bg-transparent text-white font-bold text-xs focus:outline-hidden cursor-pointer pr-1"
              >
                {activeSystemUser?.role === 'gerente' && activeSystemUser.assignedStore !== 'all' ? (
                  <option value={activeSystemUser.assignedStore} className="bg-slate-900 text-white font-semibold">
                    {stores.find(s => s.id === activeSystemUser.assignedStore)?.name || activeSystemUser.assignedStore} (Sua Loja)
                  </option>
                ) : (
                  <>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id} className="bg-slate-900 text-white font-semibold">
                        {s.name}
                      </option>
                    ))}
                    <option value="all" className="bg-slate-900 text-emerald-300 font-bold">Todas as Lojas (Consolidado)</option>
                  </>
                )}
              </select>
            </div>

            {/* Cloud Status */}
            <div className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-300 bg-slate-800/80 px-2.5 py-1.5 rounded-md border border-slate-700">
              <span
                className={`w-2 h-2 rounded-full ${
                  firebaseConnected === true
                    ? 'bg-emerald-400 shadow-xs shadow-emerald-400/50'
                    : firebaseConnected === false
                    ? 'bg-amber-400 shadow-xs shadow-amber-400/50'
                    : 'bg-slate-400 animate-pulse'
                }`}
              ></span>
              <span>
                {firebaseConnected === true
                  ? 'Firebase Conectado'
                  : firebaseConnected === false
                  ? 'Modo Local (Sem Sync)'
                  : 'Conectando Firebase...'}
              </span>
            </div>

            {/* SYSTEM USER AUTHENTICATION BADGE & ACTIONS */}
            {activeSystemUser ? (
              <div className="flex items-center gap-2 bg-slate-800/90 border border-slate-700 rounded-xl px-2.5 py-1 text-xs">
                {/* User avatar / role icon */}
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                    activeSystemUser.role === 'admin'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : activeSystemUser.role === 'dono'
                      ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  }`}
                  title={`Logado como ${activeSystemUser.role.toUpperCase()}`}
                >
                  {activeSystemUser.name ? activeSystemUser.name.charAt(0).toUpperCase() : 'A'}
                </div>

                {/* User info */}
                <div className="text-left hidden sm:block">
                  <div className="flex items-center gap-1.5 leading-tight">
                    <span className="font-bold text-white text-xs truncate max-w-[130px]">
                      {activeSystemUser.name}
                    </span>
                    <span
                      className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ${
                        activeSystemUser.role === 'admin'
                          ? 'bg-rose-900/60 text-rose-300 border border-rose-700/50'
                          : activeSystemUser.role === 'dono'
                          ? 'bg-blue-900/60 text-blue-300 border border-blue-700/50'
                          : 'bg-emerald-900/60 text-emerald-300 border border-emerald-700/50'
                      }`}
                    >
                      {activeSystemUser.role === 'admin' ? 'Admin' : activeSystemUser.role === 'dono' ? 'Dono' : 'Gerente'}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 font-mono truncate max-w-[130px]">
                    {activeSystemUser.email}
                  </p>
                </div>

                {/* Admin Exclusive: User Management Button */}
                {activeSystemUser.role === 'admin' && (
                  <button
                    onClick={() => setIsUserManagementModalOpen(true)}
                    className="p-1.5 bg-emerald-600/30 hover:bg-emerald-600 text-emerald-300 hover:text-white rounded-lg transition-all text-xs font-semibold flex items-center gap-1 cursor-pointer border border-emerald-500/40 ml-1"
                    title="Gerenciar usuários (Criar logins para Gerentes e Dono)"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline text-[11px]">Gerenciar Usuários</span>
                  </button>
                )}

                {/* Change Password Button */}
                <button
                  onClick={() => setIsChangePasswordModalOpen(true)}
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                  title="Alterar minha senha de acesso"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>

                {/* Logout / Switch User */}
                <button
                  onClick={handleSystemLogout}
                  className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                  title="Sair / Trocar de usuário"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setIsLoginModalOpen(true)}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-all shadow-xs cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Entrar no Sistema</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 2. DEDICATED TOP STORE SWITCHER BAR (LARGE CLICKABLE PILLS FOR INSTANT STORE SWITCHING) */}
      <nav aria-label="Seletor de Unidades" className="bg-slate-800 border-b border-slate-700 px-4 py-2 sticky top-[57px] z-20 shadow-xs">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 overflow-x-auto scrollbar-thin">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-400 mr-2 flex items-center gap-1 uppercase tracking-wider shrink-0">
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              Alternar Loja:
            </span>

            {stores.map((s) => {
              const isAssigned = activeSystemUser?.role === 'gerente' && activeSystemUser.assignedStore !== 'all';
              const isLockedForGerente = isAssigned && activeSystemUser.assignedStore !== s.id;
              const isActive = currentStoreId === s.id;

              return (
                <button
                  key={s.id}
                  onClick={() => {
                    if (isLockedForGerente) {
                      alert(`Seu acesso de Gerente está restrito à ${stores.find(store => store.id === activeSystemUser.assignedStore)?.name || activeSystemUser.assignedStore}.`);
                      return;
                    }
                    setCurrentStoreId(s.id);
                  }}
                  disabled={isLockedForGerente}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 shadow-xs ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-emerald-900/40 ring-2 ring-emerald-400/50 scale-105'
                      : isLockedForGerente
                      ? 'bg-slate-800/50 text-slate-500 opacity-60 cursor-not-allowed border border-slate-700/50'
                      : 'bg-slate-700/80 text-slate-300 hover:bg-slate-700 hover:text-white cursor-pointer'
                  }`}
                  title={isLockedForGerente ? 'Acesso restrito pelo administrador' : s.name}
                >
                  {isLockedForGerente ? (
                    <Lock className="w-3 h-3 text-slate-500" />
                  ) : (
                    <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-white' : 'bg-slate-400'}`}></span>
                  )}
                  <span>{s.name}</span>
                </button>
              );
            })}

            {/* Consolidated All Stores Pill */}
            {(!activeSystemUser || activeSystemUser.role !== 'gerente' || activeSystemUser.assignedStore === 'all') && (
              <button
                onClick={() => setCurrentStoreId('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 shadow-xs ${
                  currentStoreId === 'all'
                    ? 'bg-emerald-600 text-white shadow-emerald-900/40 ring-2 ring-emerald-400/50 scale-105'
                    : 'bg-slate-700/80 text-slate-300 hover:bg-slate-700 hover:text-white'
                }`}
              >
                <span>Todas as Lojas (Consolidado)</span>
              </button>
            )}

            {/* Create / Manage Stores Button */}
            {canManageStores && (
              <button
                onClick={() => setIsStoreManagementModalOpen(true)}
                className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 bg-emerald-900/70 hover:bg-emerald-700 text-emerald-200 hover:text-white border border-emerald-500/50 shadow-xs"
                title="Criar nova loja ou editar lojas existentes"
              >
                <Store className="w-3.5 h-3.5" />
                <span>+ Nova Loja</span>
              </button>
            )}
          </div>

          <div className="text-[11px] text-slate-400 hidden lg:flex items-center gap-2 shrink-0">
            {activeSystemUser?.role === 'gerente' && activeSystemUser.assignedStore !== 'all' && (
              <span className="bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 border border-amber-500/30">
                <Lock className="w-3 h-3" />
                Acesso Gerente {stores.find(s => s.id === activeSystemUser.assignedStore)?.tag || activeSystemUser.assignedStore}
              </span>
            )}
            <span>
              Visualizando:{' '}
              <strong className="text-emerald-300">
                {currentStoreId === 'all' ? `Todas as ${stores.length} Lojas` : activeStoreObj?.name}
              </strong>
            </span>
          </div>
        </div>
      </nav>


      {/* 3. MAIN CONTAINER */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-4">
        {restoreNotice && (
          <div
            className={`rounded-xl px-4 py-3 text-xs font-semibold border flex items-center justify-between gap-3 ${
              restoreNotice.type === 'success'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-rose-50 text-rose-900 border-rose-200'
            }`}
          >
            <span>{restoreNotice.message}</span>
            <button
              onClick={() => setRestoreNotice(null)}
              className="underline text-[11px] shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
        {/* Helper Banner when database is empty */}
        {!isLoadingInvoices && invoices.length === 0 && (
          <div className="bg-linear-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-600 text-white rounded-lg">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-emerald-950">
                  Bem-vindo à Planilha Fiscal das Lojas!
                </h4>
                <p className="text-xs text-emerald-800">
                  Você pode importar seu Excel existente, carregar 13 notas fiscais de exemplo, ou cadastrar notas agora.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
              <button
                onClick={handleRestoreLegacyData}
                disabled={isMigratingLegacy}
                className="w-full sm:w-auto px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                <Database className={`w-3.5 h-3.5 ${isMigratingLegacy ? 'animate-pulse' : ''}`} />
                {isMigratingLegacy ? 'Restaurando Dados...' : 'Restaurar Dados Anteriores'}
              </button>
              <button
                onClick={() => setIsImportModalOpen(true)}
                className="w-full sm:w-auto px-3.5 py-2 bg-white hover:bg-slate-50 text-emerald-900 border border-emerald-300 text-xs font-bold rounded-lg shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-700" />
                Importar Meu Excel
              </button>
              <button
                onClick={handleSeedSampleData}
                className="w-full sm:w-auto px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Carregar 13 Notas de Exemplo
              </button>
            </div>
          </div>
        )}

        {/* 4. EXCEL TOP CARDS (MONTH SELECTOR, DUAL-MONTH LOGIC & INTERACTIVE CARDS) */}
        <ExcelTopCards
          invoices={storeInvoices}
          selectedMonth={selectedMonth}
          onMonthChange={setSelectedMonth}
          monthFilterMode={monthFilterMode}
          onFilterModeChange={setMonthFilterMode}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          availableMonths={availableMonths}
        />

        {/* 5. CMV & CMV FINANCEIRO PANEL (LOJA + IFOOD SALES + CUSTOMIZABLE STORE TARGETS) */}
        <CmvPanel
          invoices={storeInvoices}
          stores={stores}
          currentStoreId={currentStoreId}
          selectedMonth={selectedMonth}
          storeSales={activeMonthSales.storeSales}
          ifoodSales={activeMonthSales.ifoodSales}
          onUpdateSales={handleUpdateSales}
          storeTargets={storeTargets}
          onSaveAllStoreTargets={handleSaveAllStoreTargets}
        />

        {/* 6. EXCEL SPREADSHEET (TABLE GRID, INLINE EDIT, STORE TABS, FILTERS & STATUS BAR) */}
        <ExcelSpreadsheet
          invoices={storeInvoices}
          stores={stores}
          currentStoreId={currentStoreId}
          onStoreChange={setCurrentStoreId}
          onAddInvoice={() => {
            setInvoiceToEdit(null);
            setIsInvoiceModalOpen(true);
          }}
          onEditInvoice={(inv) => {
            setInvoiceToEdit(inv);
            setIsInvoiceModalOpen(true);
          }}
          onDeleteInvoice={handleDeleteInvoice}
          onInlineUpdate={handleInlineUpdate}
          onOpenScanner={() => setIsScannerModalOpen(true)}
          onOpenImportModal={() => setIsImportModalOpen(true)}
          onExportPDF={handleExportPDF}
          onExportCSV={handleExportCSV}
          statusFilter={statusFilter}
          lockedStoreId={
            activeSystemUser?.role === 'gerente' && activeSystemUser.assignedStore !== 'all'
              ? activeSystemUser.assignedStore
              : null
          }
        />
      </main>

      {/* 7. MODALS */}
      {/* Barcode Scanner Modal (Camera or Hardware USB) */}
      <BarcodeScannerModal
        isOpen={isScannerModalOpen}
        onClose={() => setIsScannerModalOpen(false)}
        onBarcodeCaptured={handleBarcodeCaptured}
        currentStoreId={currentStoreId === 'all' ? (stores[0]?.id || 'botafogo') : currentStoreId}
        stores={stores}
        allInvoices={invoices}
      />

      {/* Invoice Add / Edit Modal */}
      <InvoiceModal
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          setInvoiceToEdit(null);
        }}
        onSave={handleSaveInvoice}
        invoiceToEdit={invoiceToEdit}
        defaultStoreId={currentStoreId === 'all' ? (stores[0]?.id || 'botafogo') : currentStoreId}
        stores={stores}
        allInvoices={invoices}
        onOpenBarcodeScanner={() => setIsScannerModalOpen(true)}
        scannedCodeBuffer={scannedCodeBuffer}
        onClearScannedBuffer={() => setScannedCodeBuffer(null)}
      />

      {/* Excel & CSV Importer Modal */}
      <ExcelImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleBulkImportInvoices}
        defaultStoreId={currentStoreId === 'all' ? (stores[0]?.id || 'botafogo') : currentStoreId}
        stores={stores}
        existingInvoices={invoices}
      />

      {/* System Login Modal (Email + Password, Quick Admin admin@admin.com / 123456) */}
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onLogin={handleSystemLogin}
        onGoogleLogin={handleGoogleSignIn}
      />

      {/* User Management Modal (Admin can create Gerentes and Dono, set passwords and assigned stores) */}
      <UserManagementModal
        isOpen={isUserManagementModalOpen}
        onClose={() => setIsUserManagementModalOpen(false)}
        users={systemUsers}
        stores={stores}
        currentUserId={activeSystemUser?.id || ''}
        onCreateUser={handleCreateNewUser}
        onUpdateUser={handleUpdateUser}
        onDeleteUser={handleDeleteUser}
      />

      {/* Store Management Modal (Create, edit, and delete stores) */}
      <StoreManagementModal
        isOpen={isStoreManagementModalOpen}
        onClose={() => setIsStoreManagementModalOpen(false)}
        stores={stores}
        invoices={invoices}
        storeTargets={storeTargets}
        onCreateStore={handleCreateStore}
        onUpdateStore={handleUpdateStore}
        onDeleteStore={handleDeleteStore}
        onSelectStore={(id) => setCurrentStoreId(id)}
        firebaseConnected={firebaseConnected}
        onSyncStoresNow={async () => {
          const res = await syncStoresNow();
          setFirebaseConnected(res.ok);
          setStores(getLocalStores());
          return res;
        }}
        onMigrateAllData={() => migrateLegacyDataToStockcrepelocks(invoices)}
      />

      {/* Change Password Modal (Current user can update their password, e.g. change 123456) */}
      {activeSystemUser && (
        <ChangePasswordModal
          isOpen={isChangePasswordModalOpen}
          onClose={() => setIsChangePasswordModalOpen(false)}
          currentUser={activeSystemUser}
          onUpdatePassword={handleUpdateCurrentPassword}
        />
      )}
    </div>
  );
}


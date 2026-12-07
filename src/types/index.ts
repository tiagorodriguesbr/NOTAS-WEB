export type StoreId = 'botafogo' | 'boulevard' | 'americas' | 'urca';

export interface StoreInfo {
  id: StoreId;
  name: string;
  tag: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  description: string;
}

export const STORES: StoreInfo[] = [
  {
    id: 'botafogo',
    name: 'Loja Botafogo',
    tag: 'BTF',
    color: 'border-emerald-600 text-emerald-800 bg-emerald-50',
    badgeBg: 'bg-emerald-100',
    badgeText: 'text-emerald-800',
    description: 'Unidade Botafogo - Rio de Janeiro'
  },
  {
    id: 'boulevard',
    name: 'Loja Boulevard',
    tag: 'BLV',
    color: 'border-blue-600 text-blue-800 bg-blue-50',
    badgeBg: 'bg-blue-100',
    badgeText: 'text-blue-800',
    description: 'Unidade Shopping Boulevard'
  },
  {
    id: 'americas',
    name: 'Loja Américas',
    tag: 'AME',
    color: 'border-amber-600 text-amber-800 bg-amber-50',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-800',
    description: 'Unidade Av. das Américas - Barra'
  },
  {
    id: 'urca',
    name: 'Loja Urca',
    tag: 'URC',
    color: 'border-purple-600 text-purple-800 bg-purple-50',
    badgeBg: 'bg-purple-100',
    badgeText: 'text-purple-800',
    description: 'Unidade Urca'
  }
];

export type InvoiceStatus = 'a_pagar' | 'pago' | 'vencido';

export interface Invoice {
  id: string;
  storeId: StoreId;
  invoiceCode: string; // Código/Número da nota
  supplierName: string; // Nome do fornecedor
  entryDate: string; // YYYY-MM-DD - Data de entrada / compra
  dueDate: string; // YYYY-MM-DD - Data de vencimento
  amount: number; // Valor R$
  paidAmount?: number; // Valor efetivamente pago, incluindo juros
  barcode: string; // Código de barras / Linha digitável
  status: InvoiceStatus; // a_pagar | pago | vencido
  paidAt?: string; // Data em que foi paga
  notes?: string; // Observações adicionais
  ownerId: string;
  createdAt?: string;
  updatedAt?: string;
}

export type MonthFilterMode = 'entry' | 'due';

export interface DuplicateMatch {
  isDuplicate: boolean;
  matchType: 'same_store' | 'other_store' | 'none';
  matchedInvoice?: Invoice;
  matchedStoreName?: string;
}

export interface SpreadsheetColumn {
  id: string;
  letter: string;
  label: string;
  width: string;
  align?: 'left' | 'center' | 'right';
  field: keyof Invoice | 'actions';
}

export interface MonthlySales {
  storeId: StoreId;
  month: string; // YYYY-MM
  storeSales: number; // Vendas Loja
  ifoodSales: number; // Vendas iFood
  updatedAt?: string;
}

export interface StoreCmvTarget {
  storeId: StoreId;
  cmvTarget: number; // Target percentage (e.g. 28)
  cmvWarningThreshold: number; // Warning threshold percentage (e.g. 33)
}

export const DEFAULT_STORE_TARGETS: Record<StoreId, StoreCmvTarget> = {
  botafogo: { storeId: 'botafogo', cmvTarget: 28, cmvWarningThreshold: 33 },
  boulevard: { storeId: 'boulevard', cmvTarget: 30, cmvWarningThreshold: 35 },
  americas: { storeId: 'americas', cmvTarget: 32, cmvWarningThreshold: 36 },
  urca: { storeId: 'urca', cmvTarget: 27, cmvWarningThreshold: 32 },
};

export type UserRole = 'admin' | 'dono' | 'gerente';

export interface SystemUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  assignedStore: StoreId | 'all';
  password?: string;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_ADMIN_USER: SystemUser = {
  id: 'master_admin',
  email: 'admin@admin.com',
  name: 'Administrador Master',
  role: 'admin',
  assignedStore: 'all',
  password: '123456',
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z'
};




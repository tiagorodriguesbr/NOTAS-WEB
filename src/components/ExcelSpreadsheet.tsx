import React, { useState, useMemo, useRef } from 'react';
import {
  FileSpreadsheet,
  Download,
  Plus,
  QrCode,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Trash2,
  Edit2,
  ArrowUpDown,
  Check,
  X,
  FileDown,
  Copy,
  ExternalLink,
  ChevronDown,
} from 'lucide-react';
import { Invoice, StoreId, StoreInfo, InvoiceStatus } from '../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getEffectiveStatus,
} from '../utils/formatters';
import { normalizeBarcode, formatBarcodeDisplay, checkDuplicateBarcode } from '../utils/barcode';

interface ExcelSpreadsheetProps {
  invoices: Invoice[];
  stores: StoreInfo[];
  currentStoreId: StoreId | 'all';
  onStoreChange: (storeId: StoreId | 'all') => void;
  onAddInvoice: () => void;
  onEditInvoice: (invoice: Invoice) => void;
  onDeleteInvoice: (id: string) => Promise<void>;
  onInlineUpdate: (id: string, updates: Partial<Invoice>) => Promise<void>;
  onOpenScanner: () => void;
  onOpenImportModal: () => void;
  onExportPDF: () => void;
  onExportCSV: () => void;
  statusFilter: InvoiceStatus | 'all';
  lockedStoreId?: StoreId | null;
}

type SortField = 'invoiceCode' | 'supplierName' | 'entryDate' | 'dueDate' | 'amount' | 'status' | 'storeId';

export const ExcelSpreadsheet: React.FC<ExcelSpreadsheetProps> = ({
  invoices,
  stores,
  currentStoreId,
  onStoreChange,
  onAddInvoice,
  onEditInvoice,
  onDeleteInvoice,
  onInlineUpdate,
  onOpenScanner,
  onOpenImportModal,
  onExportPDF,
  onExportCSV,
  statusFilter,
  lockedStoreId,
}) => {
  // Advanced filter states
  const [searchQuery, setSearchQuery] = useState('');
  const [invoiceCodeFilter, setInvoiceCodeFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Sorting
  const [sortField, setSortField] = useState<SortField>('dueDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Excel selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeCellCoord, setActiveCellCoord] = useState<{ row: number; col: string; val: string } | null>(null);

  // Inline editing state
  const [editingCell, setEditingCell] = useState<{ id: string; field: keyof Invoice; value: string } | null>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);

  // Unique suppliers for dropdown
  const uniqueSuppliers = useMemo(() => {
    const set = new Set<string>();
    invoices.forEach((i) => {
      if (i.supplierName) set.add(i.supplierName.trim());
    });
    return Array.from(set).sort();
  }, [invoices]);

  // Filtered & Sorted Data
  const displayedInvoices = useMemo(() => {
    return invoices
      .filter((inv) => {
        // Status filter from top card or internal
        const effStatus = getEffectiveStatus(inv);
        if (statusFilter !== 'all' && effStatus !== statusFilter) {
          return false;
        }

        // Search text
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchCode = (inv.invoiceCode || '').toLowerCase().includes(q);
          const matchSupplier = (inv.supplierName || '').toLowerCase().includes(q);
          const matchBarcode = (inv.barcode || '').includes(q);
          const matchNotes = (inv.notes || '').toLowerCase().includes(q);
          if (!matchCode && !matchSupplier && !matchBarcode && !matchNotes) return false;
        }

        if (invoiceCodeFilter.trim() && !(inv.invoiceCode || '').toLowerCase().includes(invoiceCodeFilter.trim().toLowerCase())) {
          return false;
        }

        // Supplier filter
        if (supplierFilter && inv.supplierName !== supplierFilter) {
          return false;
        }

        // Amount range
        if (minAmount) {
          const min = parseFloat(minAmount);
          if (!isNaN(min) && (Number(inv.amount) || 0) < min) return false;
        }
        if (maxAmount) {
          const max = parseFloat(maxAmount);
          if (!isNaN(max) && (Number(inv.amount) || 0) > max) return false;
        }

        return true;
      })
      .sort((a, b) => {
        let valA: unknown = a[sortField];
        let valB: unknown = b[sortField];

        if (sortField === 'status') {
          valA = getEffectiveStatus(a);
          valB = getEffectiveStatus(b);
        }

        if (typeof valA === 'number' && typeof valB === 'number') {
          return sortOrder === 'asc' ? valA - valB : valB - valA;
        }

        const strA = String(valA || '').toLowerCase();
        const strB = String(valB || '').toLowerCase();
        return sortOrder === 'asc' ? strA.localeCompare(strB) : strB.localeCompare(strA);
      });
  }, [invoices, statusFilter, searchQuery, invoiceCodeFilter, supplierFilter, minAmount, maxAmount, sortField, sortOrder]);

  // Excel Status Bar Metrics
  const statusBarStats = useMemo(() => {
    const targetList =
      selectedIds.size > 0
        ? displayedInvoices.filter((i) => selectedIds.has(i.id))
        : displayedInvoices;

    const count = targetList.length;
    const sum = targetList.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
    const avg = count > 0 ? sum / count : 0;

    return {
      count,
      sum,
      avg,
      isFilteredBySelection: selectedIds.size > 0,
    };
  }, [displayedInvoices, selectedIds]);

  // Handle sort click
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Select all checkbox
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(displayedInvoices.map((i) => i.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleSelectRow = (id: string) => {
    const updated = new Set(selectedIds);
    if (updated.has(id)) {
      updated.delete(id);
    } else {
      updated.add(id);
    }
    setSelectedIds(updated);
  };

  // Inline editing save
  const startInlineEdit = (id: string, field: keyof Invoice, currentVal: unknown) => {
    setEditingCell({
      id,
      field,
      value: currentVal !== undefined && currentVal !== null ? String(currentVal) : '',
    });
    setTimeout(() => inlineInputRef.current?.focus(), 50);
  };

  const commitInlineEdit = async () => {
    if (!editingCell) return;
    const { id, field, value } = editingCell;
    setEditingCell(null);

    let parsedVal: unknown = value.trim();
    if (field === 'amount' || field === 'paidAmount') {
      if (field === 'paidAmount' && !value.trim()) return;
      const num = parseFloat(value.replace(',', '.'));
      if (isNaN(num) || num < 0) return;
      parsedVal = num;
    }

    try {
      await onInlineUpdate(id, { [field]: parsedVal });
    } catch (err) {
      console.error('Error on inline edit:', err);
    }
  };

  const cancelInlineEdit = () => {
    setEditingCell(null);
  };

  // Copy barcode to clipboard
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    alert('Código de barras copiado para a área de transferência!');
  };

  // Quick mark as paid / toggle status
  const handleTogglePaid = async (inv: Invoice) => {
    const current = getEffectiveStatus(inv);
    const newStatus: InvoiceStatus = current === 'pago' ? 'a_pagar' : 'pago';
    await onInlineUpdate(inv.id, {
      status: newStatus,
      paidAt: newStatus === 'pago' ? new Date().toISOString().slice(0, 10) : undefined,
    });
  };

  return (
    <div className="bg-white rounded-xl shadow-md border border-slate-300 overflow-hidden flex flex-col">
      {/* 1. EXCEL RIBBON / TOOLBAR */}
      <div className="bg-[#107c41] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        {/* Title & App Brand */}
        <div className="flex items-center gap-2">
          <div className="bg-white/20 p-1.5 rounded-lg flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm tracking-wide">PLANILHA FISCAL MULTILOJAS</span>
              <span className="bg-emerald-950/40 text-emerald-200 text-[10px] font-mono px-2 py-0.5 rounded uppercase">
                Excel Mode
              </span>
            </div>
            <p className="text-[10px] text-emerald-100">
              Controle de Notas Fiscais e Boletos com Prevenção de Duplicatas
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={onOpenScanner}
            className="flex items-center gap-1.5 bg-white/15 hover:bg-white/25 active:bg-white/30 text-white text-xs font-semibold px-3 py-1.5 rounded-md transition-all cursor-pointer shadow-xs border border-white/20"
            title="Abrir Leitor de Código de Barras (Câmera ou USB)"
          >
            <QrCode className="w-3.5 h-3.5 text-emerald-200" />
            <span>Leitora de Código</span>
          </button>

          <button
            onClick={onAddInvoice}
            className="flex items-center gap-1.5 bg-emerald-300 hover:bg-emerald-200 text-emerald-950 text-xs font-bold px-3 py-1.5 rounded-md transition-all cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Inserir Nota</span>
          </button>

          <button
            onClick={onOpenImportModal}
            className="flex items-center gap-1.5 bg-white/20 hover:bg-white/30 text-white text-xs font-semibold px-3 py-1.5 rounded-md transition-all cursor-pointer shadow-xs border border-white/25"
            title="Importar dados existentes do Excel (.xlsx, .csv ou copiar e colar)"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
            <span>Importar do Excel</span>
          </button>

          <button
            onClick={onExportPDF}
            className="flex items-center gap-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold px-3 py-1.5 rounded-md transition-all cursor-pointer shadow-xs"
            title="Exportar Relatório PDF Automático"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar PDF</span>
          </button>

          <button
            onClick={onExportCSV}
            className="flex items-center gap-1.5 bg-emerald-900/80 hover:bg-emerald-900 text-white text-xs font-semibold px-2.5 py-1.5 rounded-md transition-all cursor-pointer shadow-xs border border-emerald-600/50"
            title="Exportar Planilha Excel (.CSV)"
          >
            <FileDown className="w-3.5 h-3.5 text-emerald-300" />
            <span>CSV Excel</span>
          </button>
        </div>
      </div>

      {/* 2. EXCEL FORMULA BAR (fx) & SEARCH BAR */}
      <div className="bg-slate-100 border-b border-slate-300 px-3 py-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        {/* Name Box & Formula Bar */}
        <div className="flex items-center gap-1.5 flex-1 bg-white border border-slate-300 rounded-md px-2 py-1 shadow-inner">
          <div className="font-mono text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 select-none">
            {activeCellCoord ? `${activeCellCoord.col}${activeCellCoord.row}` : 'A1'}
          </div>
          <span className="font-serif italic font-bold text-slate-400 text-xs select-none">fx</span>
          <div className="text-xs text-slate-700 truncate font-mono flex-1">
            {activeCellCoord ? activeCellCoord.val : 'Selecione ou edite uma célula com duplo-clique para alterar'}
          </div>
        </div>

        {/* Quick Search */}
        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar NF, fornecedor, boleto..."
            className="w-full text-xs pl-8 pr-7 py-1.5 bg-white border border-slate-300 rounded-md focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Advanced Filters Toggle */}
        <button
          onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md border transition-all cursor-pointer ${
            showAdvancedFilters || invoiceCodeFilter || supplierFilter || minAmount || maxAmount
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Filtros</span>
          {(invoiceCodeFilter || supplierFilter || minAmount || maxAmount) && (
            <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
          )}
        </button>
      </div>

      {/* Advanced Filter Collapse Panel */}
      {showAdvancedFilters && (
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs animate-in slide-in-from-top-2 duration-150">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Número da Nota Fiscal:</label>
            <input
              type="text"
              placeholder="Digite o número da NF"
              value={invoiceCodeFilter}
              onChange={(e) => setInvoiceCodeFilter(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Filtrar por Fornecedor:</label>
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs"
            >
              <option value="">Todos os fornecedores</option>
              {uniqueSuppliers.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Valor Mínimo (R$):</label>
            <input
              type="number"
              placeholder="0.00"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Valor Máximo (R$):</label>
            <input
              type="number"
              placeholder="Sem limite"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded px-2 py-1 text-xs"
            />
          </div>

          <div className="flex items-end gap-2">
            <button
              onClick={() => {
                setSupplierFilter('');
                setInvoiceCodeFilter('');
                setMinAmount('');
                setMaxAmount('');
                setSearchQuery('');
              }}
              className="px-3 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded text-xs font-medium cursor-pointer"
            >
              Limpar Filtros
            </button>
          </div>
        </div>
      )}

      {/* 3. STORE TABS BAR (STYLE: EXCEL SHEET TABS) */}
      <div className="bg-slate-200 border-b border-slate-300 px-3 pt-2 flex items-center gap-1 overflow-x-auto scrollbar-thin">
        <span className="text-[11px] font-bold text-slate-600 px-2 pb-2 uppercase tracking-wider flex items-center gap-1 shrink-0">
          Lojas:
        </span>

        {/* Individual Store Tabs */}
        {stores.map((store) => {
          const isLocked = Boolean(lockedStoreId && lockedStoreId !== store.id);
          const isActive = currentStoreId === store.id;
          return (
            <button
              key={store.id}
              onClick={() => {
                if (isLocked) return;
                onStoreChange(store.id);
              }}
              disabled={isLocked}
              className={`flex items-center gap-2 px-4 py-1.5 text-xs font-bold rounded-t-md transition-all border-t border-x shrink-0 ${
                isActive
                  ? 'bg-white text-emerald-900 border-slate-300 border-b-white -mb-[1px] shadow-xs cursor-pointer'
                  : isLocked
                  ? 'bg-slate-200/60 text-slate-400 border-transparent cursor-not-allowed'
                  : 'bg-slate-300/70 text-slate-700 hover:bg-slate-300 border-transparent hover:text-slate-900 cursor-pointer'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-emerald-600' : 'bg-slate-400'}`}></span>
              <span>{store.name}</span>
            </button>
          );
        })}

        {/* Consolidated Tab */}
        {!lockedStoreId && (
          <button
            onClick={() => onStoreChange('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-t-md transition-all cursor-pointer border-t border-x shrink-0 ${
              currentStoreId === 'all'
                ? 'bg-white text-emerald-900 border-slate-300 border-b-white -mb-[1px] shadow-xs'
                : 'bg-slate-300/70 text-slate-700 hover:bg-slate-300 border-transparent hover:text-slate-900'
            }`}
          >
            <span>Todas as Lojas (Consolidado)</span>
          </button>
        )}
      </div>

      {/* 4. THE EXCEL GRID TABLE */}
      <div className="overflow-x-auto overflow-y-auto max-h-[580px] bg-white relative">
        <table className="w-full border-collapse border border-slate-200 text-xs select-text">
          {/* EXCEL COLUMN HEADERS WITH A, B, C, D... */}
          <thead className="sticky top-0 z-20 bg-slate-100 text-slate-700 select-none shadow-xs">
            {/* Letters Row */}
            <tr className="border-b border-slate-300 text-[10px] text-slate-400 font-mono text-center bg-slate-50">
              <th className="w-10 border-r border-slate-300 py-0.5"></th>
              <th className="w-8 border-r border-slate-300 py-0.5"></th>
              <th className="border-r border-slate-300 py-0.5">A</th>
              <th className="border-r border-slate-300 py-0.5">B</th>
              <th className="border-r border-slate-300 py-0.5">C</th>
              <th className="border-r border-slate-300 py-0.5">D</th>
              <th className="border-r border-slate-300 py-0.5">E</th>
              <th className="border-r border-slate-300 py-0.5">F</th>
              <th className="border-r border-slate-300 py-0.5">G</th>
              <th className="border-r border-slate-300 py-0.5">H</th>
              <th className="border-r border-slate-300 py-0.5">I</th>
              <th className="py-0.5">J</th>
            </tr>

            {/* Named Headers Row */}
            <tr className="border-b-2 border-slate-300 font-bold text-slate-800">
              {/* Row index header */}
              <th className="w-10 bg-slate-200 border-r border-slate-300 text-center py-2 text-slate-600 font-mono">
                #
              </th>
              {/* Select All Checkbox */}
              <th className="w-8 bg-slate-200 border-r border-slate-300 text-center px-1">
                <input
                  type="checkbox"
                  checked={
                    displayedInvoices.length > 0 && selectedIds.size === displayedInvoices.length
                  }
                  onChange={(e) => handleSelectAll(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
              </th>
              {/* Col A: Loja */}
              <th
                onClick={() => handleSort('storeId')}
                className="border-r border-slate-300 px-3 py-2 text-left hover:bg-slate-200 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Loja</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col B: Cód. Nota */}
              <th
                onClick={() => handleSort('invoiceCode')}
                className="border-r border-slate-300 px-3 py-2 text-left hover:bg-slate-200 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Código NF</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col C: Fornecedor */}
              <th
                onClick={() => handleSort('supplierName')}
                className="border-r border-slate-300 px-3 py-2 text-left hover:bg-slate-200 cursor-pointer transition-colors min-w-[160px]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Fornecedor</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col D: Data Entrada */}
              <th
                onClick={() => handleSort('entryDate')}
                className="border-r border-slate-300 px-3 py-2 text-center hover:bg-slate-200 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Data Entrada</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col E: Data Vencimento */}
              <th
                onClick={() => handleSort('dueDate')}
                className="border-r border-slate-300 px-3 py-2 text-center hover:bg-slate-200 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Vencimento</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col F: Valor R$ */}
              <th
                onClick={() => handleSort('amount')}
                className="border-r border-slate-300 px-3 py-2 text-right hover:bg-slate-200 cursor-pointer transition-colors min-w-[110px]"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Valor (R$)</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col G: Valor Pago/Juros */}
              <th className="border-r border-slate-300 px-3 py-2 text-right min-w-[130px]">
                <span>Valor Pago/Juros (R$)</span>
              </th>
              {/* Col H: Código de Barras / Boleto */}
              <th className="border-r border-slate-300 px-3 py-2 text-left min-w-[210px]">
                <span>Código de Barras / Boleto</span>
              </th>
              {/* Col I: Status */}
              <th
                onClick={() => handleSort('status')}
                className="border-r border-slate-300 px-3 py-2 text-center hover:bg-slate-200 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Status</span>
                  <ArrowUpDown className="w-3 h-3 text-slate-400" />
                </div>
              </th>
              {/* Col J: Ações */}
              <th className="px-3 py-2 text-center w-24">
                <span>Ações</span>
              </th>
            </tr>
          </thead>

          {/* TABLE BODY (EXCEL CELLS WITH INLINE EDITING) */}
          <tbody>
            {displayedInvoices.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-12 text-center text-slate-400 bg-slate-50/50">
                  <div className="max-w-sm mx-auto space-y-2">
                    <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="font-semibold text-slate-700 text-sm">Nenhum registro encontrado</p>
                    <p className="text-xs text-slate-500">
                      Cadastre uma nova nota fiscal ou use o leitor de código de barras para começar.
                    </p>
                    <button
                      onClick={onAddInvoice}
                      className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Inserir Primeira Nota
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              displayedInvoices.map((inv, index) => {
                const rowIndex = index + 1;
                const isSelected = selectedIds.has(inv.id);
                const effStatus = getEffectiveStatus(inv);
                const storeObj = stores.find((s) => s.id === inv.storeId);

                // Barcode duplicate test for in-grid warning
                const dupTest = checkDuplicateBarcode(inv.barcode, inv.storeId, invoices, inv.id, stores);

                return (
                  <tr
                    key={inv.id}
                    className={`border-b border-slate-200 group transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/80'
                        : rowIndex % 2 === 0
                        ? 'bg-slate-50/40 hover:bg-slate-100/70'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    {/* Row Number */}
                    <td className="border-r border-slate-200 text-center font-mono text-[11px] text-slate-400 bg-slate-100/50 select-none py-1.5">
                      {rowIndex}
                    </td>

                    {/* Checkbox */}
                    <td className="border-r border-slate-200 text-center px-1">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(inv.id)}
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                    </td>

                    {/* Col A: Loja */}
                    <td
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'A',
                          val: `Loja: ${storeObj?.name || inv.storeId}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-slate-700 font-medium whitespace-nowrap"
                    >
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          storeObj?.badgeBg || 'bg-slate-100'
                        } ${storeObj?.badgeText || 'text-slate-800'}`}
                      >
                        {storeObj?.name || inv.storeId}
                      </span>
                    </td>

                    {/* Col B: Código NF (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'invoiceCode', inv.invoiceCode)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'B',
                          val: `Código da Nota: ${inv.invoiceCode}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 font-mono text-slate-900 font-semibold cursor-pointer"
                      title="Clique duplo para editar"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'invoiceCode' ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={editingCell.value}
                          onChange={(e) =>
                            setEditingCell({ ...editingCell, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="w-full px-1.5 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white"
                        />
                      ) : (
                        <span>{inv.invoiceCode || '-'}</span>
                      )}
                    </td>

                    {/* Col C: Fornecedor (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'supplierName', inv.supplierName)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'C',
                          val: `Fornecedor: ${inv.supplierName}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-slate-800 font-medium cursor-pointer"
                      title="Clique duplo para editar"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'supplierName' ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={editingCell.value}
                          onChange={(e) =>
                            setEditingCell({ ...editingCell, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="w-full px-1.5 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white"
                        />
                      ) : (
                        <span className="truncate block max-w-[200px]" title={inv.supplierName}>
                          {inv.supplierName}
                        </span>
                      )}
                    </td>

                    {/* Col D: Data Entrada (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'entryDate', inv.entryDate)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'D',
                          val: `Data Entrada / Compra: ${formatDateBR(inv.entryDate)}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-center text-slate-600 font-mono cursor-pointer whitespace-nowrap"
                      title="Clique duplo para editar"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'entryDate' ? (
                        <input
                          ref={inlineInputRef}
                          type="date"
                          value={editingCell.value}
                          onChange={(e) =>
                            setEditingCell({ ...editingCell, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="px-1 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white"
                        />
                      ) : (
                        <span>{formatDateBR(inv.entryDate)}</span>
                      )}
                    </td>

                    {/* Col E: Data Vencimento (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'dueDate', inv.dueDate)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'E',
                          val: `Data Vencimento: ${formatDateBR(inv.dueDate)}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-center font-mono cursor-pointer whitespace-nowrap"
                      title="Clique duplo para editar"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'dueDate' ? (
                        <input
                          ref={inlineInputRef}
                          type="date"
                          value={editingCell.value}
                          onChange={(e) =>
                            setEditingCell({ ...editingCell, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="px-1 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white"
                        />
                      ) : (
                        <span
                          className={`font-semibold ${
                            effStatus === 'vencido' ? 'text-red-700' : 'text-slate-800'
                          }`}
                        >
                          {formatDateBR(inv.dueDate)}
                        </span>
                      )}
                    </td>

                    {/* Col F: Valor R$ (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'amount', inv.amount)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'F',
                          val: `Valor: ${formatCurrencyBRL(inv.amount)}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-right font-mono font-bold text-slate-900 cursor-pointer whitespace-nowrap"
                      title="Clique duplo para editar"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'amount' ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={editingCell.value}
                          onChange={(e) =>
                            setEditingCell({ ...editingCell, value: e.target.value })
                          }
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="w-24 px-1.5 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white text-right"
                        />
                      ) : (
                        <span>{formatCurrencyBRL(Number(inv.amount) || 0)}</span>
                      )}
                    </td>

                    {/* Col G: Valor Pago/Juros (Editable) */}
                    <td
                      onDoubleClick={() => startInlineEdit(inv.id, 'paidAmount', inv.paidAmount)}
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'G',
                          val: `Valor Pago/Juros: ${inv.paidAmount !== undefined ? formatCurrencyBRL(inv.paidAmount) : '-'}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 text-right font-mono font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                      title="Clique duplo para informar ou editar o valor pago com juros"
                    >
                      {editingCell?.id === inv.id && editingCell.field === 'paidAmount' ? (
                        <input
                          ref={inlineInputRef}
                          type="text"
                          value={editingCell.value}
                          onChange={(e) => setEditingCell({ ...editingCell, value: e.target.value })}
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineEdit();
                            if (e.key === 'Escape') cancelInlineEdit();
                          }}
                          className="w-24 px-1.5 py-0.5 text-xs border-2 border-emerald-500 rounded bg-white text-right"
                        />
                      ) : (
                        <span>{inv.paidAmount !== undefined ? formatCurrencyBRL(Number(inv.paidAmount) || 0) : '-'}</span>
                      )}
                    </td>

                    {/* Col H: Código de Barras / Boleto */}
                    <td
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'H',
                          val: `Código de Barras: ${inv.barcode}`,
                        })
                      }
                      className="border-r border-slate-200 px-3 py-1.5 font-mono text-[11px] text-slate-600"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate max-w-[190px]" title={inv.barcode}>
                          {formatBarcodeDisplay(inv.barcode)}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {dupTest.isDuplicate && (
                            <span
                              className="bg-red-100 text-red-700 p-0.5 rounded cursor-help"
                              title={`CÓDIGO DUPLICADO: já cadastrado na loja ${dupTest.matchedStoreName}!`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                            </span>
                          )}
                          <button
                            onClick={() => copyToClipboard(inv.barcode)}
                            className="p-1 hover:bg-slate-200 rounded text-slate-400 hover:text-slate-700 transition-colors"
                            title="Copiar código de barras"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </td>

                    {/* Col I: Status (Clickable Toggle) */}
                    <td
                      onClick={() =>
                        setActiveCellCoord({
                          row: rowIndex,
                          col: 'I',
                          val: `Status: ${effStatus.toUpperCase()}`,
                        })
                      }
                      className="border-r border-slate-200 px-2 py-1.5 text-center whitespace-nowrap"
                    >
                      <button
                        onClick={() => handleTogglePaid(inv)}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold transition-all cursor-pointer ${
                          effStatus === 'pago'
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : effStatus === 'vencido'
                            ? 'bg-red-100 text-red-800 hover:bg-red-200'
                            : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                        }`}
                        title="Clique para alternar status de pagamento"
                      >
                        {effStatus === 'pago' && <CheckCircle2 className="w-3 h-3" />}
                        {effStatus === 'a_pagar' && <Clock className="w-3 h-3" />}
                        {effStatus === 'vencido' && <AlertTriangle className="w-3 h-3" />}
                        <span>
                          {effStatus === 'pago'
                            ? 'PAGO'
                            : effStatus === 'vencido'
                            ? 'VENCIDO'
                            : 'A PAGAR'}
                        </span>
                      </button>
                    </td>

                    {/* Col J: Ações */}
                    <td className="px-2 py-1 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => onEditInvoice(inv)}
                          className="p-1 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded transition-colors"
                          title="Editar dados completos"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                `Deseja realmente excluir a NF #${inv.invoiceCode} do fornecedor ${inv.supplierName}?`
                              )
                            ) {
                              onDeleteInvoice(inv.id);
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                          title="Excluir nota fiscal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 5. EXCEL STATUS BAR (FOOTER) */}
      <div className="bg-slate-100 border-t border-slate-300 px-4 py-1.5 flex flex-wrap items-center justify-between text-xs text-slate-600 font-mono select-none">
        <div className="flex items-center gap-4">
          <span className="font-semibold text-emerald-800">
            PRONTO
          </span>
          <span>
            {statusBarStats.isFilteredBySelection
              ? `${statusBarStats.count} selecionados de ${displayedInvoices.length}`
              : `Total de Registros: ${statusBarStats.count}`}
          </span>
        </div>

        <div className="flex items-center gap-5 text-slate-700">
          <div>
            <span className="text-slate-400 mr-1.5">MÉDIA:</span>
            <span className="font-bold">{formatCurrencyBRL(statusBarStats.avg)}</span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">CONTAGEM:</span>
            <span className="font-bold">{statusBarStats.count}</span>
          </div>
          <div className="bg-emerald-50 text-emerald-900 border border-emerald-300 px-2.5 py-0.5 rounded font-bold">
            <span className="text-emerald-700 mr-1.5">SOMA:</span>
            <span>{formatCurrencyBRL(statusBarStats.sum)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  QrCode,
  AlertOctagon,
  AlertTriangle,
  Check,
  Building2,
  Calendar,
  DollarSign,
  FileText,
  Barcode as BarcodeIcon,
} from 'lucide-react';
import { Invoice, StoreId, StoreInfo, InvoiceStatus } from '../types';
import { checkDuplicateBarcode, normalizeBarcode } from '../utils/barcode';
import { getTodayISODate, formatCurrencyBRL, formatDateBR } from '../utils/formatters';

interface InvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (invoiceData: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, id?: string) => Promise<void>;
  invoiceToEdit?: Invoice | null;
  defaultStoreId: StoreId;
  stores: StoreInfo[];
  allInvoices: Invoice[];
  onOpenBarcodeScanner: () => void;
  scannedCodeBuffer?: {
    code: string;
    extra?: { detectedInvoiceCode?: string; detectedAmount?: number; detectedDueDate?: string };
  } | null;
  onClearScannedBuffer: () => void;
}

export const InvoiceModal: React.FC<InvoiceModalProps> = ({
  isOpen,
  onClose,
  onSave,
  invoiceToEdit,
  defaultStoreId,
  stores,
  allInvoices,
  onOpenBarcodeScanner,
  scannedCodeBuffer,
  onClearScannedBuffer,
}) => {
  const [storeId, setStoreId] = useState<StoreId>(defaultStoreId);
  const [invoiceCode, setInvoiceCode] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [entryDate, setEntryDate] = useState(getTodayISODate());
  const [dueDate, setDueDate] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [paidAmountStr, setPaidAmountStr] = useState('');
  const [barcode, setBarcode] = useState('');
  const [status, setStatus] = useState<InvoiceStatus>('a_pagar');
  const [paidAt, setPaidAt] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [allowDuplicateBypass, setAllowDuplicateBypass] = useState(false);

  // Initialize form on open/edit
  useEffect(() => {
    if (invoiceToEdit) {
      setStoreId(invoiceToEdit.storeId);
      setInvoiceCode(invoiceToEdit.invoiceCode || '');
      setSupplierName(invoiceToEdit.supplierName || '');
      setEntryDate(invoiceToEdit.entryDate || getTodayISODate());
      setDueDate(invoiceToEdit.dueDate || '');
      setAmountStr(invoiceToEdit.amount ? String(invoiceToEdit.amount) : '');
      setPaidAmountStr(invoiceToEdit.paidAmount !== undefined ? String(invoiceToEdit.paidAmount) : '');
      setBarcode(invoiceToEdit.barcode || '');
      setStatus(invoiceToEdit.status || 'a_pagar');
      setPaidAt(invoiceToEdit.paidAt || '');
      setNotes(invoiceToEdit.notes || '');
      setAllowDuplicateBypass(false);
    } else {
      setStoreId(defaultStoreId);
      setInvoiceCode('');
      setSupplierName('');
      setEntryDate(getTodayISODate());
      setDueDate('');
      setAmountStr('');
      setPaidAmountStr('');
      setBarcode('');
      setStatus('a_pagar');
      setPaidAt('');
      setNotes('');
      setAllowDuplicateBypass(false);
    }
  }, [invoiceToEdit, defaultStoreId, isOpen]);

  // Handle scanned code passed from BarcodeScannerModal
  useEffect(() => {
    if (scannedCodeBuffer && isOpen) {
      setBarcode(scannedCodeBuffer.code);
      if (scannedCodeBuffer.extra?.detectedInvoiceCode && !invoiceCode) {
        setInvoiceCode(scannedCodeBuffer.extra.detectedInvoiceCode);
      }
      if (scannedCodeBuffer.extra?.detectedAmount && !amountStr) {
        setAmountStr(String(scannedCodeBuffer.extra.detectedAmount));
      }
      if (scannedCodeBuffer.extra?.detectedDueDate && !dueDate) {
        setDueDate(scannedCodeBuffer.extra.detectedDueDate);
      }
      onClearScannedBuffer();
    }
  }, [scannedCodeBuffer, isOpen]);

  // Real-time duplicate check based on barcode
  const duplicateCheck = useMemo(() => {
    return checkDuplicateBarcode(barcode, storeId, allInvoices, invoiceToEdit?.id, stores);
  }, [barcode, storeId, allInvoices, invoiceToEdit, stores]);

  // Auto-suggest list of known suppliers
  const knownSuppliers = useMemo(() => {
    const set = new Set<string>();
    allInvoices.forEach((inv) => {
      if (inv.supplierName) set.add(inv.supplierName.trim());
    });
    return Array.from(set).sort();
  }, [allInvoices]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!invoiceCode.trim()) {
      alert('Informe o código / número da nota fiscal.');
      return;
    }
    if (!supplierName.trim()) {
      alert('Informe o nome do fornecedor.');
      return;
    }
    if (!entryDate) {
      alert('Informe a data de entrada da nota.');
      return;
    }
    if (!dueDate) {
      alert('Informe a data de vencimento da nota.');
      return;
    }

    const numAmount = parseFloat(amountStr.replace(',', '.'));
    if (isNaN(numAmount) || numAmount < 0) {
      alert('Informe um valor válido para a nota.');
      return;
    }

    const numPaidAmount = paidAmountStr.trim() ? parseFloat(paidAmountStr.replace(',', '.')) : undefined;
    if (numPaidAmount !== undefined && (isNaN(numPaidAmount) || numPaidAmount < 0)) {
      alert('Informe um valor pago/juros válido.');
      return;
    }

    if (!barcode.trim()) {
      alert('Informe ou escaneie o código de barras / boleto de pagamento.');
      return;
    }

    // Duplicate check enforcement
    if (duplicateCheck.isDuplicate && duplicateCheck.matchType === 'same_store' && !allowDuplicateBypass) {
      alert(
        'ATENÇÃO: Este código de barras já existe nesta loja! Para evitar pagamento dobrado, confirme a caixa de liberação antes de salvar.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        storeId,
        invoiceCode: invoiceCode.trim(),
        supplierName: supplierName.trim(),
        entryDate,
        dueDate,
        amount: numAmount,
        paidAmount: numPaidAmount,
        barcode: normalizeBarcode(barcode),
        status,
        notes: notes.trim(),
      };

      if (status === 'pago') {
        payload.paidAt = paidAt || getTodayISODate();
      }

      await onSave(payload, invoiceToEdit?.id);
      onClose();
    } catch (err: unknown) {
      console.error('Falha ao salvar nota fiscal:', err);
      const errMsg = err instanceof Error ? err.message : String(err);
      alert(`Não foi possível salvar a nota fiscal: ${errMsg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-200 my-8 animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="bg-linear-to-r from-emerald-800 to-teal-900 text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/10 rounded-lg">
              <FileText className="w-5 h-5 text-emerald-300" />
            </div>
            <div>
              <h3 className="font-bold text-lg leading-tight">
                {invoiceToEdit ? 'Editar Nota Fiscal' : 'Cadastrar Nova Nota Fiscal'}
              </h3>
              <p className="text-xs text-emerald-200">
                Preencha os dados da compra e confira o código de barras para evitar pagamento dobrado
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-emerald-200 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* CRITICAL DUPLICATE WARNING BANNER */}
          {duplicateCheck.isDuplicate && (
            <div
              className={`p-4 rounded-xl border-2 flex items-start gap-3.5 transition-all ${
                duplicateCheck.matchType === 'same_store'
                  ? 'bg-red-50 border-red-500 text-red-950 shadow-md'
                  : 'bg-amber-50 border-amber-500 text-amber-950 shadow-sm'
              }`}
            >
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  duplicateCheck.matchType === 'same_store' ? 'bg-red-600 text-white' : 'bg-amber-500 text-white'
                }`}
              >
                {duplicateCheck.matchType === 'same_store' ? (
                  <AlertOctagon className="w-6 h-6 animate-pulse" />
                ) : (
                  <AlertTriangle className="w-6 h-6" />
                )}
              </div>
              <div className="flex-1 text-xs space-y-1.5">
                <div className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                  <span>
                    {duplicateCheck.matchType === 'same_store'
                      ? '⚠️ ALERTA CRÍTICO: RISCO DE PAGAMENTO DOBRADO!'
                      : '⚠️ ATENÇÃO: CÓDIGO ENCONTRADO EM OUTRA LOJA'}
                  </span>
                </div>
                <p className="leading-relaxed">
                  {duplicateCheck.matchType === 'same_store' ? (
                    <>
                      Este <strong>código de barras de pagamento</strong> já foi cadastrado anteriormente nesta mesma loja (
                      <span className="font-bold underline">{duplicateCheck.matchedStoreName}</span>).
                    </>
                  ) : (
                    <>
                      Este mesmo código de barras já foi cadastrado na loja{' '}
                      <strong>{duplicateCheck.matchedStoreName}</strong>.
                    </>
                  )}
                </p>
                {duplicateCheck.matchedInvoice && (
                  <div className="bg-white/80 p-2.5 rounded-lg border border-red-200 text-[11px] grid grid-cols-2 gap-2 text-slate-800">
                    <div>
                      <span className="text-slate-500">Nota Existente:</span> #{duplicateCheck.matchedInvoice.invoiceCode}
                    </div>
                    <div>
                      <span className="text-slate-500">Fornecedor:</span> {duplicateCheck.matchedInvoice.supplierName}
                    </div>
                    <div>
                      <span className="text-slate-500">Valor:</span>{' '}
                      <span className="font-semibold">{formatCurrencyBRL(duplicateCheck.matchedInvoice.amount)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Status:</span>{' '}
                      <span
                        className={`font-bold px-1.5 py-0.5 rounded ${
                          duplicateCheck.matchedInvoice.status === 'pago'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {duplicateCheck.matchedInvoice.status.toUpperCase()}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Vencimento:</span>{' '}
                      {formatDateBR(duplicateCheck.matchedInvoice.dueDate)}
                    </div>
                  </div>
                )}
                {duplicateCheck.matchType === 'same_store' && (
                  <label className="flex items-center gap-2 pt-1 font-semibold text-red-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDuplicateBypass}
                      onChange={(e) => setAllowDuplicateBypass(e.target.checked)}
                      className="w-4 h-4 text-red-600 rounded border-red-300 focus:ring-red-500"
                    />
                    Estou ciente e confirmo que não se trata de duplicidade acidental
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Store Selection & Status */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                Loja da Compra (Destino) *
              </label>
              <select
                value={storeId}
                onChange={(e) => setStoreId(e.target.value as StoreId)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white font-medium"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.description})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Status de Pagamento *</label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatus('a_pagar')}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg border text-center transition-all ${
                    status === 'a_pagar'
                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  A Pagar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatus('pago');
                    if (!paidAt) setPaidAt(getTodayISODate());
                  }}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg border text-center transition-all ${
                    status === 'pago'
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Pago
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('vencido')}
                  className={`py-2 px-2 text-xs font-semibold rounded-lg border text-center transition-all ${
                    status === 'vencido'
                      ? 'bg-red-600 text-white border-red-700 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Vencido
                </button>
              </div>
            </div>
          </div>

          {/* Barcode & Scanner button */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <BarcodeIcon className="w-3.5 h-3.5 text-emerald-700" />
                Código de Barras / Linha Digitável do Boleto *
              </label>
              <button
                type="button"
                onClick={onOpenBarcodeScanner}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                Abrir Leitora de Código
              </button>
            </div>
            <div className="relative">
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Ex: 34191.79001 01043.510047 91020.150008 1 900000015000 ou 44 dígitos"
                className={`w-full px-3.5 py-2.5 text-sm font-mono border rounded-lg focus:outline-hidden focus:ring-2 ${
                  duplicateCheck.isDuplicate
                    ? duplicateCheck.matchType === 'same_store'
                      ? 'border-red-500 bg-red-50/30 focus:ring-red-400'
                      : 'border-amber-500 bg-amber-50/30 focus:ring-amber-400'
                    : 'border-slate-300 focus:ring-emerald-500 bg-white'
                }`}
              />
              {barcode && (
                <span className="absolute right-3 top-2.5 text-[11px] font-mono text-slate-400">
                  {normalizeBarcode(barcode).length} dígitos
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              Usado para validação instantânea de duplicidade e evitar pagamento dobrado do boleto.
            </p>
          </div>

          {/* Invoice Code & Supplier Name */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Número / Código da Nota Fiscal *
              </label>
              <input
                type="text"
                value={invoiceCode}
                onChange={(e) => setInvoiceCode(e.target.value)}
                placeholder="Ex: 0014892 ou NF-e 892"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nome do Fornecedor *
              </label>
              <input
                type="text"
                list="suppliers-list"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Ex: Ambev, Nestlé, Atacadão..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                required
              />
              <datalist id="suppliers-list">
                {knownSuppliers.map((sup) => (
                  <option key={sup} value={sup} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Dates & Amount */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Data de Entrada (Compra) *
              </label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                required
              />
              <span className="text-[10px] text-slate-500">Mês da compra realizada</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-red-600" />
                Data de Vencimento *
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 font-medium"
                required
              />
              <span className="text-[10px] text-slate-500">Mês do fluxo de caixa</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
                Valor da Nota (R$) *
              </label>
              <input
                type="text"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="Ex: 1450.50"
                className="w-full px-3 py-2 text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                required
              />
              <span className="text-[10px] text-slate-500">Ex: 1250.00 ou 1250,00</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
                Valor Pago/Juros (R$)
              </label>
              <input
                type="text"
                value={paidAmountStr}
                onChange={(e) => setPaidAmountStr(e.target.value)}
                placeholder="Opcional"
                className="w-full px-3 py-2 text-sm font-semibold text-slate-900 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              />
              <span className="text-[10px] text-slate-500">Valor liquidado, incluindo juros</span>
            </div>
          </div>

          {/* Conditional Paid Date */}
          {status === 'pago' && (
            <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-emerald-900">Data em que o pagamento foi realizado:</p>
                <p className="text-[11px] text-emerald-700">Comprovante liquidado</p>
              </div>
              <input
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                className="px-3 py-1.5 text-xs border border-emerald-300 rounded-md bg-white font-medium"
              />
            </div>
          )}

          {/* Notes / Category */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Observações / Detalhes (Opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Mercadoria recebida com avaria de 2 cx, boleto prorrogado, etc."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>

          {/* Modal Footer */}
          <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg shadow-sm flex items-center gap-2 transition-all cursor-pointer"
            >
              <Check className="w-4 h-4" />
              {isSubmitting ? 'Salvando...' : invoiceToEdit ? 'Atualizar Nota' : 'Salvar Nota Fiscal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

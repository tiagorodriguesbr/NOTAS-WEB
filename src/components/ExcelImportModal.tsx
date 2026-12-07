import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Upload,
  ClipboardPaste,
  X,
  AlertTriangle,
  CheckCircle,
  FileCheck,
  Building2,
  HelpCircle,
} from 'lucide-react';
import { Invoice, StoreId, StoreInfo, InvoiceStatus } from '../types';
import { normalizeBarcode, checkDuplicateBarcode } from '../utils/barcode';
import { formatCurrencyBRL, formatDateBR, getTodayISODate } from '../utils/formatters';

interface ExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (invoicesToImport: Omit<Invoice, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[]) => Promise<void>;
  defaultStoreId: StoreId;
  stores: StoreInfo[];
  existingInvoices: Invoice[];
}

interface ParsedRow {
  storeId: StoreId;
  invoiceCode: string;
  supplierName: string;
  entryDate: string;
  dueDate: string;
  amount: number;
  barcode: string;
  status: InvoiceStatus;
  notes?: string;
  isDuplicate: boolean;
  duplicateInfo?: string;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  isOpen,
  onClose,
  onImport,
  defaultStoreId,
  stores,
  existingInvoices,
}) => {
  const [activeTab, setActiveTab] = useState<'upload' | 'paste'>('upload');
  const [selectedTargetStore, setSelectedTargetStore] = useState<StoreId>(defaultStoreId);
  const [pastedText, setPastedText] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedTargetStore(defaultStoreId);
    }
  }, [isOpen, defaultStoreId]);

  // Helper to parse date string into YYYY-MM-DD
  const parseDateToISO = (val: unknown): string => {
    if (!val) return getTodayISODate();
    if (val instanceof Date && !isNaN(val.getTime())) {
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const str = String(val).trim();
    // Check DD/MM/YYYY
    if (str.includes('/')) {
      const parts = str.split('/');
      if (parts.length === 3) {
        const d = parts[0].padStart(2, '0');
        const m = parts[1].padStart(2, '0');
        let y = parts[2];
        if (y.length === 2) y = `20${y}`;
        return `${y}-${m}-${d}`;
      }
    }
    // Check YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return str;
    }
    // Excel numeric date (serial number)
    const num = Number(val);
    if (!isNaN(num) && num > 20000 && num < 60000) {
      const date = new Date((num - 25569) * 86400 * 1000);
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return getTodayISODate();
  };

  // Helper to parse amount
  const parseAmountNum = (val: unknown): number => {
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    if (!val) return 0;
    let str = String(val).replace(/R\$/g, '').trim();
    // Check Brazilian format: 1.250,50
    if (str.includes(',') && str.includes('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else if (str.includes(',')) {
      str = str.replace(',', '.');
    }
    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  };

  // Map store string to valid StoreId dynamically
  const detectStoreId = (raw: unknown): StoreId => {
    if (!raw) return selectedTargetStore;
    const s = String(raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const dynamicMatch = stores.find(
      (st) =>
        s === st.id.toLowerCase() ||
        s === st.tag.toLowerCase() ||
        st.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(s) ||
        s.includes(st.id.toLowerCase()) ||
        s.includes(st.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^loja\s+/i, ''))
    );
    if (dynamicMatch) return dynamicMatch.id;
    if (s.includes('bota') || s.includes('btf')) return 'botafogo';
    if (s.includes('boul') || s.includes('blv')) return 'boulevard';
    if (s.includes('amer') || s.includes('ame') || s.includes('barra')) return 'americas';
    if (s.includes('urca') || s.includes('urc')) return 'urca';
    return selectedTargetStore;
  };

  // Process raw array of objects / matrix from Excel or paste
  const processRawData = (rows: Record<string, unknown>[]) => {
    if (!rows || rows.length === 0) {
      alert('Nenhuma linha de dados encontrada no arquivo.');
      return;
    }

    const result: ParsedRow[] = [];
    const seenBarcodesInBatch = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      // Normalize object keys to lowercase to make column matching smart
      const normalizedKeys: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        normalizedKeys[k.toLowerCase().trim()] = v;
      }

      // 1. Store
      const storeVal =
        normalizedKeys['loja'] ||
        normalizedKeys['unidade'] ||
        normalizedKeys['filial'] ||
        normalizedKeys['store'];
      const rowStoreId = detectStoreId(storeVal);

      // 2. Invoice Code
      const codeVal =
        normalizedKeys['codigo da nota'] ||
        normalizedKeys['código da nota'] ||
        normalizedKeys['numero da nota'] ||
        normalizedKeys['número da nota'] ||
        normalizedKeys['numero'] ||
        normalizedKeys['código'] ||
        normalizedKeys['codigo'] ||
        normalizedKeys['nf'] ||
        normalizedKeys['nota'] ||
        `NF-${i + 1}`;

      // 3. Supplier Name
      const supplierVal =
        normalizedKeys['fornecedor'] ||
        normalizedKeys['nome do fornecedor'] ||
        normalizedKeys['razao social'] ||
        normalizedKeys['razão social'] ||
        normalizedKeys['empresa'] ||
        'Fornecedor Diverso';

      // 4. Entry Date (Compra)
      const entryVal =
        normalizedKeys['data de entrada'] ||
        normalizedKeys['entrada'] ||
        normalizedKeys['compra'] ||
        normalizedKeys['data entrada'] ||
        normalizedKeys['data compra'] ||
        getTodayISODate();

      // 5. Due Date (Vencimento)
      const dueVal =
        normalizedKeys['data de vencimento'] ||
        normalizedKeys['vencimento'] ||
        normalizedKeys['data vencimento'] ||
        normalizedKeys['vcto'] ||
        entryVal;

      // 6. Amount
      const amountVal =
        normalizedKeys['valor'] ||
        normalizedKeys['valor (r$)'] ||
        normalizedKeys['valor da nota'] ||
        normalizedKeys['total'] ||
        0;

      // 7. Barcode
      const barcodeVal =
        normalizedKeys['codigo de barras'] ||
        normalizedKeys['código de barras'] ||
        normalizedKeys['codigo de barras / boleto'] ||
        normalizedKeys['código de barras / boleto'] ||
        normalizedKeys['boleto'] ||
        normalizedKeys['linha digitavel'] ||
        normalizedKeys['linha digitável'] ||
        normalizedKeys['barcode'] ||
        `SEM_CODIGO_${Date.now()}_${i}`;

      // 8. Status
      const statusRaw = String(
        normalizedKeys['status'] ||
        normalizedKeys['situacao'] ||
        normalizedKeys['situação'] ||
        'a_pagar'
      ).toLowerCase();
      let status: InvoiceStatus = 'a_pagar';
      if (statusRaw.includes('pago') || statusRaw.includes('liq')) status = 'pago';
      else if (statusRaw.includes('venc')) status = 'vencido';

      // 9. Notes
      const notesVal = String(
        normalizedKeys['observacoes'] ||
        normalizedKeys['observações'] ||
        normalizedKeys['obs'] ||
        ''
      );

      const cleanBarcode = normalizeBarcode(String(barcodeVal));

      // Duplicate Check
      let isDup = false;
      let dupMsg = '';

      if (cleanBarcode && !cleanBarcode.startsWith('SEM_CODIGO')) {
        // Check in existing DB
        const match = checkDuplicateBarcode(cleanBarcode, rowStoreId, existingInvoices, undefined, stores);
        if (match.isDuplicate) {
          isDup = true;
          dupMsg = `Já cadastrado na Loja ${match.matchedStoreName} (NF: ${match.matchedInvoice?.invoiceCode})`;
        } else if (seenBarcodesInBatch.has(cleanBarcode)) {
          isDup = true;
          dupMsg = 'Código repetido neste mesmo arquivo Excel!';
        }
        seenBarcodesInBatch.add(cleanBarcode);
      }

      result.push({
        storeId: rowStoreId,
        invoiceCode: String(codeVal).trim(),
        supplierName: String(supplierVal).trim(),
        entryDate: parseDateToISO(entryVal),
        dueDate: parseDateToISO(dueVal),
        amount: parseAmountNum(amountVal),
        barcode: cleanBarcode || String(barcodeVal),
        status,
        notes: notesVal.trim(),
        isDuplicate: isDup,
        duplicateInfo: dupMsg,
      });
    }

    setParsedRows(result);
  };

  // Handle File Upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
        processRawData(data);
      } catch (err) {
        console.error(err);
        alert('Erro ao processar arquivo Excel. Certifique-se de que é um arquivo .xlsx, .xls ou .csv válido.');
      } finally {
        setIsProcessing(false);
      }
    };

    reader.readAsBinaryString(file);
  };

  // Handle Paste from Excel
  const handleParsePastedText = () => {
    if (!pastedText.trim()) {
      alert('Cole os dados copiados da sua planilha do Excel.');
      return;
    }

    try {
      const lines = pastedText.trim().split(/\r?\n/);
      if (lines.length === 0) return;

      // First line might be headers
      const headers = lines[0].split('\t').map((h) => h.trim());
      const dataRows: Record<string, unknown>[] = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split('\t');
        if (cols.length === 0 || (cols.length === 1 && !cols[0].trim())) continue;
        const rowObj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          rowObj[h] = cols[idx] !== undefined ? cols[idx].trim() : '';
        });
        dataRows.push(rowObj);
      }

      // If no headers matched, parse columns by index
      if (dataRows.length === 0 && lines.length > 0) {
        lines.forEach((l) => {
          const cols = l.split('\t');
          if (cols.length >= 3) {
            dataRows.push({
              'codigo da nota': cols[0] || '',
              fornecedor: cols[1] || '',
              valor: cols[2] || '',
              vencimento: cols[3] || '',
              barcode: cols[4] || '',
            });
          }
        });
      }

      processRawData(dataRows);
    } catch (err) {
      console.error(err);
      alert('Erro ao interpretar os dados colados. Tente colar novamente com as colunas separadas por tabulação.');
    }
  };

  // Confirm Import
  const handleConfirmImport = async () => {
    if (parsedRows.length === 0) return;

    setIsProcessing(true);
    setImportStatus('Importando dados...');

    try {
      const toImport = parsedRows.map((r) => ({
        storeId: r.storeId,
        invoiceCode: r.invoiceCode,
        supplierName: r.supplierName,
        entryDate: r.entryDate,
        dueDate: r.dueDate,
        amount: r.amount,
        barcode: r.barcode,
        status: r.status,
        notes: r.notes || undefined,
      }));

      await onImport(toImport);
      alert(`Sucesso! ${toImport.length} notas fiscais importadas para a planilha.`);
      onClose();
    } catch (err) {
      console.error(err);
      alert('Erro ao salvar as notas importadas.');
    } finally {
      setIsProcessing(false);
      setImportStatus(null);
    }
  };

  if (!isOpen) return null;

  const totalAmountParsed = parsedRows.reduce((acc, curr) => acc + curr.amount, 0);
  const duplicateCount = parsedRows.filter((r) => r.isDuplicate).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full overflow-hidden border border-slate-200 my-8 animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-[#107c41] text-white px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-lg">
              <FileSpreadsheet className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-lg leading-tight">Importar Dados do Excel</h3>
              <p className="text-xs text-emerald-100">
                Importe seu arquivo .xlsx, .xls ou .csv existente ou cole direto da planilha
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-emerald-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switch & Store choice */}
        <div className="bg-slate-50 border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('upload')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'upload'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Enviar Arquivo (.xlsx / .csv)
            </button>
            <button
              onClick={() => setActiveTab('paste')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'paste'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Copiar & Colar Células
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Building2 className="w-4 h-4 text-emerald-700" />
            <span className="font-medium text-slate-700">Loja Padrão:</span>
            <select
              value={selectedTargetStore}
              onChange={(e) => setSelectedTargetStore(e.target.value as StoreId)}
              className="bg-white border border-slate-300 rounded px-2.5 py-1 text-xs font-semibold text-slate-800"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {parsedRows.length === 0 ? (
            activeTab === 'upload' ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-emerald-400/80 bg-emerald-50/30 hover:bg-emerald-50/60 rounded-xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3"
              >
                <div className="p-3 bg-emerald-100 text-emerald-700 rounded-full">
                  <Upload className="w-8 h-8" />
                </div>
                <div>
                  <p className="font-bold text-sm text-slate-800">
                    Clique para selecionar seu arquivo Excel (.xlsx, .xls) ou CSV
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Detecta automaticamente colunas como Código NF, Fornecedor, Entrada, Vencimento, Valor e Código de Barras
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <label className="block text-xs font-bold text-slate-700">
                  Selecione as linhas na sua planilha do Excel, aperte Ctrl+C e cole aqui (Ctrl+V):
                </label>
                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Exemplo colado:&#10;NF&#9;Fornecedor&#9;Entrada&#9;Vencimento&#9;Valor&#9;Boleto&#10;10482&#9;Ambev Brasil&#9;05/10/2026&#9;25/10/2026&#9;4850,00&#9;23793...&#10;..."
                  rows={8}
                  className="w-full p-3 font-mono text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 bg-slate-50"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleParsePastedText}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    Processar Linhas Coladas
                  </button>
                </div>
              </div>
            )
          ) : (
            /* PREVIEW OF PARSED ROWS */
            <div className="space-y-3">
              {/* Summary Stats */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  <FileCheck className="w-5 h-5 text-emerald-700" />
                  <div>
                    <span className="font-bold text-emerald-950 text-sm">
                      {parsedRows.length} notas fiscais identificadas
                    </span>
                    <p className="text-emerald-800 text-[11px]">
                      Valor Total: <strong>{formatCurrencyBRL(totalAmountParsed)}</strong>
                    </p>
                  </div>
                </div>

                {duplicateCount > 0 && (
                  <div className="bg-red-100 border border-red-300 text-red-800 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                    <span>{duplicateCount} duplicata(s) de código de barras detectada(s)!</span>
                  </div>
                )}

                <button
                  onClick={() => setParsedRows([])}
                  className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
                >
                  Carregar outro arquivo
                </button>
              </div>

              {/* Table preview */}
              <div className="border border-slate-300 rounded-lg overflow-x-auto max-h-60">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 border-b border-slate-300">
                    <tr>
                      <th className="p-2 border-r">#</th>
                      <th className="p-2 border-r">Loja</th>
                      <th className="p-2 border-r">Cód. NF</th>
                      <th className="p-2 border-r">Fornecedor</th>
                      <th className="p-2 border-r">Entrada</th>
                      <th className="p-2 border-r">Vencimento</th>
                      <th className="p-2 border-r text-right">Valor</th>
                      <th className="p-2 border-r">Boleto / Barra</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedRows.slice(0, 50).map((row, idx) => {
                      const storeName = stores.find((s) => s.id === row.storeId)?.tag || row.storeId;
                      return (
                        <tr
                          key={idx}
                          className={`border-b border-slate-200 ${
                            row.isDuplicate ? 'bg-red-50/80 text-red-950' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="p-2 border-r font-mono text-[10px] text-slate-400">{idx + 1}</td>
                          <td className="p-2 border-r font-bold">{storeName}</td>
                          <td className="p-2 border-r font-mono">{row.invoiceCode}</td>
                          <td className="p-2 border-r font-medium truncate max-w-[150px]">
                            {row.supplierName}
                          </td>
                          <td className="p-2 border-r text-center">{formatDateBR(row.entryDate)}</td>
                          <td className="p-2 border-r text-center">{formatDateBR(row.dueDate)}</td>
                          <td className="p-2 border-r text-right font-mono font-bold">
                            {formatCurrencyBRL(row.amount)}
                          </td>
                          <td className="p-2 border-r font-mono text-[10px] truncate max-w-[180px]">
                            {row.barcode}
                            {row.isDuplicate && (
                              <span
                                className="ml-1 text-red-600 font-bold cursor-help"
                                title={row.duplicateInfo}
                              >
                                [DUPLICADO]
                              </span>
                            )}
                          </td>
                          <td className="p-2 font-bold uppercase text-[10px]">
                            <span
                              className={`px-1.5 py-0.5 rounded ${
                                row.status === 'pago'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {parsedRows.length > 50 && (
                <p className="text-[11px] text-slate-500 text-center">
                  Exibindo as primeiras 50 linhas de {parsedRows.length} notas no total.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="bg-slate-100 border-t border-slate-200 px-6 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          {parsedRows.length > 0 && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleConfirmImport}
              className="px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-2 cursor-pointer transition-all"
            >
              <CheckCircle className="w-4 h-4" />
              <span>
                {isProcessing
                  ? importStatus || 'Importando...'
                  : `Confirmar e Inserir ${parsedRows.length} Notas`}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

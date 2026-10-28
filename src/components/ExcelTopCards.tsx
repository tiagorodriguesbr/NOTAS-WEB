import React from 'react';
import {
  Calendar,
  DollarSign,
  Clock,
  CheckCircle2,
  AlertCircle,
  ArrowRightLeft,
  Filter,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
} from 'lucide-react';
import { Invoice, InvoiceStatus, MonthFilterMode } from '../types';
import { formatCurrencyBRL, getMonthYearLabel, getEffectiveStatus } from '../utils/formatters';

interface ExcelTopCardsProps {
  invoices: Invoice[];
  selectedMonth: string; // YYYY-MM
  onMonthChange: (month: string) => void;
  monthFilterMode: MonthFilterMode;
  onFilterModeChange: (mode: MonthFilterMode) => void;
  statusFilter: InvoiceStatus | 'all';
  onStatusFilterChange: (status: InvoiceStatus | 'all') => void;
  availableMonths: string[];
}

export const ExcelTopCards: React.FC<ExcelTopCardsProps> = ({
  invoices,
  selectedMonth,
  onMonthChange,
  monthFilterMode,
  onFilterModeChange,
  statusFilter,
  onStatusFilterChange,
  availableMonths,
}) => {
  // Filter invoices strictly according to the active mode and selected month
  const monthInvoices = invoices.filter((inv) => {
    const targetDate = monthFilterMode === 'entry' ? inv.entryDate : inv.dueDate;
    return targetDate && targetDate.startsWith(selectedMonth);
  });

  // Calculate stats
  const totalAmount = monthInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const totalCount = monthInvoices.length;

  const pendingInvoices = monthInvoices.filter((i) => getEffectiveStatus(i) === 'a_pagar');
  const pendingAmount = pendingInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  const overdueInvoices = monthInvoices.filter((i) => getEffectiveStatus(i) === 'vencido');
  const overdueAmount = overdueInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  const paidInvoices = monthInvoices.filter((i) => getEffectiveStatus(i) === 'pago');
  const paidAmount = paidInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  // Cross-month insights
  // If mode is 'due': how many were bought in previous months?
  const boughtInPreviousMonths = monthInvoices.filter((inv) => {
    if (!inv.entryDate) return false;
    const entryMonth = inv.entryDate.slice(0, 7);
    return entryMonth < selectedMonth;
  });
  const boughtInPreviousAmount = boughtInPreviousMonths.reduce(
    (acc, curr) => acc + (Number(curr.amount) || 0),
    0
  );

  // If mode is 'entry': how many are due in subsequent months?
  const dueInFutureMonths = monthInvoices.filter((inv) => {
    if (!inv.dueDate) return false;
    const dueMonth = inv.dueDate.slice(0, 7);
    return dueMonth > selectedMonth;
  });
  const dueInFutureAmount = dueInFutureMonths.reduce(
    (acc, curr) => acc + (Number(curr.amount) || 0),
    0
  );

  // Handle month prev/next
  const handlePrevMonth = () => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const date = new Date(year, month - 2, 1);
    const newY = date.getFullYear();
    const newM = String(date.getMonth() + 1).padStart(2, '0');
    onMonthChange(`${newY}-${newM}`);
  };

  const handleNextMonth = () => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const date = new Date(year, month, 1);
    const newY = date.getFullYear();
    const newM = String(date.getMonth() + 1).padStart(2, '0');
    onMonthChange(`${newY}-${newM}`);
  };

  return (
    <div className="bg-white rounded-xl shadow-xs border border-slate-200/90 p-4 space-y-3.5">
      {/* Top Bar: Month Selector & Dual-Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        {/* Month Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200">
            <button
              onClick={handlePrevMonth}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-all cursor-pointer"
              title="Mês Anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 px-3 py-1 font-semibold text-slate-800 text-sm">
              <Calendar className="w-4 h-4 text-emerald-700" />
              <span>{getMonthYearLabel(selectedMonth)}</span>
            </div>
            <button
              onClick={handleNextMonth}
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-all cursor-pointer"
              title="Próximo Mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Quick Month Select Dropdown */}
          <select
            value={selectedMonth}
            onChange={(e) => onMonthChange(e.target.value)}
            className="text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:ring-2 focus:ring-emerald-500 cursor-pointer"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {getMonthYearLabel(m)}
              </option>
            ))}
          </select>
        </div>

        {/* Dual-Month Toggle (CRITICAL USER REQUIREMENT) */}
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onFilterModeChange('entry')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              monthFilterMode === 'entry'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <span>Mês de Compra (Entrada)</span>
          </button>
          <button
            type="button"
            onClick={() => onFilterModeChange('due')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              monthFilterMode === 'due'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
            }`}
          >
            <span>Mês de Vencimento (A Vencer)</span>
          </button>
        </div>
      </div>

      {/* Description explanation of active mode */}
      <div className="text-[11px] text-slate-500 flex items-center justify-between">
        <p>
          {monthFilterMode === 'entry' ? (
            <span>
              Exibindo compras com <strong>data de entrada</strong> em {getMonthYearLabel(selectedMonth)}.
            </span>
          ) : (
            <span>
              Exibindo notas que <strong>vencem</strong> em {getMonthYearLabel(selectedMonth)} (contas a pagar do mês, incluindo compras anteriores).
            </span>
          )}
        </p>
        {statusFilter !== 'all' && (
          <button
            onClick={() => onStatusFilterChange('all')}
            className="text-emerald-700 hover:underline font-medium text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <Filter className="w-3 h-3" />
            Remover filtro de status
          </button>
        )}
      </div>

      {/* Interactive Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {/* Card 1: Total Geral */}
        <div
          onClick={() => onStatusFilterChange('all')}
          className={`p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
            statusFilter === 'all'
              ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/30'
              : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[10px]">Total Geral</span>
            <DollarSign className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="font-bold text-slate-900 text-lg leading-tight">
            {formatCurrencyBRL(totalAmount)}
          </div>
          <div className="flex items-center justify-between mt-2 text-[11px] text-slate-500">
            <span>{totalCount} notas</span>
            <span className="text-emerald-700 font-medium">Ver todas</span>
          </div>
        </div>

        {/* Card 2: A Pagar */}
        <div
          onClick={() => onStatusFilterChange('a_pagar')}
          className={`p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
            statusFilter === 'a_pagar'
              ? 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/30'
              : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-amber-700 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[10px]">A Pagar</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="font-bold text-amber-900 text-lg leading-tight">
            {formatCurrencyBRL(pendingAmount)}
          </div>
          <div className="flex items-center justify-between mt-2 text-[11px] text-amber-800">
            <span>{pendingInvoices.length} pendentes</span>
            <span className="font-medium underline">Filtrar</span>
          </div>
        </div>

        {/* Card 3: Vencido */}
        <div
          onClick={() => onStatusFilterChange('vencido')}
          className={`p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
            statusFilter === 'vencido'
              ? 'border-red-600 bg-red-50 ring-2 ring-red-500/30'
              : overdueInvoices.length > 0
              ? 'border-red-200 bg-red-50/40 hover:bg-white hover:border-red-400'
              : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-red-700 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[10px]">Vencido</span>
            <AlertCircle className="w-4 h-4 text-red-600" />
          </div>
          <div className="font-bold text-red-900 text-lg leading-tight">
            {formatCurrencyBRL(overdueAmount)}
          </div>
          <div className="flex items-center justify-between mt-2 text-[11px] text-red-700">
            <span>{overdueInvoices.length} atrasadas</span>
            <span className="font-medium underline">Filtrar</span>
          </div>
        </div>

        {/* Card 4: Pago */}
        <div
          onClick={() => onStatusFilterChange('pago')}
          className={`p-3.5 rounded-xl border transition-all cursor-pointer select-none ${
            statusFilter === 'pago'
              ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30'
              : 'border-slate-200 bg-slate-50/60 hover:bg-white hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-emerald-700 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[10px]">Pago</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-bold text-emerald-900 text-lg leading-tight">
            {formatCurrencyBRL(paidAmount)}
          </div>
          <div className="flex items-center justify-between mt-2 text-[11px] text-emerald-700">
            <span>{paidInvoices.length} quitadas</span>
            <span className="font-medium underline">Filtrar</span>
          </div>
        </div>

        {/* Card 5: Cross-month comparison / Intelligence */}
        <div className="col-span-2 md:col-span-1 p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/40">
          <div className="flex items-center justify-between text-xs text-indigo-900 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[10px]">
              {monthFilterMode === 'entry' ? 'Vencem Depois' : 'Compradas Antes'}
            </span>
            <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="font-bold text-indigo-950 text-base leading-tight">
            {monthFilterMode === 'entry'
              ? formatCurrencyBRL(dueInFutureAmount)
              : formatCurrencyBRL(boughtInPreviousAmount)}
          </div>
          <p className="mt-2 text-[10px] text-indigo-700 leading-tight">
            {monthFilterMode === 'entry'
              ? `${dueInFutureMonths.length} notas vencem em meses seguintes`
              : `${boughtInPreviousMonths.length} notas foram compras de meses anteriores`}
          </p>
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  Store,
  Bike,
  DollarSign,
  Calculator,
  Percent,
  Sparkles,
  ArrowRight,
  ShieldAlert,
  ShieldCheck,
  Building2,
  Settings2,
  Check,
  X,
  Target,
} from 'lucide-react';
import { Invoice, StoreId, STORES, StoreInfo, StoreCmvTarget, DEFAULT_STORE_TARGETS } from '../types';
import { formatCurrencyBRL, getMonthYearLabel } from '../utils/formatters';

interface CmvPanelProps {
  invoices: Invoice[];
  stores: StoreInfo[];
  currentStoreId: StoreId | 'all';
  selectedMonth: string; // YYYY-MM
  storeSales: number;
  ifoodSales: number;
  onUpdateSales: (storeSales: number, ifoodSales: number) => Promise<void>;
  storeTargets: Record<StoreId, StoreCmvTarget>;
  onSaveAllStoreTargets: (newTargets: Record<StoreId, StoreCmvTarget>) => Promise<void>;
}

export const CmvPanel: React.FC<CmvPanelProps> = ({
  invoices,
  stores,
  currentStoreId,
  selectedMonth,
  storeSales,
  ifoodSales,
  onUpdateSales,
  storeTargets,
  onSaveAllStoreTargets,
}) => {
  const [storeInput, setStoreInput] = useState<string>(storeSales ? String(storeSales) : '0');
  const [ifoodInput, setIfoodInput] = useState<string>(ifoodSales ? String(ifoodSales) : '0');
  const [isSaving, setIsSaving] = useState(false);
  const [isExpanded, setIsExpanded] = useState(true);
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);

  // Local editing copy of store targets inside modal
  const [localTargets, setLocalTargets] = useState<Record<StoreId, StoreCmvTarget>>(storeTargets);

  // Sync inputs if sales change
  useEffect(() => {
    setStoreInput(storeSales ? String(storeSales) : '0');
    setIfoodInput(ifoodSales ? String(ifoodSales) : '0');
  }, [storeSales, ifoodSales]);

  // Sync modal local copy whenever storeTargets prop updates
  useEffect(() => {
    setLocalTargets(storeTargets);
  }, [storeTargets]);

  // Compute total sales
  const parsedStoreSales = Math.max(0, parseFloat(storeInput.replace(',', '.')) || 0);
  const parsedIfoodSales = Math.max(0, parseFloat(ifoodInput.replace(',', '.')) || 0);
  const totalRevenue = parsedStoreSales + parsedIfoodSales;

  // 1. Total purchases entered in the month (entryDate starts with selectedMonth)
  const entryInvoices = invoices.filter(
    (inv) => inv.entryDate && inv.entryDate.startsWith(selectedMonth)
  );
  const totalEntryPurchases = entryInvoices.reduce(
    (acc, curr) => acc + (Number(curr.amount) || 0),
    0
  );

  // 2. Total due in the month (dueDate starts with selectedMonth)
  const dueInvoices = invoices.filter(
    (inv) => inv.dueDate && inv.dueDate.startsWith(selectedMonth)
  );
  const totalDuePurchases = dueInvoices.reduce(
    (acc, curr) => acc + (Number(curr.amount) || 0),
    0
  );

  // 3. CMV Calculations
  const cmvOperacional = totalRevenue > 0 ? (totalEntryPurchases / totalRevenue) * 100 : 0;
  const cmvFinanceiro = totalRevenue > 0 ? (totalDuePurchases / totalRevenue) * 100 : 0;

  // Active target dynamically computed from storeTargets prop
  const activeTarget: StoreCmvTarget = useMemo(() => {
    if (currentStoreId === 'all') {
      const allList = stores.map(
        (s) => storeTargets[s.id] || DEFAULT_STORE_TARGETS[s.id] || { storeId: s.id, cmvTarget: 28, cmvWarningThreshold: 33 }
      );
      const avgT = allList.reduce((acc, curr) => acc + curr.cmvTarget, 0) / (allList.length || 1);
      const avgW = allList.reduce((acc, curr) => acc + curr.cmvWarningThreshold, 0) / (allList.length || 1);
      return {
        storeId: stores[0]?.id || 'botafogo',
        cmvTarget: Math.round(avgT * 10) / 10,
        cmvWarningThreshold: Math.round(avgW * 10) / 10,
      };
    }
    return storeTargets[currentStoreId] || DEFAULT_STORE_TARGETS[currentStoreId] || { storeId: currentStoreId, cmvTarget: 28, cmvWarningThreshold: 33 };
  }, [currentStoreId, storeTargets, stores]);

  const handleBlurOrSave = async () => {
    setIsSaving(true);
    try {
      await onUpdateSales(parsedStoreSales, parsedIfoodSales);
    } catch (err) {
      console.error('Failed to save sales:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Helper to load user's example
  const handleLoadUserExample = () => {
    setStoreInput('100000');
    setIfoodInput('39262.16');
    onUpdateSales(100000, 39262.16);
  };

  // Helper to reset to 0,00
  const handleResetToZero = () => {
    setStoreInput('0');
    setIfoodInput('0');
    onUpdateSales(0, 0);
  };

  // Save all target customizations atomically
  const handleSaveAllTargets = async () => {
    await onSaveAllStoreTargets(localTargets);
    setIsTargetModalOpen(false);
  };

  const activeStoreName =
    currentStoreId === 'all'
      ? 'Todas as Lojas (Consolidado)'
      : stores.find((s) => s.id === currentStoreId)?.name || currentStoreId;

  // Status badge based on store's customized target
  const getCmvBadge = (rate: number) => {
    if (totalRevenue === 0) {
      return { text: 'Aguardando Vendas', bg: 'bg-slate-100 text-slate-600 border-slate-300', diffText: null, status: 'empty' };
    }
    const target = activeTarget.cmvTarget;
    const warning = activeTarget.cmvWarningThreshold;

    if (rate <= target) {
      return {
        text: `Ótimo (≤ ${target}%)`,
        bg: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        diffText: `${(target - rate).toFixed(2).replace('.', ',')}% abaixo da meta`,
        status: 'good',
      };
    }
    if (rate <= warning) {
      return {
        text: `Atenção (${target}% a ${warning}%)`,
        bg: 'bg-amber-100 text-amber-800 border-amber-300',
        diffText: `${(rate - target).toFixed(2).replace('.', ',')}% acima da meta`,
        status: 'warning',
      };
    }
    return {
      text: `Crítico (> ${warning}%)`,
      bg: 'bg-red-100 text-red-800 border-red-300',
      diffText: `${(rate - target).toFixed(2).replace('.', ',')}% acima da meta`,
      status: 'danger',
    };
  };

  const opBadge = getCmvBadge(cmvOperacional);
  const finBadge = getCmvBadge(cmvFinanceiro);

  return (
    <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden">
      {/* Panel Header */}
      <div className="bg-linear-to-r from-slate-900 to-slate-800 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-emerald-500/20 text-emerald-400 rounded-lg border border-emerald-500/30">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-white leading-tight">
                Painel de CMV & CMV Financeiro
              </h3>
              <span className="text-[10px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded font-mono">
                {getMonthYearLabel(selectedMonth)} • {activeStoreName}
              </span>
              {/* Target pill with quick settings button */}
              <button
                type="button"
                onClick={() => {
                  setLocalTargets(storeTargets);
                  setIsTargetModalOpen(true);
                }}
                className="flex items-center gap-1.5 text-[11px] bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/70 px-2.5 py-0.5 rounded-md font-semibold transition-all cursor-pointer shadow-xs"
                title="Clique para alterar a meta de CMV desta loja"
              >
                <Target className="w-3 h-3 text-emerald-400" />
                <span>Meta {currentStoreId === 'all' ? 'Média' : activeStoreName}: ≤ {activeTarget.cmvTarget}%</span>
                <span className="text-[10px] bg-emerald-800 text-white px-1.5 py-0.2 rounded font-bold">Alterar</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Insira o faturamento da loja e do iFood para cálculo automático do CMV Operacional e Financeiro
            </p>
          </div>
        </div>

        {/* Quick action buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLocalTargets(storeTargets);
              setIsTargetModalOpen(true);
            }}
            className="flex items-center gap-1.5 text-[11px] font-bold text-white bg-emerald-700 hover:bg-emerald-600 px-3 py-1.5 rounded-lg transition-colors cursor-pointer shadow-xs border border-emerald-500"
            title="Alterar meta de porcentagem para cada loja"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Configurar Metas das Lojas</span>
          </button>
          <button
            type="button"
            onClick={handleLoadUserExample}
            className="flex items-center gap-1 text-[11px] font-medium text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-700/60 px-2.5 py-1.5 rounded transition-colors cursor-pointer"
            title="Preencher exemplo: Loja 100.000 + iFood 39.262,16"
          >
            <Sparkles className="w-3 h-3 text-emerald-400" />
            <span>Exemplo (100k + 39k)</span>
          </button>
          <button
            type="button"
            onClick={handleResetToZero}
            className="text-[11px] font-medium text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 rounded transition-colors cursor-pointer"
          >
            Zerar (0,00)
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="text-xs font-semibold text-slate-300 hover:text-white px-2 py-1.5 rounded bg-slate-800/80 cursor-pointer"
          >
            {isExpanded ? 'Ocultar' : 'Expandir'}
          </button>
        </div>
      </div>

      {/* Panel Body */}
      {isExpanded && (
        <div className="p-4 space-y-4">
          {/* Top Row: Sales Inputs & Total Revenue */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Input 1: Vendas Loja */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <Store className="w-4 h-4 text-emerald-600" />
                Vendas do Mês - Loja Balcão / Salão (R$)
              </label>
              <div className="relative mt-1">
                <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">R$</span>
                <input
                  type="text"
                  value={storeInput}
                  onChange={(e) => setStoreInput(e.target.value)}
                  onBlur={handleBlurOrSave}
                  placeholder="0,00"
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono font-bold text-slate-900 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>
              <p className="text-[10px] text-slate-500 mt-1">Vendas presenciais no mês</p>
            </div>

            {/* Input 2: Vendas iFood */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
                <Bike className="w-4 h-4 text-red-600" />
                Vendas do Mês - iFood / Delivery (R$)
              </label>
              <div className="relative mt-1">
                <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">R$</span>
                <input
                  type="text"
                  value={ifoodInput}
                  onChange={(e) => setIfoodInput(e.target.value)}
                  onBlur={handleBlurOrSave}
                  placeholder="0,00"
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono font-bold text-slate-900 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>
              <p className="text-[10px] text-slate-500 mt-1">Faturamento bruto iFood no mês</p>
            </div>

            {/* Total Revenue Calculated */}
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-emerald-900 font-bold mb-1">
                <span className="flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-emerald-700" />
                  Faturamento Total (Loja + iFood)
                </span>
                {isSaving && <span className="text-[10px] text-emerald-700 animate-pulse">Salvando...</span>}
              </div>
              <div className="font-mono font-black text-xl text-emerald-950 mt-1">
                {formatCurrencyBRL(totalRevenue)}
              </div>
              <div className="text-[11px] text-emerald-800 mt-1 flex items-center justify-between">
                <span>Base para os cálculos de CMV</span>
                <button
                  type="button"
                  onClick={handleBlurOrSave}
                  className="text-[10px] underline text-emerald-700 hover:text-emerald-900 cursor-pointer"
                >
                  Salvar valores
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Row: The Two Big CMV Metric Cards (Operacional vs Financeiro) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            {/* CARD 1: CMV OPERACIONAL (ENTRADA DO MÊS) */}
            <div className="bg-linear-to-br from-white to-blue-50/40 border-2 border-blue-200 rounded-xl p-4 shadow-xs">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold tracking-wider text-blue-700 uppercase bg-blue-100/70 px-2 py-0.5 rounded">
                      1. Custo de Mercadoria Comprada
                    </span>
                    <span className="text-[11px] text-blue-900 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                      Meta desta Loja: ≤ {activeTarget.cmvTarget}%
                    </span>
                  </div>
                  <h4 className="font-bold text-base text-slate-900 mt-1 flex items-center gap-1.5">
                    <span>CMV (Mês de Entrada)</span>
                  </h4>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${opBadge.bg}`}>
                  {opBadge.text}
                </span>
              </div>

              {/* Big Percentage Result */}
              <div className="flex items-baseline gap-3 my-2 flex-wrap">
                <span className="text-3xl font-black font-mono text-blue-900">
                  {cmvOperacional.toFixed(2).replace('.', ',')}%
                </span>
                <span className="text-xs text-slate-500 font-medium">do faturamento total</span>
                {totalRevenue > 0 && opBadge.diffText && (
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded ${
                      opBadge.status === 'good'
                        ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                        : 'text-amber-800 bg-amber-50 border border-amber-200'
                    }`}
                  >
                    ({opBadge.diffText})
                  </span>
                )}
              </div>

              {/* Formula & Explanation */}
              <div className="bg-white/80 p-3 rounded-lg border border-blue-100 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Entrada em {getMonthYearLabel(selectedMonth)} (Notas Fiscais):</span>
                  <span className="font-mono font-bold text-blue-950">
                    {formatCurrencyBRL(totalEntryPurchases)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>Faturamento Total (Loja + iFood):</span>
                  <span className="font-mono font-semibold">{formatCurrencyBRL(totalRevenue)}</span>
                </div>
                <div className="pt-1.5 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between font-mono">
                  <span>Fórmula: {formatCurrencyBRL(totalEntryPurchases)} ÷ {formatCurrencyBRL(totalRevenue)}</span>
                  <span className="font-bold text-blue-800">
                    = {cmvOperacional.toFixed(2).replace('.', ',')}%
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 mt-2">
                * Considera apenas as mercadorias com data de entrada no mês da compra.
              </p>
            </div>

            {/* CARD 2: CMV FINANCEIRO (TUDO QUE VENCE NO MÊS) */}
            <div className="bg-linear-to-br from-white to-purple-50/40 border-2 border-purple-200 rounded-xl p-4 shadow-xs">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold tracking-wider text-purple-700 uppercase bg-purple-100/70 px-2 py-0.5 rounded">
                      2. Fluxo de Caixa / Desembolso
                    </span>
                    <span className="text-[11px] text-purple-900 font-bold bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                      Meta desta Loja: ≤ {activeTarget.cmvTarget}%
                    </span>
                  </div>
                  <h4 className="font-bold text-base text-slate-900 mt-1 flex items-center gap-1.5">
                    <span>CMV Financeiro (Mês de Vencimento)</span>
                  </h4>
                </div>
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${finBadge.bg}`}>
                  {finBadge.text}
                </span>
              </div>

              {/* Big Percentage Result */}
              <div className="flex items-baseline gap-3 my-2 flex-wrap">
                <span className="text-3xl font-black font-mono text-purple-900">
                  {cmvFinanceiro.toFixed(2).replace('.', ',')}%
                </span>
                <span className="text-xs text-slate-500 font-medium">do faturamento total</span>
                {totalRevenue > 0 && finBadge.diffText && (
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded ${
                      finBadge.status === 'good'
                        ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                        : 'text-amber-800 bg-amber-50 border border-amber-200'
                    }`}
                  >
                    ({finBadge.diffText})
                  </span>
                )}
              </div>

              {/* Formula & Explanation */}
              <div className="bg-white/80 p-3 rounded-lg border border-purple-100 text-xs space-y-1.5">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Tudo que vence em {getMonthYearLabel(selectedMonth)} (Boletos):</span>
                  <span className="font-mono font-bold text-purple-950">
                    {formatCurrencyBRL(totalDuePurchases)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>Faturamento Total (Loja + iFood):</span>
                  <span className="font-mono font-semibold">{formatCurrencyBRL(totalRevenue)}</span>
                </div>
                <div className="pt-1.5 border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between font-mono">
                  <span>Fórmula: {formatCurrencyBRL(totalDuePurchases)} ÷ {formatCurrencyBRL(totalRevenue)}</span>
                  <span className="font-bold text-purple-800">
                    = {cmvFinanceiro.toFixed(2).replace('.', ',')}%
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 mt-2">
                * Considera todos os boletos que vencem no mês (mesmo de compras anteriores).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIGURAR METAS DE CMV POR LOJA */}
      {isTargetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-bold text-base leading-tight">
                    Configurar Metas de CMV por Loja
                  </h3>
                  <p className="text-xs text-slate-300">
                    Defina a porcentagem de CMV ideal e o limite de alerta para cada unidade
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTargetModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Inputs per Store */}
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Altere os valores abaixo e clique em <strong>Salvar Metas</strong> para atualizar os indicadores da tela:
              </p>

              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                {stores.map((store) => {
                  const current = localTargets[store.id] || DEFAULT_STORE_TARGETS[store.id] || {
                    storeId: store.id,
                    cmvTarget: 28,
                    cmvWarningThreshold: 33,
                  };
                  const isCurrentStore = currentStoreId === store.id;
                  return (
                    <div
                      key={store.id}
                      className={`border rounded-lg p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                        isCurrentStore ? 'bg-emerald-50/50 border-emerald-300 ring-1 ring-emerald-400/40' : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-xs text-slate-800">{store.name}</span>
                          {isCurrentStore && (
                            <span className="bg-emerald-600 text-white text-[9px] px-1.5 py-0.2 rounded font-bold uppercase">
                              Loja Ativa
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">{store.description}</p>
                      </div>

                      <div className="flex items-center gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-emerald-800 uppercase">
                            Meta Ótima (%)
                          </label>
                          <div className="relative mt-0.5">
                            <input
                              type="number"
                              min="5"
                              max="80"
                              step="0.5"
                              value={current.cmvTarget}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setLocalTargets((prev) => ({
                                  ...prev,
                                  [store.id]: {
                                    ...current,
                                    ...prev[store.id],
                                    storeId: store.id,
                                    cmvTarget: val,
                                  },
                                }));
                              }}
                              className="w-20 px-2 py-1 text-xs font-bold text-center border border-emerald-400 rounded bg-white text-slate-900 focus:ring-2 focus:ring-emerald-500"
                            />
                            <span className="absolute right-2 top-1 text-xs text-slate-400">%</span>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-amber-800 uppercase">
                            Teto Alerta (%)
                          </label>
                          <div className="relative mt-0.5">
                            <input
                              type="number"
                              min="5"
                              max="90"
                              step="0.5"
                              value={current.cmvWarningThreshold}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value) || 0;
                                setLocalTargets((prev) => ({
                                  ...prev,
                                  [store.id]: {
                                    ...current,
                                    ...prev[store.id],
                                    storeId: store.id,
                                    cmvWarningThreshold: val,
                                  },
                                }));
                              }}
                              className="w-20 px-2 py-1 text-xs font-bold text-center border border-amber-400 rounded bg-white text-slate-900 focus:ring-2 focus:ring-amber-500"
                            />
                            <span className="absolute right-2 top-1 text-xs text-slate-400">%</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setLocalTargets(DEFAULT_STORE_TARGETS)}
                  className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
                >
                  Restaurar Padrões (27% a 32%)
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTargetModalOpen(false)}
                    className="px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAllTargets}
                    className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Salvar Metas
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

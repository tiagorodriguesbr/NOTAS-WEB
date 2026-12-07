import React, { useState } from 'react';
import {
  Building2,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Tag,
  MapPin,
  Palette,
  Target,
  RefreshCw,
  Database,
} from 'lucide-react';
import {
  StoreInfo,
  STORE_COLOR_PRESETS,
  Invoice,
  StoreCmvTarget,
  DEFAULT_STORE_TARGETS,
} from '../types';
import { getStoreSyncDiagnostic } from '../services/stores';

interface StoreManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  stores: StoreInfo[];
  invoices: Invoice[];
  storeTargets: Record<string, StoreCmvTarget>;
  onCreateStore: (data: {
    name: string;
    tag: string;
    description?: string;
    colorKey?: string;
    cmvTarget?: number;
    cmvWarningThreshold?: number;
  }) => Promise<StoreInfo>;
  onUpdateStore: (
    id: string,
    updates: Partial<StoreInfo> & { colorKey?: string }
  ) => Promise<boolean>;
  onDeleteStore: (id: string) => Promise<void>;
  onSelectStore?: (id: string) => void;
  firebaseConnected?: boolean | null;
  onSyncStoresNow?: () => Promise<{
    ok: boolean;
    syncedCount: number;
    projectId: string;
    databaseId: string;
    error?: string;
  }>;
  onMigrateAllData?: () => Promise<{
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
  }>;
}

export const StoreManagementModal: React.FC<StoreManagementModalProps> = ({
  isOpen,
  onClose,
  stores,
  invoices,
  storeTargets,
  onCreateStore,
  onUpdateStore,
  onDeleteStore,
  onSelectStore,
  firebaseConnected,
  onSyncStoresNow,
  onMigrateAllData,
}) => {
  // Create form state
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [tagManuallyEdited, setTagManuallyEdited] = useState(false);
  const [description, setDescription] = useState('');
  const [colorKey, setColorKey] = useState(STORE_COLOR_PRESETS[4].key); // rose by default for new store
  const [cmvTarget, setCmvTarget] = useState('28');
  const [cmvWarningThreshold, setCmvWarningThreshold] = useState('33');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [isMigratingAll, setIsMigratingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  // Edit store state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editColorKey, setEditColorKey] = useState('');

  if (!isOpen) return null;

  const suggestTagFromName = (storeName: string) => {
    const cleaned = storeName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/^loja\s+/i, '')
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim();
    const words = cleaned.split(/\s+/).filter(Boolean);
    if (words.length === 0) return '';
    if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!tagManuallyEdited) {
      setTag(suggestTagFromName(val));
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim()) {
      setFeedback({ type: 'error', message: 'Informe o nome da nova loja.' });
      return;
    }

    const parsedTarget = parseFloat(cmvTarget) || 28;
    const parsedWarning = parseFloat(cmvWarningThreshold) || 33;

    setIsSubmitting(true);
    try {
      const created = await onCreateStore({
        name: name.trim(),
        tag: tag.trim() || suggestTagFromName(name) || 'LOJ',
        description: description.trim() || `Unidade ${name.trim()}`,
        colorKey,
        cmvTarget: parsedTarget,
        cmvWarningThreshold: parsedWarning,
      });

      if (created.pendingSync) {
        const diag = getStoreSyncDiagnostic();
        setFeedback({
          type: 'warning',
          message: `Loja "${created.name}" (${created.tag}) salva apenas localmente (Projeto: ${diag.projectId} | Banco: ${diag.databaseId}${diag.lastError ? ` | Erro: ${diag.lastError}` : ''}).`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `Loja "${created.name}" (${created.tag}) criada e sincronizada no Firebase! Já está disponível em todos os dispositivos.`,
        });
      }

      setName('');
      setTag('');
      setTagManuallyEdited(false);
      setDescription('');
      setColorKey(STORE_COLOR_PRESETS[(stores.length + 1) % STORE_COLOR_PRESETS.length].key);
      setCmvTarget('28');
      setCmvWarningThreshold('33');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao criar loja.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEdit = (store: StoreInfo) => {
    setEditingId(store.id);
    setEditName(store.name);
    setEditTag(store.tag);
    setEditDescription(store.description);
    const matchedPreset = STORE_COLOR_PRESETS.find((p) => p.badgeBg === store.badgeBg);
    setEditColorKey(matchedPreset?.key || 'emerald');
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) {
      setFeedback({ type: 'error', message: 'O nome da loja não pode ficar vazio.' });
      return;
    }
    try {
      const synced = await onUpdateStore(id, {
        name: editName.trim(),
        tag: editTag.trim() || suggestTagFromName(editName),
        description: editDescription.trim(),
        colorKey: editColorKey,
      });
      setEditingId(null);
      if (synced) {
        setFeedback({ type: 'success', message: 'Dados da loja atualizados e sincronizados no Firebase!' });
      } else {
        const diag = getStoreSyncDiagnostic();
        setFeedback({
          type: 'warning',
          message: `Alteração salva localmente. Aguardando conexão com o Firebase (Projeto: ${diag.projectId} | Banco: ${diag.databaseId}${diag.lastError ? ` | Erro: ${diag.lastError}` : ''}).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar loja.',
      });
    }
  };

  const handleDelete = async (store: StoreInfo) => {
    if (stores.length <= 1) {
      setFeedback({
        type: 'error',
        message: 'É necessário manter pelo menos 1 loja cadastrada no sistema.',
      });
      return;
    }
    const invoiceCount = invoices.filter((i) => i.storeId === store.id).length;
    const msg =
      invoiceCount > 0
        ? `A loja "${store.name}" possui ${invoiceCount} nota(s) fiscal(is) lançada(s). Deseja realmente excluir a loja da barra? (As notas antigas permanecerão salvas no banco.)`
        : `Tem certeza que deseja excluir a loja "${store.name}"?`;

    if (confirm(msg)) {
      try {
        await onDeleteStore(store.id);
        setFeedback({ type: 'success', message: `Loja "${store.name}" removida.` });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao excluir loja.',
        });
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-600 rounded-xl text-white shadow-xs">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Gerenciar Lojas / Unidades
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  {stores.length} {stores.length === 1 ? 'unidade' : 'unidades'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Crie novas filiais, personalize siglas, cores e metas de CMV
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            className={`px-5 py-3 flex items-center justify-between text-xs font-semibold border-b ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : feedback.type === 'warning'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : feedback.type === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              onClick={() => setFeedback(null)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create New Store Form (5 cols) */}
          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
              <Plus className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-800">Criar Nova Loja</h3>
            </div>

            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nome da Loja *
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="ex: Loja Copacabana"
                    required
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Sigla / Tag *
                  </label>
                  <div className="relative">
                    <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={5}
                      value={tag}
                      onChange={(e) => {
                        setTagManuallyEdited(true);
                        setTag(e.target.value.toUpperCase());
                      }}
                      placeholder="COP"
                      required
                      className="w-full pl-8 pr-2 py-2 text-xs font-mono font-bold uppercase bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Meta CMV (%)
                  </label>
                  <div className="relative">
                    <Target className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      min="5"
                      max="80"
                      step="0.5"
                      value={cmvTarget}
                      onChange={(e) => setCmvTarget(e.target.value)}
                      className="w-full pl-8 pr-2 py-2 text-xs font-bold bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Teto Alerta (%)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="90"
                    step="0.5"
                    value={cmvWarningThreshold}
                    onChange={(e) => setCmvWarningThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Palette className="w-3 h-3 text-slate-500" />
                    Cor da Tag
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {STORE_COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => setColorKey(preset.key)}
                        title={preset.label}
                        className={`w-5 h-5 rounded-full ${preset.dotClass} transition-transform cursor-pointer ${
                          colorKey === preset.key
                            ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Endereço / Descrição (Opcional)
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="ex: Unidade Av. Nossa Sra. de Copacabana"
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>{isSubmitting ? 'Criando Loja...' : 'Criar Loja'}</span>
              </button>
            </form>
          </div>

          {/* Existing Stores List (7 cols) */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <span>Lojas Cadastradas</span>
                <span className="bg-slate-200 text-slate-700 text-xs px-2 py-0.5 rounded-full font-mono">
                  {stores.length}
                </span>
              </h3>
              <div className="flex items-center gap-2">
                <span
                  className={`text-[11px] font-medium ${
                    firebaseConnected === true
                      ? 'text-emerald-600'
                      : firebaseConnected === false
                      ? 'text-amber-600'
                      : 'text-slate-400'
                  }`}
                >
                  {firebaseConnected === true
                    ? 'Sincronizado via Firebase'
                    : firebaseConnected === false
                    ? 'Modo Local (Sem Sync)'
                    : 'Conectando Firebase...'}
                </span>
                {onSyncStoresNow && (
                  <button
                    type="button"
                    disabled={isSyncingNow}
                    onClick={async () => {
                      setIsSyncingNow(true);
                      try {
                        const res = await onSyncStoresNow();
                        if (res.ok) {
                          setFeedback({
                            type: 'success',
                            message: `${res.syncedCount} loja(s) sincronizada(s) com sucesso no Firebase (Projeto: ${res.projectId} | Banco: ${res.databaseId}).`,
                          });
                        } else {
                          setFeedback({
                            type: 'error',
                            message: `Falha ao gravar no Firebase (Projeto: ${res.projectId} | Banco: ${res.databaseId}): ${res.error || 'Erro desconhecido'}`,
                          });
                        }
                      } finally {
                        setIsSyncingNow(false);
                      }
                    }}
                    className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Forçar envio das lojas deste navegador para o Firebase"
                  >
                    <RefreshCw className={`w-3 h-3 ${isSyncingNow ? 'animate-spin' : ''}`} />
                    <span>{isSyncingNow ? 'Sincronizando...' : 'Sincronizar Agora'}</span>
                  </button>
                )}
                {onMigrateAllData && (
                  <button
                    type="button"
                    disabled={isMigratingAll}
                    onClick={async () => {
                      setIsMigratingAll(true);
                      try {
                        const res = await onMigrateAllData();
                        if (res.ok) {
                          setFeedback({
                            type: 'success',
                            message: `Dados migrados para stockcrepelocks! Copiados: ${res.counts.invoices} notas, ${res.counts.stores} lojas, ${res.counts.monthly_sales} vendas, ${res.counts.store_settings} metas e ${res.counts.system_users} usuários.`,
                          });
                        } else {
                          setFeedback({
                            type: 'error',
                            message: `Erro ao migrar dados: ${res.error || 'Erro desconhecido'}`,
                          });
                        }
                      } finally {
                        setIsMigratingAll(false);
                      }
                    }}
                    className="px-2 py-1 text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300 rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Copiar notas, vendas, metas, usuários e lojas do banco anterior para stockcrepelocks"
                  >
                    <Database className={`w-3 h-3 ${isMigratingAll ? 'animate-pulse' : ''}`} />
                    <span>{isMigratingAll ? 'Migrando...' : 'Migrar Dados'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2.5 max-h-[400px] overflow-y-auto pr-1">
              {stores.map((s) => {
                const isEditing = editingId === s.id;
                const count = invoices.filter((i) => i.storeId === s.id).length;
                const target = storeTargets[s.id] || DEFAULT_STORE_TARGETS[s.id] || { cmvTarget: 28, cmvWarningThreshold: 33 };

                return (
                  <div
                    key={s.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-all"
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="Nome da Loja"
                            className="col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg font-semibold"
                          />
                          <input
                            type="text"
                            maxLength={5}
                            value={editTag}
                            onChange={(e) => setEditTag(e.target.value.toUpperCase())}
                            placeholder="SIGLA"
                            className="px-2.5 py-1.5 text-xs font-mono font-bold uppercase border border-slate-300 rounded-lg"
                          />
                        </div>
                        <input
                          type="text"
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          placeholder="Descrição / Endereço"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-center gap-1.5">
                            {STORE_COLOR_PRESETS.map((preset) => (
                              <button
                                key={preset.key}
                                type="button"
                                onClick={() => setEditColorKey(preset.key)}
                                className={`w-4 h-4 rounded-full ${preset.dotClass} cursor-pointer ${
                                  editColorKey === preset.key ? 'ring-2 ring-offset-1 ring-slate-900' : 'opacity-60'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(s.id)}
                              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Salvar
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${s.badgeBg} ${s.badgeText}`}
                            >
                              {s.tag}
                            </span>
                            <span className="text-xs font-bold text-slate-900">{s.name}</span>
                            <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-medium">
                              {count} {count === 1 ? 'nota' : 'notas'}
                            </span>
                            <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-semibold">
                              Meta ≤ {target.cmvTarget}%
                            </span>
                            {s.pendingSync && (
                              <span className="text-[10px] bg-amber-50 text-amber-700 border border-amber-300 px-2 py-0.5 rounded-full font-semibold">
                                Pendente Sync
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">{s.description || 'Sem descrição'}</p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {onSelectStore && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectStore(s.id);
                                onClose();
                              }}
                              className="px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                            >
                              Abrir
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEdit(s)}
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                            title="Editar loja"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {stores.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDelete(s)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="Excluir loja"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-200 px-6 py-3 flex items-center justify-between">
          <p className="text-xs text-slate-500">
            Todas as lojas criadas aparecem automaticamente no seletor do topo, nas abas da planilha, nas metas de CMV e no cadastro de gerentes.
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

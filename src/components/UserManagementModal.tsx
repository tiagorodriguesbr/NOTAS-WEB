import React, { useState } from 'react';
import {
  Users,
  UserPlus,
  ShieldAlert,
  ShieldCheck,
  Building2,
  Trash2,
  KeyRound,
  X,
  CheckCircle2,
  AlertCircle,
  Briefcase,
  Mail,
  Lock,
  User,
  Shield,
  Edit2,
  Save,
} from 'lucide-react';
import { SystemUser, UserRole, StoreId, StoreInfo } from '../types';

interface UserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: SystemUser[];
  stores: StoreInfo[];
  currentUserId: string;
  onCreateUser: (data: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    assignedStore: StoreId | 'all';
  }) => Promise<void>;
  onUpdateUser: (id: string, updates: Partial<SystemUser>) => Promise<void>;
  onDeleteUser: (id: string) => Promise<void>;
}

export const UserManagementModal: React.FC<UserManagementModalProps> = ({
  isOpen,
  onClose,
  users,
  stores,
  currentUserId,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
}) => {
  // New User Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('gerente');
  const [assignedStore, setAssignedStore] = useState<StoreId | 'all'>('botafogo');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Edit Password Modal / State
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [newPasswordForUser, setNewPasswordForUser] = useState('');

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!name.trim() || !email.trim() || !password.trim()) {
      setFeedback({ type: 'error', message: 'Preencha todos os campos obrigatórios.' });
      return;
    }

    setIsSubmitting(true);
    try {
      await onCreateUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim(),
        role,
        assignedStore: role === 'gerente' ? assignedStore : 'all',
      });

      setFeedback({
        type: 'success',
        message: `Usuário ${name} cadastrado com sucesso como ${
          role === 'admin' ? 'Administrador' : role === 'dono' ? 'Dono' : 'Gerente'
        }!`,
      });

      // Clear form
      setName('');
      setEmail('');
      setPassword('');
      setRole('gerente');
      setAssignedStore('botafogo');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao cadastrar usuário.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSavePassword = async (id: string) => {
    if (!newPasswordForUser.trim()) {
      alert('Digite uma nova senha válida.');
      return;
    }
    try {
      await onUpdateUser(id, { password: newPasswordForUser.trim() });
      setEditingUserId(null);
      setNewPasswordForUser('');
      setFeedback({ type: 'success', message: 'Senha atualizada com sucesso!' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao atualizar senha.',
      });
    }
  };

  const handleDelete = async (user: SystemUser) => {
    if (user.id === 'master_admin') {
      alert('O Administrador Master principal não pode ser removido.');
      return;
    }
    if (confirm(`Tem certeza que deseja excluir o acesso de "${user.name}" (${user.email})?`)) {
      try {
        await onDeleteUser(user.id);
        setFeedback({ type: 'success', message: `Usuário "${user.name}" excluído.` });
      } catch (err) {
        setFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Erro ao excluir usuário.',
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
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Gestão de Usuários & Acessos
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Área do Administrador
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Crie e gerencie os logins de acesso para Gerentes de loja e Dono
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

        {/* Feedback message */}
        {feedback && (
          <div
            className={`px-5 py-3 flex items-center justify-between text-xs font-semibold border-b ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600" />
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

        {/* Content Body: Split into New User Form + User List */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Form to add user (5 cols) */}
          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
              <UserPlus className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-800">Novo Usuário</h3>
            </div>

            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nome Completo
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="ex: Roberto (Dono) ou Carlos (Gerente)"
                    required
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  E-mail de Login
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ex: gerente.botafogo@crepelocks.com"
                    required
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Senha Provisória
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="ex: 123456 ou senhaforte"
                    required
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Perfil de Acesso (Cargo)
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                >
                  <option value="gerente">Gerente (Acesso à loja selecionada)</option>
                  <option value="dono">Dono / Proprietário (Acesso a todas as lojas & CMV)</option>
                  <option value="admin">Administrador (Controle total do sistema)</option>
                </select>
              </div>

              {role === 'gerente' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Loja Atribuída ao Gerente
                  </label>
                  <select
                    value={assignedStore}
                    onChange={(e) => setAssignedStore(e.target.value as StoreId | 'all')}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg text-slate-800 font-semibold focus:outline-hidden focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.tag})
                      </option>
                    ))}
                    <option value="all">Todas as Lojas (Acesso Livre)</option>
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isSubmitting ? 'Salvando...' : 'Cadastrar Usuário'}</span>
              </button>
            </form>
          </div>

          {/* User List Table (7 cols) */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <span>Usuários Cadastrados</span>
                <span className="bg-slate-200 text-slate-700 text-xs px-2 py-0.5 rounded-full font-mono">
                  {users.length}
                </span>
              </h3>
              <span className="text-[11px] text-slate-400">
                Sincronizado via Firebase
              </span>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {users.map((u) => {
                const isMaster = u.id === 'master_admin';
                const isCurrent = u.id === currentUserId;
                const isEditingThisPassword = editingUserId === u.id;

                return (
                  <div
                    key={u.id}
                    className={`p-3 rounded-xl border transition-all ${
                      isCurrent
                        ? 'bg-emerald-50/50 border-emerald-300 ring-1 ring-emerald-400/40'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                            u.role === 'admin'
                              ? 'bg-rose-100 text-rose-700'
                              : u.role === 'dono'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {u.name ? u.name.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-800">
                              {u.name}
                            </span>
                            {isCurrent && (
                              <span className="text-[10px] bg-emerald-600 text-white font-semibold px-1.5 py-0.2 rounded">
                                Você
                              </span>
                            )}
                            {isMaster && (
                              <span className="text-[10px] bg-slate-800 text-white font-mono px-1.5 py-0.2 rounded">
                                Principal
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {u.email}
                          </p>
                        </div>
                      </div>

                      {/* Role & Store Badges */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            u.role === 'admin'
                              ? 'bg-rose-100 text-rose-800'
                              : u.role === 'dono'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {u.role === 'admin' ? 'Admin' : u.role === 'dono' ? 'Dono' : 'Gerente'}
                        </span>

                        <span className="text-[10px] bg-slate-100 text-slate-700 font-medium px-2 py-0.5 rounded-full border border-slate-200">
                          {u.assignedStore === 'all'
                            ? 'Todas as Lojas'
                            : stores.find((s) => s.id === u.assignedStore)?.name || u.assignedStore}
                        </span>
                      </div>
                    </div>

                    {/* Inline password editor */}
                    {isEditingThisPassword ? (
                      <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center gap-2">
                        <KeyRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <input
                          type="text"
                          value={newPasswordForUser}
                          onChange={(e) => setNewPasswordForUser(e.target.value)}
                          placeholder="Digite a nova senha"
                          className="flex-1 px-2.5 py-1 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:outline-hidden"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePassword(u.id)}
                          className="px-2.5 py-1 bg-emerald-600 text-white text-xs font-bold rounded hover:bg-emerald-700 cursor-pointer flex items-center gap-1"
                        >
                          <Save className="w-3 h-3" />
                          <span>Salvar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUserId(null);
                            setNewPasswordForUser('');
                          }}
                          className="px-2 py-1 text-slate-500 hover:text-slate-800 text-xs cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-mono">
                          Senha atual:{' '}
                          <span className="text-slate-700 font-semibold">
                            {u.password || '••••••'}
                          </span>
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingUserId(u.id);
                              setNewPasswordForUser(u.password || '');
                            }}
                            className="text-emerald-700 hover:text-emerald-900 font-semibold flex items-center gap-1 cursor-pointer"
                            title="Alterar senha"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Mudar Senha</span>
                          </button>

                          {!isMaster && (
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              className="text-rose-600 hover:text-rose-800 font-semibold flex items-center gap-1 cursor-pointer ml-2"
                              title="Excluir usuário"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Excluir</span>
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
            Você está logado como Administrador. Gerentes terão acesso à sua respectiva loja.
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

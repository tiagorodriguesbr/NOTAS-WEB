import { Invoice, InvoiceStatus } from '../types';

export function formatCurrencyBRL(value: number): string {
  if (isNaN(value)) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

export function formatDateBR(dateStr: string | undefined): string {
  if (!dateStr) return '-';
  // Handles YYYY-MM-DD
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export function getMonthYearLabel(yearMonthStr: string): string {
  // Format: "YYYY-MM"
  const [year, month] = yearMonthStr.split('-');
  const monthIdx = parseInt(month, 10) - 1;
  const monthName = MONTH_NAMES_PT[monthIdx] || month;
  return `${monthName} / ${year}`;
}

export function getTodayISODate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentYearMonth(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Calculates effective status:
 * If status is 'a_pagar' and dueDate is before today, it's overdue ('vencido')
 */
export function getEffectiveStatus(invoice: Invoice): InvoiceStatus {
  if (invoice.status === 'pago') return 'pago';
  const today = getTodayISODate();
  if (invoice.dueDate && invoice.dueDate < today) {
    return 'vencido';
  }
  return invoice.status || 'a_pagar';
}

export function getDaysOverdue(dueDate: string): number {
  const today = new Date(getTodayISODate()).getTime();
  const due = new Date(dueDate).getTime();
  const diffTime = today - due;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
}

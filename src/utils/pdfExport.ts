import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Invoice, StoreId, STORES, StoreInfo, MonthFilterMode } from '../types';
import { formatCurrencyBRL, formatDateBR, getMonthYearLabel, getEffectiveStatus } from './formatters';

interface ExportReportOptions {
  invoices: Invoice[];
  storeId: StoreId | 'all';
  selectedMonth: string;
  monthFilterMode: MonthFilterMode;
  userEmail?: string | null;
  storeSales?: number;
  ifoodSales?: number;
  storesList?: StoreInfo[];
}

export function generateInvoiceReportPDF({
  invoices,
  storeId,
  selectedMonth,
  monthFilterMode,
  userEmail,
  storeSales = 0,
  ifoodSales = 0,
  storesList = STORES,
}: ExportReportOptions) {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const storeInfo = storesList.find((s) => s.id === storeId);
  const storeTitle = storeId === 'all' ? 'TODAS AS LOJAS (CONSOLIDADO)' : (storeInfo?.name.toUpperCase() || 'LOJA');
  const monthLabel = getMonthYearLabel(selectedMonth);
  const modeLabel =
    monthFilterMode === 'entry'
      ? 'MÊS DE COMPRA / ENTRADA DA NOTA'
      : 'MÊS DE VENCIMENTO / CONTAS A PAGAR';

  // Calculate totals
  const totalAmount = invoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const paidInvoices = invoices.filter((i) => getEffectiveStatus(i) === 'pago');
  const totalPaid = paidInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const pendingInvoices = invoices.filter((i) => getEffectiveStatus(i) === 'a_pagar');
  const totalPending = pendingInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const overdueInvoices = invoices.filter((i) => getEffectiveStatus(i) === 'vencido');
  const totalOverdue = overdueInvoices.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  // Total Revenue & CMV
  const totalRevenue = (Number(storeSales) || 0) + (Number(ifoodSales) || 0);
  const cmvRate = totalRevenue > 0 ? (totalAmount / totalRevenue) * 100 : null;

  // Brand Header
  doc.setFillColor(27, 85, 47); // Excel dark forest green
  doc.rect(0, 0, 297, 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('PLANILHA FISCAL - RELATÓRIO DE NOTAS DE FORNECEDORES & CMV', 14, 10);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`UNIDADE: ${storeTitle}   |   REFERÊNCIA: ${monthLabel.toUpperCase()}   |   CRITÉRIO: ${modeLabel}`, 14, 17);

  const now = new Date();
  const emitDate = `${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  doc.text(`Emitido em: ${emitDate}`, 283, 17, { align: 'right' });

  // Summary Cards Box
  doc.setFillColor(245, 247, 250);
  doc.roundedRect(14, 28, 269, 18, 2, 2, 'F');
  doc.setDrawColor(220, 226, 235);
  doc.roundedRect(14, 28, 269, 18, 2, 2, 'D');

  // Mini summary metrics
  doc.setTextColor(50, 60, 70);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');

  // Total
  doc.text('TOTAL DE NOTAS', 20, 34);
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${invoices.length} registro(s)`, 20, 41);

  // Valor Geral
  doc.setFontSize(8);
  doc.setTextColor(50, 60, 70);
  doc.text('VALOR TOTAL', 75, 34);
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrencyBRL(totalAmount), 75, 41);

  // A Pagar
  doc.setFontSize(8);
  doc.setTextColor(180, 83, 9); // Amber
  doc.text('A PAGAR', 135, 34);
  doc.setFontSize(11);
  doc.setTextColor(180, 83, 9);
  doc.text(`${formatCurrencyBRL(totalPending)} (${pendingInvoices.length})`, 135, 41);

  // Pago
  doc.setFontSize(8);
  doc.setTextColor(21, 128, 61); // Green
  doc.text('PAGO', 195, 34);
  doc.setFontSize(11);
  doc.setTextColor(21, 128, 61);
  doc.text(`${formatCurrencyBRL(totalPaid)} (${paidInvoices.length})`, 195, 41);

  // Vencido
  doc.setFontSize(8);
  doc.setTextColor(185, 28, 28); // Red
  doc.text('VENCIDO', 245, 34);
  doc.setFontSize(11);
  doc.setTextColor(185, 28, 28);
  doc.text(`${formatCurrencyBRL(totalOverdue)} (${overdueInvoices.length})`, 245, 41);

  // Table Data
  const tableRows = invoices.map((inv, idx) => {
    const effStatus = getEffectiveStatus(inv);
    let statusText = 'A PAGAR';
    if (effStatus === 'pago') statusText = 'PAGO';
    if (effStatus === 'vencido') statusText = 'VENCIDO';

    const storeTag = storesList.find((s) => s.id === inv.storeId)?.tag || inv.storeId;

    return [
      String(idx + 1),
      storeTag,
      inv.invoiceCode || '-',
      inv.supplierName || '-',
      formatDateBR(inv.entryDate),
      formatDateBR(inv.dueDate),
      formatCurrencyBRL(Number(inv.amount) || 0),
      inv.barcode || '-',
      statusText,
    ];
  });

  autoTable(doc, {
    startY: 50,
    head: [
      [
        '#',
        'LOJA',
        'CÓD. NOTA',
        'FORNECEDOR',
        'ENTRADA',
        'VENCIMENTO',
        'VALOR (R$)',
        'CÓDIGO DE BARRAS / BOLETO',
        'STATUS',
      ],
    ],
    body: tableRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      overflow: 'linebreak',
      lineColor: [210, 215, 220],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [33, 115, 70], // Excel green header
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'left',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 12, halign: 'center' },
      2: { cellWidth: 22, halign: 'center' },
      3: { cellWidth: 50 },
      4: { cellWidth: 20, halign: 'center' },
      5: { cellWidth: 20, halign: 'center' },
      6: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 92, fontSize: 6.5 },
      8: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 8) {
        const text = String(data.cell.raw);
        if (text === 'PAGO') {
          data.cell.styles.textColor = [21, 128, 61];
        } else if (text === 'VENCIDO') {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.textColor = [180, 83, 9];
        }
      }
    },
    margin: { left: 14, right: 14, bottom: 25 },
  });

  // Footer Signatures Box on the last page
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerY = pageHeight - 16;

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');

  // Signatures
  doc.setDrawColor(180, 190, 200);
  doc.line(20, footerY - 5, 90, footerY - 5);
  doc.text('Conferência Financeira / Responsável Loja', 55, footerY, { align: 'center' });

  doc.line(120, footerY - 5, 190, footerY - 5);
  doc.text('Aprovação de Pagamento / Diretoria', 155, footerY, { align: 'center' });

  doc.text(
    `Gerado por Planilha Fiscal Multilojas ${userEmail ? `(${userEmail})` : ''}`,
    283,
    footerY,
    { align: 'right' }
  );

  // Save PDF
  const filename = `Relatorio_Notas_${storeId}_${selectedMonth}_${monthFilterMode}.pdf`;
  doc.save(filename);
}

export function exportToCSV(invoices: Invoice[], storeId: string, month: string, storesList: StoreInfo[] = STORES) {
  const headers = [
    'Loja',
    'Numero da Nota',
    'Fornecedor',
    'Data de Entrada',
    'Data de Vencimento',
    'Valor (R$)',
    'Codigo de Barras / Boleto',
    'Status',
    'Data de Pagamento',
    'Observacoes',
  ];

  const rows = invoices.map((inv) => {
    const store = storesList.find((s) => s.id === inv.storeId)?.name || inv.storeId;
    return [
      `"${store}"`,
      `"${inv.invoiceCode || ''}"`,
      `"${(inv.supplierName || '').replace(/"/g, '""')}"`,
      `"${formatDateBR(inv.entryDate)}"`,
      `"${formatDateBR(inv.dueDate)}"`,
      `"${(Number(inv.amount) || 0).toFixed(2).replace('.', ',')}"`,
      `"${inv.barcode || ''}"`,
      `"${getEffectiveStatus(inv)}"`,
      `"${formatDateBR(inv.paidAt)}"`,
      `"${(inv.notes || '').replace(/"/g, '""')}"`,
    ].join(';');
  });

  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `Planilha_Notas_${storeId}_${month}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

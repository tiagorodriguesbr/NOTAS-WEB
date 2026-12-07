import { Invoice, StoreId, STORES, DuplicateMatch } from '../types';

/**
 * Normalizes barcode or linha digitável by removing spaces, periods, dashes, slashes.
 */
export function normalizeBarcode(code: string): string {
  if (!code) return '';
  return code.replace(/[^0-9A-Za-z]/g, '').trim();
}

/**
 * Formats a clean linha digitável or barcode for readability.
 * E.g., 47 digits: XXXXX.XXXXX XXXXX.XXXXXX XXXXX.XXXXXX X XXXXXXXXXXXXXX
 */
export function formatBarcodeDisplay(raw: string): string {
  const clean = normalizeBarcode(raw);
  if (clean.length === 47) {
    // Boleto bancário linha digitável: 5+5 + 5+6 + 5+6 + 1 + 14
    return `${clean.slice(0, 5)}.${clean.slice(5, 10)} ${clean.slice(10, 15)}.${clean.slice(15, 21)} ${clean.slice(21, 26)}.${clean.slice(26, 32)} ${clean.slice(32, 33)} ${clean.slice(33)}`;
  }
  if (clean.length === 48) {
    // Concessionárias / arrecadação: 12+12+12+12
    return `${clean.slice(0, 12)} ${clean.slice(12, 24)} ${clean.slice(24, 36)} ${clean.slice(36, 48)}`;
  }
  if (clean.length === 44) {
    // Código de barras 44 posições
    return `${clean.slice(0, 4)}.${clean.slice(4, 9)}.${clean.slice(9, 19)}.${clean.slice(19, 24)}...`;
  }
  return raw;
}

/**
 * Checks if a given barcode already exists in invoices list.
 * Identifies whether duplicate is in the same store (CRITICAL: double payment risk!)
 * or across other stores.
 */
export function checkDuplicateBarcode(
  barcodeToTest: string,
  currentStoreId: StoreId,
  allInvoices: Invoice[],
  excludeInvoiceId?: string,
  storesList: { id: string; name: string }[] = STORES
): DuplicateMatch {
  const clean = normalizeBarcode(barcodeToTest);
  if (!clean || clean.length < 5) {
    return { isDuplicate: false, matchType: 'none' };
  }

  // Find matching invoice
  const match = allInvoices.find(
    (inv) => inv.id !== excludeInvoiceId && normalizeBarcode(inv.barcode) === clean
  );

  if (!match) {
    return { isDuplicate: false, matchType: 'none' };
  }

  const matchedStore = storesList.find((s) => s.id === match.storeId);
  const matchType = match.storeId === currentStoreId ? 'same_store' : 'other_store';

  return {
    isDuplicate: true,
    matchType,
    matchedInvoice: match,
    matchedStoreName: matchedStore?.name || match.storeId,
  };
}

/**
 * Audio feedback for scanner (beep sound)
 */
export function playBeep(type: 'success' | 'warning' | 'error' = 'success') {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'success') {
      osc.frequency.setValueAtTime(1200, ctx.currentTime);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.12);
    } else if (type === 'warning') {
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.25);
    } else {
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.35);
    }
  } catch {
    // Ignore audio failures if browser blocks autoplay
  }
}

/**
 * If user scans NF-e 44 digit access key or boleto, attempt to parse helpful data:
 * - NF-e (44 digits): extract invoice number (digits 25 to 34)
 * - Boleto bancário (47 digits): extract value if present at the end
 */
export function parseScannedBarcode(raw: string): {
  normalized: string;
  detectedInvoiceCode?: string;
  detectedAmount?: number;
  detectedDueDate?: string;
  detectedType: 'nfe_key' | 'boleto' | 'generic';
} {
  const clean = normalizeBarcode(raw);

  // NF-e 44 digit access key
  // Digits: 2 (UF) + 4 (AAMM) + 14 (CNPJ) + 2 (mod) + 3 (serie) + 9 (num NF) + 1 (tpEmis) + 8 (codigo) + 1 (DV)
  if (clean.length === 44 && !clean.startsWith('8')) {
    const nfNumberRaw = clean.substring(25, 34);
    const nfNum = parseInt(nfNumberRaw, 10).toString();
    return {
      normalized: clean,
      detectedInvoiceCode: nfNum,
      detectedType: 'nfe_key',
    };
  }

  // Boleto Bancário 47 digits
  if (clean.length === 47) {
    // Last 14 digits: 4 digits date factor + 10 digits amount (cents)
    const factorStr = clean.substring(33, 37);
    const amountStr = clean.substring(37, 47);
    let detectedAmount: number | undefined;
    let detectedDueDate: string | undefined;

    const amountInt = parseInt(amountStr, 10);
    if (!isNaN(amountInt) && amountInt > 0) {
      detectedAmount = amountInt / 100;
    }

    const factor = parseInt(factorStr, 10);
    // Base date FEBRABAN: 1997-10-07
    if (!isNaN(factor) && factor > 1000) {
      const baseDate = new Date(1997, 9, 7);
      baseDate.setDate(baseDate.getDate() + factor);
      // Handle factor reset cycle if year is past 2025
      if (baseDate.getFullYear() < 2022) {
        baseDate.setDate(baseDate.getDate() + 9000);
      }
      detectedDueDate = baseDate.toISOString().slice(0, 10);
    }

    return {
      normalized: clean,
      detectedAmount,
      detectedDueDate,
      detectedType: 'boleto',
    };
  }

  return {
    normalized: clean,
    detectedType: 'generic',
  };
}

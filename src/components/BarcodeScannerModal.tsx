import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, QrCode, Keyboard, X, AlertTriangle, CheckCircle, Volume2 } from 'lucide-react';
import { playBeep, parseScannedBarcode, checkDuplicateBarcode } from '../utils/barcode';
import { Invoice, StoreId, StoreInfo } from '../types';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBarcodeCaptured: (barcode: string, extraData?: { detectedInvoiceCode?: string; detectedAmount?: number; detectedDueDate?: string }) => void;
  currentStoreId: StoreId;
  stores: StoreInfo[];
  allInvoices: Invoice[];
}

export const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onBarcodeCaptured,
  currentStoreId,
  stores,
  allInvoices,
}) => {
  const [activeTab, setActiveTab] = useState<'camera' | 'usb'>('usb');
  const [usbInput, setUsbInput] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCameraScanning, setIsCameraScanning] = useState(false);
  const [scannedDuplicateWarning, setScannedDuplicateWarning] = useState<string | null>(null);
  const usbInputRef = useRef<HTMLInputElement>(null);
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    if (isOpen && activeTab === 'usb') {
      setTimeout(() => usbInputRef.current?.focus(), 150);
    }
  }, [isOpen, activeTab]);

  // Handle Camera scanning with html5-qrcode
  useEffect(() => {
    if (!isOpen || activeTab !== 'camera') {
      stopCamera();
      return;
    }

    const startCamera = async () => {
      setCameraError(null);
      setIsCameraScanning(true);
      try {
        const qrCodeId = 'reader-video-container';
        const scanner = new Html5Qrcode(qrCodeId);
        html5QrCodeRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 15,
            qrbox: { width: 320, height: 180 },
            aspectRatio: 1.777,
          },
          (decodedText) => {
            handleCapturedCode(decodedText);
          },
          () => {
            // scan failure per frame - normal
          }
        );
      } catch (err) {
        console.warn('Camera start error:', err);
        setCameraError(
          'Não foi possível acessar a câmera. Verifique as permissões ou use a aba "Leitor Óptico / Teclado".'
        );
        setIsCameraScanning(false);
      }
    };

    startCamera();

    return () => {
      stopCamera();
    };
  }, [isOpen, activeTab]);

  const stopCamera = async () => {
    if (html5QrCodeRef.current) {
      try {
        if (html5QrCodeRef.current.isScanning) {
          await html5QrCodeRef.current.stop();
        }
        await html5QrCodeRef.current.clear();
      } catch {
        // ignore cleanup error
      }
      html5QrCodeRef.current = null;
    }
    setIsCameraScanning(false);
  };

  const handleCapturedCode = (rawCode: string) => {
    const parsed = parseScannedBarcode(rawCode);
    const dupCheck = checkDuplicateBarcode(parsed.normalized, currentStoreId, allInvoices, undefined, stores);

    if (dupCheck.isDuplicate) {
      playBeep('warning');
      const storeName = dupCheck.matchedStoreName || dupCheck.matchedInvoice?.storeId;
      const nfNum = dupCheck.matchedInvoice?.invoiceCode || 's/n';
      const supplier = dupCheck.matchedInvoice?.supplierName || '';
      setScannedDuplicateWarning(
        `ALERTA DE DUPLICATA: Este código de barras já foi cadastrado na Loja ${storeName} (NF: ${nfNum} - ${supplier})! Para evitar pagamento dobrado, verifique a nota.`
      );
    } else {
      playBeep('success');
      setScannedDuplicateWarning(null);
    }

    // Call callback
    onBarcodeCaptured(parsed.normalized, {
      detectedInvoiceCode: parsed.detectedInvoiceCode,
      detectedAmount: parsed.detectedAmount,
      detectedDueDate: parsed.detectedDueDate,
    });

    onClose();
  };

  const handleUsbKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (usbInput.trim()) {
        handleCapturedCode(usbInput.trim());
      }
    }
  };

  if (!isOpen) return null;

  const currentStore = stores.find((s) => s.id === currentStoreId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-semibold text-base leading-tight">Leitor de Código de Barras</h3>
              <p className="text-xs text-slate-300">
                Loja Ativa: <span className="font-medium text-emerald-300">{currentStore?.name}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-4 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('usb')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'usb'
                ? 'border-emerald-600 text-emerald-700 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Keyboard className="w-4 h-4" />
            Leitor Óptico / Pistola USB
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              activeTab === 'camera'
                ? 'border-emerald-600 text-emerald-700 bg-white rounded-t-lg shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Camera className="w-4 h-4" />
            Câmera Web / Celular
          </button>
        </div>

        {/* Tab Contents */}
        <div className="p-6">
          {activeTab === 'usb' && (
            <div className="space-y-4">
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-900 flex items-start gap-2.5">
                <Volume2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Modo Leitor USB / Pistola Laser Ativo</p>
                  <p className="mt-0.5 text-emerald-800">
                    Aponte o leitor de código de barras físico para o boleto ou DANFE da nota fiscal. O leitor preencherá e enviará automaticamente ao teclar Enter.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Aguardando leitura ou digitação:
                </label>
                <div className="relative">
                  <input
                    ref={usbInputRef}
                    type="text"
                    value={usbInput}
                    onChange={(e) => setUsbInput(e.target.value)}
                    onKeyDown={handleUsbKeyDown}
                    placeholder="Bipe com o leitor ou cole a linha digitável..."
                    className="w-full px-3.5 py-3 text-sm font-mono border-2 border-emerald-500 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-400 bg-emerald-50/20 text-slate-900"
                    autoFocus
                  />
                  <span className="absolute right-3 top-3 text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-mono">
                    Pronto
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Suporta código de barras de boleto (47/48 dígitos) e chave de acesso DANFE NF-e (44 dígitos).
                </p>
              </div>

              {scannedDuplicateWarning && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <p className="font-medium">{scannedDuplicateWarning}</p>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!usbInput.trim()}
                  onClick={() => handleCapturedCode(usbInput.trim())}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs"
                >
                  Confirmar Código
                </button>
              </div>
            </div>
          )}

          {activeTab === 'camera' && (
            <div className="space-y-4">
              <div className="relative bg-slate-950 rounded-lg overflow-hidden flex flex-col items-center justify-center min-h-[240px]">
                <div id="reader-video-container" className="w-full h-full"></div>
                {cameraError ? (
                  <div className="p-4 text-center text-xs text-red-300 max-w-xs">
                    <AlertTriangle className="w-8 h-8 text-red-400 mx-auto mb-2" />
                    {cameraError}
                  </div>
                ) : (
                  isCameraScanning && (
                    <div className="absolute top-2 left-2 bg-emerald-600/90 text-white text-[10px] px-2 py-0.5 rounded font-medium flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>
                      Escaneando pela câmera...
                    </div>
                  )
                )}
              </div>
              <p className="text-center text-xs text-slate-500">
                Alinhe o código de barras ou QR code dentro da mira da câmera.
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const install = async (): Promise<'installed' | 'dismissed' | 'guide'> => {
    if (!deferredPrompt) return 'guide';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return 'installed';
      }
      return 'dismissed';
    } catch {
      return 'guide';
    }
  };

  return { isInstallable: !!deferredPrompt, isInstalled, isIOS, isAndroid, install };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const up = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  return isOnline;
}

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  label?: string;
  className?: string;
}> = ({ compact = false, label = 'Descargar', className = '' }) => {
  const { isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically hide once the PWA is installed and running in standalone mode
  if (isInstalled) return null;

  const handleClick = async () => {
    const result = await install();
    if (result === 'guide') {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F5B700] text-[#0B1F3A] font-extrabold whitespace-nowrap shrink-0 hover:bg-[#FACC15] active:scale-[0.98] transition-all cursor-pointer ${
          compact ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm'
        } ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{label}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-[#0B1F3A] shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-[#0B1F3A] text-[#F5B700] flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold leading-tight">
                    Descargar RutaGas
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isIOS
                      ? 'Instalación en iPhone / iPad'
                      : isAndroid
                      ? 'Instalación en Android'
                      : 'Instalar aplicación en tu dispositivo'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar guía de instalación"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Toca el botón <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5" /> Compartir</strong> en la barra de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Desliza hacia abajo y selecciona <strong>Agregar a inicio</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Confirma tocando <strong>Agregar</strong> y tendrás RutaGas como app en tu pantalla.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Abre el menú <strong className="inline-flex items-center gap-0.5"><MoreVertical className="w-3.5 h-3.5" /> opciones</strong> de Chrome o tu navegador.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Toca <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-[#0B1F3A] text-[#F5B700] text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    En Android también se descarga en un toque cuando abres la app directamente en Chrome.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-11 rounded-xl bg-[#0B1F3A] text-white text-sm font-bold hover:bg-[#102A4C] transition-colors cursor-pointer"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-2 rounded-xl bg-[#0B1F3A] text-white px-4 py-2.5 text-xs font-medium shadow-lg">
      <WifiOff className="w-4 h-4 text-[#F5B700] shrink-0" />
      <span>Sin conexión — usando datos guardados en este dispositivo</span>
    </div>
  );
};

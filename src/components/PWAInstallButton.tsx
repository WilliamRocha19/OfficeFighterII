import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { sound } from '../game/sound';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent;
    const iosDevice =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setIsIOS(iosDevice);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIOSModal(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (isInstalled) return null;
  if (!deferredPrompt && !isIOS) return null;

  const handleInstallClick = async () => {
    sound.unlock();
    sound.menuSelect();
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
    } else if (isIOS) {
      setShowIOSModal(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        title="Instalar Office Fighter II como App"
        className="pixel-arcade-btn flex items-center gap-2 px-3.5 h-[44px] bg-[#0b1224] border-cyan-400 text-cyan-300 hover:bg-cyan-400 hover:text-black cursor-pointer font-arcade text-[10px] tracking-wide whitespace-nowrap"
      >
        <Download size={16} />
        <span>INSTALAR APP</span>
      </button>

      {showIOSModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-6"
          onClick={() => setShowIOSModal(false)}
        >
          <div
            className="pixel-arcade-panel bg-[#0a0d16] border-[4px] border-cyan-400 shadow-[8px_8px_0_#000] max-w-[540px] w-full p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-center gap-4 mb-5">
              <img
                src="/app_icon.png?v=3"
                alt="Office Fighter II"
                className="w-16 h-16 border-[3px] border-amber-400 shadow-[3px_3px_0_#000] pixelated"
              />
              <div className="text-left">
                <p className="font-arcade text-[15px] text-amber-300 arcade-text-shadow-sm">
                  INSTALAR APP
                </p>
                <p className="font-arcade text-[10px] text-cyan-300 mt-1.5">
                  IPHONE / IPAD (SAFARI)
                </p>
              </div>
            </div>

            <div className="bg-black/85 border-[3px] border-slate-600 p-4 text-left space-y-3.5 mb-5">
              <p className="font-arcade text-[11px] text-white leading-relaxed">
                1. TOQUE EM <span className="text-cyan-300">COMPARTILHAR</span> NA BARRA DO SAFARI.
              </p>
              <p className="font-arcade text-[11px] text-white leading-relaxed">
                2. ROLE E TOQUE EM <span className="text-amber-300">ADICIONAR A TELA DE INICIO</span>.
              </p>
              <p className="font-arcade text-[10px] text-slate-300 leading-relaxed">
                3. ABRA PELO ICONE NA TELA INICIAL EM MODO ARCADE TELA CHEIA!
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                sound.unlock();
                sound.menuBack();
                setShowIOSModal(false);
              }}
              className="pixel-arcade-btn w-full py-3 font-arcade text-[12px] text-black bg-[#facc15] border-white cursor-pointer"
            >
              ENTENDI
            </button>
          </div>
        </div>
      )}
    </>
  );
};

import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { isInstalledPwaMode, isIOSDevice } from '../game/device';
import { sound } from '../game/sound';
import { IOSInstallModal } from './IOSInstallModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => isInstalledPwaMode());
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);

  useEffect(() => {
    if (isInstalledPwaMode()) {
      setIsInstalled(true);
      return;
    }

    setIsIOS(isIOSDevice());

    const mq = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      if (isInstalledPwaMode()) {
        setIsInstalled(true);
        setShowIOSModal(false);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIOSModal(false);
    };

    mq.addEventListener?.('change', handleDisplayModeChange);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      mq.removeEventListener?.('change', handleDisplayModeChange);
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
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
        className="pixel-arcade-btn flex items-center gap-2.5 px-4 h-[56px] bg-[#0b1224] border-cyan-400 text-cyan-300 hover:bg-cyan-400 hover:text-black cursor-pointer font-arcade text-[11px] tracking-wide whitespace-nowrap"
      >
        <Download size={20} />
        <span>INSTALAR APP</span>
      </button>

      <IOSInstallModal
        open={showIOSModal}
        reason="install"
        onClose={() => setShowIOSModal(false)}
      />
    </>
  );
};

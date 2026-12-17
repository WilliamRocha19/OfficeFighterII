import React from 'react';
import { createPortal } from 'react-dom';
import { getIOSBrowserKind } from '../game/device';
import { sound } from '../game/sound';

interface IOSInstallModalProps {
  open: boolean;
  reason: 'install' | 'fullscreen';
  onClose: () => void;
}

export const IOSInstallModal: React.FC<IOSInstallModalProps> = ({
  open,
  reason,
  onClose,
}) => {
  if (!open || typeof document === 'undefined') return null;

  const browser = getIOSBrowserKind();
  const isFullscreenReason = reason === 'fullscreen';

  const browserBadge =
    browser === 'safari'
      ? 'IPHONE / IPAD (SAFARI)'
      : browser === 'chrome'
        ? 'IPHONE / IPAD (CHROME)'
        : browser === 'edge'
          ? 'IPHONE / IPAD (EDGE)'
          : browser === 'firefox'
            ? 'IPHONE / IPAD (FIREFOX)'
            : 'NAVEGADOR INTERNO (IOS)';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/85 flex items-center justify-center p-4 sm:p-6 select-none"
      style={{
        paddingTop: 'max(16px, env(safe-area-inset-top))',
        paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(16px, env(safe-area-inset-left))',
        paddingRight: 'max(16px, env(safe-area-inset-right))',
      }}
      onClick={onClose}
    >
      <div
        className="pixel-arcade-panel bg-[#0a0d16] border-[4px] border-cyan-400 shadow-[8px_8px_0_#000] max-w-[460px] w-full p-5 sm:p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center gap-3.5 mb-4">
          <img
            src="/app_icon.png?v=3"
            alt="Office Fighter II"
            className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 border-[3px] border-amber-400 shadow-[3px_3px_0_#000] pixelated"
          />
          <div className="text-left min-w-0">
            <p className="font-arcade text-[13px] sm:text-[15px] text-amber-300 arcade-text-shadow-sm leading-snug">
              {isFullscreenReason ? 'TELA CHEIA NO IOS' : 'INSTALAR APP'}
            </p>
            <p className="font-arcade text-[9px] sm:text-[10px] text-cyan-300 mt-1.5">
              {browserBadge}
            </p>
          </div>
        </div>

        {isFullscreenReason && (
          <p className="font-arcade text-[9px] sm:text-[10px] text-amber-200 leading-relaxed mb-3.5 text-left bg-[#171107] border-2 border-amber-500/70 p-2.5">
            NO IPHONE, A TELA CHEIA REAL SEM BARRAS FUNCIONA ABRINDO O JOGO COMO APP NA TELA DE INICIO:
          </p>
        )}

        <div className="bg-black/85 border-[3px] border-slate-600 p-3.5 sm:p-4 text-left space-y-3 mb-5">
          {browser === 'inapp' ? (
            <>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                1. TOQUE NO MENU E ESCOLHA <span className="text-cyan-300">ABRIR NO SAFARI</span>.
              </p>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                2. NO SAFARI, TOQUE EM <span className="text-cyan-300">COMPARTILHAR</span> E DEPOIS EM <span className="text-amber-300">ADICIONAR A TELA DE INICIO</span>.
              </p>
              <p className="font-arcade text-[9px] sm:text-[10px] text-slate-300 leading-relaxed">
                3. ABRA PELO ICONE NA TELA INICIAL EM MODO ARCADE TELA CHEIA!
              </p>
            </>
          ) : browser === 'safari' ? (
            <>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                1. TOQUE EM <span className="text-cyan-300">COMPARTILHAR</span> (QUADRADO COM SETA) NA BARRA DO SAFARI.
              </p>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                2. ROLE E TOQUE EM <span className="text-amber-300">ADICIONAR A TELA DE INICIO</span>.
              </p>
              <p className="font-arcade text-[9px] sm:text-[10px] text-slate-300 leading-relaxed">
                3. ABRA PELO ICONE NA TELA INICIAL EM MODO ARCADE TELA CHEIA!
              </p>
            </>
          ) : (
            <>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                1. TOQUE EM <span className="text-cyan-300">COMPARTILHAR</span> NA BARRA SUPERIOR DO NAVEGADOR.
              </p>
              <p className="font-arcade text-[10px] sm:text-[11px] text-white leading-relaxed">
                2. TOQUE EM <span className="text-amber-300">ADICIONAR A TELA DE INICIO</span> (SE NAO APARECER, ABRA NO SAFARI).
              </p>
              <p className="font-arcade text-[9px] sm:text-[10px] text-slate-300 leading-relaxed">
                3. ABRA PELO ICONE NA TELA INICIAL EM MODO ARCADE TELA CHEIA!
              </p>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            sound.unlock();
            sound.menuBack();
            onClose();
          }}
          className="pixel-arcade-btn w-full py-3.5 font-arcade text-[12px] text-black bg-[#facc15] border-white cursor-pointer"
        >
          ENTENDI
        </button>
      </div>
    </div>,
    document.body
  );
};

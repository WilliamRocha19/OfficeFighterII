import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isInstalledPwaMode } from '../game/device';
import { sound } from '../game/sound';

interface TopCornerControlsProps {
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  translucent?: boolean;
}

/**
 * Vertical top-right stack of large 92x92 square arcade utility buttons:
 * 1) Som (Mute)
 * 2) Controle (Virtual Touch Controls)
 * 3) Tela Cheia (Fullscreen — hidden ONLY when genuinely launched as an installed PWA,
 *    and NEVER hidden while native browser fullscreen is active)
 */
export const TopCornerControls: React.FC<TopCornerControlsProps> = ({
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  isFullscreen,
  onToggleFullscreen,
  translucent = false,
}) => {
  const [installedPwa, setInstalledPwa] = useState(() => isInstalledPwaMode());

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onChange = () => setInstalledPwa(isInstalledPwaMode());
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const showFullscreenButton = !installedPwa || isFullscreen;
  const containerOpacity = translucent
    ? 'opacity-50 hover:opacity-95 active:opacity-100 transition-opacity duration-150'
    : 'opacity-100';

  return (
    <div
      className={`pointer-events-auto absolute top-3 right-3 z-50 flex flex-col gap-2.5 ${containerOpacity}`}
    >
      {/* 1. SOM */}
      <button
        type="button"
        onClick={() => {
          sound.unlock();
          onToggleMute();
        }}
        title={isMuted ? 'Ativar Som' : 'Silenciar'}
        className={`pixel-arcade-btn flex flex-col items-center justify-center gap-1.5 w-[92px] h-[92px] border-[4px] cursor-pointer ${
          isMuted
            ? translucent
              ? 'bg-[#2a0c12]/70 border-red-400 text-red-300'
              : 'bg-[#2a0c12] border-red-400 text-red-300'
            : translucent
              ? 'bg-[#0b1224]/65 border-slate-300 text-slate-100 hover:border-amber-400 hover:text-amber-300'
              : 'bg-[#0b1224]/95 border-slate-300 text-slate-100 hover:border-amber-400 hover:text-amber-300'
        }`}
      >
        {isMuted ? <VolumeX size={38} /> : <Volume2 size={38} />}
        <span className="font-arcade text-[9px] leading-none tracking-tight">
          {isMuted ? 'MUDO' : 'SOM'}
        </span>
      </button>

      {/* 2. CONTROLE */}
      <button
        type="button"
        onClick={() => {
          sound.unlock();
          sound.menuMove();
          onToggleTouchControls();
        }}
        title={
          touchControlsEnabled
            ? 'Ocultar Controles Virtuais'
            : 'Mostrar Controles Virtuais'
        }
        className={`pixel-arcade-btn flex flex-col items-center justify-center gap-1.5 w-[92px] h-[92px] border-[4px] cursor-pointer ${
          touchControlsEnabled
            ? translucent
              ? 'bg-[#0b2b52]/70 border-sky-400 text-sky-300'
              : 'bg-[#0b2b52]/95 border-sky-400 text-sky-300'
            : translucent
              ? 'bg-[#0b1224]/65 border-slate-300 text-slate-100 hover:border-amber-400 hover:text-amber-300'
              : 'bg-[#0b1224]/95 border-slate-300 text-slate-100 hover:border-amber-400 hover:text-amber-300'
        }`}
      >
        <Gamepad2 size={38} />
        <span className="font-arcade text-[9px] leading-none tracking-tight">
          CTRL
        </span>
      </button>

      {/* 3. TELA CHEIA (hidden ONLY in true installed PWA mode; always shown when exiting active fullscreen) */}
      {showFullscreenButton && (
        <button
          type="button"
          onClick={() => {
            sound.unlock();
            onToggleFullscreen();
          }}
          title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
          className={`pixel-arcade-btn flex flex-col items-center justify-center gap-1.5 w-[92px] h-[92px] border-[4px] cursor-pointer ${
            isFullscreen
              ? translucent
                ? 'bg-[#2b1f05]/75 border-amber-300 text-amber-200 hover:bg-amber-400 hover:text-black'
                : 'bg-[#2b1f05]/95 border-amber-300 text-amber-200 hover:bg-amber-400 hover:text-black'
              : translucent
                ? 'bg-[#0b1224]/65 border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black'
                : 'bg-[#0b1224]/95 border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black'
          }`}
        >
          {isFullscreen ? <Minimize2 size={38} /> : <Maximize2 size={38} />}
          <span className="font-arcade text-[9px] leading-none tracking-tight">
            {isFullscreen ? 'SAIR' : 'TELA'}
          </span>
        </button>
      )}
    </div>
  );
};

interface BackCornerButtonProps {
  onClick: () => void;
  label?: string;
}

/**
 * Large 92x92 square Voltar/Sair button in top-left corner matching TopCornerControls size.
 */
export const BackCornerButton: React.FC<BackCornerButtonProps> = ({
  onClick,
  label = 'VOLTAR',
}) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    className="pointer-events-auto absolute top-3 left-3 z-50 pixel-arcade-btn flex flex-col items-center justify-center gap-1.5 w-[92px] h-[92px] border-[4px] bg-[#0b1224]/95 border-slate-300 text-white hover:border-amber-300 hover:text-amber-300 cursor-pointer"
  >
    <ArrowLeft size={38} />
    <span className="font-arcade text-[9px] leading-none tracking-tight">
      {label}
    </span>
  </button>
);

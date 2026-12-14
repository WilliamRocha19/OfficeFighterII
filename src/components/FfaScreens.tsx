import React, { useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Gamepad2,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { sound } from '../game/sound';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  FFA_KO_TARGET,
  GameAssets,
  VirtualUiInputHandler,
} from '../game/types';
import { PixelText } from './PixelText';

interface FfaScreenChromeProps {
  assets: GameAssets;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
}

const FfaTopBar: React.FC<FfaScreenChromeProps> = ({
  onBack,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
}) => (
  <div className="relative z-30 h-[52px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-3 flex items-center justify-between">
    <button
      type="button"
      onClick={() => {
        sound.unlock();
        sound.menuBack();
        onBack();
      }}
      className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-white hover:border-amber-300 hover:text-amber-300 font-arcade text-[11px] cursor-pointer whitespace-nowrap"
    >
      <ArrowLeft size={18} />
      <span>VOLTAR</span>
    </button>

    <div className="font-arcade text-[10px] tracking-wider text-amber-300 arcade-text-shadow-sm">
      MODO ARENA 2.5D
    </div>

    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          sound.unlock();
          onToggleFullscreen();
        }}
        title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
        className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[10px] cursor-pointer whitespace-nowrap"
      >
        {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        <span>{isFullscreen ? 'SAIR' : 'TELA CHEIA'}</span>
      </button>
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
        className={`flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn cursor-pointer ${
          touchControlsEnabled
            ? 'bg-[#0b2748] border-sky-400 text-sky-300'
            : 'bg-[#0d162c] border-[#64748b] text-slate-200 hover:border-amber-300 hover:text-amber-300'
        }`}
      >
        <Gamepad2 size={20} />
      </button>
      <button
        type="button"
        onClick={onToggleMute}
        title={isMuted ? 'Ativar Som' : 'Silenciar'}
        className="flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-slate-100 hover:border-amber-300 hover:text-amber-300 cursor-pointer"
      >
        {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
    </div>
  </div>
);

interface FfaSetupScreenProps extends FfaScreenChromeProps {
  playerCount: number;
  cpuDifficulty: CpuDifficulty;
  onChangePlayerCount: (count: number) => void;
  onConfirm: () => void;
  isOverlayOpen: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const FfaSetupScreen: React.FC<FfaSetupScreenProps> = ({
  assets,
  playerCount,
  cpuDifficulty,
  onChangePlayerCount,
  onConfirm,
  onBack,
  isOverlayOpen,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});
  const cpuDiffLabel = CPU_DIFFICULTY_LABELS[cpuDifficulty];

  const stepCount = (delta: -1 | 1) => {
    const next = Math.max(3, Math.min(8, playerCount + delta));
    if (next !== playerCount) {
      sound.unlock();
      sound.menuMove();
      onChangePlayerCount(next);
    }
  };

  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'up' || action === 'right') {
        stepCount(1);
      } else if (action === 'down' || action === 'left') {
        stepCount(-1);
      } else if (action === 'kick') {
        sound.menuBack();
        onBack();
      } else if (
        action === 'punch' ||
        action === 'heavy' ||
        action === 'special' ||
        action === 'start'
      ) {
        sound.menuSelect();
        onConfirm();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  });

  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (e.code === 'Escape' || e.code === 'KeyH') {
        sound.unlock();
        sound.menuBack();
        onBack();
      } else if (
        e.code === 'ArrowUp' ||
        e.code === 'KeyW' ||
        e.code === 'ArrowRight' ||
        e.code === 'KeyD'
      ) {
        stepCount(1);
      } else if (
        e.code === 'ArrowDown' ||
        e.code === 'KeyS' ||
        e.code === 'ArrowLeft' ||
        e.code === 'KeyA'
      ) {
        stepCount(-1);
      } else if (
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'KeyG'
      ) {
        sound.unlock();
        sound.menuSelect();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#050814] select-none">
      <img
        src={assets.arenaUrls32.escritorio}
        alt="Arena"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-30"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(4,7,18,0.8) 0%, rgba(5,9,22,0.72) 50%, rgba(2,4,12,0.92) 100%)',
        }}
      />

      <FfaTopBar
        assets={assets}
        onBack={onBack}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
      />

      {/* CENTER SETUP WORKSPACE — Large portrait-friendly touch targets */}
      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-8 gap-6">
        <PixelText
          text="FREE-FOR-ALL"
          nativeSize={18}
          scale={4}
          italic={true}
          slantStep={2}
          colors={['#FFFFFF', '#FFE838', '#FF7700', '#CC1100']}
          outlineColor="#080C18"
          shadowColor="#080C18"
          shadowOffset={2}
          align="center"
        />

        <div className="pixel-arcade-panel !border-amber-400 bg-[#090d1c]/95 w-[680px] max-w-[94%] px-8 py-6 flex flex-col items-center gap-5 shadow-[8px_8px_0_#000]">
          <div className="font-arcade text-[18px] text-sky-300 arcade-text-shadow-sm tracking-wider">
            JOGADORES
          </div>

          <div className="flex items-center justify-center gap-7">
            <button
              type="button"
              onClick={() => stepCount(-1)}
              disabled={playerCount <= 3}
              aria-label="Diminuir Jogadores"
              className="pixel-arcade-btn w-[92px] h-[88px] flex flex-col items-center justify-center gap-1 bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
            >
              <ChevronDown size={36} strokeWidth={3} />
              <span className="font-arcade text-[10px]">MENOS</span>
            </button>

            <div className="w-[152px] h-[112px] bg-[#040712] border-4 border-white shadow-[6px_6px_0_#000] flex items-center justify-center">
              <PixelText
                text={String(playerCount)}
                nativeSize={18}
                scale={4}
                colors={['#FFFFFF', '#FEF08A', '#F59E0B']}
                outlineColor="#080C18"
                shadowColor="#080C18"
                shadowOffset={2}
                align="center"
              />
            </div>

            <button
              type="button"
              onClick={() => stepCount(1)}
              disabled={playerCount >= 8}
              aria-label="Aumentar Jogadores"
              className="pixel-arcade-btn w-[92px] h-[88px] flex flex-col items-center justify-center gap-1 bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp size={36} strokeWidth={3} />
              <span className="font-arcade text-[10px]">MAIS</span>
            </button>
          </div>

          <div className="font-arcade text-[12px] text-slate-200 arcade-text-shadow-sm text-center tabular-nums">
            1 HUMANO + {playerCount - 1} CPUs ({cpuDiffLabel}) · META:{' '}
            {FFA_KO_TARGET} K.O.s
          </div>
        </div>

        <div className="flex items-center justify-center gap-5">
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuSelect();
              onConfirm();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-9 py-4 font-arcade text-[17px] cursor-pointer whitespace-nowrap"
          >
            ▶ ESCOLHER LUTADOR
          </button>

          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onBack();
            }}
            className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-white hover:border-amber-300 hover:text-amber-300 px-7 py-4 font-arcade text-[15px] cursor-pointer whitespace-nowrap"
          >
            VOLTAR
          </button>
        </div>
      </div>

      {/* FOOTER HINT */}
      <div className="relative z-20 pb-3.5 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#090d1c] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm flex items-center justify-center gap-4">
          <span>SETAS / ▲▼: QTD (3 A 8)</span>
          <span className="text-slate-500">|</span>
          <span>ENTER / G: AVANCAR</span>
          <span className="text-slate-500">|</span>
          <span>SHIFT: CONTROLES</span>
        </div>
      </div>
    </div>
  );
};

interface FfaOnlineSoonScreenProps extends FfaScreenChromeProps {
  isOverlayOpen: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const FfaOnlineSoonScreen: React.FC<FfaOnlineSoonScreenProps> = ({
  assets,
  onBack,
  isOverlayOpen,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      if (
        action === 'punch' ||
        action === 'kick' ||
        action === 'heavy' ||
        action === 'special' ||
        action === 'start'
      ) {
        sound.unlock();
        sound.menuBack();
        onBack();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  });

  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Escape' ||
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'KeyG' ||
        e.code === 'KeyH'
      ) {
        e.preventDefault();
        sound.unlock();
        sound.menuBack();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#050814] select-none">
      <img
        src={assets.arenaUrls32.escritorio}
        alt="Arena"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-25"
      />
      <div className="absolute inset-0 bg-[#050814]/84" />

      <FfaTopBar
        assets={assets}
        onBack={onBack}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
      />

      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-8 gap-7">
        <PixelText
          text="FREE-FOR-ALL"
          nativeSize={18}
          scale={4}
          italic={true}
          slantStep={2}
          colors={['#FFFFFF', '#FFE838', '#FF7700', '#CC1100']}
          outlineColor="#080C18"
          shadowColor="#080C18"
          shadowOffset={2}
          align="center"
        />

        <div className="pixel-arcade-panel !border-sky-400 bg-[#090d1c]/95 px-10 py-9 text-center max-w-[780px] shadow-[8px_8px_0_#000] flex flex-col items-center gap-7">
          <div className="font-arcade text-[24px] text-amber-300 arcade-text-shadow leading-relaxed">
            FREE-FOR-ALL ONLINE — EM BREVE
          </div>

          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onBack();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-10 py-4 font-arcade text-[18px] cursor-pointer whitespace-nowrap"
          >
            ▶ VOLTAR
          </button>
        </div>
      </div>

      <div className="relative z-20 pb-3.5 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#090d1c] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm">
          ENTER / ESC: VOLTAR &nbsp;|&nbsp; SHIFT: CONTROLES
        </div>
      </div>
    </div>
  );
};

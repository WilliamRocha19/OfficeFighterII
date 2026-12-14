import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { ASSET_URLS } from '../game/roster';
import { sound } from '../game/sound';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  GameAssets,
  GameMode,
  VirtualUiInputHandler,
} from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  assets: GameAssets;
  cpuDifficulty: CpuDifficulty;
  onChangeCpuDifficulty: (difficulty: CpuDifficulty) => void;
  onSelectMode: (mode: GameMode) => void;
  onOpenOnlineLobby: () => void;
  onOpenControls: () => void;
  isOverlayOpen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

const DIFFICULTY_OPTIONS: CpuDifficulty[] = ['facil', 'medio', 'dificil'];

type MainMenuItem = {
  id: 'ARCADE_CPU' | 'PVP_MENU' | 'BONUS_MENU';
  label: string;
};

const MAIN_ITEMS: MainMenuItem[] = [
  { id: 'ARCADE_CPU', label: '1P VS CPU' },
  { id: 'PVP_MENU', label: 'PVP' },
  { id: 'BONUS_MENU', label: 'FASE BONUS (KWID)' },
];

type PvpMenuItem = {
  id: 'PVP_LOCAL' | 'PVP_ONLINE' | 'BACK';
  label: string;
};

const PVP_ITEMS: PvpMenuItem[] = [
  { id: 'PVP_LOCAL', label: 'PVP LOCAL (1 PC)' },
  { id: 'PVP_ONLINE', label: 'PVP ONLINE (2 TELAS)' },
  { id: 'BACK', label: 'VOLTAR' },
];

type BonusMenuItem = {
  id: 'BONUS_1P' | 'BONUS_2P' | 'BACK';
  label: string;
};

const BONUS_ITEMS: BonusMenuItem[] = [
  { id: 'BONUS_1P', label: '1P VS KWID' },
  { id: 'BONUS_2P', label: '2P VS KWID' },
  { id: 'BACK', label: 'VOLTAR' },
];

type SubMenuType = 'MAIN' | 'PVP' | 'BONUS';

export const TitleScreen: React.FC<TitleScreenProps> = ({
  assets,
  cpuDifficulty,
  onChangeCpuDifficulty,
  onSelectMode,
  onOpenOnlineLobby,
  onOpenControls,
  isOverlayOpen,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
}) => {
  const [subMenu, setSubMenu] = useState<SubMenuType>('MAIN');
  const [cursor, setCursor] = useState(0);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  const items =
    subMenu === 'PVP'
      ? PVP_ITEMS
      : subMenu === 'BONUS'
        ? BONUS_ITEMS
        : MAIN_ITEMS;
  const backdropUrl = assets.arenaUrls32.escritorio;

  const stepDifficulty = useCallback(
    (delta: -1 | 1) => {
      const idx = DIFFICULTY_OPTIONS.indexOf(cpuDifficulty);
      const nextIdx = Math.max(
        0,
        Math.min(DIFFICULTY_OPTIONS.length - 1, idx + delta)
      );
      const next = DIFFICULTY_OPTIONS[nextIdx];
      if (next && next !== cpuDifficulty) {
        sound.unlock();
        sound.menuMove();
        onChangeCpuDifficulty(next);
      }
    },
    [cpuDifficulty, onChangeCpuDifficulty]
  );

  const returnToMain = useCallback(() => {
    sound.menuBack();
    const targetCursor = subMenu === 'PVP' ? 1 : 2;
    setSubMenu('MAIN');
    setCursor(targetCursor);
  }, [subMenu]);

  const activateIndex = useCallback(
    (idx: number) => {
      sound.unlock();
      if (subMenu === 'MAIN') {
        const item = MAIN_ITEMS[idx];
        sound.menuSelect();
        if (item.id === 'PVP_MENU') {
          setSubMenu('PVP');
          setCursor(0);
        } else if (item.id === 'BONUS_MENU') {
          setSubMenu('BONUS');
          setCursor(0);
        } else {
          onSelectMode(item.id);
        }
      } else if (subMenu === 'PVP') {
        const item = PVP_ITEMS[idx];
        if (item.id === 'BACK') {
          returnToMain();
        } else if (item.id === 'PVP_ONLINE') {
          sound.menuSelect();
          onOpenOnlineLobby();
        } else {
          sound.menuSelect();
          onSelectMode('PVP');
        }
      } else {
        const item = BONUS_ITEMS[idx];
        if (item.id === 'BACK') {
          returnToMain();
        } else {
          sound.menuSelect();
          onSelectMode(item.id);
        }
      }
    },
    [onOpenOnlineLobby, onSelectMode, returnToMain, subMenu]
  );

  // DuckStation virtual controller support in portrait mode
  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'up') {
        sound.menuMove();
        setCursor((c) => (c - 1 + items.length) % items.length);
      } else if (action === 'down') {
        sound.menuMove();
        setCursor((c) => (c + 1) % items.length);
      } else if (action === 'left' && subMenu === 'MAIN') {
        stepDifficulty(-1);
      } else if (action === 'right' && subMenu === 'MAIN') {
        stepDifficulty(1);
      } else if (action === 'kick' && subMenu !== 'MAIN') {
        returnToMain();
      } else if (
        action === 'punch' ||
        action === 'kick' ||
        action === 'special' ||
        action === 'start'
      ) {
        activateIndex(cursor);
      }
    };

    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  }, [
    activateIndex,
    cursor,
    isOverlayOpen,
    items.length,
    returnToMain,
    stepDifficulty,
    subMenu,
    virtualInputRef,
  ]);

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
      if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        sound.unlock();
        sound.menuMove();
        setCursor((prev) => (prev - 1 + items.length) % items.length);
      } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
        sound.unlock();
        sound.menuMove();
        setCursor((prev) => (prev + 1) % items.length);
      } else if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        if (subMenu === 'MAIN') {
          stepDifficulty(-1);
        }
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        if (subMenu === 'MAIN') {
          stepDifficulty(1);
        }
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyG') {
        e.preventDefault();
        activateIndex(cursor);
      } else if (e.code === 'Escape' && subMenu !== 'MAIN') {
        returnToMain();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#04060d] select-none">
      {/* Equalized Pixel-Grid Arena Backdrop */}
      <img
        src={backdropUrl}
        alt="Cenário Escritório Mesa Única"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated"
      />
      {/* Darker Epic Arcade Contrast Scrim (~65%) */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(3,5,14,0.74) 0%, rgba(4,7,18,0.62) 48%, rgba(2,4,12,0.88) 100%)',
        }}
      />

      {/* TOP ARCADE CABINET BAR — Large Touch-Friendly 32-BIT Buttons */}
      <div className="relative z-30 flex items-center justify-between px-5 pt-3">
        <div className="flex items-center gap-2.5">
          <div className="px-3 h-[42px] flex items-center bg-[#090d1c] border-[3px] border-slate-500 shadow-[3px_3px_0_#000] font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm tracking-wider">
            CREDIT 09
          </div>
          <PWAInstallButton />
        </div>

        <button
          type="button"
          onClick={() => {
            sound.unlock();
            onToggleFullscreen();
          }}
          title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
          className="pixel-arcade-btn flex items-center gap-2.5 px-4 h-[44px] bg-[#0b1224] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black cursor-pointer font-arcade text-[11px] tracking-wide whitespace-nowrap"
        >
          {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          <span>{isFullscreen ? 'SAIR TELA CHEIA' : 'TELA CHEIA'}</span>
        </button>

        <div className="flex items-center gap-2.5">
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
            className={`pixel-arcade-btn flex items-center justify-center w-[46px] h-[44px] cursor-pointer ${
              touchControlsEnabled
                ? 'bg-[#0b2b52] border-sky-400 text-sky-300'
                : 'bg-[#0b1224] border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={21} />
          </button>
          <button
            type="button"
            onClick={() => onToggleMute()}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="pixel-arcade-btn flex items-center justify-center w-[46px] h-[44px] bg-[#0b1224] border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300 cursor-pointer"
          >
            {isMuted ? <VolumeX size={21} /> : <Volume2 size={21} />}
          </button>
        </div>
      </div>

      {/* CENTER HERO: NATIVE PIXEL-ART LOGO + CLEAN MENU */}
      <div className="relative z-30 flex flex-col items-center justify-center flex-1 px-6">
        <div className="w-full flex flex-col items-center -mt-8 mb-3">
          <img
            src={ASSET_URLS.appLogo}
            alt="OFFICE FIGHTER II"
            referrerPolicy="no-referrer"
            draggable={false}
            className="w-[600px] max-w-[92%] max-h-[338px] h-auto object-contain pixelated select-none pointer-events-none"
          />

          {/* Compact Single Subtitle */}
          <h2 className="font-arcade text-amber-300 text-[15px] tracking-[0.14em] text-center arcade-text-shadow -mt-5">
            A BATALHA DA MESA UNICA
          </h2>
        </div>

        {/* CLEAN DESCRIPTION-FREE ARCADE MENU OPTIONS */}
        <div className="w-[540px] flex flex-col gap-3 mt-2">
          {subMenu === 'PVP' && (
            <div className="text-center font-arcade text-[11px] text-sky-300 arcade-text-shadow-sm mb-0.5">
              PVP — ESCOLHA LOCAL OU ONLINE
            </div>
          )}
          {subMenu === 'BONUS' && (
            <div className="text-center font-arcade text-[11px] text-amber-300 arcade-text-shadow-sm mb-0.5">
              FASE BONUS — ESCOLHA O MODO KWID
            </div>
          )}

          {items.map((item, idx) => {
            const selected = cursor === idx;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => {
                  if (cursor !== idx) {
                    setCursor(idx);
                    sound.menuMove();
                  }
                }}
                onClick={() => activateIndex(idx)}
                className={`pixel-arcade-btn w-full px-6 py-3.5 cursor-pointer flex items-center justify-center gap-4 ${
                  selected
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#090d1c] border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                <span
                  className={`font-arcade text-[14px] ${
                    selected ? 'text-black animate-arcade-blink' : 'opacity-0'
                  }`}
                >
                  ▶
                </span>
                <span
                  className={`font-arcade text-[16px] tracking-wider whitespace-nowrap ${
                    selected ? 'text-black' : 'text-white arcade-text-shadow-sm'
                  }`}
                >
                  {item.label}
                </span>
                <span
                  className={`font-arcade text-[14px] ${
                    selected ? 'text-black animate-arcade-blink' : 'opacity-0'
                  }`}
                >
                  ◀
                </span>
              </button>
            );
          })}
        </div>

        {/* COMPACT 32-BIT ARCADE SELECTOR: DIFICULDADE CPU */}
        {subMenu === 'MAIN' && (
          <div className="mt-5 px-4 py-2 bg-[#090d1c] border-[3px] border-amber-400 shadow-[4px_4px_0_#000] flex items-center gap-3.5">
            <span className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm whitespace-nowrap">
              DIFICULDADE CPU:
            </span>

            <div className="flex items-center gap-2">
              {DIFFICULTY_OPTIONS.map((diff) => {
                const active = cpuDifficulty === diff;
                const activeClass =
                  diff === 'facil'
                    ? 'bg-[#22c55e] border-white text-black'
                    : diff === 'medio'
                      ? 'pixel-btn-active border-white text-black'
                      : 'bg-[#ef4444] border-white text-white';
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => {
                      sound.unlock();
                      if (cpuDifficulty !== diff) {
                        sound.menuMove();
                        onChangeCpuDifficulty(diff);
                      }
                    }}
                    className={`pixel-arcade-btn px-3 py-1.5 font-arcade text-[10px] cursor-pointer whitespace-nowrap ${
                      active
                        ? activeClass
                        : 'bg-[#121a30] border-slate-500 text-slate-300 hover:border-amber-300 hover:text-white'
                    }`}
                  >
                    [ {CPU_DIFFICULTY_LABELS[diff]} ]
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM RETRO BITMAP CONTROL FOOTER */}
      <div className="relative z-30 pb-3.5 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#090d1c] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm flex items-center justify-center gap-4">
          <span>W/S OU SETAS: MENU</span>
          <span className="text-slate-500">|</span>
          <span>ENTER: JOGAR</span>
          <span className="text-slate-500">|</span>
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuSelect();
              onOpenControls();
            }}
            className="text-amber-300 hover:text-yellow-200 cursor-pointer"
          >
            [SHIFT] CONTROLES
          </button>
        </div>
      </div>
    </div>
  );
};

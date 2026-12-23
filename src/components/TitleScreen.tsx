import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { BackCornerButton, TopCornerControls } from './TopCornerControls';

interface TitleScreenProps {
  assets: GameAssets;
  cpuDifficulty: CpuDifficulty;
  onChangeCpuDifficulty: (difficulty: CpuDifficulty) => void;
  onSelectMode: (mode: GameMode) => void;
  onOpenOnlineLobby: () => void;
  onOpenFfaSetup: () => void;
  onOpenFfaOnlineSoon: () => void;
  onStartMission16Host: () => void;
  onOpenMission16Join: () => void;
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
  id:
    | 'ARCADE_CPU'
    | 'MISSION_16C_MENU'
    | 'PVP_ONLINE'
    | 'FFA_MENU'
    | 'BONUS_1P';
  label: string;
};

const MAIN_ITEMS: MainMenuItem[] = [
  { id: 'ARCADE_CPU', label: '1P VS CPU' },
  { id: 'MISSION_16C_MENU', label: 'MISSAO 16°C' },
  { id: 'PVP_ONLINE', label: 'PVP ONLINE' },
  { id: 'FFA_MENU', label: 'FREE-FOR-ALL' },
  { id: 'BONUS_1P', label: 'FASE BONUS (KWID)' },
];

type FfaMenuItem = {
  id: 'FFA_OFFLINE' | 'FFA_ONLINE';
  label: string;
};

const FFA_ITEMS: FfaMenuItem[] = [
  { id: 'FFA_OFFLINE', label: 'OFFLINE' },
  { id: 'FFA_ONLINE', label: 'ONLINE' },
];

type M16MenuItem = {
  id: 'M16_HOST' | 'M16_JOIN';
  label: string;
};

const M16_ITEMS: M16MenuItem[] = [
  { id: 'M16_HOST', label: 'INICIAR MISSAO' },
  { id: 'M16_JOIN', label: 'ENTRAR NA MISSAO' },
];

type SubMenuType = 'MAIN' | 'FFA' | 'M16';

export const TitleScreen: React.FC<TitleScreenProps> = ({
  assets,
  cpuDifficulty,
  onChangeCpuDifficulty,
  onSelectMode,
  onOpenOnlineLobby,
  onOpenFfaSetup,
  onOpenFfaOnlineSoon,
  onStartMission16Host,
  onOpenMission16Join,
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
    subMenu === 'FFA' ? FFA_ITEMS : subMenu === 'M16' ? M16_ITEMS : MAIN_ITEMS;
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
    const targetCursor = subMenu === 'M16' ? 1 : 3;
    setSubMenu('MAIN');
    setCursor(targetCursor);
  }, [subMenu]);

  const activateIndex = useCallback(
    (idx: number) => {
      sound.unlock();
      if (subMenu === 'MAIN') {
        const item = MAIN_ITEMS[idx];
        sound.menuSelect();
        if (item.id === 'PVP_ONLINE') {
          onOpenOnlineLobby();
        } else if (item.id === 'MISSION_16C_MENU') {
          setSubMenu('M16');
          setCursor(0);
        } else if (item.id === 'FFA_MENU') {
          setSubMenu('FFA');
          setCursor(0);
        } else {
          onSelectMode(item.id);
        }
      } else if (subMenu === 'M16') {
        const item = M16_ITEMS[idx];
        sound.menuSelect();
        if (item.id === 'M16_HOST') {
          onStartMission16Host();
        } else {
          onOpenMission16Join();
        }
      } else {
        const item = FFA_ITEMS[idx];
        sound.menuSelect();
        if (item.id === 'FFA_OFFLINE') {
          onOpenFfaSetup();
        } else {
          onOpenFfaOnlineSoon();
        }
      }
    },
    [
      onOpenFfaOnlineSoon,
      onOpenFfaSetup,
      onOpenMission16Join,
      onOpenOnlineLobby,
      onSelectMode,
      onStartMission16Host,
      subMenu,
    ]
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

      {/* TOP-LEFT LARGE VOLTAR BUTTON (92x92 square) ON SUBMENUS */}
      {subMenu !== 'MAIN' && (
        <BackCornerButton
          onClick={() => {
            sound.unlock();
            returnToMain();
          }}
        />
      )}

      {/* TOP-LEFT CREDIT / PWA INSTALL STRIP */}
      <div
        className={`absolute top-3 z-40 flex items-center gap-2.5 ${
          subMenu !== 'MAIN' ? 'left-[116px]' : 'left-3'
        }`}
      >
        {subMenu === 'MAIN' && (
          <div className="px-3.5 h-[56px] flex items-center bg-[#090d1c] border-[3px] border-slate-500 shadow-[3px_3px_0_#000] font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm tracking-wider">
            CREDIT 09
          </div>
        )}
        <PWAInstallButton />
      </div>

      {/* TOP-RIGHT VERTICAL STACK: SOM -> CONTROLE -> TELA CHEIA (92x92 squares) */}
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* CENTER HERO: NATIVE PIXEL-ART LOGO + CLEAN MENU */}
      <div className="relative z-30 flex flex-col items-center justify-center flex-1 px-[120px] pt-8">
        <div
          className={`w-full flex flex-col items-center ${
            subMenu === 'MAIN' ? '-mt-4 mb-1' : '-mt-6 mb-3'
          }`}
        >
          <img
            src={ASSET_URLS.appLogo}
            alt="OFFICE FIGHTER II"
            referrerPolicy="no-referrer"
            draggable={false}
            className={`h-auto object-contain pixelated select-none pointer-events-none ${
              subMenu === 'MAIN'
                ? 'w-[445px] max-w-[88%] max-h-[212px]'
                : 'w-[580px] max-w-[92%] max-h-[310px]'
            }`}
          />

          {/* Compact Single Subtitle */}
          <h2
            className={`font-arcade text-amber-300 tracking-[0.14em] text-center arcade-text-shadow ${
              subMenu === 'MAIN' ? 'text-[12px] -mt-3' : 'text-[15px] -mt-4.5'
            }`}
          >
            A BATALHA DA MESA UNICA
          </h2>
        </div>

        {/* CLEAN DESCRIPTION-FREE ARCADE MENU OPTIONS */}
        <div
          className={`w-[540px] flex flex-col ${
            subMenu === 'MAIN' ? 'gap-2 mt-1.5' : 'gap-3.5 mt-3'
          }`}
        >
          {subMenu === 'FFA' && (
            <div className="text-center font-arcade text-[12px] text-amber-300 arcade-text-shadow-sm mb-1">
              FREE-FOR-ALL — ATE 8 JOGADORES
            </div>
          )}

          {subMenu === 'M16' && (
            <div className="text-center font-arcade text-[12px] text-cyan-300 arcade-text-shadow-sm mb-1">
              MISSAO 16°C · CO-OP DROP-IN (1 A 6 JOGADORES)
            </div>
          )}

          {items.map((item, idx) => {
            const selected = cursor === idx;
            const isSub = subMenu !== 'MAIN';
            const isM16Main = item.id === 'MISSION_16C_MENU';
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
                className={`pixel-arcade-btn w-full px-6 cursor-pointer flex items-center justify-center gap-4 ${
                  isSub ? 'py-5' : 'py-2'
                } ${
                  selected
                    ? 'pixel-btn-active border-white text-black'
                    : isM16Main
                      ? 'bg-[#08172e] border-cyan-400 text-cyan-200 hover:border-amber-400'
                      : 'bg-[#090d1c] border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                <span
                  className={`font-arcade ${
                    isSub ? 'text-[16px]' : 'text-[14px]'
                  } ${selected ? 'text-black animate-arcade-blink' : 'opacity-0'}`}
                >
                  ▶
                </span>
                <span
                  className={`font-arcade tracking-wider whitespace-nowrap ${
                    isSub ? 'text-[20px]' : 'text-[15px]'
                  } ${selected ? 'text-black' : isM16Main ? 'text-cyan-200 arcade-text-shadow-sm' : 'text-white arcade-text-shadow-sm'}`}
                >
                  {item.label}
                </span>
                <span
                  className={`font-arcade ${
                    isSub ? 'text-[16px]' : 'text-[14px]'
                  } ${selected ? 'text-black animate-arcade-blink' : 'opacity-0'}`}
                >
                  ◀
                </span>
              </button>
            );
          })}
        </div>

        {/* COMPACT 32-BIT ARCADE SELECTOR: DIFICULDADE CPU */}
        {subMenu === 'MAIN' && (
          <div className="mt-2.5 px-4 py-1.5 bg-[#090d1c] border-[3px] border-amber-400 shadow-[4px_4px_0_#000] flex items-center gap-3.5">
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

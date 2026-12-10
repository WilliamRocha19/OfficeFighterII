import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../game/sound';
import {
  GameAssets,
  GameMode,
  GraphicMode,
  VirtualUiInputHandler,
} from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  assets: GameAssets;
  graphicMode: GraphicMode;
  onChangeGraphicMode: (mode: GraphicMode) => void;
  onSelectMode: (mode: GameMode) => void;
  onOpenOnlineLobby: () => void;
  onOpenCommandList: () => void;
  isOverlayOpen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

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
  graphicMode,
  onChangeGraphicMode,
  onSelectMode,
  onOpenOnlineLobby,
  onOpenCommandList,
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
  const is16Bit = graphicMode === '16bit';
  const backdropUrl = is16Bit
    ? assets.arenaUrls16.escritorio
    : assets.arenaUrls32.escritorio;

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
        if (graphicMode !== '16bit') {
          sound.menuMove();
          onChangeGraphicMode('16bit');
        }
      } else if (action === 'right' && subMenu === 'MAIN') {
        if (graphicMode !== '32bit') {
          sound.menuMove();
          onChangeGraphicMode('32bit');
        }
      } else if (action === 'select') {
        sound.menuSelect();
        onOpenCommandList();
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
    graphicMode,
    isOverlayOpen,
    items.length,
    onChangeGraphicMode,
    onOpenCommandList,
    returnToMain,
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
        if (subMenu === 'MAIN' && graphicMode !== '16bit') {
          sound.unlock();
          sound.menuMove();
          onChangeGraphicMode('16bit');
        }
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        if (subMenu === 'MAIN' && graphicMode !== '32bit') {
          sound.unlock();
          sound.menuMove();
          onChangeGraphicMode('32bit');
        }
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyG') {
        e.preventDefault();
        activateIndex(cursor);
      } else if (e.code === 'Escape' && subMenu !== 'MAIN') {
        returnToMain();
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        e.preventDefault();
        sound.unlock();
        sound.menuSelect();
        onOpenCommandList();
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
      {/* Subtle CRT Scanline Layer */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 ${
          is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
        }`}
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

      {/* CENTER HERO: GIANT STREET FIGHTER II / ALPHA STYLE LOGO + CLEAN MENU */}
      <div className="relative z-30 flex flex-col items-center justify-center flex-1 px-6">
        {/* Giant Dynamic Slanted 32-BIT Pixel-Stepped Logo (NO thick letter borders, dramatic shadow + pixel brush slash) */}
        <div className="w-[930px] flex flex-col items-center mb-4">
          <svg
            viewBox="0 0 960 225"
            className="w-full h-auto overflow-visible"
            aria-label="OFFICE FIGHTER II"
          >
            <defs>
              {/* Stepped horizontal 32-BIT fire bands for FIGHTER */}
              <linearGradient id="sf32FireSteps" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fef9c3" />
                <stop offset="22%" stopColor="#fef9c3" />
                <stop offset="22%" stopColor="#facc15" />
                <stop offset="52%" stopColor="#facc15" />
                <stop offset="52%" stopColor="#f97316" />
                <stop offset="78%" stopColor="#f97316" />
                <stop offset="78%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#dc2626" />
              </linearGradient>

              {/* Stepped horizontal 32-BIT chrome/gold bands for OFFICE */}
              <linearGradient id="sf32TopSteps" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="28%" stopColor="#ffffff" />
                <stop offset="28%" stopColor="#fef08a" />
                <stop offset="62%" stopColor="#fef08a" />
                <stop offset="62%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#f59e0b" />
              </linearGradient>

              {/* Dramatic blazing crimson/gold stepped bands for oversized II */}
              <linearGradient id="sf32RomanSteps" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="25%" stopColor="#fef08a" />
                <stop offset="25%" stopColor="#f97316" />
                <stop offset="55%" stopColor="#f97316" />
                <stop offset="55%" stopColor="#ef4444" />
                <stop offset="82%" stopColor="#ef4444" />
                <stop offset="82%" stopColor="#991b1b" />
                <stop offset="100%" stopColor="#991b1b" />
              </linearGradient>
            </defs>

            {/* Jagged Pixel-Stepped Brush Slash ripping diagonally behind the logo */}
            <g shapeRendering="crispEdges">
              {/* Outer dark shadow slash */}
              <polygon
                points="32,164 164,142 156,150 480,118 470,126 934,74 912,114 786,128 796,120 422,160 434,152 14,196"
                fill="#000000"
                opacity="0.85"
              />
              {/* Deep red pixel brush stroke */}
              <polygon
                points="22,154 158,132 150,140 474,108 464,116 926,64 904,102 780,116 790,108 416,148 428,140 8,184"
                fill="#b91c1c"
              />
              {/* Bright orange inner pixel energy streak */}
              <polygon
                points="58,154 446,116 896,72 886,90 436,134 44,172"
                fill="#f97316"
              />
              {/* Razor yellow highlight speed line */}
              <polygon
                points="94,152 464,116 878,76 874,82 460,122 88,158"
                fill="#fde047"
              />
              {/* Pixel-brush paint sparks / shards */}
              <rect x="888" y="48" width="24" height="6" fill="#facc15" />
              <rect x="916" y="42" width="14" height="6" fill="#ef4444" />
              <rect x="30" y="188" width="26" height="6" fill="#f97316" />
              <rect x="14" y="196" width="14" height="6" fill="#facc15" />
            </g>

            {/* Slanted Aggressive Arcade Typography (NO hard outline stroke on letters — dramatic diagonal drop shadows instead!) */}
            <g transform="translate(46, 0) skewX(-13)">
              {/* OFFICE — Deep diagonal shadow layers */}
              <text
                x="398"
                y="88"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="66"
                fill="#000000"
                letterSpacing="6"
              >
                OFFICE
              </text>
              <text
                x="392"
                y="82"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="66"
                fill="#7f1d1d"
                letterSpacing="6"
              >
                OFFICE
              </text>
              {/* OFFICE — Crisp stepped 32-bit fill */}
              <text
                x="386"
                y="76"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="66"
                fill="url(#sf32TopSteps)"
                letterSpacing="6"
              >
                OFFICE
              </text>

              {/* FIGHTER — Deep diagonal shadow layers */}
              <text
                x="344"
                y="186"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="82"
                fill="#000000"
                letterSpacing="2"
              >
                FIGHTER
              </text>
              <text
                x="336"
                y="178"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="82"
                fill="#7f1d1d"
                letterSpacing="2"
              >
                FIGHTER
              </text>
              {/* FIGHTER — Crisp stepped 32-bit fire fill */}
              <text
                x="328"
                y="170"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="82"
                fill="url(#sf32FireSteps)"
                letterSpacing="2"
              >
                FIGHTER
              </text>

              {/* Oversized Impactful "II" */}
              <text
                x="780"
                y="196"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="118"
                fill="#000000"
                letterSpacing="-4"
              >
                II
              </text>
              <text
                x="772"
                y="188"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="118"
                fill="#450a0a"
                letterSpacing="-4"
              >
                II
              </text>
              <text
                x="764"
                y="180"
                textAnchor="middle"
                fontFamily="'Press Start 2P', monospace"
                fontSize="118"
                fill="url(#sf32RomanSteps)"
                letterSpacing="-4"
              >
                II
              </text>
            </g>
          </svg>

          {/* Compact Single Subtitle */}
          <h2 className="font-arcade text-amber-300 text-[15px] tracking-[0.14em] text-center arcade-text-shadow -mt-2">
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
                    ? `${
                        is16Bit ? 'bg-[#facc15]' : 'pixel-btn-active'
                      } border-white text-black`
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

        {/* COMPACT 32-BIT ARCADE DIP SWITCH: MODO GRAFICO */}
        {subMenu === 'MAIN' && (
          <div className="mt-5 px-4 py-2 bg-[#090d1c] border-[3px] border-amber-400 shadow-[4px_4px_0_#000] flex items-center gap-3.5">
            <span className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm whitespace-nowrap">
              MODO GRAFICO:
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  sound.unlock();
                  sound.menuMove();
                  onChangeGraphicMode('16bit');
                }}
                className={`pixel-arcade-btn px-3 py-1.5 font-arcade text-[10px] cursor-pointer whitespace-nowrap ${
                  is16Bit
                    ? 'bg-[#facc15] border-white text-black'
                    : 'bg-[#121a30] border-slate-500 text-slate-300 hover:border-amber-300 hover:text-white'
                }`}
              >
                [ 16-BIT ]
              </button>

              <span className="font-arcade text-[10px] text-slate-400">/</span>

              <button
                type="button"
                onClick={() => {
                  sound.unlock();
                  sound.menuMove();
                  onChangeGraphicMode('32bit');
                }}
                className={`pixel-arcade-btn px-3 py-1.5 font-arcade text-[10px] cursor-pointer whitespace-nowrap ${
                  !is16Bit
                    ? 'pixel-bar-sp1 border-white text-black'
                    : 'bg-[#121a30] border-slate-500 text-slate-300 hover:border-sky-300 hover:text-white'
                }`}
              >
                [ 32-BIT ]
              </button>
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
              onOpenCommandList();
            }}
            className="text-amber-300 hover:text-yellow-200 cursor-pointer"
          >
            [SHIFT] LISTA DE ESPECIAIS
          </button>
        </div>
      </div>
    </div>
  );
};

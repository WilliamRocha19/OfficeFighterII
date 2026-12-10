import React, { useEffect, useState } from 'react';
import { Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { sound } from '../game/sound';
import { GameAssets, GameMode, GraphicMode } from '../game/types';

interface TitleScreenProps {
  assets: GameAssets;
  graphicMode: GraphicMode;
  onChangeGraphicMode: (mode: GraphicMode) => void;
  onSelectMode: (mode: GameMode) => void;
  onOpenCommandList: () => void;
  isOverlayOpen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
}

type MainMenuItem = {
  id: 'ARCADE_CPU' | 'PVP' | 'BONUS_MENU';
  label: string;
  desc: string;
};

const MAIN_ITEMS: MainMenuItem[] = [
  {
    id: 'ARCADE_CPU',
    label: '1P VS CPU',
    desc: 'MODO ARCADE CONTRA IA',
  },
  {
    id: 'PVP',
    label: 'PVP (1P VS 2P)',
    desc: 'VERSUS LOCAL · MELHOR DE 3',
  },
  {
    id: 'BONUS_MENU',
    label: 'FASE BONUS (KWID)',
    desc: 'DETONE O KWID DA DIRETORIA',
  },
];

type BonusMenuItem = {
  id: 'BONUS_1P' | 'BONUS_2P' | 'BACK';
  label: string;
  desc: string;
};

const BONUS_ITEMS: BonusMenuItem[] = [
  {
    id: 'BONUS_1P',
    label: '1P VS KWID',
    desc: 'SOLO · 40 SEGUNDOS · 300 HP',
  },
  {
    id: 'BONUS_2P',
    label: '2P VS KWID',
    desc: 'CO-OP · DISPUTA DE PONTOS · 500 HP',
  },
  {
    id: 'BACK',
    label: 'VOLTAR',
    desc: 'RETORNAR AO MENU PRINCIPAL',
  },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  assets,
  graphicMode,
  onChangeGraphicMode,
  onSelectMode,
  onOpenCommandList,
  isOverlayOpen,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
}) => {
  const [inBonusSub, setInBonusSub] = useState(false);
  const [cursor, setCursor] = useState(0);

  const items = inBonusSub ? BONUS_ITEMS : MAIN_ITEMS;
  const is16Bit = graphicMode === '16bit';
  const backdropUrl = is16Bit
    ? assets.arenaUrls16.escritorio
    : assets.arenaUrls32.escritorio;

  const activateIndex = (idx: number) => {
    sound.unlock();
    if (!inBonusSub) {
      const item = MAIN_ITEMS[idx];
      sound.menuSelect();
      if (item.id === 'BONUS_MENU') {
        setInBonusSub(true);
        setCursor(0);
      } else {
        onSelectMode(item.id);
      }
    } else {
      const item = BONUS_ITEMS[idx];
      if (item.id === 'BACK') {
        sound.menuBack();
        setInBonusSub(false);
        setCursor(2);
      } else {
        sound.menuSelect();
        onSelectMode(item.id);
      }
    }
  };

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
        if (!inBonusSub && graphicMode !== '16bit') {
          sound.unlock();
          sound.menuMove();
          onChangeGraphicMode('16bit');
        }
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        if (!inBonusSub && graphicMode !== '32bit') {
          sound.unlock();
          sound.menuMove();
          onChangeGraphicMode('32bit');
        }
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyG') {
        e.preventDefault();
        activateIndex(cursor);
      } else if (e.code === 'Escape' && inBonusSub) {
        sound.menuBack();
        setInBonusSub(false);
        setCursor(2);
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
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#050812] select-none">
      {/* Equalized Pixel-Grid Arena Backdrop (instant 16-BIT vs 32-BIT preview) */}
      <img
        src={backdropUrl}
        alt="Cenário Escritório Mesa Única"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated"
      />
      {/* Arcade darkening vignette */}
      <div
        className="absolute inset-0"
        style={{
          background: is16Bit
            ? 'linear-gradient(180deg, rgba(4,7,18,0.84) 0%, rgba(7,10,22,0.58) 50%, rgba(3,5,14,0.92) 100%)'
            : 'linear-gradient(180deg, rgba(5,9,22,0.78) 0%, rgba(8,12,26,0.52) 50%, rgba(4,6,16,0.9) 100%)',
        }}
      />
      {/* CRT Scanline Layer */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 ${
          is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
        }`}
      />

      {/* TOP ARCADE CABINET BAR */}
      <div className="relative z-30 flex items-center justify-between px-5 pt-3">
        <div className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm tracking-wider">
          CREDIT 09
        </div>

        <button
          type="button"
          onClick={() => {
            sound.unlock();
            onToggleFullscreen();
          }}
          title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
          className="flex items-center gap-2 px-3 py-1.5 bg-[#090d1c] border-2 border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black cursor-pointer font-arcade text-[10px] tracking-wide whitespace-nowrap shadow-[3px_3px_0_#000]"
        >
          {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span>{isFullscreen ? 'SAIR TELA CHEIA' : 'TELA CHEIA'}</span>
        </button>

        <div className="flex items-center gap-2">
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
            className={`flex items-center justify-center w-9 h-9 border-2 cursor-pointer shadow-[3px_3px_0_#000] ${
              touchControlsEnabled
                ? 'bg-[#0b2748] border-sky-400 text-sky-300'
                : 'bg-[#090d1c] border-slate-400 text-slate-200 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={16} />
          </button>
          <button
            type="button"
            onClick={() => onToggleMute()}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-9 h-9 bg-[#090d1c] border-2 border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300 cursor-pointer shadow-[3px_3px_0_#000]"
          >
            {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      {/* CENTER HERO LOGO, MENU & DIP SWITCH */}
      <div className="relative z-30 flex flex-col items-center justify-center flex-1 px-8">
        {/* Bespoke 90s Street Fighter II Style Inline SVG Logo */}
        <div className="w-[670px] flex flex-col items-center mb-4">
          <svg
            viewBox="0 0 820 170"
            className="w-full h-auto drop-shadow-[0_8px_0_rgba(0,0,0,0.95)]"
            aria-label="OFFICE FIGHTER II"
          >
            <defs>
              <linearGradient id="sfGoldFire" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="45%" stopColor="#f59e0b" />
                <stop offset="78%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#b91c1c" />
              </linearGradient>
              <linearGradient id="sfIceChrome" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="45%" stopColor="#7dd3fc" />
                <stop offset="100%" stopColor="#0284c7" />
              </linearGradient>
            </defs>

            <polygon
              points="70,132 775,108 750,144 45,156"
              fill="#b91c1c"
              stroke="#000"
              strokeWidth="4"
            />
            <polygon
              points="85,130 762,109 746,129 68,144"
              fill="#facc15"
            />

            <text
              x="410"
              y="66"
              textAnchor="middle"
              fontFamily="'Press Start 2P', monospace"
              fontSize="52"
              fill={is16Bit ? '#7dd3fc' : 'url(#sfIceChrome)'}
              stroke="#000000"
              strokeWidth="12"
              paintOrder="stroke"
              letterSpacing="4"
            >
              OFFICE
            </text>

            <text
              x="410"
              y="134"
              textAnchor="middle"
              fontFamily="'Press Start 2P', monospace"
              fontSize="60"
              fill={is16Bit ? '#facc15' : 'url(#sfGoldFire)'}
              stroke="#000000"
              strokeWidth="14"
              paintOrder="stroke"
              letterSpacing="2"
            >
              FIGHTER II
            </text>
          </svg>

          <h2 className="font-arcade text-amber-300 text-[16px] tracking-wider text-center arcade-text-shadow -mt-1">
            A BATALHA DA MESA UNICA
          </h2>
          <p className="font-arcade text-sky-200 text-[9px] tracking-wider text-center mt-2 arcade-text-shadow-sm">
            DISPUTA PELO CONTROLE DO AR-CONDICIONADO
          </p>
        </div>

        {/* Arcade Menu Options (100% Solid Straight Borders & Bitmap Font) */}
        <div className="w-[560px] flex flex-col gap-2.5">
          {inBonusSub && (
            <div className="text-center font-arcade text-[11px] text-amber-300 arcade-text-shadow-sm mb-1">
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
                className={`w-full text-left px-5 py-3 border-2 cursor-pointer flex items-center justify-between gap-4 ${
                  selected
                    ? is16Bit
                      ? 'bg-[#f59e0b] border-white text-black shadow-[5px_5px_0_#000]'
                      : 'bg-gradient-to-r from-[#f59e0b] via-[#ea580c] to-[#dc2626] border-yellow-200 text-black shadow-[5px_5px_0_#000]'
                    : 'bg-[#090d1c] border-slate-400 text-white hover:border-amber-400 shadow-[4px_4px_0_#000]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <span
                      className={`font-arcade text-[12px] ${
                        selected ? 'text-black animate-arcade-blink' : 'opacity-0'
                      }`}
                    >
                      ▶
                    </span>
                    <span
                      className={`font-arcade text-[13px] tracking-wide whitespace-nowrap ${
                        selected ? 'text-black' : 'text-white arcade-text-shadow-sm'
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                  <div
                    className={`font-arcade text-[8px] mt-1.5 pl-6 tracking-wide truncate ${
                      selected ? 'text-[#1c1000]' : 'text-slate-300'
                    }`}
                  >
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* ARCADE DIP SWITCH: MODO GRÁFICO [ 16-BIT ] / [ 32-BIT ] */}
        {!inBonusSub && (
          <div className="mt-5 px-4 py-2.5 bg-[#090d1c] border-2 border-amber-400 shadow-[4px_4px_0_#000] flex items-center gap-4">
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
                className={`px-3 py-1.5 border-2 font-arcade text-[10px] cursor-pointer whitespace-nowrap ${
                  is16Bit
                    ? 'bg-[#facc15] border-white text-black shadow-[2px_2px_0_#000]'
                    : 'bg-[#11182c] border-slate-500 text-slate-300 hover:border-amber-300 hover:text-white'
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
                className={`px-3 py-1.5 border-2 font-arcade text-[10px] cursor-pointer whitespace-nowrap ${
                  !is16Bit
                    ? 'bg-[#38bdf8] border-white text-black shadow-[2px_2px_0_#000]'
                    : 'bg-[#11182c] border-slate-500 text-slate-300 hover:border-sky-300 hover:text-white'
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
        <div className="px-4 py-1.5 bg-[#090d1c] border-2 border-slate-500 shadow-[3px_3px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm flex items-center justify-center gap-4">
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

import React, { useEffect, useState } from 'react';
import { Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { ASSET_URLS } from '../game/roster';
import { sound } from '../game/sound';
import { GameMode } from '../game/types';

interface TitleScreenProps {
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
    label: '1P vs CPU',
    desc: 'Modo Arcade contra IA desafiadora pelo Controle do Ar',
  },
  {
    id: 'PVP',
    label: 'PVP (1P vs 2P)',
    desc: 'Versus Local no mesmo teclado (Melhor de 3 Rounds)',
  },
  {
    id: 'BONUS_MENU',
    label: 'FASE BÔNUS (KWID)',
    desc: 'Detone o Kwid Branco na vaga Reservado Diretoria!',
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
    label: '1P vs KWID',
    desc: 'Solo · 40 segundos para transformar o carro em sucata (300 HP)',
  },
  {
    id: 'BONUS_2P',
    label: '2P vs KWID',
    desc: 'Co-op · Detonem juntos e disputem quem faz mais pontos! (500 HP)',
  },
  {
    id: 'BACK',
    label: 'VOLTAR',
    desc: 'Retornar ao menu principal',
  },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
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
    <div className="relative w-full h-full overflow-hidden flex flex-col justify-between">
      {/* Arena Backdrop */}
      <img
        src={ASSET_URLS.arenaEscritorio}
        alt="Cenário Escritório Mesa Única"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated"
      />
      {/* Measured contrast scrim preserving the cold-left vs warm-right office lighting */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#070d1f]/80 via-[#090d1a]/55 to-[#05070e]/92" />

      {/* Top utility row: Fullscreen top-center + Mute top-right */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-3">
        <div className="w-24" />
        <button
          type="button"
          onClick={() => {
            sound.unlock();
            onToggleFullscreen();
          }}
          title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
          className="flex items-center gap-2 px-3 py-1.5 bg-slate-950/85 border-2 border-amber-400/80 text-amber-300 hover:bg-amber-400 hover:text-slate-950 transition-colors cursor-pointer font-arcade text-[10px] tracking-wide whitespace-nowrap shrink-0"
        >
          {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          <span>{isFullscreen ? 'SAIR TELA CHEIA' : 'TELA CHEIA'}</span>
        </button>

        <div className="w-24 flex justify-end gap-1.5">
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
            className={`flex items-center justify-center w-9 h-9 border-2 transition-colors cursor-pointer ${
              touchControlsEnabled
                ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                : 'bg-slate-950/85 border-slate-500 text-slate-300 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={16} />
          </button>
          <button
            type="button"
            onClick={() => onToggleMute()}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-9 h-9 bg-slate-950/85 border-2 border-slate-500 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      {/* Center Hero Logo & Menu */}
      <div className="relative z-10 flex flex-col items-center justify-center flex-1 px-8">
        {/* Bespoke 90s Street Fighter II Style Inline SVG Logo */}
        <div className="w-[690px] flex flex-col items-center mb-6">
          <svg
            viewBox="0 0 820 175"
            className="w-full h-auto drop-shadow-[0_8px_0_rgba(0,0,0,0.9)]"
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

            {/* Diagonal speed accent bar behind title */}
            <polygon
              points="70,136 775,112 750,148 45,160"
              fill="#b91c1c"
              stroke="#000"
              strokeWidth="4"
            />
            <polygon
              points="85,134 762,113 746,133 68,148"
              fill="#facc15"
            />

            {/* OFFICE */}
            <text
              x="410"
              y="68"
              textAnchor="middle"
              fontFamily="'Press Start 2P', monospace"
              fontSize="52"
              fill="url(#sfIceChrome)"
              stroke="#090d1a"
              strokeWidth="12"
              paintOrder="stroke"
              letterSpacing="4"
            >
              OFFICE
            </text>

            {/* FIGHTER II */}
            <text
              x="410"
              y="138"
              textAnchor="middle"
              fontFamily="'Press Start 2P', monospace"
              fontSize="60"
              fill="url(#sfGoldFire)"
              stroke="#090d1a"
              strokeWidth="14"
              paintOrder="stroke"
              letterSpacing="2"
            >
              FIGHTER II
            </text>
          </svg>

          <h2 className="font-arcade text-amber-300 text-lg tracking-wider text-center arcade-text-shadow -mt-1">
            A BATALHA DA MESA ÚNICA
          </h2>
          <p className="font-ui text-sky-100/95 text-base font-semibold tracking-wide text-center mt-1.5 arcade-text-shadow-sm">
            A disputa definitiva pelo Controle do Ar-Condicionado
          </p>
        </div>

        {/* Arcade Menu Options */}
        <div className="w-[540px] flex flex-col gap-3">
          {inBonusSub && (
            <div className="text-center font-arcade text-xs text-amber-300 arcade-text-shadow-sm mb-1">
              FASE BÔNUS — ESCOLHA O MODO KWID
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
                className={`group w-full text-left px-5 py-3 border-2 transition-transform duration-150 cursor-pointer flex items-center justify-between gap-4 ${
                  selected
                    ? 'bg-gradient-to-r from-amber-500/95 via-orange-500/95 to-red-600/95 border-yellow-200 text-slate-950 scale-[1.02] shadow-[0_6px_0_#000]'
                    : 'bg-slate-950/85 border-slate-600/90 text-slate-100 hover:border-amber-400/80 shadow-[0_4px_0_#000]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`font-arcade text-xs ${
                        selected ? 'text-slate-950 animate-arcade-blink' : 'opacity-0'
                      }`}
                    >
                      ▶
                    </span>
                    <span className="font-arcade text-xs sm:text-sm tracking-wide whitespace-nowrap">
                      {item.label}
                    </span>
                  </div>
                  <div
                    className={`font-ui text-xs sm:text-sm mt-1 pl-5 truncate ${
                      selected ? 'text-slate-950 font-bold' : 'text-slate-300'
                    }`}
                  >
                    {item.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom single-line control hint */}
      <div className="relative z-10 pb-3.5 px-4 flex items-center justify-center">
        <div className="font-ui text-xs sm:text-sm text-slate-200/95 arcade-text-shadow-sm flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span>W/S ou ↑/↓ Navegar</span>
          <span aria-hidden="true">·</span>
          <span>ENTER Selecionar</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuSelect();
              onOpenCommandList();
            }}
            className="text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer font-bold"
          >
            SHIFT Lista de Especiais
          </button>
        </div>
      </div>
    </div>
  );
};

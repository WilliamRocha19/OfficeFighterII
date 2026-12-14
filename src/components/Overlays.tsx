import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getFighterConfig } from '../game/roster';
import { sound } from '../game/sound';
import {
  FighterId,
  GameAssets,
  VirtualUiInputHandler,
} from '../game/types';

/* ============================================================================
 * 1. PAUSE MENU OVERLAY
 * ========================================================================== */

interface PauseOverlayProps {
  onResume: () => void;
  onRestart: () => void;
  onOpenControls: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
  isOnline?: boolean;
  isOverlayOpen?: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const PauseOverlay: React.FC<PauseOverlayProps> = ({
  onResume,
  onRestart,
  onOpenControls,
  onChangeFighters,
  onMainMenu,
  isOnline = false,
  isOverlayOpen = false,
  virtualInputRef,
}) => {
  const options = isOnline
    ? [
        { label: 'CONTINUAR', action: onResume },
        { label: 'CONTROLES', action: onOpenControls },
        { label: 'SAIR DA SALA', action: onMainMenu },
      ]
    : [
        { label: 'CONTINUAR', action: onResume },
        { label: 'REINICIAR', action: onRestart },
        { label: 'CONTROLES', action: onOpenControls },
        { label: 'TROCAR LUTADORES', action: onChangeFighters },
        { label: 'MENU PRINCIPAL', action: onMainMenu },
      ];

  const [cursor, setCursor] = useState(0);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  // DuckStation virtual controller support (suspended while Controles is open above Pause)
  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'up') {
        sound.menuMove();
        setCursor((c) => (c - 1 + options.length) % options.length);
      } else if (action === 'down') {
        sound.menuMove();
        setCursor((c) => (c + 1) % options.length);
      } else if (action === 'select' || action === 'kick') {
        sound.menuBack();
        onResume();
      } else if (
        action === 'punch' ||
        action === 'special' ||
        action === 'start'
      ) {
        sound.menuSelect();
        options[cursor].action();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  });

  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        sound.menuMove();
        setCursor((c) => (c - 1 + options.length) % options.length);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        sound.menuMove();
        setCursor((c) => (c + 1) % options.length);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        sound.menuBack();
        onResume();
      } else if (
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'KeyG' ||
        e.code === 'Numpad1'
      ) {
        e.preventDefault();
        sound.menuSelect();
        options[cursor].action();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="absolute inset-0 z-40 bg-black/84 flex items-center justify-center p-4 select-none">
      <div className="pixel-arcade-panel w-[540px] p-7 flex flex-col items-center">
        <h2 className="font-arcade text-3xl text-amber-300 arcade-text-shadow mb-2 tracking-wider">
          {isOnline ? 'MENU ONLINE' : 'PAUSA'}
        </h2>
        <p className="font-arcade text-[10px] text-slate-300 arcade-text-shadow-sm mb-6 text-center leading-relaxed">
          {isOnline
            ? 'A PARTIDA ONLINE CONTINUA ATIVA'
            : 'ESCOLHA UMA OPCAO'}
        </p>

        <div className="w-full flex flex-col gap-3">
          {options.map((opt, idx) => {
            const active = cursor === idx;
            return (
              <button
                key={opt.label}
                type="button"
                onMouseEnter={() => {
                  setCursor(idx);
                  sound.menuMove();
                }}
                onClick={() => {
                  sound.menuSelect();
                  opt.action();
                }}
                className={`pixel-arcade-btn w-full px-5 py-3.5 font-arcade text-[15px] text-left flex items-center gap-3.5 cursor-pointer ${
                  active
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#10172b] border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                <span
                  className={
                    active ? 'text-black animate-arcade-blink' : 'opacity-0'
                  }
                >
                  ▶
                </span>
                <span className={active ? 'text-black' : 'arcade-text-shadow-sm'}>
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. CONTROLES OVERLAY (AUTO-ADAPTED TO MOBILE DUCKSTATION OR DESKTOP KEYBOARD)
 * ========================================================================== */

interface ControlsOverlayProps {
  isTouchMode: boolean;
  closeLabel?: 'VOLTAR' | 'FECHAR';
  closeOnShift?: boolean;
  onClose: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

const TOUCH_MOVEMENT_ROWS: Array<{ keyLabel: string; actionLabel: string }> = [
  { keyLabel: 'SETAS / ANALOGICO', actionLabel: 'MOVER / PULAR / AGACHAR' },
  { keyLabel: 'SEGURAR PARA TRAS', actionLabel: 'DEFESA (-75% DANO)' },
  { keyLabel: 'BOTAO CENTRAL (●)', actionLabel: 'TROCAR SETAS / ANALOGICO' },
  { keyLabel: 'SELECT', actionLabel: 'ESPECIAIS (LUTA) / CONTROLES (FORA)' },
  { keyLabel: 'PAUSE', actionLabel: 'PAUSA' },
];

const TOUCH_FACE_ROWS: Array<{
  symbol: string;
  symbolColor: string;
  actionLabel: string;
}> = [
  { symbol: '□', symbolColor: 'text-pink-300 border-pink-400', actionLabel: 'SOCO' },
  { symbol: '✕', symbolColor: 'text-sky-300 border-sky-400', actionLabel: 'CHUTE' },
  { symbol: '△', symbolColor: 'text-emerald-300 border-emerald-400', actionLabel: 'ATAQUE PESADO' },
  { symbol: '○', symbolColor: 'text-red-300 border-red-400', actionLabel: 'ESPECIAL' },
];

const DESKTOP_P1_ROWS: Array<{ actionLabel: string; keyLabel: string }> = [
  { actionLabel: 'MOVER / PULAR / AGACHAR', keyLabel: 'W A S D' },
  { actionLabel: 'DEFESA (-75% DANO)', keyLabel: 'SEGURAR P/ TRAS' },
  { actionLabel: 'SOCO', keyLabel: 'G' },
  { actionLabel: 'CHUTE', keyLabel: 'H' },
  { actionLabel: 'ATAQUE PESADO', keyLabel: 'Y' },
  { actionLabel: 'ESPECIAL', keyLabel: 'J' },
];

const DESKTOP_P2_ROWS: Array<{ actionLabel: string; keyLabel: string }> = [
  { actionLabel: 'MOVER / PULAR / AGACHAR', keyLabel: 'SETAS' },
  { actionLabel: 'DEFESA (-75% DANO)', keyLabel: 'SEGURAR P/ TRAS' },
  { actionLabel: 'SOCO', keyLabel: 'NUM 1' },
  { actionLabel: 'CHUTE', keyLabel: 'NUM 2' },
  { actionLabel: 'ATAQUE PESADO', keyLabel: 'NUM 5' },
  { actionLabel: 'ESPECIAL', keyLabel: 'NUM 3' },
];

export const ControlsOverlay: React.FC<ControlsOverlayProps> = ({
  isTouchMode,
  closeLabel = 'VOLTAR',
  closeOnShift = false,
  onClose,
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      if (
        action === 'select' ||
        action === 'start' ||
        action === 'kick' ||
        action === 'punch'
      ) {
        sound.unlock();
        sound.menuBack();
        onClose();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  }, [onClose, virtualInputRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Escape' ||
        (closeOnShift && (e.code === 'ShiftLeft' || e.code === 'ShiftRight'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        sound.unlock();
        sound.menuBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true, passive: false });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [closeOnShift, onClose]);

  return (
    <div className="absolute inset-0 z-50 bg-black/90 flex items-center justify-center p-4 select-none">
      <div className="pixel-arcade-panel !border-amber-400 w-[1210px] max-h-[688px] overflow-y-auto p-6 flex flex-col justify-between gap-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b-4 border-slate-700 pb-4 gap-4">
          <div>
            <h2 className="font-arcade text-[26px] text-amber-300 arcade-text-shadow leading-none">
              CONTROLES
            </h2>
            <p className="font-arcade text-[12px] text-cyan-300 mt-2.5 arcade-text-shadow-sm">
              {isTouchMode
                ? 'CONTROLE VIRTUAL DUCKSTATION'
                : 'TECLADO — 1P (AZUL) E 2P (VERMELHO)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onClose();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-7 h-[54px] font-arcade text-[16px] cursor-pointer whitespace-nowrap shrink-0"
          >
            {closeLabel}
          </button>
        </div>

        {isTouchMode ? (
          /* MOBILE / TABLET / DUCKSTATION ACTIVE: ONLY VIRTUAL CONTROLLER MAPPING */
          <div className="grid grid-cols-12 gap-5 items-stretch flex-1">
            {/* Movement, Guard & System Buttons */}
            <div className="col-span-7 bg-[#0c152b] border-4 border-sky-400 p-5 shadow-[5px_5px_0_#000] flex flex-col justify-between gap-3">
              <div className="font-arcade text-[15px] text-sky-300 arcade-text-shadow-sm border-b-2 border-slate-700 pb-2.5">
                DIRECAO, DEFESA E MENU
              </div>
              <div className="flex flex-col gap-3.5 flex-1 justify-center">
                {TOUCH_MOVEMENT_ROWS.map((row) => (
                  <div
                    key={row.keyLabel}
                    className="flex items-center justify-between gap-4 bg-[#070d1d] border-2 border-slate-600 px-4 py-3"
                  >
                    <span className="font-arcade text-[13px] text-amber-300 shrink-0">
                      {row.keyLabel}
                    </span>
                    <span className="font-arcade text-[12px] text-white text-right leading-snug">
                      {row.actionLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Face Action Symbols */}
            <div className="col-span-5 bg-[#0c152b] border-4 border-amber-400 p-5 shadow-[5px_5px_0_#000] flex flex-col justify-between gap-3">
              <div className="font-arcade text-[15px] text-amber-300 arcade-text-shadow-sm border-b-2 border-slate-700 pb-2.5">
                BOTOES DE ACAO
              </div>
              <div className="flex flex-col gap-3.5 flex-1 justify-center">
                {TOUCH_FACE_ROWS.map((row) => (
                  <div
                    key={row.symbol}
                    className="flex items-center justify-between gap-4 bg-[#070d1d] border-2 border-slate-600 px-4 py-3"
                  >
                    <span
                      className={`w-12 h-12 border-[3px] rounded-full bg-black flex items-center justify-center font-arcade text-[24px] leading-none shrink-0 ${row.symbolColor}`}
                    >
                      {row.symbol}
                    </span>
                    <span className="font-arcade text-[16px] text-white arcade-text-shadow-sm text-right">
                      {row.actionLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* DESKTOP / KEYBOARD: 2 LARGE COLUMNS (1P BLUE + 2P RED) + SHORT FOOTER */
          <div className="flex flex-col gap-4 flex-1">
            <div className="grid grid-cols-2 gap-5 flex-1">
              {/* JOGADOR 1 (1P — AZUL) */}
              <div className="bg-[#0c152b] border-4 border-sky-400 p-5 shadow-[5px_5px_0_#000] flex flex-col gap-3">
                <div className="font-arcade text-[18px] text-sky-300 arcade-text-shadow-sm border-b-2 border-slate-700 pb-2.5">
                  JOGADOR 1 (1P)
                </div>
                <div className="flex flex-col gap-3 flex-1 justify-center">
                  {DESKTOP_P1_ROWS.map((row) => (
                    <div
                      key={row.actionLabel}
                      className="flex items-center justify-between gap-3 bg-[#070d1d] border-2 border-slate-700 px-4 py-2.5"
                    >
                      <span className="font-arcade text-[12px] text-slate-200 leading-snug">
                        {row.actionLabel}
                      </span>
                      <span className="font-arcade text-[15px] text-sky-300 bg-[#0d1c3d] border-2 border-sky-400 px-3 py-1.5 shrink-0">
                        {row.keyLabel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* JOGADOR 2 (2P — VERMELHO) */}
              <div className="bg-[#1a0d16] border-4 border-red-500 p-5 shadow-[5px_5px_0_#000] flex flex-col gap-3">
                <div className="font-arcade text-[18px] text-red-400 arcade-text-shadow-sm border-b-2 border-slate-700 pb-2.5">
                  JOGADOR 2 (2P)
                </div>
                <div className="flex flex-col gap-3 flex-1 justify-center">
                  {DESKTOP_P2_ROWS.map((row) => (
                    <div
                      key={row.actionLabel}
                      className="flex items-center justify-between gap-3 bg-[#10070e] border-2 border-slate-700 px-4 py-2.5"
                    >
                      <span className="font-arcade text-[12px] text-slate-200 leading-snug">
                        {row.actionLabel}
                      </span>
                      <span className="font-arcade text-[15px] text-red-300 bg-[#2a0c15] border-2 border-red-400 px-3 py-1.5 shrink-0">
                        {row.keyLabel}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Short Bottom Bar */}
            <div className="bg-[#070b18] border-[3px] border-slate-500 px-5 py-3 shadow-[4px_4px_0_#000] text-center font-arcade text-[12px] text-amber-300 arcade-text-shadow-sm">
              ENTER: PAUSA &nbsp;&nbsp;•&nbsp;&nbsp; SHIFT: ESPECIAIS (NA LUTA) / CONTROLES (FORA)
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. ESPECIAIS OVERLAY (FIGHTER SPECIALS WITH UNIVERSAL COMMANDS + COMBOS)
 * ========================================================================== */

interface SpecialsOverlayProps {
  activeFighters: FighterId[];
  assets?: GameAssets;
  isFfaMode?: boolean;
  onClose: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

const UNIVERSAL_COMBOS: Array<{ sequence: string; note: string }> = [
  { sequence: 'SOCO → SOCO → CHUTE', note: '3 HITS' },
  { sequence: 'SOCO → CHUTE → PESADO', note: '3 HITS + EMPURRAO' },
  { sequence: 'SOCO / CHUTE → ESPECIAL', note: 'CANCELA NO ESPECIAL AO ACERTAR' },
];

export const SpecialsOverlay: React.FC<SpecialsOverlayProps> = ({
  activeFighters,
  assets,
  isFfaMode = false,
  onClose,
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  // Unique fighters in current match (in FFA show ONLY human 1P fighter)
  const combatRoster = useMemo(() => {
    const source = isFfaMode ? activeFighters.slice(0, 1) : activeFighters;
    const unique = Array.from(new Set(source));
    return unique.map((id) => getFighterConfig(id));
  }, [activeFighters, isFfaMode]);

  const isSingleCard = combatRoster.length <= 1;

  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      if (
        action === 'select' ||
        action === 'start' ||
        action === 'kick' ||
        action === 'punch'
      ) {
        sound.unlock();
        sound.menuBack();
        onClose();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  }, [onClose, virtualInputRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        sound.unlock();
        sound.menuBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true, passive: false });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [onClose]);

  return (
    <div className="absolute inset-0 z-50 bg-black/90 flex items-center justify-center p-4 select-none">
      <div className="pixel-arcade-panel !border-cyan-400 w-[1210px] max-h-[688px] overflow-y-auto p-6 flex flex-col justify-between gap-4">
        {/* Header */}
        <div className="flex items-center justify-between border-b-4 border-slate-700 pb-3.5 gap-4">
          <div>
            <h2 className="font-arcade text-[26px] text-cyan-300 arcade-text-shadow leading-none">
              ESPECIAIS
            </h2>
            <p className="font-arcade text-[11px] text-slate-200 mt-2 arcade-text-shadow-sm">
              {isFfaMode
                ? 'SEU LUTADOR (1P) · 50% ESPECIAL OU 100% SUPER AUTOMATICO'
                : 'GOLPES DA PARTIDA ATUAL · ENCHA A BARRA ATACANDO OU DEFENDENDO'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onClose();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-7 h-[52px] font-arcade text-[16px] cursor-pointer whitespace-nowrap shrink-0"
          >
            FECHAR
          </button>
        </div>

        {/* Active Match Fighters Specials — Universal Commands Only */}
        <div
          className={`grid gap-4 ${
            isSingleCard ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {combatRoster.map((f) => {
            const portraitUrl = assets?.fighters[f.id]?.portraitUrl;
            return (
              <div
                key={f.id}
                className="bg-[#0c152b] border-4 border-slate-400 p-4 shadow-[5px_5px_0_#000] flex flex-col gap-3"
              >
                {/* Fighter Identity */}
                <div className="flex items-center gap-3.5 border-b-2 border-slate-700 pb-2.5">
                  {portraitUrl && (
                    <img
                      src={portraitUrl}
                      alt={f.name}
                      className={`${
                        isSingleCard ? 'w-16 h-16' : 'w-14 h-14'
                      } border-[3px] border-white bg-[#131d38] object-contain pixelated shrink-0`}
                    />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`font-arcade ${
                        isSingleCard ? 'text-[20px]' : 'text-[17px]'
                      } text-white arcade-text-shadow-sm truncate`}
                    >
                      {f.name}
                    </div>
                    <div className="font-arcade text-[10px] text-amber-300 mt-1 truncate">
                      {f.archetype.toUpperCase()}
                    </div>
                  </div>
                </div>

                {/* Specials 1 & 2 */}
                <div
                  className={`grid gap-3 ${
                    isSingleCard ? 'grid-cols-2' : 'grid-cols-1'
                  }`}
                >
                  {/* Especial 1 (50% BARRA) */}
                  <div className="bg-[#071022] border-[3px] border-cyan-400/80 p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-arcade text-[14px] text-cyan-300 arcade-text-shadow-sm">
                        {f.special1.name}
                      </span>
                      <span className="font-arcade text-[11px] text-cyan-200 bg-[#0b2542] border-2 border-cyan-400 px-2 py-0.5 shrink-0">
                        50% BARRA
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-arcade text-[13px] bg-cyan-300 text-black px-3 py-1 border-2 border-white">
                        ESPECIAL
                      </span>
                    </div>
                    <p className="font-arcade text-[11px] text-slate-100 leading-relaxed">
                      {f.special1.summary.toUpperCase()}
                    </p>
                  </div>

                  {/* Super / Especial 2 (100% SUPER) */}
                  <div className="bg-[#160d22] border-[3px] border-amber-400/85 p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-arcade text-[14px] text-amber-300 arcade-text-shadow-sm">
                        {f.special2.name}
                      </span>
                      <span className="font-arcade text-[11px] text-yellow-200 bg-[#3a2007] border-2 border-amber-400 px-2 py-0.5 shrink-0">
                        100% SUPER
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {isFfaMode ? (
                        <>
                          <span className="font-arcade text-[13px] bg-amber-300 text-black px-3 py-1 border-2 border-white">
                            ESPECIAL (100%)
                          </span>
                          <span className="font-arcade text-[10px] text-slate-300">
                            OU
                          </span>
                          <span className="font-arcade text-[12px] bg-[#241638] text-amber-200 px-2.5 py-1 border-2 border-amber-400">
                            PESADO + ESPECIAL
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="font-arcade text-[13px] bg-amber-300 text-black px-3 py-1 border-2 border-white">
                            ↓ + ESPECIAL
                          </span>
                          <span className="font-arcade text-[10px] text-slate-300">
                            OU
                          </span>
                          <span className="font-arcade text-[12px] bg-[#241638] text-amber-200 px-2.5 py-1 border-2 border-amber-400">
                            PESADO + ESPECIAL
                          </span>
                        </>
                      )}
                    </div>
                    <p className="font-arcade text-[11px] text-slate-100 leading-relaxed">
                      {f.special2.summary.toUpperCase()}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Integrated COMBOS Section (Universal Actions Only) */}
        <div className="bg-[#080f20] border-4 border-amber-400 p-4 shadow-[5px_5px_0_#000] flex flex-col gap-3">
          <div className="font-arcade text-[16px] text-amber-300 arcade-text-shadow-sm">
            {isFfaMode ? 'COMBOS E COMANDOS 2.5D' : 'COMBOS'}
          </div>
          <div className="grid grid-cols-3 gap-3.5">
            {UNIVERSAL_COMBOS.map((combo) => (
              <div
                key={combo.sequence}
                className="bg-[#0d162e] border-2 border-slate-500 px-4 py-3 flex flex-col justify-between gap-2"
              >
                <div className="font-arcade text-[12px] text-white arcade-text-shadow-sm leading-snug">
                  {combo.sequence}
                </div>
                <div className="font-arcade text-[10px] text-cyan-300">
                  {combo.note}
                </div>
              </div>
            ))}
          </div>
          {isFfaMode && (
            <div className="grid grid-cols-2 gap-3.5">
              <div className="bg-[#0d162e] border-2 border-sky-400 px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="font-arcade text-[12px] text-sky-300">
                  PULAR (2.5D)
                </span>
                <span className="font-arcade text-[11px] text-white text-right">
                  ↑ ↑ RAPIDO OU CHUTE + PESADO
                </span>
              </div>
              <div className="bg-[#0d162e] border-2 border-emerald-400 px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="font-arcade text-[12px] text-emerald-300">
                  DEFENDER (-75%)
                </span>
                <span className="font-arcade text-[11px] text-white text-right">
                  SEGURAR SOCO + CHUTE (□ + ✕)
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. OPPONENT DISCONNECTED OVERLAY (ONLINE P2P)
 * ========================================================================== */

interface OpponentDisconnectedOverlayProps {
  onReturnToMenu: () => void;
  title?: string;
  message?: string;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const OpponentDisconnectedOverlay: React.FC<
  OpponentDisconnectedOverlayProps
> = ({
  onReturnToMenu,
  title = 'OPONENTE DESCONECTADO',
  message = 'A CONEXAO P2P COM O OUTRO JOGADOR FOI ENCERRADA.',
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (!virtualInputRef) return;
    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;
      if (
        action === 'punch' ||
        action === 'kick' ||
        action === 'special' ||
        action === 'start' ||
        action === 'select'
      ) {
        sound.unlock();
        sound.menuSelect();
        onReturnToMenu();
      }
    };
    return () => {
      virtualInputRef.current = null;
    };
  }, [onReturnToMenu, virtualInputRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') {
        e.preventDefault();
        sound.menuSelect();
        onReturnToMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onReturnToMenu]);

  return (
    <div className="absolute inset-0 z-50 bg-black/88 flex items-center justify-center p-5 select-none">
      <div className="pixel-arcade-panel !border-red-500 w-[560px] p-7 flex flex-col items-center text-center gap-5">
        <div className="font-arcade text-2xl text-red-400 arcade-text-shadow leading-snug">
          {title}
        </div>
        <p className="font-arcade text-[10px] text-slate-200 arcade-text-shadow-sm leading-relaxed">
          {message}
        </p>
        <button
          type="button"
          onClick={() => {
            sound.unlock();
            sound.menuSelect();
            onReturnToMenu();
          }}
          className="pixel-arcade-btn pixel-btn-active border-white text-black px-7 h-[52px] font-arcade text-[12px] cursor-pointer whitespace-nowrap"
        >
          ▶ VOLTAR AO MENU PRINCIPAL
        </button>
      </div>
    </div>
  );
};

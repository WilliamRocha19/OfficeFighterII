import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FIGHTERS_ROSTER, getFighterConfig } from '../game/roster';
import { sound } from '../game/sound';
import {
  FighterId,
  GameAssets,
  VirtualUiInputHandler,
} from '../game/types';

interface PauseOverlayProps {
  onResume: () => void;
  onRestart: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
  isOnline?: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const PauseOverlay: React.FC<PauseOverlayProps> = ({
  onResume,
  onRestart,
  onChangeFighters,
  onMainMenu,
  isOnline = false,
  virtualInputRef,
}) => {
  const options = isOnline
    ? [
        { label: 'CONTINUAR', action: onResume },
        { label: 'SAIR DA SALA', action: onMainMenu },
      ]
    : [
        { label: 'CONTINUAR', action: onResume },
        { label: 'REINICIAR', action: onRestart },
        { label: 'TROCAR LUTADORES', action: onChangeFighters },
        { label: 'MENU PRINCIPAL', action: onMainMenu },
      ];

  const [cursor, setCursor] = useState(0);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  // DuckStation virtual controller support in portrait mode
  useEffect(() => {
    if (!virtualInputRef) return;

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
      } else if (action === 'select') {
        sound.menuBack();
        onResume();
      } else if (
        action === 'punch' ||
        action === 'kick' ||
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
    <div className="absolute inset-0 z-40 bg-black/82 flex items-center justify-center p-4 select-none">
      <div className="pixel-arcade-panel w-[440px] p-6 flex flex-col items-center">
        <h2 className="font-arcade text-2xl text-amber-300 arcade-text-shadow mb-2 tracking-wider">
          {isOnline ? 'MENU ONLINE' : 'PAUSA'}
        </h2>
        <p className="font-arcade text-[8px] text-slate-300 arcade-text-shadow-sm mb-5 text-center leading-relaxed">
          {isOnline
            ? 'A PARTIDA ONLINE CONTINUA ATIVA · ESC CONTINUAR'
            : 'W/S OU SETAS · ENTER CONFIRMAR · ESC VOLTAR'}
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
                className={`pixel-arcade-btn w-full px-4 py-3 font-arcade text-[12px] text-left flex items-center gap-3 cursor-pointer ${
                  active
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#10172b] border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                <span className={active ? 'text-black animate-arcade-blink' : 'opacity-0'}>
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

interface CommandListOverlayProps {
  onClose: () => void;
  closeOnShift?: boolean;
  activeFighters?: FighterId[];
  showSecretAngolek?: boolean;
  assets?: GameAssets;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const CommandListOverlay: React.FC<CommandListOverlayProps> = ({
  onClose,
  closeOnShift = false,
  activeFighters,
  showSecretAngolek = false,
  assets,
  virtualInputRef,
}) => {
  const virtualPrevRef = useRef<Record<string, boolean>>({});
  const isCombatFiltered = Boolean(activeFighters && activeFighters.length > 0);
  const [selectedRosterIdx, setSelectedRosterIdx] = useState(0);

  const visibleRoster = useMemo(
    () =>
      FIGHTERS_ROSTER.filter(
        (f) => showSecretAngolek || f.id !== 'angolek'
      ),
    [showSecretAngolek]
  );

  const combatRoster = useMemo(() => {
    if (!activeFighters || activeFighters.length === 0) return [];
    const unique = Array.from(new Set(activeFighters));
    return unique.map((id) => getFighterConfig(id));
  }, [activeFighters]);

  // DuckStation virtual controller support in portrait mode
  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (!isCombatFiltered && action === 'left') {
        sound.menuMove();
        setSelectedRosterIdx(
          (idx) => (idx - 1 + visibleRoster.length) % visibleRoster.length
        );
        return;
      }
      if (!isCombatFiltered && action === 'right') {
        sound.menuMove();
        setSelectedRosterIdx((idx) => (idx + 1) % visibleRoster.length);
        return;
      }

      if (
        action === 'select' ||
        action === 'start' ||
        action === 'kick' ||
        action === 'punch'
      ) {
        sound.menuBack();
        onClose();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  }, [isCombatFiltered, onClose, virtualInputRef, visibleRoster.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isCombatFiltered && (e.code === 'ArrowLeft' || e.code === 'KeyA')) {
        e.preventDefault();
        sound.menuMove();
        setSelectedRosterIdx(
          (idx) => (idx - 1 + visibleRoster.length) % visibleRoster.length
        );
        return;
      }
      if (!isCombatFiltered && (e.code === 'ArrowRight' || e.code === 'KeyD')) {
        e.preventDefault();
        sound.menuMove();
        setSelectedRosterIdx((idx) => (idx + 1) % visibleRoster.length);
        return;
      }
      if (
        e.code === 'Escape' ||
        (closeOnShift && (e.code === 'ShiftLeft' || e.code === 'ShiftRight'))
      ) {
        e.preventDefault();
        sound.menuBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOnShift, isCombatFiltered, onClose, visibleRoster.length]);

  const selectedFighter =
    visibleRoster[selectedRosterIdx] ?? visibleRoster[0];

  return (
    <div className="absolute inset-0 z-50 bg-black/88 flex items-center justify-center p-4 select-none">
      <div className="pixel-arcade-panel !border-cyan-400 w-[1140px] max-h-[680px] overflow-y-auto p-5">
        <div className="flex items-center justify-between border-b-4 border-slate-700 pb-3 mb-3.5 gap-4">
          <div>
            <h2 className="font-arcade text-[15px] text-cyan-300 arcade-text-shadow-sm">
              LISTA DE COMANDOS E ESPECIAIS
            </h2>
            <p className="font-arcade text-[8px] text-slate-300 mt-1.5 arcade-text-shadow-sm">
              {isCombatFiltered
                ? 'GOLPES DOS LUTADORES EM COMBATE · A BARRA ENCHE AO ATACAR OU DEFENDER.'
                : `USE ◀ / ▶ OU CLIQUE PARA VER OS ESPECIAIS DE CADA UM DOS ${visibleRoster.length} LUTADORES.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.menuBack();
              onClose();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-4 h-[40px] font-arcade text-[10px] cursor-pointer whitespace-nowrap shrink-0"
          >
            FECHAR (ESC)
          </button>
        </div>

        {/* Keyboard Controls Grid — 100% Pixel Bitmap Font */}
        <div className="grid grid-cols-2 gap-3.5 mb-3.5">
          <div className="bg-[#0d1428] border-[3px] border-sky-400 p-3 shadow-[4px_4px_0_#000]">
            <div className="font-arcade text-[10px] text-sky-300 mb-2.5 arcade-text-shadow-sm">
              CONTROLES — JOGADOR 1 (1P)
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-y-1.5 gap-x-3 font-arcade text-[8px] leading-relaxed">
              <span className="text-slate-300">MOVIMENTO</span>
              <span className="text-white text-right">W (PULO) / A / S / D</span>
              <span className="text-slate-300">SOCO / CHUTE / PESADO</span>
              <span className="text-white text-right">G / H / Y</span>
              <span className="text-slate-300">ESPECIAL 1 (50%)</span>
              <span className="text-cyan-300 text-right">J</span>
              <span className="text-slate-300">SUPER ESP 2 (100%)</span>
              <span className="text-amber-300 text-right">S+J OU Y+J</span>
              <span className="text-slate-300">DEFESA (-75%)</span>
              <span className="text-white text-right">SEGURAR P/ TRAS</span>
            </div>
          </div>

          <div className="bg-[#180d14] border-[3px] border-red-500 p-3 shadow-[4px_4px_0_#000]">
            <div className="font-arcade text-[10px] text-red-400 mb-2.5 arcade-text-shadow-sm">
              CONTROLES — JOGADOR 2 (2P)
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-y-1.5 gap-x-3 font-arcade text-[8px] leading-relaxed">
              <span className="text-slate-300">MOVIMENTO</span>
              <span className="text-white text-right">SETAS (↑ PULO)</span>
              <span className="text-slate-300">SOCO / CHUTE / PESADO</span>
              <span className="text-white text-right">NUM 1 / NUM 2 / NUM 5</span>
              <span className="text-slate-300">ESPECIAL 1 (50%)</span>
              <span className="text-cyan-300 text-right">NUMPAD 3</span>
              <span className="text-slate-300">SUPER ESP 2 (100%)</span>
              <span className="text-amber-300 text-right">↓+NUM3 OU NUM5+3</span>
              <span className="text-slate-300">DEFESA (-75%)</span>
              <span className="text-white text-right">SEGURAR P/ TRAS</span>
            </div>
          </div>
        </div>

        {/* Fighters Specials — Dynamic (Active Match Fighters OR All 5 via Arcade Tabs) */}
        {isCombatFiltered ? (
          <div
            className={`grid gap-3.5 ${
              combatRoster.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
            }`}
          >
            {combatRoster.map((f) => {
              const portraitUrl = assets?.fighters[f.id]?.portraitUrl;
              return (
                <div
                  key={f.id}
                  className="bg-[#0d1428] border-[3px] border-slate-500 p-3.5 shadow-[4px_4px_0_#000]"
                >
                  <div className="flex items-center justify-between border-b-2 border-slate-700 pb-2 mb-2.5 gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {portraitUrl && (
                        <img
                          src={portraitUrl}
                          alt={f.name}
                          className="w-10 h-10 border-2 border-white bg-[#131d38] object-contain pixelated shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-arcade text-[11px] text-white arcade-text-shadow-sm truncate">
                          {f.name}
                        </div>
                        <div className="font-arcade text-[7px] text-amber-300 mt-1 truncate">
                          {f.archetype.toUpperCase()}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 font-arcade">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[9px] text-cyan-300">
                          {f.special1.name}
                        </span>
                        <span className="text-[8px] text-cyan-200 shrink-0">
                          50% BARRA
                        </span>
                      </div>
                      <div className="text-[7px] text-slate-300 mt-1 leading-relaxed">
                        {f.special1.summary.toUpperCase()}
                      </div>
                      <div className="text-[7px] text-amber-200 mt-1">
                        1P: {f.special1.commandP1} · 2P: {f.special1.commandP2}
                      </div>
                    </div>

                    <div className="border-t-2 border-slate-700 pt-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[9px] text-amber-300">
                          {f.special2.name}
                        </span>
                        <span className="text-[8px] text-yellow-200 shrink-0">
                          100% SUPER
                        </span>
                      </div>
                      <div className="text-[7px] text-slate-300 mt-1 leading-relaxed">
                        {f.special2.summary.toUpperCase()}
                      </div>
                      <div className="text-[7px] text-amber-200 mt-1">
                        1P: {f.special2.commandP1} · 2P: {f.special2.commandP2}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {/* Arcade Fighter Selector Tabs */}
            <div
              className={`grid gap-2 ${
                visibleRoster.length >= 6 ? 'grid-cols-6' : 'grid-cols-5'
              }`}
            >
              {visibleRoster.map((f, idx) => {
                const active = idx === selectedRosterIdx;
                const portraitUrl = assets?.fighters[f.id]?.portraitUrl;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      sound.menuMove();
                      setSelectedRosterIdx(idx);
                    }}
                    className={`pixel-arcade-btn h-[46px] px-2.5 flex items-center justify-center gap-2 font-arcade text-[9px] cursor-pointer ${
                      active
                        ? 'pixel-btn-active border-white text-black'
                        : 'bg-[#10172b] border-slate-600 text-slate-200 hover:border-amber-400'
                    }`}
                  >
                    {portraitUrl && (
                      <img
                        src={portraitUrl}
                        alt={f.shortName}
                        className="w-7 h-7 border border-black/80 bg-[#0b1224] object-contain pixelated shrink-0"
                      />
                    )}
                    <span className="truncate">{f.shortName}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Selected Fighter Details */}
            {selectedFighter && (
              <div className="bg-[#0d1428] border-[3px] border-amber-400 p-4 shadow-[4px_4px_0_#000]">
                <div className="flex items-center justify-between border-b-2 border-slate-700 pb-2.5 mb-3 gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {assets?.fighters[selectedFighter.id]?.portraitUrl && (
                      <img
                        src={assets.fighters[selectedFighter.id].portraitUrl}
                        alt={selectedFighter.name}
                        className="w-12 h-12 border-2 border-white bg-[#131d38] object-contain pixelated shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-arcade text-[13px] text-white arcade-text-shadow-sm truncate">
                        {selectedFighter.name}
                      </div>
                      <div className="font-arcade text-[8px] text-amber-300 mt-1 truncate">
                        {selectedFighter.archetype.toUpperCase()}
                      </div>
                    </div>
                  </div>
                  <div className="font-arcade text-[8px] text-cyan-200 text-right max-w-[440px] leading-relaxed">
                    {selectedFighter.victoryQuote.toUpperCase()}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 font-arcade">
                  <div className="bg-[#081020] border-2 border-cyan-500/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-cyan-300">
                        {selectedFighter.special1.name}
                      </span>
                      <span className="text-[8px] text-cyan-200 shrink-0">
                        50% BARRA
                      </span>
                    </div>
                    <div className="text-[8px] text-slate-200 mt-2 leading-relaxed">
                      {selectedFighter.special1.summary.toUpperCase()}
                    </div>
                    <div className="text-[7px] text-amber-200 mt-2.5 pt-2 border-t border-slate-700">
                      1P: {selectedFighter.special1.commandP1} · 2P:{' '}
                      {selectedFighter.special1.commandP2}
                    </div>
                  </div>

                  <div className="bg-[#140d1f] border-2 border-amber-400/80 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-amber-300">
                        {selectedFighter.special2.name}
                      </span>
                      <span className="text-[8px] text-yellow-200 shrink-0">
                        100% SUPER
                      </span>
                    </div>
                    <div className="text-[8px] text-slate-200 mt-2 leading-relaxed">
                      {selectedFighter.special2.summary.toUpperCase()}
                    </div>
                    <div className="text-[7px] text-amber-200 mt-2.5 pt-2 border-t border-slate-700">
                      1P: {selectedFighter.special2.commandP1} · 2P:{' '}
                      {selectedFighter.special2.commandP2}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface OpponentDisconnectedOverlayProps {
  onReturnToMenu: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const OpponentDisconnectedOverlay: React.FC<
  OpponentDisconnectedOverlayProps
> = ({ onReturnToMenu, virtualInputRef }) => {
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
          OPONENTE DESCONECTADO
        </div>
        <p className="font-arcade text-[10px] text-slate-200 arcade-text-shadow-sm leading-relaxed">
          A CONEXAO P2P COM O OUTRO JOGADOR FOI ENCERRADA.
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

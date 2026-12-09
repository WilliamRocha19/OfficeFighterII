import React, { useEffect, useState } from 'react';
import { FIGHTERS_ROSTER } from '../game/roster';
import { sound } from '../game/sound';

interface PauseOverlayProps {
  onResume: () => void;
  onRestart: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
}

export const PauseOverlay: React.FC<PauseOverlayProps> = ({
  onResume,
  onRestart,
  onChangeFighters,
  onMainMenu,
}) => {
  const options = [
    { label: 'Continuar', action: onResume },
    { label: 'Reiniciar', action: onRestart },
    { label: 'Trocar Lutadores', action: onChangeFighters },
    { label: 'Menu Principal', action: onMainMenu },
  ];

  const [cursor, setCursor] = useState(0);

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
    <div className="absolute inset-0 z-40 bg-slate-950/85 flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] bg-[#0b1224] border-4 border-amber-400 shadow-[0_10px_0_#000] p-6 flex flex-col items-center">
        <h2 className="font-arcade text-xl text-amber-300 arcade-text-shadow mb-1">
          PAUSA
        </h2>
        <p className="font-ui text-xs text-slate-300 mb-5">
          W/S ou ↑/↓ Navegar · ENTER Confirmar · ESC Voltar
        </p>

        <div className="w-full flex flex-col gap-2.5">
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
                className={`w-full px-4 py-2.5 border-2 font-arcade text-xs text-left flex items-center gap-2.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-amber-400 border-yellow-100 text-slate-950'
                    : 'bg-slate-900 border-slate-600 text-white hover:border-amber-400'
                }`}
              >
                <span>{active ? '▶' : ' '}</span>
                <span>{opt.label}</span>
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
}

export const CommandListOverlay: React.FC<CommandListOverlayProps> = ({
  onClose,
  closeOnShift = false,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [closeOnShift, onClose]);

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/92 flex items-center justify-center p-4">
      <div className="w-full max-w-[920px] max-h-full overflow-y-auto bg-[#0b1224] border-4 border-cyan-400 shadow-[0_10px_0_#000] p-5">
        <div className="flex items-center justify-between border-b-2 border-slate-700 pb-3 mb-4">
          <div>
            <h2 className="font-arcade text-sm sm:text-base text-cyan-300 arcade-text-shadow-sm">
              LISTA DE COMANDOS E ESPECIAIS
            </h2>
            <p className="font-ui text-xs text-slate-300 mt-1">
              A barra Especial / Cafeína enche ao atacar, defender ou sofrer golpes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              sound.menuBack();
              onClose();
            }}
            className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-arcade text-[10px] cursor-pointer whitespace-nowrap shrink-0"
          >
            FECHAR (SHIFT / ESC)
          </button>
        </div>

        {/* Keyboard Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div className="bg-slate-900/90 border-2 border-sky-500/70 p-3">
            <div className="font-arcade text-[11px] text-sky-400 mb-2">
              CONTROLES — JOGADOR 1 (1P)
            </div>
            <div className="grid grid-cols-2 gap-y-1 text-xs font-ui text-slate-200">
              <span>Movimento:</span>
              <span className="font-bold text-white">W (Pular) / A / S / D</span>
              <span>Soco Rápido:</span>
              <span className="font-bold text-white">G</span>
              <span>Chute Médio:</span>
              <span className="font-bold text-white">H</span>
              <span>Ataque Pesado:</span>
              <span className="font-bold text-white">Y</span>
              <span>Especial 1 (50%):</span>
              <span className="font-bold text-cyan-300">J</span>
              <span>Super Especial 2 (100%):</span>
              <span className="font-bold text-amber-300">S + J  ou  Y + J</span>
              <span>Defesa (-75% dano):</span>
              <span className="font-bold text-white">Segurar para trás</span>
            </div>
          </div>

          <div className="bg-slate-900/90 border-2 border-red-500/70 p-3">
            <div className="font-arcade text-[11px] text-red-400 mb-2">
              CONTROLES — JOGADOR 2 (2P)
            </div>
            <div className="grid grid-cols-2 gap-y-1 text-xs font-ui text-slate-200">
              <span>Movimento:</span>
              <span className="font-bold text-white">↑ (Pular) / ← / ↓ / →</span>
              <span>Soco Rápido:</span>
              <span className="font-bold text-white">Numpad 1</span>
              <span>Chute Médio:</span>
              <span className="font-bold text-white">Numpad 2</span>
              <span>Ataque Pesado:</span>
              <span className="font-bold text-white">Numpad 5</span>
              <span>Especial 1 (50%):</span>
              <span className="font-bold text-cyan-300">Numpad 3</span>
              <span>Super Especial 2 (100%):</span>
              <span className="font-bold text-amber-300">↓ + Num 3  ou  Num 5 + 3</span>
              <span>Defesa (-75% dano):</span>
              <span className="font-bold text-white">Segurar para trás</span>
            </div>
          </div>
        </div>

        {/* Fighters Specials */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {FIGHTERS_ROSTER.map((f) => (
            <div
              key={f.id}
              className="bg-slate-900/90 border-2 border-slate-600 p-3"
            >
              <div className="flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2">
                <span className="font-arcade text-xs text-white">{f.name}</span>
                <span className="font-ui text-xs text-amber-300 font-bold">
                  {f.archetype}
                </span>
              </div>

              <div className="space-y-2.5 text-xs font-ui">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-arcade text-[10px] text-cyan-300">
                      {f.special1.name}
                    </span>
                    <span className="text-cyan-200 font-bold">50% BARRA</span>
                  </div>
                  <div className="text-slate-300 mt-0.5">{f.special1.summary}</div>
                  <div className="text-slate-400 mt-0.5">
                    1P: <strong className="text-white">{f.special1.commandP1}</strong> · 2P:{' '}
                    <strong className="text-white">{f.special1.commandP2}</strong>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-arcade text-[10px] text-amber-300">
                      {f.special2.name}
                    </span>
                    <span className="text-amber-300 font-bold">100% SUPER</span>
                  </div>
                  <div className="text-slate-300 mt-0.5">{f.special2.summary}</div>
                  <div className="text-slate-400 mt-0.5">
                    1P: <strong className="text-white">{f.special2.commandP1}</strong> · 2P:{' '}
                    <strong className="text-white">{f.special2.commandP2}</strong>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

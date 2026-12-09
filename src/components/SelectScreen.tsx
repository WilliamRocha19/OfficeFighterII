import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import { ASSET_URLS, FIGHTERS_ROSTER } from '../game/roster';
import { sound } from '../game/sound';
import { FighterId, GameAssets, GameMode } from '../game/types';

interface SelectScreenProps {
  mode: GameMode;
  assets: GameAssets;
  onConfirm: (p1: FighterId, p2: FighterId | null) => void;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
}

const IdleSpritePreview: React.FC<{
  assets: GameAssets;
  fighterId: FighterId;
  facing: 1 | -1;
  altPalette?: boolean;
}> = ({ assets, fighterId, facing, altPalette }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const draw = (now: number) => {
      const sprites = assets.fighters[fighterId];
      const cell = altPalette ? sprites.p2AltCells[0] : sprites.cells[0];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (cell) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        const scale = Math.min(
          (canvas.height - 20) / cell.height,
          (canvas.width - 20) / cell.width
        );
        const breathY = 1 + (Math.sin(now * 0.006) * 0.5 + 0.5) * 0.015;
        const w = Math.round(cell.width * scale);
        const h = Math.round(cell.height * scale * breathY);
        const groundY = canvas.height - 14;

        // Ground shadow fixed on groundY
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.ellipse(canvas.width / 2, groundY, 46, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        // Feet firmly anchored on groundY + 4 overlapping shadow center
        ctx.translate(canvas.width / 2, groundY + 4);
        ctx.scale(facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [assets, fighterId, facing, altPalette]);

  return (
    <canvas
      ref={canvasRef}
      width={200}
      height={210}
      className="w-[190px] h-[200px] pixelated"
    />
  );
};

export const SelectScreen: React.FC<SelectScreenProps> = ({
  mode,
  assets,
  onConfirm,
  onBack,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
}) => {
  const isTwoPlayer = mode === 'PVP' || mode === 'BONUS_2P';
  const isBonus = mode === 'BONUS_1P' || mode === 'BONUS_2P';

  const [p1Idx, setP1Idx] = useState(0);
  const [p2Idx, setP2Idx] = useState(1);
  const [p1Locked, setP1Locked] = useState(false);
  const [p2Locked, setP2Locked] = useState(false);

  const p1Config = FIGHTERS_ROSTER[p1Idx];
  const p2Config = isTwoPlayer
    ? FIGHTERS_ROSTER[p2Idx]
    : mode === 'ARCADE_CPU'
      ? FIGHTERS_ROSTER[(p1Idx + 1) % FIGHTERS_ROSTER.length]
      : null;

  const isMirror = Boolean(isTwoPlayer && p2Config && p1Config.id === p2Config.id);

  // Launch match automatically once selection is locked
  useEffect(() => {
    if (isTwoPlayer) {
      if (p1Locked && p2Locked) {
        const timer = setTimeout(() => {
          onConfirm(FIGHTERS_ROSTER[p1Idx].id, FIGHTERS_ROSTER[p2Idx].id);
        }, 520);
        return () => clearTimeout(timer);
      }
    } else if (p1Locked) {
      const cpuFighter =
        mode === 'ARCADE_CPU'
          ? FIGHTERS_ROSTER[(p1Idx + 1) % FIGHTERS_ROSTER.length].id
          : null;
      const timer = setTimeout(() => {
        onConfirm(FIGHTERS_ROSTER[p1Idx].id, cpuFighter);
      }, 520);
      return () => clearTimeout(timer);
    }
  }, [isTwoPlayer, mode, onConfirm, p1Idx, p1Locked, p2Idx, p2Locked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (e.code === 'Escape') {
        sound.menuBack();
        onBack();
        return;
      }

      // P1 Controls: A / D + G (or Enter in 1P modes)
      if (!p1Locked) {
        if (e.code === 'KeyA' || (!isTwoPlayer && e.code === 'ArrowLeft')) {
          sound.menuMove();
          setP1Idx((i) => (i - 1 + FIGHTERS_ROSTER.length) % FIGHTERS_ROSTER.length);
        } else if (e.code === 'KeyD' || (!isTwoPlayer && e.code === 'ArrowRight')) {
          sound.menuMove();
          setP1Idx((i) => (i + 1) % FIGHTERS_ROSTER.length);
        } else if (
          e.code === 'KeyG' ||
          (!isTwoPlayer && (e.code === 'Enter' || e.code === 'Space'))
        ) {
          sound.menuSelect();
          setP1Locked(true);
        }
      }

      // P2 Controls: ArrowLeft / ArrowRight + Numpad1
      if (isTwoPlayer && !p2Locked) {
        if (e.code === 'ArrowLeft') {
          sound.menuMove();
          setP2Idx((i) => (i - 1 + FIGHTERS_ROSTER.length) % FIGHTERS_ROSTER.length);
        } else if (e.code === 'ArrowRight') {
          sound.menuMove();
          setP2Idx((i) => (i + 1) % FIGHTERS_ROSTER.length);
        } else if (e.code === 'Numpad1') {
          sound.menuSelect();
          setP2Locked(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTwoPlayer, onBack, p1Locked, p2Locked]);

  const modeTitle =
    mode === 'ARCADE_CPU'
      ? '1P vs CPU — MODO ARCADE'
      : mode === 'PVP'
        ? 'PVP LOCAL — 1P vs 2P'
        : mode === 'BONUS_1P'
          ? 'FASE BÔNUS — 1P vs KWID'
          : 'FASE BÔNUS — 2P vs KWID (CO-OP)';

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col justify-between bg-[#080d1d]">
      <img
        src={isBonus ? ASSET_URLS.arenaKwid : ASSET_URLS.arenaEscritorio}
        alt="Fundo Seleção"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-35"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#060a18]/90 via-[#0a1026]/80 to-[#060914]/95" />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between px-5 pt-3">
        <button
          type="button"
          onClick={() => {
            sound.menuBack();
            onBack();
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900/90 border-2 border-slate-500 text-slate-200 hover:border-amber-400 hover:text-amber-300 font-arcade text-[10px] cursor-pointer whitespace-nowrap shrink-0"
        >
          <ArrowLeft size={14} />
          <span>VOLTAR</span>
        </button>

        <div className="flex flex-col items-center">
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
            className="mb-1 flex items-center gap-1.5 px-2.5 py-1 bg-slate-950/90 border border-amber-400/75 text-amber-300 hover:bg-amber-400 hover:text-slate-950 font-arcade text-[9px] cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span>{isFullscreen ? 'SAIR TELA CHEIA' : 'TELA CHEIA'}</span>
          </button>
          <h1 className="font-arcade text-amber-300 text-sm sm:text-base md:text-lg arcade-text-shadow">
            SELECIONE SEU LUTADOR
          </h1>
          <div className="font-ui text-xs sm:text-sm text-sky-300 font-bold tracking-wider">
            {modeTitle}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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
            className={`flex items-center justify-center w-9 h-9 border-2 cursor-pointer transition-colors ${
              touchControlsEnabled
                ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                : 'bg-slate-950/85 border-slate-500 text-slate-300 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={16} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-9 h-9 bg-slate-950/85 border-2 border-slate-500 text-slate-200 hover:border-amber-400 hover:text-amber-300 cursor-pointer shrink-0"
          >
            {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </div>

      {/* Main Split Preview + Roster Cards */}
      <div className="relative z-10 flex-1 grid grid-cols-12 gap-4 items-center px-6 py-2">
        {/* P1 Preview Panel */}
        <div className="col-span-4 flex flex-col items-center bg-slate-950/80 border-2 border-sky-400/80 p-3 shadow-[0_6px_0_#000]">
          <div className="w-full flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2">
            <span className="font-arcade text-xs text-sky-400">
              1P {p1Locked ? 'PRONTO!' : 'ESCOLHENDO'}
            </span>
            <span className="font-ui text-xs text-slate-300 font-bold">
              {p1Config.archetype}
            </span>
          </div>

          <IdleSpritePreview
            assets={assets}
            fighterId={p1Config.id}
            facing={1}
          />

          <div className="font-arcade text-sm sm:text-base text-white arcade-text-shadow mt-1">
            {p1Config.name}
          </div>

          <div className="w-full mt-2 space-y-1.5 text-left border-t border-slate-800 pt-2">
            <div className="text-xs font-ui">
              <span className="text-cyan-300 font-bold">ESP 1 (50%): </span>
              <span className="text-white font-bold">{p1Config.special1.name}</span>
            </div>
            <div className="text-xs font-ui">
              <span className="text-amber-300 font-bold">SUPER (100%): </span>
              <span className="text-white font-bold">{p1Config.special2.name}</span>
            </div>
          </div>

          {!p1Locked && (
            <button
              type="button"
              onClick={() => {
                sound.menuSelect();
                setP1Locked(true);
              }}
              className="mt-3 w-full py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-arcade text-[10px] cursor-pointer whitespace-nowrap"
            >
              CONFIRMAR 1P (G)
            </button>
          )}
        </div>

        {/* Center Portrait Selector */}
        <div className="col-span-4 flex flex-col items-center justify-center gap-3">
          <div className="grid grid-cols-2 gap-3 w-full">
            {FIGHTERS_ROSTER.map((fighter, idx) => {
              const isP1 = p1Idx === idx;
              const isP2 = isTwoPlayer && p2Idx === idx;
              const isCpuPick = mode === 'ARCADE_CPU' && p2Config?.id === fighter.id;
              const portrait = assets.fighters[fighter.id].portraitUrl;

              return (
                <div
                  key={fighter.id}
                  className={`relative bg-slate-900/95 border-2 p-2 flex flex-col items-center transition-transform ${
                    isP1 && isP2
                      ? 'border-amber-300 scale-[1.03]'
                      : isP1
                        ? 'border-sky-400 scale-[1.03]'
                        : isP2 || isCpuPick
                          ? 'border-red-500'
                          : 'border-slate-700'
                  }`}
                >
                  <div className="w-full aspect-square bg-slate-950 border border-slate-700 overflow-hidden flex items-end justify-center mb-2">
                    <img
                      src={portrait}
                      alt={fighter.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain pixelated"
                    />
                  </div>
                  <div className="font-arcade text-[10px] text-white text-center leading-tight">
                    {fighter.name}
                  </div>
                  <div className="font-ui text-xs text-slate-300 mt-0.5">
                    {fighter.archetype}
                  </div>

                  {/* Click selection buttons */}
                  <div className="w-full flex gap-1.5 mt-2">
                    <button
                      type="button"
                      disabled={p1Locked}
                      onClick={() => {
                        sound.menuSelect();
                        setP1Idx(idx);
                        if (!isTwoPlayer) {
                          setP1Locked(true);
                        }
                      }}
                      className={`flex-1 py-1.5 font-arcade text-[9px] cursor-pointer transition-colors ${
                        isP1
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-sky-300 hover:bg-sky-500/30'
                      } disabled:opacity-60`}
                    >
                      1P
                    </button>
                    {isTwoPlayer && (
                      <button
                        type="button"
                        disabled={p2Locked}
                        onClick={() => {
                          sound.menuSelect();
                          setP2Idx(idx);
                        }}
                        className={`flex-1 py-1.5 font-arcade text-[9px] cursor-pointer transition-colors ${
                          isP2
                            ? 'bg-red-500 text-white'
                            : 'bg-slate-800 text-red-300 hover:bg-red-500/30'
                        } disabled:opacity-60`}
                      >
                        2P
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="text-center font-arcade text-xl text-amber-400 arcade-text-shadow">
            VS
          </div>

          {isTwoPlayer && (
            <div className="text-center font-ui text-xs text-slate-300 leading-snug">
              <div>1P: A / D + G · 2P: ← / → + Numpad 1</div>
              <div>(Ou clique direto nos botões 1P / 2P acima)</div>
            </div>
          )}
        </div>

        {/* Right Preview Panel (P2 / CPU / KWID) */}
        <div className="col-span-4 flex flex-col items-center bg-slate-950/80 border-2 border-red-500/80 p-3 shadow-[0_6px_0_#000]">
          {p2Config ? (
            <>
              <div className="w-full flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2">
                <span className="font-arcade text-xs text-red-400">
                  {mode === 'ARCADE_CPU'
                    ? 'CPU'
                    : p2Locked
                      ? '2P PRONTO!'
                      : '2P ESCOLHENDO'}
                </span>
                <span className="font-ui text-xs text-slate-300 font-bold">
                  {p2Config.archetype}
                </span>
              </div>

              <IdleSpritePreview
                assets={assets}
                fighterId={p2Config.id}
                facing={-1}
                altPalette={isMirror}
              />

              <div className="font-arcade text-sm sm:text-base text-white arcade-text-shadow mt-1">
                {p2Config.name}
              </div>

              <div className="w-full mt-2 space-y-1.5 text-left border-t border-slate-800 pt-2">
                <div className="text-xs font-ui">
                  <span className="text-cyan-300 font-bold">ESP 1 (50%): </span>
                  <span className="text-white font-bold">{p2Config.special1.name}</span>
                </div>
                <div className="text-xs font-ui">
                  <span className="text-amber-300 font-bold">SUPER (100%): </span>
                  <span className="text-white font-bold">{p2Config.special2.name}</span>
                </div>
              </div>

              {isTwoPlayer && !p2Locked && (
                <button
                  type="button"
                  onClick={() => {
                    sound.menuSelect();
                    setP2Locked(true);
                  }}
                  className="mt-3 w-full py-2 bg-red-500 hover:bg-red-400 text-white font-arcade text-[10px] cursor-pointer whitespace-nowrap"
                >
                  CONFIRMAR 2P (NUM 1)
                </button>
              )}
            </>
          ) : (
            <>
              <div className="w-full flex items-center justify-between border-b border-slate-700 pb-1.5 mb-2">
                <span className="font-arcade text-xs text-amber-400">ALVO BÔNUS</span>
                <span className="font-ui text-xs text-slate-300 font-bold">300 HP</span>
              </div>

              <div className="w-[175px] h-[184px] flex items-center justify-center">
                <img
                  src={assets.kwidUrls[0]}
                  alt="Kwid Branco"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto object-contain pixelated"
                />
              </div>

              <div className="font-arcade text-sm sm:text-base text-amber-300 arcade-text-shadow mt-1">
                KWID BRANCO
              </div>
              <div className="w-full mt-2 text-xs font-ui text-slate-300 border-t border-slate-800 pt-2 text-center">
                Vaga Reservada Diretoria · 40 segundos para destruir 100% do veículo!
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom status line */}
      <div className="relative z-10 pb-3 px-4 text-center font-ui text-xs sm:text-sm text-slate-300">
        {isTwoPlayer
          ? '1P: A/D + G · 2P: ←/→ + Numpad 1 · ESC Voltar'
          : 'A/D ou ←/→ Escolher · G ou ENTER Confirmar · ESC Voltar'}
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Lock,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PlayerActionKey } from '../game/input';
import { getFighterConfig } from '../game/roster';
import { sound } from '../game/sound';
import { FighterId, GameAssets, GameMode } from '../game/types';

export type SelectVirtualInputHandler = (
  action: PlayerActionKey | 'start' | 'back',
  pressed: boolean
) => void;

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
  virtualInputRef?: React.MutableRefObject<SelectVirtualInputHandler | null>;
}

const GRID_COLS = 4;
const GRID_ROWS = 3;

// Exact 12-slot roster layout (indices 0..11, left-to-right, top-to-bottom)
// Index 0 (Row 1, Col 1): WILL ROCHA
// Index 3 (Row 1, Col 4): PAULO
// All other 10 slots: locked '?'
const GRID_SLOTS: Array<FighterId | null> = [
  'will',
  null,
  null,
  'paulo',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
];

function moveGridIndex(current: number, dx: number, dy: number): number {
  const col = ((current % GRID_COLS) + dx + GRID_COLS) % GRID_COLS;
  const row =
    ((Math.floor(current / GRID_COLS) + dy + GRID_ROWS) % GRID_ROWS);
  return row * GRID_COLS + col;
}

const MiniFighterStage: React.FC<{
  assets: GameAssets;
  fighterId: FighterId;
  facing: 1 | -1;
  confirmed: boolean;
  altPalette?: boolean;
}> = ({ assets, fighterId, facing, confirmed, altPalette }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const draw = (now: number) => {
      const sprites = assets.fighters[fighterId];
      // Slot 0 = Idle while choosing, Slot 13 = Victory pose upon confirm
      const cellIndex = confirmed ? 13 : 0;
      const cell = altPalette
        ? sprites.p2AltCells[cellIndex]
        : sprites.cells[cellIndex];

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (cell) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;

        const maxH = canvas.height - 22;
        const maxW = canvas.width - 22;
        const scale = Math.min(maxH / cell.height, maxW / cell.width);
        // Strictly grounded micro-breathing via bottom-anchored scaleY only (zero vertical bob)
        const breathY = confirmed
          ? 1
          : 1 + (Math.sin(now * 0.0065) * 0.5 + 0.5) * 0.015;
        const w = Math.round(cell.width * scale);
        const h = Math.round(cell.height * scale * breathY);
        const groundY = canvas.height - 14;

        // Ground shadow fixed directly under feet
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.beginPath();
        ctx.ellipse(canvas.width / 2, groundY, 44, 8, 0, 0, Math.PI * 2);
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
  }, [assets, fighterId, facing, confirmed, altPalette]);

  return (
    <canvas
      ref={canvasRef}
      width={184}
      height={196}
      className="w-[172px] h-[184px] pixelated pointer-events-none select-none"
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
  virtualInputRef,
}) => {
  const isTwoPlayer = mode === 'PVP' || mode === 'BONUS_2P';
  const isArcadeCpu = mode === 'ARCADE_CPU';
  const isBonus1P = mode === 'BONUS_1P';

  // Cursors: P1 starts on slot 0 (Will), P2 starts on slot 3 (Paulo) in 2P modes
  const [p1Slot, setP1Slot] = useState<number>(0);
  const [p2Slot, setP2Slot] = useState<number>(isTwoPlayer ? 3 : -1);
  const [p1Locked, setP1Locked] = useState(false);
  const [p2Locked, setP2Locked] = useState(false);
  const [p1FlashKey, setP1FlashKey] = useState(0);
  const [p2FlashKey, setP2FlashKey] = useState(0);
  const [deniedSlot, setDeniedSlot] = useState<number | null>(null);
  const [cpuSelecting, setCpuSelecting] = useState(false);

  const launchingRef = useRef(false);
  const deniedTimerRef = useRef<number | null>(null);
  const virtualPressedRef = useRef<Record<string, boolean>>({});

  const p1FighterId = GRID_SLOTS[p1Slot] ?? null;
  const p2FighterId = p2Slot >= 0 ? GRID_SLOTS[p2Slot] ?? null : null;

  const p1Config = p1FighterId ? getFighterConfig(p1FighterId) : null;
  const p2Config = p2FighterId ? getFighterConfig(p2FighterId) : null;

  const isMirror = Boolean(
    p1FighterId && p2FighterId && p1FighterId === p2FighterId
  );

  const triggerDenied = useCallback((slotIdx: number) => {
    sound.selectLocked();
    setDeniedSlot(slotIdx);
    if (deniedTimerRef.current !== null) {
      window.clearTimeout(deniedTimerRef.current);
    }
    deniedTimerRef.current = window.setTimeout(() => {
      setDeniedSlot(null);
    }, 260);
  }, []);

  useEffect(() => {
    return () => {
      if (deniedTimerRef.current !== null) {
        window.clearTimeout(deniedTimerRef.current);
      }
    };
  }, []);

  // Reset state if mode changes
  useEffect(() => {
    setP1Slot(0);
    setP2Slot(isTwoPlayer ? 3 : -1);
    setP1Locked(false);
    setP2Locked(false);
    setCpuSelecting(false);
    launchingRef.current = false;
  }, [isTwoPlayer, mode]);

  const confirmP1 = useCallback(() => {
    if (p1Locked || launchingRef.current) return;
    const fighter = GRID_SLOTS[p1Slot];
    if (!fighter) {
      triggerDenied(p1Slot);
      return;
    }
    sound.selectConfirm();
    setP1Locked(true);
    setP1FlashKey((k) => k + 1);
  }, [p1Locked, p1Slot, triggerDenied]);

  const confirmP2 = useCallback(() => {
    if (!isTwoPlayer || p2Locked || launchingRef.current) return;
    const fighter = p2Slot >= 0 ? GRID_SLOTS[p2Slot] : null;
    if (!fighter) {
      triggerDenied(p2Slot);
      return;
    }
    sound.selectConfirm();
    setP2Locked(true);
    setP2FlashKey((k) => k + 1);
  }, [isTwoPlayer, p2Locked, p2Slot, triggerDenied]);

  const cancelOrBackP1 = useCallback(() => {
    if (launchingRef.current) return;
    if (p1Locked && isTwoPlayer && !p2Locked) {
      sound.menuBack();
      setP1Locked(false);
      return;
    }
    if (!p1Locked || !isArcadeCpu) {
      sound.menuBack();
      onBack();
    }
  }, [isArcadeCpu, isTwoPlayer, onBack, p1Locked, p2Locked]);

  const cancelP2 = useCallback(() => {
    if (!isTwoPlayer || launchingRef.current) return;
    if (p2Locked && !p1Locked) {
      sound.menuBack();
      setP2Locked(false);
    }
  }, [isTwoPlayer, p1Locked, p2Locked]);

  // ARCADE_CPU: automatic red CPU roulette after P1 confirms
  useEffect(() => {
    if (!isArcadeCpu || !p1Locked || !p1FighterId) return;

    const targetSlot = p1FighterId === 'will' ? 3 : 0;
    const targetFighter: FighterId = p1FighterId === 'will' ? 'paulo' : 'will';
    setCpuSelecting(true);

    // Classic fast arcade cursor sequence ending on opponent slot
    const sequence =
      targetSlot === 3 ? [1, 2, 7, 6, 3] : [2, 1, 4, 5, 0];

    const timers: number[] = [];
    sequence.forEach((slotIdx, step) => {
      const t = window.setTimeout(() => {
        setP2Slot(slotIdx);
        if (step < sequence.length - 1) {
          sound.menuMove();
        } else {
          sound.selectConfirm();
          setP2Locked(true);
          setP2FlashKey((k) => k + 1);
          setCpuSelecting(false);
          launchingRef.current = true;

          const launchTimer = window.setTimeout(() => {
            onConfirm(p1FighterId, targetFighter);
          }, 760);
          timers.push(launchTimer);
        }
      }, 170 + step * 95);
      timers.push(t);
    });

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [isArcadeCpu, onConfirm, p1FighterId, p1Locked]);

  // BONUS_1P: launch match cleanly after P1 confirms
  useEffect(() => {
    if (!isBonus1P || !p1Locked || !p1FighterId) return;
    launchingRef.current = true;
    const timer = window.setTimeout(() => {
      onConfirm(p1FighterId, null);
    }, 640);
    return () => window.clearTimeout(timer);
  }, [isBonus1P, onConfirm, p1FighterId, p1Locked]);

  // PVP & BONUS_2P: launch match once both P1 and P2 confirm
  useEffect(() => {
    if (!isTwoPlayer || !p1Locked || !p2Locked || !p1FighterId || !p2FighterId) {
      return;
    }
    launchingRef.current = true;
    const timer = window.setTimeout(() => {
      onConfirm(p1FighterId, p2FighterId);
    }, 680);
    return () => window.clearTimeout(timer);
  }, [isTwoPlayer, onConfirm, p1FighterId, p1Locked, p2FighterId, p2Locked]);

  // Wire mobile DuckStation virtual controls into SelectScreen P1 navigation
  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPressedRef.current[action]);
      virtualPressedRef.current[action] = pressed;
      if (!pressed || prev) return; // strictly rising edge

      sound.unlock();

      if (action === 'back' || action === 'kick') {
        cancelOrBackP1();
        return;
      }
      if (
        action === 'punch' ||
        action === 'special' ||
        action === 'heavy' ||
        action === 'start'
      ) {
        confirmP1();
        return;
      }
      if (p1Locked || launchingRef.current) return;

      if (action === 'left') {
        sound.menuMove();
        setP1Slot((s) => moveGridIndex(s, -1, 0));
      } else if (action === 'right') {
        sound.menuMove();
        setP1Slot((s) => moveGridIndex(s, 1, 0));
      } else if (action === 'up') {
        sound.menuMove();
        setP1Slot((s) => moveGridIndex(s, 0, -1));
      } else if (action === 'down') {
        sound.menuMove();
        setP1Slot((s) => moveGridIndex(s, 0, 1));
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  }, [cancelOrBackP1, confirmP1, p1Locked, virtualInputRef]);

  // Keyboard controls (P1: WASD + G/Enter + H/Esc; P2: Arrows + Num1/Num3 + Num2)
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

      sound.unlock();

      if (e.code === 'Escape') {
        sound.menuBack();
        onBack();
        return;
      }

      if (e.code === 'KeyH') {
        cancelOrBackP1();
        return;
      }

      // P1 navigation & confirm
      if (!p1Locked && !launchingRef.current) {
        if (e.code === 'KeyA' || (!isTwoPlayer && e.code === 'ArrowLeft')) {
          sound.menuMove();
          setP1Slot((s) => moveGridIndex(s, -1, 0));
        } else if (
          e.code === 'KeyD' ||
          (!isTwoPlayer && e.code === 'ArrowRight')
        ) {
          sound.menuMove();
          setP1Slot((s) => moveGridIndex(s, 1, 0));
        } else if (
          e.code === 'KeyW' ||
          (!isTwoPlayer && e.code === 'ArrowUp')
        ) {
          sound.menuMove();
          setP1Slot((s) => moveGridIndex(s, 0, -1));
        } else if (
          e.code === 'KeyS' ||
          (!isTwoPlayer && e.code === 'ArrowDown')
        ) {
          sound.menuMove();
          setP1Slot((s) => moveGridIndex(s, 0, 1));
        } else if (
          e.code === 'KeyG' ||
          e.code === 'Enter' ||
          (!isTwoPlayer && e.code === 'Space')
        ) {
          confirmP1();
        }
      }

      // P2 navigation & confirm (2P modes)
      if (isTwoPlayer && !launchingRef.current) {
        if (e.code === 'Numpad2') {
          cancelP2();
          return;
        }
        if (!p2Locked) {
          if (e.code === 'ArrowLeft') {
            sound.menuMove();
            setP2Slot((s) => moveGridIndex(s < 0 ? 3 : s, -1, 0));
          } else if (e.code === 'ArrowRight') {
            sound.menuMove();
            setP2Slot((s) => moveGridIndex(s < 0 ? 3 : s, 1, 0));
          } else if (e.code === 'ArrowUp') {
            sound.menuMove();
            setP2Slot((s) => moveGridIndex(s < 0 ? 3 : s, 0, -1));
          } else if (e.code === 'ArrowDown') {
            sound.menuMove();
            setP2Slot((s) => moveGridIndex(s < 0 ? 3 : s, 0, 1));
          } else if (e.code === 'Numpad1' || e.code === 'Numpad3') {
            confirmP2();
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cancelOrBackP1,
    cancelP2,
    confirmP1,
    confirmP2,
    isTwoPlayer,
    onBack,
    p1Locked,
    p2Locked,
  ]);

  // Mouse / Direct Touch handler on any of the 12 grid slots
  const handleSlotClick = (slotIdx: number) => {
    if (launchingRef.current) return;
    sound.unlock();
    const fighter = GRID_SLOTS[slotIdx];

    // Determine which player is actively picking via click/touch
    const editingP2 = isTwoPlayer && p1Locked && !p2Locked;

    if (!fighter) {
      if (editingP2) {
        setP2Slot(slotIdx);
      } else if (!p1Locked) {
        setP1Slot(slotIdx);
      }
      triggerDenied(slotIdx);
      return;
    }

    if (editingP2) {
      if (p2Slot === slotIdx) {
        sound.selectConfirm();
        setP2Locked(true);
        setP2FlashKey((k) => k + 1);
      } else {
        sound.menuMove();
        setP2Slot(slotIdx);
      }
      return;
    }

    if (!p1Locked) {
      if (p1Slot === slotIdx) {
        sound.selectConfirm();
        setP1Locked(true);
        setP1FlashKey((k) => k + 1);
      } else {
        sound.menuMove();
        setP1Slot(slotIdx);
      }
    }
  };

  const modeLabel =
    mode === 'ARCADE_CPU'
      ? 'MODO ARCADE · 1P VS CPU'
      : mode === 'PVP'
        ? 'PVP LOCAL · 1P VS 2P'
        : mode === 'BONUS_1P'
          ? 'FASE BÔNUS · 1P VS KWID'
          : 'FASE BÔNUS · 2P CO-OP';

  const rightHeaderLabel = isBonus1P
    ? 'ALVO BÔNUS'
    : isArcadeCpu
      ? cpuSelecting
        ? 'CPU ESCOLHENDO...'
        : p2Locked
          ? 'CPU PRONTO!'
          : '2P / CPU'
      : p2Locked
        ? '2P PRONTO!'
        : '2P SELECT';

  const topMarqueeText =
    'SELECT PLAYER  •  OFFICE FIGHTER II  •  ESCOLHA SEU LUTADOR  •  SELECT PLAYER  •  OFFICE FIGHTER II  •  ESCOLHA SEU LUTADOR  •  ';
  const bottomMarqueeText =
    'OFFICE FIGHTER II  •  A BATALHA DA MESA ÚNICA  •  OFFICE FIGHTER II  •  A BATALHA DA MESA ÚNICA  •  ';

  const p1BigPortrait = p1FighterId
    ? assets.fighters[p1FighterId].bigPortraitUrl
    : null;
  const p2BigPortrait = p2FighterId
    ? isMirror
      ? assets.fighters[p2FighterId].bigPortraitAltUrl
      : assets.fighters[p2FighterId].bigPortraitUrl
    : null;

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col bg-[#04060d] select-none">
      {/* Subtle arcade scanline grid texture */}
      <div
        className="pointer-events-none absolute inset-0 z-30 opacity-[0.07]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, #000 0px, #000 2px, transparent 2px, transparent 4px)',
        }}
      />

      {/* TOP MARQUEE BAR (40px) */}
      <div className="relative z-40 h-[40px] shrink-0 bg-[#050814] border-b-2 border-amber-400/80 overflow-hidden flex items-center">
        <div className="flex w-max whitespace-nowrap animate-sfa3-marquee-left">
          <span className="font-arcade text-[15px] tracking-wider text-amber-300 arcade-text-shadow-sm pr-6">
            {topMarqueeText}
          </span>
          <span
            aria-hidden="true"
            className="font-arcade text-[15px] tracking-wider text-amber-300 arcade-text-shadow-sm pr-6"
          >
            {topMarqueeText}
          </span>
        </div>

        {/* Left Corner Back Button */}
        <div className="absolute left-0 inset-y-0 flex items-center pl-2.5 pr-5 bg-gradient-to-r from-[#050814] via-[#050814]/95 to-transparent">
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onBack();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-950/95 border-2 border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300 font-arcade text-[9px] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft size={12} />
            <span>VOLTAR</span>
          </button>
        </div>

        {/* Right Corner Utility Controls */}
        <div className="absolute right-0 inset-y-0 flex items-center gap-1.5 pr-2.5 pl-6 bg-gradient-to-l from-[#050814] via-[#050814]/95 to-transparent">
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
            className="flex items-center gap-1 px-2 py-1 bg-slate-950/95 border border-amber-400/80 text-amber-300 hover:bg-amber-400 hover:text-slate-950 font-arcade text-[8px] cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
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
            className={`flex items-center justify-center w-7 h-7 border cursor-pointer transition-colors ${
              touchControlsEnabled
                ? 'bg-sky-500/30 border-sky-400 text-sky-300'
                : 'bg-slate-950/95 border-slate-500 text-slate-300 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={14} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-7 h-7 bg-slate-950/95 border border-slate-500 text-slate-200 hover:border-amber-400 hover:text-amber-300 cursor-pointer"
          >
            {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        </div>
      </div>

      {/* SUB-BAR: 1P SELECT (Blue) | MODE | 2P / CPU (Red) (30px) */}
      <div className="relative z-30 h-[30px] shrink-0 bg-[#090d1b] border-b-2 border-slate-800 flex items-center justify-between px-5">
        <div className="flex items-center gap-2.5">
          <span className="inline-block w-2.5 h-2.5 bg-[#00AAFF] shadow-[0_0_8px_#00AAFF]" />
          <span className="font-arcade text-[12px] tracking-wider text-[#38bdf8] arcade-text-shadow-sm">
            {p1Locked ? '1P PRONTO!' : '1P SELECT'}
          </span>
        </div>

        <div className="font-ui text-[13px] font-bold tracking-[0.18em] text-amber-300 uppercase">
          {modeLabel}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="font-arcade text-[12px] tracking-wider text-[#ff4444] arcade-text-shadow-sm">
            {rightHeaderLabel}
          </span>
          <span className="inline-block w-2.5 h-2.5 bg-[#FF2222] shadow-[0_0_8px_#FF2222]" />
        </div>
      </div>

      {/* MAIN STREET FIGHTER ALPHA 3 SPLIT ARENA (614px) */}
      <div className="relative flex-1 w-full overflow-hidden flex bg-[#060913]">
        {/* ================= LEFT SIDE: 1P BLUE PANEL ================= */}
        <div className="relative w-1/2 h-full overflow-hidden border-r border-slate-900/80">
          {p1Config && p1BigPortrait ? (
            <>
              {/* Diagonal Blue Ray Gradient */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(128deg, #00184a 0%, #003388 32%, #0077dd 70%, #00AAFF 100%)',
                }}
              />
              {/* Diagonal Speed Stripes */}
              <div
                className="absolute inset-0 opacity-30"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-26deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 14px, transparent 14px, transparent 42px)',
                }}
              />
              {/* Dark vignette bottom & center seam for strong contrast */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(0,12,38,0.2) 0%, transparent 45%, rgba(2,6,18,0.88) 92%, rgba(2,6,18,0.97) 100%)',
                }}
              />

              {/* BIG PORTRAIT P1 (Waist-up, scaleX = 1 looking RIGHT toward center) */}
              <div
                key={`p1-portrait-${p1Config.id}`}
                className="absolute inset-y-0 left-[-14px] w-[460px] flex items-end justify-start pointer-events-none animate-sfa3-slide-left"
              >
                <img
                  src={p1BigPortrait}
                  alt={p1Config.name}
                  referrerPolicy="no-referrer"
                  className="h-[94%] w-auto max-w-none object-contain object-bottom drop-shadow-[6px_0_16px_rgba(0,0,0,0.72)]"
                />
              </div>

              {/* MINI ANIMATED SPRITE IN FRONT OF LOWER PORTRAIT */}
              <div className="absolute left-[228px] bottom-[92px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p1Config.id}
                  facing={1}
                  confirmed={p1Locked}
                />
              </div>

              {/* P1 CONFIRMATION WHITE FLASH */}
              {p1FlashKey > 0 && (
                <div
                  key={`p1-flash-${p1FlashKey}`}
                  className="pointer-events-none absolute inset-0 z-20 bg-white animate-sfa3-flash"
                />
              )}

              {/* P1 STYLIZED ARCADE NAMEPLATE (BOTTOM LEFT) */}
              <div className="absolute left-0 right-[185px] bottom-0 z-10 px-6 pb-4 pt-6 bg-gradient-to-t from-[#020612]/95 via-[#030b20]/80 to-transparent">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 bg-[#0099FF] text-slate-950 font-arcade text-[9px] tracking-wider">
                    1P
                  </span>
                  <span className="font-ui text-[13px] font-bold uppercase tracking-[0.2em] text-sky-200">
                    {p1Config.archetype}
                  </span>
                  {p1Locked && (
                    <span className="ml-auto px-2 py-0.5 bg-amber-400 text-slate-950 font-arcade text-[9px]">
                      PRONTO!
                    </span>
                  )}
                </div>

                <div
                  className="font-arcade text-[27px] leading-none text-white italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #002266, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 0 0 18px rgba(0,170,255,0.75)',
                  }}
                >
                  {p1Config.name}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  <div className="font-ui text-[12px] text-sky-100/90 truncate">
                    <span className="text-cyan-300 font-bold">ESP: </span>
                    {p1Config.special1.name}
                    <span className="mx-1.5 text-slate-500">|</span>
                    <span className="text-amber-300 font-bold">SUPER: </span>
                    {p1Config.special2.name}
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  {!p1Locked ? (
                    <button
                      type="button"
                      onClick={confirmP1}
                      className="px-4 py-1.5 bg-[#0099FF] hover:bg-[#38bdf8] text-slate-950 font-arcade text-[10px] border-2 border-white/80 shadow-[0_3px_0_#002255] cursor-pointer whitespace-nowrap"
                    >
                      CONFIRMAR 1P (G)
                    </button>
                  ) : (
                    isTwoPlayer &&
                    !p2Locked && (
                      <button
                        type="button"
                        onClick={cancelOrBackP1}
                        className="px-3 py-1 bg-slate-900/90 hover:bg-slate-800 text-sky-200 font-arcade text-[9px] border border-sky-400/70 cursor-pointer whitespace-nowrap"
                      >
                        TROCAR 1P (H)
                      </button>
                    )
                  )}
                </div>
              </div>
            </>
          ) : (
            /* LOCKED '?' SLOT STATE FOR P1 (NO ART, NO NAME) */
            <div className="relative w-full h-full bg-[#070912] flex flex-col items-center justify-center pr-[190px]">
              <div
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-35deg, #111827 0px, #111827 12px, #05070e 12px, #05070e 24px)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="w-24 h-24 border-2 border-slate-700 bg-slate-950/90 flex items-center justify-center mb-4 shadow-[inset_0_0_24px_rgba(0,0,0,0.9)]">
                  <Lock size={34} className="text-slate-600" />
                </div>
                <div className="font-arcade text-[28px] text-slate-600 tracking-widest arcade-text-shadow-sm">
                  ???
                </div>
                <div className="mt-2 font-ui text-[13px] font-bold uppercase tracking-[0.22em] text-slate-500">
                  LUTADOR BLOQUEADO
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= RIGHT SIDE: 2P / CPU / KWID RED PANEL ================= */}
        <div className="relative w-1/2 h-full overflow-hidden border-l border-slate-900/80">
          {isBonus1P ? (
            /* BONUS 1P: AUTOMATIC KWID BRANCO PANEL */
            <>
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(232deg, #3c0000 0%, #770000 32%, #cc1515 70%, #FF3333 100%)',
                }}
              />
              <div
                className="absolute inset-0 opacity-28"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(26deg, rgba(255,255,255,0.2) 0px, rgba(255,255,255,0.2) 14px, transparent 14px, transparent 42px)',
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(24,0,0,0.22) 0%, transparent 45%, rgba(16,3,6,0.9) 92%, rgba(12,2,4,0.97) 100%)',
                }}
              />

              {/* Intact Kwid Branco Display */}
              <div className="absolute inset-0 pl-[195px] pr-6 pb-[105px] flex flex-col items-center justify-center">
                <div className="relative flex flex-col items-center justify-center">
                  <img
                    src={assets.kwidUrls[0]}
                    alt="Kwid Branco"
                    referrerPolicy="no-referrer"
                    className="w-[370px] h-auto object-contain pixelated drop-shadow-[0_14px_20px_rgba(0,0,0,0.8)] relative z-10"
                  />
                  <div className="w-[290px] h-[18px] -mt-3 rounded-full bg-black/65 blur-[2px]" />
                </div>
              </div>

              {/* Kwid Bonus Nameplate */}
              <div className="absolute right-0 left-[185px] bottom-0 z-10 px-6 pb-4 pt-6 text-right bg-gradient-to-t from-[#120204]/95 via-[#240407]/80 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  <span className="font-ui text-[13px] font-bold uppercase tracking-[0.2em] text-amber-200">
                    300 HP · 40 SEGUNDOS
                  </span>
                  <span className="px-2 py-0.5 bg-amber-400 text-slate-950 font-arcade text-[9px] tracking-wider">
                    ALVO BÔNUS
                  </span>
                </div>

                <div
                  className="font-arcade text-[25px] leading-none text-amber-300 italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #550000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 0 0 18px rgba(255,51,51,0.75)',
                  }}
                >
                  KWID BRANCO
                </div>

                <div className="mt-2 font-ui text-[13px] font-bold text-red-100/95 tracking-wide">
                  KWID BRANCO — ALVO BÔNUS
                </div>
              </div>
            </>
          ) : p2Config && p2BigPortrait ? (
            /* REGISTERED FIGHTER ON RIGHT (P2 OR CPU) */
            <>
              {/* Diagonal Red Ray Gradient */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(232deg, #3c0000 0%, #770000 32%, #cc1515 70%, #FF3333 100%)',
                }}
              />
              {/* Diagonal Speed Stripes */}
              <div
                className="absolute inset-0 opacity-30"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(26deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 14px, transparent 14px, transparent 42px)',
                }}
              />
              {/* Bottom vignette */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(28,0,0,0.2) 0%, transparent 45%, rgba(16,3,6,0.88) 92%, rgba(12,2,4,0.97) 100%)',
                }}
              />

              {/* BIG PORTRAIT P2/CPU (HORIZONTALLY MIRRORED: scaleX = -1 so character faces LEFT toward P1!) */}
              <div
                key={`p2-portrait-${p2Config.id}`}
                className="absolute inset-y-0 right-[-14px] w-[460px] flex items-end justify-end pointer-events-none animate-sfa3-slide-right"
              >
                <img
                  src={p2BigPortrait}
                  alt={p2Config.name}
                  referrerPolicy="no-referrer"
                  className="h-[94%] w-auto max-w-none object-contain object-bottom -scale-x-100 drop-shadow-[-6px_0_16px_rgba(0,0,0,0.72)]"
                />
              </div>

              {/* MIRRORED MINI ANIMATED SPRITE IN FRONT OF LOWER PORTRAIT */}
              <div className="absolute right-[228px] bottom-[92px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p2Config.id}
                  facing={-1}
                  confirmed={p2Locked}
                  altPalette={isMirror}
                />
              </div>

              {/* P2/CPU CONFIRMATION WHITE FLASH */}
              {p2FlashKey > 0 && (
                <div
                  key={`p2-flash-${p2FlashKey}`}
                  className="pointer-events-none absolute inset-0 z-20 bg-white animate-sfa3-flash"
                />
              )}

              {/* P2/CPU STYLIZED ARCADE NAMEPLATE (BOTTOM RIGHT) */}
              <div className="absolute right-0 left-[185px] bottom-0 z-10 px-6 pb-4 pt-6 text-right bg-gradient-to-t from-[#120204]/95 via-[#220408]/80 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  {p2Locked && (
                    <span className="mr-auto px-2 py-0.5 bg-amber-400 text-slate-950 font-arcade text-[9px]">
                      PRONTO!
                    </span>
                  )}
                  <span className="font-ui text-[13px] font-bold uppercase tracking-[0.2em] text-red-200">
                    {p2Config.archetype}
                  </span>
                  <span className="px-2 py-0.5 bg-[#FF2222] text-white font-arcade text-[9px] tracking-wider">
                    {isArcadeCpu ? 'CPU' : '2P'}
                  </span>
                </div>

                <div
                  className="font-arcade text-[27px] leading-none text-amber-200 italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #5c0000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 0 0 18px rgba(255,48,48,0.8)',
                  }}
                >
                  {p2Config.name}
                </div>

                <div className="mt-2 font-ui text-[12px] text-red-100/90 truncate">
                  <span className="text-amber-300 font-bold">ESP: </span>
                  {p2Config.special1.name}
                  <span className="mx-1.5 text-slate-500">|</span>
                  <span className="text-orange-300 font-bold">SUPER: </span>
                  {p2Config.special2.name}
                </div>

                {isTwoPlayer && (
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {!p2Locked ? (
                      <button
                        type="button"
                        onClick={confirmP2}
                        className="px-4 py-1.5 bg-[#FF2222] hover:bg-[#ff4d4d] text-white font-arcade text-[10px] border-2 border-white/80 shadow-[0_3px_0_#550000] cursor-pointer whitespace-nowrap"
                      >
                        CONFIRMAR 2P (NUM 1)
                      </button>
                    ) : (
                      !p1Locked && (
                        <button
                          type="button"
                          onClick={cancelP2}
                          className="px-3 py-1 bg-slate-900/90 hover:bg-slate-800 text-red-200 font-arcade text-[9px] border border-red-400/70 cursor-pointer whitespace-nowrap"
                        >
                          TROCAR 2P (NUM 2)
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* LOCKED '?' OR CPU WAITING STATE FOR RIGHT SIDE (NO ART, NO NAME) */
            <div className="relative w-full h-full bg-[#0a070b] flex flex-col items-center justify-center pl-[190px]">
              <div
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(35deg, #1b1116 0px, #1b1116 12px, #070509 12px, #070509 24px)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="w-24 h-24 border-2 border-slate-700 bg-slate-950/90 flex items-center justify-center mb-4 shadow-[inset_0_0_24px_rgba(0,0,0,0.9)]">
                  {isArcadeCpu && !cpuSelecting ? (
                    <span className="font-arcade text-[18px] text-red-500/80 animate-arcade-blink">
                      CPU
                    </span>
                  ) : (
                    <Lock size={34} className="text-slate-600" />
                  )}
                </div>
                <div className="font-arcade text-[28px] text-slate-600 tracking-widest arcade-text-shadow-sm">
                  ???
                </div>
                <div className="mt-2 font-ui text-[13px] font-bold uppercase tracking-[0.22em] text-slate-500">
                  {isArcadeCpu
                    ? cpuSelecting
                      ? 'SELECIONANDO ADVERSÁRIO...'
                      : 'AGUARDANDO 1P'
                    : 'LUTADOR BLOQUEADO'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= CENTER OVERLAPPING 4x3 ROSTER GRID (12 SLOTS) ================= */}
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center pb-5">
          {/* VS Badge above grid */}
          <div className="mb-2.5 flex items-center gap-3">
            <div className="h-[2px] w-14 bg-gradient-to-r from-transparent to-[#0099FF]" />
            <span
              className="font-arcade text-[18px] text-amber-300 italic tracking-widest"
              style={{
                textShadow:
                  '3px 3px 0 #000, -1px -1px 0 #000, 0 0 14px rgba(251,191,36,0.7)',
              }}
            >
              VS
            </span>
            <div className="h-[2px] w-14 bg-gradient-to-l from-transparent to-[#FF2222]" />
          </div>

          {/* 4 Columns x 3 Rows Arcade Grid Container */}
          <div className="pointer-events-auto p-2.5 bg-[#070a14]/92 border-2 border-slate-500/85 shadow-[0_14px_40px_rgba(0,0,0,0.95),inset_0_0_16px_rgba(0,0,0,0.85)]">
            <div className="grid grid-cols-4 gap-2">
              {GRID_SLOTS.map((slotFighterId, idx) => {
                const isP1Here = p1Slot === idx;
                const isP2Here =
                  !isBonus1P && p2Slot === idx && (isTwoPlayer || isArcadeCpu);
                const isBothHere = isP1Here && isP2Here;
                const isDenied = deniedSlot === idx;
                const fighterCfg = slotFighterId
                  ? getFighterConfig(slotFighterId)
                  : null;
                const thumbUrl = slotFighterId
                  ? assets.fighters[slotFighterId].portraitUrl
                  : null;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSlotClick(idx)}
                    aria-label={
                      fighterCfg ? fighterCfg.name : `Slot bloqueado ${idx + 1}`
                    }
                    className={`relative w-[96px] h-[96px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-100 ${
                      slotFighterId
                        ? 'bg-gradient-to-b from-slate-800 via-slate-900 to-slate-950'
                        : 'bg-gradient-to-b from-[#161a24] via-[#0e1119] to-[#080a10]'
                    } ${
                      isDenied
                        ? 'scale-95 ring-2 ring-red-500'
                        : isP1Here || isP2Here
                          ? 'scale-[1.04] z-10'
                          : 'hover:brightness-115'
                    }`}
                  >
                    {/* Base inner metallic frame */}
                    <div
                      className={`pointer-events-none absolute inset-0 border ${
                        slotFighterId
                          ? 'border-slate-500/70'
                          : 'border-slate-700/60'
                      }`}
                    />

                    {/* Slot Content: Portrait Thumbnail (0 & 3) OR Classic Metallic '?' */}
                    {thumbUrl && fighterCfg ? (
                      <>
                        <img
                          src={thumbUrl}
                          alt={fighterCfg.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain object-bottom pixelated p-0.5"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-2.5 pb-1 px-1 text-center">
                          <span className="font-arcade text-[8px] text-white tracking-tight block leading-none arcade-text-shadow-sm">
                            {fighterCfg.shortName}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="relative w-full h-full flex items-center justify-center">
                        {/* Brushed dark metal diagonal glint */}
                        <div
                          className="pointer-events-none absolute inset-0 opacity-25"
                          style={{
                            backgroundImage:
                              'linear-gradient(135deg, rgba(255,255,255,0.14) 0%, transparent 45%, rgba(0,0,0,0.45) 100%)',
                          }}
                        />
                        <span
                          className={`font-arcade text-[30px] leading-none select-none ${
                            isDenied
                              ? 'text-red-500'
                              : isP1Here || isP2Here
                                ? 'text-slate-300'
                                : 'text-slate-500/75'
                          }`}
                          style={{
                            textShadow:
                              '2px 2px 0 #000, -1px -1px 0 rgba(255,255,255,0.12)',
                          }}
                        >
                          ?
                        </span>
                      </div>
                    )}

                    {/* CURSOR OVERLAYS: P1 BLUE, P2/CPU RED, OR SPLIT BLUE/RED MIRROR */}
                    {isBothHere ? (
                      <>
                        {/* Left Half Neon Blue Border */}
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 border-l-[4px] border-t-[4px] border-b-[4px] border-[#0099FF]"
                          style={{
                            boxShadow:
                              'inset 4px 0 12px rgba(0,153,255,0.65), 0 0 14px rgba(0,153,255,0.9)',
                          }}
                        />
                        {/* Right Half Neon Red Border */}
                        <div
                          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 border-r-[4px] border-t-[4px] border-b-[4px] border-[#FF2222]"
                          style={{
                            boxShadow:
                              'inset -4px 0 12px rgba(255,34,34,0.65), 0 0 14px rgba(255,34,34,0.9)',
                          }}
                        />
                      </>
                    ) : isP1Here ? (
                      <div
                        className={`pointer-events-none absolute inset-0 border-[4px] border-[#0099FF] ${
                          p1Locked ? 'bg-sky-400/15' : ''
                        }`}
                        style={{
                          boxShadow:
                            '0 0 16px rgba(0,153,255,0.95), inset 0 0 12px rgba(0,170,255,0.55)',
                        }}
                      />
                    ) : isP2Here ? (
                      <div
                        className={`pointer-events-none absolute inset-0 border-[4px] border-[#FF2222] ${
                          p2Locked ? 'bg-red-500/15' : ''
                        }`}
                        style={{
                          boxShadow:
                            '0 0 16px rgba(255,34,34,0.95), inset 0 0 12px rgba(255,60,60,0.55)',
                        }}
                      />
                    ) : null}

                    {/* 1P Corner Tag */}
                    {isP1Here && (
                      <span className="pointer-events-none absolute top-0 left-0 z-20 px-1.5 py-0.5 bg-[#0099FF] text-slate-950 font-arcade text-[8px] leading-none shadow-[1px_1px_0_#000]">
                        1P
                      </span>
                    )}

                    {/* 2P / CPU Corner Tag */}
                    {isP2Here && (
                      <span className="pointer-events-none absolute top-0 right-0 z-20 px-1.5 py-0.5 bg-[#FF2222] text-white font-arcade text-[8px] leading-none shadow-[-1px_1px_0_#000]">
                        {isArcadeCpu ? 'CPU' : '2P'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Controls Legend Under Grid */}
          <div className="mt-2.5 px-3.5 py-1 bg-[#050814]/90 border border-slate-700/80 font-ui text-[12px] text-slate-200 tracking-wide text-center shadow-[0_4px_12px_rgba(0,0,0,0.8)]">
            {isTwoPlayer
              ? '1P: W A S D + G (H Voltar)   •   2P: SETAS + NUM 1 / NUM 3 (NUM 2 Cancelar)'
              : 'W A S D ou SETAS Mover   •   G ou ENTER Confirmar   •   H ou ESC Voltar'}
          </div>
        </div>
      </div>

      {/* BOTTOM MARQUEE BAR (36px) */}
      <div className="relative z-40 h-[36px] shrink-0 bg-[#050814] border-t-2 border-amber-400/80 overflow-hidden flex items-center">
        <div className="flex w-max whitespace-nowrap animate-sfa3-marquee-right">
          <span className="font-arcade text-[13px] tracking-wider text-sky-300 arcade-text-shadow-sm pr-6">
            {bottomMarqueeText}
          </span>
          <span
            aria-hidden="true"
            className="font-arcade text-[13px] tracking-wider text-sky-300 arcade-text-shadow-sm pr-6"
          >
            {bottomMarqueeText}
          </span>
        </div>
      </div>
    </div>
  );
};

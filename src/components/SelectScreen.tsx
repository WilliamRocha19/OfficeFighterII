import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { FfaNetworkManager, NetworkManager } from '../game/networkManager';
import { BackCornerButton, TopCornerControls } from './TopCornerControls';
import {
  BASE_ROSTER_SLOTS,
  getFighterConfig,
  getRosterFighterAt,
  hasNativeAltPalette,
  resolveMatchPalettes,
} from '../game/roster';
import { sound } from '../game/sound';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  FFA_KO_TARGET,
  FighterId,
  FighterPalette,
  GameAssets,
  GameMode,
  OnlineRole,
  OnlineSubMode,
  TARGET_IDLE_HEIGHT,
  VirtualUiAction,
  VirtualUiInputHandler,
} from '../game/types';
import { PixelText } from './PixelText';

export interface OnlineSelectSession {
  role: OnlineRole;
  net: NetworkManager;
  pingMs: number | null;
}

export interface FfaOnlineSelectSession {
  role: OnlineRole;
  net: FfaNetworkManager;
  mySlotId: number;
  totalPlayers: number;
  humanSlots: number[];
  pingMs: number | null;
  onHostAllConfirmed?: (
    picks: Record<number, FighterId>,
    activeHumanSlots: number[],
    palettes: Record<number, FighterPalette>
  ) => void;
  onGuestProceedStageSelect?: (
    myFighterId: FighterId,
    activeHumanSlots: number[],
    myPalette: FighterPalette
  ) => void;
}

interface SelectScreenProps {
  mode: GameMode;
  assets: GameAssets;
  cpuDifficulty: CpuDifficulty;
  onConfirm: (
    p1: FighterId,
    p2: FighterId | null,
    p1Palette: FighterPalette,
    p2Palette: FighterPalette
  ) => void;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
  onlineSession?: OnlineSelectSession | null;
  ffaOnlineSession?: FfaOnlineSelectSession | null;
  mission16Info?: {
    role: OnlineRole;
    slotId: number;
    roomCode?: string;
  } | null;
  onSecretUnlocked?: () => void;
  isOverlayOpen?: boolean;
  ffaPlayerCount?: number;
}

interface SelectCoord {
  col: number; // -1 (left secret), 0..3 (main 4x3 grid), 4 (right secret)
  row: number; // 0..2
}

type EdgeStreak = { dir: 'left' | 'right' | null; count: number };

const GRID_COLS = 4;
const GRID_ROWS = 3;
const SECRET_TRIGGER_COUNT = 3;
const LATERAL_COLUMNS: ReadonlyArray<-1 | 4> = [-1, 4];
const LATERAL_ROWS: ReadonlyArray<0 | 1 | 2> = [0, 1, 2];

function isSameCoord(a: SelectCoord | null, b: SelectCoord | null): boolean {
  return Boolean(a && b && a.col === b.col && a.row === b.row);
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

    // Render directly at native display dimensions with crisp Nearest Neighbor
    const resW = 168;
    const resH = 180;
    if (canvas.width !== resW || canvas.height !== resH) {
      canvas.width = resW;
      canvas.height = resH;
    }

    const fighterConfig = getFighterConfig(fighterId);
    const stanceScale = Math.sqrt(fighterConfig.scale);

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

        const groundY = canvas.height - 14;
        // Preserve individual proportional height (0.82 vs 1.0 vs 1.25) derived from sprites.scale
        const miniFactor = 124 / TARGET_IDLE_HEIGHT;
        const spriteScale = altPalette ? sprites.p2AltScale : sprites.scale;
        const rawScale = spriteScale * miniFactor;
        const scale = Math.min(
          rawScale,
          (canvas.width - 8) / cell.width,
          (groundY - 4) / cell.height
        );
        // Strictly grounded micro-breathing via bottom-anchored scaleY only (zero vertical bob)
        const breathY = confirmed
          ? 1
          : 1 + (Math.sin(now * 0.0065) * 0.5 + 0.5) * 0.015;
        const w = Math.round(cell.width * scale);
        const h = Math.round(cell.height * scale * breathY);

        // Ground shadow fixed directly under feet
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.beginPath();
        ctx.ellipse(
          Math.round(canvas.width / 2),
          groundY,
          Math.round(canvas.width * 0.24 * stanceScale),
          7,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // Feet firmly anchored overlapping shadow center
        ctx.translate(Math.round(canvas.width / 2), groundY + 3);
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
      width={168}
      height={180}
      className="w-[168px] h-[180px] pixelated pointer-events-none select-none"
    />
  );
};

export const SelectScreen: React.FC<SelectScreenProps> = ({
  mode,
  assets,
  cpuDifficulty,
  onConfirm,
  onBack,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
  onlineSession,
  ffaOnlineSession,
  mission16Info,
  onSecretUnlocked,
  isOverlayOpen = false,
  ffaPlayerCount = 4,
}) => {
  const isFfaOnline = mode === 'FFA_ONLINE' && Boolean(ffaOnlineSession);
  const isFfaOnlineHost = isFfaOnline && ffaOnlineSession?.role === 'host';
  const isFfaOnlineGuest = isFfaOnline && ffaOnlineSession?.role === 'guest';
  const myFfaSlotId = ffaOnlineSession?.mySlotId ?? 1;

  const isMission16 = mode === 'MISSION_16C';
  const m16SlotId = mission16Info?.slotId ?? 1;
  const m16Role = mission16Info?.role ?? 'host';

  const isOnline = !isFfaOnline && !isMission16 && Boolean(onlineSession);
  const isOnlineHost = !isFfaOnline && !isMission16 && onlineSession?.role === 'host';
  const isOnlineGuest = !isFfaOnline && !isMission16 && onlineSession?.role === 'guest';

  const isTwoPlayer = isOnline || mode === 'PVP' || mode === 'BONUS_2P';
  const isArcadeCpu = !isOnline && !isFfaOnline && mode === 'ARCADE_CPU';
  const isBonus1P = !isOnline && !isFfaOnline && mode === 'BONUS_1P';
  const isFfaOffline = !isOnline && mode === 'FFA_OFFLINE';
  const cpuDiffLabel = CPU_DIFFICULTY_LABELS[cpuDifficulty];

  // Cursors: P1 (or local FFA Online player) starts on (0,0) (Will), P2 starts on (3,0) (Paulo) in 2P modes
  const [p1Coord, setP1Coord] = useState<SelectCoord>({ col: 0, row: 0 });
  const [p2Coord, setP2Coord] = useState<SelectCoord | null>(
    isTwoPlayer ? { col: 3, row: 0 } : null
  );
  const [p1Locked, setP1Locked] = useState(false);
  const [p2Locked, setP2Locked] = useState(false);
  const [p1Palette, setP1Palette] = useState<FighterPalette>('p1');
  const [p2Palette, setP2Palette] = useState<FighterPalette>('p1');
  const [p1FlashKey, setP1FlashKey] = useState(0);
  const [p2FlashKey, setP2FlashKey] = useState(0);
  const [deniedCoord, setDeniedCoord] = useState<SelectCoord | null>(null);
  const [cpuSelecting, setCpuSelecting] = useState(false);

  // FFA Online readiness state across all connected humans
  const [ffaActiveHumans, setFfaActiveHumans] = useState<number[]>(
    () => ffaOnlineSession?.humanSlots ?? [1]
  );
  const [ffaReadySlots, setFfaReadySlots] = useState<number[]>([]);
  const ffaPicksMapRef = useRef<
    Map<
      number,
      {
        fighterId: FighterId | null;
        confirmed: boolean;
        palette: FighterPalette;
      }
    >
  >(new Map());

  const launchingRef = useRef(false);
  const deniedTimerRef = useRef<number | null>(null);
  const p1EdgeStreakRef = useRef<EdgeStreak>({ dir: null, count: 0 });
  const p2EdgeStreakRef = useRef<EdgeStreak>({ dir: null, count: 0 });
  const lateralTapRef = useRef<{
    player: 1 | 2;
    col: number;
    row: number;
    count: number;
  }>({ player: 1, col: -1, row: 0, count: 0 });

  const p1FighterId = getRosterFighterAt(p1Coord.col, p1Coord.row);
  const p2FighterId = p2Coord
    ? getRosterFighterAt(p2Coord.col, p2Coord.row)
    : null;

  const p1Config = p1FighterId ? getFighterConfig(p1FighterId) : null;
  const p2Config = p2FighterId ? getFighterConfig(p2FighterId) : null;

  const p1HasAltCostume = Boolean(
    p1FighterId && hasNativeAltPalette(p1FighterId)
  );
  const p2HasAltCostume = Boolean(
    p2FighterId && hasNativeAltPalette(p2FighterId)
  );

  const isMirror = Boolean(
    p1FighterId && p2FighterId && p1FighterId === p2FighterId
  );

  // Silently unlock Angolek's command-list entry once discovered
  useEffect(() => {
    if (p1FighterId === 'angolek' || p2FighterId === 'angolek') {
      onSecretUnlocked?.();
    }
  }, [onSecretUnlocked, p1FighterId, p2FighterId]);

  const setPlayerCoord = useCallback((player: 1 | 2, coord: SelectCoord) => {
    if (player === 1) {
      setP1Coord(coord);
      setP1Palette('p1');
    } else {
      setP2Coord(coord);
      setP2Palette('p1');
    }
  }, []);

  const togglePalette = useCallback(
    (player: 1 | 2) => {
      if (launchingRef.current) return;
      if (player === 1) {
        if (p1Locked || !p1FighterId || !hasNativeAltPalette(p1FighterId)) {
          return;
        }
        sound.unlock();
        sound.paletteSwap();
        setP1Palette((prev) => (prev === 'p1' ? 'p2' : 'p1'));
      } else {
        if (
          !isTwoPlayer ||
          p2Locked ||
          !p2FighterId ||
          !hasNativeAltPalette(p2FighterId)
        ) {
          return;
        }
        sound.unlock();
        sound.paletteSwap();
        setP2Palette((prev) => (prev === 'p1' ? 'p2' : 'p1'));
      }
    },
    [isTwoPlayer, p1FighterId, p1Locked, p2FighterId, p2Locked]
  );

  const triggerDenied = useCallback((coord: SelectCoord) => {
    sound.selectLocked();
    setDeniedCoord(coord);
    if (deniedTimerRef.current !== null) {
      window.clearTimeout(deniedTimerRef.current);
    }
    deniedTimerRef.current = window.setTimeout(() => {
      setDeniedCoord(null);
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
    setP1Coord({ col: 0, row: 0 });
    setP2Coord(isTwoPlayer ? { col: 3, row: 0 } : null);
    setP1Locked(false);
    setP2Locked(false);
    setP1Palette('p1');
    setP2Palette('p1');
    setCpuSelecting(false);
    setFfaActiveHumans(ffaOnlineSession?.humanSlots ?? [1]);
    setFfaReadySlots([]);
    ffaPicksMapRef.current.clear();
    p1EdgeStreakRef.current = { dir: null, count: 0 };
    p2EdgeStreakRef.current = { dir: null, count: 0 };
    lateralTapRef.current = { player: 1, col: -1, row: 0, count: 0 };
    launchingRef.current = false;
  }, [ffaOnlineSession?.humanSlots, isTwoPlayer, mode]);

  const confirmP1 = useCallback(() => {
    if (p1Locked || launchingRef.current) return;
    const fighter = getRosterFighterAt(p1Coord.col, p1Coord.row);
    if (!fighter) {
      // Empty lateral secret slots fail silently without sound or visual cue
      if (p1Coord.col === -1 || p1Coord.col === 4) {
        return;
      }
      triggerDenied(p1Coord);
      return;
    }
    sound.selectConfirm();
    setP1Locked(true);
    setP1FlashKey((k) => k + 1);
  }, [p1Coord, p1Locked, triggerDenied]);

  const confirmP2 = useCallback(() => {
    if (!isTwoPlayer || p2Locked || launchingRef.current || !p2Coord) return;
    const fighter = getRosterFighterAt(p2Coord.col, p2Coord.row);
    if (!fighter) {
      if (p2Coord.col === -1 || p2Coord.col === 4) {
        return;
      }
      triggerDenied(p2Coord);
      return;
    }
    sound.selectConfirm();
    setP2Locked(true);
    setP2FlashKey((k) => k + 1);
  }, [isTwoPlayer, p2Coord, p2Locked, triggerDenied]);

  const cancelOrBackP1 = useCallback(() => {
    if (launchingRef.current) return;
    if (isFfaOnline) {
      if (p1Locked && ffaReadySlots.length < ffaActiveHumans.length) {
        sound.menuBack();
        setP1Locked(false);
        return;
      }
      if (!p1Locked) {
        sound.menuBack();
        onBack();
      }
      return;
    }
    if (p1Locked && isTwoPlayer && !p2Locked) {
      sound.menuBack();
      setP1Locked(false);
      return;
    }
    if (!p1Locked || !isArcadeCpu) {
      sound.menuBack();
      onBack();
    }
  }, [
    ffaActiveHumans.length,
    ffaReadySlots.length,
    isArcadeCpu,
    isFfaOnline,
    isTwoPlayer,
    onBack,
    p1Locked,
    p2Locked,
  ]);

  const cancelP2 = useCallback(() => {
    if (!isTwoPlayer || launchingRef.current) return;
    if (p2Locked && !p1Locked) {
      sound.menuBack();
      setP2Locked(false);
    }
  }, [isTwoPlayer, p1Locked, p2Locked]);

  // ARCADE_CPU: automatic red CPU roulette after P1 confirms (picks randomly among the visible base fighters)
  useEffect(() => {
    if (!isArcadeCpu || !p1Locked || !p1FighterId) return;

    const candidates = BASE_ROSTER_SLOTS.map((id, slot) => ({ id, slot })).filter(
      (entry): entry is { id: FighterId; slot: number } =>
        entry.id !== null && entry.id !== p1FighterId
    );
    const chosen =
      candidates[Math.floor(Math.random() * candidates.length)] ?? {
        id: (p1FighterId === 'will' ? 'paulo' : 'will') as FighterId,
        slot: p1FighterId === 'will' ? 3 : 0,
      };
    const targetSlot = chosen.slot;
    const targetFighter: FighterId = chosen.id;
    setCpuSelecting(true);

    const hopPool = [0, 1, 2, 3, 4, 5, 6, 7].filter((s) => s !== targetSlot);
    const sequence: number[] = [];
    let lastSlot = -1;
    for (let i = 0; i < 5; i++) {
      let pick = hopPool[(i * 2 + targetSlot) % hopPool.length];
      if (pick === lastSlot) {
        pick = hopPool[(i * 2 + targetSlot + 1) % hopPool.length];
      }
      sequence.push(pick);
      lastSlot = pick;
    }
    sequence.push(targetSlot);

    const timers: number[] = [];
    sequence.forEach((slotIdx, step) => {
      const t = window.setTimeout(() => {
        setP2Coord({
          col: slotIdx % GRID_COLS,
          row: Math.floor(slotIdx / GRID_COLS),
        });
        if (step < sequence.length - 1) {
          sound.menuMove();
        } else {
          sound.selectConfirm();
          setP2Locked(true);
          setP2FlashKey((k) => k + 1);
          setCpuSelecting(false);
          launchingRef.current = true;

          const launchTimer = window.setTimeout(() => {
            onConfirm(p1FighterId, targetFighter, p1Palette, 'p1');
          }, 760);
          timers.push(launchTimer);
        }
      }, 170 + step * 95);
      timers.push(t);
    });

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [isArcadeCpu, onConfirm, p1FighterId, p1Locked, p1Palette]);

  // BONUS_1P, FFA_OFFLINE & MISSION_16C: launch next screen cleanly after P1 confirms
  useEffect(() => {
    if ((!isBonus1P && !isFfaOffline && !isMission16) || !p1Locked || !p1FighterId)
      return;
    launchingRef.current = true;
    const timer = window.setTimeout(
      () => {
        onConfirm(p1FighterId, null, p1Palette, 'p1');
      },
      isMission16 ? 420 : 640
    );
    return () => window.clearTimeout(timer);
  }, [isBonus1P, isFfaOffline, isMission16, onConfirm, p1FighterId, p1Locked, p1Palette]);

  // PVP & BONUS_2P (Offline OR Online Host): launch match once both P1 and P2 confirm
  useEffect(() => {
    if (!isTwoPlayer || !p1Locked || !p2Locked || !p1FighterId || !p2FighterId) {
      return;
    }
    if (isOnlineGuest) {
      // Guest waits for Host's authoritative start_match packet!
      return;
    }
    launchingRef.current = true;
    const resolved = resolveMatchPalettes(
      p1FighterId,
      p2FighterId,
      p1Palette,
      p2Palette
    );
    const finalP1Palette: FighterPalette = resolved.p1Alt ? 'p2' : 'p1';
    const finalP2Palette: FighterPalette = hasNativeAltPalette(p2FighterId)
      ? resolved.p2Alt
        ? 'p2'
        : 'p1'
      : 'p1';

    const timer = window.setTimeout(() => {
      if (isOnlineHost && onlineSession) {
        const subMode: OnlineSubMode =
          mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
        if (subMode === 'BONUS_2P') {
          onlineSession.net.send({
            type: 'start_match',
            mode: 'BONUS_2P',
            p1FighterId,
            p2FighterId,
            p1Palette: finalP1Palette,
            p2Palette: finalP2Palette,
            stageId: 'escritorio',
          });
        } else {
          onlineSession.net.send({
            type: 'go_stage_select',
            mode: 'PVP',
            p1FighterId,
            p2FighterId,
            p1Palette: finalP1Palette,
            p2Palette: finalP2Palette,
          });
        }
      }
      onConfirm(p1FighterId, p2FighterId, finalP1Palette, finalP2Palette);
    }, 640);
    return () => window.clearTimeout(timer);
  }, [
    isOnlineGuest,
    isOnlineHost,
    isTwoPlayer,
    mode,
    onConfirm,
    onlineSession,
    p1FighterId,
    p1Locked,
    p1Palette,
    p2FighterId,
    p2Locked,
    p2Palette,
  ]);

  // ONLINE: Emit local (col, row, palette) cursor / confirmation state to opponent
  useEffect(() => {
    if (!onlineSession) return;
    if (isOnlineHost) {
      onlineSession.net.send({
        type: 'select_state',
        role: 'p1',
        col: p1Coord.col,
        row: p1Coord.row,
        confirmed: p1Locked,
        fighterId: p1FighterId,
        palette: p1Palette,
      });
    } else if (isOnlineGuest) {
      const coord = p2Coord ?? { col: 3, row: 0 };
      onlineSession.net.send({
        type: 'select_state',
        role: 'p2',
        col: coord.col,
        row: coord.row,
        confirmed: p2Locked,
        fighterId: p2FighterId,
        palette: p2Palette,
      });
    }
  }, [
    isOnlineGuest,
    isOnlineHost,
    onlineSession,
    p1Coord,
    p1FighterId,
    p1Locked,
    p1Palette,
    p2Coord,
    p2FighterId,
    p2Locked,
    p2Palette,
  ]);

  // ONLINE GUEST / HOST (1v1): Listen for opponent select_state updates & Host start_match
  useEffect(() => {
    if (!onlineSession) return;
    const off = onlineSession.net.onPacket((pkt) => {
      if (pkt.type === 'select_state') {
        const nextCoord: SelectCoord = { col: pkt.col, row: pkt.row };
        const nextPalette: FighterPalette = pkt.palette ?? 'p1';
        const isNextLateral = pkt.col === -1 || pkt.col === 4;
        if (pkt.role === 'p1' && isOnlineGuest) {
          let coordChanged = false;
          setP1Coord((prev) => {
            coordChanged =
              prev.col !== nextCoord.col || prev.row !== nextCoord.row;
            const wasLateral = prev.col === -1 || prev.col === 4;
            if (coordChanged && !(!wasLateral && isNextLateral)) {
              sound.menuMove();
            }
            return nextCoord;
          });
          setP1Palette((prev) => {
            if (!coordChanged && prev !== nextPalette) {
              sound.paletteSwap();
            }
            return nextPalette;
          });
          setP1Locked((prev) => {
            if (!prev && pkt.confirmed) {
              sound.selectConfirm();
              setP1FlashKey((k) => k + 1);
            } else if (prev && !pkt.confirmed) {
              sound.menuBack();
            }
            return pkt.confirmed;
          });
        } else if (pkt.role === 'p2' && isOnlineHost) {
          let coordChanged = false;
          setP2Coord((prev) => {
            coordChanged =
              !prev || prev.col !== nextCoord.col || prev.row !== nextCoord.row;
            const wasLateral = prev ? prev.col === -1 || prev.col === 4 : false;
            if (coordChanged && !(!wasLateral && isNextLateral)) {
              sound.menuMove();
            }
            return nextCoord;
          });
          setP2Palette((prev) => {
            if (!coordChanged && prev !== nextPalette) {
              sound.paletteSwap();
            }
            return nextPalette;
          });
          setP2Locked((prev) => {
            if (!prev && pkt.confirmed) {
              sound.selectConfirm();
              setP2FlashKey((k) => k + 1);
            } else if (prev && !pkt.confirmed) {
              sound.menuBack();
            }
            return pkt.confirmed;
          });
        }
      } else if (
        (pkt.type === 'start_match' || pkt.type === 'go_stage_select') &&
        isOnlineGuest
      ) {
        if (launchingRef.current) return;
        launchingRef.current = true;
        onConfirm(
          pkt.p1FighterId,
          pkt.p2FighterId,
          pkt.p1Palette ?? 'p1',
          pkt.p2Palette ?? 'p1'
        );
      }
    });
    return off;
  }, [isOnlineGuest, isOnlineHost, onConfirm, onlineSession]);

  // FFA ONLINE HOST: Aggregate simultaneous picks, handle guest drops, and advance once all humans confirm
  const evaluateFfaHostReadiness = useCallback(
    (activeList: number[]) => {
      if (!isFfaOnlineHost || !ffaOnlineSession || launchingRef.current) return;
      const ready: number[] = [];
      for (const slot of activeList) {
        const entry = ffaPicksMapRef.current.get(slot);
        if (entry?.confirmed && entry.fighterId) {
          ready.push(slot);
        }
      }
      setFfaActiveHumans(activeList);
      setFfaReadySlots(ready);
      ffaOnlineSession.net.broadcast({
        type: 'ffa_picks_status',
        readySlots: ready,
        totalHumans: activeList.length,
        humanSlots: activeList,
      });

      if (activeList.length >= 1 && ready.length >= activeList.length) {
        launchingRef.current = true;
        const resolvedPicks: Record<number, FighterId> = {};
        const resolvedPalettes: Record<number, FighterPalette> = {};
        for (const slot of activeList) {
          const entry = ffaPicksMapRef.current.get(slot);
          resolvedPicks[slot] = entry?.fighterId ?? 'will';
          resolvedPalettes[slot] = entry?.palette ?? 'p1';
        }
        const hostPick = resolvedPicks[1] ?? p1FighterId ?? 'will';
        const hostPalette = resolvedPalettes[1] ?? p1Palette;
        window.setTimeout(() => {
          ffaOnlineSession.net.broadcast({
            type: 'ffa_go_stage_select',
            humanSlots: activeList,
          });
          ffaOnlineSession.onHostAllConfirmed?.(
            resolvedPicks,
            activeList,
            resolvedPalettes
          );
          onConfirm(hostPick, null, hostPalette, 'p1');
        }, 560);
      }
    },
    [ffaOnlineSession, isFfaOnlineHost, onConfirm, p1FighterId, p1Palette]
  );

  // FFA ONLINE: Send local pick + palette (Guest -> Host, Host -> local map)
  useEffect(() => {
    if (!isFfaOnline || !ffaOnlineSession) return;
    if (isFfaOnlineGuest) {
      ffaOnlineSession.net.sendToHost({
        type: 'ffa_pick',
        slotId: myFfaSlotId,
        fighterId: p1FighterId,
        confirmed: p1Locked,
        palette: p1Palette,
      });
    } else if (isFfaOnlineHost) {
      ffaPicksMapRef.current.set(1, {
        fighterId: p1FighterId,
        confirmed: p1Locked,
        palette: p1Palette,
      });
      evaluateFfaHostReadiness([...ffaOnlineSession.net.humanSlots]);
    }
  }, [
    evaluateFfaHostReadiness,
    ffaOnlineSession,
    isFfaOnline,
    isFfaOnlineGuest,
    isFfaOnlineHost,
    myFfaSlotId,
    p1FighterId,
    p1Locked,
    p1Palette,
  ]);

  // FFA ONLINE: Listen for guest picks / drops (Host) OR readiness & stage transition (Guest)
  useEffect(() => {
    if (!isFfaOnline || !ffaOnlineSession) return;

    const offPacket = ffaOnlineSession.net.onPacket((pkt, fromSlotId) => {
      if (isFfaOnlineHost && pkt.type === 'ffa_pick') {
        const slot = fromSlotId || pkt.slotId;
        const prev = ffaPicksMapRef.current.get(slot);
        if (!prev?.confirmed && pkt.confirmed) {
          sound.selectConfirm();
        }
        ffaPicksMapRef.current.set(slot, {
          fighterId: pkt.fighterId,
          confirmed: pkt.confirmed,
          palette: pkt.palette ?? 'p1',
        });
        evaluateFfaHostReadiness([...ffaOnlineSession.net.humanSlots]);
      } else if (isFfaOnlineGuest && pkt.type === 'ffa_picks_status') {
        setFfaActiveHumans(pkt.humanSlots);
        setFfaReadySlots(pkt.readySlots);
      } else if (isFfaOnlineGuest && pkt.type === 'ffa_go_stage_select') {
        if (launchingRef.current) return;
        launchingRef.current = true;
        const chosen = p1FighterId ?? 'will';
        ffaOnlineSession.onGuestProceedStageSelect?.(
          chosen,
          pkt.humanSlots,
          p1Palette
        );
        onConfirm(chosen, null, p1Palette, 'p1');
      }
    });

    const offDrop = ffaOnlineSession.net.onGuestDrop((droppedSlot) => {
      if (!isFfaOnlineHost) return;
      ffaPicksMapRef.current.delete(droppedSlot);
      evaluateFfaHostReadiness([...ffaOnlineSession.net.humanSlots]);
    });

    return () => {
      offPacket();
      offDrop();
    };
  }, [
    evaluateFfaHostReadiness,
    ffaOnlineSession,
    isFfaOnline,
    isFfaOnlineGuest,
    isFfaOnlineHost,
    onConfirm,
    p1FighterId,
    p1Palette,
  ]);

  // Shared clamped grid navigation + silent 3-tap lateral edge entry (no wrap-around)
  const movePlayerClamped = useCallback(
    (player: 1 | 2, dx: number, dy: number) => {
      const cur = player === 1 ? p1Coord : (p2Coord ?? { col: 3, row: 0 });
      const streakRef = player === 1 ? p1EdgeStreakRef : p2EdgeStreakRef;

      // Inside left (-1) or right (4) invisible lateral columns
      if (cur.col === -1 || cur.col === 4) {
        streakRef.current = { dir: null, count: 0 };

        if (cur.col === -1 && dx === 1 && dy === 0) {
          sound.menuMove();
          setPlayerCoord(player, { col: 0, row: cur.row });
          return;
        }
        if (cur.col === 4 && dx === -1 && dy === 0) {
          sound.menuMove();
          setPlayerCoord(player, { col: GRID_COLS - 1, row: cur.row });
          return;
        }

        if (dy !== 0 && dx === 0) {
          const nextRow = Math.max(0, Math.min(GRID_ROWS - 1, cur.row + dy));
          if (nextRow !== cur.row) {
            sound.menuMove();
            setPlayerCoord(player, { col: cur.col, row: nextRow });
          }
        }
        return;
      }

      // Left edge (col === 0): 3 consecutive LEFT inputs jump silently to col = -1
      if (cur.col === 0 && dx === -1 && dy === 0) {
        const nextCount =
          streakRef.current.dir === 'left' ? streakRef.current.count + 1 : 1;
        if (nextCount >= SECRET_TRIGGER_COUNT) {
          streakRef.current = { dir: null, count: 0 };
          setPlayerCoord(player, { col: -1, row: cur.row });
        } else {
          streakRef.current = { dir: 'left', count: nextCount };
        }
        return;
      }

      // Right edge (col === 3): 3 consecutive RIGHT inputs jump silently to col = 4
      if (cur.col === GRID_COLS - 1 && dx === 1 && dy === 0) {
        const nextCount =
          streakRef.current.dir === 'right' ? streakRef.current.count + 1 : 1;
        if (nextCount >= SECRET_TRIGGER_COUNT) {
          streakRef.current = { dir: null, count: 0 };
          setPlayerCoord(player, { col: 4, row: cur.row });
        } else {
          streakRef.current = { dir: 'right', count: nextCount };
        }
        return;
      }

      // Normal clamped movement inside 4x3 grid (resets edge counter)
      streakRef.current = { dir: null, count: 0 };
      const nextCol = Math.max(0, Math.min(GRID_COLS - 1, cur.col + dx));
      const nextRow = Math.max(0, Math.min(GRID_ROWS - 1, cur.row + dy));
      if (nextCol !== cur.col || nextRow !== cur.row) {
        sound.menuMove();
        setPlayerCoord(player, { col: nextCol, row: nextRow });
      }
    },
    [p1Coord, p2Coord, setPlayerCoord]
  );

  // Keyboard controls: strictly clamped boundaries + standardized 4-button layout + live △ palette swap
  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'Space' ||
        e.code === 'Numpad1' ||
        e.code === 'Numpad2' ||
        e.code === 'Numpad3' ||
        e.code === 'Numpad5'
      ) {
        e.preventDefault();
      }

      sound.unlock();

      if (e.code === 'Escape') {
        sound.menuBack();
        onBack();
        return;
      }

      // FFA ONLINE: Local player controls ONLY their own left-side selection using WASD OR Arrows!
      if (isFfaOnline) {
        if (e.code === 'KeyH' || e.code === 'Numpad2') {
          if (!e.repeat) cancelOrBackP1();
          return;
        }
        if (!p1Locked && !launchingRef.current) {
          if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
            movePlayerClamped(1, -1, 0);
          } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
            movePlayerClamped(1, 1, 0);
          } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
            movePlayerClamped(1, 0, -1);
          } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
            movePlayerClamped(1, 0, 1);
          } else if (e.code === 'KeyY' || e.code === 'Numpad5') {
            if (!e.repeat) togglePalette(1);
          } else if (
            e.code === 'KeyG' ||
            e.code === 'KeyJ' ||
            e.code === 'Enter' ||
            e.code === 'Space' ||
            e.code === 'Numpad1' ||
            e.code === 'Numpad3'
          ) {
            if (!e.repeat) {
              p1EdgeStreakRef.current = { dir: null, count: 0 };
              confirmP1();
            }
          }
        }
        return;
      }

      // ONLINE MODE (1v1): Local device controls ONLY its assigned side (Host=1P, Guest=2P) using WASD OR Arrows!
      if (isOnline) {
        const myPlayer: 1 | 2 = isOnlineGuest ? 2 : 1;
        const myLocked = isOnlineGuest ? p2Locked : p1Locked;

        if (e.code === 'KeyH' || e.code === 'Numpad2') {
          if (e.repeat) return;
          if (isOnlineGuest) {
            if (p2Locked && !p1Locked) cancelP2();
            else if (!p2Locked) {
              sound.menuBack();
              onBack();
            }
          } else {
            cancelOrBackP1();
          }
          return;
        }

        if (!myLocked && !launchingRef.current) {
          if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
            movePlayerClamped(myPlayer, -1, 0);
          } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
            movePlayerClamped(myPlayer, 1, 0);
          } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
            movePlayerClamped(myPlayer, 0, -1);
          } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
            movePlayerClamped(myPlayer, 0, 1);
          } else if (e.code === 'KeyY' || e.code === 'Numpad5') {
            if (!e.repeat) togglePalette(myPlayer);
          } else if (
            e.code === 'KeyG' ||
            e.code === 'KeyJ' ||
            e.code === 'Enter' ||
            e.code === 'Space' ||
            e.code === 'Numpad1' ||
            e.code === 'Numpad3'
          ) {
            if (!e.repeat) {
              if (myPlayer === 1) {
                p1EdgeStreakRef.current = { dir: null, count: 0 };
                confirmP1();
              } else {
                p2EdgeStreakRef.current = { dir: null, count: 0 };
                confirmP2();
              }
            }
          }
        }
        return;
      }

      // OFFLINE MODES
      if (e.code === 'KeyH' || (!isTwoPlayer && e.code === 'Numpad2')) {
        if (!e.repeat) cancelOrBackP1();
        return;
      }

      // P1 navigation, palette swap & confirm
      if (!p1Locked && !launchingRef.current) {
        if (e.code === 'KeyA' || (!isTwoPlayer && e.code === 'ArrowLeft')) {
          movePlayerClamped(1, -1, 0);
        } else if (
          e.code === 'KeyD' ||
          (!isTwoPlayer && e.code === 'ArrowRight')
        ) {
          movePlayerClamped(1, 1, 0);
        } else if (
          e.code === 'KeyW' ||
          (!isTwoPlayer && e.code === 'ArrowUp')
        ) {
          movePlayerClamped(1, 0, -1);
        } else if (
          e.code === 'KeyS' ||
          (!isTwoPlayer && e.code === 'ArrowDown')
        ) {
          movePlayerClamped(1, 0, 1);
        } else if (
          e.code === 'KeyY' ||
          (!isTwoPlayer && e.code === 'Numpad5')
        ) {
          if (!e.repeat) togglePalette(1);
        } else if (
          e.code === 'KeyG' ||
          e.code === 'KeyJ' ||
          e.code === 'Enter' ||
          (!isTwoPlayer &&
            (e.code === 'Space' ||
              e.code === 'Numpad1' ||
              e.code === 'Numpad3'))
        ) {
          if (!e.repeat) {
            p1EdgeStreakRef.current = { dir: null, count: 0 };
            confirmP1();
          }
        }
      }

      // P2 navigation, palette swap & confirm (offline 2P modes)
      if (isTwoPlayer && !launchingRef.current) {
        if (e.code === 'Numpad2') {
          if (e.repeat) return;
          if (p2Locked && !p1Locked) {
            cancelP2();
          } else if (!p2Locked && !p1Locked) {
            sound.menuBack();
            onBack();
          }
          return;
        }
        if (!p2Locked) {
          if (e.code === 'ArrowLeft') {
            movePlayerClamped(2, -1, 0);
          } else if (e.code === 'ArrowRight') {
            movePlayerClamped(2, 1, 0);
          } else if (e.code === 'ArrowUp') {
            movePlayerClamped(2, 0, -1);
          } else if (e.code === 'ArrowDown') {
            movePlayerClamped(2, 0, 1);
          } else if (e.code === 'Numpad5') {
            if (!e.repeat) togglePalette(2);
          } else if (e.code === 'Numpad1' || e.code === 'Numpad3') {
            if (!e.repeat) {
              p2EdgeStreakRef.current = { dir: null, count: 0 };
              confirmP2();
            }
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
    isFfaOnline,
    isOnline,
    isOnlineGuest,
    isOverlayOpen,
    isTwoPlayer,
    movePlayerClamped,
    onBack,
    p1Locked,
    p2Locked,
    togglePalette,
  ]);

  // DuckStation virtual controller navigation on Character Select:
  // □ (punch) / ○ (special) / START -> Confirm | ✕ (kick) -> Cancel/Back | △ (heavy) -> Swap Color 1/2
  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;
    const pressedState: Partial<Record<VirtualUiAction, boolean>> = {};

    const handler: VirtualUiInputHandler = (action, pressed) => {
      const wasPressed = Boolean(pressedState[action]);
      pressedState[action] = pressed;
      if (!pressed || wasPressed) return;
      if (launchingRef.current) return;

      sound.unlock();

      if (action === 'kick') {
        if (isOnlineGuest) {
          if (p2Locked && !p1Locked) cancelP2();
          else if (!p2Locked) {
            sound.menuBack();
            onBack();
          }
        } else if (!isOnline && isTwoPlayer && p2Locked && !p1Locked) {
          cancelP2();
        } else {
          cancelOrBackP1();
        }
        return;
      }

      let activePlayer: 1 | 2 | null = null;
      if (isOnline) {
        if (isOnlineHost && !p1Locked) activePlayer = 1;
        else if (isOnlineGuest && !p2Locked) activePlayer = 2;
      } else {
        const editingP2 = isTwoPlayer && p1Locked && !p2Locked;
        activePlayer = !p1Locked ? 1 : editingP2 ? 2 : null;
      }

      if (!activePlayer) return;

      if (action === 'left') {
        movePlayerClamped(activePlayer, -1, 0);
      } else if (action === 'right') {
        movePlayerClamped(activePlayer, 1, 0);
      } else if (action === 'up') {
        movePlayerClamped(activePlayer, 0, -1);
      } else if (action === 'down') {
        movePlayerClamped(activePlayer, 0, 1);
      } else if (action === 'heavy') {
        togglePalette(activePlayer);
      } else if (
        action === 'punch' ||
        action === 'special' ||
        action === 'start'
      ) {
        if (activePlayer === 1) {
          p1EdgeStreakRef.current = { dir: null, count: 0 };
          confirmP1();
        } else {
          p2EdgeStreakRef.current = { dir: null, count: 0 };
          confirmP2();
        }
      }
    };

    virtualInputRef.current = handler;
    return () => {
      if (virtualInputRef.current === handler) {
        virtualInputRef.current = null;
      }
    };
  }, [
    cancelOrBackP1,
    cancelP2,
    confirmP1,
    confirmP2,
    isOnline,
    isOnlineGuest,
    isOnlineHost,
    isOverlayOpen,
    isTwoPlayer,
    movePlayerClamped,
    onBack,
    p1Locked,
    p2Locked,
    togglePalette,
    virtualInputRef,
  ]);

  // Mouse / Direct Touch handler on main 4x3 grid slots
  const handleSlotClick = (slotIdx: number) => {
    if (launchingRef.current) return;
    sound.unlock();
    p1EdgeStreakRef.current = { dir: null, count: 0 };
    p2EdgeStreakRef.current = { dir: null, count: 0 };
    lateralTapRef.current = { player: 1, col: -1, row: 0, count: 0 };

    const targetCoord: SelectCoord = {
      col: slotIdx % GRID_COLS,
      row: Math.floor(slotIdx / GRID_COLS),
    };
    const fighter = BASE_ROSTER_SLOTS[slotIdx];

    const editingP2 = isOnline
      ? isOnlineGuest && !p2Locked
      : isTwoPlayer && p1Locked && !p2Locked;
    const editingP1 = isOnline
      ? isOnlineHost && !p1Locked
      : !p1Locked && !editingP2;

    if (!fighter) {
      if (editingP2) {
        setPlayerCoord(2, targetCoord);
      } else if (editingP1) {
        setPlayerCoord(1, targetCoord);
      }
      triggerDenied(targetCoord);
      return;
    }

    if (editingP2) {
      if (isSameCoord(p2Coord, targetCoord)) {
        sound.selectConfirm();
        setP2Locked(true);
        setP2FlashKey((k) => k + 1);
      } else {
        sound.menuMove();
        setPlayerCoord(2, targetCoord);
      }
      return;
    }

    if (editingP1) {
      if (isSameCoord(p1Coord, targetCoord)) {
        sound.selectConfirm();
        setP1Locked(true);
        setP1FlashKey((k) => k + 1);
      } else {
        sound.menuMove();
        setPlayerCoord(1, targetCoord);
      }
    }
  };

  // Mouse / Direct Touch handler on the 6 completely invisible lateral hitboxes:
  // - From the main 4x3 grid: requires 3 consecutive clicks/taps on a lateral slot to enter.
  // - While already inside any lateral secret slot (col -1 or 4): 1 click/tap switches to any other secret slot;
  //   clicking the already-selected slot confirms it (or silently blocks if empty).
  // - Passing back through any main 4x3 grid slot automatically requires 3 clicks/taps again.
  const handleLateralSlotClick = (col: -1 | 4, row: number) => {
    if (launchingRef.current) return;
    sound.unlock();
    p1EdgeStreakRef.current = { dir: null, count: 0 };
    p2EdgeStreakRef.current = { dir: null, count: 0 };

    const editingP2 = isOnline
      ? isOnlineGuest && !p2Locked
      : isTwoPlayer && p1Locked && !p2Locked;
    const editingP1 = isOnline
      ? isOnlineHost && !p1Locked
      : !p1Locked && !editingP2;

    const activePlayer: 1 | 2 | null = editingP2 ? 2 : editingP1 ? 1 : null;
    if (!activePlayer) return;

    const currentCoord = activePlayer === 1 ? p1Coord : p2Coord;
    if (currentCoord && currentCoord.col === col && currentCoord.row === row) {
      lateralTapRef.current = { player: activePlayer, col, row, count: 0 };
      if (activePlayer === 1) confirmP1();
      else confirmP2();
      return;
    }

    const isAlreadyInSecretMode = Boolean(
      currentCoord && (currentCoord.col === -1 || currentCoord.col === 4)
    );
    if (isAlreadyInSecretMode) {
      lateralTapRef.current = { player: activePlayer, col, row, count: 0 };
      sound.menuMove();
      setPlayerCoord(activePlayer, { col, row });
      return;
    }

    const prev = lateralTapRef.current;
    const nextCount =
      prev.player === activePlayer && prev.col === col && prev.row === row
        ? prev.count + 1
        : 1;

    if (nextCount >= SECRET_TRIGGER_COUNT) {
      lateralTapRef.current = { player: activePlayer, col, row, count: 0 };
      setPlayerCoord(activePlayer, { col, row });
    } else {
      lateralTapRef.current = {
        player: activePlayer,
        col,
        row,
        count: nextCount,
      };
    }
  };

  const ffaTotalPlayers = ffaOnlineSession?.totalPlayers ?? ffaPlayerCount;
  const ffaHumanCount = ffaActiveHumans.length;
  const ffaCpuCount = Math.max(0, ffaTotalPlayers - ffaHumanCount);
  const ffaAllReady = ffaHumanCount > 0 && ffaReadySlots.length >= ffaHumanCount;

  const modeLabel = isMission16
    ? m16Role === 'guest'
      ? `MISSAO 16°C · DROP-IN P${m16SlotId}${mission16Info?.roomCode ? ` (SALA ${mission16Info.roomCode})` : ''}`
      : 'MISSAO 16°C · ATO 1 & 2 (CO-OP 1–6P)'
    : isFfaOnline
      ? `FREE-FOR-ALL ONLINE · ${ffaTotalPlayers} JOGADORES`
      : isOnline
        ? mode === 'BONUS_2P'
          ? 'ONLINE · CO-OP KWID'
          : 'ONLINE · LUTA PVP'
        : mode === 'ARCADE_CPU'
          ? 'MODO ARCADE · 1P VS CPU'
          : mode === 'PVP'
            ? 'PVP LOCAL · 1P VS 2P'
            : mode === 'FFA_OFFLINE'
              ? `FREE-FOR-ALL · ${ffaPlayerCount} JOGADORES`
              : mode === 'BONUS_1P'
                ? 'FASE BONUS · 1P VS KWID'
                : 'FASE BONUS · 2P CO-OP';

  const rightHeaderLabel = isMission16
    ? 'BEAT EM UP 16°C'
    : isBonus1P
      ? 'ALVO BONUS'
      : isFfaOnline
        ? `PRONTOS: ${ffaReadySlots.length} / ${ffaHumanCount}`
        : isFfaOffline
          ? 'ARENA 2.5D'
          : isArcadeCpu
            ? cpuSelecting
              ? 'CPU ESCOLHENDO...'
              : p2Locked
                ? `CPU • ${cpuDiffLabel}`
                : `CPU • ${cpuDiffLabel}`
            : p2Locked
              ? '2P PRONTO!'
              : isOnlineGuest
                ? 'VOCE (2P)'
                : '2P SELECT';

  const pingVal = isFfaOnline
    ? (ffaOnlineSession?.pingMs ?? null)
    : (onlineSession?.pingMs ?? null);
  const pingColor =
    pingVal === null
      ? 'text-slate-300 border-slate-500'
      : pingVal < 45
        ? 'text-emerald-300 border-emerald-400'
        : pingVal < 100
          ? 'text-yellow-300 border-yellow-400'
          : 'text-red-400 border-red-500';

  const topMarqueeText =
    'SELECT PLAYER  •  OFFICE FIGHTER II  •  ESCOLHA SEU LUTADOR  •  SELECT PLAYER  •  OFFICE FIGHTER II  •  ESCOLHA SEU LUTADOR  •  ';
  const bottomMarqueeText =
    'OFFICE FIGHTER II  •  A BATALHA DA MESA UNICA  •  OFFICE FIGHTER II  •  A BATALHA DA MESA UNICA  •  ';

  // Live 32-BIT Big Portraits & Mini Sprites reflecting chosen native costume ('p1' vs 'p2')
  const p1UseAlt = Boolean(p1FighterId && p1HasAltCostume && p1Palette === 'p2');
  const p2UseAlt = Boolean(
    p2FighterId && (p2HasAltCostume ? p2Palette === 'p2' : isMirror)
  );

  const p1BigPortrait = p1FighterId
    ? p1UseAlt
      ? assets.fighters[p1FighterId].bigPortraitAlt32Url
      : assets.fighters[p1FighterId].bigPortrait32Url
    : null;

  const p2BigPortrait = p2FighterId
    ? p2UseAlt
      ? assets.fighters[p2FighterId].bigPortraitAlt32Url
      : assets.fighters[p2FighterId].bigPortrait32Url
    : null;

  const kwidPreviewUrl = assets.kwidUrls32[0];

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col bg-[#04060d] select-none">
      {/* LARGE 92x92 TOP-LEFT VOLTAR & TOP-RIGHT VERTICAL UTILITY STACK */}
      <BackCornerButton
        onClick={() => {
          sound.unlock();
          sound.menuBack();
          onBack();
        }}
        label={isFfaOnline || isOnline ? 'SAIR' : 'VOLTAR'}
      />
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* TOP STATUS STRIP (40px, centered safely between 92x92 corner buttons) */}
      <div className="relative z-40 h-[40px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-[116px] flex items-center justify-center">
        <div className="flex items-center gap-3">
          {isFfaOnline ? (
            <>
              <span className="font-arcade text-[10px] arcade-text-shadow-sm text-sky-300">
                FFA ONLINE · VOCE E P{myFfaSlotId}{' '}
                {isFfaOnlineHost ? '(HOST)' : '(CONVIDADO)'}
              </span>
              <span className="px-2 py-1 bg-[#050814] border-2 border-amber-400 font-arcade text-[9px] text-amber-300 tabular-nums">
                PRONTOS: {ffaReadySlots.length} / {ffaHumanCount}
              </span>
              {pingVal !== null && (
                <span
                  className={`px-2 py-1 bg-[#050814] border-2 font-arcade text-[9px] tabular-nums ${pingColor}`}
                >
                  PING: {pingVal}ms
                </span>
              )}
            </>
          ) : isOnline ? (
            <>
              <span
                className={`font-arcade text-[10px] arcade-text-shadow-sm ${
                  isOnlineHost ? 'text-sky-300' : 'text-red-400'
                }`}
              >
                {isOnlineHost ? 'ONLINE · VOCE E 1P (HOST)' : 'ONLINE · VOCE E 2P (CONVIDADO)'}
              </span>
              {pingVal !== null && (
                <span
                  className={`px-2 py-1 bg-[#050814] border-2 font-arcade text-[9px] tabular-nums ${pingColor}`}
                >
                  PING: {pingVal}ms
                </span>
              )}
            </>
          ) : isArcadeCpu ? (
            <div className="font-arcade text-[10px] tracking-wider text-slate-300 arcade-text-shadow-sm">
              CPU • <span className="text-amber-300">{cpuDiffLabel}</span>
            </div>
          ) : (
            <div className="font-arcade text-[10px] tracking-wider text-amber-300 arcade-text-shadow-sm">
              SELECAO DE LUTADORES
            </div>
          )}
        </div>
      </div>

      {/* UNOBSTRUCTED TOP MARQUEE BAR (32px) */}
      <div className="relative z-40 h-[32px] shrink-0 bg-[#050814] border-b-2 border-amber-400 overflow-hidden flex items-center">
        <div className="flex w-max whitespace-nowrap animate-sfa3-marquee-left">
          <span className="font-arcade text-[13px] tracking-wider text-amber-300 arcade-text-shadow-sm pr-6">
            {topMarqueeText}
          </span>
          <span
            aria-hidden="true"
            className="font-arcade text-[13px] tracking-wider text-amber-300 arcade-text-shadow-sm pr-6"
          >
            {topMarqueeText}
          </span>
        </div>
      </div>

      {/* SUB-BAR: 1P SELECT (Blue) | MODE | 2P / CPU (Red) (26px) */}
      <div className="relative z-30 h-[26px] shrink-0 bg-[#090d1b] border-b-2 border-slate-700 flex items-center justify-between px-[116px]">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 bg-[#00AAFF] border border-white" />
          <span className="font-arcade text-[11px] tracking-wider text-[#38bdf8] arcade-text-shadow-sm">
            {isMission16
              ? p1Locked
                ? `VOCE (P${m16SlotId}) PRONTO!`
                : `VOCE (P${m16SlotId}) SELECT`
              : isFfaOnline
                ? p1Locked
                  ? `VOCE (P${myFfaSlotId}) PRONTO!`
                  : `VOCE (P${myFfaSlotId}) SELECT`
                : p1Locked
                  ? '1P PRONTO!'
                  : '1P SELECT'}
          </span>
        </div>

        <div className="font-arcade text-[10px] tracking-wider text-amber-300 arcade-text-shadow-sm">
          {modeLabel}
        </div>

        <div className="flex items-center gap-2">
          <span className="font-arcade text-[11px] tracking-wider text-[#ff4444] arcade-text-shadow-sm">
            {rightHeaderLabel}
          </span>
          <span className="inline-block w-2.5 h-2.5 bg-[#FF2222] border border-white" />
        </div>
      </div>

      {/* MAIN STREET FIGHTER ALPHA 3 SPLIT ARENA (578px) */}
      <div className="relative flex-1 w-full overflow-hidden flex bg-[#060913]">
        {/* ================= LEFT SIDE: 1P BLUE PANEL ================= */}
        <div className="relative w-1/2 h-full overflow-hidden border-r border-slate-900">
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
                className="absolute inset-0 opacity-28"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-26deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 14px, transparent 14px, transparent 42px)',
                }}
              />
              {/* Bottom Dark Contrast Backing */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(0,12,38,0.18) 0%, transparent 48%, rgba(2,6,18,0.92) 92%, rgba(2,6,18,0.98) 100%)',
                }}
              />

              {/* BIG PORTRAIT P1 (32-BIT ~240px pixel grid, scaleX = 1 looking RIGHT) */}
              <div
                key={`p1-portrait-${p1Config.id}`}
                className="absolute inset-y-0 left-[-14px] w-[455px] flex items-end justify-start pointer-events-none animate-sfa3-slide-left"
              >
                <img
                  src={p1BigPortrait}
                  alt={p1Config.name}
                  referrerPolicy="no-referrer"
                  className="h-[94%] w-auto max-w-none object-contain object-bottom pixelated drop-shadow-[6px_0_0_rgba(0,0,0,0.65)]"
                />
              </div>

              {/* MINI ANIMATED SPRITE IN FRONT OF LOWER PORTRAIT */}
              <div className="absolute left-[224px] bottom-[122px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p1Config.id}
                  facing={1}
                  confirmed={p1Locked}
                  altPalette={p1UseAlt}
                />
              </div>

              {/* P1 CONFIRMATION WHITE FLASH */}
              {p1FlashKey > 0 && (
                <div
                  key={`p1-flash-${p1FlashKey}`}
                  className="pointer-events-none absolute inset-0 z-20 bg-white animate-sfa3-flash"
                />
              )}

              {/* P1 STYLIZED CPS-2 PIXELTEXT NAMEPLATE (BOTTOM LEFT) */}
              <div className="absolute left-0 right-[195px] bottom-0 z-30 px-4 pb-3 pt-4 bg-gradient-to-t from-[#020612] via-[#030b20]/90 to-transparent">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 bg-[#0099FF] text-black font-arcade text-[8px] border border-white">
                    {isMission16 ? `P${m16SlotId}` : isFfaOnline ? `P${myFfaSlotId}` : '1P'}
                  </span>
                  <span className="font-arcade text-[9px] uppercase tracking-wider text-sky-200 arcade-text-shadow-sm truncate">
                    {p1Config.archetype}
                  </span>
                  {p1HasAltCostume && (
                    <span
                      className={`px-1.5 py-0.5 font-arcade text-[7px] border shrink-0 ${
                        p1Palette === 'p2'
                          ? 'bg-amber-400 text-black border-white'
                          : 'bg-[#090d1c] text-sky-300 border-sky-400'
                      }`}
                    >
                      {p1Palette === 'p2' ? 'COR 2' : 'COR 1'}
                    </span>
                  )}
                  {p1Locked && (
                    <span className="ml-auto px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white shrink-0">
                      PRONTO!
                    </span>
                  )}
                </div>

                <div className="w-full flex items-center justify-start overflow-hidden py-0.5">
                  <PixelText
                    text={p1Config.name}
                    nativeSize={16}
                    scale={3}
                    italic={true}
                    slantStep={2}
                    colors={['#FFFFFF', '#7DD3FC', '#0099FF']}
                    outlineColor="#060B1A"
                    shadowColor="#001D55"
                    shadowOffset={2}
                    align="left"
                  />
                </div>

                <div className="mt-1.5 font-arcade text-[8px] text-sky-100 truncate arcade-text-shadow-sm">
                  <span className="text-cyan-300">ESP:</span> {p1Config.special1.name}
                  <span className="mx-1.5 text-slate-500">|</span>
                  <span className="text-amber-300">SUPER:</span> {p1Config.special2.name}
                </div>

                <div className="mt-2.5 flex items-center gap-2 flex-wrap">
                  {isOnlineGuest ? (
                    <span className="font-arcade text-[9px] text-sky-300 arcade-text-shadow-sm">
                      {p1Locked ? '1P (HOST) PRONTO!' : '1P (HOST) ESCOLHENDO...'}
                    </span>
                  ) : !p1Locked ? (
                    <>
                      <button
                        type="button"
                        onClick={confirmP1}
                        className={`pixel-arcade-btn font-arcade border-white cursor-pointer whitespace-nowrap shadow-[4px_4px_0_#000] ${
                          isMission16
                            ? 'px-5 py-2.5 bg-[#22c55e] hover:bg-[#4ade80] text-black text-[11px]'
                            : 'px-4 py-2 bg-[#0099FF] hover:bg-[#38bdf8] text-black text-[10px]'
                        }`}
                      >
                        {isMission16
                          ? m16Role === 'guest'
                            ? `▶ CONFIRMAR (P${m16SlotId})`
                            : '▶ CONFIRMAR'
                          : isFfaOnline
                            ? `CONFIRMAR P${myFfaSlotId} (G/J)`
                            : 'CONFIRMAR 1P (G/J)'}
                      </button>
                      {p1HasAltCostume && (
                        <button
                          type="button"
                          onClick={() => togglePalette(1)}
                          className="px-3 py-2 pixel-arcade-btn bg-[#090d1c] hover:bg-[#132040] text-amber-300 font-arcade text-[9px] border-amber-400 cursor-pointer whitespace-nowrap"
                        >
                          [△ COR 1/2]
                        </button>
                      )}
                    </>
                  ) : isFfaOnline ? (
                    !ffaAllReady && (
                      <button
                        type="button"
                        onClick={cancelOrBackP1}
                        className="px-3.5 py-1.5 pixel-arcade-btn bg-[#090d1c] hover:bg-slate-800 text-sky-200 font-arcade text-[9px] border-sky-400 cursor-pointer whitespace-nowrap"
                      >
                        TROCAR (H)
                      </button>
                    )
                  ) : (
                    isTwoPlayer &&
                    !p2Locked && (
                      <button
                        type="button"
                        onClick={cancelOrBackP1}
                        className="px-3.5 py-1.5 pixel-arcade-btn bg-[#090d1c] hover:bg-slate-800 text-sky-200 font-arcade text-[9px] border-sky-400 cursor-pointer whitespace-nowrap"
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
            <div className="relative w-full h-full bg-[#070912] flex flex-col items-center justify-center pr-[200px]">
              <div
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-35deg, #111827 0px, #111827 12px, #05070e 12px, #05070e 24px)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="w-24 h-24 border-2 border-slate-600 bg-[#090d1c] flex items-center justify-center mb-4 shadow-[4px_4px_0_#000]">
                  <Lock size={34} className="text-slate-500" />
                </div>
                <div className="font-arcade text-[26px] tracking-widest arcade-text-shadow-sm text-slate-500">
                  ???
                </div>
                <div className="mt-2 font-arcade text-[9px] tracking-wider text-slate-400">
                  SLOT BLOQUEADO
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= RIGHT SIDE: 2P / CPU / KWID / FFA / MISSION 16C PANEL ================= */}
        <div className="relative w-1/2 h-full overflow-hidden border-l border-slate-900">
          {isMission16 ? (
            /* MISSION 16°C — FROZEN ACT 1 BRIEFING PANEL */
            <>
              <img
                src={assets.mission16.bgCorredorUrl}
                alt="Corredor 16°C"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover pixelated opacity-45"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(232deg, rgba(4,24,48,0.88) 0%, rgba(7,46,84,0.72) 45%, rgba(2,12,28,0.96) 100%)',
                }}
              />
              <div className="relative z-10 w-full h-full pl-[210px] pr-6 py-8 flex flex-col items-end justify-center text-right gap-4">
                <div className="w-full flex justify-end overflow-hidden">
                  <PixelText
                    text="MISSAO 16°C"
                    nativeSize={16}
                    scale={2.5}
                    italic={true}
                    slantStep={2}
                    colors={['#FFFFFF', '#67E8F9', '#0284C7']}
                    outlineColor="#040B1A"
                    shadowColor="#021933"
                    shadowOffset={2}
                    align="right"
                  />
                </div>

                <div className="bg-[#051024]/92 border-[3px] border-cyan-400 px-5 py-4 shadow-[6px_6px_0_#000] w-full max-w-[365px] flex flex-col gap-2.5">
                  <div className="font-arcade text-[13px] text-amber-300 arcade-text-shadow-sm">
                    ATO 1 &amp; 2 — ESCRITORIO AO ESTACIONAMENTO
                  </div>
                  <div className="font-arcade text-[9.5px] text-white leading-relaxed">
                    {m16Role === 'guest'
                      ? `DROP-IN INSTANTANEO COMO P${m16SlotId} NA SALA ${mission16Info?.roomCode ?? '----'}!`
                      : '1 A 6 JOGADORES CO-OP DROP-IN SEM SALA DE ESPERA!'}
                  </div>
                  <div className="font-arcade text-[9px] text-cyan-200 leading-relaxed">
                    TRECHOS 1–4: CORREDOR · ESCRITORIO · ELEVADOR · QUINTO ANDAR
                  </div>
                  <div className="border-t-2 border-cyan-900 pt-2 font-arcade text-[9px] text-emerald-300 leading-relaxed">
                    FOGO AMIGO OFF · REVIVE EM 2s · CONTINUE INFINITO!
                  </div>
                </div>
              </div>
            </>
          ) : isFfaOffline || isFfaOnline ? (
            /* FREE-FOR-ALL OFFLINE OR ONLINE SUMMARY PANEL */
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
                    'linear-gradient(180deg, rgba(24,0,0,0.25) 0%, rgba(16,3,6,0.72) 55%, rgba(12,2,4,0.96) 100%)',
                }}
              />

              <div className="relative z-10 w-full h-full pl-[210px] pr-6 py-8 flex flex-col items-end justify-center text-right gap-4">
                <div className="w-full flex justify-end overflow-hidden">
                  <PixelText
                    text="FREE-FOR-ALL"
                    nativeSize={16}
                    scale={2.4}
                    italic={true}
                    slantStep={2}
                    colors={['#FFFFFF', '#FEF08A', '#F97316']}
                    outlineColor="#140406"
                    shadowColor="#550000"
                    shadowOffset={2}
                    align="right"
                  />
                </div>

                <div className="bg-[#120408]/90 border-[3px] border-amber-400 px-5 py-4 shadow-[6px_6px_0_#000] w-full max-w-[360px] flex flex-col gap-2.5">
                  <div className="font-arcade text-[15px] text-yellow-300 arcade-text-shadow-sm tabular-nums">
                    {ffaTotalPlayers} JOGADORES
                  </div>
                  {isFfaOnline ? (
                    <>
                      <div className="font-arcade text-[10px] text-white leading-relaxed tabular-nums">
                        {ffaHumanCount}{' '}
                        {ffaHumanCount === 1 ? 'HUMANO' : 'HUMANOS'} +{' '}
                        {ffaCpuCount} {ffaCpuCount === 1 ? 'CPU' : 'CPUs'}
                      </div>
                      <div className="font-arcade text-[12px] text-emerald-300 tabular-nums">
                        PRONTOS: {ffaReadySlots.length} / {ffaHumanCount}
                      </div>
                      <div className="flex items-center justify-end gap-1.5 flex-wrap pt-1">
                        {ffaActiveHumans.map((slot) => {
                          const ready = ffaReadySlots.includes(slot);
                          return (
                            <span
                              key={slot}
                              className={`px-2 py-0.5 border font-arcade text-[8px] tabular-nums ${
                                ready
                                  ? 'bg-emerald-400 text-black border-white'
                                  : 'bg-[#090d1c] text-slate-300 border-slate-500'
                              }`}
                            >
                              P{slot} {ready ? 'OK' : '...'}
                            </span>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="font-arcade text-[10px] text-white leading-relaxed">
                      1 HUMANO + {ffaPlayerCount - 1} CPUs ALEATORIAS
                    </div>
                  )}
                  <div className="font-arcade text-[10px] text-amber-300">
                    CPU • {cpuDiffLabel}
                  </div>
                  <div className="border-t-2 border-red-900 pt-2 font-arcade text-[11px] text-cyan-300 tabular-nums">
                    PRIMEIRO A {FFA_KO_TARGET} K.O.s VENCE!
                  </div>
                </div>
              </div>
            </>
          ) : isBonus1P ? (
            /* BONUS 1P: AUTOMATIC KWID BRANCO PANEL (FACING LEFT!) */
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
                    'linear-gradient(180deg, rgba(24,0,0,0.18) 0%, transparent 48%, rgba(16,3,6,0.92) 92%, rgba(12,2,4,0.98) 100%)',
                }}
              />

              {/* Intact Kwid Branco Display (Mirrored facing LEFT!) */}
              <div className="absolute inset-0 pl-[200px] pr-6 pb-[105px] flex flex-col items-center justify-center">
                <div className="relative flex flex-col items-center justify-center">
                  <img
                    src={kwidPreviewUrl}
                    alt="Kwid Branco"
                    referrerPolicy="no-referrer"
                    className="w-[360px] h-auto object-contain pixelated -scale-x-100 drop-shadow-[0_12px_0_rgba(0,0,0,0.65)] relative z-10"
                  />
                  <div className="w-[280px] h-[16px] -mt-3 rounded-full bg-black/65" />
                </div>
              </div>

              {/* Kwid Bonus Nameplate */}
              <div className="absolute right-0 left-[195px] bottom-0 z-10 px-4 pb-3 pt-4 text-right bg-gradient-to-t from-[#120204] via-[#240407]/90 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  <span className="font-arcade text-[9px] text-amber-200 arcade-text-shadow-sm">
                    300 HP · 40S
                  </span>
                  <span className="px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white">
                    ALVO BONUS
                  </span>
                </div>

                <div className="w-full flex items-center justify-end overflow-hidden py-0.5">
                  <PixelText
                    text="KWID BRANCO"
                    nativeSize={16}
                    scale={3}
                    italic={true}
                    slantStep={2}
                    colors={['#FFFFFF', '#FEF08A', '#F97316']}
                    outlineColor="#140406"
                    shadowColor="#550000"
                    shadowOffset={2}
                    align="right"
                  />
                </div>

                <div className="mt-1.5 font-arcade text-[8px] text-red-100 tracking-wide arcade-text-shadow-sm">
                  KWID BRANCO — ALVO BONUS
                </div>
              </div>
            </>
          ) : p2Config && p2BigPortrait ? (
            /* REGISTERED FIGHTER ON RIGHT (P2 OR CPU) */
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
                    'repeating-linear-gradient(26deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 14px, transparent 14px, transparent 42px)',
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(28,0,0,0.18) 0%, transparent 48%, rgba(16,3,6,0.92) 92%, rgba(12,2,4,0.98) 100%)',
                }}
              />

              {/* BIG PORTRAIT P2/CPU (HORIZONTALLY MIRRORED: scaleX = -1 facing LEFT toward P1!) */}
              <div
                key={`p2-portrait-${p2Config.id}`}
                className="absolute inset-y-0 right-[-14px] w-[455px] flex items-end justify-end pointer-events-none animate-sfa3-slide-right"
              >
                <img
                  src={p2BigPortrait}
                  alt={p2Config.name}
                  referrerPolicy="no-referrer"
                  className="h-[94%] w-auto max-w-none object-contain object-bottom pixelated -scale-x-100 drop-shadow-[-6px_0_0_rgba(0,0,0,0.65)]"
                />
              </div>

              {/* MIRRORED MINI ANIMATED SPRITE IN FRONT OF LOWER PORTRAIT */}
              <div className="absolute right-[224px] bottom-[122px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p2Config.id}
                  facing={-1}
                  confirmed={p2Locked}
                  altPalette={p2UseAlt}
                />
              </div>

              {/* P2/CPU CONFIRMATION WHITE FLASH */}
              {p2FlashKey > 0 && (
                <div
                  key={`p2-flash-${p2FlashKey}`}
                  className="pointer-events-none absolute inset-0 z-20 bg-white animate-sfa3-flash"
                />
              )}

              {/* P2/CPU STYLIZED CPS-2 PIXELTEXT NAMEPLATE (BOTTOM RIGHT) */}
              <div className="absolute right-0 left-[195px] bottom-0 z-10 px-4 pb-3 pt-4 text-right bg-gradient-to-t from-[#120204] via-[#220408]/90 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  {p2Locked && (
                    <span className="mr-auto px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white shrink-0">
                      PRONTO!
                    </span>
                  )}
                  {p2HasAltCostume && (
                    <span
                      className={`px-1.5 py-0.5 font-arcade text-[7px] border shrink-0 ${
                        p2Palette === 'p2'
                          ? 'bg-amber-400 text-black border-white'
                          : 'bg-[#090d1c] text-red-200 border-red-400'
                      }`}
                    >
                      {p2Palette === 'p2' ? 'COR 2' : 'COR 1'}
                    </span>
                  )}
                  <span className="font-arcade text-[9px] uppercase tracking-wider text-red-200 arcade-text-shadow-sm truncate">
                    {p2Config.archetype}
                  </span>
                  <span className="px-2 py-0.5 bg-[#FF2222] text-white font-arcade text-[8px] border border-white shrink-0">
                    {isArcadeCpu ? `CPU • ${cpuDiffLabel}` : '2P'}
                  </span>
                </div>

                <div className="w-full flex items-center justify-end overflow-hidden py-0.5">
                  <PixelText
                    text={p2Config.name}
                    nativeSize={16}
                    scale={3}
                    italic={true}
                    slantStep={2}
                    colors={['#FFFFFF', '#FDE047', '#EF4444']}
                    outlineColor="#140406"
                    shadowColor="#5A0000"
                    shadowOffset={2}
                    align="right"
                  />
                </div>

                <div className="mt-1.5 font-arcade text-[8px] text-red-100 truncate arcade-text-shadow-sm">
                  <span className="text-amber-300">ESP:</span> {p2Config.special1.name}
                  <span className="mx-1.5 text-slate-500">|</span>
                  <span className="text-orange-300">SUPER:</span> {p2Config.special2.name}
                </div>

                {isTwoPlayer && (
                  <div className="mt-2.5 flex items-center justify-end gap-2 flex-wrap">
                    {isOnlineHost ? (
                      <span className="font-arcade text-[9px] text-red-300 arcade-text-shadow-sm">
                        {p2Locked ? '2P PRONTO!' : '2P ESCOLHENDO...'}
                      </span>
                    ) : !p2Locked ? (
                      <>
                        {p2HasAltCostume && (
                          <button
                            type="button"
                            onClick={() => togglePalette(2)}
                            className="px-3 py-2 pixel-arcade-btn bg-[#090d1c] hover:bg-[#2a0c12] text-amber-300 font-arcade text-[9px] border-amber-400 cursor-pointer whitespace-nowrap"
                          >
                            [△ COR 1/2]
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={confirmP2}
                          className="px-4 py-2 pixel-arcade-btn bg-[#FF2222] hover:bg-[#ff4d4d] text-white font-arcade text-[10px] border-white cursor-pointer whitespace-nowrap"
                        >
                          {isOnlineGuest
                            ? 'CONFIRMAR 2P (G/J)'
                            : 'CONFIRMAR 2P (NUM 1/3)'}
                        </button>
                      </>
                    ) : (
                      !p1Locked && (
                        <button
                          type="button"
                          onClick={cancelP2}
                          className="px-3.5 py-1.5 pixel-arcade-btn bg-[#090d1c] hover:bg-slate-800 text-red-200 font-arcade text-[9px] border-red-400 cursor-pointer whitespace-nowrap"
                        >
                          {isOnlineGuest ? 'TROCAR 2P (H)' : 'TROCAR 2P (NUM 2)'}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* LOCKED '?' OR CPU WAITING STATE FOR RIGHT SIDE (NO ART, NO NAME) */
            <div className="relative w-full h-full bg-[#0a070b] flex flex-col items-center justify-center pl-[200px]">
              <div
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(35deg, #1b1116 0px, #1b1116 12px, #070509 12px, #070509 24px)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center text-center">
                <div className="w-24 h-24 border-2 border-slate-600 bg-[#090d1c] flex items-center justify-center mb-4 shadow-[4px_4px_0_#000]">
                  {isArcadeCpu && !cpuSelecting ? (
                    <span className="font-arcade text-[16px] text-red-500 animate-arcade-blink">
                      CPU
                    </span>
                  ) : (
                    <Lock size={34} className="text-slate-500" />
                  )}
                </div>
                <div className="font-arcade text-[26px] tracking-widest arcade-text-shadow-sm text-slate-500">
                  ???
                </div>
                <div className="mt-2 font-arcade text-[9px] tracking-wider text-slate-400">
                  {isArcadeCpu
                    ? cpuSelecting
                      ? 'SELECIONANDO...'
                      : 'AGUARDANDO 1P'
                    : 'SLOT BLOQUEADO'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= CENTER FIXED 4x3 ROSTER GRID + 6 INVISIBLE LATERAL SLOTS ================= */}
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center">
          {/* VS Badge above grid — anchored in exact 25px slot so 4x3 grid & secret lateral slots NEVER shift */}
          <div className="relative h-[25px] w-full flex items-end justify-center pointer-events-none">
            <div className="absolute bottom-[24px] left-1/2 -translate-x-1/2 max-w-[374px] flex items-center justify-center gap-4">
              <div className="w-[78px] h-[12px] shrink-0 bg-[#0099FF] border-2 border-[#080C18] shadow-[4px_4px_0_#080C18] overflow-hidden">
                <div className="w-full h-[3px] bg-[#7DD3FC]" />
              </div>

              <div className="shrink-0">
                <PixelText
                  text="VS"
                  nativeSize={16}
                  scale={4}
                  italic={true}
                  slantStep={2}
                  colors={['#FFFFFF', '#FFE838', '#FF7700', '#CC1100']}
                  outlineColor="#080C18"
                  shadowColor="#080C18"
                  shadowOffset={2}
                  align="center"
                />
              </div>

              <div className="w-[78px] h-[12px] shrink-0 bg-[#FF2222] border-2 border-[#080C18] shadow-[4px_4px_0_#080C18] overflow-hidden">
                <div className="w-full h-[3px] bg-[#FCA5A5]" />
              </div>
            </div>
          </div>

          {/* Strictly fixed 4x3 Grid Frame (never shifts or resizes) */}
          <div className="relative pointer-events-auto p-2 bg-[#070a14] border-2 border-slate-400 shadow-[0_10px_0_#000]">
            <div className="relative grid grid-cols-4 gap-1.5">
              {BASE_ROSTER_SLOTS.map((slotFighterId, idx) => {
                const cellCoord: SelectCoord = {
                  col: idx % GRID_COLS,
                  row: Math.floor(idx / GRID_COLS),
                };
                const isP1Here = isSameCoord(p1Coord, cellCoord);
                const isP2Here =
                  !isBonus1P &&
                  isSameCoord(p2Coord, cellCoord) &&
                  (isTwoPlayer || isArcadeCpu);
                const isBothHere = isP1Here && isP2Here;
                const isDenied = isSameCoord(deniedCoord, cellCoord);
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
                    className={`relative w-[84px] h-[84px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-100 ${
                      slotFighterId ? 'bg-[#12192e]' : 'bg-[#111520]'
                    } ${
                      isDenied
                        ? 'scale-95 ring-2 ring-red-500'
                        : isP1Here || isP2Here
                          ? 'scale-[1.04] z-10'
                          : 'hover:brightness-115'
                    }`}
                  >
                    <div
                      className={`pointer-events-none absolute inset-0 border-2 ${
                        slotFighterId ? 'border-slate-500' : 'border-slate-700'
                      }`}
                    />

                    {thumbUrl && fighterCfg ? (
                      <img
                        src={thumbUrl}
                        alt={fighterCfg.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain object-bottom pixelated p-0.5"
                      />
                    ) : (
                      <div className="relative w-full h-full flex items-center justify-center">
                        <div
                          className="pointer-events-none absolute inset-0 opacity-25"
                          style={{
                            backgroundImage:
                              'linear-gradient(135deg, rgba(255,255,255,0.14) 0%, transparent 45%, rgba(0,0,0,0.45) 100%)',
                          }}
                        />
                        <span
                          className={`font-arcade text-[28px] leading-none select-none ${
                            isDenied
                              ? 'text-red-500'
                              : isP1Here || isP2Here
                                ? 'text-slate-200'
                                : 'text-slate-500'
                          }`}
                          style={{
                            textShadow: '2px 2px 0 #000',
                          }}
                        >
                          ?
                        </span>
                      </div>
                    )}

                    {/* CURSOR OVERLAYS: P1 BLUE, P2/CPU RED, OR SPLIT BLUE/RED MIRROR */}
                    {isBothHere ? (
                      <>
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 border-l-[4px] border-t-[4px] border-b-[4px] border-[#0099FF]"
                          style={{
                            boxShadow: 'inset 4px 0 10px rgba(0,153,255,0.6)',
                          }}
                        />
                        <div
                          className="pointer-events-none absolute inset-y-0 right-0 w-1/2 border-r-[4px] border-t-[4px] border-b-[4px] border-[#FF2222]"
                          style={{
                            boxShadow: 'inset -4px 0 10px rgba(255,34,34,0.6)',
                          }}
                        />
                      </>
                    ) : isP1Here ? (
                      <div
                        className={`pointer-events-none absolute inset-0 border-[4px] border-[#0099FF] ${
                          p1Locked ? 'bg-sky-400/20' : ''
                        }`}
                        style={{
                          boxShadow:
                            '0 0 14px rgba(0,153,255,0.9), inset 0 0 10px rgba(0,170,255,0.5)',
                        }}
                      />
                    ) : isP2Here ? (
                      <div
                        className={`pointer-events-none absolute inset-0 border-[4px] border-[#FF2222] ${
                          p2Locked ? 'bg-red-500/20' : ''
                        }`}
                        style={{
                          boxShadow:
                            '0 0 14px rgba(255,34,34,0.9), inset 0 0 10px rgba(255,60,60,0.5)',
                        }}
                      />
                    ) : null}

                    {isP1Here && (
                      <span className="pointer-events-none absolute top-0 left-0 z-20 px-1.5 py-0.5 bg-[#0099FF] text-black font-arcade text-[7px] leading-none shadow-[1px_1px_0_#000]">
                        {isMission16
                          ? `P${m16SlotId}`
                          : isFfaOnline
                            ? `P${myFfaSlotId}`
                            : '1P'}
                      </span>
                    )}

                    {isP2Here && (
                      <span className="pointer-events-none absolute top-0 right-0 z-20 px-1.5 py-0.5 bg-[#FF2222] text-white font-arcade text-[7px] leading-none shadow-[-1px_1px_0_#000]">
                        {isArcadeCpu ? 'CPU' : '2P'}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* 6 COMPLETELY INVISIBLE LATERAL SLOTS (col = -1 on left, col = 4 on right) */}
              {LATERAL_COLUMNS.map((latCol) =>
                LATERAL_ROWS.map((latRow) => {
                  const latCoord: SelectCoord = { col: latCol, row: latRow };
                  const isP1Here = isSameCoord(p1Coord, latCoord);
                  const isP2Here =
                    !isBonus1P &&
                    isSameCoord(p2Coord, latCoord) &&
                    (isTwoPlayer || isArcadeCpu);
                  const isBothHere = isP1Here && isP2Here;

                  return (
                    <button
                      key={`lat-${latCol}-${latRow}`}
                      type="button"
                      tabIndex={-1}
                      aria-hidden={!isP1Here && !isP2Here}
                      onClick={() => handleLateralSlotClick(latCol, latRow)}
                      style={{
                        position: 'absolute',
                        top: `${latRow * 90}px`,
                        right: latCol === -1 ? 'calc(100% + 18px)' : undefined,
                        left: latCol === 4 ? 'calc(100% + 18px)' : undefined,
                        width: '84px',
                        height: '84px',
                      }}
                      className="bg-transparent border-0 outline-none p-0 m-0 cursor-default z-20 select-none"
                    >
                      {/* Render ONLY floating selection cursor frame with 100% transparent interior */}
                      {isBothHere ? (
                        <>
                          <div
                            className="pointer-events-none absolute inset-y-0 left-0 w-1/2 border-l-[4px] border-t-[4px] border-b-[4px] border-[#0099FF]"
                            style={{
                              boxShadow: 'inset 4px 0 10px rgba(0,153,255,0.6)',
                            }}
                          />
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 w-1/2 border-r-[4px] border-t-[4px] border-b-[4px] border-[#FF2222]"
                            style={{
                              boxShadow: 'inset -4px 0 10px rgba(255,34,34,0.6)',
                            }}
                          />
                        </>
                      ) : isP1Here ? (
                        <div
                          className="pointer-events-none absolute inset-0 border-[4px] border-[#0099FF]"
                          style={{
                            boxShadow:
                              '0 0 14px rgba(0,153,255,0.9), inset 0 0 10px rgba(0,170,255,0.5)',
                          }}
                        />
                      ) : isP2Here ? (
                        <div
                          className="pointer-events-none absolute inset-0 border-[4px] border-[#FF2222]"
                          style={{
                            boxShadow:
                              '0 0 14px rgba(255,34,34,0.9), inset 0 0 10px rgba(255,60,60,0.5)',
                          }}
                        />
                      ) : null}

                      {isP1Here && (
                        <span className="pointer-events-none absolute top-0 left-0 z-20 px-1.5 py-0.5 bg-[#0099FF] text-black font-arcade text-[7px] leading-none shadow-[1px_1px_0_#000]">
                          {isMission16
                            ? `P${m16SlotId}`
                            : isFfaOnline
                              ? `P${myFfaSlotId}`
                              : '1P'}
                        </span>
                      )}

                      {isP2Here && (
                        <span className="pointer-events-none absolute top-0 right-0 z-20 px-1.5 py-0.5 bg-[#FF2222] text-white font-arcade text-[7px] leading-none shadow-[-1px_1px_0_#000]">
                          {isArcadeCpu ? 'CPU' : '2P'}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Compact Retro Bitmap Controls Legend Under Grid */}
          <div className="mt-3 px-4 py-2 bg-[#070b18] border-2 border-slate-500 font-arcade text-[9.5px] text-slate-100 tracking-wide text-center shadow-[3px_3px_0_#000]">
            {isFfaOnline
              ? `P${myFfaSlotId}: □/○ (G/J) CONFIRMAR · ✕ (H) VOLTAR · △ (Y) COR`
              : isOnline
                ? `${isOnlineHost ? '1P' : '2P'}: □/○ (G/J) CONFIRMAR · ✕ (H) VOLTAR · △ (Y) COR`
                : '□/○ (G/J/ENTER) CONFIRMAR · ✕ (H/ESC) VOLTAR · △ (Y) COR'}
          </div>
        </div>
      </div>

      {/* BOTTOM MARQUEE BAR (32px) */}
      <div className="relative z-40 h-[32px] shrink-0 bg-[#050814] border-t-2 border-amber-400 overflow-hidden flex items-center">
        <div className="flex w-max whitespace-nowrap animate-sfa3-marquee-right">
          <span className="font-arcade text-[12px] tracking-wider text-sky-300 arcade-text-shadow-sm pr-6">
            {bottomMarqueeText}
          </span>
          <span
            aria-hidden="true"
            className="font-arcade text-[12px] tracking-wider text-sky-300 arcade-text-shadow-sm pr-6"
          >
            {bottomMarqueeText}
          </span>
        </div>
      </div>
    </div>
  );
};

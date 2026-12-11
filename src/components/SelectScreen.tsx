import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Gamepad2,
  Lock,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { NetworkManager } from '../game/networkManager';
import {
  BASE_ROSTER_SLOTS,
  getFighterConfig,
  SECRET_ROSTER_SLOTS,
} from '../game/roster';
import { sound } from '../game/sound';
import {
  FighterId,
  GameAssets,
  GameMode,
  GraphicMode,
  OnlineRole,
  OnlineSubMode,
  VirtualUiAction,
  VirtualUiInputHandler,
} from '../game/types';

export interface OnlineSelectSession {
  role: OnlineRole;
  net: NetworkManager;
  pingMs: number | null;
}

interface SelectScreenProps {
  mode: GameMode;
  assets: GameAssets;
  graphicMode: GraphicMode;
  onConfirm: (p1: FighterId, p2: FighterId | null) => void;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
  onlineSession?: OnlineSelectSession | null;
}

const GRID_COLS = 4;
const BASE_ROWS = 3;
const SECRET_ROWS = 4;
const SECRET_TRIGGER_COUNT = 5;

/**
 * Strictly clamped grid movement (NO wrap-around on any edge).
 */
function moveGridClamped(
  current: number,
  dx: number,
  dy: number,
  maxRows: number
): number {
  const col = current % GRID_COLS;
  const row = Math.floor(current / GRID_COLS);
  const nextCol = Math.max(0, Math.min(GRID_COLS - 1, col + dx));
  const nextRow = Math.max(0, Math.min(maxRows - 1, row + dy));
  return nextRow * GRID_COLS + nextCol;
}

const MiniFighterStage: React.FC<{
  assets: GameAssets;
  fighterId: FighterId;
  facing: 1 | -1;
  confirmed: boolean;
  is16Bit: boolean;
  altPalette?: boolean;
}> = ({ assets, fighterId, facing, confirmed, is16Bit, altPalette }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Equalize mini sprite internal pixel grid with 16-BIT vs 32-BIT mode
    const resW = is16Bit ? 64 : 112;
    const resH = is16Bit ? 68 : 120;
    if (canvas.width !== resW || canvas.height !== resH) {
      canvas.width = resW;
      canvas.height = resH;
    }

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

        const maxH = canvas.height - (is16Bit ? 8 : 14);
        const maxW = canvas.width - (is16Bit ? 8 : 14);
        const scale = Math.min(maxH / cell.height, maxW / cell.width);
        // Strictly grounded micro-breathing via bottom-anchored scaleY only (zero vertical bob)
        const breathY = confirmed
          ? 1
          : 1 + (Math.sin(now * 0.0065) * 0.5 + 0.5) * 0.015;
        const w = Math.round(cell.width * scale);
        const h = Math.round(cell.height * scale * breathY);
        const groundY = canvas.height - (is16Bit ? 5 : 9);

        // Ground shadow fixed directly under feet
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.beginPath();
        ctx.ellipse(
          Math.round(canvas.width / 2),
          groundY,
          Math.round(canvas.width * 0.24),
          is16Bit ? 3 : 5,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // Feet firmly anchored overlapping shadow center
        ctx.translate(
          Math.round(canvas.width / 2),
          groundY + (is16Bit ? 1 : 2)
        );
        ctx.scale(facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [assets, fighterId, facing, confirmed, is16Bit, altPalette]);

  return (
    <canvas
      ref={canvasRef}
      width={is16Bit ? 64 : 112}
      height={is16Bit ? 68 : 120}
      className="w-[168px] h-[180px] pixelated pointer-events-none select-none"
    />
  );
};

export const SelectScreen: React.FC<SelectScreenProps> = ({
  mode,
  assets,
  graphicMode,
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
}) => {
  const isOnline = Boolean(onlineSession);
  const isOnlineHost = onlineSession?.role === 'host';
  const isOnlineGuest = onlineSession?.role === 'guest';

  const isTwoPlayer = isOnline || mode === 'PVP' || mode === 'BONUS_2P';
  const isArcadeCpu = !isOnline && mode === 'ARCADE_CPU';
  const isBonus1P = !isOnline && mode === 'BONUS_1P';
  const is16Bit = graphicMode === '16bit';

  // Cursors: P1 starts on slot 0 (Will), P2 starts on slot 3 (Paulo) in 2P modes
  const [p1Slot, setP1Slot] = useState<number>(0);
  const [p2Slot, setP2Slot] = useState<number>(isTwoPlayer ? 3 : -1);
  const [p1Locked, setP1Locked] = useState(false);
  const [p2Locked, setP2Locked] = useState(false);
  const [p1FlashKey, setP1FlashKey] = useState(0);
  const [p2FlashKey, setP2FlashKey] = useState(0);
  const [deniedSlot, setDeniedSlot] = useState<number | null>(null);
  const [cpuSelecting, setCpuSelecting] = useState(false);

  // Secret Row (Row 3: indices 12, 13, 14, 15) state
  const [secretUnlocked, setSecretUnlocked] = useState(false);
  const [secretFlashKey, setSecretFlashKey] = useState(0);
  const [secretBannerVisible, setSecretBannerVisible] = useState(false);

  const launchingRef = useRef(false);
  const deniedTimerRef = useRef<number | null>(null);
  const secretBannerTimerRef = useRef<number | null>(null);
  const p1DownStreakRef = useRef(0);
  const p2DownStreakRef = useRef(0);
  const hotspotTapCountRef = useRef(0);

  const visibleSlots = useMemo(
    () =>
      secretUnlocked
        ? [...BASE_ROSTER_SLOTS, ...SECRET_ROSTER_SLOTS]
        : BASE_ROSTER_SLOTS,
    [secretUnlocked]
  );

  const maxRows = secretUnlocked ? SECRET_ROWS : BASE_ROWS;

  const p1FighterId = visibleSlots[p1Slot] ?? null;
  const p2FighterId = p2Slot >= 0 ? visibleSlots[p2Slot] ?? null : null;

  const p1Config = p1FighterId ? getFighterConfig(p1FighterId) : null;
  const p2Config = p2FighterId ? getFighterConfig(p2FighterId) : null;

  const isMirror = Boolean(
    p1FighterId && p2FighterId && p1FighterId === p2FighterId
  );

  const unlockSecretRow = useCallback(() => {
    setSecretUnlocked((prev) => {
      if (prev) return prev;
      sound.secretUnlock();
      setSecretFlashKey((k) => k + 1);
      setSecretBannerVisible(true);
      if (secretBannerTimerRef.current !== null) {
        window.clearTimeout(secretBannerTimerRef.current);
      }
      secretBannerTimerRef.current = window.setTimeout(() => {
        setSecretBannerVisible(false);
      }, 2400);
      return true;
    });
    p1DownStreakRef.current = 0;
    p2DownStreakRef.current = 0;
    hotspotTapCountRef.current = 0;
  }, []);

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
      if (secretBannerTimerRef.current !== null) {
        window.clearTimeout(secretBannerTimerRef.current);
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
    setSecretUnlocked(false);
    setSecretBannerVisible(false);
    p1DownStreakRef.current = 0;
    p2DownStreakRef.current = 0;
    hotspotTapCountRef.current = 0;
    launchingRef.current = false;
  }, [isTwoPlayer, mode]);

  const confirmP1 = useCallback(() => {
    if (p1Locked || launchingRef.current) return;
    const fighter = visibleSlots[p1Slot];
    if (!fighter) {
      triggerDenied(p1Slot);
      return;
    }
    sound.selectConfirm();
    setP1Locked(true);
    setP1FlashKey((k) => k + 1);
  }, [p1Locked, p1Slot, triggerDenied, visibleSlots]);

  const confirmP2 = useCallback(() => {
    if (!isTwoPlayer || p2Locked || launchingRef.current) return;
    const fighter = p2Slot >= 0 ? visibleSlots[p2Slot] : null;
    if (!fighter) {
      triggerDenied(p2Slot);
      return;
    }
    sound.selectConfirm();
    setP2Locked(true);
    setP2FlashKey((k) => k + 1);
  }, [isTwoPlayer, p2Locked, p2Slot, triggerDenied, visibleSlots]);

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

  // ARCADE_CPU: automatic red CPU roulette after P1 confirms (picks randomly among all other 4 fighters)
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
            stageId: 'escritorio',
          });
        } else {
          onlineSession.net.send({
            type: 'go_stage_select',
            mode: 'PVP',
            p1FighterId,
            p2FighterId,
          });
        }
      }
      onConfirm(p1FighterId, p2FighterId);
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
    p2FighterId,
    p2Locked,
  ]);

  // ONLINE: Emit local cursor / confirmation / secret-unlock state to opponent
  useEffect(() => {
    if (!onlineSession) return;
    if (isOnlineHost) {
      onlineSession.net.send({
        type: 'select_state',
        role: 'p1',
        cursor: p1Slot,
        confirmed: p1Locked,
        fighterId: p1FighterId,
        secretUnlocked,
      });
    } else if (isOnlineGuest) {
      onlineSession.net.send({
        type: 'select_state',
        role: 'p2',
        cursor: p2Slot < 0 ? 3 : p2Slot,
        confirmed: p2Locked,
        fighterId: p2FighterId,
        secretUnlocked,
      });
    }
  }, [
    isOnlineGuest,
    isOnlineHost,
    onlineSession,
    p1FighterId,
    p1Locked,
    p1Slot,
    p2FighterId,
    p2Locked,
    p2Slot,
    secretUnlocked,
  ]);

  // ONLINE: Listen for opponent select_state updates & Host start_match
  useEffect(() => {
    if (!onlineSession) return;
    const off = onlineSession.net.onPacket((pkt) => {
      if (pkt.type === 'select_state') {
        if (pkt.secretUnlocked) {
          unlockSecretRow();
        }
        if (pkt.role === 'p1' && isOnlineGuest) {
          setP1Slot((prev) => {
            if (prev !== pkt.cursor) sound.menuMove();
            return pkt.cursor;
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
          setP2Slot((prev) => {
            if (prev !== pkt.cursor) sound.menuMove();
            return pkt.cursor;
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
        onConfirm(pkt.p1FighterId, pkt.p2FighterId);
      }
    });
    return off;
  }, [isOnlineGuest, isOnlineHost, onConfirm, onlineSession, unlockSecretRow]);

  // Shared clamped grid movement + 5x consecutive DOWN on Row 2 unlocks Secret Row!
  const movePlayerClamped = useCallback(
    (player: 1 | 2, dx: number, dy: number) => {
      const cur = player === 1 ? p1Slot : p2Slot < 0 ? 3 : p2Slot;
      const curRow = Math.floor(cur / GRID_COLS);
      const streakRef = player === 1 ? p1DownStreakRef : p2DownStreakRef;

      // Secret trigger: pressing DOWN 5 consecutive times while already on Row 2
      if (!secretUnlocked && dy === 1 && dx === 0 && curRow === BASE_ROWS - 1) {
        streakRef.current += 1;
        if (streakRef.current >= SECRET_TRIGGER_COUNT) {
          unlockSecretRow();
          // Immediately step cursor into the newly revealed secret row directly below!
          const nextSlot = BASE_ROWS * GRID_COLS + (cur % GRID_COLS);
          if (player === 1) setP1Slot(nextSlot);
          else setP2Slot(nextSlot);
        }
        return;
      }

      // Any non-bottom-down move resets the consecutive DOWN counter
      streakRef.current = 0;

      const next = moveGridClamped(cur, dx, dy, maxRows);
      if (next !== cur) {
        sound.menuMove();
        if (player === 1) setP1Slot(next);
        else setP2Slot(next);
      }
    },
    [maxRows, p1Slot, p2Slot, secretUnlocked, unlockSecretRow]
  );

  // Keyboard controls: strictly clamped boundaries + 5x DOWN on Row 2 unlocks Secret Row!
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

      // ONLINE MODE: Local device controls ONLY its assigned side (Host=1P, Guest=2P) using WASD OR Arrows!
      if (isOnline) {
        const myPlayer: 1 | 2 = isOnlineGuest ? 2 : 1;
        const myLocked = isOnlineGuest ? p2Locked : p1Locked;

        if (e.code === 'KeyH' || e.code === 'Numpad2') {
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
          } else if (
            e.code === 'KeyG' ||
            e.code === 'Enter' ||
            e.code === 'Space' ||
            e.code === 'Numpad1' ||
            e.code === 'Numpad3'
          ) {
            if (myPlayer === 1) {
              p1DownStreakRef.current = 0;
              confirmP1();
            } else {
              p2DownStreakRef.current = 0;
              confirmP2();
            }
          }
        }
        return;
      }

      // OFFLINE MODES (100% preserved)
      if (e.code === 'KeyH') {
        cancelOrBackP1();
        return;
      }

      // P1 navigation & confirm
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
          e.code === 'KeyG' ||
          e.code === 'Enter' ||
          (!isTwoPlayer && e.code === 'Space')
        ) {
          p1DownStreakRef.current = 0;
          confirmP1();
        }
      }

      // P2 navigation & confirm (offline 2P modes)
      if (isTwoPlayer && !launchingRef.current) {
        if (e.code === 'Numpad2') {
          cancelP2();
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
          } else if (e.code === 'Numpad1' || e.code === 'Numpad3') {
            p2DownStreakRef.current = 0;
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
    isOnline,
    isOnlineGuest,
    isTwoPlayer,
    movePlayerClamped,
    onBack,
    p1Locked,
    p2Locked,
  ]);

  // DuckStation Portrait virtual controller navigation on Character Select
  useEffect(() => {
    if (!virtualInputRef) return;
    const pressedState: Partial<Record<VirtualUiAction, boolean>> = {};

    const handler: VirtualUiInputHandler = (action, pressed) => {
      const wasPressed = Boolean(pressedState[action]);
      pressedState[action] = pressed;
      if (!pressed || wasPressed) return;
      if (launchingRef.current) return;

      sound.unlock();

      if (action === 'kick' || action === 'select') {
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
      } else if (
        action === 'punch' ||
        action === 'heavy' ||
        action === 'special' ||
        action === 'start'
      ) {
        if (activePlayer === 1) {
          p1DownStreakRef.current = 0;
          confirmP1();
        } else {
          p2DownStreakRef.current = 0;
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
    isTwoPlayer,
    movePlayerClamped,
    onBack,
    p1Locked,
    p2Locked,
    virtualInputRef,
  ]);

  // Mouse / Direct Touch handler on grid slots
  const handleSlotClick = (slotIdx: number) => {
    if (launchingRef.current) return;
    sound.unlock();
    p1DownStreakRef.current = 0;
    p2DownStreakRef.current = 0;
    const fighter = visibleSlots[slotIdx];

    const editingP2 = isOnline
      ? isOnlineGuest && !p2Locked
      : isTwoPlayer && p1Locked && !p2Locked;
    const editingP1 = isOnline ? isOnlineHost && !p1Locked : !p1Locked && !editingP2;

    if (!fighter) {
      if (editingP2) {
        setP2Slot(slotIdx);
      } else if (editingP1) {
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

    if (editingP1) {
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

  // Invisible hotspot beneath Row 2 for mouse/touch secret unlock (5 taps)
  const handleSecretHotspotTap = () => {
    if (secretUnlocked || launchingRef.current) return;
    sound.unlock();
    hotspotTapCountRef.current += 1;
    if (hotspotTapCountRef.current >= SECRET_TRIGGER_COUNT) {
      unlockSecretRow();
    }
  };

  const modeLabel = isOnline
    ? mode === 'BONUS_2P'
      ? 'ONLINE · CO-OP KWID'
      : 'ONLINE · LUTA PVP'
    : mode === 'ARCADE_CPU'
      ? 'MODO ARCADE · 1P VS CPU'
      : mode === 'PVP'
        ? 'PVP LOCAL · 1P VS 2P'
        : mode === 'BONUS_1P'
          ? 'FASE BONUS · 1P VS KWID'
          : 'FASE BONUS · 2P CO-OP';

  const rightHeaderLabel = isBonus1P
    ? 'ALVO BONUS'
    : isArcadeCpu
      ? cpuSelecting
        ? 'CPU ESCOLHENDO...'
        : p2Locked
          ? 'CPU PRONTO!'
          : '2P / CPU'
      : p2Locked
        ? '2P PRONTO!'
        : isOnlineGuest
          ? 'VOCE (2P)'
          : '2P SELECT';

  const pingVal = onlineSession?.pingMs ?? null;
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

  // Pick pixel-grid equalized Big Portraits matching 16-BIT (~130px) vs 32-BIT (~240px)
  const p1BigPortrait = p1FighterId
    ? is16Bit
      ? assets.fighters[p1FighterId].bigPortrait16Url
      : assets.fighters[p1FighterId].bigPortrait32Url
    : null;

  const p2BigPortrait = p2FighterId
    ? isMirror
      ? is16Bit
        ? assets.fighters[p2FighterId].bigPortraitAlt16Url
        : assets.fighters[p2FighterId].bigPortraitAlt32Url
      : is16Bit
        ? assets.fighters[p2FighterId].bigPortrait16Url
        : assets.fighters[p2FighterId].bigPortrait32Url
    : null;

  const kwidPreviewUrl = is16Bit ? assets.kwidUrls16[0] : assets.kwidUrls32[0];

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col bg-[#04060d] select-none">
      {/* CRT Scanline Layer */}
      <div
        className={`pointer-events-none absolute inset-0 z-30 ${
          is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
        }`}
      />

      {/* DEDICATED TOP UTILITY BAR (52px) — Large touch-friendly 32-bit arcade buttons, ZERO overlap with marquee */}
      <div className="relative z-40 h-[52px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            sound.unlock();
            sound.menuBack();
            onBack();
          }}
          className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-white hover:border-amber-300 hover:text-amber-300 font-arcade text-[11px] cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft size={18} />
          <span>VOLTAR</span>
        </button>

        <div className="flex items-center gap-3">
          {isOnline ? (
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
          ) : (
            <div className="font-arcade text-[10px] tracking-wider text-slate-300 arcade-text-shadow-sm">
              MODO:{' '}
              <span className={is16Bit ? 'text-yellow-300' : 'text-sky-300'}>
                {is16Bit ? '16-BIT' : '32-BIT'}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
            className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[10px] cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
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
            className={`flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn cursor-pointer ${
              touchControlsEnabled
                ? 'bg-[#0b2748] border-sky-400 text-sky-300'
                : 'bg-[#0d162c] border-[#64748b] text-slate-200 hover:border-amber-300 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={20} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-slate-100 hover:border-amber-300 hover:text-amber-300 cursor-pointer"
          >
            {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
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
      <div className="relative z-30 h-[26px] shrink-0 bg-[#090d1b] border-b-2 border-slate-700 flex items-center justify-between px-5">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 bg-[#00AAFF] border border-white" />
          <span className="font-arcade text-[11px] tracking-wider text-[#38bdf8] arcade-text-shadow-sm">
            {p1Locked ? '1P PRONTO!' : '1P SELECT'}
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
                  background: is16Bit
                    ? 'linear-gradient(128deg, #002060 0%, #003898 50%, #0088ee 100%)'
                    : 'linear-gradient(128deg, #00184a 0%, #003388 32%, #0077dd 70%, #00AAFF 100%)',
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

              {/* BIG PORTRAIT P1 (16-BIT ~130px or 32-BIT ~240px pixel grid, scaleX = 1 looking RIGHT) */}
              <div
                key={`p1-portrait-${p1Config.id}-${graphicMode}`}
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
              <div className="absolute left-[224px] bottom-[96px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p1Config.id}
                  facing={1}
                  confirmed={p1Locked}
                  is16Bit={is16Bit}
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
              <div className="absolute left-0 right-[195px] bottom-0 z-10 px-5 pb-3.5 pt-5 bg-gradient-to-t from-[#020612] via-[#030b20]/90 to-transparent">
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 bg-[#0099FF] text-black font-arcade text-[8px] border border-white">
                    1P
                  </span>
                  <span className="font-arcade text-[9px] uppercase tracking-wider text-sky-200 arcade-text-shadow-sm">
                    {p1Config.archetype}
                  </span>
                  {p1Locked && (
                    <span className="ml-auto px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white">
                      PRONTO!
                    </span>
                  )}
                </div>

                <div
                  className="font-arcade text-[24px] leading-none text-white italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #002266, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000',
                  }}
                >
                  {p1Config.name}
                </div>

                <div className="mt-2 font-arcade text-[8px] text-sky-100 truncate arcade-text-shadow-sm">
                  <span className="text-cyan-300">ESP:</span> {p1Config.special1.name}
                  <span className="mx-1.5 text-slate-500">|</span>
                  <span className="text-amber-300">SUPER:</span> {p1Config.special2.name}
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  {isOnlineGuest ? (
                    <span className="font-arcade text-[9px] text-sky-300 arcade-text-shadow-sm">
                      {p1Locked ? '1P (HOST) PRONTO!' : '1P (HOST) ESCOLHENDO...'}
                    </span>
                  ) : !p1Locked ? (
                    <button
                      type="button"
                      onClick={confirmP1}
                      className="px-4 py-2 pixel-arcade-btn bg-[#0099FF] hover:bg-[#38bdf8] text-black font-arcade text-[10px] border-white cursor-pointer whitespace-nowrap"
                    >
                      CONFIRMAR 1P (G)
                    </button>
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
                <div
                  className={`w-24 h-24 border-2 bg-[#090d1c] flex items-center justify-center mb-4 shadow-[4px_4px_0_#000] ${
                    p1Slot >= 12 ? 'border-amber-400' : 'border-slate-600'
                  }`}
                >
                  <Lock
                    size={34}
                    className={
                      p1Slot >= 12 ? 'text-amber-300' : 'text-slate-500'
                    }
                  />
                </div>
                <div
                  className={`font-arcade text-[26px] tracking-widest arcade-text-shadow-sm ${
                    p1Slot >= 12 ? 'text-amber-300' : 'text-slate-500'
                  }`}
                >
                  ???
                </div>
                <div
                  className={`mt-2 font-arcade text-[9px] tracking-wider ${
                    p1Slot >= 12 ? 'text-purple-300' : 'text-slate-400'
                  }`}
                >
                  {p1Slot >= 12 ? 'LUTADOR SECRETO' : 'SLOT BLOQUEADO'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= RIGHT SIDE: 2P / CPU / KWID RED PANEL ================= */}
        <div className="relative w-1/2 h-full overflow-hidden border-l border-slate-900">
          {isBonus1P ? (
            /* BONUS 1P: AUTOMATIC KWID BRANCO PANEL (FACING LEFT!) */
            <>
              <div
                className="absolute inset-0"
                style={{
                  background: is16Bit
                    ? 'linear-gradient(232deg, #4a0000 0%, #880000 50%, #e02020 100%)'
                    : 'linear-gradient(232deg, #3c0000 0%, #770000 32%, #cc1515 70%, #FF3333 100%)',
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
              <div className="absolute right-0 left-[195px] bottom-0 z-10 px-5 pb-3.5 pt-5 text-right bg-gradient-to-t from-[#120204] via-[#240407]/90 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  <span className="font-arcade text-[9px] text-amber-200 arcade-text-shadow-sm">
                    300 HP · 40S
                  </span>
                  <span className="px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white">
                    ALVO BONUS
                  </span>
                </div>

                <div
                  className="font-arcade text-[23px] leading-none text-amber-300 italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #550000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000',
                  }}
                >
                  KWID BRANCO
                </div>

                <div className="mt-2 font-arcade text-[8px] text-red-100 tracking-wide arcade-text-shadow-sm">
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
                  background: is16Bit
                    ? 'linear-gradient(232deg, #4a0000 0%, #880000 50%, #e02020 100%)'
                    : 'linear-gradient(232deg, #3c0000 0%, #770000 32%, #cc1515 70%, #FF3333 100%)',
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
                key={`p2-portrait-${p2Config.id}-${graphicMode}`}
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
              <div className="absolute right-[224px] bottom-[96px] z-10 pointer-events-none">
                <MiniFighterStage
                  assets={assets}
                  fighterId={p2Config.id}
                  facing={-1}
                  confirmed={p2Locked}
                  is16Bit={is16Bit}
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
              <div className="absolute right-0 left-[195px] bottom-0 z-10 px-5 pb-3.5 pt-5 text-right bg-gradient-to-t from-[#120204] via-[#220408]/90 to-transparent">
                <div className="flex items-center justify-end gap-2 mb-1">
                  {p2Locked && (
                    <span className="mr-auto px-2 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white">
                      PRONTO!
                    </span>
                  )}
                  <span className="font-arcade text-[9px] uppercase tracking-wider text-red-200 arcade-text-shadow-sm">
                    {p2Config.archetype}
                  </span>
                  <span className="px-2 py-0.5 bg-[#FF2222] text-white font-arcade text-[8px] border border-white">
                    {isArcadeCpu ? 'CPU' : '2P'}
                  </span>
                </div>

                <div
                  className="font-arcade text-[24px] leading-none text-amber-200 italic tracking-tight"
                  style={{
                    textShadow:
                      '4px 4px 0 #5c0000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000',
                  }}
                >
                  {p2Config.name}
                </div>

                <div className="mt-2 font-arcade text-[8px] text-red-100 truncate arcade-text-shadow-sm">
                  <span className="text-amber-300">ESP:</span> {p2Config.special1.name}
                  <span className="mx-1.5 text-slate-500">|</span>
                  <span className="text-orange-300">SUPER:</span> {p2Config.special2.name}
                </div>

                {isTwoPlayer && (
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {isOnlineHost ? (
                      <span className="font-arcade text-[9px] text-red-300 arcade-text-shadow-sm">
                        {p2Locked ? '2P PRONTO!' : '2P ESCOLHENDO...'}
                      </span>
                    ) : !p2Locked ? (
                      <button
                        type="button"
                        onClick={confirmP2}
                        className="px-4 py-2 pixel-arcade-btn bg-[#FF2222] hover:bg-[#ff4d4d] text-white font-arcade text-[10px] border-white cursor-pointer whitespace-nowrap"
                      >
                        {isOnlineGuest ? 'CONFIRMAR 2P' : 'CONFIRMAR 2P (NUM 1)'}
                      </button>
                    ) : (
                      !p1Locked && (
                        <button
                          type="button"
                          onClick={cancelP2}
                          className="px-3.5 py-1.5 pixel-arcade-btn bg-[#090d1c] hover:bg-slate-800 text-red-200 font-arcade text-[9px] border-red-400 cursor-pointer whitespace-nowrap"
                        >
                          {isOnlineGuest ? 'TROCAR 2P' : 'TROCAR 2P (NUM 2)'}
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
                <div
                  className={`w-24 h-24 border-2 bg-[#090d1c] flex items-center justify-center mb-4 shadow-[4px_4px_0_#000] ${
                    p2Slot >= 12 ? 'border-amber-400' : 'border-slate-600'
                  }`}
                >
                  {isArcadeCpu && !cpuSelecting ? (
                    <span className="font-arcade text-[16px] text-red-500 animate-arcade-blink">
                      CPU
                    </span>
                  ) : (
                    <Lock
                      size={34}
                      className={
                        p2Slot >= 12 ? 'text-amber-300' : 'text-slate-500'
                      }
                    />
                  )}
                </div>
                <div
                  className={`font-arcade text-[26px] tracking-widest arcade-text-shadow-sm ${
                    p2Slot >= 12 ? 'text-amber-300' : 'text-slate-500'
                  }`}
                >
                  ???
                </div>
                <div
                  className={`mt-2 font-arcade text-[9px] tracking-wider ${
                    p2Slot >= 12 ? 'text-purple-300' : 'text-slate-400'
                  }`}
                >
                  {isArcadeCpu
                    ? cpuSelecting
                      ? 'SELECIONANDO...'
                      : 'AGUARDANDO 1P'
                    : p2Slot >= 12
                      ? 'LUTADOR SECRETO'
                      : 'SLOT BLOQUEADO'}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ================= CENTER OVERLAPPING 4x3 (+ SECRET ROW 3) ROSTER GRID ================= */}
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center">
          {/* VS Badge / Secret Unlocked Notification above grid */}
          <div className="mb-2 flex flex-col items-center">
            {secretBannerVisible ? (
              <div className="px-3 py-1 bg-[#2a0c4a] border-2 border-amber-300 font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm shadow-[3px_3px_0_#000]">
                ★ LINHA SECRETA DESBLOQUEADA! ★
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <div className="h-[3px] w-14 bg-[#0099FF]" />
                <span
                  className="font-arcade text-[17px] text-amber-300 italic tracking-widest"
                  style={{
                    textShadow: '3px 3px 0 #000, -1px -1px 0 #000',
                  }}
                >
                  VS
                </span>
                <div className="h-[3px] w-14 bg-[#FF2222]" />
              </div>
            )}
          </div>

          {/* Grid Frame (4x3 base -> expands dynamically to 4x4 when secret unlocked) */}
          <div className="relative pointer-events-auto p-2 bg-[#070a14] border-2 border-slate-400 shadow-[0_10px_0_#000]">
            {/* Golden / Purple Secret Unlock Flash Overlay */}
            {secretFlashKey > 0 && (
              <div
                key={`secret-flash-${secretFlashKey}`}
                className="pointer-events-none absolute inset-0 z-30 animate-secret-flash"
                style={{
                  background:
                    'linear-gradient(135deg, rgba(250,204,21,0.92) 0%, rgba(168,85,247,0.88) 100%)',
                }}
              />
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {visibleSlots.map((slotFighterId, idx) => {
                const isSecretRowSlot = idx >= 12;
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
                      fighterCfg
                        ? fighterCfg.name
                        : isSecretRowSlot
                          ? `Slot secreto ${idx - 11}`
                          : `Slot bloqueado ${idx + 1}`
                    }
                    className={`relative w-[84px] h-[84px] overflow-hidden flex items-center justify-center cursor-pointer transition-transform duration-100 ${
                      isSecretRowSlot ? 'animate-secret-reveal' : ''
                    } ${
                      slotFighterId
                        ? 'bg-[#12192e]'
                        : isSecretRowSlot
                          ? 'bg-gradient-to-b from-[#2e104d] via-[#1c0a33] to-[#0f061c]'
                          : 'bg-[#111520]'
                    } ${
                      isDenied
                        ? 'scale-95 ring-2 ring-red-500'
                        : isP1Here || isP2Here
                          ? 'scale-[1.04] z-10'
                          : 'hover:brightness-115'
                    }`}
                  >
                    {/* Base inner metallic/secret frame */}
                    <div
                      className={`pointer-events-none absolute inset-0 border-2 ${
                        isSecretRowSlot
                          ? 'border-amber-400/90 shadow-[inset_0_0_12px_rgba(192,132,252,0.55)]'
                          : slotFighterId
                            ? 'border-slate-500'
                            : 'border-slate-700'
                      }`}
                    />

                    {/* Slot Content: Fighter Thumbnail OR Classic '?' / Secret '?' */}
                    {thumbUrl && fighterCfg ? (
                      <>
                        <img
                          src={thumbUrl}
                          alt={fighterCfg.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain object-bottom pixelated p-0.5"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/90 py-1 px-1 text-center border-t border-slate-700">
                          <span className="font-arcade text-[7px] text-white tracking-tight block leading-none">
                            {fighterCfg.shortName}
                          </span>
                        </div>
                      </>
                    ) : isSecretRowSlot ? (
                      <div className="relative w-full h-full flex flex-col items-center justify-center">
                        <span
                          className={`font-arcade text-[26px] leading-none select-none ${
                            isDenied ? 'text-red-400' : 'text-amber-300'
                          }`}
                          style={{
                            textShadow:
                              '2px 2px 0 #000, 0 0 10px rgba(192,132,252,0.85)',
                          }}
                        >
                          ?
                        </span>
                        <span className="mt-1.5 px-1 py-0.5 bg-[#3b0764] border border-amber-300/80 font-arcade text-[6px] text-amber-200 tracking-wider leading-none">
                          SECRETO
                        </span>
                      </div>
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

                    {/* 1P Corner Tag */}
                    {isP1Here && (
                      <span className="pointer-events-none absolute top-0 left-0 z-20 px-1.5 py-0.5 bg-[#0099FF] text-black font-arcade text-[7px] leading-none shadow-[1px_1px_0_#000]">
                        1P
                      </span>
                    )}

                    {/* 2P / CPU Corner Tag */}
                    {isP2Here && (
                      <span className="pointer-events-none absolute top-0 right-0 z-20 px-1.5 py-0.5 bg-[#FF2222] text-white font-arcade text-[7px] leading-none shadow-[-1px_1px_0_#000]">
                        {isArcadeCpu ? 'CPU' : '2P'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* INVISIBLE SECRET HOTSPOT DIRECTLY BELOW LAST ROW (5 clicks/taps reveals Row 3!) */}
          {!secretUnlocked && (
            <button
              type="button"
              onClick={handleSecretHotspotTap}
              tabIndex={-1}
              aria-hidden="true"
              className="pointer-events-auto w-[356px] h-[34px] bg-transparent border-0 outline-none cursor-default"
            />
          )}

          {/* Compact Retro Bitmap Controls Legend Under Grid */}
          <div
            className={`${
              secretUnlocked ? 'mt-2.5' : 'mt-0.5'
            } px-3.5 py-1.5 bg-[#070b18] border-2 border-slate-500 font-arcade text-[8px] text-slate-100 tracking-wide text-center shadow-[3px_3px_0_#000]`}
          >
            {isOnline
              ? isOnlineHost
                ? 'VOCE E 1P (AZUL) · WASD/SETAS OU D-PAD · CONFIRME PARA LUTAR'
                : 'VOCE E 2P (VERMELHO) · WASD/SETAS OU D-PAD · CONFIRME PARA LUTAR'
              : isTwoPlayer
                ? '1P: WASD+G (H VOLTAR) · 2P: SETAS+NUM1 (NUM2 CANCELAR)'
                : 'WASD/SETAS MOVER · G/ENTER CONFIRMAR · H/ESC VOLTAR'}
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

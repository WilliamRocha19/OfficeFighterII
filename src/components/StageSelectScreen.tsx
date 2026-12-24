import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FfaNetworkManager } from '../game/networkManager';
import { BackCornerButton, TopCornerControls } from './TopCornerControls';
import {
  getFighterConfig,
  getStageConfig,
  hasNativeAltPalette,
  pickRandomStageId,
  PLAYABLE_STAGE_IDS,
  resolveMatchPalettes,
  STAGES_LIST,
} from '../game/roster';
import { sound } from '../game/sound';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  FFA_KO_TARGET,
  FfaRosterSlot,
  FighterId,
  FighterPalette,
  GameAssets,
  GameMode,
  OnlineRole,
  OnlineSubMode,
  StageId,
  VirtualUiAction,
  VirtualUiInputHandler,
} from '../game/types';
import { OnlineSelectSession } from './SelectScreen';

export interface FfaOnlineStageSession {
  role: OnlineRole;
  net: FfaNetworkManager;
  mySlotId: number;
  totalPlayers: number;
  humanSlots: number[];
  humanPicks: Record<number, FighterId>;
  humanPalettes: Record<number, FighterPalette>;
  pingMs: number | null;
  onResolvedStart: (
    stageId: StageId,
    roster: FfaRosterSlot[],
    totalPlayers: number
  ) => void;
  onHostBackToSelect?: () => void;
  onGuestBackToSelect?: () => void;
}

const FFA_CPU_POOL: FighterId[] = ['will', 'gabriel', 'caio', 'paulo', 'edgar', 'vini', 'miguel'];

function buildFfaOnlineRoster(
  totalPlayers: number,
  humanSlots: number[],
  humanPicks: Record<number, FighterId>,
  humanPalettes: Record<number, FighterPalette>
): FfaRosterSlot[] {
  const humanSet = new Set(humanSlots);
  const usedVariants = new Map<FighterId, Set<number>>();
  const claimVariant = (id: FighterId, preferred?: number): number => {
    let taken = usedVariants.get(id);
    if (!taken) {
      taken = new Set<number>();
      usedVariants.set(id, taken);
    }
    if (preferred !== undefined) {
      if (!taken.has(preferred)) {
        taken.add(preferred);
        return preferred;
      }
      const alt = preferred === 1 ? 0 : 1;
      if (!taken.has(alt)) {
        taken.add(alt);
        return alt;
      }
    }
    let v = 0;
    while (taken.has(v)) v++;
    taken.add(v);
    return v;
  };

  // Pre-assign fighter IDs and reserve human palettes first so CPUs never steal a human's chosen costume
  const assignedIds: FighterId[] = [];
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    const isHuman = humanSet.has(slotId);
    const fighterId: FighterId = isHuman
      ? (humanPicks[slotId] ?? 'will')
      : (FFA_CPU_POOL[Math.floor(Math.random() * FFA_CPU_POOL.length)] ?? 'will');
    assignedIds.push(fighterId);
  }

  const slotVariants = new Map<number, number>();
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    if (!humanSet.has(slotId)) continue;
    const fighterId = assignedIds[slotId - 1];
    const preferred = hasNativeAltPalette(fighterId)
      ? (humanPalettes[slotId] ?? 'p1') === 'p2'
        ? 1
        : 0
      : undefined;
    slotVariants.set(slotId, claimVariant(fighterId, preferred));
  }
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    if (humanSet.has(slotId)) continue;
    const fighterId = assignedIds[slotId - 1];
    slotVariants.set(slotId, claimVariant(fighterId));
  }

  const roster: FfaRosterSlot[] = [];
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    const isHuman = humanSet.has(slotId);
    const fighterId = assignedIds[slotId - 1];
    const colorVariant = slotVariants.get(slotId) ?? 0;
    roster.push({
      slotId,
      fighterId,
      colorVariant,
      palette: colorVariant === 1 ? 'p2' : 'p1',
      isHuman,
      label: isHuman ? `P${slotId}` : 'CPU',
    });
  }
  return roster;
}

interface StageSelectScreenProps {
  mode: GameMode;
  p1Fighter: FighterId;
  p2Fighter: FighterId | null;
  p1Palette?: FighterPalette;
  p2Palette?: FighterPalette;
  assets: GameAssets;
  cpuDifficulty: CpuDifficulty;
  onConfirmStage: (
    stageId: StageId,
    p1Palette?: FighterPalette,
    p2Palette?: FighterPalette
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
  ffaOnlineSession?: FfaOnlineStageSession | null;
  isOverlayOpen?: boolean;
  ffaPlayerCount?: number;
}

export const StageSelectScreen: React.FC<StageSelectScreenProps> = ({
  mode,
  p1Fighter,
  p2Fighter,
  p1Palette = 'p1',
  p2Palette = 'p1',
  assets,
  cpuDifficulty,
  onConfirmStage,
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
  isOverlayOpen = false,
  ffaPlayerCount = 4,
}) => {
  const isFfaOnline = mode === 'FFA_ONLINE' && Boolean(ffaOnlineSession);
  const isFfaHost = isFfaOnline && ffaOnlineSession?.role === 'host';
  const isFfaGuest = isFfaOnline && ffaOnlineSession?.role === 'guest';

  const isOnline = !isFfaOnline && Boolean(onlineSession);
  const isOnlineHost = !isFfaOnline && onlineSession?.role === 'host';
  const isOnlineGuest = !isFfaOnline && onlineSession?.role === 'guest';
  const isFfaOffline = !isOnline && !isFfaOnline && mode === 'FFA_OFFLINE';
  const isAnyFfa = isFfaOffline || isFfaOnline;
  const isAnyOnline = isOnline || isFfaOnline;
  const isAnyGuest = isOnlineGuest || isFfaGuest;
  const canControl = !isAnyGuest;
  const cpuDiffLabel = CPU_DIFFICULTY_LABELS[cpuDifficulty];

  const [cursor, setCursor] = useState<number>(0);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [isRouletting, setIsRouletting] = useState<boolean>(false);
  const [rouletteStageId, setRouletteStageId] = useState<StageId>('escritorio');
  const [flashKey, setFlashKey] = useState<number>(0);
  const [idleCycleIdx, setIdleCycleIdx] = useState<number>(0);

  const launchingRef = useRef<boolean>(false);
  const timersRef = useRef<number[]>([]);

  const arenaUrls = assets.arenaUrls32;
  const selectedOption = STAGES_LIST[cursor] ?? STAGES_LIST[0];

  const clearPendingTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearPendingTimers();
    };
  }, [clearPendingTimers]);

  // Subtle backdrop preview cycle while hovering ALEATORIO (before locking)
  useEffect(() => {
    if (!selectedOption.isRandom || isRouletting || isLocked) return;
    const id = window.setInterval(() => {
      setIdleCycleIdx((i) => (i + 1) % PLAYABLE_STAGE_IDS.length);
    }, 680);
    return () => window.clearInterval(id);
  }, [isLocked, isRouletting, selectedOption.isRandom]);

  // ONLINE HOST (1v1 & FFA): Broadcast highlighted stage cursor in real time
  useEffect(() => {
    if (isRouletting) return;
    if (isOnlineHost && onlineSession) {
      onlineSession.net.send({
        type: 'stage_select_state',
        cursor,
        isRouletting: false,
      });
    } else if (isFfaHost && ffaOnlineSession) {
      ffaOnlineSession.net.broadcast({
        type: 'ffa_stage_state',
        cursor,
        isRouletting: false,
      });
    }
  }, [cursor, ffaOnlineSession, isFfaHost, isOnlineHost, isRouletting, onlineSession]);

  // ONLINE GUEST (1v1): Listen to Host cursor updates, roulette steps, and start_match
  useEffect(() => {
    if (!isOnlineGuest || !onlineSession) return;
    const off = onlineSession.net.onPacket((pkt) => {
      if (pkt.type === 'stage_select_state') {
        setCursor((prev) => {
          if (prev !== pkt.cursor) sound.menuMove();
          return Math.max(0, Math.min(STAGES_LIST.length - 1, pkt.cursor));
        });
        setIsRouletting(Boolean(pkt.isRouletting));
        if (pkt.previewStageId) {
          setRouletteStageId(pkt.previewStageId);
          if (pkt.isRouletting) sound.menuMove();
        }
      } else if (pkt.type === 'start_match') {
        if (launchingRef.current) return;
        launchingRef.current = true;
        const finalStage: StageId = pkt.stageId ?? 'escritorio';
        const stageIdx = STAGES_LIST.findIndex((s) => s.id === finalStage);
        if (stageIdx >= 0) setCursor(stageIdx);
        setRouletteStageId(finalStage);
        setIsRouletting(false);
        setIsLocked(true);
        setFlashKey((k) => k + 1);
        sound.selectConfirm();
        onConfirmStage(finalStage, pkt.p1Palette, pkt.p2Palette);
      }
    });
    return off;
  }, [isOnlineGuest, onConfirmStage, onlineSession]);

  // FFA ONLINE GUEST: Listen to Host stage preview, back-to-select, and ffa_start
  useEffect(() => {
    if (!isFfaGuest || !ffaOnlineSession) return;
    const off = ffaOnlineSession.net.onPacket((pkt) => {
      if (pkt.type === 'ffa_stage_state') {
        setCursor((prev) => {
          if (prev !== pkt.cursor) sound.menuMove();
          return Math.max(0, Math.min(STAGES_LIST.length - 1, pkt.cursor));
        });
        setIsRouletting(Boolean(pkt.isRouletting));
        if (pkt.previewStageId) {
          setRouletteStageId(pkt.previewStageId);
          if (pkt.isRouletting) sound.menuMove();
        }
      } else if (pkt.type === 'ffa_go_select') {
        sound.menuBack();
        ffaOnlineSession.onGuestBackToSelect?.();
      } else if (pkt.type === 'ffa_start') {
        if (launchingRef.current) return;
        launchingRef.current = true;
        const finalStage: StageId = pkt.stageId ?? 'escritorio';
        const stageIdx = STAGES_LIST.findIndex((s) => s.id === finalStage);
        if (stageIdx >= 0) setCursor(stageIdx);
        setRouletteStageId(finalStage);
        setIsRouletting(false);
        setIsLocked(true);
        setFlashKey((k) => k + 1);
        sound.selectConfirm();
        ffaOnlineSession.onResolvedStart(
          finalStage,
          pkt.roster,
          pkt.totalPlayers
        );
        onConfirmStage(finalStage);
      }
    });
    return off;
  }, [ffaOnlineSession, isFfaGuest, onConfirmStage]);

  const finishLaunch = useCallback(
    (resolvedStageId: StageId) => {
      setRouletteStageId(resolvedStageId);
      setIsRouletting(false);
      setIsLocked(true);
      setFlashKey((k) => k + 1);
      sound.selectConfirm();

      const t = window.setTimeout(() => {
        if (isFfaHost && ffaOnlineSession) {
          const activeHumans = [...ffaOnlineSession.net.humanSlots];
          const roster = buildFfaOnlineRoster(
            ffaOnlineSession.totalPlayers,
            activeHumans,
            ffaOnlineSession.humanPicks,
            ffaOnlineSession.humanPalettes
          );
          ffaOnlineSession.net.broadcast({
            type: 'ffa_start',
            stageId: resolvedStageId,
            roster,
            cpuDifficulty,
            totalPlayers: ffaOnlineSession.totalPlayers,
          });
          ffaOnlineSession.onResolvedStart(
            resolvedStageId,
            roster,
            ffaOnlineSession.totalPlayers
          );
        } else if (isOnlineHost && onlineSession) {
          const subMode: OnlineSubMode =
            mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
          onlineSession.net.send({
            type: 'start_match',
            mode: subMode,
            p1FighterId: p1Fighter,
            p2FighterId: p2Fighter ?? 'paulo',
            p1Palette,
            p2Palette,
            stageId: resolvedStageId,
          });
        }
        onConfirmStage(resolvedStageId);
      }, 420);
      timersRef.current.push(t);
    },
    [
      cpuDifficulty,
      ffaOnlineSession,
      isFfaHost,
      isOnlineHost,
      mode,
      onConfirmStage,
      onlineSession,
      p1Fighter,
      p1Palette,
      p2Fighter,
      p2Palette,
    ]
  );

  const handleConfirm = useCallback(
    (targetIdx?: number) => {
      if (!canControl || launchingRef.current) return;
      sound.unlock();
      const idx = targetIdx !== undefined ? targetIdx : cursor;
      const option = STAGES_LIST[idx] ?? STAGES_LIST[0];

      launchingRef.current = true;
      setCursor(idx);

      if (option.isRandom) {
        const finalStage = pickRandomStageId();
        setIsRouletting(true);
        const steps: StageId[] = [
          'escritorio',
          'torii_dia',
          'torii_noite',
          'estacionamento',
          'quinto',
          'colaboration',
          'escritorio',
          finalStage,
        ];
        steps.forEach((stageStep, stepIdx) => {
          const t = window.setTimeout(() => {
            setRouletteStageId(stageStep);
            if (isFfaHost && ffaOnlineSession) {
              ffaOnlineSession.net.broadcast({
                type: 'ffa_stage_state',
                cursor: idx,
                isRouletting: stepIdx < steps.length - 1,
                previewStageId: stageStep,
              });
            } else if (isOnlineHost && onlineSession) {
              onlineSession.net.send({
                type: 'stage_select_state',
                cursor: idx,
                isRouletting: stepIdx < steps.length - 1,
                previewStageId: stageStep,
              });
            }
            if (stepIdx < steps.length - 1) {
              sound.menuMove();
            } else {
              finishLaunch(finalStage);
            }
          }, stepIdx * 75);
          timersRef.current.push(t);
        });
      } else {
        finishLaunch(option.id as StageId);
      }
    },
    [
      canControl,
      cursor,
      ffaOnlineSession,
      finishLaunch,
      isFfaHost,
      isOnlineHost,
      onlineSession,
    ]
  );

  const moveCursor = useCallback(
    (delta: number) => {
      if (!canControl || launchingRef.current) return;
      sound.unlock();
      sound.menuMove();
      setCursor((prev) => (prev + delta + STAGES_LIST.length) % STAGES_LIST.length);
    },
    [canControl]
  );

  // Clean vertical navigation across the centered 4+3 grid (Row 1: 0..3, Row 2: 4..6)
  const moveCursorVertical = useCallback(
    (dir: -1 | 1) => {
      if (!canControl || launchingRef.current) return;
      sound.unlock();
      sound.menuMove();
      setCursor((prev) => {
        if (STAGES_LIST.length === 7) {
          const row0ToRow1 = [4, 4, 5, 6];
          const row1ToRow0 = [0, 2, 3];
          if (dir === 1) {
            return prev < 4 ? row0ToRow1[prev] : row1ToRow0[prev - 4];
          }
          return prev < 4 ? row0ToRow1[prev] : row1ToRow0[prev - 4];
        }
        return (prev + dir * 3 + STAGES_LIST.length) % STAGES_LIST.length;
      });
    },
    [canControl]
  );

  const handleBackAction = useCallback(() => {
    if (launchingRef.current) return;
    sound.unlock();
    sound.menuBack();
    if (isFfaHost && ffaOnlineSession) {
      ffaOnlineSession.net.broadcast({
        type: 'ffa_go_select',
        totalPlayers: ffaOnlineSession.totalPlayers,
        humanSlots: [...ffaOnlineSession.net.humanSlots],
        cpuDifficulty,
      });
      ffaOnlineSession.onHostBackToSelect?.();
      onBack();
      return;
    }
    if (isOnlineHost && onlineSession) {
      const subMode: OnlineSubMode = mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
      onlineSession.net.send({ type: 'go_select', mode: subMode });
    }
    onBack();
  }, [
    cpuDifficulty,
    ffaOnlineSession,
    isFfaHost,
    isOnlineHost,
    mode,
    onBack,
    onlineSession,
  ]);

  // Keyboard navigation (suspended while Controles overlay is open)
  useEffect(() => {
    if (isOverlayOpen) return;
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

      if (e.code === 'Escape' || e.code === 'KeyH') {
        if (canControl) handleBackAction();
        return;
      }

      if (!canControl || launchingRef.current) return;

      if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        moveCursor(-1);
      } else if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        moveCursor(1);
      } else if (e.code === 'KeyW' || e.code === 'ArrowUp') {
        moveCursorVertical(-1);
      } else if (e.code === 'KeyS' || e.code === 'ArrowDown') {
        moveCursorVertical(1);
      } else if (
        e.code === 'KeyG' ||
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'Numpad1'
      ) {
        handleConfirm();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canControl,
    handleBackAction,
    handleConfirm,
    isOverlayOpen,
    moveCursor,
    moveCursorVertical,
  ]);

  // DuckStation virtual controller navigation (works seamlessly in mobile vertical!)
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
        if (canControl) handleBackAction();
        return;
      }

      if (!canControl) return;

      if (action === 'left') {
        moveCursor(-1);
      } else if (action === 'right') {
        moveCursor(1);
      } else if (action === 'up') {
        moveCursorVertical(-1);
      } else if (action === 'down') {
        moveCursorVertical(1);
      } else if (
        action === 'punch' ||
        action === 'heavy' ||
        action === 'special' ||
        action === 'start'
      ) {
        handleConfirm();
      }
    };

    virtualInputRef.current = handler;
    return () => {
      if (virtualInputRef.current === handler) {
        virtualInputRef.current = null;
      }
    };
  }, [
    canControl,
    handleBackAction,
    handleConfirm,
    isOverlayOpen,
    moveCursor,
    moveCursorVertical,
    virtualInputRef,
  ]);

  const handleCardClick = (idx: number) => {
    if (!canControl || launchingRef.current) return;
    sound.unlock();
    if (cursor === idx) {
      handleConfirm(idx);
    } else {
      sound.menuMove();
      setCursor(idx);
    }
  };

  // Determine active preview image & labels
  const showingRandomIdle = selectedOption.isRandom && !isRouletting && !isLocked;
  const activeStageIdForImage: StageId =
    isRouletting || isLocked
      ? rouletteStageId
      : selectedOption.isRandom
        ? PLAYABLE_STAGE_IDS[idleCycleIdx] ?? 'escritorio'
        : (selectedOption.id as StageId);

  const activePreviewUrl = arenaUrls[activeStageIdForImage];
  const activeMeta =
    isRouletting || isLocked
      ? getStageConfig(rouletteStageId)
      : selectedOption;

  const p1Cfg = getFighterConfig(p1Fighter);
  const p2Id: FighterId = p2Fighter ?? (p1Fighter === 'will' ? 'paulo' : 'will');
  const p2Cfg = getFighterConfig(p2Id);
  const { p1Alt: p1ChipAlt, p2Alt: p2ChipAlt } = resolveMatchPalettes(
    p1Fighter,
    isAnyFfa ? null : p2Id,
    p1Palette,
    p2Palette
  );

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

  const ffaDisplayCount = ffaOnlineSession?.totalPlayers ?? ffaPlayerCount;
  const ffaHumanCount = ffaOnlineSession?.humanSlots.length ?? 1;
  const ffaCpuCount = Math.max(0, ffaDisplayCount - ffaHumanCount);

  const modeTag = isFfaOnline
    ? `FREE-FOR-ALL ONLINE · ${ffaDisplayCount}P · CPU ${cpuDiffLabel}`
    : isOnline
      ? 'PVP ONLINE · LUTA'
      : isFfaOffline
        ? `FREE-FOR-ALL · ${ffaPlayerCount} JOGADORES · CPU ${cpuDiffLabel}`
        : mode === 'ARCADE_CPU'
          ? `1P VS CPU • ${cpuDiffLabel}`
          : 'PVP LOCAL · 1P VS 2P';

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col bg-[#050814] select-none">
      {/* Subtle Background Echo of Currently Previewed Stage */}
      <img
        src={activePreviewUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover pixelated opacity-20"
      />
      <div className="pointer-events-none absolute inset-0 bg-[#050814]/82" />

      {/* LARGE 92x92 TOP-LEFT VOLTAR & TOP-RIGHT VERTICAL UTILITY STACK */}
      <BackCornerButton
        onClick={handleBackAction}
        label={isAnyGuest ? 'SAIR' : 'VOLTAR'}
      />
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* TOP STATUS STRIP (40px) */}
      <div className="relative z-40 h-[40px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-[116px] flex items-center justify-center">
        <div className="flex items-center gap-3">
          {isAnyOnline ? (
            <>
              <span
                className={`font-arcade text-[10px] arcade-text-shadow-sm ${
                  !isAnyGuest ? 'text-sky-300' : 'text-amber-300'
                }`}
              >
                {!isAnyGuest
                  ? 'ONLINE · VOCE (HOST) ESCOLHE A ARENA'
                  : 'ONLINE · HOST ESCOLHENDO ARENA...'}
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
            <div className="font-arcade text-[10px] tracking-wider text-slate-200 arcade-text-shadow-sm">
              {modeTag}
            </div>
          )}
        </div>
      </div>

      {/* MAIN CONTENT COLUMN (116px side clearance for 92x92 corner buttons) */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-between px-[116px] py-2.5">
        {/* ARCADE TITLE HEADER */}
        <div className="w-full max-w-[1040px] flex items-center justify-between">
          {/* P1 Selected Fighter Mini Chip */}
          <div className="flex items-center gap-2.5 bg-[#090d1c] border-[3px] border-sky-400 px-3 py-1.5 shadow-[4px_4px_0_#000]">
            <img
              src={
                p1ChipAlt
                  ? assets.fighters[p1Fighter].portraitAltUrl
                  : assets.fighters[p1Fighter].portraitUrl
              }
              alt={p1Cfg.name}
              referrerPolicy="no-referrer"
              className="w-10 h-10 object-contain pixelated bg-[#050814] border-2 border-slate-600"
            />
            <div>
              <div className="font-arcade text-[8px] text-sky-300">
                {isFfaOnline ? `P${ffaOnlineSession?.mySlotId ?? 1}` : '1P'}
              </div>
              <div className="font-arcade text-[10px] text-white arcade-text-shadow-sm">
                {p1Cfg.shortName}
              </div>
            </div>
          </div>

          {/* Center Title */}
          <div className="text-center">
            <h1 className="font-arcade text-[28px] leading-none text-yellow-300 arcade-text-shadow tracking-wider">
              SELECIONE A ARENA
            </h1>
            {isAnyGuest ? (
              <div className="mt-2 font-arcade text-[10px] text-amber-300 animate-arcade-blink arcade-text-shadow-sm">
                HOST ESCOLHENDO ARENA...
              </div>
            ) : (
              <div className="mt-2 font-arcade text-[9px] text-sky-200 arcade-text-shadow-sm">
                ESCOLHA O CENARIO DA BATALHA E CONFIRME
              </div>
            )}
          </div>

          {/* P2 / CPU / FFA Selected Chip */}
          {isAnyFfa ? (
            <div className="flex items-center gap-2.5 bg-[#090d1c] border-[3px] border-red-500 px-3.5 py-1.5 shadow-[4px_4px_0_#000]">
              <div className="text-right">
                <div className="font-arcade text-[8px] text-amber-300 tabular-nums">
                  {isFfaOnline
                    ? `FFA ONLINE · ${ffaHumanCount} HUM + ${ffaCpuCount} CPU`
                    : `FREE-FOR-ALL · ${ffaPlayerCount}P`}
                </div>
                <div className="font-arcade text-[10px] text-white arcade-text-shadow-sm tabular-nums">
                  META {FFA_KO_TARGET} K.O.s
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 flex-row-reverse bg-[#090d1c] border-[3px] border-red-500 px-3 py-1.5 shadow-[4px_4px_0_#000]">
              <img
                src={
                  p2ChipAlt
                    ? assets.fighters[p2Id].portraitAltUrl
                    : assets.fighters[p2Id].portraitUrl
                }
                alt={p2Cfg.name}
                referrerPolicy="no-referrer"
                className="w-10 h-10 object-contain pixelated -scale-x-100 bg-[#050814] border-2 border-slate-600"
              />
              <div className="text-right">
                <div className="font-arcade text-[8px] text-red-400">
                  {mode === 'ARCADE_CPU' ? `CPU • ${cpuDiffLabel}` : '2P'}
                </div>
                <div className="font-arcade text-[10px] text-white arcade-text-shadow-sm">
                  {p2Cfg.shortName}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* LARGE CENTERED STAGE PREVIEW FRAME */}
        <div className="relative w-[660px] h-[256px] border-4 border-amber-400 bg-[#070b18] shadow-[8px_8px_0_#000] overflow-hidden">
          <img
            src={activePreviewUrl}
            alt={activeMeta.name}
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover object-center pixelated transition-opacity duration-150 ${
              showingRandomIdle ? 'opacity-40' : 'opacity-100'
            } ${
              activeStageIdForImage === 'quinto' && !showingRandomIdle
                ? 'animate-stage-pan'
                : ''
            }`}
          />

          {/* Random "?" Overlay when hovering ALEATORIO */}
          {showingRandomIdle && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-10">
              <div className="w-[96px] h-[96px] bg-[#070b18]/90 border-4 border-yellow-300 shadow-[6px_6px_0_#000] flex items-center justify-center">
                <span className="font-arcade text-[48px] text-yellow-300 arcade-text-shadow">
                  ?
                </span>
              </div>
            </div>
          )}

          {/* Confirmation Flash */}
          {flashKey > 0 && (
            <div
              key={`stage-flash-${flashKey}`}
              className="pointer-events-none absolute inset-0 z-20 bg-white animate-sfa3-flash"
            />
          )}

          {/* Top-Left Roulette / Confirmed Tag */}
          {(isRouletting || isLocked) && (
            <div className="absolute top-3 left-3 z-20 px-3 py-1.5 bg-amber-400 border-2 border-white font-arcade text-[10px] text-black shadow-[4px_4px_0_#000]">
              {isRouletting ? 'SORTEANDO ARENA...' : 'ARENA CONFIRMADA!'}
            </div>
          )}

          {/* Discreet SCROLL Badge on Ultra-Panoramic Stage Preview */}
          {activeStageIdForImage === 'quinto' && !showingRandomIdle && (
            <div className="absolute top-3 right-3 z-20 px-2.5 py-1 bg-[#090d1c]/90 border-2 border-sky-300 font-arcade text-[9px] text-sky-300 shadow-[3px_3px_0_#000] tracking-wider">
              ◄ SCROLL ►
            </div>
          )}

          {/* Bottom High-Contrast Scrim with Stage Name, Location & Confirm CTA */}
          <div className="absolute inset-x-0 bottom-0 z-10 px-5 pt-8 pb-3 bg-gradient-to-t from-black via-black/88 to-transparent flex items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="font-arcade text-[19px] leading-tight text-yellow-300 arcade-text-shadow truncate">
                {activeMeta.name}
              </div>
              <div className="mt-1 font-arcade text-[9px] text-sky-200 arcade-text-shadow-sm tracking-wide">
                {activeMeta.location}
              </div>
            </div>

            {canControl ? (
              <button
                type="button"
                disabled={isLocked || isRouletting}
                onClick={() => handleConfirm()}
                className="shrink-0 pixel-arcade-btn pixel-btn-active border-white text-black px-5 py-2.5 font-arcade text-[11px] cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                ▶ LUTAR AQUI!
              </button>
            ) : (
              <div className="shrink-0 px-3.5 py-2 bg-[#090d1c] border-[3px] border-amber-400 font-arcade text-[9px] text-amber-300 shadow-[3px_3px_0_#000] whitespace-nowrap">
                HOST ESCOLHENDO...
              </div>
            )}
          </div>
        </div>

        {/* SYMMETRICAL CENTERED 4+3 STAGE THUMBNAIL GRID (7 CARDS) */}
        <div className="w-full max-w-[1040px] flex flex-col items-center gap-2.5">
          {[STAGES_LIST.slice(0, 4), STAGES_LIST.slice(4)].map((rowStages, rowIdx) => (
            <div
              key={rowIdx}
              className="w-full flex items-stretch justify-center gap-2.5"
            >
              {rowStages.map((stage, colIdx) => {
                const idx = rowIdx === 0 ? colIdx : 4 + colIdx;
                const active = cursor === idx;
                const thumbUrl = stage.isRandom
                  ? null
                  : arenaUrls[stage.id as StageId];
                const isScrollStage = stage.id === 'quinto';

                return (
                  <button
                    key={stage.id}
                    type="button"
                    disabled={!canControl || isLocked || isRouletting}
                    onMouseEnter={() => {
                      if (canControl && !launchingRef.current && cursor !== idx) {
                        sound.unlock();
                        sound.menuMove();
                        setCursor(idx);
                      }
                    }}
                    onClick={() => handleCardClick(idx)}
                    className={`relative w-[252px] shrink-0 text-left bg-[#090d1c] p-1.5 transition-transform duration-100 ${
                      canControl ? 'cursor-pointer' : 'cursor-default'
                    } ${
                      active
                        ? 'border-4 border-yellow-300 -translate-y-0.5 shadow-[5px_5px_0_#000] bg-[#142042]'
                        : 'border-[3px] border-slate-600 shadow-[4px_4px_0_#000] opacity-85 hover:opacity-100 hover:border-amber-300'
                    }`}
                  >
                    {/* Thumbnail Box */}
                    <div className="relative w-full h-[72px] bg-[#050814] border-2 border-black overflow-hidden">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={stage.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center pixelated"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-[#0d162c]">
                          <span
                            className={`font-arcade text-[28px] leading-none arcade-text-shadow ${
                              active ? 'text-yellow-300' : 'text-sky-300'
                            }`}
                          >
                            ?
                          </span>
                          <span className="mt-1 font-arcade text-[7px] text-slate-300">
                            SORTEIO
                          </span>
                        </div>
                      )}

                      {active && (
                        <div className="absolute top-1 left-1 px-1.5 py-0.5 bg-yellow-300 text-black font-arcade text-[8px] border border-black">
                          ▶
                        </div>
                      )}

                      {isScrollStage && (
                        <div className="absolute top-1 right-1 px-1.5 py-0.5 bg-[#090d1c]/90 text-sky-300 font-arcade text-[7px] border border-sky-300">
                          SCROLL
                        </div>
                      )}
                    </div>

                    {/* Card Label */}
                    <div className="mt-1.5 px-0.5">
                      <div
                        className={`font-arcade text-[9.5px] truncate arcade-text-shadow-sm ${
                          active ? 'text-yellow-300' : 'text-white'
                        }`}
                      >
                        {stage.isRandom ? '? ALEATORIO' : stage.shortName}
                      </div>
                      <div className="mt-0.5 font-arcade text-[6.5px] text-slate-300 truncate">
                        {stage.location}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* BOTTOM ARCADE CONTROLS HINT */}
        <div className="font-arcade text-[9px] text-slate-300 arcade-text-shadow-sm tracking-wide">
          {isAnyGuest
            ? 'AGUARDE O HOST CONFIRMAR A ARENA PARA INICIAR A LUTA'
            : 'WASD / SETAS ESCOLHER ARENA  •  G / ENTER CONFIRMAR  •  ESC / H VOLTAR'}
        </div>
      </div>
    </div>
  );
};

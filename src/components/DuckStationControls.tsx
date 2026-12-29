import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { PlayerActionKey } from '../game/input';
import { sound } from '../game/sound';

export type ControlBlockId = 'dpad' | 'actions' | 'center';

export interface BlockLayoutConfig {
  /** Normalized center X (0..1 of deck width), or null for exact default anchor */
  x: number | null;
  /** Normalized center Y (0..1 of deck height), or null for exact default anchor */
  y: number | null;
  /** Scale multiplier from 0.65 (65%) to 1.45 (145%), default 1.0 */
  scale: number;
}

export type ControlsLayoutProfile = Record<ControlBlockId, BlockLayoutConfig>;

interface DuckStationControlsProps {
  layout: 'portrait' | 'landscape';
  onActionChange: (action: PlayerActionKey, pressed: boolean) => void;
  onSelectPress: () => void; // Shift -> Command List / Especiais
  onPausePress: () => void; // Enter -> Pause
  isEditing?: boolean;
  onFinishEditing?: () => void;
}

type DirectionState = {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
};

type FaceActionKey = 'punch' | 'kick' | 'heavy' | 'special';

const EMPTY_DIRS: DirectionState = {
  up: false,
  down: false,
  left: false,
  right: false,
};

const FACE_BUTTONS: Array<{
  action: FaceActionKey;
  symbol: 'square' | 'cross' | 'triangle' | 'circle';
  label: string;
  positionClass: string;
}> = [
  {
    action: 'heavy',
    symbol: 'triangle',
    label: 'PESADO',
    positionClass: 'top-0 left-1/2 -translate-x-1/2',
  },
  {
    action: 'punch',
    symbol: 'square',
    label: 'SOCO',
    positionClass: 'left-0 top-1/2 -translate-y-1/2',
  },
  {
    action: 'special',
    symbol: 'circle',
    label: 'ESP',
    positionClass: 'right-0 top-1/2 -translate-y-1/2',
  },
  {
    action: 'kick',
    symbol: 'cross',
    label: 'CHUTE',
    positionClass: 'bottom-0 left-1/2 -translate-x-1/2',
  },
];

const BLOCK_IDS: ControlBlockId[] = ['dpad', 'actions', 'center'];

const BLOCK_LABELS: Record<ControlBlockId, string> = {
  dpad: 'SETAS',
  actions: 'BOTOES',
  center: 'CENTRO',
};

const DPAD_STORAGE_KEY = 'office_fighter_dpad_mode';

const LAYOUT_STORAGE_KEYS: Record<'portrait' | 'landscape', string> = {
  portrait: 'office_fighter_ctrl_layout_portrait',
  landscape: 'office_fighter_ctrl_layout_landscape',
};

const MIN_SCALE = 0.65;
const MAX_SCALE = 1.45;
const SCALE_STEP = 0.05;

function clamp(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

function roundScale(v: number): number {
  return Math.round(clamp(v, MIN_SCALE, MAX_SCALE) * 100) / 100;
}

function createDefaultLayoutProfile(): ControlsLayoutProfile {
  return {
    dpad: { x: null, y: null, scale: 1 },
    actions: { x: null, y: null, scale: 1 },
    center: { x: null, y: null, scale: 1 },
  };
}

function cloneLayoutProfile(p: ControlsLayoutProfile): ControlsLayoutProfile {
  return {
    dpad: { ...p.dpad },
    actions: { ...p.actions },
    center: { ...p.center },
  };
}

function sanitizeBlockConfig(raw: unknown): BlockLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return { x: null, y: null, scale: 1 };
  }
  const obj = raw as Record<string, unknown>;
  const x =
    typeof obj.x === 'number' && Number.isFinite(obj.x)
      ? clamp(obj.x, 0, 1)
      : null;
  const y =
    typeof obj.y === 'number' && Number.isFinite(obj.y)
      ? clamp(obj.y, 0, 1)
      : null;
  const scale =
    typeof obj.scale === 'number' && Number.isFinite(obj.scale)
      ? roundScale(obj.scale)
      : 1;
  return { x, y, scale };
}

function loadLayoutProfile(
  orientation: 'portrait' | 'landscape'
): ControlsLayoutProfile {
  try {
    const raw = window.localStorage.getItem(LAYOUT_STORAGE_KEYS[orientation]);
    if (!raw) return createDefaultLayoutProfile();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      dpad: sanitizeBlockConfig(parsed?.dpad),
      actions: sanitizeBlockConfig(parsed?.actions),
      center: sanitizeBlockConfig(parsed?.center),
    };
  } catch {
    return createDefaultLayoutProfile();
  }
}

function saveLayoutProfile(
  orientation: 'portrait' | 'landscape',
  profile: ControlsLayoutProfile
): void {
  try {
    window.localStorage.setItem(
      LAYOUT_STORAGE_KEYS[orientation],
      JSON.stringify(profile)
    );
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function readSavedAnalogMode(): boolean {
  try {
    return window.localStorage.getItem(DPAD_STORAGE_KEY) === 'analog';
  } catch {
    return false;
  }
}

function saveAnalogMode(isAnalog: boolean): void {
  try {
    window.localStorage.setItem(DPAD_STORAGE_KEY, isAnalog ? 'analog' : 'dpad');
  } catch {
    // ignore storage errors in restricted contexts
  }
}

interface MeasuredBlockSizes {
  dpad: { w: number; h: number };
  actions: { w: number; h: number };
  center: { w: number; h: number };
}

function getFallbackSizes(isPortrait: boolean): MeasuredBlockSizes {
  return isPortrait
    ? {
        dpad: { w: 176, h: 176 },
        actions: { w: 182, h: 182 },
        center: { w: 230, h: 58 },
      }
    : {
        dpad: { w: 126, h: 126 },
        actions: { w: 132, h: 132 },
        center: { w: 196, h: 50 },
      };
}

export const DuckStationControls: React.FC<DuckStationControlsProps> = ({
  layout,
  onActionChange,
  onSelectPress,
  onPausePress,
  isEditing = false,
  onFinishEditing,
}) => {
  const isPortrait = layout === 'portrait';

  const [analogMode, setAnalogMode] = useState<boolean>(() =>
    readSavedAnalogMode()
  );
  const [dirs, setDirs] = useState<DirectionState>(EMPTY_DIRS);
  const [stickOffset, setStickOffset] = useState({ x: 0, y: 0 });
  const [activeFace, setActiveFace] = useState<Record<FaceActionKey, boolean>>({
    punch: false,
    kick: false,
    heavy: false,
    special: false,
  });
  const [centerPressed, setCenterPressed] = useState<
    'select' | 'analog' | 'pause' | null
  >(null);

  // Per-orientation saved & live-editing layout profiles
  const [savedProfile, setSavedProfile] = useState<ControlsLayoutProfile>(() =>
    loadLayoutProfile(layout)
  );
  const [draftProfile, setDraftProfile] = useState<ControlsLayoutProfile>(() =>
    loadLayoutProfile(layout)
  );
  const [selectedBlock, setSelectedBlock] = useState<ControlBlockId>('dpad');
  const [draggingBlock, setDraggingBlock] = useState<ControlBlockId | null>(
    null
  );

  // Measured deck & natural unscaled block dimensions for exact positioning & clamping
  const [deckSize, setDeckSize] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 800,
    h:
      typeof window !== 'undefined'
        ? isPortrait
          ? Math.max(220, Math.floor(window.innerHeight * 0.5))
          : window.innerHeight
        : 450,
  });
  const [blockSizes, setBlockSizes] = useState<MeasuredBlockSizes>(() =>
    getFallbackSizes(isPortrait)
  );
  const [toolbarHeight, setToolbarHeight] = useState<number>(68);

  const deckRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const leftPadRef = useRef<HTMLDivElement | null>(null);
  const rightDiamondRef = useRef<HTMLDivElement | null>(null);
  const centerWrapRef = useRef<HTMLDivElement | null>(null);
  const selectBtnRef = useRef<HTMLButtonElement | null>(null);
  const analogBtnRef = useRef<HTMLButtonElement | null>(null);
  const pauseBtnRef = useRef<HTMLButtonElement | null>(null);
  const faceBtnRefs = useRef<Record<FaceActionKey, HTMLButtonElement | null>>({
    punch: null,
    kick: null,
    heavy: null,
    special: null,
  });
  const blockShieldRefs = useRef<
    Record<ControlBlockId, HTMLDivElement | null>
  >({
    dpad: null,
    actions: null,
    center: null,
  });

  const leftPointerIdRef = useRef<number | null>(null);
  const leftTouchIdRef = useRef<number | null>(null);
  const dirsRef = useRef<DirectionState>(EMPTY_DIRS);

  // Track independent multi-touch pointers & touch identifiers per face button (plus □+✕ bridge)
  const facePointersRef = useRef<Record<FaceActionKey, Set<number>>>({
    punch: new Set(),
    kick: new Set(),
    heavy: new Set(),
    special: new Set(),
  });
  const rightTouchMapRef = useRef<Map<number, Set<FaceActionKey>>>(new Map());
  const activeFaceRef = useRef<Record<FaceActionKey, boolean>>({
    punch: false,
    kick: false,
    heavy: false,
    special: false,
  });

  // Active profile in use (draft while editing, saved during normal gameplay)
  const activeProfile = isEditing ? draftProfile : savedProfile;

  // Refs to latest callbacks/state so native touch listeners stay attached stably without dropping active holds
  const isEditingRef = useRef<boolean>(isEditing);
  isEditingRef.current = isEditing;
  const activeProfileRef = useRef<ControlsLayoutProfile>(activeProfile);
  activeProfileRef.current = activeProfile;
  const analogModeRef = useRef<boolean>(analogMode);
  analogModeRef.current = analogMode;
  const onActionChangeRef = useRef(onActionChange);
  onActionChangeRef.current = onActionChange;
  const onSelectPressRef = useRef(onSelectPress);
  onSelectPressRef.current = onSelectPress;
  const onPausePressRef = useRef(onPausePress);
  onPausePressRef.current = onPausePress;
  const onFinishEditingRef = useRef(onFinishEditing);
  onFinishEditingRef.current = onFinishEditing;

  // Sync saved profile whenever orientation switches
  useEffect(() => {
    const loaded = loadLayoutProfile(layout);
    setSavedProfile(loaded);
    setDraftProfile(cloneLayoutProfile(loaded));
    setDraggingBlock(null);
  }, [layout]);

  // Whenever entering edit mode, snapshot the saved profile into draft and reset held inputs
  const prevEditingRef = useRef<boolean>(isEditing);
  useEffect(() => {
    if (isEditing && !prevEditingRef.current) {
      const fresh = loadLayoutProfile(layout);
      setSavedProfile(fresh);
      setDraftProfile(cloneLayoutProfile(fresh));
      setSelectedBlock('dpad');
      setDraggingBlock(null);
    }
    prevEditingRef.current = isEditing;
  }, [isEditing, layout]);

  // Measure deck, natural unscaled block dimensions, and edit toolbar height
  const measureGeometry = useCallback(() => {
    const deck = deckRef.current;
    if (deck) {
      const w = Math.max(1, deck.clientWidth);
      const h = Math.max(1, deck.clientHeight);
      setDeckSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    }
    const dpadEl = leftPadRef.current;
    const actEl = rightDiamondRef.current;
    const ctrEl = centerWrapRef.current;
    if (dpadEl && actEl && ctrEl) {
      const next: MeasuredBlockSizes = {
        dpad: {
          w: Math.max(40, dpadEl.offsetWidth),
          h: Math.max(40, dpadEl.offsetHeight),
        },
        actions: {
          w: Math.max(40, actEl.offsetWidth),
          h: Math.max(40, actEl.offsetHeight),
        },
        center: {
          w: Math.max(60, ctrEl.offsetWidth),
          h: Math.max(30, ctrEl.offsetHeight),
        },
      };
      setBlockSizes((prev) =>
        prev.dpad.w === next.dpad.w &&
        prev.dpad.h === next.dpad.h &&
        prev.actions.w === next.actions.w &&
        prev.actions.h === next.actions.h &&
        prev.center.w === next.center.w &&
        prev.center.h === next.center.h
          ? prev
          : next
      );
    }
    if (toolbarRef.current) {
      const th = Math.ceil(toolbarRef.current.getBoundingClientRect().height);
      if (th > 0) {
        setToolbarHeight((prev) => (prev === th ? prev : th));
      }
    }
  }, []);

  useLayoutEffect(() => {
    measureGeometry();
    const deck = deckRef.current;
    let ro: ResizeObserver | null = null;
    if (deck && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureGeometry());
      ro.observe(deck);
      if (toolbarRef.current) ro.observe(toolbarRef.current);
    }
    window.addEventListener('resize', measureGeometry);
    window.addEventListener('orientationchange', measureGeometry);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureGeometry);
      window.removeEventListener('orientationchange', measureGeometry);
    };
  }, [isEditing, layout, analogMode, measureGeometry]);

  // Compute exact default center & clamped pixel center for each of the 3 blocks
  const computeBlockPlacement = useCallback(
    (
      blockId: ControlBlockId,
      profile: ControlsLayoutProfile
    ): {
      cx: number;
      cy: number;
      scale: number;
      minCx: number;
      maxCx: number;
      minCy: number;
      maxCy: number;
    } => {
      const cw = Math.max(1, deckSize.w);
      const ch = Math.max(1, deckSize.h);
      const cfg = profile[blockId];
      const scale = roundScale(cfg.scale);
      const base = blockSizes[blockId];
      const halfW = (base.w * scale) / 2;
      const halfH = (base.h * scale) / 2;

      // Exact pixel-faithful default centers matching original DuckStation layout
      let defaultCx = cw * 0.5;
      let defaultCy = ch * 0.5;

      if (isPortrait) {
        const padX = 14; // px-3.5
        const padTop = 16; // pt-4
        const padBottom = 16; // max(16px, safe-area)
        const rowW = Math.min(480, Math.max(200, cw - padX * 2));
        const rowLeft = (cw - rowW) / 2;
        const centerH = blockSizes.center.h;
        const centerCy = ch - padBottom - 4 - centerH / 2;
        const topRowBottom = centerCy - centerH / 2 - 12;
        const topRowMidY = (padTop + Math.max(padTop + 60, topRowBottom)) / 2;

        if (blockId === 'dpad') {
          defaultCx = rowLeft + blockSizes.dpad.w / 2;
          defaultCy = topRowMidY;
        } else if (blockId === 'actions') {
          defaultCx = rowLeft + rowW - blockSizes.actions.w / 2;
          defaultCy = topRowMidY;
        } else {
          defaultCx = cw / 2;
          defaultCy = centerCy;
        }
      } else {
        const padX = 24;
        const padBottom = 28; // 22px paddingBottom + 6px mb-1.5
        if (blockId === 'dpad') {
          defaultCx = padX + blockSizes.dpad.w / 2;
          defaultCy = ch - padBottom - blockSizes.dpad.h / 2;
        } else if (blockId === 'actions') {
          defaultCx = cw - padX - blockSizes.actions.w / 2;
          defaultCy = ch - padBottom - blockSizes.actions.h / 2;
        } else {
          defaultCx = cw / 2;
          defaultCy = ch - padBottom - blockSizes.center.h / 2;
        }
      }

      const rawCx = cfg.x !== null ? cfg.x * cw : defaultCx;
      const rawCy = cfg.y !== null ? cfg.y * ch : defaultCy;

      // Safe clamping boundaries so no block can ever vanish outside the visible deck
      const marginX = 6;
      const marginTop = !isPortrait && isEditing ? toolbarHeight + 10 : 8;
      const marginBottom = 8;

      const minCx = Math.min(cw * 0.5, marginX + halfW);
      const maxCx = Math.max(minCx, cw - marginX - halfW);
      const minCy = Math.min(ch * 0.5, marginTop + halfH);
      const maxCy = Math.max(minCy, ch - marginBottom - halfH);

      return {
        cx: clamp(rawCx, minCx, maxCx),
        cy: clamp(rawCy, minCy, maxCy),
        scale,
        minCx,
        maxCx,
        minCy,
        maxCy,
      };
    },
    [blockSizes, deckSize, isEditing, isPortrait, toolbarHeight]
  );

  const computeBlockPlacementRef = useRef(computeBlockPlacement);
  computeBlockPlacementRef.current = computeBlockPlacement;

  const deckSizeRef = useRef(deckSize);
  deckSizeRef.current = deckSize;

  const applyDirs = useCallback((next: DirectionState) => {
    const prev = dirsRef.current;
    (['up', 'down', 'left', 'right'] as const).forEach((k) => {
      if (prev[k] !== next[k]) {
        onActionChangeRef.current(k, next[k]);
      }
    });
    dirsRef.current = next;
    setDirs(next);
  }, []);

  const syncFaceStates = useCallback(() => {
    const nextState: Record<FaceActionKey, boolean> = {
      punch: facePointersRef.current.punch.size > 0,
      kick: facePointersRef.current.kick.size > 0,
      heavy: facePointersRef.current.heavy.size > 0,
      special: facePointersRef.current.special.size > 0,
    };

    rightTouchMapRef.current.forEach((actions) => {
      actions.forEach((act) => {
        nextState[act] = true;
      });
    });

    let changed = false;
    (['punch', 'kick', 'heavy', 'special'] as const).forEach((act) => {
      if (activeFaceRef.current[act] !== nextState[act]) {
        activeFaceRef.current[act] = nextState[act];
        onActionChangeRef.current(act, nextState[act]);
        changed = true;
      }
    });

    if (changed) {
      setActiveFace(nextState);
    }
  }, []);

  const releaseAllVirtualInputs = useCallback(() => {
    leftPointerIdRef.current = null;
    leftTouchIdRef.current = null;
    applyDirs(EMPTY_DIRS);
    setStickOffset({ x: 0, y: 0 });

    (['punch', 'kick', 'heavy', 'special'] as const).forEach((act) => {
      facePointersRef.current[act].clear();
    });
    rightTouchMapRef.current.clear();
    syncFaceStates();
    setCenterPressed(null);
  }, [applyDirs, syncFaceStates]);

  // Release all virtual inputs immediately upon entering Edit Mode
  useEffect(() => {
    if (isEditing) {
      releaseAllVirtualInputs();
    }
  }, [isEditing, releaseAllVirtualInputs]);

  // Clean up on unmount or window blur
  useEffect(() => {
    window.addEventListener('blur', releaseAllVirtualInputs);
    return () => {
      window.removeEventListener('blur', releaseAllVirtualInputs);
      releaseAllVirtualInputs();
    };
  }, [releaseAllVirtualInputs]);

  // Keyboard Escape while editing -> cancel & return to Pause Menu (without unpausing game)
  useEffect(() => {
    if (!isEditing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        sound.unlock();
        sound.menuBack();
        onFinishEditingRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, {
      capture: true,
      passive: false,
    });
    return () =>
      window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [isEditing]);

  // Convert coordinates inside left movement zone to D-Pad or Analog 360° directions (scale-compensated!)
  const updateLeftFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (isEditingRef.current) return;
      const el = leftPadRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = Math.min(rect.width, rect.height) * 0.44;
      const dpadScale = Math.max(0.1, activeProfileRef.current.dpad.scale);

      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);

      if (analogModeRef.current) {
        const clampedDist = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        // Divide by CSS transform scale so knob tracks thumb 1:1 at 65%..145% scale
        const ox = dist > 0 ? (Math.cos(angle) * clampedDist) / dpadScale : 0;
        const oy = dist > 0 ? (Math.sin(angle) * clampedDist) / dpadScale : 0;
        setStickOffset({ x: ox, y: oy });

        const deadzone = maxR * 0.24;
        if (dist < deadzone) {
          applyDirs(EMPTY_DIRS);
          return;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        applyDirs({
          left: nx < -0.38,
          right: nx > 0.38,
          up: ny < -0.42,
          down: ny > 0.38,
        });
      } else {
        // 4-Way DuckStation D-Pad with continuous sliding & diagonal support
        const deadzone = maxR * 0.18;
        if (dist < deadzone) {
          applyDirs(EMPTY_DIRS);
          return;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        applyDirs({
          left: nx < -0.36,
          right: nx > 0.36,
          up: ny < -0.4,
          down: ny > 0.36,
        });
      }
    },
    [applyDirs]
  );

  const toggleAnalogMode = useCallback(() => {
    if (isEditingRef.current) return;
    leftPointerIdRef.current = null;
    leftTouchIdRef.current = null;
    applyDirs(EMPTY_DIRS);
    setStickOffset({ x: 0, y: 0 });
    setAnalogMode((prev) => {
      const next = !prev;
      analogModeRef.current = next;
      saveAnalogMode(next);
      return next;
    });
  }, [applyDirs]);

  // Native { passive: false } Touch Listeners for instant 2-thumb multi-touch with ZERO iOS Safari zoom!
  useEffect(() => {
    const nonPassive: AddEventListenerOptions = { passive: false };
    const cleanups: Array<() => void> = [];

    const bind = (
      el: HTMLElement | null,
      type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
      fn: (e: TouchEvent) => void
    ) => {
      if (!el) return;
      el.addEventListener(type, fn, nonPassive);
      cleanups.push(() => el.removeEventListener(type, fn));
    };

    // 1. Outer deck background shield (blocks double-tap & pinch on empty deck areas)
    const preventDeckTouch = (e: TouchEvent) => {
      // Allow interactive clicks on the top editor toolbar (rendered as portal/sibling outside deck)
      e.preventDefault();
    };
    bind(deckRef.current, 'touchstart', preventDeckTouch);
    bind(deckRef.current, 'touchmove', preventDeckTouch);
    bind(deckRef.current, 'touchend', preventDeckTouch);
    bind(deckRef.current, 'touchcancel', preventDeckTouch);

    // 2. Left Pad (D-Pad / Analog Stick)
    const onLeftTouchStart = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (leftTouchIdRef.current !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      leftTouchIdRef.current = t.identifier;
      updateLeftFromPoint(t.clientX, t.clientY);
    };
    const onLeftTouchMove = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (leftTouchIdRef.current === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === leftTouchIdRef.current) {
          updateLeftFromPoint(t.clientX, t.clientY);
          break;
        }
      }
    };
    const onLeftTouchEnd = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (leftTouchIdRef.current === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === leftTouchIdRef.current) {
          leftTouchIdRef.current = null;
          applyDirs(EMPTY_DIRS);
          setStickOffset({ x: 0, y: 0 });
          break;
        }
      }
    };
    bind(leftPadRef.current, 'touchstart', onLeftTouchStart);
    bind(leftPadRef.current, 'touchmove', onLeftTouchMove);
    bind(leftPadRef.current, 'touchend', onLeftTouchEnd);
    bind(leftPadRef.current, 'touchcancel', onLeftTouchEnd);

    // 3. Face Diamond (□ SOCO, △ PESADO, ○ ESP, ✕ CHUTE + midpoint touch bridge between □ & ✕)
    const resolveFaceActionsAtPoint = (
      clientX: number,
      clientY: number
    ): Set<FaceActionKey> => {
      const matched = new Set<FaceActionKey>();
      const centers: Partial<
        Record<FaceActionKey, { cx: number; cy: number; r: number }>
      > = {};

      (['punch', 'kick', 'heavy', 'special'] as const).forEach((action) => {
        const el = faceBtnRefs.current[action];
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const r = Math.min(rect.width, rect.height) * 0.5;
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        centers[action] = { cx, cy, r };

        if (Math.hypot(clientX - cx, clientY - cy) <= r * 1.1) {
          matched.add(action);
        }
      });

      // Check diagonal midpoint bridge corridor between □ (punch) and ✕ (kick)
      const pCenter = centers.punch;
      const kCenter = centers.kick;
      if (pCenter && kCenter) {
        const vx = kCenter.cx - pCenter.cx;
        const vy = kCenter.cy - pCenter.cy;
        const lenSq = vx * vx + vy * vy;
        if (lenSq > 0) {
          const t =
            ((clientX - pCenter.cx) * vx + (clientY - pCenter.cy) * vy) / lenSq;
          const projX = pCenter.cx + t * vx;
          const projY = pCenter.cy + t * vy;
          const perpDist = Math.hypot(clientX - projX, clientY - projY);
          const avgR = (pCenter.r + kCenter.r) * 0.5;

          if (t >= 0.2 && t <= 0.8 && perpDist <= avgR * 0.92) {
            matched.add('punch');
            matched.add('kick');
          }
        }
      }

      return matched;
    };

    const onRightTouchStart = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const acts = resolveFaceActionsAtPoint(t.clientX, t.clientY);
        if (acts.size > 0) {
          rightTouchMapRef.current.set(t.identifier, acts);
        }
      }
      syncFaceStates();
    };

    const onRightTouchMove = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      let dirty = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (!rightTouchMapRef.current.has(t.identifier)) continue;
        const acts = resolveFaceActionsAtPoint(t.clientX, t.clientY);
        if (acts.size > 0) {
          rightTouchMapRef.current.set(t.identifier, acts);
        } else {
          rightTouchMapRef.current.delete(t.identifier);
        }
        dirty = true;
      }
      if (dirty) syncFaceStates();
    };

    const onRightTouchEnd = (e: TouchEvent) => {
      if (isEditingRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      let dirty = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (rightTouchMapRef.current.delete(e.changedTouches[i].identifier)) {
          dirty = true;
        }
      }
      if (dirty) syncFaceStates();
    };

    bind(rightDiamondRef.current, 'touchstart', onRightTouchStart);
    bind(rightDiamondRef.current, 'touchmove', onRightTouchMove);
    bind(rightDiamondRef.current, 'touchend', onRightTouchEnd);
    bind(rightDiamondRef.current, 'touchcancel', onRightTouchEnd);

    // 4. Center Buttons (SELECT, ANALOG, PAUSE)
    const bindCenterBtn = (
      el: HTMLButtonElement | null,
      id: 'select' | 'analog' | 'pause',
      trigger: () => void
    ) => {
      if (!el) return;
      const onStart = (e: TouchEvent) => {
        if (isEditingRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        setCenterPressed(id);
        trigger();
      };
      const onMove = (e: TouchEvent) => {
        if (isEditingRef.current) return;
        e.preventDefault();
        e.stopPropagation();
      };
      const onEnd = (e: TouchEvent) => {
        if (isEditingRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        setCenterPressed((cur) => (cur === id ? null : cur));
      };
      bind(el, 'touchstart', onStart);
      bind(el, 'touchmove', onMove);
      bind(el, 'touchend', onEnd);
      bind(el, 'touchcancel', onEnd);
    };

    bindCenterBtn(selectBtnRef.current, 'select', () =>
      onSelectPressRef.current()
    );
    bindCenterBtn(analogBtnRef.current, 'analog', toggleAnalogMode);
    bindCenterBtn(pauseBtnRef.current, 'pause', () =>
      onPausePressRef.current()
    );

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [applyDirs, layout, syncFaceStates, toggleAnalogMode, updateLeftFromPoint]);

  // ============================================================================
  // EDIT MODE DRAG-AND-DROP (TOUCH + MOUSE) WITH STRICT ANTI-ZOOM & CLAMPING
  // ============================================================================
  const dragSessionRef = useRef<{
    blockId: ControlBlockId;
    pointerId: number | null;
    touchId: number | null;
    startClientX: number;
    startClientY: number;
    startCx: number;
    startCy: number;
  } | null>(null);

  const beginBlockDrag = useCallback(
    (
      blockId: ControlBlockId,
      clientX: number,
      clientY: number,
      pointerId: number | null,
      touchId: number | null
    ) => {
      const current = computeBlockPlacementRef.current(
        blockId,
        activeProfileRef.current
      );
      setSelectedBlock(blockId);
      setDraggingBlock(blockId);
      dragSessionRef.current = {
        blockId,
        pointerId,
        touchId,
        startClientX: clientX,
        startClientY: clientY,
        startCx: current.cx,
        startCy: current.cy,
      };
    },
    []
  );

  const moveBlockDrag = useCallback((clientX: number, clientY: number) => {
    const sess = dragSessionRef.current;
    if (!sess) return;
    const cw = Math.max(1, deckSizeRef.current.w);
    const ch = Math.max(1, deckSizeRef.current.h);
    const bounds = computeBlockPlacementRef.current(
      sess.blockId,
      activeProfileRef.current
    );
    const nextCx = clamp(
      sess.startCx + (clientX - sess.startClientX),
      bounds.minCx,
      bounds.maxCx
    );
    const nextCy = clamp(
      sess.startCy + (clientY - sess.startClientY),
      bounds.minCy,
      bounds.maxCy
    );
    const normX = clamp(nextCx / cw, 0, 1);
    const normY = clamp(nextCy / ch, 0, 1);

    setDraftProfile((prev) => ({
      ...prev,
      [sess.blockId]: {
        ...prev[sess.blockId],
        x: normX,
        y: normY,
      },
    }));
  }, []);

  const endBlockDrag = useCallback(() => {
    dragSessionRef.current = null;
    setDraggingBlock(null);
  }, []);

  // Attach native non-passive touch listeners to the 3 edit shields while editing
  useEffect(() => {
    if (!isEditing) return;
    const nonPassive: AddEventListenerOptions = { passive: false };
    const cleanups: Array<() => void> = [];

    BLOCK_IDS.forEach((blockId) => {
      const el = blockShieldRefs.current[blockId];
      if (!el) return;

      const onTouchStart = (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (dragSessionRef.current) return;
        const t = e.changedTouches[0];
        if (!t) return;
        sound.unlock();
        sound.menuMove();
        beginBlockDrag(blockId, t.clientX, t.clientY, null, t.identifier);
      };

      const onTouchMove = (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const sess = dragSessionRef.current;
        if (!sess || sess.blockId !== blockId || sess.touchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === sess.touchId) {
            moveBlockDrag(t.clientX, t.clientY);
            break;
          }
        }
      };

      const onTouchEnd = (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const sess = dragSessionRef.current;
        if (!sess || sess.blockId !== blockId || sess.touchId === null) return;
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === sess.touchId) {
            endBlockDrag();
            break;
          }
        }
      };

      el.addEventListener('touchstart', onTouchStart, nonPassive);
      el.addEventListener('touchmove', onTouchMove, nonPassive);
      el.addEventListener('touchend', onTouchEnd, nonPassive);
      el.addEventListener('touchcancel', onTouchEnd, nonPassive);

      cleanups.push(() => {
        el.removeEventListener('touchstart', onTouchStart);
        el.removeEventListener('touchmove', onTouchMove);
        el.removeEventListener('touchend', onTouchEnd);
        el.removeEventListener('touchcancel', onTouchEnd);
      });
    });

    return () => {
      cleanups.forEach((fn) => fn());
      dragSessionRef.current = null;
    };
  }, [beginBlockDrag, endBlockDrag, isEditing, layout, moveBlockDrag]);

  const handleEditPointerDown =
    (blockId: ControlBlockId) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      sound.unlock();
      sound.menuMove();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      beginBlockDrag(blockId, e.clientX, e.clientY, e.pointerId, null);
    };

  const handleEditPointerMove =
    (blockId: ControlBlockId) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      const sess = dragSessionRef.current;
      if (!sess || sess.blockId !== blockId || sess.pointerId !== e.pointerId) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      moveBlockDrag(e.clientX, e.clientY);
    };

  const handleEditPointerUp =
    (blockId: ControlBlockId) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch') return;
      const sess = dragSessionRef.current;
      if (!sess || sess.blockId !== blockId || sess.pointerId !== e.pointerId) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      endBlockDrag();
    };

  // Editor toolbar actions
  const setSelectedScale = useCallback(
    (nextScale: number) => {
      const clamped = roundScale(nextScale);
      setDraftProfile((prev) => ({
        ...prev,
        [selectedBlock]: {
          ...prev[selectedBlock],
          scale: clamped,
        },
      }));
    },
    [selectedBlock]
  );

  const handleNudgeScale = useCallback(
    (delta: number) => {
      sound.unlock();
      sound.menuMove();
      setDraftProfile((prev) => {
        const cur = prev[selectedBlock].scale;
        const next = roundScale(cur + delta);
        return {
          ...prev,
          [selectedBlock]: {
            ...prev[selectedBlock],
            scale: next,
          },
        };
      });
    },
    [selectedBlock]
  );

  const handleResetOrientation = useCallback(() => {
    sound.unlock();
    sound.menuBack();
    setDraftProfile(createDefaultLayoutProfile());
  }, []);

  const handleSaveAndBack = useCallback(() => {
    sound.unlock();
    sound.menuSelect();
    const cleaned = cloneLayoutProfile(draftProfile);
    saveLayoutProfile(layout, cleaned);
    setSavedProfile(cleaned);
    onFinishEditingRef.current?.();
  }, [draftProfile, layout]);

  // Desktop Mouse / Stylus pointer handlers (touch is handled 100% by native non-passive touch listeners above)
  const handleLeftPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditingRef.current || e.pointerType === 'touch') return;
    e.preventDefault();
    e.stopPropagation();
    if (leftPointerIdRef.current !== null) return;
    leftPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    updateLeftFromPoint(e.clientX, e.clientY);
  };

  const handleLeftPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditingRef.current || e.pointerType === 'touch') return;
    if (leftPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateLeftFromPoint(e.clientX, e.clientY);
  };

  const handleLeftPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isEditingRef.current || e.pointerType === 'touch') return;
    if (leftPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    leftPointerIdRef.current = null;
    applyDirs(EMPTY_DIRS);
    setStickOffset({ x: 0, y: 0 });
  };

  const handleFaceDown =
    (action: FaceActionKey) => (e: React.PointerEvent<HTMLButtonElement>) => {
      if (isEditingRef.current || e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      facePointersRef.current[action].add(e.pointerId);
      syncFaceStates();
    };

  const handleFaceUp =
    (action: FaceActionKey) => (e: React.PointerEvent<HTMLButtonElement>) => {
      if (isEditingRef.current || e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      if (!facePointersRef.current[action].delete(e.pointerId)) return;
      syncFaceStates();
    };

  const padSizeClass = isPortrait
    ? 'w-[min(176px,43vw)] h-[min(176px,43vw)]'
    : 'w-[126px] h-[126px]';
  const diamondSizeClass = isPortrait
    ? 'w-[min(182px,44vw)] h-[min(182px,44vw)]'
    : 'w-[132px] h-[132px]';
  const faceBtnSizeClass = isPortrait
    ? 'w-[62px] h-[62px]'
    : 'w-[46px] h-[46px]';

  const baseTouchGuardStyle: React.CSSProperties = {
    touchAction: 'none',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
    WebkitTapHighlightColor: 'transparent',
  };

  const renderFaceSymbol = (
    symbol: 'square' | 'cross' | 'triangle' | 'circle'
  ) => {
    const stroke = 'rgba(255,255,255,0.92)';
    switch (symbol) {
      case 'square':
        return (
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 pointer-events-none"
            aria-hidden="true"
          >
            <rect
              x="5"
              y="5"
              width="14"
              height="14"
              fill="none"
              stroke={stroke}
              strokeWidth="2"
            />
          </svg>
        );
      case 'cross':
        return (
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 pointer-events-none"
            aria-hidden="true"
          >
            <line
              x1="5.5"
              y1="5.5"
              x2="18.5"
              y2="18.5"
              stroke={stroke}
              strokeWidth="2.1"
              strokeLinecap="square"
            />
            <line
              x1="18.5"
              y1="5.5"
              x2="5.5"
              y2="18.5"
              stroke={stroke}
              strokeWidth="2.1"
              strokeLinecap="square"
            />
          </svg>
        );
      case 'triangle':
        return (
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 pointer-events-none"
            aria-hidden="true"
          >
            <polygon
              points="12,4.5 19.5,18.5 4.5,18.5"
              fill="none"
              stroke={stroke}
              strokeWidth="2"
              strokeLinejoin="miter"
            />
          </svg>
        );
      case 'circle':
        return (
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 pointer-events-none"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="7.2"
              fill="none"
              stroke={stroke}
              strokeWidth="2"
            />
          </svg>
        );
    }
  };

  const leftSection = (
    <div
      ref={leftPadRef}
      onPointerDown={handleLeftPointerDown}
      onPointerMove={handleLeftPointerMove}
      onPointerUp={handleLeftPointerUp}
      onPointerCancel={handleLeftPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      style={baseTouchGuardStyle}
      className={`${
        isEditing ? 'pointer-events-none' : 'pointer-events-auto'
      } touch-none relative ${padSizeClass} flex items-center justify-center shrink-0 transition-opacity duration-100 ${
        isEditing
          ? 'opacity-100'
          : !isPortrait
            ? dirs.up || dirs.down || dirs.left || dirs.right
              ? 'opacity-95'
              : 'opacity-55'
            : 'opacity-100'
      }`}
    >
      {analogMode ? (
        /* DuckStation Virtual Analog Stick */
        <div className="pointer-events-none relative w-full h-full rounded-full border-[2px] border-white/80 bg-black/45 flex items-center justify-center">
          <div className="w-3.5 h-3.5 rounded-full border border-white/35" />
          <div
            className={`absolute rounded-full border-[2px] border-white/90 bg-zinc-800/90 shadow-[inset_0_0_12px_rgba(255,255,255,0.2)] ${
              isPortrait ? 'w-[68px] h-[68px]' : 'w-[54px] h-[54px]'
            }`}
            style={{
              transform: `translate(${stickOffset.x}px, ${stickOffset.y}px)`,
              backgroundColor:
                dirs.up || dirs.down || dirs.left || dirs.right
                  ? 'rgba(113,113,122,0.94)'
                  : 'rgba(39,39,42,0.88)',
            }}
          />
        </div>
      ) : (
        /* DuckStation 4-Way PlayStation Pentagon D-Pad */
        <svg
          viewBox="0 0 160 160"
          className="pointer-events-none w-full h-full overflow-visible"
          aria-label="Direcional D-Pad"
        >
          {/* UP arrow pentagon pointing to center */}
          <polygon
            points="60,8 100,8 100,48 80,68 60,48"
            fill={dirs.up ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.42)'}
            stroke={dirs.up ? '#ffffff' : 'rgba(255,255,255,0.75)'}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon
            points="80,20 88,33 72,33"
            fill={dirs.up ? '#ffffff' : 'rgba(255,255,255,0.55)'}
          />

          {/* DOWN arrow pentagon pointing to center */}
          <polygon
            points="60,152 100,152 100,112 80,92 60,112"
            fill={dirs.down ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.42)'}
            stroke={dirs.down ? '#ffffff' : 'rgba(255,255,255,0.75)'}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon
            points="80,140 88,127 72,127"
            fill={dirs.down ? '#ffffff' : 'rgba(255,255,255,0.55)'}
          />

          {/* LEFT arrow pentagon pointing to center */}
          <polygon
            points="8,60 8,100 48,100 68,80 48,60"
            fill={dirs.left ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.42)'}
            stroke={dirs.left ? '#ffffff' : 'rgba(255,255,255,0.75)'}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon
            points="20,80 33,72 33,88"
            fill={dirs.left ? '#ffffff' : 'rgba(255,255,255,0.55)'}
          />

          {/* RIGHT arrow pentagon pointing to center */}
          <polygon
            points="152,60 152,100 112,100 92,80 112,60"
            fill={dirs.right ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.42)'}
            stroke={dirs.right ? '#ffffff' : 'rgba(255,255,255,0.75)'}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polygon
            points="140,80 127,72 127,88"
            fill={dirs.right ? '#ffffff' : 'rgba(255,255,255,0.55)'}
          />
        </svg>
      )}
    </div>
  );

  const centerSection = (
    <div
      ref={centerWrapRef}
      onContextMenu={(e) => e.preventDefault()}
      style={baseTouchGuardStyle}
      className={`${
        isEditing ? 'pointer-events-none' : 'pointer-events-auto'
      } touch-none flex items-center justify-center ${
        isPortrait ? 'gap-5' : 'gap-3.5'
      } transition-opacity duration-100 ${
        isEditing
          ? 'opacity-100'
          : !isPortrait
            ? centerPressed
              ? 'opacity-95'
              : 'opacity-55'
            : 'opacity-100'
      }`}
    >
      {/* SELECT (Horizontal rectangle) -> Tela de Especiais (Shift) */}
      <button
        ref={selectBtnRef}
        type="button"
        aria-label="Select - Lista de Especiais"
        style={baseTouchGuardStyle}
        onPointerDown={(e) => {
          if (isEditingRef.current || e.pointerType === 'touch') return;
          e.preventDefault();
          e.stopPropagation();
          setCenterPressed('select');
          onSelectPressRef.current();
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        className="touch-none flex flex-col items-center gap-1.5 cursor-pointer px-2 py-2"
      >
        <span
          className={`pointer-events-none ${
            isPortrait ? 'w-[44px] h-[20px]' : 'w-[34px] h-[16px]'
          } border-[2px] transition-colors`}
          style={{
            borderColor:
              centerPressed === 'select' ? '#fff' : 'rgba(255,255,255,0.8)',
            backgroundColor:
              centerPressed === 'select'
                ? 'rgba(255,255,255,0.35)'
                : 'rgba(0,0,0,0.5)',
          }}
        />
        <span
          className={`pointer-events-none font-arcade ${
            isPortrait ? 'text-[8px]' : 'text-[7px]'
          } tracking-wider text-white/85`}
        >
          SELECT
        </span>
      </button>

      {/* ANALOG TOGGLE (Small circle with center dot) -> Switches D-Pad <-> Analog */}
      <button
        ref={analogBtnRef}
        type="button"
        aria-label="Alternar D-Pad e Analógico"
        style={baseTouchGuardStyle}
        onPointerDown={(e) => {
          if (isEditingRef.current || e.pointerType === 'touch') return;
          e.preventDefault();
          e.stopPropagation();
          setCenterPressed('analog');
          toggleAnalogMode();
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        className="touch-none flex flex-col items-center gap-1.5 cursor-pointer px-2 py-2"
      >
        <span
          className={`pointer-events-none ${
            isPortrait ? 'w-[30px] h-[30px]' : 'w-[24px] h-[24px]'
          } rounded-full border-[2px] flex items-center justify-center transition-colors`}
          style={{
            borderColor: analogMode ? '#38bdf8' : 'rgba(255,255,255,0.8)',
            backgroundColor:
              centerPressed === 'analog'
                ? 'rgba(255,255,255,0.35)'
                : analogMode
                  ? 'rgba(56,189,248,0.25)'
                  : 'rgba(0,0,0,0.5)',
          }}
        >
          <span
            className={`${
              isPortrait ? 'w-[8px] h-[8px]' : 'w-[6px] h-[6px]'
            } rounded-full`}
            style={{
              backgroundColor: analogMode ? '#38bdf8' : 'rgba(255,255,255,0.9)',
            }}
          />
        </span>
        <span
          className={`pointer-events-none font-arcade ${
            isPortrait ? 'text-[8px]' : 'text-[7px]'
          } tracking-wider text-white/85`}
        >
          {analogMode ? 'ANALOG' : 'D-PAD'}
        </span>
      </button>

      {/* START / PAUSE (Right-pointing triangle) -> Pause / Confirm (Enter) */}
      <button
        ref={pauseBtnRef}
        type="button"
        aria-label="Pause"
        style={baseTouchGuardStyle}
        onPointerDown={(e) => {
          if (isEditingRef.current || e.pointerType === 'touch') return;
          e.preventDefault();
          e.stopPropagation();
          setCenterPressed('pause');
          onPausePressRef.current();
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch') return;
          setCenterPressed(null);
        }}
        className="touch-none flex flex-col items-center gap-1.5 cursor-pointer px-2 py-2"
      >
        <svg
          viewBox="0 0 34 18"
          className={`pointer-events-none ${
            isPortrait ? 'w-[44px] h-[20px]' : 'w-[34px] h-[16px]'
          }`}
          aria-hidden="true"
        >
          <polygon
            points="3,2 31,9 3,16"
            fill={
              centerPressed === 'pause'
                ? 'rgba(255,255,255,0.35)'
                : 'rgba(0,0,0,0.5)'
            }
            stroke={
              centerPressed === 'pause' ? '#fff' : 'rgba(255,255,255,0.8)'
            }
            strokeWidth="2"
            strokeLinejoin="miter"
          />
        </svg>
        <span
          className={`pointer-events-none font-arcade ${
            isPortrait ? 'text-[8px]' : 'text-[7px]'
          } tracking-wider text-white/85`}
        >
          PAUSE
        </span>
      </button>
    </div>
  );

  const rightSection = (
    <div
      ref={rightDiamondRef}
      onContextMenu={(e) => e.preventDefault()}
      style={baseTouchGuardStyle}
      className={`${
        isEditing ? 'pointer-events-none' : 'pointer-events-auto'
      } touch-none relative ${diamondSizeClass} shrink-0`}
    >
      {FACE_BUTTONS.map((btn) => {
        const pressed = activeFace[btn.action];
        return (
          <button
            key={btn.action}
            ref={(el) => {
              faceBtnRefs.current[btn.action] = el;
            }}
            type="button"
            aria-label={btn.label}
            onPointerDown={handleFaceDown(btn.action)}
            onPointerUp={handleFaceUp(btn.action)}
            onPointerCancel={handleFaceUp(btn.action)}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              ...baseTouchGuardStyle,
              borderColor: pressed ? '#ffffff' : 'rgba(255,255,255,0.8)',
              backgroundColor: pressed
                ? 'rgba(255,255,255,0.36)'
                : 'rgba(0,0,0,0.5)',
            }}
            className={`touch-none absolute ${btn.positionClass} ${faceBtnSizeClass} rounded-full border-[2px] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-opacity duration-75 ${
              isEditing
                ? 'opacity-100'
                : !isPortrait
                  ? pressed
                    ? 'opacity-95'
                    : 'opacity-55'
                  : 'opacity-100'
            }`}
          >
            {renderFaceSymbol(btn.symbol)}
            <span
              className={`pointer-events-none font-arcade ${
                isPortrait ? 'text-[7px]' : 'text-[6px]'
              } leading-none tracking-tight text-white/90`}
            >
              {btn.label}
            </span>
          </button>
        );
      })}
    </div>
  );

  // Wrap any of the 3 blocks with its exact clamped (cx, cy, scale) transform + optional Edit Shield
  const renderPositionedBlock = (
    blockId: ControlBlockId,
    content: React.ReactNode
  ) => {
    const pos = computeBlockPlacement(blockId, activeProfile);
    const isSelected = isEditing && selectedBlock === blockId;
    const isDragging = isEditing && draggingBlock === blockId;

    return (
      <div
        key={blockId}
        style={{
          ...baseTouchGuardStyle,
          position: 'absolute',
          left: `${pos.cx}px`,
          top: `${pos.cy}px`,
          transform: `translate(-50%, -50%) scale(${pos.scale})`,
          transformOrigin: 'center center',
          zIndex: isDragging ? 40 : isSelected ? 30 : 20,
        }}
        className={isEditing ? 'pointer-events-auto' : 'pointer-events-none'}
      >
        <div className="relative">
          {content}

          {isEditing && (
            <div
              ref={(el) => {
                blockShieldRefs.current[blockId] = el;
              }}
              role="button"
              tabIndex={0}
              aria-label={`Mover bloco ${BLOCK_LABELS[blockId]}`}
              onPointerDown={handleEditPointerDown(blockId)}
              onPointerMove={handleEditPointerMove(blockId)}
              onPointerUp={handleEditPointerUp(blockId)}
              onPointerCancel={handleEditPointerUp(blockId)}
              onContextMenu={(e) => e.preventDefault()}
              style={baseTouchGuardStyle}
              className={`pointer-events-auto touch-none absolute -inset-2 border-[2px] border-dashed cursor-grab active:cursor-grabbing transition-colors ${
                isSelected
                  ? 'border-amber-300 bg-amber-400/12 shadow-[0_0_16px_rgba(250,204,21,0.55)]'
                  : 'border-cyan-300/75 bg-cyan-400/5 hover:border-white'
              }`}
            >
              {/* Discreet micro-label */}
              <span
                className={`pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 border font-arcade text-[7px] leading-none whitespace-nowrap shadow-[2px_2px_0_#000] ${
                  isSelected
                    ? 'bg-amber-300 border-white text-black'
                    : 'bg-[#081226]/95 border-cyan-400 text-cyan-200'
                }`}
              >
                {BLOCK_LABELS[blockId]} · {Math.round(pos.scale * 100)}%
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Compact 32-bit Pixel Top Adjustment Toolbar (only rendered while editing)
  const selectedScale = activeProfile[selectedBlock].scale;
  const selectedPct = Math.round(selectedScale * 100);

  const editToolbar = isEditing ? (
    <div
      ref={toolbarRef}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        paddingTop: 'max(8px, env(safe-area-inset-top))',
        paddingLeft: 'max(10px, env(safe-area-inset-left))',
        paddingRight: 'max(10px, env(safe-area-inset-right))',
        touchAction: 'manipulation',
      }}
      className="pointer-events-auto fixed top-0 inset-x-0 z-[70] bg-[#060d1f]/96 border-b-[3px] border-cyan-400 shadow-[0_5px_0_#000] pb-2 select-none"
    >
      <div className="max-w-[980px] mx-auto flex flex-wrap items-center justify-between gap-2">
        {/* Left: Active block label + 3 quick tabs */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-arcade text-[8px] sm:text-[9px] text-cyan-300 arcade-text-shadow-sm hidden sm:inline mr-1">
            BLOCO:
          </span>
          {BLOCK_IDS.map((bid) => {
            const active = selectedBlock === bid;
            return (
              <button
                key={bid}
                type="button"
                onClick={() => {
                  sound.unlock();
                  sound.menuMove();
                  setSelectedBlock(bid);
                }}
                className={`pixel-arcade-btn min-h-[34px] px-2.5 py-1 font-arcade text-[8.5px] sm:text-[9.5px] cursor-pointer whitespace-nowrap ${
                  active
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#0e1a35] border-slate-500 text-slate-100 hover:border-cyan-300'
                }`}
              >
                {BLOCK_LABELS[bid]}
              </button>
            );
          })}
          <span className="font-arcade text-[7.5px] text-amber-300/90 px-1.5 py-1 bg-[#0a1428] border border-slate-600 hidden md:inline">
            {isPortrait ? 'VERTICAL' : 'HORIZONTAL'}
          </span>
        </div>

        {/* Center: Scale controls [-], 100%, slider, [+] */}
        <div className="flex items-center gap-1.5 bg-[#0a1429] border-2 border-slate-600 px-2 py-1">
          <button
            type="button"
            aria-label="Diminuir tamanho"
            disabled={selectedScale <= MIN_SCALE}
            onClick={() => handleNudgeScale(-SCALE_STEP)}
            className="pixel-arcade-btn min-w-[36px] min-h-[34px] px-2 bg-[#112042] border-cyan-400 text-white hover:border-white disabled:opacity-40 font-arcade text-[13px] cursor-pointer"
          >
            -
          </button>

          <span className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm tabular-nums min-w-[44px] text-center">
            {selectedPct}%
          </span>

          <input
            type="range"
            aria-label="Tamanho do bloco selecionado"
            min={Math.round(MIN_SCALE * 100)}
            max={Math.round(MAX_SCALE * 100)}
            step={Math.round(SCALE_STEP * 100)}
            value={selectedPct}
            onChange={(e) => setSelectedScale(Number(e.target.value) / 100)}
            className="w-[74px] sm:w-[96px] accent-amber-400 cursor-pointer"
          />

          <button
            type="button"
            aria-label="Aumentar tamanho"
            disabled={selectedScale >= MAX_SCALE}
            onClick={() => handleNudgeScale(SCALE_STEP)}
            className="pixel-arcade-btn min-w-[36px] min-h-[34px] px-2 bg-[#112042] border-cyan-400 text-white hover:border-white disabled:opacity-40 font-arcade text-[13px] cursor-pointer"
          >
            +
          </button>
        </div>

        {/* Right: RESETAR + SALVAR E VOLTAR */}
        <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
          <button
            type="button"
            onClick={handleResetOrientation}
            className="pixel-arcade-btn min-h-[36px] px-2.5 sm:px-3 py-1 bg-[#260b12] border-red-400 text-red-200 hover:bg-red-500 hover:text-white font-arcade text-[8.5px] sm:text-[9.5px] cursor-pointer whitespace-nowrap"
          >
            RESETAR
          </button>

          <button
            type="button"
            onClick={handleSaveAndBack}
            className="pixel-arcade-btn min-h-[36px] px-3 sm:px-4 py-1 bg-[#22c55e] hover:bg-[#4ade80] border-white text-black font-arcade text-[8.5px] sm:text-[10px] cursor-pointer whitespace-nowrap shadow-[3px_3px_0_#000]"
          >
            SALVAR E VOLTAR
          </button>
        </div>
      </div>

      {/* Subtle instructional micro-strip */}
      <div className="max-w-[980px] mx-auto mt-1.5 flex items-center justify-center gap-2 text-center">
        <span className="font-arcade text-[7px] sm:text-[8px] text-slate-300 tracking-wide">
          ARRASTE OS 3 BLOCOS NA TELA · {isPortrait ? 'PERFIL VERTICAL' : 'PERFIL HORIZONTAL'}
        </span>
      </div>
    </div>
  ) : null;

  if (isPortrait) {
    // Portrait Mode: Solid black lower deck housing the 3 freely positioned & scaled DuckStation blocks
    return (
      <>
        {editToolbar}
        <div
          ref={deckRef}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            ...baseTouchGuardStyle,
            paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
          }}
          className={`touch-none relative w-full flex-1 bg-black overflow-hidden ${
            isEditing ? 'z-[55] border-t-2 border-dashed border-cyan-400/70' : ''
          }`}
        >
          {renderPositionedBlock('dpad', leftSection)}
          {renderPositionedBlock('actions', rightSection)}
          {renderPositionedBlock('center', centerSection)}
        </div>
      </>
    );
  }

  // Landscape Mode: Fullscreen overlay housing the 3 freely positioned & scaled DuckStation blocks
  return (
    <>
      {editToolbar}
      <div
        ref={deckRef}
        onContextMenu={(e) => e.preventDefault()}
        style={baseTouchGuardStyle}
        className={`touch-none fixed inset-0 overflow-hidden ${
          isEditing
            ? 'pointer-events-auto z-[55] bg-black/50'
            : 'pointer-events-none z-30'
        }`}
      >
        {renderPositionedBlock('dpad', leftSection)}
        {renderPositionedBlock('center', centerSection)}
        {renderPositionedBlock('actions', rightSection)}
      </div>
    </>
  );
};

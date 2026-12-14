import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PlayerActionKey } from '../game/input';

interface DuckStationControlsProps {
  layout: 'portrait' | 'landscape';
  onActionChange: (action: PlayerActionKey, pressed: boolean) => void;
  onSelectPress: () => void; // Shift -> Command List / Especiais
  onPausePress: () => void; // Enter -> Pause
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

const DPAD_STORAGE_KEY = 'office_fighter_dpad_mode';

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

export const DuckStationControls: React.FC<DuckStationControlsProps> = ({
  layout,
  onActionChange,
  onSelectPress,
  onPausePress,
}) => {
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

  const deckRef = useRef<HTMLDivElement | null>(null);
  const leftPadRef = useRef<HTMLDivElement | null>(null);
  const rightDiamondRef = useRef<HTMLDivElement | null>(null);
  const selectBtnRef = useRef<HTMLButtonElement | null>(null);
  const analogBtnRef = useRef<HTMLButtonElement | null>(null);
  const pauseBtnRef = useRef<HTMLButtonElement | null>(null);
  const faceBtnRefs = useRef<Record<FaceActionKey, HTMLButtonElement | null>>({
    punch: null,
    kick: null,
    heavy: null,
    special: null,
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

  // Refs to latest callbacks/state so native touch listeners stay attached stably without dropping active holds
  const analogModeRef = useRef<boolean>(analogMode);
  analogModeRef.current = analogMode;
  const onActionChangeRef = useRef(onActionChange);
  onActionChangeRef.current = onActionChange;
  const onSelectPressRef = useRef(onSelectPress);
  onSelectPressRef.current = onSelectPress;
  const onPausePressRef = useRef(onPausePress);
  onPausePressRef.current = onPausePress;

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

  // Clean up on unmount or window blur
  useEffect(() => {
    window.addEventListener('blur', releaseAllVirtualInputs);
    return () => {
      window.removeEventListener('blur', releaseAllVirtualInputs);
      releaseAllVirtualInputs();
    };
  }, [releaseAllVirtualInputs]);

  // Convert coordinates inside left movement zone to D-Pad or Analog 360° directions (with diagonals!)
  const updateLeftFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = leftPadRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = Math.min(rect.width, rect.height) * 0.44;

      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);

      if (analogModeRef.current) {
        const clampedDist = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        const ox = dist > 0 ? Math.cos(angle) * clampedDist : 0;
        const oy = dist > 0 ? Math.sin(angle) * clampedDist : 0;
        setStickOffset({ x: ox, y: oy });

        const deadzone = maxR * 0.24;
        if (dist < deadzone) {
          applyDirs(EMPTY_DIRS);
          return;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        // 8-way conversion with clean diagonal zones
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

    // 1. Outer deck background shield (blocks double-tap & pinch on black deck empty areas)
    const preventDeckTouch = (e: TouchEvent) => {
      e.preventDefault();
    };
    bind(deckRef.current, 'touchstart', preventDeckTouch);
    bind(deckRef.current, 'touchmove', preventDeckTouch);
    bind(deckRef.current, 'touchend', preventDeckTouch);
    bind(deckRef.current, 'touchcancel', preventDeckTouch);

    // 2. Left Pad (D-Pad / Analog Stick)
    const onLeftTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (leftTouchIdRef.current !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      leftTouchIdRef.current = t.identifier;
      updateLeftFromPoint(t.clientX, t.clientY);
    };
    const onLeftTouchMove = (e: TouchEvent) => {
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
        e.preventDefault();
        e.stopPropagation();
        setCenterPressed(id);
        trigger();
      };
      const onMove = (e: TouchEvent) => {
        e.preventDefault();
        e.stopPropagation();
      };
      const onEnd = (e: TouchEvent) => {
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

  // Desktop Mouse / Stylus pointer handlers (touch is handled 100% by native non-passive touch listeners above)
  const handleLeftPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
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
    if (e.pointerType === 'touch') return;
    if (leftPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updateLeftFromPoint(e.clientX, e.clientY);
  };

  const handleLeftPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (leftPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    leftPointerIdRef.current = null;
    applyDirs(EMPTY_DIRS);
    setStickOffset({ x: 0, y: 0 });
  };

  const handleFaceDown =
    (action: FaceActionKey) => (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'touch') return;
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
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      if (!facePointersRef.current[action].delete(e.pointerId)) return;
      syncFaceStates();
    };

  const isPortrait = layout === 'portrait';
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
          <svg viewBox="0 0 24 24" className="w-5 h-5 pointer-events-none" aria-hidden="true">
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
          <svg viewBox="0 0 24 24" className="w-5 h-5 pointer-events-none" aria-hidden="true">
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
          <svg viewBox="0 0 24 24" className="w-5 h-5 pointer-events-none" aria-hidden="true">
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
          <svg viewBox="0 0 24 24" className="w-5 h-5 pointer-events-none" aria-hidden="true">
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
      className={`pointer-events-auto touch-none relative ${padSizeClass} flex items-center justify-center shrink-0 transition-opacity duration-100 ${
        !isPortrait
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
      onContextMenu={(e) => e.preventDefault()}
      style={baseTouchGuardStyle}
      className={`pointer-events-auto touch-none flex items-center justify-center ${
        isPortrait ? 'gap-5' : 'gap-3.5'
      } transition-opacity duration-100 ${
        !isPortrait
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
          if (e.pointerType === 'touch') return;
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
          if (e.pointerType === 'touch') return;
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
          if (e.pointerType === 'touch') return;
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
          className={`pointer-events-none ${isPortrait ? 'w-[44px] h-[20px]' : 'w-[34px] h-[16px]'}`}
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
      className={`pointer-events-auto touch-none relative ${diamondSizeClass} shrink-0`}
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
              !isPortrait ? (pressed ? 'opacity-95' : 'opacity-55') : 'opacity-100'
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

  if (isPortrait) {
    // Portrait Mode: Solid black lower deck housing large spacious DuckStation controller below 16:9 canvas
    return (
      <div
        ref={deckRef}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          ...baseTouchGuardStyle,
          paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
        }}
        className="touch-none w-full flex-1 bg-black flex flex-col items-center justify-between px-3.5 pt-4 overflow-hidden"
      >
        <div className="w-full max-w-[480px] flex-1 flex items-center justify-between gap-2 touch-none">
          {leftSection}
          {rightSection}
        </div>
        <div className="pt-2 pb-1 touch-none">{centerSection}</div>
      </div>
    );
  }

  // Landscape Mode: Translucent overlay on left, right, and bottom-center with safe margins
  return (
    <div
      ref={deckRef}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        ...baseTouchGuardStyle,
        paddingLeft: 'max(24px, calc(env(safe-area-inset-left) + 16px))',
        paddingRight: 'max(24px, calc(env(safe-area-inset-right) + 16px))',
        paddingBottom: 'max(22px, calc(env(safe-area-inset-bottom) + 14px))',
      }}
      className="pointer-events-none touch-none fixed inset-0 z-30 flex items-end justify-between"
    >
      <div className="mb-1.5 touch-none">{leftSection}</div>
      <div className="mb-1.5 touch-none">{centerSection}</div>
      <div className="mb-1.5 touch-none">{rightSection}</div>
    </div>
  );
};

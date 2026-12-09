export type PlayerActionKey =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'punch'
  | 'kick'
  | 'heavy'
  | 'special';

export interface PlayerInputState {
  held: Record<PlayerActionKey, boolean>;
  justPressed: Record<PlayerActionKey, boolean>;
  /** Tracks recent press timestamps for responsive chord detection (Heavy + Special) */
  lastPressTime: Record<PlayerActionKey, number>;
}

const ALL_ACTIONS: PlayerActionKey[] = [
  'up',
  'down',
  'left',
  'right',
  'punch',
  'kick',
  'heavy',
  'special',
];

const P1_BINDINGS: Record<string, PlayerActionKey> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  KeyG: 'punch',
  KeyH: 'kick',
  KeyY: 'heavy',
  KeyJ: 'special',
};

const P2_BINDINGS: Record<string, PlayerActionKey> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Numpad1: 'punch',
  Numpad2: 'kick',
  Numpad5: 'heavy',
  Numpad3: 'special',
};

const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'Numpad5',
]);

function createEmptyPlayerState(): PlayerInputState {
  const held = {} as Record<PlayerActionKey, boolean>;
  const justPressed = {} as Record<PlayerActionKey, boolean>;
  const lastPressTime = {} as Record<PlayerActionKey, number>;
  for (const k of ALL_ACTIONS) {
    held[k] = false;
    justPressed[k] = false;
    lastPressTime[k] = -10;
  }
  return { held, justPressed, lastPressTime };
}

export class InputManager {
  public p1: PlayerInputState = createEmptyPlayerState();
  public p2: PlayerInputState = createEmptyPlayerState();
  private active = false;
  private onPauseCallback?: () => void;
  private onCommandListCallback?: () => void;

  private handleKeyDown = (e: KeyboardEvent) => {
    if (PREVENT_DEFAULT_CODES.has(e.code)) {
      e.preventDefault();
    }

    if (!this.active) return;

    if (e.code === 'Enter' && !e.repeat) {
      e.preventDefault();
      this.onPauseCallback?.();
      return;
    }

    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
      e.preventDefault();
      this.onCommandListCallback?.();
      return;
    }

    const now = performance.now() / 1000;
    const p1Action = P1_BINDINGS[e.code];
    if (p1Action) {
      if (!this.p1.held[p1Action]) {
        this.p1.justPressed[p1Action] = true;
        this.p1.lastPressTime[p1Action] = now;
      }
      this.p1.held[p1Action] = true;
    }

    const p2Action = P2_BINDINGS[e.code];
    if (p2Action) {
      if (!this.p2.held[p2Action]) {
        this.p2.justPressed[p2Action] = true;
        this.p2.lastPressTime[p2Action] = now;
      }
      this.p2.held[p2Action] = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const p1Action = P1_BINDINGS[e.code];
    if (p1Action) {
      this.p1.held[p1Action] = false;
    }
    const p2Action = P2_BINDINGS[e.code];
    if (p2Action) {
      this.p2.held[p2Action] = false;
    }
  };

  private handleBlur = () => {
    this.clearAll();
  };

  public attach(callbacks: {
    onPause: () => void;
    onCommandList: () => void;
  }): void {
    this.onPauseCallback = callbacks.onPause;
    this.onCommandListCallback = callbacks.onCommandList;
    this.active = true;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public detach(): void {
    this.active = false;
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.clearAll();
  }

  /** Hook for future mobile virtual touch buttons */
  public setVirtualAction(
    player: 1 | 2,
    action: PlayerActionKey,
    pressed: boolean
  ): void {
    const target = player === 1 ? this.p1 : this.p2;
    const now = performance.now() / 1000;
    if (pressed && !target.held[action]) {
      target.justPressed[action] = true;
      target.lastPressTime[action] = now;
    }
    target.held[action] = pressed;
  }

  public clearAll(): void {
    for (const k of ALL_ACTIONS) {
      this.p1.held[k] = false;
      this.p1.justPressed[k] = false;
      this.p2.held[k] = false;
      this.p2.justPressed[k] = false;
    }
  }

  public consumeFrameEdges(): void {
    for (const k of ALL_ACTIONS) {
      this.p1.justPressed[k] = false;
      this.p2.justPressed[k] = false;
    }
  }

  public static isSuperRequested(input: PlayerInputState): boolean {
    const now = performance.now() / 1000;
    const spPressed = input.justPressed.special;
    const heavyPressed = input.justPressed.heavy;
    const downHeld = input.held.down;
    const heavyHeld = input.held.heavy;
    const specialHeld = input.held.special;

    // Down + Special
    if (spPressed && downHeld) return true;
    // Heavy + Special (either held together or pressed within 110ms chord tolerance)
    if (spPressed && (heavyHeld || now - input.lastPressTime.heavy < 0.11)) {
      return true;
    }
    if (heavyPressed && (specialHeld || now - input.lastPressTime.special < 0.11)) {
      return true;
    }
    return false;
  }
}

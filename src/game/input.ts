import type {
  NetFfaInputPacket,
  NetM16InputPacket,
  NetP2InputPacket,
} from './types';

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

export type InputRoutingMode =
  | 'offline'
  | 'online_host'
  | 'online_guest'
  | 'ffa_online_guest'
  | 'm16_online_guest';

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

function createEmptyActionMap(): Record<PlayerActionKey, boolean> {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    punch: false,
    kick: false,
    heavy: false,
    special: false,
  };
}

function createEmptyPressTimes(): Record<PlayerActionKey, number> {
  return {
    up: -10,
    down: -10,
    left: -10,
    right: -10,
    punch: -10,
    kick: -10,
    heavy: -10,
    special: -10,
  };
}

export class InputManager {
  public p1: PlayerInputState = createEmptyPlayerState();
  public p2: PlayerInputState = createEmptyPlayerState();

  private routingMode: InputRoutingMode;
  private active = false;
  private localInputBlocked = false;
  private onPauseCallback?: () => void;
  private onCommandListCallback?: () => void;
  private onGuestInputChange?: (pkt: NetP2InputPacket) => void;
  private onFfaGuestInputChange?: (pkt: NetFfaInputPacket) => void;
  private onM16GuestInputChange?: (pkt: NetM16InputPacket) => void;

  // Separate keyboard & virtual sources for clean OR-combining in Online Guest modes
  private guestKeyA: Record<PlayerActionKey, boolean> = createEmptyActionMap();
  private guestKeyB: Record<PlayerActionKey, boolean> = createEmptyActionMap();
  private guestVirtual: Record<PlayerActionKey, boolean> = createEmptyActionMap();
  private lastEmittedGuestPacket: NetP2InputPacket | null = null;

  // FFA Online Guest jump edge & sequence tracker
  private ffaJumpSeq = 0;
  private ffaLastUpTapTime = -10;
  private ffaLastPressTime: Record<PlayerActionKey, number> = createEmptyPressTimes();
  private lastEmittedFfaGuestPacket: NetFfaInputPacket | null = null;

  constructor(routingMode: InputRoutingMode = 'offline') {
    this.routingMode = routingMode;
  }

  public setLocalInputBlocked(blocked: boolean): void {
    this.localInputBlocked = blocked;
    if (blocked) {
      if (this.routingMode === 'online_guest') {
        this.clearGuestSources();
        this.emitGuestIfChanged();
      } else if (
        this.routingMode === 'ffa_online_guest' ||
        this.routingMode === 'm16_online_guest'
      ) {
        this.clearGuestSources();
        this.emitFfaGuestIfChanged(false);
      } else if (this.routingMode === 'online_host') {
        this.clearPlayer(this.p1);
      } else {
        this.clearAll();
      }
    }
  }

  private clearPlayer(target: PlayerInputState): void {
    for (const k of ALL_ACTIONS) {
      target.held[k] = false;
      target.justPressed[k] = false;
    }
  }

  private clearGuestSources(): void {
    for (const k of ALL_ACTIONS) {
      this.guestKeyA[k] = false;
      this.guestKeyB[k] = false;
      this.guestVirtual[k] = false;
    }
    this.clearPlayer(this.p2);
  }

  private isFfaGuestHeld(action: PlayerActionKey): boolean {
    return (
      this.guestKeyA[action] ||
      this.guestKeyB[action] ||
      this.guestVirtual[action]
    );
  }

  private detectFfaGuestJumpTrigger(
    action: PlayerActionKey,
    now: number
  ): boolean {
    this.ffaLastPressTime[action] = now;
    if (action === 'up') {
      if (now - this.ffaLastUpTapTime <= 0.26) {
        this.ffaLastUpTapTime = -10;
        return true;
      }
      this.ffaLastUpTapTime = now;
      return false;
    }
    if (
      action === 'kick' &&
      (this.isFfaGuestHeld('heavy') || now - this.ffaLastPressTime.heavy < 0.085)
    ) {
      return true;
    }
    if (
      action === 'heavy' &&
      (this.isFfaGuestHeld('kick') || now - this.ffaLastPressTime.kick < 0.085)
    ) {
      return true;
    }
    return false;
  }

  private computeGuestPacket(): NetP2InputPacket {
    if (this.localInputBlocked) {
      return {
        type: 'p2_input',
        left: false,
        right: false,
        up: false,
        down: false,
        punch: false,
        kick: false,
        heavy: false,
        special: false,
      };
    }
    return {
      type: 'p2_input',
      left: this.guestKeyA.left || this.guestKeyB.left || this.guestVirtual.left,
      right: this.guestKeyA.right || this.guestKeyB.right || this.guestVirtual.right,
      up: this.guestKeyA.up || this.guestKeyB.up || this.guestVirtual.up,
      down: this.guestKeyA.down || this.guestKeyB.down || this.guestVirtual.down,
      punch: this.guestKeyA.punch || this.guestKeyB.punch || this.guestVirtual.punch,
      kick: this.guestKeyA.kick || this.guestKeyB.kick || this.guestVirtual.kick,
      heavy: this.guestKeyA.heavy || this.guestKeyB.heavy || this.guestVirtual.heavy,
      special: this.guestKeyA.special || this.guestKeyB.special || this.guestVirtual.special,
    };
  }

  public getGuestInputPacket(): NetP2InputPacket {
    return this.computeGuestPacket();
  }

  private computeFfaGuestPacket(jumpTrigger: boolean): NetFfaInputPacket {
    if (this.localInputBlocked) {
      return {
        type: 'ffa_input',
        left: false,
        right: false,
        up: false,
        down: false,
        jumpTrigger: false,
        jumpSeq: this.ffaJumpSeq,
        punch: false,
        kick: false,
        heavy: false,
        special: false,
      };
    }
    return {
      type: 'ffa_input',
      left: this.isFfaGuestHeld('left'),
      right: this.isFfaGuestHeld('right'),
      up: this.isFfaGuestHeld('up'),
      down: this.isFfaGuestHeld('down'),
      jumpTrigger,
      jumpSeq: this.ffaJumpSeq,
      punch: this.isFfaGuestHeld('punch'),
      kick: this.isFfaGuestHeld('kick'),
      heavy: this.isFfaGuestHeld('heavy'),
      special: this.isFfaGuestHeld('special'),
    };
  }

  public getFfaGuestInputPacket(): NetFfaInputPacket {
    return this.computeFfaGuestPacket(false);
  }

  private emitGuestIfChanged(): void {
    const next = this.computeGuestPacket();
    const prev = this.lastEmittedGuestPacket;
    const changed =
      !prev ||
      prev.left !== next.left ||
      prev.right !== next.right ||
      prev.up !== next.up ||
      prev.down !== next.down ||
      prev.punch !== next.punch ||
      prev.kick !== next.kick ||
      prev.heavy !== next.heavy ||
      prev.special !== next.special;

    if (changed) {
      this.lastEmittedGuestPacket = next;
      this.onGuestInputChange?.(next);
    }
  }

  private emitFfaGuestIfChanged(jumpTriggeredNow: boolean): void {
    if (jumpTriggeredNow) {
      this.ffaJumpSeq += 1;
    }
    const next = this.computeFfaGuestPacket(jumpTriggeredNow);
    const prev = this.lastEmittedFfaGuestPacket;
    const changed =
      jumpTriggeredNow ||
      !prev ||
      prev.left !== next.left ||
      prev.right !== next.right ||
      prev.up !== next.up ||
      prev.down !== next.down ||
      prev.punch !== next.punch ||
      prev.kick !== next.kick ||
      prev.heavy !== next.heavy ||
      prev.special !== next.special;

    if (changed) {
      this.lastEmittedFfaGuestPacket = next;
      if (this.routingMode === 'm16_online_guest') {
        this.onM16GuestInputChange?.({
          ...next,
          type: 'm16_input',
        });
      } else {
        this.onFfaGuestInputChange?.(next);
      }
    }
  }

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

    if (this.localInputBlocked) return;

    const now = performance.now() / 1000;
    const p1Action = P1_BINDINGS[e.code];
    const p2Action = P2_BINDINGS[e.code];

    if (
      this.routingMode === 'ffa_online_guest' ||
      this.routingMode === 'm16_online_guest'
    ) {
      let jumpTriggered = false;
      if (p1Action) {
        const wasHeld = this.isFfaGuestHeld(p1Action);
        this.guestKeyA[p1Action] = true;
        if (!wasHeld && !e.repeat) {
          jumpTriggered = this.detectFfaGuestJumpTrigger(p1Action, now) || jumpTriggered;
        }
      }
      if (p2Action) {
        const wasHeld = this.isFfaGuestHeld(p2Action);
        this.guestKeyB[p2Action] = true;
        if (!wasHeld && !e.repeat) {
          jumpTriggered = this.detectFfaGuestJumpTrigger(p2Action, now) || jumpTriggered;
        }
      }
      if (p1Action || p2Action) {
        this.emitFfaGuestIfChanged(jumpTriggered);
      }
      return;
    }

    if (this.routingMode === 'online_guest') {
      // On Guest device, BOTH WASD+YGHJ and Arrows+5123 control P2!
      if (p1Action) this.guestKeyA[p1Action] = true;
      if (p2Action) this.guestKeyB[p2Action] = true;
      if (p1Action || p2Action) {
        this.emitGuestIfChanged();
      }
      return;
    }

    if (this.routingMode === 'online_host') {
      // On Host device, local keyboard (WASD+YGHJ or Arrows+5123) controls P1; P2+ comes strictly from WebRTC!
      const mapped = p1Action ?? p2Action;
      if (mapped) {
        if (!this.p1.held[mapped]) {
          this.p1.justPressed[mapped] = true;
          this.p1.lastPressTime[mapped] = now;
        }
        this.p1.held[mapped] = true;
      }
      return;
    }

    // Standard Offline mode (1P vs CPU, PvP Local, Bonus 1P/2P)
    if (p1Action) {
      if (!this.p1.held[p1Action]) {
        this.p1.justPressed[p1Action] = true;
        this.p1.lastPressTime[p1Action] = now;
      }
      this.p1.held[p1Action] = true;
    }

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
    const p2Action = P2_BINDINGS[e.code];

    if (
      this.routingMode === 'ffa_online_guest' ||
      this.routingMode === 'm16_online_guest'
    ) {
      if (p1Action) this.guestKeyA[p1Action] = false;
      if (p2Action) this.guestKeyB[p2Action] = false;
      if (p1Action || p2Action) {
        this.emitFfaGuestIfChanged(false);
      }
      return;
    }

    if (this.routingMode === 'online_guest') {
      if (p1Action) this.guestKeyA[p1Action] = false;
      if (p2Action) this.guestKeyB[p2Action] = false;
      if (p1Action || p2Action) {
        this.emitGuestIfChanged();
      }
      return;
    }

    if (this.routingMode === 'online_host') {
      const mapped = p1Action ?? p2Action;
      if (mapped) {
        this.p1.held[mapped] = false;
      }
      return;
    }

    if (p1Action) {
      this.p1.held[p1Action] = false;
    }
    if (p2Action) {
      this.p2.held[p2Action] = false;
    }
  };

  private handleBlur = () => {
    if (
      this.routingMode === 'ffa_online_guest' ||
      this.routingMode === 'm16_online_guest'
    ) {
      this.clearGuestSources();
      this.emitFfaGuestIfChanged(false);
    } else if (this.routingMode === 'online_guest') {
      this.clearGuestSources();
      this.emitGuestIfChanged();
    } else if (this.routingMode === 'online_host') {
      this.clearPlayer(this.p1);
    } else {
      this.clearAll();
    }
  };

  public attach(callbacks: {
    onPause: () => void;
    onCommandList: () => void;
    onGuestInputChange?: (pkt: NetP2InputPacket) => void;
    onFfaGuestInputChange?: (pkt: NetFfaInputPacket) => void;
    onM16GuestInputChange?: (pkt: NetM16InputPacket) => void;
  }): void {
    this.onPauseCallback = callbacks.onPause;
    this.onCommandListCallback = callbacks.onCommandList;
    this.onGuestInputChange = callbacks.onGuestInputChange;
    this.onFfaGuestInputChange = callbacks.onFfaGuestInputChange;
    this.onM16GuestInputChange = callbacks.onM16GuestInputChange;
    this.active = true;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  public detach(): void {
    this.active = false;
    this.onGuestInputChange = undefined;
    this.onFfaGuestInputChange = undefined;
    this.onM16GuestInputChange = undefined;
    this.lastEmittedGuestPacket = null;
    this.lastEmittedFfaGuestPacket = null;
    this.ffaJumpSeq = 0;
    this.ffaLastUpTapTime = -10;
    this.ffaLastPressTime = createEmptyPressTimes();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.clearAll();
  }

  /** Hook for DuckStation virtual touch buttons */
  public setVirtualAction(
    player: 1 | 2,
    action: PlayerActionKey,
    pressed: boolean
  ): void {
    if (this.localInputBlocked && pressed) return;

    if (
      this.routingMode === 'ffa_online_guest' ||
      this.routingMode === 'm16_online_guest'
    ) {
      const now = performance.now() / 1000;
      const wasHeld = this.isFfaGuestHeld(action);
      this.guestVirtual[action] = pressed;
      const jumpTriggered =
        pressed && !wasHeld
          ? this.detectFfaGuestJumpTrigger(action, now)
          : false;
      this.emitFfaGuestIfChanged(jumpTriggered);
      return;
    }

    if (this.routingMode === 'online_guest') {
      // On Guest device, DuckStation virtual buttons ALWAYS drive P2!
      this.guestVirtual[action] = pressed;
      this.emitGuestIfChanged();
      return;
    }

    const target =
      this.routingMode === 'online_host'
        ? this.p1
        : player === 1
          ? this.p1
          : this.p2;
    const now = performance.now() / 1000;
    if (pressed && !target.held[action]) {
      target.justPressed[action] = true;
      target.lastPressTime[action] = now;
    }
    target.held[action] = pressed;
  }

  /** Host applies incoming P2 input packet received over WebRTC */
  public applyRemoteP2Input(pkt: NetP2InputPacket): void {
    const now = performance.now() / 1000;
    for (const k of ALL_ACTIONS) {
      const pressed = Boolean(pkt[k]);
      if (pressed && !this.p2.held[k]) {
        this.p2.justPressed[k] = true;
        this.p2.lastPressTime[k] = now;
      }
      this.p2.held[k] = pressed;
    }
  }

  public static createBlankPlayerState(): PlayerInputState {
    return createEmptyPlayerState();
  }

  public static consumePlayerEdges(target: PlayerInputState): void {
    for (const k of ALL_ACTIONS) {
      target.justPressed[k] = false;
    }
  }

  /** Host applies incoming FFA Guest input packet received over WebRTC */
  public static applyRemoteFfaInput(
    target: PlayerInputState,
    pkt: NetFfaInputPacket | NetM16InputPacket,
    prevJumpSeq: number
  ): { nextJumpSeq: number; jumpTriggered: boolean } {
    const now = performance.now() / 1000;
    for (const k of ALL_ACTIONS) {
      const pressed = Boolean(pkt[k]);
      if (pressed && !target.held[k]) {
        target.justPressed[k] = true;
        target.lastPressTime[k] = now;
      }
      target.held[k] = pressed;
    }
    const seqAdvanced =
      typeof pkt.jumpSeq === 'number' && pkt.jumpSeq > prevJumpSeq;
    const jumpTriggered = seqAdvanced || Boolean(pkt.jumpTrigger);
    const nextJumpSeq = seqAdvanced
      ? pkt.jumpSeq
      : pkt.jumpTrigger
        ? prevJumpSeq + 1
        : prevJumpSeq;
    return { nextJumpSeq, jumpTriggered };
  }

  public clearAll(): void {
    this.clearPlayer(this.p1);
    this.clearPlayer(this.p2);
    for (const k of ALL_ACTIONS) {
      this.guestKeyA[k] = false;
      this.guestKeyB[k] = false;
      this.guestVirtual[k] = false;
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

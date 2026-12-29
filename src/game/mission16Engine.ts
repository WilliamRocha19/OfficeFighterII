import { Mission16AiDirector } from './aiDirector';
import { InputManager, PlayerActionKey, PlayerInputState } from './input';
import {
  ELEVATOR_BAYS,
  M16EnemySpawnSpec,
  MISSION_16C_STAGES,
  Mission16StageDef,
} from './mission16Stages';
import { M16_MAX_PLAYERS, Mission16NetworkManager } from './networkManager';
import { getFighterConfig, hasNativeAltPalette } from './roster';
import { sound } from './sound';
import {
  createSkinSafeCellDataUrl,
  createSkinSafeVariantCells,
} from './spriteProcessor';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CpuDifficulty,
  FighterAction,
  FighterConfig,
  FighterId,
  FighterPalette,
  GameAssets,
  KWID_TARGET_WIDTH,
  M16EnemyKind,
  M16EnemyState,
  M16FinalBossAction,
  M16ItemKind,
  M16NetPacket,
  M16PropKind,
  M16ProjectileKind,
  M16SubBossAction,
  Mission16BossHudState,
  Mission16FinalBossHudState,
  Mission16HudPlayer,
  Mission16HudState,
  Mission16PlayerSummary,
  Mission16Result,
  MoveSpec,
  NetFfaVfxItem,
  NetM16EnemyState,
  NetM16FinalBossState,
  NetM16IcePoolState,
  NetM16InputPacket,
  NetM16ItemState,
  NetM16KwidState,
  NetM16PlayerState,
  NetM16ProjectileState,
  NetM16PropState,
  NetM16StatePacket,
  NetM16SubBossState,
  OnlineRole,
  SfxEventName,
  SpriteCell,
  TARGET_IDLE_HEIGHT,
} from './types';

const SUB_BOSS_ID = -101;
const KWID_BOSS_ID = -102;
const FINAL_BOSS_ID = -103;

const GRAVITY = 2250;
const DEPTH_TOLERANCE = 58;
const COMBO_CANCEL_WINDOW = 0.24;
const DOUBLE_TAP_UP_WINDOW = 0.26;
const CHORD_WINDOW = 0.085;
const INVULN_DROP_IN = 2.0;
const REVIVE_DURATION = 2.0;
const REVIVE_DIST_X = 90;
const REVIVE_DIST_Y = 45;
const TETHER_MAX_GAP = 1000;
const AFK_TIMEOUT_SEC = 30.0;
const NET_BROADCAST_INTERVAL = 1 / 28; // ~28 Hz compact snapshots

const ALL_KEYS: PlayerActionKey[] = [
  'up',
  'down',
  'left',
  'right',
  'punch',
  'kick',
  'heavy',
  'special',
];

function createBlankInput(): PlayerInputState {
  const held = {} as Record<PlayerActionKey, boolean>;
  const justPressed = {} as Record<PlayerActionKey, boolean>;
  const lastPressTime = {} as Record<PlayerActionKey, number>;
  for (const k of ALL_KEYS) {
    held[k] = false;
    justPressed[k] = false;
    lastPressTime[k] = -10;
  }
  return { held, justPressed, lastPressTime };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getPlayerCellIndex(action: FighterAction, walkTime: number): number {
  switch (action) {
    case 'IDLE':
      return 0;
    case 'WALK_FWD':
    case 'WALK_BACK':
      return Math.floor(walkTime * 9) % 2 === 0 ? 1 : 2;
    case 'JUMP':
      return 3;
    case 'CROUCH':
      return 4;
    case 'PUNCH':
      return 5;
    case 'KICK':
      return 6;
    case 'HEAVY':
      return 7;
    case 'SPECIAL_1':
      return 8;
    case 'SPECIAL_2':
      return 9;
    case 'GUARD':
      return 10;
    case 'HURT':
      return 11;
    case 'KO':
      return 12;
    case 'VICTORY':
      return 13;
    default:
      return 0;
  }
}

function getPlayerRenderCell(p: M16Player): number {
  if (p.action === 'SPECIAL_2' && p.fighterId === 'miguel') {
    // Phase 1 (~420ms): Pose [9] sipping coffee; Phase 2 (~750ms): 4 alternating punches [7] -> [5] -> [7] -> [5]
    if (p.actionTimer < 0.42 || p.specialStep <= 0) {
      return 9;
    }
    return p.specialStep % 2 === 1 ? 7 : 5;
  }
  return getPlayerCellIndex(p.action, p.walkTime);
}

interface M16Player {
  slotId: number; // 1..6
  fighterId: FighterId;
  palette: FighterPalette;
  paletteVariant: number;
  config: FighterConfig;
  cells: SpriteCell[];
  spriteScale: number;
  portraitUrl: string;
  victoryUrl: string;

  x: number;
  footY: number;
  airY: number; // <= 0
  targetX: number;
  targetFootY: number;
  targetAirY: number;
  remoteCellIdx: number | null;
  vx: number;
  vz: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;

  hp: number;
  displayHp: number;
  maxHp: number;
  meter: number;
  downed: boolean;
  reviveProgress: number;
  invuln: number;
  hitFlash: number;
  armorFlash: number;
  superArmor: boolean;
  scaleX: number;
  scaleY: number;

  action: FighterAction;
  actionTimer: number;
  actionDuration: number;
  moveHasHit: boolean;
  canCancelWindow: number;
  chainPunchCount: number;
  walkTime: number;
  lastUpTapTime: number;

  // Special state fields
  specialDir: 1 | -1;
  specialHitCooldown: number;
  specialHitCooldowns: Map<number, number>;
  specialHitsLanded: number;
  specialStep: number;
  specialFlag: boolean;
  alreadyHitEnemyIds: Set<number>;

  // Combat & MVP stats
  combo: number;
  comboTimer: number;
  kills: number;
  damageDealt: number;
  kwidDamageDealt: number;
  revivesGiven: number;
  itemsPicked: number;
  timesDowned: number;
  escapedWindow: boolean;
  chilled: boolean;

  // Guest input & anti-AFK
  input: PlayerInputState;
  lastJumpSeq: number;
  pendingJump: boolean;
  lastActivityTime: number;
}

interface M16Enemy {
  id: number;
  kind: M16EnemyKind;
  x: number;
  footY: number;
  airY: number;
  targetX: number;
  targetFootY: number;
  targetAirY: number;
  vx: number;
  vz: number;
  vy: number;
  facing: 1 | -1;
  state: M16EnemyState;
  stateTimer: number;
  stateDuration: number;
  walkTime: number;
  cellIdx: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  alpha: number;
  warnAlert: boolean;
  attackCooldown: number;
  attackHasHit: boolean;
  heavyThrowBias: boolean;
  deadTimer: number;
  strafeSign: 1 | -1;
  strafeTimer: number;
  telegraphTimer: number;
  comboHitsTaken: number;
  recentDamage: number;
  knockdownGroundedTime: number;
  wakeupInvuln: number;
}

interface M16SubBoss {
  x: number;
  footY: number;
  airY: number;
  targetX: number;
  targetFootY: number;
  targetAirY: number;
  vx: number;
  vz: number;
  vy: number;
  facing: 1 | -1;
  action: M16SubBossAction;
  actionTimer: number;
  actionDuration: number;
  walkTime: number;
  cellIdx: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  furyMode: boolean;
  scale: number;
  warnAlert: boolean;
  alpha: number;
  attackCooldown: number;
  attackHasHit: boolean;
  swoopDir: 1 | -1;
  swoopCooldowns: Map<number, number>;
  reinforcementsSpawned: boolean;
  strafeSign: 1 | -1;
  strafeTimer: number;
}

interface M16KwidBoss {
  x: number;
  footY: number;
  hp: number;
  maxHp: number;
  stage: 0 | 1 | 2 | 3;
  shakeTimer: number;
  hitFlash: number;
  destroyed: boolean;
}

interface M16FinalBoss {
  x: number;
  footY: number;
  airY: number;
  targetX: number;
  targetFootY: number;
  targetAirY: number;
  vx: number;
  vz: number;
  vy: number;
  facing: 1 | -1;
  action: M16FinalBossAction;
  actionTimer: number;
  actionDuration: number;
  walkTime: number;
  cellIdx: number;
  hp: number;
  maxHp: number;
  bossPhase: 1 | 2;
  hitFlash: number;
  warnAlert: boolean;
  alpha: number;
  attackCooldown: number;
  attackHasHit: boolean;
  shotsRemaining: number;
  nextShotTimer: number;
  comboHitsTaken: number;
  summonTriggered: boolean;
  poolCooldown: number;
  strafeSign: 1 | -1;
  strafeTimer: number;
}

interface M16IcePool {
  id: number;
  x: number;
  footY: number;
  age: number;
  duration: number;
}

interface M16Snowflake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
}

interface M16Prop {
  id: number;
  kind: M16PropKind;
  x: number;
  footY: number;
  broken: boolean;
  hitFlash: number;
  drop?: M16ItemKind;
}

interface M16Item {
  id: number;
  kind: M16ItemKind;
  x: number;
  footY: number;
  bobPhase: number;
}

interface M16Projectile {
  id: number;
  kind: M16ProjectileKind;
  x: number;
  y: number;
  footY: number;
  vx: number;
  rot: number;
  facing: 1 | -1;
  damage: number;
  life: number;
}

interface M16GlassShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  life: number;
  color: string;
}

interface M16ActiveVfx {
  id: number;
  t: NetFfaVfxItem['t'];
  ownerSlot: number;
  x: number;
  y: number;
  footY: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  scale: number;
  idx?: number;
  layer?: 'back' | 'front';
  w?: number;
  h?: number;
  rot?: number;
  alpha?: number;
  isGuard?: boolean;
  tx?: number;
  ty?: number;
  aiming?: boolean;
  mount?: 'left' | 'top' | 'right';
  age: number;
  duration: number;
  delay?: number;
  damage: number;
  hitCooldown: number;
  hitsRemaining: number;
  soundPlayed?: boolean;
  hitSet: Set<number>;
  // Faithful FFA-parity VFX runtime fields (Host-authoritative)
  startX?: number;
  startY?: number;
  orbitAngle?: number;
  orbitRadius?: number;
  orbitPhase?: number;
  targetEnemyId?: number;
  aimDuration?: number;
  passedOwner?: boolean;
  phase?:
    | 'BLUEPRINT'
    | 'HOUSE'
    | 'EXPLOSION'
    | 'APPROACH'
    | 'BELT_CHARGE'
    | 'GROUND'
    | 'ANTI_AIR';
  buildSoundPlayed?: boolean;
  explodeSoundPlayed?: boolean;
  explosionHitDone?: boolean;
  houseHitsLanded?: number;
  houseHitTimer?: number;
  hitsLanded?: number;
  maxHits?: number;
  vRot?: number;
  hitCounts?: Map<number, number>;
  hitCooldowns?: Map<number, number>;
}

interface PendingSpawn {
  spec: M16EnemySpawnSpec;
  triggerAt: number;
}

export interface Mission16EngineOptions {
  canvas: HTMLCanvasElement;
  assets: GameAssets;
  role: OnlineRole;
  net: Mission16NetworkManager;
  localSlotId: number;
  localFighterId: FighterId;
  localPalette: FighterPalette;
  cpuDifficulty?: CpuDifficulty;
  input: InputManager;
  onHudUpdate: (hud: Mission16HudState) => void;
  onActComplete: (result: Mission16Result) => void;
  onGameOverExit?: () => void;
}

const ENEMY_BASE_STATS: Record<
  M16EnemyKind,
  { hp: number; speed: number; dmg: number; scaleMult: number; rangeX: number }
> = {
  estagiario: { hp: 85, speed: 175, dmg: 7, scaleMult: 0.96, rangeX: 98 },
  analista: { hp: 125, speed: 162, dmg: 10, scaleMult: 1.0, rangeX: 104 },
  supervisor: { hp: 185, speed: 145, dmg: 14, scaleMult: 1.08, rangeX: 112 },
  dasher: { hp: 140, speed: 205, dmg: 15, scaleMult: 1.02, rangeX: 135 },
  ti: { hp: 130, speed: 155, dmg: 10, scaleMult: 1.0, rangeX: 100 },
};

const PROJ_SPECS: Record<
  M16ProjectileKind,
  { speed: number; dmg: number; objIdx: number; scale: number }
> = {
  mouse: { speed: 560, dmg: 8, objIdx: 2, scale: 1.15 },
  keyboard: { speed: 510, dmg: 10, objIdx: 3, scale: 1.18 },
  toner: { speed: 420, dmg: 13, objIdx: 4, scale: 1.25 },
  monitor: { speed: 355, dmg: 18, objIdx: 5, scale: 1.38 },
};

export class Mission16Engine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: GameAssets;
  private role: OnlineRole;
  private net: Mission16NetworkManager;
  private localSlotId: number;
  private input: InputManager;
  private onHudUpdate: (hud: Mission16HudState) => void;
  private onActComplete: (result: Mission16Result) => void;
  private onGameOverExit?: () => void;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private destroyed = false;
  private elapsedTotal = 0;

  private paused = false;
  private showCommandList = false;

  // Stage & Wave progression
  private sectionIndex = 0;
  private stage: Mission16StageDef = MISSION_16C_STAGES[0];
  private worldWidth = 3840;
  private floorMinY = 518;
  private floorMaxY = 684;
  private phase: NetM16StatePacket['phase'] = 'INTRO';
  private phaseTimer = 0;
  private continueTimer = 10;
  private lastContinueWhole = 10;
  private continuesUsed = 0;
  private teamWipeDelay = 0;
  private gameOverTriggered = false;

  private waveIndex = 0;
  private waveStarted = false;
  private waveElapsed = 0;
  private pendingSpawns: PendingSpawn[] = [];
  private cameraMinX = 0;
  private cameraMaxX = 0;
  private cameraX = 0;

  private goArrowActive = false;
  private elevatorLeftOpen = false;
  private elevatorRightOpen = false;
  private elevatorCloseTimer = 0;
  private windowBroken = false;
  private windowReady = false;
  private windowEscapeTimer = 0;

  // Banners & Feedback
  private bannerText: string | null = null;
  private bannerSub: string | null = null;
  private bannerTimer = 0;
  private superBanner: string | null = null;
  private superBannerTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;
  private screenShake = 0;
  private screenFlashColor = '#ffffff';
  private screenFlashAlpha = 0;

  // Tether UI flags
  private tetherBlockedSlots = new Set<number>();
  private tetherLaggingSlots = new Set<number>();

  // Entities
  private players: M16Player[] = [];
  private enemies: M16Enemy[] = [];
  private subBoss: M16SubBoss | null = null;
  private kwidBoss: M16KwidBoss | null = null;
  private finalBoss: M16FinalBoss | null = null;
  private icePools: M16IcePool[] = [];
  private snowflakes: M16Snowflake[] = [];
  private finalBossTransitionTimer = 0;
  private finalBossSlowMoTimer = 0;
  private finalBossVictoryDelay = 0;
  private furyRouteBonus = false;
  private kwidAutoExplodeTimer = 0;
  private bossClearDelay = 0;
  private aiDirector: Mission16AiDirector;
  private props: M16Prop[] = [];
  private items: M16Item[] = [];
  private projectiles: M16Projectile[] = [];
  private vfx: M16ActiveVfx[] = [];
  private guestVfx: NetFfaVfxItem[] = [];
  private glassShards: M16GlassShard[] = [];

  // Reusable iOS-safe offscreen tint canvas (zero ctx.filter!)
  private tintCanvas: HTMLCanvasElement | null = null;
  private tintCtx: CanvasRenderingContext2D | null = null;

  private nextEntityId = 1;
  private netSeq = 0;
  private netBroadcastAccum = 0;
  private hudEmitAccum = 0;
  private sfxQueue: SfxEventName[] = [];

  // Unsubscribe handles
  private unsubPacket: (() => void) | null = null;
  private unsubGuestDrop: (() => void) | null = null;

  constructor(opts: Mission16EngineOptions) {
    this.canvas = opts.canvas;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível');
    this.ctx = ctx;
    this.assets = opts.assets;
    this.role = opts.role;
    this.net = opts.net;
    this.localSlotId = opts.localSlotId;
    this.input = opts.input;
    this.onHudUpdate = opts.onHudUpdate;
    this.onActComplete = opts.onActComplete;
    this.onGameOverExit = opts.onGameOverExit;
    this.aiDirector = new Mission16AiDirector(opts.cpuDifficulty ?? 'medio');

    this.setupStageGeometry(0);

    if (this.role === 'host') {
      this.spawnPlayer(1, opts.localFighterId, opts.localPalette, 220, (this.floorMinY + this.floorMaxY) * 0.5);
      this.loadSection(0, true);
    } else {
      // Guest immediately notifies Host of their fighter & palette to drop right into the action!
      this.net.sendToHost({
        type: 'm16_join',
        fighterId: opts.localFighterId,
        palette: opts.localPalette,
      });
    }

    this.bindNetwork();
    this.emitHud();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (this.destroyed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unsubPacket?.();
    this.unsubGuestDrop?.();
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public setPaused(v: boolean): void {
    this.paused = v;
    if (v) this.showCommandList = false;
    this.emitHud();
  }

  public isShowingCommandList(): boolean {
    return this.showCommandList;
  }

  public setShowCommandList(v: boolean): void {
    this.showCommandList = v;
    this.emitHud();
  }

  public restartMatch(): void {
    if (this.role !== 'host') return;
    this.continuesUsed = 0;
    this.elapsedTotal = 0;
    this.furyRouteBonus = false;
    for (const p of this.players) {
      p.kills = 0;
      p.damageDealt = 0;
      p.kwidDamageDealt = 0;
      p.revivesGiven = 0;
      p.itemsPicked = 0;
      p.timesDowned = 0;
      p.combo = 0;
      p.meter = 0;
      p.escapedWindow = false;
    }
    this.loadSection(0, true);
    this.emitHud();
  }

  public requestContinue(): void {
    if (this.role === 'host') {
      if (this.phase === 'CONTINUE') {
        this.executeContinue();
      }
    } else {
      this.net.sendToHost({ type: 'm16_continue_request' });
    }
  }

  public giveUpToSummary(): void {
    if (this.role === 'host' && this.phase === 'CONTINUE') {
      this.gameOverTriggered = true;
      this.finishAct(false);
    } else {
      this.onGameOverExit?.();
    }
  }

  private queueSfx(name: SfxEventName): void {
    sound.playByName(name);
    if (this.role === 'host') {
      this.sfxQueue.push(name);
    }
  }

  private bindNetwork(): void {
    this.unsubPacket = this.net.onPacket((pkt: M16NetPacket, fromSlotId: number) => {
      if (this.destroyed) return;
      if (this.role === 'host') {
        this.handleHostPacket(pkt, fromSlotId);
      } else {
        this.handleGuestPacket(pkt);
      }
    });

    if (this.role === 'host') {
      this.unsubGuestDrop = this.net.onGuestDrop((slotId) => {
        const idx = this.players.findIndex((p) => p.slotId === slotId);
        if (idx >= 0) {
          const leftName = this.players[idx].config.shortName;
          this.players.splice(idx, 1);
          this.showToast(`${leftName} SAIU DA MISSAO`);
          this.emitHud();
        }
      });
    }
  }

  private handleHostPacket(pkt: M16NetPacket, fromSlotId: number): void {
    if (pkt.type === 'm16_join') {
      const existing = this.players.find((p) => p.slotId === fromSlotId);
      if (existing) {
        this.players = this.players.filter((p) => p.slotId !== fromSlotId);
      }
      if (this.players.length >= M16_MAX_PLAYERS) return;
      const host = this.players.find((p) => p.slotId === 1) ?? this.players[0];
      const spawnX = clamp(
        (host ? host.x : 240) - 65 + (fromSlotId % 3) * 42,
        Math.max(85, this.cameraMinX + 75),
        Math.min(this.worldWidth - 85, this.cameraMaxX + CANVAS_WIDTH - 85)
      );
      const spawnY = clamp(
        (host ? host.footY : (this.floorMinY + this.floorMaxY) * 0.5) +
          ((fromSlotId % 2 === 0 ? 1 : -1) * 32),
        this.floorMinY + 12,
        this.floorMaxY - 12
      );
      const created = this.spawnPlayer(
        fromSlotId,
        pkt.fighterId,
        pkt.palette,
        spawnX,
        spawnY
      );
      created.facing = this.stage.direction === 'rtl' ? -1 : 1;
      created.invuln = INVULN_DROP_IN;
      this.queueSfx('reviveChime');
      this.showToast(`${created.config.shortName} ENTROU!`);
      this.emitHud();
      return;
    }

    if (pkt.type === 'm16_input') {
      const player = this.players.find((p) => p.slotId === fromSlotId);
      if (!player) return;
      const hasAnyPress =
        pkt.left ||
        pkt.right ||
        pkt.up ||
        pkt.down ||
        pkt.punch ||
        pkt.kick ||
        pkt.heavy ||
        pkt.special ||
        pkt.jumpTrigger;
      if (hasAnyPress) {
        player.lastActivityTime = this.elapsedTotal;
      }
      const res = InputManager.applyRemoteFfaInput(
        player.input,
        pkt as NetM16InputPacket,
        player.lastJumpSeq
      );
      player.lastJumpSeq = res.nextJumpSeq;
      if (res.jumpTriggered) {
        player.pendingJump = true;
        player.lastActivityTime = this.elapsedTotal;
      }
      return;
    }

    if (pkt.type === 'm16_continue_request') {
      if (this.phase === 'CONTINUE') {
        this.executeContinue();
      }
    }
  }

  private handleGuestPacket(pkt: M16NetPacket): void {
    if (pkt.type === 'm16_act_clear') {
      this.phase = 'ACT_CLEAR';
      this.onActComplete(pkt.result);
      return;
    }

    if (pkt.type === 'm16_state') {
      this.applyRemoteState(pkt);
    }
  }

  private applyRemoteState(pkt: NetM16StatePacket): void {
    if (pkt.sectionIndex !== this.sectionIndex) {
      this.setupStageGeometry(pkt.sectionIndex);
      this.glassShards = [];
    }
    this.phase = pkt.phase;
    this.continueTimer = pkt.continueTimer;
    this.cameraMinX = pkt.cameraMinX;
    this.cameraMaxX = pkt.cameraMaxX;
    this.goArrowActive = pkt.goArrowActive;
    this.elevatorLeftOpen = pkt.elevatorLeftOpen;
    this.elevatorRightOpen = pkt.elevatorRightOpen;
    if (!this.windowBroken && pkt.windowBroken) {
      this.spawnWindowShards();
    }
    this.windowBroken = pkt.windowBroken;
    this.windowReady = pkt.windowReady;
    this.bannerText = pkt.bannerText;
    this.bannerSub = pkt.bannerSub;
    this.superBanner = pkt.superBanner;
    this.toastText = pkt.toastText;
    this.screenShake = pkt.screenShake;
    this.screenFlashColor = pkt.screenFlashColor;
    this.screenFlashAlpha = pkt.screenFlashAlpha;
    this.tetherBlockedSlots = new Set(pkt.tetherBlockedSlots);
    this.tetherLaggingSlots = new Set(pkt.tetherLaggingSlots);

    for (const sfx of pkt.sfxQueue) {
      sound.playByName(sfx);
    }

    // Reconcile players smoothly (60 FPS interpolation)
    const incomingSlotSet = new Set(pkt.players.map((p) => p.slotId));
    this.players = this.players.filter((p) => incomingSlotSet.has(p.slotId));

    for (const np of pkt.players) {
      let local = this.players.find((p) => p.slotId === np.slotId);
      if (!local || local.fighterId !== np.fighterId || local.palette !== np.palette) {
        this.players = this.players.filter((p) => p.slotId !== np.slotId);
        local = this.spawnPlayer(np.slotId, np.fighterId, np.palette, np.x, np.footY);
      }
      local.targetX = np.x;
      local.targetFootY = np.footY;
      local.targetAirY = np.airY;
      if (Math.abs(local.x - np.x) > 320) {
        local.x = np.x;
        local.footY = np.footY;
        local.airY = np.airY;
      }
      local.facing = np.facing;
      local.action = np.action;
      local.remoteCellIdx = np.cellIdx;
      local.hp = np.hp;
      local.displayHp = np.displayHp;
      local.maxHp = np.maxHp;
      local.meter = np.meter;
      local.downed = np.downed;
      local.reviveProgress = np.reviveProgress;
      local.invuln = np.invuln;
      local.hitFlash = np.hitFlash;
      local.armorFlash = np.armorFlash;
      local.combo = np.combo;
      local.kills = np.kills;
      local.damageDealt = np.damageDealt;
      local.kwidDamageDealt = np.kwidDamageDealt ?? 0;
      local.revivesGiven = np.revivesGiven;
      local.itemsPicked = np.itemsPicked;
      local.escapedWindow = Boolean(np.escapedWindow);
      local.chilled = Boolean(np.chilled);
    }

    // Reconcile enemies smoothly
    const incomingEnemies = new Set(pkt.enemies.map((e) => e.id));
    this.enemies = this.enemies.filter((e) => incomingEnemies.has(e.id));
    for (const ne of pkt.enemies) {
      let e = this.enemies.find((x) => x.id === ne.id);
      if (!e) {
        e = {
          id: ne.id,
          kind: ne.kind,
          x: ne.x,
          footY: ne.footY,
          airY: ne.airY,
          targetX: ne.x,
          targetFootY: ne.footY,
          targetAirY: ne.airY,
          vx: 0,
          vz: 0,
          vy: 0,
          facing: ne.facing,
          state: ne.state,
          stateTimer: 0,
          stateDuration: 0,
          walkTime: 0,
          cellIdx: ne.cellIdx,
          hp: ne.hp,
          maxHp: ne.maxHp,
          hitFlash: ne.hitFlash,
          alpha: ne.alpha,
          warnAlert: ne.warnAlert,
          attackCooldown: 0,
          attackHasHit: false,
          heavyThrowBias: false,
          deadTimer: 0,
          strafeSign: 1,
          strafeTimer: 0,
          telegraphTimer: 0,
          comboHitsTaken: 0,
          recentDamage: 0,
          knockdownGroundedTime: 0,
          wakeupInvuln: 0,
        };
        this.enemies.push(e);
      } else {
        e.targetX = ne.x;
        e.targetFootY = ne.footY;
        e.targetAirY = ne.airY;
        e.facing = ne.facing;
        e.state = ne.state;
        e.cellIdx = ne.cellIdx;
        e.hp = ne.hp;
        e.maxHp = ne.maxHp;
        e.hitFlash = ne.hitFlash;
        e.alpha = ne.alpha;
        e.warnAlert = ne.warnAlert;
      }
    }

    this.props = pkt.props.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      footY: p.footY,
      broken: p.broken,
      hitFlash: p.hitFlash,
    }));

    this.items = pkt.items.map((it) => ({
      id: it.id,
      kind: it.kind,
      x: it.x,
      footY: it.footY,
      bobPhase: it.bobPhase,
    }));

    this.projectiles = pkt.projectiles.map((pr) => ({
      id: pr.id,
      kind: pr.kind,
      x: pr.x,
      y: pr.y,
      footY: pr.footY,
      vx: 0,
      rot: pr.rot,
      facing: pr.facing,
      damage: 0,
      life: 1,
    }));

    // Reconcile Section 6 Sub-Boss Angolek P2 & Kwid
    if (pkt.subBoss) {
      const nb = pkt.subBoss;
      if (!this.subBoss) {
        this.subBoss = {
          x: nb.x,
          footY: nb.footY,
          airY: nb.airY,
          targetX: nb.x,
          targetFootY: nb.footY,
          targetAirY: nb.airY,
          vx: 0,
          vz: 0,
          vy: 0,
          facing: nb.facing,
          action: nb.action,
          actionTimer: 0,
          actionDuration: 0,
          walkTime: 0,
          cellIdx: nb.cellIdx,
          hp: nb.hp,
          maxHp: nb.maxHp,
          hitFlash: nb.hitFlash,
          furyMode: nb.furyMode,
          scale: nb.scale,
          warnAlert: nb.warnAlert,
          alpha: nb.alpha,
          attackCooldown: 0,
          attackHasHit: false,
          swoopDir: nb.facing,
          swoopCooldowns: new Map(),
          reinforcementsSpawned: false,
          strafeSign: 1,
          strafeTimer: 0,
        };
      } else {
        this.subBoss.targetX = nb.x;
        this.subBoss.targetFootY = nb.footY;
        this.subBoss.targetAirY = nb.airY;
        this.subBoss.facing = nb.facing;
        this.subBoss.action = nb.action;
        this.subBoss.cellIdx = nb.cellIdx;
        this.subBoss.hp = nb.hp;
        this.subBoss.maxHp = nb.maxHp;
        this.subBoss.hitFlash = nb.hitFlash;
        this.subBoss.furyMode = nb.furyMode;
        this.subBoss.scale = nb.scale;
        this.subBoss.warnAlert = nb.warnAlert;
        this.subBoss.alpha = nb.alpha;
      }
    } else {
      this.subBoss = null;
    }

    if (pkt.kwid) {
      const nk = pkt.kwid;
      if (this.kwidBoss && !this.kwidBoss.destroyed && nk.destroyed) {
        this.spawnKwidDebris(nk.x, nk.footY);
      }
      this.kwidBoss = {
        x: nk.x,
        footY: nk.footY,
        hp: nk.hp,
        maxHp: nk.maxHp,
        stage: nk.stage,
        shakeTimer: nk.shakeTimer,
        hitFlash: nk.hitFlash,
        destroyed: nk.destroyed,
      };
    } else {
      this.kwidBoss = null;
    }

    // Reconcile Sections 8–9 Final Boss (Técnico de Climatização) & Frozen Pools
    if (pkt.finalBoss) {
      const nf = pkt.finalBoss;
      if (!this.finalBoss) {
        this.finalBoss = {
          x: nf.x,
          footY: nf.footY,
          airY: nf.airY,
          targetX: nf.x,
          targetFootY: nf.footY,
          targetAirY: nf.airY,
          vx: 0,
          vz: 0,
          vy: 0,
          facing: nf.facing,
          action: nf.action,
          actionTimer: 0,
          actionDuration: 0,
          walkTime: 0,
          cellIdx: nf.cellIdx,
          hp: nf.hp,
          maxHp: nf.maxHp,
          bossPhase: nf.bossPhase,
          hitFlash: nf.hitFlash,
          warnAlert: nf.warnAlert,
          alpha: nf.alpha,
          attackCooldown: 0,
          attackHasHit: false,
          shotsRemaining: 0,
          nextShotTimer: 0,
          comboHitsTaken: 0,
          summonTriggered: false,
          poolCooldown: 0,
          strafeSign: 1,
          strafeTimer: 0,
        };
      } else {
        this.finalBoss.targetX = nf.x;
        this.finalBoss.targetFootY = nf.footY;
        this.finalBoss.targetAirY = nf.airY;
        this.finalBoss.facing = nf.facing;
        this.finalBoss.action = nf.action;
        this.finalBoss.cellIdx = nf.cellIdx;
        this.finalBoss.hp = nf.hp;
        this.finalBoss.maxHp = nf.maxHp;
        this.finalBoss.bossPhase = nf.bossPhase;
        this.finalBoss.hitFlash = nf.hitFlash;
        this.finalBoss.warnAlert = nf.warnAlert;
        this.finalBoss.alpha = nf.alpha;
      }
    } else {
      this.finalBoss = null;
    }

    this.icePools = (pkt.icePools ?? []).map((pl) => ({
      id: pl.id,
      x: pl.x,
      footY: pl.footY,
      age: pl.age,
      duration: pl.duration,
    }));

    this.guestVfx = pkt.vfx;
    this.emitHud(pkt.waveLabel);
  }

  private resolvePlayerCells(
    fighterId: FighterId,
    palette: FighterPalette,
    slotId: number
  ): {
    cells: SpriteCell[];
    spriteScale: number;
    paletteVariant: number;
    portraitUrl: string;
    victoryUrl: string;
  } {
    const sprites = this.assets.fighters[fighterId];
    const cfg = getFighterConfig(fighterId);
    const hasNativeP2 = hasNativeAltPalette(fighterId);

    // Check if another active player already uses the same fighter + variant
    const sameUsed = new Set(
      this.players
        .filter((p) => p.slotId !== slotId && p.fighterId === fighterId)
        .map((p) => p.paletteVariant)
    );

    let variant = palette === 'p2' && hasNativeP2 ? 1 : 0;
    if (sameUsed.has(variant)) {
      if (!sameUsed.has(variant === 1 ? 0 : 1)) {
        variant = variant === 1 ? 0 : 1;
      } else {
        let v = 2;
        while (sameUsed.has(v)) v++;
        variant = v;
      }
    }

    if (variant === 0) {
      return {
        cells: sprites.cells,
        spriteScale: sprites.scale,
        paletteVariant: 0,
        portraitUrl: sprites.portraitUrl,
        victoryUrl: sprites.victoryUrl,
      };
    }
    if (variant === 1) {
      return {
        cells: sprites.p2AltCells,
        spriteScale: sprites.p2AltScale,
        paletteVariant: 1,
        portraitUrl: sprites.portraitAltUrl,
        victoryUrl: sprites.victoryAltUrl,
      };
    }

    const customCells = createSkinSafeVariantCells(
      sprites.cells,
      variant,
      cfg.altPaletteMap,
      fighterId
    );
    return {
      cells: customCells,
      spriteScale: sprites.scale,
      paletteVariant: variant,
      portraitUrl: createSkinSafeCellDataUrl(
        sprites.cells[14],
        variant,
        cfg.altPaletteMap,
        fighterId
      ),
      victoryUrl: createSkinSafeCellDataUrl(
        sprites.cells[13],
        variant,
        cfg.altPaletteMap,
        fighterId
      ),
    };
  }

  private spawnPlayer(
    slotId: number,
    fighterId: FighterId,
    palette: FighterPalette,
    x: number,
    footY: number
  ): M16Player {
    const cfg = getFighterConfig(fighterId);
    const resolved = this.resolvePlayerCells(fighterId, palette, slotId);
    const maxHp = 200; // Generous co-op beat 'em up HP pool (Coffee +30% = +60 HP, Marmita +75% = +150 HP)
    const player: M16Player = {
      slotId,
      fighterId,
      palette,
      paletteVariant: resolved.paletteVariant,
      config: cfg,
      cells: resolved.cells,
      spriteScale: resolved.spriteScale,
      portraitUrl: resolved.portraitUrl,
      victoryUrl: resolved.victoryUrl,
      x,
      footY,
      airY: 0,
      targetX: x,
      targetFootY: footY,
      targetAirY: 0,
      remoteCellIdx: null,
      vx: 0,
      vz: 0,
      vy: 0,
      facing: 1,
      grounded: true,
      hp: maxHp,
      displayHp: maxHp,
      maxHp,
      meter: 0,
      downed: false,
      reviveProgress: 0,
      invuln: 1.2,
      hitFlash: 0,
      armorFlash: 0,
      superArmor: false,
      scaleX: 1,
      scaleY: 1,
      action: 'IDLE',
      actionTimer: 0,
      actionDuration: 0,
      moveHasHit: false,
      canCancelWindow: 0,
      chainPunchCount: 0,
      walkTime: 0,
      lastUpTapTime: -10,
      specialDir: 1,
      specialHitCooldown: 0,
      specialHitCooldowns: new Map(),
      specialHitsLanded: 0,
      specialStep: 0,
      specialFlag: false,
      alreadyHitEnemyIds: new Set(),
      combo: 0,
      comboTimer: 0,
      kills: 0,
      damageDealt: 0,
      kwidDamageDealt: 0,
      revivesGiven: 0,
      itemsPicked: 0,
      timesDowned: 0,
      escapedWindow: false,
      chilled: false,
      input: createBlankInput(),
      lastJumpSeq: 0,
      pendingJump: false,
      lastActivityTime: this.elapsedTotal,
    };
    this.players.push(player);
    this.players.sort((a, b) => a.slotId - b.slotId);
    return player;
  }

  private initSnowflakes(): void {
    this.snowflakes = [];
    for (let i = 0; i < 44; i++) {
      this.snowflakes.push({
        x: Math.random() * CANVAS_WIDTH,
        y: Math.random() * CANVAS_HEIGHT,
        vx: -26 - Math.random() * 44,
        vy: 58 + Math.random() * 78,
        size: i % 3 === 0 ? 6 : 4,
      });
    }
  }

  private setupStageGeometry(idx: number): void {
    this.sectionIndex = clamp(idx, 0, MISSION_16C_STAGES.length - 1);
    this.stage = MISSION_16C_STAGES[this.sectionIndex];
    this.net.currentSectionIndex = this.sectionIndex;
    this.floorMinY = Math.round(CANVAS_HEIGHT * this.stage.floorMinY);
    this.floorMaxY = Math.round(CANVAS_HEIGHT * this.stage.floorMaxY);

    if (this.stage.worldWidth === 'from_image') {
      const img =
        this.stage.bgKind === 'quinto'
          ? this.assets.arenas.quinto
          : this.assets.arenas.escritorio;
      const ratio =
        img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 16 / 9;
      this.worldWidth = Math.max(CANVAS_WIDTH, Math.round(CANVAS_HEIGHT * ratio));
    } else {
      this.worldWidth = Math.max(CANVAS_WIDTH, this.stage.worldWidth);
    }

    const isRtl = this.stage.direction === 'rtl';
    this.cameraMinX = 0;
    this.cameraMaxX = Math.max(0, this.worldWidth - CANVAS_WIDTH);
    this.cameraX = isRtl ? this.cameraMaxX : 0;

    if (this.stage.finalBossPhase === 2) {
      this.initSnowflakes();
    } else {
      this.snowflakes = [];
    }
  }

  private loadSection(idx: number, fullHealPlayers: boolean): void {
    this.setupStageGeometry(idx);
    this.enemies = [];
    this.subBoss = null;
    this.kwidBoss = null;
    this.finalBoss = null;
    this.icePools = [];
    this.finalBossTransitionTimer = 0;
    this.finalBossSlowMoTimer = 0;
    this.finalBossVictoryDelay = 0;
    this.kwidAutoExplodeTimer = 0;
    this.bossClearDelay = 0;
    this.aiDirector.reset();
    this.items = [];
    this.projectiles = [];
    this.vfx = [];
    this.glassShards = [];
    this.pendingSpawns = [];
    this.waveIndex = 0;
    this.waveStarted = false;
    this.waveElapsed = 0;
    this.goArrowActive = false;
    this.elevatorLeftOpen = false;
    this.elevatorRightOpen = false;
    this.elevatorCloseTimer = 0;
    this.windowBroken = false;
    this.windowReady = false;
    this.windowEscapeTimer = 0;

    // Place destructible office / street / park props
    this.props = this.stage.props.map((pr) => ({
      id: this.nextEntityId++,
      kind: pr.kind,
      x: Math.round(clamp(pr.xRatio * this.worldWidth, 140, this.worldWidth - 150)),
      footY: Math.round(
        this.floorMinY + pr.laneRatio * (this.floorMaxY - this.floorMinY)
      ),
      broken: false,
      hitFlash: 0,
      drop: pr.drop,
    }));

    // Section 6: Parking Lot Dual Sub-Boss (Angolek P2 + White Kwid)
    if (this.stage.subBossParking) {
      this.furyRouteBonus = false;
      const playerCount = Math.max(1, this.players.length);
      const hpScale = 1 + (playerCount - 1) * 0.45;
      const kwidMaxHp = Math.round(320 * hpScale);
      const bossMaxHp = Math.round(340 * hpScale);

      this.kwidBoss = {
        x: 735,
        footY: Math.round(clamp(590, this.floorMinY + 26, this.floorMaxY - 36)),
        hp: kwidMaxHp,
        maxHp: kwidMaxHp,
        stage: 0,
        shakeTimer: 0,
        hitFlash: 0,
        destroyed: false,
      };

      this.subBoss = {
        x: 1030,
        footY: Math.round(clamp(624, this.floorMinY + 40, this.floorMaxY - 22)),
        airY: 0,
        targetX: 1030,
        targetFootY: 624,
        targetAirY: 0,
        vx: 0,
        vz: 0,
        vy: 0,
        facing: -1,
        action: 'IDLE',
        actionTimer: 0,
        actionDuration: 0,
        walkTime: 0,
        cellIdx: 0,
        hp: bossMaxHp,
        maxHp: bossMaxHp,
        hitFlash: 0,
        furyMode: false,
        scale: 0.9,
        warnAlert: false,
        alpha: 1,
        attackCooldown: 1.0,
        attackHasHit: false,
        swoopDir: -1,
        swoopCooldowns: new Map(),
        reinforcementsSpawned: false,
        strafeSign: 1,
        strafeTimer: 1.2,
      };
    }

    // Sections 8 & 9: Final Boss — Técnico de Climatização (Phase 1 Dia / Phase 2 Noite Turbo)
    if (this.stage.finalBossPhase) {
      const bossPhase = this.stage.finalBossPhase;
      const playerCount = Math.max(1, this.players.length);
      const hpScale = 1 + (playerCount - 1) * 0.45;
      const bossMaxHp = Math.round((bossPhase === 2 ? 620 : 520) * hpScale);
      const bossFootY = Math.round(
        clamp(622, this.floorMinY + 36, this.floorMaxY - 22)
      );
      this.finalBoss = {
        x: 980,
        footY: bossFootY,
        airY: 0,
        targetX: 980,
        targetFootY: bossFootY,
        targetAirY: 0,
        vx: 0,
        vz: 0,
        vy: 0,
        facing: -1,
        action: 'IDLE',
        actionTimer: 0,
        actionDuration: 0,
        walkTime: 0,
        cellIdx: 0,
        hp: bossMaxHp,
        maxHp: bossMaxHp,
        bossPhase,
        hitFlash: 0,
        warnAlert: false,
        alpha: 1,
        attackCooldown: bossPhase === 2 ? 0.85 : 1.05,
        attackHasHit: false,
        shotsRemaining: 0,
        nextShotTimer: 0,
        comboHitsTaken: 0,
        summonTriggered: false,
        poolCooldown: 2.2,
        strafeSign: 1,
        strafeTimer: 1.2,
      };
    }

    // Position players cleanly (RTL spawns on right facing left; LTR spawns on left facing right)
    const midY = (this.floorMinY + this.floorMaxY) * 0.52;
    const isSkyDrop = Boolean(this.stage.landingDrop);
    const isRtl = this.stage.direction === 'rtl';
    this.players.forEach((p, i) => {
      p.x = isRtl
        ? this.worldWidth - 150 - (i % 3) * 68
        : 150 + (i % 3) * 68;
      p.footY = clamp(
        midY + (i < 3 ? -32 : 34) + (i % 3) * 10,
        this.floorMinY + 14,
        this.floorMaxY - 14
      );
      p.airY = isSkyDrop ? -280 - i * 36 : 0;
      p.vx = 0;
      p.vz = 0;
      p.vy = isSkyDrop ? 160 : 0;
      p.grounded = !isSkyDrop;
      p.facing = isRtl ? -1 : 1;
      p.action = isSkyDrop ? 'JUMP' : 'IDLE';
      p.actionTimer = 0;
      p.actionDuration = 0;
      p.superArmor = false;
      p.downed = false;
      p.chilled = false;
      p.reviveProgress = 0;
      p.invuln = isSkyDrop ? 1.8 : 1.4;
      p.escapedWindow = false;
      if (fullHealPlayers || p.hp <= 0) {
        p.hp = p.maxHp;
        p.displayHp = p.maxHp;
      } else {
        // Carry over HP + refreshing +20% bonus between sections!
        p.hp = Math.min(p.maxHp, Math.round(p.hp + p.maxHp * 0.2));
        p.displayHp = p.hp;
      }
    });

    this.phase = 'INTRO';
    this.phaseTimer = isSkyDrop ? 1.85 : 1.65;
    this.teamWipeDelay = 0;
    this.gameOverTriggered = false;
    this.bannerText = `TRECHO ${this.stage.sectionNumber}: ${this.stage.name}`;
    this.bannerSub = this.stage.subtitle;
    this.bannerTimer = 2.2;
    this.queueSfx('round');
  }

  private executeContinue(): void {
    this.continuesUsed += 1;
    this.teamWipeDelay = 0;
    this.gameOverTriggered = false;
    this.queueSfx('fight');
    this.showToast('CONTINUE! VAMOS LA!');
    this.loadSection(this.sectionIndex, true);
    this.emitHud();
    this.broadcastSnapshot();
  }

  private showToast(msg: string): void {
    this.toastText = msg;
    this.toastTimer = 2.6;
  }

  private triggerSuperBanner(text: string): void {
    this.superBanner = text;
    this.superBannerTimer = 1.35;
  }

  private update(dt: number): void {
    // Update cosmetic shards & Trecho 9 pixel snowflakes even for guest
    for (let i = this.glassShards.length - 1; i >= 0; i--) {
      const sh = this.glassShards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 1250 * dt;
      sh.rot += sh.vrot * dt;
      sh.life -= dt;
      if (sh.life <= 0) this.glassShards.splice(i, 1);
    }
    for (const fl of this.snowflakes) {
      fl.x += fl.vx * dt;
      fl.y += fl.vy * dt;
      if (fl.y > CANVAS_HEIGHT + 8) {
        fl.y = -8;
        fl.x = Math.random() * CANVAS_WIDTH;
      }
      if (fl.x < -8) {
        fl.x = CANVAS_WIDTH + 8;
      }
    }

    if (this.role === 'guest') {
      this.updateGuestInterpolation(dt);
      this.updateCamera(dt);
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.08) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
      return;
    }

    // Host pause pauses solo play; in co-op with guests, simulation keeps running smoothly
    if (this.paused && this.players.length <= 1) {
      this.input.consumeFrameEdges();
      return;
    }

    this.elapsedTotal += dt;

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0 && this.phase === 'PLAYING') {
        this.bannerText = null;
        this.bannerSub = null;
      }
    }
    if (this.superBannerTimer > 0) {
      this.superBannerTimer = Math.max(0, this.superBannerTimer - dt);
      if (this.superBannerTimer === 0) this.superBanner = null;
    }
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) this.toastText = null;
    }
    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - dt * 28);
    }
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 2.4);
    }

    // Anti-AFK (30s) check for guests P2..P6 during active mission
    if (this.phase === 'PLAYING' || this.phase === 'INTRO') {
      for (const p of [...this.players]) {
        if (p.slotId === 1) continue;
        if (this.elapsedTotal - p.lastActivityTime >= AFK_TIMEOUT_SEC) {
          this.net.kickGuestAfk(p.slotId, 'REMOVIDO POR INATIVIDADE (30s)');
          this.players = this.players.filter((x) => x.slotId !== p.slotId);
          this.showToast(`${p.config.shortName} REMOVIDO (AFK)`);
        }
      }
    }

    // Phase state machine
    if (this.phase === 'INTRO') {
      // Animate players dropping from the 5th-floor window onto Rua de Itajaí!
      for (const p of this.players) {
        p.scaleX += (1 - p.scaleX) * Math.min(1, dt * 14);
        p.scaleY += (1 - p.scaleY) * Math.min(1, dt * 14);
        if (!p.grounded || p.airY < 0) {
          p.vy += GRAVITY * dt;
          p.airY += p.vy * dt;
          if (p.airY >= 0) {
            p.airY = 0;
            p.vy = 0;
            p.grounded = true;
            p.action = 'IDLE';
            p.scaleX = 1.18;
            p.scaleY = 0.84;
            this.queueSfx('land');
            this.screenShake = Math.max(this.screenShake, 6);
          }
        }
      }

      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        for (const p of this.players) {
          p.airY = 0;
          p.vy = 0;
          p.grounded = true;
          if (p.action === 'JUMP') p.action = 'IDLE';
        }
        this.phase = 'PLAYING';
        this.bannerText = null;
        this.bannerSub = null;
        this.queueSfx('fight');
      }
    } else if (this.phase === 'CONTINUE') {
      this.continueTimer = Math.max(0, this.continueTimer - dt);
      const whole = Math.ceil(this.continueTimer);
      if (whole < this.lastContinueWhole && whole > 0) {
        this.lastContinueWhole = whole;
        this.queueSfx('continueTick');
      }
      if (this.continueTimer <= 0 && !this.gameOverTriggered) {
        this.gameOverTriggered = true;
        this.finishAct(false);
      }
    } else if (this.phase === 'SECTION_CLEAR') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.sectionIndex + 1 < MISSION_16C_STAGES.length) {
          this.loadSection(this.sectionIndex + 1, false);
        } else {
          this.finishAct(true);
        }
      }
    } else if (this.phase === 'WINDOW_ESCAPE') {
      this.windowEscapeTimer -= dt;
      for (const p of this.players) {
        p.x += 430 * dt;
        p.airY = Math.min(0, p.airY - 140 * dt);
        p.action = 'JUMP';
        p.facing = 1;
        p.escapedWindow = true;
      }
      if (this.windowEscapeTimer <= 0) {
        if (this.sectionIndex + 1 < MISSION_16C_STAGES.length) {
          this.loadSection(this.sectionIndex + 1, false);
        } else {
          this.finishAct(true);
        }
      }
    } else if (this.phase === 'PLAYING') {
      let simDt = dt;
      if (this.finalBossSlowMoTimer > 0) {
        this.finalBossSlowMoTimer = Math.max(0, this.finalBossSlowMoTimer - dt);
        simDt = dt * 0.28;
      }
      this.updatePlayers(simDt);
      const anyLiving = this.getLivingPlayers().length > 0;
      if (anyLiving) {
        this.updateWavesAndProgression(simDt);
      }
      this.updateEnemies(simDt);
      if (this.stage.subBossParking) {
        this.updateSubBossAndKwid(simDt);
      }
      if (this.stage.finalBossPhase) {
        this.updateFinalBossAndIcePools(simDt, dt);
      }
      if (anyLiving) {
        this.updateProjectiles(simDt);
      } else {
        this.projectiles.length = 0;
      }
      this.updateVfx(simDt);
      this.updateItemsAndRevives(simDt);
      this.checkTeamWipe(dt);
    }

    // Always consume P1 local frame edges + guest edges
    this.input.consumeFrameEdges();
    for (const p of this.players) {
      if (p.slotId !== 1) {
        InputManager.consumePlayerEdges(p.input);
      }
    }

    this.updateCamera(dt);

    // Broadcast authoritative snapshot (~28 Hz) to all connected guests
    this.netBroadcastAccum += dt;
    if (this.netBroadcastAccum >= NET_BROADCAST_INTERVAL) {
      this.netBroadcastAccum = 0;
      this.broadcastSnapshot();
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.08) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private updateGuestInterpolation(dt: number): void {
    const lerp = Math.min(1, dt * 18);
    for (const p of this.players) {
      p.x += (p.targetX - p.x) * lerp;
      p.footY += (p.targetFootY - p.footY) * lerp;
      p.airY += (p.targetAirY - p.airY) * lerp;
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.armorFlash > 0) p.armorFlash = Math.max(0, p.armorFlash - dt);
    }
    for (const e of this.enemies) {
      e.x += (e.targetX - e.x) * lerp;
      e.footY += (e.targetFootY - e.footY) * lerp;
      e.airY += (e.targetAirY - e.airY) * lerp;
    }
    if (this.subBoss) {
      this.subBoss.x += (this.subBoss.targetX - this.subBoss.x) * lerp;
      this.subBoss.footY += (this.subBoss.targetFootY - this.subBoss.footY) * lerp;
      this.subBoss.airY += (this.subBoss.targetAirY - this.subBoss.airY) * lerp;
      if (this.subBoss.hitFlash > 0) {
        this.subBoss.hitFlash = Math.max(0, this.subBoss.hitFlash - dt);
      }
    }
    if (this.kwidBoss) {
      if (this.kwidBoss.shakeTimer > 0) {
        this.kwidBoss.shakeTimer = Math.max(0, this.kwidBoss.shakeTimer - dt);
      }
      if (this.kwidBoss.hitFlash > 0) {
        this.kwidBoss.hitFlash = Math.max(0, this.kwidBoss.hitFlash - dt);
      }
    }
    if (this.finalBoss) {
      this.finalBoss.x += (this.finalBoss.targetX - this.finalBoss.x) * lerp;
      this.finalBoss.footY +=
        (this.finalBoss.targetFootY - this.finalBoss.footY) * lerp;
      this.finalBoss.airY +=
        (this.finalBoss.targetAirY - this.finalBoss.airY) * lerp;
      if (this.finalBoss.hitFlash > 0) {
        this.finalBoss.hitFlash = Math.max(0, this.finalBoss.hitFlash - dt);
      }
    }
    for (const pl of this.icePools) {
      pl.age += dt;
    }
    for (const it of this.items) {
      it.bobPhase += dt * 5;
    }
  }

  private updateCamera(dt: number): void {
    const me =
      this.players.find((p) => p.slotId === this.localSlotId) ?? this.players[0];
    if (!me) return;
    const isRtl = this.stage.direction === 'rtl';
    const desired = clamp(
      me.x - CANVAS_WIDTH * (isRtl ? 0.56 : 0.44),
      this.cameraMinX,
      Math.max(this.cameraMinX, this.cameraMaxX)
    );
    this.cameraX += (desired - this.cameraX) * Math.min(1, dt * 9);
  }

  private getLivingPlayers(): M16Player[] {
    return this.players.filter((p) => !p.downed);
  }

  private updatePlayers(dt: number): void {
    // Compute group tether bounds when 2+ living players are present
    this.tetherBlockedSlots.clear();
    this.tetherLaggingSlots.clear();
    let minActiveX = Infinity;
    let maxActiveX = -Infinity;
    const activeForTether =
      this.getLivingPlayers().length > 0 ? this.getLivingPlayers() : this.players;
    for (const p of activeForTether) {
      if (p.x < minActiveX) minActiveX = p.x;
      if (p.x > maxActiveX) maxActiveX = p.x;
    }
    const useTether = activeForTether.length >= 2;

    for (const p of this.players) {
      const inp = p.slotId === 1 ? this.input.p1 : p.input;
      if (p.displayHp > p.hp) {
        p.displayHp = Math.max(p.hp, p.displayHp - dt * 55);
      } else {
        p.displayHp = p.hp;
      }
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.armorFlash > 0) p.armorFlash = Math.max(0, p.armorFlash - dt);
      if (p.comboTimer > 0) {
        p.comboTimer -= dt;
        if (p.comboTimer <= 0) p.combo = 0;
      }
      p.scaleX += (1 - p.scaleX) * Math.min(1, dt * 14);
      p.scaleY += (1 - p.scaleY) * Math.min(1, dt * 14);

      // Safety invariant: any player at <= 0 HP is always downed/KO
      if (p.hp <= 0 && !p.downed) {
        p.hp = 0;
        p.downed = true;
        p.action = 'KO';
        p.superArmor = false;
      }

      if (p.downed) {
        p.action = 'KO';
        p.superArmor = false;
        p.vx *= 0.8;
        p.vz = 0;
        if (!p.grounded) {
          p.vy += GRAVITY * dt;
          p.airY += p.vy * dt;
          if (p.airY >= 0) {
            p.airY = 0;
            p.vy = 0;
            p.grounded = true;
          }
        }
        continue;
      }

      // Passive tiny meter trickle so players stay engaged
      p.meter = Math.min(100, p.meter + dt * 1.2);

      // Jump detection (↑↑ double-tap OR kick+heavy chord)
      const now = performance.now() / 1000;
      let jumpTriggered = false;
      if (p.slotId === 1) {
        if (inp.justPressed.up) {
          if (now - p.lastUpTapTime <= DOUBLE_TAP_UP_WINDOW) {
            jumpTriggered = true;
            p.lastUpTapTime = -10;
          } else {
            p.lastUpTapTime = now;
          }
        }
        if (
          (inp.justPressed.kick &&
            (inp.held.heavy || now - inp.lastPressTime.heavy < CHORD_WINDOW)) ||
          (inp.justPressed.heavy &&
            (inp.held.kick || now - inp.lastPressTime.kick < CHORD_WINDOW))
        ) {
          jumpTriggered = true;
        }
      } else if (p.pendingJump) {
        jumpTriggered = true;
        p.pendingJump = false;
      }

      // Omni-directional Guard detection (PUNCH + KICK chord with 75ms/chord tolerance, matching ffaEngine.ts)
      const guardHeld =
        (inp.held.punch && inp.held.kick) ||
        (inp.justPressed.punch &&
          (inp.held.kick || now - inp.lastPressTime.kick < CHORD_WINDOW)) ||
        (inp.justPressed.kick &&
          (inp.held.punch || now - inp.lastPressTime.punch < CHORD_WINDOW));

      // 75ms startup lenience: pressing SOCO + CHUTE 1 frame apart immediately cancels fresh unhit PUNCH/KICK into GUARD!
      if (
        p.grounded &&
        guardHeld &&
        (p.action === 'IDLE' ||
          p.action === 'WALK_FWD' ||
          p.action === 'WALK_BACK' ||
          p.action === 'GUARD' ||
          ((p.action === 'PUNCH' || p.action === 'KICK') &&
            !p.moveHasHit &&
            p.actionTimer < 0.075))
      ) {
        p.action = 'GUARD';
        p.actionTimer = 0;
        p.actionDuration = 0.22;
        p.canCancelWindow = 0;
        p.chainPunchCount = 0;
        p.vx = 0;
        p.vz = 0;
      }

      const isBusy =
        p.action === 'PUNCH' ||
        p.action === 'KICK' ||
        p.action === 'HEAVY' ||
        p.action === 'SPECIAL_1' ||
        p.action === 'SPECIAL_2' ||
        p.action === 'HURT';

      // Advance active move / special / hurt timer
      if (isBusy) {
        p.actionTimer += dt;
        if (p.canCancelWindow > 0) p.canCancelWindow -= dt;

        if (p.action === 'SPECIAL_1') {
          this.updatePlayerSpecial1(p, dt);
        } else if (p.action === 'SPECIAL_2') {
          this.updatePlayerSpecial2(p, dt);
        } else if (
          p.action === 'PUNCH' ||
          p.action === 'KICK' ||
          p.action === 'HEAVY'
        ) {
          // 110ms chord startup lenience: pressing △ slightly before ○ still fires 100% Super!
          if (
            p.action === 'HEAVY' &&
            p.actionTimer <= 0.11 &&
            p.meter >= 100 &&
            p.grounded &&
            InputManager.isSuperRequested(inp)
          ) {
            this.startPlayerSpecial2(p);
            continue;
          }
          this.updatePlayerNormalAttack(p);
          // Hit-cancel window: auto-Super at 100% on SPECIAL, or PUNCH -> PUNCH (x2) -> KICK -> HEAVY!
          if (p.moveHasHit && p.canCancelWindow > 0) {
            if (
              p.grounded &&
              (inp.justPressed.special ||
                (p.meter >= 100 && InputManager.isSuperRequested(inp)))
            ) {
              if (p.meter >= 100) {
                this.startPlayerSpecial2(p);
                continue;
              }
              if (p.meter >= 50) {
                this.startPlayerSpecial1(p);
                continue;
              }
            }
            if (p.action === 'PUNCH') {
              if (inp.justPressed.kick) {
                this.startNormalAttack(p, 'KICK', true);
                continue;
              }
              if (inp.justPressed.punch && p.chainPunchCount < 2) {
                this.startNormalAttack(p, 'PUNCH', true);
                continue;
              }
              if (inp.justPressed.heavy && p.grounded) {
                this.startNormalAttack(p, 'HEAVY', true);
                continue;
              }
            } else if (p.action === 'KICK') {
              if (inp.justPressed.heavy && p.grounded) {
                this.startNormalAttack(p, 'HEAVY', true);
                continue;
              }
            }
          }
        }

        if (p.actionTimer >= p.actionDuration) {
          const wasAngolekSuper =
            p.action === 'SPECIAL_2' && p.fighterId === 'angolek';
          if (wasAngolekSuper) {
            p.airY = 0;
            p.vy = 0;
            p.grounded = true;
            p.scaleX = 1.12;
            p.scaleY = 0.88;
            this.queueSfx('land');
          }
          p.action = p.grounded ? 'IDLE' : 'JUMP';
          p.actionTimer = 0;
          p.actionDuration = 0;
          p.canCancelWindow = 0;
          p.chainPunchCount = 0;
          p.superArmor = false;
          p.vx = 0;
        }
      }

      // Free movement & combat triggers when not locked in move
      const canAct =
        p.action === 'IDLE' ||
        p.action === 'WALK_FWD' ||
        p.action === 'WALK_BACK' ||
        p.action === 'JUMP' ||
        p.action === 'GUARD';

      if (canAct) {
        const specialTriggered =
          p.grounded &&
          (inp.justPressed.special ||
            (p.meter >= 100 && InputManager.isSuperRequested(inp)));
        if (specialTriggered && p.meter >= 100) {
          this.startPlayerSpecial2(p);
        } else if (specialTriggered && p.meter >= 50) {
          this.startPlayerSpecial1(p);
        } else if (guardHeld && p.grounded) {
          p.action = 'GUARD';
          p.vx = 0;
          p.vz = 0;
        } else if (jumpTriggered && p.grounded) {
          p.grounded = false;
          p.vy = p.config.jumpVelocity;
          p.action = 'JUMP';
          p.chainPunchCount = 0;
          p.scaleX = 0.88;
          p.scaleY = 1.14;
          this.queueSfx('jump');
        } else if (inp.justPressed.heavy && !guardHeld) {
          this.startNormalAttack(p, 'HEAVY', false);
        } else if (inp.justPressed.kick && !guardHeld) {
          this.startNormalAttack(p, 'KICK', false);
        } else if (inp.justPressed.punch && !guardHeld) {
          this.startNormalAttack(p, 'PUNCH', false);
        } else {
          // Check Trecho 9 Frozen Ground Pool chill (-45% walk speed while grounded on pool; jump escapes!)
          p.chilled = false;
          if (p.grounded && this.icePools.length > 0) {
            for (const pool of this.icePools) {
              if (
                Math.abs(p.x - pool.x) < 88 &&
                Math.abs(p.footY - pool.footY) < 32
              ) {
                p.chilled = true;
                break;
              }
            }
          }
          const chillMult = p.chilled ? 0.55 : 1.0;
          const moveX = (inp.held.right ? 1 : 0) - (inp.held.left ? 1 : 0);
          const moveZ = (inp.held.down ? 1 : 0) - (inp.held.up ? 1 : 0);
          p.vx = moveX * p.config.walkSpeed * 1.08 * chillMult;
          p.vz = moveZ * p.config.walkSpeed * 0.58 * chillMult;
          if (moveX !== 0) p.facing = moveX > 0 ? 1 : -1;
          if (p.grounded) {
            if (moveX !== 0 || moveZ !== 0) {
              p.action = 'WALK_FWD';
              p.walkTime += dt * chillMult;
            } else {
              p.action = 'IDLE';
            }
          }
        }
      }

      if (!p.grounded) {
        p.chilled = false;
      }

      // Integrate physics
      p.x += p.vx * dt;
      p.footY = clamp(p.footY + p.vz * dt, this.floorMinY, this.floorMaxY);

      if (!p.grounded && !(p.action === 'SPECIAL_2' && p.fighterId === 'angolek')) {
        p.vy += GRAVITY * dt;
        p.airY += p.vy * dt;
        if (p.airY >= 0) {
          p.airY = 0;
          p.vy = 0;
          p.grounded = true;
          p.scaleX = 1.12;
          p.scaleY = 0.88;
          this.queueSfx('land');
          if (p.action === 'JUMP') p.action = 'IDLE';
        }
      }

      // Stage & active wave camera-lock bounds
      const minXBound = Math.max(70, this.cameraMinX + 60);
      const maxXBound = Math.min(
        this.worldWidth - 70,
        this.cameraMaxX + CANVAS_WIDTH - 60
      );
      p.x = clamp(p.x, minXBound, maxXBound);

      // Soft 1000px Co-op Group Tether (mirrored for RTL Trecho 7 Parque Beira-Rio!)
      if (useTether) {
        if (this.stage.direction === 'rtl') {
          const tetherFloor = maxActiveX - TETHER_MAX_GAP;
          if (p.x < tetherFloor) {
            p.x = tetherFloor;
            this.tetherBlockedSlots.add(p.slotId);
          }
          if (p.x - minActiveX > 520 && p.x > minActiveX + 420) {
            this.tetherLaggingSlots.add(p.slotId);
          }
        } else {
          const tetherCap = minActiveX + TETHER_MAX_GAP;
          if (p.x > tetherCap) {
            p.x = tetherCap;
            this.tetherBlockedSlots.add(p.slotId);
          }
          if (maxActiveX - p.x > 520 && p.x < maxActiveX - 420) {
            this.tetherLaggingSlots.add(p.slotId);
          }
        }
      }

      // Check final window trigger in Trecho 4
      if (this.stage.windowEscape && this.windowReady && !this.windowBroken) {
        const nearWindow = p.x >= this.worldWidth - 135;
        const attackingWindow =
          p.x >= this.worldWidth - 260 &&
          (p.action === 'PUNCH' ||
            p.action === 'KICK' ||
            p.action === 'HEAVY' ||
            p.action === 'SPECIAL_1' ||
            p.action === 'SPECIAL_2');
        if (nearWindow || attackingWindow) {
          this.triggerWindowBreakEscape();
        }
      }
    }
  }

  private getMoveSpec(p: M16Player, act: 'PUNCH' | 'KICK' | 'HEAVY'): MoveSpec {
    if (act === 'PUNCH') return p.config.moves.punch;
    if (act === 'KICK') return p.config.moves.kick;
    return p.config.moves.heavy;
  }

  private startNormalAttack(
    p: M16Player,
    act: 'PUNCH' | 'KICK' | 'HEAVY',
    isChain = false
  ): void {
    const spec = this.getMoveSpec(p, act);
    p.action = act;
    p.actionTimer = 0;
    p.actionDuration = spec.startup + spec.active + spec.recovery;
    p.moveHasHit = false;
    p.canCancelWindow = 0;
    p.chainPunchCount =
      act === 'PUNCH' ? (isChain ? p.chainPunchCount + 1 : 1) : 0;
    p.alreadyHitEnemyIds.clear();
    if (p.grounded) {
      p.vx = p.facing * (act === 'HEAVY' ? 85 : 35);
      p.vz = 0;
    }
    this.queueSfx('whiff');
  }

  private updatePlayerNormalAttack(p: M16Player): void {
    const act = p.action as 'PUNCH' | 'KICK' | 'HEAVY';
    const spec = this.getMoveSpec(p, act);
    if (p.actionTimer < spec.startup || p.actionTimer > spec.startup + spec.active) {
      if (p.grounded) p.vx *= 0.85;
      return;
    }
    const reachX = spec.rangeX + 26;
    const hitCenterX = p.x + p.facing * (reachX * 0.55);

    // Hit enemies (multi-hit cleave across overlapping enemies in beat 'em up!)
    for (const e of this.enemies) {
      if (!this.isEnemyHittable(e) || p.alreadyHitEnemyIds.has(e.id)) continue;
      if (Math.abs(e.footY - p.footY) > DEPTH_TOLERANCE) continue;
      const dx = (e.x - p.x) * p.facing;
      if (dx < -35 || dx > reachX) continue;
      p.alreadyHitEnemyIds.add(e.id);
      this.damageEnemy(
        e,
        p,
        spec.damage * 1.45,
        spec.knockbackX * 0.65,
        spec.isHeavy ? -240 : 0,
        spec.hitstun + 0.14,
        act === 'HEAVY' ? 'heavy' : act === 'KICK' ? 'kick' : 'punch'
      );
      p.meter = Math.min(100, p.meter + spec.meterGainHit * 0.85);
      p.canCancelWindow = COMBO_CANCEL_WINDOW;
      p.moveHasHit = true;
    }

    // Hit Sub-Boss Angolek P2
    if (
      this.subBoss &&
      this.subBoss.action !== 'KO' &&
      !p.alreadyHitEnemyIds.has(SUB_BOSS_ID)
    ) {
      const sb = this.subBoss;
      const dx = (sb.x - p.x) * p.facing;
      if (
        Math.abs(sb.footY - p.footY) <= DEPTH_TOLERANCE + 10 &&
        dx >= -40 &&
        dx <= reachX + 16
      ) {
        p.alreadyHitEnemyIds.add(SUB_BOSS_ID);
        this.damageSubBoss(
          p,
          spec.damage * 1.35,
          spec.knockbackX * 0.5,
          spec.isHeavy ? -190 : 0,
          spec.hitstun * 0.75,
          act === 'HEAVY' ? 'heavy' : act === 'KICK' ? 'kick' : 'punch'
        );
        p.meter = Math.min(100, p.meter + spec.meterGainHit * 0.9);
        p.canCancelWindow = COMBO_CANCEL_WINDOW;
        p.moveHasHit = true;
      }
    }

    // Hit White Kwid Boss
    if (
      this.kwidBoss &&
      !this.kwidBoss.destroyed &&
      !p.alreadyHitEnemyIds.has(KWID_BOSS_ID)
    ) {
      const kw = this.kwidBoss;
      if (
        Math.abs(kw.footY - p.footY) <= DEPTH_TOLERANCE + 30 &&
        Math.abs(hitCenterX - kw.x) <= KWID_TARGET_WIDTH * 0.46 + reachX * 0.45
      ) {
        p.alreadyHitEnemyIds.add(KWID_BOSS_ID);
        this.damageKwid(
          p,
          spec.damage * 1.45,
          act === 'HEAVY' ? 'heavy' : act === 'KICK' ? 'kick' : 'punch'
        );
        p.meter = Math.min(100, p.meter + spec.meterGainHit * 0.75);
        p.canCancelWindow = COMBO_CANCEL_WINDOW;
        p.moveHasHit = true;
      }
    }

    // Hit Final Boss (Técnico de Climatização)
    if (
      this.finalBoss &&
      this.finalBoss.action !== 'KO' &&
      this.finalBoss.action !== 'TAUNT' &&
      !p.alreadyHitEnemyIds.has(FINAL_BOSS_ID)
    ) {
      const fb = this.finalBoss;
      const dx = (fb.x - p.x) * p.facing;
      if (
        Math.abs(fb.footY - p.footY) <= DEPTH_TOLERANCE + 14 &&
        dx >= -44 &&
        dx <= reachX + 20
      ) {
        p.alreadyHitEnemyIds.add(FINAL_BOSS_ID);
        this.damageFinalBoss(
          p,
          spec.damage * 1.35,
          spec.knockbackX * 0.45,
          spec.isHeavy ? -160 : 0,
          spec.hitstun * 0.7,
          act === 'HEAVY' ? 'heavy' : act === 'KICK' ? 'kick' : 'punch'
        );
        p.meter = Math.min(100, p.meter + spec.meterGainHit * 0.9);
        p.canCancelWindow = COMBO_CANCEL_WINDOW;
        p.moveHasHit = true;
      }
    }

    // Hit destructible office/street props
    for (const pr of this.props) {
      if (pr.broken) continue;
      if (Math.abs(pr.footY - p.footY) > DEPTH_TOLERANCE + 10) continue;
      if (Math.abs(pr.x - hitCenterX) > reachX * 0.65) continue;
      this.breakProp(pr);
    }
  }

  private startPlayerSpecial1(p: M16Player): void {
    p.meter = Math.max(0, p.meter - 50);
    p.action = 'SPECIAL_1';
    p.actionTimer = 0;
    p.specialDir = p.facing;
    p.specialHitCooldown = 0;
    p.specialHitCooldowns.clear();
    p.specialHitsLanded = 0;
    p.specialStep = 0;
    p.specialFlag = false;
    p.canCancelWindow = 0;
    p.chainPunchCount = 0;
    p.alreadyHitEnemyIds.clear();
    p.vx = 0;
    p.vz = 0;

    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;

    switch (p.fighterId) {
      case 'will':
        p.actionDuration = 0.68;
        this.queueSfx('broom');
        break;
      case 'gabriel': {
        p.actionDuration = 0.56;
        this.queueSfx('flute');
        // 5 rats spawn behind/in line with Gabriel forming a clean spaced row on the ground
        const originX = p.x - p.facing * 90;
        for (let i = 0; i < 5; i++) {
          this.spawnVfx({
            t: 'RAT',
            ownerSlot: p.slotId,
            x: originX - p.facing * (i * 38),
            y: p.footY,
            footY: p.footY,
            vx: p.facing * (760 + (i % 2) * 45),
            vy: 0,
            facing: p.facing,
            scale: 1.0,
            delay: i * 0.13,
            duration: 2.0,
            damage: 14,
            hitsRemaining: 1,
          });
        }
        break;
      }
      case 'caio':
        p.actionDuration = 0.58;
        this.queueSfx('whiff');
        break;
      case 'paulo': {
        // 5 PPT slides enter staggered via delay from the rear edge of the visible camera in back/front layers
        p.actionDuration = 0.62;
        this.queueSfx('ppt');
        const startX =
          p.facing === 1 ? this.cameraX - 95 : this.cameraX + CANVAS_WIDTH + 95;
        const heights = [-210, -145, -180, -105, -130];
        for (let i = 0; i < 5; i++) {
          this.spawnVfx({
            t: 'PPT',
            ownerSlot: p.slotId,
            x: startX,
            y: p.footY + heights[i],
            footY: p.footY,
            vx: p.facing * 920,
            vy: 0,
            facing: p.facing,
            scale: 1.0,
            idx: i % 2 === 0 ? 1 : 2,
            layer: i % 2 === 0 ? 'back' : 'front',
            rot: (i % 2 === 0 ? -0.04 : 0.04) * p.facing,
            w: 158,
            h: 112,
            delay: i * 0.13,
            duration: 2.6,
            damage: 14,
            hitsRemaining: 2,
          });
        }
        break;
      }
      case 'edgar': {
        // 3 CCTV cameras pinned to the current visible camera edges, tracking target & firing real laser sprites
        p.actionDuration = 0.72;
        this.queueSfx('cctvBeep');
        const camCenterX = camLeft + CANVAS_WIDTH / 2;
        const camConfigs: Array<{
          mount: 'left' | 'top' | 'right';
          x: number;
          y: number;
          facing: 1 | -1;
          aimDuration: number;
        }> = [
          { mount: 'left', x: camLeft + 76, y: 210, facing: 1, aimDuration: 0.34 },
          {
            mount: 'top',
            x: camCenterX,
            y: 112,
            facing: p.facing,
            aimDuration: 0.47,
          },
          { mount: 'right', x: camRight - 76, y: 210, facing: -1, aimDuration: 0.6 },
        ];
        for (let i = 0; i < camConfigs.length; i++) {
          const cfg = camConfigs[i];
          const target = this.findNearestLivingEnemy(p.x, p.footY, i);
          const tx = target ? target.x : p.x + p.facing * 260;
          const ty = target ? target.footY + target.airY - 105 : p.footY - 105;
          const tFootY = target ? target.footY : p.footY;
          this.spawnVfx({
            t: 'CCTV_CAM',
            ownerSlot: p.slotId,
            x: cfg.x,
            y: cfg.y,
            footY: tFootY,
            vx: 0,
            vy: 0,
            facing: cfg.mount === 'top' ? (tx >= camCenterX ? 1 : -1) : cfg.facing,
            scale: 1.0,
            mount: cfg.mount,
            tx,
            ty,
            aiming: true,
            aimDuration: cfg.aimDuration,
            targetEnemyId: target?.id,
            duration: cfg.aimDuration + 0.38,
            damage: 0,
            hitsRemaining: 0,
          });
        }
        break;
      }
      case 'vini':
        p.actionDuration = 0.52;
        this.queueSfx('evictionWave');
        this.spawnVfx({
          t: 'EVICTION_WAVE',
          ownerSlot: p.slotId,
          x: p.x + p.facing * 74,
          y: p.footY - 110,
          footY: p.footY,
          vx: p.facing * 980,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          w: 160,
          duration: 1.5,
          damage: 28,
          hitsRemaining: 4,
        });
        break;
      case 'miguel': {
        p.actionDuration = 0.52;
        this.queueSfx('miguelCodeSolo');
        const codeCell = this.assets.miguelVfx[0];
        const drawH = 56;
        const drawW = codeCell
          ? Math.round((codeCell.width / Math.max(1, codeCell.height)) * drawH)
          : 290;
        this.spawnVfx({
          t: 'CODE_SOLO',
          ownerSlot: p.slotId,
          x: p.x + p.facing * Math.round(drawW * 0.34 + 46),
          y: p.footY - 122,
          footY: p.footY,
          vx: p.facing * 740,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          w: drawW,
          h: drawH,
          duration: 2.8,
          damage: 13,
          hitsRemaining: 24,
          hitCounts: new Map(),
          hitCooldowns: new Map(),
        });
        break;
      }
      case 'angolek':
        p.actionDuration = 0.48;
        this.queueSfx('toFraco');
        this.spawnVfx({
          t: 'SONIC_WAVE',
          ownerSlot: p.slotId,
          x: p.x + p.facing * 58,
          y: p.footY - 102,
          footY: p.footY,
          vx: p.facing * 1020,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          w: 128,
          duration: 1.5,
          damage: 25,
          hitsRemaining: 4,
        });
        break;
    }
  }

  private updatePlayerSpecial1(p: M16Player, dt: number): void {
    if (p.fighterId === 'will') {
      // Sweeping broom turbo dash with per-enemy cooldown Map (0.13s) so multiple nearby enemies get hit simultaneously!
      p.facing = p.specialDir;
      p.vx = p.specialDir * 780;
      for (const [eid, cd] of p.specialHitCooldowns.entries()) {
        if (cd <= dt) p.specialHitCooldowns.delete(eid);
        else p.specialHitCooldowns.set(eid, cd - dt);
      }

      for (const e of this.enemies) {
        if (!this.isEnemyHittable(e)) continue;
        if (Math.abs(e.footY - p.footY) > DEPTH_TOLERANCE + 16) continue;
        if (Math.abs(e.x - (p.x + p.specialDir * 58)) > 115) continue;
        if ((p.specialHitCooldowns.get(e.id) ?? 0) > 0) continue;
        this.damageEnemy(e, p, 14, 240, -110, 0.28, 'punch');
        p.specialHitCooldowns.set(e.id, 0.13);
      }
      if (
        this.subBoss &&
        this.subBoss.action !== 'KO' &&
        Math.abs(this.subBoss.footY - p.footY) <= DEPTH_TOLERANCE + 18 &&
        Math.abs(this.subBoss.x - (p.x + p.specialDir * 58)) <= 125 &&
        (p.specialHitCooldowns.get(SUB_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageSubBoss(p, 13, 180, -80, 0.2, 'punch');
        p.specialHitCooldowns.set(SUB_BOSS_ID, 0.14);
      }
      if (
        this.kwidBoss &&
        !this.kwidBoss.destroyed &&
        Math.abs(this.kwidBoss.footY - p.footY) <= DEPTH_TOLERANCE + 30 &&
        Math.abs(this.kwidBoss.x - (p.x + p.specialDir * 58)) <=
          KWID_TARGET_WIDTH * 0.45 + 95 &&
        (p.specialHitCooldowns.get(KWID_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageKwid(p, 14, 'punch');
        p.specialHitCooldowns.set(KWID_BOSS_ID, 0.14);
      }
      if (
        this.finalBoss &&
        this.finalBoss.action !== 'KO' &&
        this.finalBoss.action !== 'TAUNT' &&
        Math.abs(this.finalBoss.footY - p.footY) <= DEPTH_TOLERANCE + 20 &&
        Math.abs(this.finalBoss.x - (p.x + p.specialDir * 58)) <= 130 &&
        (p.specialHitCooldowns.get(FINAL_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageFinalBoss(p, 13, 160, -70, 0.18, 'punch');
        p.specialHitCooldowns.set(FINAL_BOSS_ID, 0.14);
      }
      for (const pr of this.props) {
        if (
          !pr.broken &&
          Math.abs(pr.x - (p.x + p.specialDir * 45)) < 105 &&
          Math.abs(pr.footY - p.footY) < 68
        ) {
          this.breakProp(pr);
        }
      }
    } else if (p.fighterId === 'caio') {
      // Explosive giant rubber stamp dash: test collisions throughout the full advance (0.08..0.38s) using alreadyHitEnemyIds!
      p.facing = p.specialDir;
      if (p.actionTimer < 0.34) {
        p.vx = p.specialDir * 720;
      } else {
        p.vx *= Math.max(0, 1 - dt * 14);
      }

      if (p.actionTimer >= 0.08 && p.actionTimer <= 0.38) {
        for (const e of this.enemies) {
          if (!this.isEnemyHittable(e) || p.alreadyHitEnemyIds.has(e.id)) continue;
          if (Math.abs(e.footY - p.footY) > DEPTH_TOLERANCE + 18) continue;
          const dx = (e.x - p.x) * p.specialDir;
          if (dx < -35 || dx > 155) continue;
          p.alreadyHitEnemyIds.add(e.id);
          this.damageEnemy(e, p, 34, 420, -240, 0.42, 'heavy');
          if (!p.specialFlag) {
            p.specialFlag = true;
            this.queueSfx('stamp');
            this.screenShake = Math.max(this.screenShake, 10);
            this.spawnVfx({
              t: 'STAMP_MARK',
              ownerSlot: p.slotId,
              x: e.x,
              y: e.footY - 102,
              footY: e.footY + 4,
              vx: 0,
              vy: 0,
              facing: p.specialDir,
              scale: 1.0,
              duration: 0.46,
              damage: 0,
              hitsRemaining: 0,
            });
          }
        }
        if (
          this.subBoss &&
          this.subBoss.action !== 'KO' &&
          !p.alreadyHitEnemyIds.has(SUB_BOSS_ID) &&
          Math.abs(this.subBoss.footY - p.footY) <= DEPTH_TOLERANCE + 20
        ) {
          const dx = (this.subBoss.x - p.x) * p.specialDir;
          if (dx >= -40 && dx <= 165) {
            p.alreadyHitEnemyIds.add(SUB_BOSS_ID);
            this.damageSubBoss(p, 32, 320, -200, 0.3, 'heavy');
            if (!p.specialFlag) {
              p.specialFlag = true;
              this.queueSfx('stamp');
              this.screenShake = Math.max(this.screenShake, 10);
              this.spawnVfx({
                t: 'STAMP_MARK',
                ownerSlot: p.slotId,
                x: this.subBoss.x,
                y: this.subBoss.footY - 102,
                footY: this.subBoss.footY + 4,
                vx: 0,
                vy: 0,
                facing: p.specialDir,
                scale: 1.0,
                duration: 0.46,
                damage: 0,
                hitsRemaining: 0,
              });
            }
          }
        }
        if (
          this.finalBoss &&
          this.finalBoss.action !== 'KO' &&
          this.finalBoss.action !== 'TAUNT' &&
          !p.alreadyHitEnemyIds.has(FINAL_BOSS_ID) &&
          Math.abs(this.finalBoss.footY - p.footY) <= DEPTH_TOLERANCE + 22
        ) {
          const dx = (this.finalBoss.x - p.x) * p.specialDir;
          if (dx >= -44 && dx <= 170) {
            p.alreadyHitEnemyIds.add(FINAL_BOSS_ID);
            this.damageFinalBoss(p, 32, 280, -170, 0.28, 'heavy');
            if (!p.specialFlag) {
              p.specialFlag = true;
              this.queueSfx('stamp');
              this.screenShake = Math.max(this.screenShake, 10);
              this.spawnVfx({
                t: 'STAMP_MARK',
                ownerSlot: p.slotId,
                x: this.finalBoss.x,
                y: this.finalBoss.footY - 108,
                footY: this.finalBoss.footY + 4,
                vx: 0,
                vy: 0,
                facing: p.specialDir,
                scale: 1.0,
                duration: 0.46,
                damage: 0,
                hitsRemaining: 0,
              });
            }
          }
        }
        if (
          this.kwidBoss &&
          !this.kwidBoss.destroyed &&
          !p.alreadyHitEnemyIds.has(KWID_BOSS_ID) &&
          Math.abs(this.kwidBoss.footY - p.footY) <= DEPTH_TOLERANCE + 30
        ) {
          const kwDx = (this.kwidBoss.x - p.x) * p.specialDir;
          if (kwDx >= -120 && kwDx <= KWID_TARGET_WIDTH * 0.48 + 130) {
            p.alreadyHitEnemyIds.add(KWID_BOSS_ID);
            this.damageKwid(p, 36, 'heavy');
            if (!p.specialFlag) {
              p.specialFlag = true;
              this.queueSfx('stamp');
              this.screenShake = Math.max(this.screenShake, 10);
              this.spawnVfx({
                t: 'STAMP_MARK',
                ownerSlot: p.slotId,
                x: this.kwidBoss.x,
                y: this.kwidBoss.footY - 96,
                footY: this.kwidBoss.footY + 4,
                vx: 0,
                vy: 0,
                facing: p.specialDir,
                scale: 1.0,
                duration: 0.46,
                damage: 0,
                hitsRemaining: 0,
              });
            }
          }
        }
        for (const pr of this.props) {
          if (pr.broken) continue;
          if (Math.abs(pr.footY - p.footY) > DEPTH_TOLERANCE + 18) continue;
          const pdx = (pr.x - p.x) * p.specialDir;
          if (pdx >= -35 && pdx <= 155) {
            this.breakProp(pr);
          }
        }
      }

      // If dash connected with no enemies, slam the rubber stamp at the end of the advance
      if (p.actionTimer >= 0.34 && !p.specialFlag) {
        p.specialFlag = true;
        this.queueSfx('stamp');
        this.screenShake = Math.max(this.screenShake, 8);
        this.spawnVfx({
          t: 'STAMP_MARK',
          ownerSlot: p.slotId,
          x: p.x + p.specialDir * 95,
          y: p.footY - 102,
          footY: p.footY + 4,
          vx: 0,
          vy: 0,
          facing: p.specialDir,
          scale: 1.0,
          duration: 0.46,
          damage: 0,
          hitsRemaining: 0,
        });
      }
    }
  }

  /**
   * 100% Super Activation (ZERO screen freeze in Co-op Beat 'Em Up!):
   * - Super Armor active throughout execution!
   * - Fast bright pixel ring on caster + compact top banner `★ NOME: SUPER! ★`
   */
  private startPlayerSpecial2(p: M16Player): void {
    p.meter = 0;
    p.action = 'SPECIAL_2';
    p.actionTimer = 0;
    p.superArmor = true;
    p.specialDir = p.facing;
    p.specialHitCooldown = 0;
    p.specialHitCooldowns.clear();
    p.specialHitsLanded = 0;
    p.specialStep = 0;
    p.specialFlag = false;
    p.canCancelWindow = 0;
    p.chainPunchCount = 0;
    p.alreadyHitEnemyIds.clear();
    p.vx = 0;
    p.vz = 0;

    this.queueSfx('super');
    this.triggerSuperBanner(`★ ${p.config.shortName}: ${p.config.special2.name}! ★`);

    // Fast visual SUPER_RING burst on caster (no freeze!)
    this.spawnVfx({
      t: 'SUPER_RING',
      ownerSlot: p.slotId,
      x: p.x,
      y: p.footY - 108,
      footY: p.footY + 2,
      vx: 0,
      vy: 0,
      facing: p.facing,
      scale: 1.0,
      duration: 0.28,
      damage: 0,
      hitsRemaining: 0,
    });

    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;

    switch (p.fighterId) {
      case 'will': {
        // POMPO CLOUD: 7 pigeons enter from current camera edges, dive & furiously orbit nearest living enemy, then fly upward!
        p.actionDuration = 1.05;
        this.queueSfx('pigeon');
        const totalPigeons = 7;
        for (let i = 0; i < totalPigeons; i++) {
          const target = this.findNearestLivingEnemy(p.x, p.footY, i);
          const fromLeft = i % 2 === 0;
          const startX = fromLeft
            ? camLeft - 90 - i * 40
            : camRight + 90 + i * 40;
          const startY = 80 + (i % 4) * 70;
          const tFootY = target ? target.footY : p.footY;
          this.spawnVfx({
            t: 'PIGEON',
            ownerSlot: p.slotId,
            x: startX,
            y: startY,
            footY: tFootY,
            vx: 0,
            vy: 0,
            facing: fromLeft ? 1 : -1,
            scale: 0.92 + (i % 3) * 0.12,
            startX,
            startY,
            orbitAngle: (i / totalPigeons) * Math.PI * 2,
            orbitRadius: 75 + (i % 3) * 28,
            orbitPhase: i * 0.12,
            targetEnemyId: target?.id,
            duration: 1.65,
            damage: 19,
            hitsRemaining: 3,
          });
        }
        break;
      }
      case 'gabriel': {
        // MIGUELITO: enters from rear camera edge, returns Gabriel to IDLE on crossing, and leaps into anti-air [2] if an enemy is airborne!
        p.actionDuration = 1.05;
        this.queueSfx('miguel');
        const startX = p.facing === 1 ? camLeft - 115 : camRight + 115;
        this.spawnVfx({
          t: 'MIGUEL',
          ownerSlot: p.slotId,
          x: startX,
          y: p.footY + 4,
          footY: p.footY,
          vx: p.facing * 1160,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          idx: 1,
          phase: 'GROUND',
          passedOwner: false,
          duration: 1.8,
          damage: 34,
          hitsRemaining: 8,
        });
        break;
      }
      case 'caio': {
        // CICLO PESADO: Washing machine + Whirlpool that actively pulls/sucks nearby enemies and blasts them on final hit!
        p.actionDuration = 1.15;
        this.queueSfx('whirlpool');
        const washerX = clamp(p.x + p.facing * 125, 70, this.worldWidth - 70);
        const vortexX = clamp(p.x + p.facing * 260, 100, this.worldWidth - 100);
        this.spawnVfx({
          t: 'WASHING_MACHINE',
          ownerSlot: p.slotId,
          x: washerX,
          y: p.footY,
          footY: p.footY,
          vx: 0,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          duration: 1.72,
          damage: 0,
          hitsRemaining: 0,
        });
        this.spawnVfx({
          t: 'WHIRLPOOL',
          ownerSlot: p.slotId,
          x: vortexX,
          y: p.footY,
          footY: p.footY,
          vx: p.facing * 92,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          duration: 1.65,
          damage: 17,
          hitsRemaining: 6,
          hitsLanded: 0,
          maxHits: 6,
        });
        break;
      }
      case 'paulo': {
        p.actionDuration = 0.85;
        this.queueSfx('churras');
        for (let i = 0; i < 3; i++) {
          const target = this.findNearestLivingEnemy(p.x, p.footY, i);
          const px = target ? target.x : p.x + p.facing * (140 + i * 130);
          const py = target ? target.footY : p.footY;
          this.spawnVfx({
            t: 'FIRE_PILLAR',
            ownerSlot: p.slotId,
            x: px,
            y: py,
            footY: py,
            vx: 0,
            vy: 0,
            facing: p.facing,
            scale: 1.0,
            w: 145,
            h: 330,
            delay: i * 0.16,
            duration: 0.78,
            damage: 22,
            hitsRemaining: 4,
          });
        }
        break;
      }
      case 'edgar': {
        // VIGIA CARAMELO: 2 faithful phases — spawns behind camera running [2], swaps to biting belt [3] upon passing Edgar & frees Edgar to IDLE!
        p.actionDuration = 1.0;
        this.queueSfx('caramelo');
        const startX = p.facing === 1 ? camLeft - 115 : camRight + 115;
        this.spawnVfx({
          t: 'CARAMELO',
          ownerSlot: p.slotId,
          x: startX,
          y: p.footY,
          footY: p.footY,
          vx: p.facing * 980,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          idx: 2,
          phase: 'APPROACH',
          duration: 1.95,
          damage: 36,
          hitsRemaining: 10,
        });
        break;
      }
      case 'vini': {
        // HABITE-SE!: 3 complete phases (0..0.32s BLUEPRINT -> 0.32..0.87s HOUSE w/ 4 hits -> 0.87..1.22s EXPLOSION)
        p.actionDuration = 1.05;
        const target = this.findNearestLivingEnemy(p.x, p.footY, 0);
        const hx = clamp(
          target ? target.x : p.x + p.facing * 210,
          100,
          this.worldWidth - 100
        );
        const hy = target ? target.footY : p.footY;
        this.spawnVfx({
          t: 'HABITESE',
          ownerSlot: p.slotId,
          x: hx,
          y: hy,
          footY: hy,
          vx: 0,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          idx: 1,
          phase: 'BLUEPRINT',
          buildSoundPlayed: false,
          explodeSoundPlayed: false,
          explosionHitDone: false,
          houseHitsLanded: 0,
          houseHitTimer: 0.05,
          duration: 1.22,
          damage: 0,
          hitsRemaining: 0,
        });
        break;
      }
      case 'miguel': {
        // Phase 1 (~420ms): Pose [9] drinking coffee + bottle cap splash [1] + pulsing Golden Aura [2]
        // Phase 2 (~760ms): Forward dash barrage of 4 alternating punches ([7] -> [5] -> [7] -> [5]) + trails [3]
        p.actionDuration = 1.18;
        this.queueSfx('miguelCaffeineCap');
        this.spawnVfx({
          t: 'CAFFEINE_CAP',
          ownerSlot: p.slotId,
          x: p.x + p.facing * 26,
          y: p.footY - 172,
          footY: p.footY + 2,
          vx: p.facing * 95,
          vy: -240,
          facing: p.facing,
          scale: 1.0,
          rot: 0,
          vRot: p.facing * 9.5,
          duration: 0.46,
          damage: 0,
          hitsRemaining: 0,
        });
        this.spawnVfx({
          t: 'CAFFEINE_AURA',
          ownerSlot: p.slotId,
          x: p.x,
          y: p.footY + 6,
          footY: p.footY,
          vx: 0,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          duration: 1.2,
          damage: 0,
          hitsRemaining: 0,
        });
        break;
      }
      case 'angolek': {
        // VOO RASANTE: airborne dive (grounded = false) with wind cone + feather bursts + per-enemy cooldown map!
        p.actionDuration = 0.92;
        p.grounded = false;
        p.airY = -54;
        p.vy = 0;
        this.queueSfx('vooRasante');
        this.spawnVfx({
          t: 'WIND_CONE',
          ownerSlot: p.slotId,
          x: p.x + p.facing * 76,
          y: p.footY + p.airY - 64,
          footY: p.footY + 2,
          vx: 0,
          vy: 0,
          facing: p.facing,
          scale: 1.0,
          duration: 0.92,
          damage: 0,
          hitsRemaining: 0,
        });
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: p.slotId,
          x: p.x - p.facing * 24,
          y: p.footY + p.airY - 72,
          footY: p.footY + 2,
          vx: 0,
          vy: 0,
          facing: p.facing,
          scale: 1.05,
          rot: 0,
          vRot: 5.5,
          duration: 0.42,
          damage: 0,
          hitsRemaining: 0,
        });
        break;
      }
    }
  }

  private updatePlayerSpecial2(p: M16Player, dt: number): void {
    // Super Armor stays locked ON for the full duration of every fighter's 100% Super
    p.superArmor = true;
    p.facing = p.specialDir;

    if (p.fighterId === 'miguel') {
      // Phase 1 (0..0.42s): Pose [9] sipping coffee + bottle cap + pulsing Golden Aura
      // Phase 2 (0.42..1.18s): Forward dash barrage of 4 alternating punches ([7] -> [5] -> [7] -> [5])
      const PHASE1_END = 0.42;
      if (p.actionTimer < PHASE1_END) {
        p.vx = 0;
        p.vz = 0;
        if (!p.specialFlag && p.actionTimer >= 0.12) {
          p.specialFlag = true;
          this.queueSfx('miguelCaffeineAura');
          this.screenShake = Math.max(this.screenShake, 5);
        }
      } else {
        const phase2Time = p.actionTimer - PHASE1_END;
        const step = Math.min(4, Math.floor(phase2Time / 0.185) + 1);
        const isFinal = step === 4;
        if (step > p.specialStep) {
          p.specialStep = step;
          // Clear hit set on every new punch step so all 4 punches connect cleanly across the entire lunge!
          p.alreadyHitEnemyIds.clear();
          p.vx = p.specialDir * (isFinal ? 760 : 620);
          p.vz = 0;
          p.scaleX = isFinal ? 1.16 : 1.08;
          p.scaleY = isFinal ? 0.9 : 0.95;
          this.queueSfx('miguelCaffeinePunch');
          this.screenShake = Math.max(this.screenShake, isFinal ? 13 : 6);

          this.spawnVfx({
            t: 'CAFFEINE_TRAIL',
            ownerSlot: p.slotId,
            x: p.x + p.specialDir * (isFinal ? 104 : 88),
            y: p.footY - 124,
            footY: p.footY + 2,
            vx: p.specialDir * 160,
            vy: 0,
            facing: p.specialDir,
            scale: isFinal ? 1.28 : 1.0,
            duration: isFinal ? 0.24 : 0.17,
            damage: 0,
            hitsRemaining: 0,
          });
        }

        // Active hitbox across the ENTIRE duration of each step (1..4), not only frame 1!
        if (p.specialStep >= 1) {
          for (const e of this.enemies) {
            if (!this.isEnemyHittable(e) || p.alreadyHitEnemyIds.has(e.id)) continue;
            if (Math.abs(e.footY - p.footY) > DEPTH_TOLERANCE + 28) continue;
            const dx = (e.x - p.x) * p.specialDir;
            if (dx < -55 || dx > 205) continue;
            p.alreadyHitEnemyIds.add(e.id);
            this.damageEnemy(
              e,
              p,
              isFinal ? 32 : 18,
              isFinal ? 520 : 145,
              isFinal ? -310 : -70,
              isFinal ? 0.45 : 0.34,
              isFinal ? 'heavy' : 'punch',
              isFinal ? 'force' : 'suppress'
            );
          }

          if (
            this.subBoss &&
            this.subBoss.action !== 'KO' &&
            !p.alreadyHitEnemyIds.has(SUB_BOSS_ID) &&
            Math.abs(this.subBoss.footY - p.footY) <= DEPTH_TOLERANCE + 28
          ) {
            const dx = (this.subBoss.x - p.x) * p.specialDir;
            if (dx >= -55 && dx <= 215) {
              p.alreadyHitEnemyIds.add(SUB_BOSS_ID);
              this.damageSubBoss(
                p,
                isFinal ? 30 : 17,
                isFinal ? 400 : 120,
                isFinal ? -240 : -55,
                isFinal ? 0.34 : 0.24,
                isFinal ? 'heavy' : 'punch'
              );
            }
          }

          if (
            this.kwidBoss &&
            !this.kwidBoss.destroyed &&
            !p.alreadyHitEnemyIds.has(KWID_BOSS_ID) &&
            Math.abs(this.kwidBoss.footY - p.footY) <= DEPTH_TOLERANCE + 34
          ) {
            const kwDx = (this.kwidBoss.x - p.x) * p.specialDir;
            if (kwDx >= -120 && kwDx <= KWID_TARGET_WIDTH * 0.48 + 185) {
              p.alreadyHitEnemyIds.add(KWID_BOSS_ID);
              this.damageKwid(p, isFinal ? 34 : 18, isFinal ? 'heavy' : 'punch');
            }
          }

          if (
            this.finalBoss &&
            this.finalBoss.action !== 'KO' &&
            this.finalBoss.action !== 'TAUNT' &&
            !p.alreadyHitEnemyIds.has(FINAL_BOSS_ID) &&
            Math.abs(this.finalBoss.footY - p.footY) <= DEPTH_TOLERANCE + 30
          ) {
            const fbDx = (this.finalBoss.x - p.x) * p.specialDir;
            if (fbDx >= -58 && fbDx <= 220) {
              p.alreadyHitEnemyIds.add(FINAL_BOSS_ID);
              this.damageFinalBoss(
                p,
                isFinal ? 30 : 17,
                isFinal ? 340 : 110,
                isFinal ? -200 : -45,
                isFinal ? 0.3 : 0.2,
                isFinal ? 'heavy' : 'punch'
              );
            }
          }

          for (const pr of this.props) {
            if (pr.broken) continue;
            if (Math.abs(pr.footY - p.footY) > DEPTH_TOLERANCE + 24) continue;
            const pdx = (pr.x - p.x) * p.specialDir;
            if (pdx >= -55 && pdx <= 200) {
              this.breakProp(pr);
            }
          }
        }

        // Smooth dash momentum across the 4-punch barrage
        p.vx *= Math.max(0, 1 - dt * 3.8);
      }
    } else if (p.fighterId === 'angolek') {
      // High-speed horizontal swoop (grounded = false) with per-enemy cooldown Map (0.12s)
      p.grounded = false;
      p.vx = p.specialDir * 860;
      p.airY = -54 + Math.sin(p.actionTimer * 32) * 4;

      for (const [eid, cd] of p.specialHitCooldowns.entries()) {
        if (cd <= dt) p.specialHitCooldowns.delete(eid);
        else p.specialHitCooldowns.set(eid, cd - dt);
      }

      for (const e of this.enemies) {
        if (!this.isEnemyHittable(e)) continue;
        if (Math.abs(e.footY - p.footY) > DEPTH_TOLERANCE + 24) continue;
        if (Math.abs(e.x - p.x) > 125) continue;
        if ((p.specialHitCooldowns.get(e.id) ?? 0) > 0) continue;
        const isFollowUp = p.alreadyHitEnemyIds.has(e.id);
        p.alreadyHitEnemyIds.add(e.id);
        this.damageEnemy(
          e,
          p,
          isFollowUp ? 28 : 20,
          isFollowUp ? 440 : 210,
          isFollowUp ? -260 : -110,
          isFollowUp ? 0.42 : 0.3,
          isFollowUp ? 'heavy' : 'kick',
          isFollowUp ? 'force' : 'suppress'
        );
        p.specialHitCooldowns.set(e.id, 0.12);
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: p.slotId,
          x: e.x,
          y: e.footY - 90,
          footY: e.footY + 2,
          vx: 0,
          vy: 0,
          facing: p.specialDir,
          scale: 1.0,
          rot: Math.random() * Math.PI * 2,
          vRot: 5.5,
          duration: 0.38,
          damage: 0,
          hitsRemaining: 0,
        });
      }
      if (
        this.subBoss &&
        this.subBoss.action !== 'KO' &&
        Math.abs(this.subBoss.footY - p.footY) <= DEPTH_TOLERANCE + 26 &&
        Math.abs(this.subBoss.x - p.x) <= 135 &&
        (p.specialHitCooldowns.get(SUB_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageSubBoss(p, 19, 220, -150, 0.22, 'kick');
        p.specialHitCooldowns.set(SUB_BOSS_ID, 0.13);
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: p.slotId,
          x: this.subBoss.x,
          y: this.subBoss.footY - 90,
          footY: this.subBoss.footY + 2,
          vx: 0,
          vy: 0,
          facing: p.specialDir,
          scale: 1.0,
          rot: Math.random() * Math.PI * 2,
          vRot: 5.5,
          duration: 0.38,
          damage: 0,
          hitsRemaining: 0,
        });
      }
      if (
        this.kwidBoss &&
        !this.kwidBoss.destroyed &&
        Math.abs(this.kwidBoss.footY - p.footY) <= DEPTH_TOLERANCE + 34 &&
        Math.abs(this.kwidBoss.x - p.x) <= KWID_TARGET_WIDTH * 0.48 + 90 &&
        (p.specialHitCooldowns.get(KWID_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageKwid(p, 20, 'kick');
        p.specialHitCooldowns.set(KWID_BOSS_ID, 0.13);
      }
      if (
        this.finalBoss &&
        this.finalBoss.action !== 'KO' &&
        this.finalBoss.action !== 'TAUNT' &&
        Math.abs(this.finalBoss.footY - p.footY) <= DEPTH_TOLERANCE + 28 &&
        Math.abs(this.finalBoss.x - p.x) <= 140 &&
        (p.specialHitCooldowns.get(FINAL_BOSS_ID) ?? 0) <= 0
      ) {
        this.damageFinalBoss(p, 19, 190, -120, 0.2, 'kick');
        p.specialHitCooldowns.set(FINAL_BOSS_ID, 0.13);
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: p.slotId,
          x: this.finalBoss.x,
          y: this.finalBoss.footY - 95,
          footY: this.finalBoss.footY + 2,
          vx: 0,
          vy: 0,
          facing: p.specialDir,
          scale: 1.0,
          rot: Math.random() * Math.PI * 2,
          vRot: 5.5,
          duration: 0.38,
          damage: 0,
          hitsRemaining: 0,
        });
      }
      for (const pr of this.props) {
        if (
          !pr.broken &&
          Math.abs(pr.x - p.x) < 110 &&
          Math.abs(pr.footY - p.footY) < DEPTH_TOLERANCE + 18
        ) {
          this.breakProp(pr);
        }
      }

      const minXBound = Math.max(70, this.cameraMinX + 60);
      const maxXBound = Math.min(
        this.worldWidth - 70,
        this.cameraMaxX + CANVAS_WIDTH - 60
      );
      const hitWall =
        (p.specialDir === 1 && p.x >= maxXBound - 10) ||
        (p.specialDir === -1 && p.x <= minXBound + 10);
      if (hitWall || p.actionTimer >= p.actionDuration - 0.02) {
        p.airY = 0;
        p.vy = 0;
        p.vx = 0;
        p.grounded = true;
        p.superArmor = false;
        p.scaleX = 1.12;
        p.scaleY = 0.88;
        p.action = 'IDLE';
        p.actionTimer = 0;
        p.actionDuration = 0;
        this.queueSfx('land');
      }
    }
  }

  private findNearestLivingEnemy(
    x: number,
    footY: number,
    skipCount = 0
  ): { id: number; x: number; footY: number; airY: number } | null {
    const candidates: Array<{ id: number; x: number; footY: number; airY: number }> = [];
    for (const e of this.enemies) {
      if (this.isEnemyHittable(e)) {
        candidates.push({ id: e.id, x: e.x, footY: e.footY, airY: e.airY });
      }
    }
    if (candidates.length === 0) {
      for (const e of this.enemies) {
        if (e.state !== 'KO') {
          candidates.push({ id: e.id, x: e.x, footY: e.footY, airY: e.airY });
        }
      }
    }
    if (this.subBoss && this.subBoss.action !== 'KO') {
      candidates.push({
        id: SUB_BOSS_ID,
        x: this.subBoss.x,
        footY: this.subBoss.footY,
        airY: this.subBoss.airY,
      });
    }
    if (this.kwidBoss && !this.kwidBoss.destroyed) {
      candidates.push({
        id: KWID_BOSS_ID,
        x: this.kwidBoss.x,
        footY: this.kwidBoss.footY,
        airY: 0,
      });
    }
    if (
      this.finalBoss &&
      this.finalBoss.action !== 'KO' &&
      this.finalBoss.action !== 'TAUNT'
    ) {
      candidates.push({
        id: FINAL_BOSS_ID,
        x: this.finalBoss.x,
        footY: this.finalBoss.footY,
        airY: this.finalBoss.airY,
      });
    }
    if (candidates.length === 0) return null;
    candidates.sort(
      (a, b) =>
        Math.hypot(a.x - x, (a.footY - footY) * 1.5) -
        Math.hypot(b.x - x, (b.footY - footY) * 1.5)
    );
    return candidates[skipCount % candidates.length];
  }

  private resolveLivingTarget(
    targetId?: number
  ): { id: number; x: number; footY: number; airY: number } | null {
    if (targetId === undefined) return null;
    if (targetId === SUB_BOSS_ID) {
      if (this.subBoss && this.subBoss.action !== 'KO') {
        return {
          id: SUB_BOSS_ID,
          x: this.subBoss.x,
          footY: this.subBoss.footY,
          airY: this.subBoss.airY,
        };
      }
      return null;
    }
    if (targetId === KWID_BOSS_ID) {
      if (this.kwidBoss && !this.kwidBoss.destroyed) {
        return {
          id: KWID_BOSS_ID,
          x: this.kwidBoss.x,
          footY: this.kwidBoss.footY,
          airY: 0,
        };
      }
      return null;
    }
    if (targetId === FINAL_BOSS_ID) {
      if (
        this.finalBoss &&
        this.finalBoss.action !== 'KO' &&
        this.finalBoss.action !== 'TAUNT'
      ) {
        return {
          id: FINAL_BOSS_ID,
          x: this.finalBoss.x,
          footY: this.finalBoss.footY,
          airY: this.finalBoss.airY,
        };
      }
      return null;
    }
    const e = this.enemies.find((x) => x.id === targetId && x.state !== 'KO');
    return e ? { id: e.id, x: e.x, footY: e.footY, airY: e.airY } : null;
  }

  private spawnVfx(
    cfg: Omit<M16ActiveVfx, 'id' | 'age' | 'hitCooldown' | 'hitSet'>
  ): void {
    this.vfx.push({
      ...cfg,
      id: this.nextEntityId++,
      age: 0,
      hitCooldown: 0,
      hitSet: new Set(),
    });
  }

  private updateVfx(dt: number): void {
    const minPlayX = Math.max(55, this.cameraMinX + 40);
    const maxPlayX = Math.min(
      this.worldWidth - 55,
      this.cameraMaxX + CANVAS_WIDTH - 40
    );

    for (let i = this.vfx.length - 1; i >= 0; i--) {
      const v = this.vfx[i];
      if (v.delay && v.delay > 0) {
        v.delay -= dt;
        continue;
      }
      v.age += dt;
      if (v.age >= v.duration) {
        this.vfx.splice(i, 1);
        continue;
      }

      const owner =
        this.players.find((p) => p.slotId === v.ownerSlot) ?? this.players[0];

      // ---- 1. ATTACHED CASTER VFX (CAFFEINE_AURA, WIND_CONE, SUPER_RING) ----
      if (v.t === 'CAFFEINE_AURA') {
        if (!owner || owner.downed || owner.action !== 'SPECIAL_2') {
          this.vfx.splice(i, 1);
          continue;
        }
        v.x = owner.x;
        v.footY = owner.footY;
        v.y = owner.footY + owner.airY + 6;
        continue;
      }

      if (v.t === 'WIND_CONE') {
        if (v.ownerSlot === 0) {
          // Hostile Sub-Boss Angolek P2 Voo Rasante wind cone
          if (!this.subBoss || this.subBoss.action !== 'VOO_RASANTE') {
            this.vfx.splice(i, 1);
            continue;
          }
          v.facing = this.subBoss.swoopDir;
          v.x = this.subBoss.x + this.subBoss.swoopDir * (76 * this.subBoss.scale);
          v.y = this.subBoss.footY + this.subBoss.airY - 64 * this.subBoss.scale;
          v.footY = this.subBoss.footY + 2;
          continue;
        }
        if (!owner || owner.downed || owner.action !== 'SPECIAL_2') {
          this.vfx.splice(i, 1);
          continue;
        }
        v.facing = owner.specialDir;
        v.x = owner.x + owner.specialDir * 76;
        v.y = owner.footY + owner.airY - 64;
        v.footY = owner.footY + 2;
        continue;
      }

      if (v.t === 'SUPER_RING') {
        if (owner) {
          v.x = owner.x;
          v.footY = owner.footY + 2;
          v.y = owner.footY + owner.airY - 108;
        }
        continue;
      }

      if (v.t === 'FEATHER_BURST') {
        v.rot = (v.rot ?? 0) + (v.vRot ?? 5.5) * dt;
        continue;
      }

      if (v.t === 'CAFFEINE_CAP') {
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.vy += 520 * dt;
        v.rot = (v.rot ?? 0) + (v.vRot ?? 9.5) * dt;
        continue;
      }

      if (v.t === 'CAFFEINE_TRAIL' || v.t === 'WASHING_MACHINE' || v.t === 'STAMP_MARK' || v.t === 'HIT_SPARK') {
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        continue;
      }

      // ---- 2. WILL SUPER: PIGEON (ORBITAL SWARM AROUND NEAREST LIVING ENEMY / BOSS / KWID) ----
      if (v.t === 'PIGEON') {
        let target = this.resolveLivingTarget(v.targetEnemyId);
        if (!target && owner) {
          target = this.findNearestLivingEnemy(owner.x, owner.footY, 0);
          if (target) v.targetEnemyId = target.id;
        }
        const cx = target
          ? target.x
          : owner
            ? owner.x + owner.facing * 240
            : v.x;
        const cFootY = target ? target.footY : owner ? owner.footY : v.footY;
        const cy = target
          ? target.footY + target.airY - 115
          : (owner ? owner.footY : v.footY) - 115;
        v.footY = cFootY;

        const orbitAngle = v.orbitAngle ?? 0;
        const orbitRadius = v.orbitRadius ?? 85;
        const orbitPhase = v.orbitPhase ?? 0;

        if (v.age < 0.38) {
          const t = Math.min(1, v.age / 0.38);
          const ease = 1 - Math.pow(1 - t, 3);
          const prevX = v.x;
          const sx = v.startX ?? v.x;
          const sy = v.startY ?? v.y;
          v.x = sx + (cx + Math.cos(orbitAngle) * orbitRadius - sx) * ease;
          v.y = sy + (cy + Math.sin(orbitAngle) * 55 - sy) * ease;
          v.facing = v.x >= prevX ? 1 : -1;
        } else if (v.age < v.duration - 0.35) {
          v.orbitAngle = orbitAngle + dt * 9.5;
          const dive = Math.sin(v.age * 14 + orbitPhase * 10);
          const desiredX =
            cx +
            Math.cos(v.orbitAngle) *
              (orbitRadius * (0.45 + 0.55 * Math.abs(dive)));
          const desiredY = cy + Math.sin(v.orbitAngle * 1.4) * 72;
          v.facing = desiredX >= v.x ? 1 : -1;
          v.x += (desiredX - v.x) * Math.min(1, dt * 14);
          v.y += (desiredY - v.y) * Math.min(1, dt * 14);

          if (owner && v.hitsRemaining > 0) {
            v.hitCooldown -= dt;
            if (v.hitCooldown <= 0) {
              let struck = false;
              for (const e of this.enemies) {
                if (!this.isEnemyHittable(e)) continue;
                if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 22) continue;
                if (Math.abs(e.x - v.x) > 74) continue;
                this.damageEnemy(e, owner, v.damage, 95, -80, 0.3, 'punch');
                struck = true;
              }
              if (
                this.subBoss &&
                this.subBoss.action !== 'KO' &&
                Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 24 &&
                Math.abs(this.subBoss.x - v.x) <= 84
              ) {
                this.damageSubBoss(owner, v.damage * 0.85, 75, -60, 0.2, 'punch');
                struck = true;
              }
              if (
                this.kwidBoss &&
                !this.kwidBoss.destroyed &&
                Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
                Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.45 + 45
              ) {
                this.damageKwid(owner, v.damage * 0.85, 'punch');
                struck = true;
              }
              if (
                this.finalBoss &&
                this.finalBoss.action !== 'KO' &&
                this.finalBoss.action !== 'TAUNT' &&
                Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
                Math.abs(this.finalBoss.x - v.x) <= 88
              ) {
                this.damageFinalBoss(owner, v.damage * 0.85, 65, -50, 0.18, 'punch');
                struck = true;
              }
              if (struck) {
                v.hitsRemaining -= 1;
                v.hitCooldown = 0.22;
                this.screenShake = Math.max(this.screenShake, 5);
              }
            }
          }
        } else {
          // Fly upward & away cleanly
          v.x += v.facing * 680 * dt;
          v.y -= 520 * dt;
        }
        continue;
      }

      // ---- 3. GABRIEL SUPER: MIGUELITO (AUTO-IDLE ON PASS + ANTI-AIR LEAP [2]) ----
      if (v.t === 'MIGUEL') {
        if (owner && !v.passedOwner) {
          const passed =
            (v.facing === 1 && v.x >= owner.x + 25) ||
            (v.facing === -1 && v.x <= owner.x - 25);
          if (passed) {
            v.passedOwner = true;
            if (owner.action === 'SPECIAL_2') {
              owner.action = 'IDLE';
              owner.actionTimer = 0;
              owner.actionDuration = 0;
              owner.superArmor = false;
            }
          }
        }

        if (v.phase !== 'ANTI_AIR' && owner) {
          const airTarget = this.enemies.find(
            (e) =>
              e.state !== 'KO' &&
              Math.abs(e.footY - v.footY) <= DEPTH_TOLERANCE + 14 &&
              e.airY < -35 &&
              (e.x - v.x) * v.facing > -60 &&
              Math.abs(e.x - v.x) < 460
          );
          if (airTarget) {
            v.phase = 'ANTI_AIR';
            v.idx = 2;
            const aimX = airTarget.x + airTarget.vx * 0.08;
            const aimY = airTarget.footY + airTarget.airY - 105;
            const dx = aimX - v.x;
            const dy = aimY - (v.y - 45);
            const len = Math.max(1, Math.hypot(dx, dy));
            v.vx = (dx / len) * 1320;
            v.vy = Math.min(-340, (dy / len) * 1320);
            v.facing = v.vx >= 0 ? 1 : -1;
            this.queueSfx('miguel');
          }
        }

        v.x += v.vx * dt;
        v.y += v.vy * dt;

        if (owner && v.hitsRemaining > 0) {
          v.hitCooldown -= dt;
          if (v.hitCooldown <= 0) {
            let struck = false;
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e) || v.hitSet.has(e.id)) continue;
              if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 20) continue;
              if (Math.abs(e.x - v.x) > 85) continue;
              v.hitSet.add(e.id);
              this.damageEnemy(e, owner, v.damage, 380, -290, 0.42, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
              if (v.hitsRemaining <= 0) break;
            }
            if (
              v.hitsRemaining > 0 &&
              this.subBoss &&
              this.subBoss.action !== 'KO' &&
              !v.hitSet.has(SUB_BOSS_ID) &&
              Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 24 &&
              Math.abs(this.subBoss.x - v.x) <= 95
            ) {
              v.hitSet.add(SUB_BOSS_ID);
              this.damageSubBoss(owner, v.damage, 300, -220, 0.32, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            if (
              v.hitsRemaining > 0 &&
              this.kwidBoss &&
              !this.kwidBoss.destroyed &&
              !v.hitSet.has(KWID_BOSS_ID) &&
              Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
              Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.48 + 65
            ) {
              v.hitSet.add(KWID_BOSS_ID);
              this.damageKwid(owner, v.damage, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            if (
              v.hitsRemaining > 0 &&
              this.finalBoss &&
              this.finalBoss.action !== 'KO' &&
              this.finalBoss.action !== 'TAUNT' &&
              !v.hitSet.has(FINAL_BOSS_ID) &&
              Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
              Math.abs(this.finalBoss.x - v.x) <= 98
            ) {
              v.hitSet.add(FINAL_BOSS_ID);
              this.damageFinalBoss(owner, v.damage, 260, -180, 0.28, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            for (const pr of this.props) {
              if (
                !pr.broken &&
                Math.abs(pr.x - v.x) < 90 &&
                Math.abs(pr.footY - v.footY) < 70
              ) {
                this.breakProp(pr);
              }
            }
            if (struck) {
              v.hitCooldown = 0.08;
              this.screenShake = Math.max(this.screenShake, 9);
            }
          }
        }

        if (
          v.x < this.cameraX - 280 ||
          v.x > this.cameraX + CANVAS_WIDTH + 280 ||
          v.y < -200
        ) {
          this.vfx.splice(i, 1);
        }
        continue;
      }

      // ---- 4. CAIO SUPER: WHIRLPOOL (SUCTION PULL + MULTI-HIT + FINAL LAUNCH) ----
      if (v.t === 'WHIRLPOOL') {
        v.x = clamp(v.x + v.vx * dt, minPlayX + 35, maxPlayX - 35);
        const maxHits = v.maxHits ?? 6;
        const hitsLanded = v.hitsLanded ?? 0;

        // Pull/suck nearby hittable enemies smoothly toward the vortex center!
        if (owner && v.age < v.duration - 0.2) {
          for (const e of this.enemies) {
            if (!this.isEnemyHittable(e)) continue;
            if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 20) continue;
            const dx = v.x - e.x;
            if (Math.abs(dx) < 300) {
              e.x = clamp(
                e.x + dx * Math.min(1, dt * 4.8),
                45,
                this.worldWidth - 45
              );
              e.footY = clamp(
                e.footY + (v.footY - e.footY) * Math.min(1, dt * 3.0),
                this.floorMinY,
                this.floorMaxY
              );
            }
          }
        }

        if (owner && hitsLanded < maxHits && v.age < v.duration - 0.14) {
          v.hitCooldown -= dt;
          if (v.hitCooldown <= 0) {
            const isFinal = hitsLanded === maxHits - 1;
            let struck = false;
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e)) continue;
              if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 24) continue;
              if (Math.abs(e.x - v.x) > 135) continue;
              this.damageEnemy(
                e,
                owner,
                isFinal ? 34 : 17,
                isFinal ? 560 : 25,
                isFinal ? -360 : -95,
                isFinal ? 0.48 : 0.32,
                isFinal ? 'heavy' : 'punch',
                isFinal ? 'force' : 'suppress'
              );
              struck = true;
            }
            if (
              this.subBoss &&
              this.subBoss.action !== 'KO' &&
              Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
              Math.abs(this.subBoss.x - v.x) <= 145
            ) {
              this.damageSubBoss(
                owner,
                isFinal ? 32 : 16,
                isFinal ? 420 : 25,
                isFinal ? -240 : -75,
                isFinal ? 0.36 : 0.22,
                isFinal ? 'heavy' : 'punch'
              );
              struck = true;
            }
            if (
              this.kwidBoss &&
              !this.kwidBoss.destroyed &&
              Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
              Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.48 + 100
            ) {
              this.damageKwid(owner, isFinal ? 36 : 18, isFinal ? 'heavy' : 'punch');
              struck = true;
            }
            if (
              this.finalBoss &&
              this.finalBoss.action !== 'KO' &&
              this.finalBoss.action !== 'TAUNT' &&
              Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 28 &&
              Math.abs(this.finalBoss.x - v.x) <= 150
            ) {
              this.damageFinalBoss(
                owner,
                isFinal ? 32 : 16,
                isFinal ? 340 : 20,
                isFinal ? -200 : -60,
                isFinal ? 0.3 : 0.2,
                isFinal ? 'heavy' : 'punch'
              );
              struck = true;
            }
            for (const pr of this.props) {
              if (
                !pr.broken &&
                Math.abs(pr.x - v.x) < 125 &&
                Math.abs(pr.footY - v.footY) < 75
              ) {
                this.breakProp(pr);
              }
            }
            if (struck) {
              v.hitsLanded = hitsLanded + 1;
              v.hitCooldown = 0.2;
              this.screenShake = Math.max(this.screenShake, isFinal ? 12 : 5);
            } else {
              v.hitCooldown = 0.06;
            }
          }
        }
        continue;
      }

      // ---- 5. EDGAR ESP 1: CCTV_CAM -> FAST MOVING LASER_SHOT SPRITE ----
      if (v.t === 'CCTV_CAM') {
        const aimDuration = v.aimDuration ?? 0.38;
        if (!v.soundPlayed) {
          // Continuously track target while aiming
          let target = this.resolveLivingTarget(v.targetEnemyId);
          if (!target && owner) {
            target = this.findNearestLivingEnemy(owner.x, owner.footY, 0);
            if (target) v.targetEnemyId = target.id;
          }
          if (target) {
            v.tx = target.x;
            v.ty = target.footY + target.airY - 105;
            v.footY = target.footY;
          }
          if (v.mount === 'top' && v.tx !== undefined) {
            v.facing = v.tx >= v.x ? 1 : -1;
          }

          if (v.age >= aimDuration) {
            v.soundPlayed = true;
            v.aiming = false;
            this.queueSfx('laser');
            this.screenShake = Math.max(this.screenShake, 4);
            const lensX = v.x + v.facing * 32;
            const lensY = v.y + (v.mount === 'top' ? 28 : 12);
            const tx = v.tx ?? v.x + v.facing * 320;
            const ty = v.ty ?? v.footY - 105;
            const dx = tx - lensX;
            const dy = ty - lensY;
            const len = Math.max(1, Math.hypot(dx, dy));
            const speed = 1360;
            this.spawnVfx({
              t: 'LASER_SHOT',
              ownerSlot: v.ownerSlot,
              x: lensX,
              y: lensY,
              footY: v.footY,
              vx: (dx / len) * speed,
              vy: (dy / len) * speed,
              facing: v.facing,
              scale: 1.0,
              rot: Math.atan2(dy, dx),
              duration: 1.4,
              damage: 24,
              hitsRemaining: 2,
            });
          }
        }
        continue;
      }

      if (v.t === 'LASER_SHOT') {
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        if (owner && v.hitsRemaining > 0) {
          for (const e of this.enemies) {
            if (!this.isEnemyHittable(e) || v.hitSet.has(e.id)) continue;
            if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 26) continue;
            if (Math.abs(e.x - v.x) > 58) continue;
            const eMidY = e.footY + e.airY - 100;
            if (Math.abs(v.y - eMidY) > 105) continue;
            v.hitSet.add(e.id);
            this.damageEnemy(e, owner, v.damage, 190, -70, 0.3, 'kick');
            v.hitsRemaining -= 1;
            if (v.hitsRemaining <= 0) break;
          }
          if (
            v.hitsRemaining > 0 &&
            this.subBoss &&
            this.subBoss.action !== 'KO' &&
            !v.hitSet.has(SUB_BOSS_ID) &&
            Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 30 &&
            Math.abs(this.subBoss.x - v.x) <= 72 &&
            Math.abs(v.y - (this.subBoss.footY + this.subBoss.airY - 100)) <= 120
          ) {
            v.hitSet.add(SUB_BOSS_ID);
            this.damageSubBoss(owner, v.damage, 140, -50, 0.22, 'kick');
            v.hitsRemaining -= 1;
          }
          if (
            v.hitsRemaining > 0 &&
            this.kwidBoss &&
            !this.kwidBoss.destroyed &&
            !v.hitSet.has(KWID_BOSS_ID) &&
            Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
            Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.45 + 32
          ) {
            v.hitSet.add(KWID_BOSS_ID);
            this.damageKwid(owner, v.damage, 'kick');
            v.hitsRemaining -= 1;
          }
          if (
            v.hitsRemaining > 0 &&
            this.finalBoss &&
            this.finalBoss.action !== 'KO' &&
            this.finalBoss.action !== 'TAUNT' &&
            !v.hitSet.has(FINAL_BOSS_ID) &&
            Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 32 &&
            Math.abs(this.finalBoss.x - v.x) <= 78 &&
            Math.abs(v.y - (this.finalBoss.footY + this.finalBoss.airY - 108)) <= 128
          ) {
            v.hitSet.add(FINAL_BOSS_ID);
            this.damageFinalBoss(owner, v.damage, 120, -40, 0.2, 'kick');
            v.hitsRemaining -= 1;
          }
          for (const pr of this.props) {
            if (
              !pr.broken &&
              Math.abs(pr.x - v.x) < 55 &&
              Math.abs(pr.footY - v.footY) < 70
            ) {
              this.breakProp(pr);
            }
          }
        }
        if (
          v.hitsRemaining <= 0 ||
          v.x < this.cameraX - 180 ||
          v.x > this.cameraX + CANVAS_WIDTH + 180 ||
          v.y < -160 ||
          v.y > CANVAS_HEIGHT + 160
        ) {
          this.vfx.splice(i, 1);
        }
        continue;
      }

      // ---- 6. EDGAR SUPER: VIGIA CARAMELO (PHASE 1 APPROACH [2] -> PHASE 2 BELT_CHARGE [3]) ----
      if (v.t === 'CARAMELO') {
        if (v.phase === 'APPROACH' && owner) {
          const reached =
            (v.facing === 1 && v.x >= owner.x + 52) ||
            (v.facing === -1 && v.x <= owner.x - 52);
          if (reached) {
            v.phase = 'BELT_CHARGE';
            v.idx = 3;
            v.vx = v.facing * 1280;
            this.queueSfx('caramelo');
            this.screenShake = Math.max(this.screenShake, 9);
            if (owner.action === 'SPECIAL_2') {
              owner.action = 'IDLE';
              owner.actionTimer = 0;
              owner.actionDuration = 0;
              owner.superArmor = false;
            }
          }
        }

        v.x += v.vx * dt;

        if (v.phase === 'BELT_CHARGE' && owner && v.hitsRemaining > 0) {
          v.hitCooldown -= dt;
          if (v.hitCooldown <= 0) {
            let struck = false;
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e) || v.hitSet.has(e.id)) continue;
              if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 24) continue;
              if (Math.abs(e.x - v.x) > 115) continue;
              v.hitSet.add(e.id);
              this.damageEnemy(e, owner, v.damage, 480, -310, 0.45, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
              if (v.hitsRemaining <= 0) break;
            }
            if (
              v.hitsRemaining > 0 &&
              this.subBoss &&
              this.subBoss.action !== 'KO' &&
              !v.hitSet.has(SUB_BOSS_ID) &&
              Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
              Math.abs(this.subBoss.x - v.x) <= 125
            ) {
              v.hitSet.add(SUB_BOSS_ID);
              this.damageSubBoss(owner, v.damage, 340, -220, 0.34, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            if (
              v.hitsRemaining > 0 &&
              this.kwidBoss &&
              !this.kwidBoss.destroyed &&
              !v.hitSet.has(KWID_BOSS_ID) &&
              Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
              Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.48 + 80
            ) {
              v.hitSet.add(KWID_BOSS_ID);
              this.damageKwid(owner, v.damage, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            if (
              v.hitsRemaining > 0 &&
              this.finalBoss &&
              this.finalBoss.action !== 'KO' &&
              this.finalBoss.action !== 'TAUNT' &&
              !v.hitSet.has(FINAL_BOSS_ID) &&
              Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 28 &&
              Math.abs(this.finalBoss.x - v.x) <= 130
            ) {
              v.hitSet.add(FINAL_BOSS_ID);
              this.damageFinalBoss(owner, v.damage, 280, -180, 0.3, 'heavy');
              v.hitsRemaining -= 1;
              struck = true;
            }
            for (const pr of this.props) {
              if (
                !pr.broken &&
                Math.abs(pr.x - v.x) < 110 &&
                Math.abs(pr.footY - v.footY) < 75
              ) {
                this.breakProp(pr);
              }
            }
            if (struck) {
              v.hitCooldown = 0.08;
              this.screenShake = Math.max(this.screenShake, 11);
            }
          }
        }

        if (
          (v.facing === 1 && v.x > this.cameraX + CANVAS_WIDTH + 260) ||
          (v.facing === -1 && v.x < this.cameraX - 260)
        ) {
          this.vfx.splice(i, 1);
        }
        continue;
      }

      // ---- 7. VINI SUPER: HABITE-SE! (3 COMPLETE PHASES: BLUEPRINT -> HOUSE -> EXPLOSION) ----
      if (v.t === 'HABITESE') {
        const BLUEPRINT_END = 0.32;
        const HOUSE_END = 0.87;

        if (v.age < BLUEPRINT_END) {
          v.phase = 'BLUEPRINT';
          v.idx = 1;
          if (owner) {
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e)) continue;
              if (
                Math.abs(e.footY - v.footY) <= DEPTH_TOLERANCE + 20 &&
                Math.abs(e.x - v.x) <= 115
              ) {
                e.x += (v.x - e.x) * Math.min(1, dt * 11);
                e.footY = clamp(
                  e.footY + (v.footY - e.footY) * Math.min(1, dt * 11),
                  this.floorMinY,
                  this.floorMaxY
                );
                e.vx *= 0.25;
              }
            }
          }
        } else if (v.age < HOUSE_END) {
          v.phase = 'HOUSE';
          v.idx = 2;
          if (!v.buildSoundPlayed) {
            v.buildSoundPlayed = true;
            this.queueSfx('habiteseBuild');
            this.screenShake = Math.max(this.screenShake, 7);
          }
          if (owner) {
            // Keep trapped enemies pulled inside the shaking house
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e)) continue;
              if (
                Math.abs(e.footY - v.footY) <= DEPTH_TOLERANCE + 22 &&
                Math.abs(e.x - v.x) <= 125
              ) {
                e.x += (v.x - e.x) * Math.min(1, dt * 16);
                e.footY = clamp(
                  e.footY + (v.footY - e.footY) * Math.min(1, dt * 16),
                  this.floorMinY,
                  this.floorMaxY
                );
                e.vx = 0;
              }
            }

            const hTimer = (v.houseHitTimer ?? 0) - dt;
            const hHits = v.houseHitsLanded ?? 0;
            if (hHits < 4 && hTimer <= 0) {
              for (const e of this.enemies) {
                if (!this.isEnemyHittable(e)) continue;
                if (
                  Math.abs(e.footY - v.footY) <= DEPTH_TOLERANCE + 22 &&
                  Math.abs(e.x - v.x) <= 125
                ) {
                  this.damageEnemy(e, owner, 14, 20, 0, 0.25, 'punch', 'suppress');
                }
              }
              if (
                this.subBoss &&
                this.subBoss.action !== 'KO' &&
                Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
                Math.abs(this.subBoss.x - v.x) <= 135
              ) {
                this.damageSubBoss(owner, 13, 20, 0, 0.18, 'punch');
              }
              if (
                this.kwidBoss &&
                !this.kwidBoss.destroyed &&
                Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 36 &&
                Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.48 + 90
              ) {
                this.damageKwid(owner, 14, 'punch');
              }
              if (
                this.finalBoss &&
                this.finalBoss.action !== 'KO' &&
                this.finalBoss.action !== 'TAUNT' &&
                Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 28 &&
                Math.abs(this.finalBoss.x - v.x) <= 140
              ) {
                this.damageFinalBoss(owner, 13, 18, 0, 0.16, 'punch');
              }
              v.houseHitsLanded = hHits + 1;
              v.houseHitTimer = 0.13;
              this.screenShake = Math.max(this.screenShake, 5);
            } else {
              v.houseHitTimer = hTimer;
            }
          }
        } else {
          v.phase = 'EXPLOSION';
          v.idx = 3;
          if (!v.explodeSoundPlayed) {
            v.explodeSoundPlayed = true;
            this.queueSfx('habiteseExplode');
            this.screenShake = Math.max(this.screenShake, 13);
            this.screenFlashColor = '#fde68a';
            this.screenFlashAlpha = 0.32;
          }
          if (!v.explosionHitDone && owner) {
            v.explosionHitDone = true;
            for (const e of this.enemies) {
              if (!this.isEnemyHittable(e)) continue;
              if (
                Math.abs(e.x - v.x) <= 155 &&
                Math.abs(e.footY - v.footY) <= DEPTH_TOLERANCE + 30
              ) {
                this.damageEnemy(e, owner, 46, 540, -350, 0.5, 'heavy', 'force');
              }
            }
            if (
              this.subBoss &&
              this.subBoss.action !== 'KO' &&
              Math.abs(this.subBoss.x - v.x) <= 165 &&
              Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 32
            ) {
              this.damageSubBoss(owner, 44, 380, -260, 0.36, 'heavy');
            }
            if (
              this.kwidBoss &&
              !this.kwidBoss.destroyed &&
              Math.abs(this.kwidBoss.x - v.x) <= KWID_TARGET_WIDTH * 0.48 + 125 &&
              Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 38
            ) {
              this.damageKwid(owner, 48, 'heavy');
            }
            if (
              this.finalBoss &&
              this.finalBoss.action !== 'KO' &&
              this.finalBoss.action !== 'TAUNT' &&
              Math.abs(this.finalBoss.x - v.x) <= 170 &&
              Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34
            ) {
              this.damageFinalBoss(owner, 44, 340, -220, 0.32, 'heavy');
            }
            for (const pr of this.props) {
              if (
                !pr.broken &&
                Math.abs(pr.x - v.x) < 155 &&
                Math.abs(pr.footY - v.footY) < 95
              ) {
                this.breakProp(pr);
              }
            }
          }
        }
        continue;
      }

      // ---- 8. MIGUEL ESP 1: CODE_SOLO (PIERCING MULTI-HIT PER ENEMY) ----
      if (v.t === 'CODE_SOLO') {
        v.x += v.vx * dt;
        const hitCounts = v.hitCounts ?? (v.hitCounts = new Map());
        const hitCooldowns = v.hitCooldowns ?? (v.hitCooldowns = new Map());
        for (const [eid, cd] of hitCooldowns.entries()) {
          if (cd <= dt) hitCooldowns.delete(eid);
          else hitCooldowns.set(eid, cd - dt);
        }
        if (owner) {
          const halfW = (v.w ?? 260) * 0.46;
          for (const e of this.enemies) {
            if (!this.isEnemyHittable(e)) continue;
            if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 16) continue;
            if (Math.abs(e.x - v.x) > halfW + 25) continue;
            const cnt = hitCounts.get(e.id) ?? 0;
            if (cnt >= 4) continue;
            if ((hitCooldowns.get(e.id) ?? 0) > 0) continue;
            const isLast = cnt >= 3;
            this.damageEnemy(
              e,
              owner,
              v.damage,
              isLast ? 310 : 75,
              isLast ? -150 : 0,
              isLast ? 0.36 : 0.24,
              isLast ? 'heavy' : 'punch',
              isLast ? 'force' : 'suppress'
            );
            hitCounts.set(e.id, cnt + 1);
            hitCooldowns.set(e.id, 0.11);
          }
          if (
            this.subBoss &&
            this.subBoss.action !== 'KO' &&
            Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 20 &&
            Math.abs(this.subBoss.x - v.x) <= halfW + 32
          ) {
            const cnt = hitCounts.get(SUB_BOSS_ID) ?? 0;
            if (cnt < 4 && (hitCooldowns.get(SUB_BOSS_ID) ?? 0) <= 0) {
              const isLast = cnt >= 3;
              this.damageSubBoss(
                owner,
                v.damage,
                isLast ? 240 : 60,
                isLast ? -120 : 0,
                isLast ? 0.28 : 0.18,
                isLast ? 'heavy' : 'punch'
              );
              hitCounts.set(SUB_BOSS_ID, cnt + 1);
              hitCooldowns.set(SUB_BOSS_ID, 0.11);
            }
          }
          if (
            this.kwidBoss &&
            !this.kwidBoss.destroyed &&
            Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 32 &&
            Math.abs(this.kwidBoss.x - v.x) <= halfW + KWID_TARGET_WIDTH * 0.44
          ) {
            const cnt = hitCounts.get(KWID_BOSS_ID) ?? 0;
            if (cnt < 4 && (hitCooldowns.get(KWID_BOSS_ID) ?? 0) <= 0) {
              const isLast = cnt >= 3;
              this.damageKwid(owner, v.damage, isLast ? 'heavy' : 'punch');
              hitCounts.set(KWID_BOSS_ID, cnt + 1);
              hitCooldowns.set(KWID_BOSS_ID, 0.11);
            }
          }
          if (
            this.finalBoss &&
            this.finalBoss.action !== 'KO' &&
            this.finalBoss.action !== 'TAUNT' &&
            Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 22 &&
            Math.abs(this.finalBoss.x - v.x) <= halfW + 38
          ) {
            const cnt = hitCounts.get(FINAL_BOSS_ID) ?? 0;
            if (cnt < 4 && (hitCooldowns.get(FINAL_BOSS_ID) ?? 0) <= 0) {
              const isLast = cnt >= 3;
              this.damageFinalBoss(
                owner,
                v.damage,
                isLast ? 200 : 50,
                isLast ? -100 : 0,
                isLast ? 0.24 : 0.16,
                isLast ? 'heavy' : 'punch'
              );
              hitCounts.set(FINAL_BOSS_ID, cnt + 1);
              hitCooldowns.set(FINAL_BOSS_ID, 0.11);
            }
          }
          for (const pr of this.props) {
            if (
              !pr.broken &&
              Math.abs(pr.x - v.x) < halfW &&
              Math.abs(pr.footY - v.footY) < 70
            ) {
              this.breakProp(pr);
            }
          }
        }
        if (
          v.x < this.cameraX - 280 ||
          v.x > this.cameraX + CANVAS_WIDTH + 280
        ) {
          this.vfx.splice(i, 1);
        }
        continue;
      }

      // ---- 9. STANDARD PROJECTILES & PILLARS (RAT, PPT, FIRE_PILLAR, EVICTION_WAVE, SONIC_WAVE) ----
      v.x += v.vx * dt;
      v.y += v.vy * dt;

      if (v.t === 'RAT' && !v.soundPlayed) {
        v.soundPlayed = true;
        this.queueSfx('rat');
      }

      // Hostile Sub-Boss Angolek P2 sonic wave ("Tô Fraco!") & Final Boss ICE_BLAST (ownerSlot === 0) damage living players!
      if (v.ownerSlot === 0 && (v.t === 'SONIC_WAVE' || v.t === 'ICE_BLAST')) {
        const hitW = v.t === 'ICE_BLAST' ? 88 : 76;
        for (const p of this.getLivingPlayers()) {
          if (v.hitSet.has(p.slotId)) continue;
          if (Math.abs(p.footY - v.footY) > DEPTH_TOLERANCE) continue;
          if (Math.abs(p.x - v.x) > hitW) continue;
          if (p.airY < -95) continue;
          v.hitSet.add(p.slotId);
          this.damagePlayer(p, v.damage, v.facing, 280);
          v.hitsRemaining -= 1;
          if (v.hitsRemaining <= 0) break;
        }
        if (
          v.hitsRemaining <= 0 ||
          v.x < this.cameraX - 260 ||
          v.x > this.cameraX + CANVAS_WIDTH + 260
        ) {
          this.vfx.splice(i, 1);
        }
        continue;
      }

      if (v.damage > 0 && v.hitsRemaining > 0 && owner) {
        v.hitCooldown -= dt;
        if (v.hitCooldown <= 0) {
          const hitRadiusX =
            v.t === 'FIRE_PILLAR'
              ? 88
              : v.t === 'PPT'
                ? 85
                : v.t === 'RAT'
                  ? 54
                  : 90;
          const multiHit = v.t === 'FIRE_PILLAR';
          let struck = false;

          for (const e of this.enemies) {
            if (!this.isEnemyHittable(e)) continue;
            if (Math.abs(e.footY - v.footY) > DEPTH_TOLERANCE + 24) continue;
            if (Math.abs(e.x - v.x) > hitRadiusX) continue;
            if (!multiHit && v.hitSet.has(e.id)) continue;
            v.hitSet.add(e.id);
            this.damageEnemy(
              e,
              owner,
              v.damage,
              v.t === 'EVICTION_WAVE'
                ? 540
                : v.t === 'SONIC_WAVE'
                  ? 340
                  : 190,
              v.t === 'FIRE_PILLAR'
                ? -280
                : v.t === 'EVICTION_WAVE'
                  ? -200
                  : -70,
              0.3,
              v.t === 'EVICTION_WAVE' || v.t === 'FIRE_PILLAR' ? 'heavy' : 'punch'
            );
            v.hitsRemaining -= 1;
            struck = true;
            if (v.hitsRemaining <= 0) break;
          }

          if (
            v.hitsRemaining > 0 &&
            this.subBoss &&
            this.subBoss.action !== 'KO' &&
            Math.abs(this.subBoss.footY - v.footY) <= DEPTH_TOLERANCE + 26 &&
            Math.abs(this.subBoss.x - v.x) <= hitRadiusX + 18 &&
            (multiHit || !v.hitSet.has(SUB_BOSS_ID))
          ) {
            v.hitSet.add(SUB_BOSS_ID);
            this.damageSubBoss(
              owner,
              v.damage,
              v.t === 'EVICTION_WAVE' ? 380 : v.t === 'SONIC_WAVE' ? 240 : 140,
              v.t === 'FIRE_PILLAR' ? -210 : v.t === 'EVICTION_WAVE' ? -150 : -50,
              0.24,
              v.t === 'EVICTION_WAVE' || v.t === 'FIRE_PILLAR' ? 'heavy' : 'punch'
            );
            v.hitsRemaining -= 1;
            struck = true;
          }

          if (
            v.hitsRemaining > 0 &&
            this.kwidBoss &&
            !this.kwidBoss.destroyed &&
            Math.abs(this.kwidBoss.footY - v.footY) <= DEPTH_TOLERANCE + 34 &&
            Math.abs(this.kwidBoss.x - v.x) <=
              KWID_TARGET_WIDTH * 0.45 + hitRadiusX * 0.65 &&
            (multiHit || !v.hitSet.has(KWID_BOSS_ID))
          ) {
            v.hitSet.add(KWID_BOSS_ID);
            this.damageKwid(
              owner,
              v.damage,
              v.t === 'EVICTION_WAVE' || v.t === 'FIRE_PILLAR' ? 'heavy' : 'punch'
            );
            v.hitsRemaining -= 1;
            struck = true;
          }

          if (
            v.hitsRemaining > 0 &&
            this.finalBoss &&
            this.finalBoss.action !== 'KO' &&
            this.finalBoss.action !== 'TAUNT' &&
            Math.abs(this.finalBoss.footY - v.footY) <= DEPTH_TOLERANCE + 28 &&
            Math.abs(this.finalBoss.x - v.x) <= hitRadiusX + 24 &&
            (multiHit || !v.hitSet.has(FINAL_BOSS_ID))
          ) {
            v.hitSet.add(FINAL_BOSS_ID);
            this.damageFinalBoss(
              owner,
              v.damage,
              v.t === 'EVICTION_WAVE' ? 320 : v.t === 'SONIC_WAVE' ? 200 : 120,
              v.t === 'FIRE_PILLAR' ? -180 : v.t === 'EVICTION_WAVE' ? -120 : -40,
              0.22,
              v.t === 'EVICTION_WAVE' || v.t === 'FIRE_PILLAR' ? 'heavy' : 'punch'
            );
            v.hitsRemaining -= 1;
            struck = true;
          }

          for (const pr of this.props) {
            if (
              !pr.broken &&
              Math.abs(pr.x - v.x) < hitRadiusX &&
              Math.abs(pr.footY - v.footY) < 70
            ) {
              this.breakProp(pr);
            }
          }

          if (struck) {
            v.hitCooldown = v.t === 'FIRE_PILLAR' ? 0.16 : 0.08;
            if (v.t === 'RAT' && v.hitsRemaining <= 0) {
              this.vfx.splice(i, 1);
              continue;
            }
          }
        }
      }

      // Prune off-screen travelling projectiles
      if (
        (v.t === 'RAT' || v.t === 'PPT' || v.t === 'EVICTION_WAVE' || v.t === 'SONIC_WAVE') &&
        (v.x < this.cameraX - 240 || v.x > this.cameraX + CANVAS_WIDTH + 240)
      ) {
        this.vfx.splice(i, 1);
      }
    }
  }

  private isEnemyHittable(e: M16Enemy): boolean {
    return e.state !== 'KO' && e.state !== 'KNOCKDOWN' && e.wakeupInvuln <= 0;
  }

  private damageEnemy(
    e: M16Enemy,
    attacker: M16Player,
    rawDamage: number,
    knockbackX: number,
    knockbackY: number,
    stunSec: number,
    sfx: 'punch' | 'kick' | 'heavy',
    knockdownMode: 'auto' | 'force' | 'suppress' = 'auto'
  ): void {
    if (!this.isEnemyHittable(e)) return;

    const dmg = Math.max(1, Math.round(rawDamage));
    e.hp = Math.max(0, e.hp - dmg);
    e.hitFlash = 0.12;
    e.warnAlert = false;
    e.vx = attacker.facing * knockbackX;
    if (knockbackY < 0) {
      e.vy = knockbackY;
      e.airY = Math.min(e.airY, -2);
    }

    attacker.damageDealt += dmg;
    attacker.combo += 1;
    attacker.comboTimer = 2.4;

    this.spawnVfx({
      t: 'HIT_SPARK',
      ownerSlot: attacker.slotId,
      x: e.x,
      y: e.footY + e.airY - 95,
      footY: e.footY + 4,
      vx: 0,
      vy: 0,
      facing: attacker.facing,
      scale: sfx === 'heavy' ? 1.25 : 0.95,
      rot: Math.random() * Math.PI * 2,
      duration: 0.16,
      damage: 0,
      hitsRemaining: 0,
    });

    if (sfx === 'heavy') {
      this.screenShake = Math.max(this.screenShake, 7);
    }
    this.queueSfx(sfx);

    // Immediately return any Attack Token & enter individual cooldown (1.2s–2.0s) when struck
    e.telegraphTimer = 0;
    if (e.hp <= 0) {
      this.aiDirector.removeEnemy(e.id);
      e.state = 'KO';
      e.stateTimer = 0;
      e.deadTimer = 1.1;
      e.vx = attacker.facing * Math.max(240, knockbackX);
      e.vy = -210;
      attacker.kills += 1;
      attacker.meter = Math.min(100, attacker.meter + 10);
      this.queueSfx('ko');
    } else {
      this.aiDirector.releaseToken(e.id, true);
      e.comboHitsTaken += 1;
      e.recentDamage += dmg;

      const shouldKnockdown =
        knockdownMode === 'force' ||
        (knockdownMode !== 'suppress' &&
          (sfx === 'heavy' ||
            knockbackY <= -160 ||
            knockbackX >= 300 ||
            e.comboHitsTaken >= 3 ||
            e.recentDamage >= e.maxHp * 0.45));

      if (shouldKnockdown) {
        e.state = 'KNOCKDOWN';
        e.stateTimer = 0;
        e.stateDuration = 0.85;
        e.knockdownGroundedTime = 0;
        e.cellIdx = 5;
        e.vx =
          attacker.facing *
          Math.max(240, Math.min(360, Math.abs(knockbackX) || 240));
        e.vy = Math.min(-220, knockbackY);
        e.airY = Math.min(e.airY, -2);
        e.comboHitsTaken = 0;
        e.recentDamage = 0;
      } else {
        e.state = 'HURT';
        e.stateTimer = 0;
        e.stateDuration = stunSec;
      }
    }
  }

  private breakProp(pr: M16Prop): void {
    if (pr.broken) return;
    pr.broken = true;
    pr.hitFlash = 0.16;
    this.queueSfx('propBreak');
    this.screenShake = Math.max(this.screenShake, 5);
    this.spawnVfx({
      t: 'HIT_SPARK',
      ownerSlot: 1,
      x: pr.x,
      y: pr.footY - 45,
      footY: pr.footY + 3,
      vx: 0,
      vy: 0,
      facing: 1,
      scale: 1.0,
      rot: Math.random() * Math.PI * 2,
      duration: 0.16,
      damage: 0,
      hitsRemaining: 0,
    });
    if (pr.drop) {
      this.items.push({
        id: this.nextEntityId++,
        kind: pr.drop,
        x: pr.x + 18,
        footY: clamp(pr.footY + 8, this.floorMinY + 8, this.floorMaxY - 8),
        bobPhase: 0,
      });
    }
  }

  private updateWavesAndProgression(dt: number): void {
    // Section 6 Sub-Boss & Sections 8–9 Final Boss drive progression via their dedicated boss controllers
    if (this.stage.subBossParking || this.stage.finalBossPhase) {
      this.cameraMinX = 0;
      this.cameraMaxX = Math.max(0, this.worldWidth - CANVAS_WIDTH);
      this.goArrowActive = false;
      return;
    }
    if (this.elevatorCloseTimer > 0) {
      this.elevatorCloseTimer -= dt;
      if (this.elevatorCloseTimer <= 0) {
        this.elevatorLeftOpen = false;
        this.elevatorRightOpen = false;
      }
    }

    const activeWaves = this.stage.waves;
    const livingPlayers = this.getLivingPlayers();
    const isRtl = this.stage.direction === 'rtl';
    const maxPlayerX = livingPlayers.reduce((m, p) => Math.max(m, p.x), 0);
    const minPlayerX = livingPlayers.reduce(
      (m, p) => Math.min(m, p.x),
      this.worldWidth
    );

    if (this.waveIndex < activeWaves.length) {
      const wave = activeWaves[this.waveIndex];
      const triggerX = wave.triggerRatio * this.worldWidth;

      if (!this.waveStarted) {
        const triggered =
          this.stage.holdTheLine ||
          (isRtl ? minPlayerX <= triggerX : maxPlayerX >= triggerX);
        if (triggered) {
          this.startWave(wave);
        } else {
          // Allow walking freely up to next wave lock zone
          this.goArrowActive = this.waveIndex > 0;
          if (isRtl) {
            this.cameraMinX = Math.max(
              0,
              Math.round(wave.lockLeftRatio * this.worldWidth)
            );
            this.cameraMaxX = Math.max(
              this.cameraMinX,
              Math.min(
                this.worldWidth - CANVAS_WIDTH,
                Math.round(wave.lockRightRatio * this.worldWidth) -
                  CANVAS_WIDTH +
                  360
              )
            );
          } else {
            this.cameraMinX = Math.max(
              0,
              wave.lockLeftRatio * this.worldWidth - 360
            );
            this.cameraMaxX = Math.max(
              0,
              Math.min(
                this.worldWidth - CANVAS_WIDTH,
                wave.lockRightRatio * this.worldWidth - CANVAS_WIDTH
              )
            );
          }
        }
      } else {
        this.waveElapsed += dt;
        // Release scheduled spawns
        for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
          if (this.waveElapsed >= this.pendingSpawns[i].triggerAt) {
            this.spawnEnemyFromSpec(this.pendingSpawns[i].spec);
            this.pendingSpawns.splice(i, 1);
          }
        }

        const aliveCount = this.enemies.filter((e) => e.state !== 'KO').length;
        if (this.pendingSpawns.length === 0 && aliveCount === 0) {
          // Wave cleared!
          this.waveIndex += 1;
          this.waveStarted = false;
          this.waveElapsed = 0;

          if (this.waveIndex < activeWaves.length) {
            const nextW = activeWaves[this.waveIndex];
            if (this.stage.holdTheLine || this.worldWidth <= CANVAS_WIDTH + 60) {
              // Auto-advance waves in compact/hold arenas after short breather
              this.cameraMinX = 0;
              this.cameraMaxX = Math.max(0, this.worldWidth - CANVAS_WIDTH);
              this.goArrowActive = false;
            } else if (isRtl) {
              this.goArrowActive = true;
              this.cameraMinX = Math.max(
                0,
                Math.round(nextW.lockLeftRatio * this.worldWidth)
              );
              this.showToast('◄ AREA LIMPA! AVANCE!');
            } else {
              this.goArrowActive = true;
              this.cameraMaxX = Math.max(
                0,
                Math.min(
                  this.worldWidth - CANVAS_WIDTH,
                  nextW.lockRightRatio * this.worldWidth - CANVAS_WIDTH
                )
              );
              this.showToast('AREA LIMPA! AVANCE →');
            }
          } else {
            // All waves in this section cleared!
            this.cameraMinX = 0;
            this.cameraMaxX = Math.max(0, this.worldWidth - CANVAS_WIDTH);
            this.goArrowActive = true;
            if (this.stage.windowEscape) {
              this.windowReady = true;
              this.showToast('CORRA E QUEBRE A JANELA →');
            } else if (isRtl) {
              this.showToast('◄ TRECHO CONCLUIDO! AVANCE!');
            } else {
              this.showToast('TRECHO CONCLUIDO! AVANCE →');
            }
          }
        }
      }
    } else {
      // All waves finished: walk to exit (left exit for RTL Trecho 7, right exit for LTR) or shatter window (Section 4)
      this.goArrowActive = true;
      const reachedExit =
        !this.stage.windowEscape &&
        (isRtl ? minPlayerX <= 130 : maxPlayerX >= this.worldWidth - 130);
      if (reachedExit) {
        this.phase = 'SECTION_CLEAR';
        this.phaseTimer = 1.15;
        this.bannerText = 'TRECHO LIMPO!';
        this.bannerSub = isRtl ? 'RUMO AO PORTAL JAPONES...' : 'PROXIMO SETOR...';
        this.goArrowActive = false;
        this.queueSfx('victory');
      }
    }
  }

  private startWave(wave: Mission16StageDef['waves'][number]): void {
    this.waveStarted = true;
    this.waveElapsed = 0;
    this.goArrowActive = false;

    const lockLeft = Math.max(0, Math.round(wave.lockLeftRatio * this.worldWidth));
    const lockRight = Math.min(
      this.worldWidth,
      Math.max(lockLeft + CANVAS_WIDTH, Math.round(wave.lockRightRatio * this.worldWidth))
    );
    this.cameraMinX = lockLeft;
    this.cameraMaxX = Math.max(lockLeft, lockRight - CANVAS_WIDTH);

    // Build wave spawns with mild Co-op count bump (+1 for 2-3 players, +2 for 4-6 players)
    const count = Math.max(1, this.players.length);
    const extraAllowed = count >= 4 ? 2 : count >= 2 ? 1 : 0;
    const allSpecs = [
      ...wave.spawns,
      ...(wave.extraCoopSpawns?.slice(0, extraAllowed) ?? []),
    ];

    this.pendingSpawns = allSpecs.map((spec) => ({
      spec,
      triggerAt: spec.delay,
    }));

    // Trecho 3: Hall dos Elevadores "DING!" + open elevator doors [16]
    if (wave.elevatorDoors) {
      this.elevatorLeftOpen =
        wave.elevatorDoors === 'left' || wave.elevatorDoors === 'both';
      this.elevatorRightOpen =
        wave.elevatorDoors === 'right' || wave.elevatorDoors === 'both';
      const maxDelay = allSpecs.reduce((m, s) => Math.max(m, s.delay), 1.5);
      this.elevatorCloseTimer = maxDelay + 0.85;
      this.queueSfx('elevatorDing');
      this.showToast(`FL 16 — ${wave.label}!`);
    }
  }

  private spawnEnemyFromSpec(spec: M16EnemySpawnSpec): void {
    const base = ENEMY_BASE_STATS[spec.kind];
    // Co-op HP scaling: +45% HP per extra player in room!
    const playerCount = Math.max(1, this.players.length);
    const scaledHp = Math.round(base.hp * (1 + (playerCount - 1) * 0.45));

    const laneRatio = spec.laneRatio ?? 0.25 + Math.random() * 0.55;
    let footY = Math.round(
      this.floorMinY + laneRatio * (this.floorMaxY - this.floorMinY)
    );
    let x = this.cameraMaxX + CANVAS_WIDTH + 50;
    let facing: 1 | -1 = -1;

    if (spec.side === 'left') {
      x = Math.max(20, this.cameraMinX - 45);
      facing = 1;
    } else if (spec.side === 'right') {
      x = Math.min(this.worldWidth - 20, this.cameraMaxX + CANVAS_WIDTH + 45);
      facing = -1;
    } else if (spec.side === 'elevator_left') {
      x =
        Math.round(((ELEVATOR_BAYS.left.x0 + ELEVATOR_BAYS.left.x1) * 0.5) * CANVAS_WIDTH) +
        (Math.random() * 36 - 18);
      footY = this.floorMinY + 6;
      facing = 1;
    } else if (spec.side === 'elevator_right') {
      x =
        Math.round(((ELEVATOR_BAYS.right.x0 + ELEVATOR_BAYS.right.x1) * 0.5) * CANVAS_WIDTH) +
        (Math.random() * 36 - 18);
      footY = this.floorMinY + 6;
      facing = -1;
    }

    this.enemies.push({
      id: this.nextEntityId++,
      kind: spec.kind,
      x,
      footY: clamp(footY, this.floorMinY, this.floorMaxY),
      airY: 0,
      targetX: x,
      targetFootY: footY,
      targetAirY: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      facing,
      state: 'WALK',
      stateTimer: 0,
      stateDuration: 0,
      walkTime: Math.random() * 2,
      cellIdx: 0,
      hp: scaledHp,
      maxHp: scaledHp,
      hitFlash: 0,
      alpha: 1,
      warnAlert: false,
      attackCooldown: 0.45 + Math.random() * 0.5,
      attackHasHit: false,
      heavyThrowBias: Boolean(spec.heavyThrowBias),
      deadTimer: 0,
      strafeSign: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 1.2,
      telegraphTimer: 0,
      comboHitsTaken: 0,
      recentDamage: 0,
      knockdownGroundedTime: 0,
      wakeupInvuln: 0,
    });
  }

  private updateEnemies(dt: number): void {
    const livingPlayers = this.getLivingPlayers();
    const minPlayX = Math.max(45, this.cameraMinX + 35);
    const maxPlayX = Math.min(this.worldWidth - 45, this.cameraMaxX + CANVAS_WIDTH - 35);
    const bounds = {
      minX: minPlayX,
      maxX: maxPlayX,
      floorMinY: this.floorMinY,
      floorMaxY: this.floorMaxY,
    };

    const directives = this.aiDirector.update(
      dt,
      this.players.map((p) => ({
        slotId: p.slotId,
        x: p.x,
        footY: p.footY,
        alive: !p.downed && p.hp > 0 && !p.escapedWindow,
      })),
      this.enemies.map((e) => ({
        id: e.id,
        kind: e.kind,
        x: e.x,
        footY: e.footY,
        alive: e.state !== 'KO',
        incapacitated:
          e.state === 'HURT' || e.state === 'KNOCKDOWN' || e.state === 'KO',
        busyAttacking:
          e.state === 'WARN' || e.state === 'CHARGE' || e.state === 'ATTACK',
      })),
      bounds
    );

    const playerBySlot = new Map<number, M16Player>();
    for (const p of livingPlayers) {
      playerBySlot.set(p.slotId, p);
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      // Wakeup invulnerability blink (Streets of Rage style, synced via e.alpha)
      if (e.wakeupInvuln > 0) {
        e.wakeupInvuln = Math.max(0, e.wakeupInvuln - dt);
        e.alpha =
          e.wakeupInvuln > 0
            ? Math.floor(performance.now() / 60) % 2 === 0
              ? 0.35
              : 1
            : 1;
      } else if (e.state !== 'KO') {
        e.alpha = 1;
      }

      // Gravity for launched enemies
      if (e.airY < 0 || e.vy < 0) {
        e.vy += GRAVITY * dt;
        e.airY += e.vy * dt;
        if (e.airY >= 0) {
          e.airY = 0;
          e.vy = 0;
        }
      }

      if (e.state === 'KO') {
        e.cellIdx = 5;
        e.vx *= 0.88;
        e.x = clamp(e.x + e.vx * dt, 40, this.worldWidth - 40);
        e.deadTimer -= dt;
        if (e.deadTimer < 0.45) {
          e.alpha = Math.max(0, e.deadTimer / 0.45);
        }
        if (e.deadTimer <= 0) {
          this.aiDirector.removeEnemy(e.id);
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (e.state === 'KNOCKDOWN') {
        e.cellIdx = 5;
        e.telegraphTimer = 0;
        e.warnAlert = false;
        e.stateTimer += dt;
        e.vx *= Math.max(0, 1 - dt * 5.2);
        e.x = clamp(e.x + e.vx * dt, 45, this.worldWidth - 45);
        if (e.airY >= 0) {
          e.knockdownGroundedTime += dt;
          if (e.knockdownGroundedTime >= 0.85) {
            e.state = 'WALK';
            e.stateTimer = 0;
            e.knockdownGroundedTime = 0;
            e.wakeupInvuln = 0.4;
            e.comboHitsTaken = 0;
            e.recentDamage = 0;
            e.cellIdx = 0;
            e.attackCooldown = Math.max(e.attackCooldown, 0.45);
          }
        }
        continue;
      }

      if (e.state === 'HURT') {
        e.cellIdx = 4;
        e.telegraphTimer = 0;
        e.stateTimer += dt;
        e.vx *= 0.86;
        e.x = clamp(e.x + e.vx * dt, 45, this.worldWidth - 45);
        if (e.stateTimer >= e.stateDuration && e.airY >= 0) {
          e.state = 'WALK';
          e.stateTimer = 0;
          e.comboHitsTaken = 0;
        }
        continue;
      }

      // Decay accumulated non-knockdown damage pressure smoothly while upright
      if (e.recentDamage > 0) {
        e.recentDamage = Math.max(0, e.recentDamage - e.maxHp * 0.2 * dt);
      }

      if (livingPlayers.length === 0) {
        e.state = 'IDLE';
        e.cellIdx = 0;
        e.telegraphTimer = 0;
        continue;
      }

      const dir = directives.get(e.id);
      const target =
        (dir ? playerBySlot.get(dir.targetSlotId) : undefined) ?? livingPlayers[0];

      const base = ENEMY_BASE_STATS[e.kind];
      const dx = target.x - e.x;
      const dy = target.footY - e.footY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const hasToken = dir?.hasToken ?? false;
      const desiredX = dir?.desiredX ?? target.x;
      const desiredFootY = dir?.desiredFootY ?? target.footY;
      const telegraphSec = dir?.telegraphSec ?? 0.35;

      // ---- DASHER DA LIMPEZA (CONSUMES ATTACK TOKEN: WARN -> HIGH-SPEED SQUEEGEE CHARGE) ----
      if (e.kind === 'dasher') {
        if (e.state === 'WARN') {
          e.cellIdx = 1; // crouch/warn
          e.warnAlert = true;
          e.stateTimer += dt;
          const warnDuration = Math.max(0.38, telegraphSec + 0.14);
          if (e.stateTimer >= warnDuration) {
            e.state = 'CHARGE';
            e.stateTimer = 0;
            e.stateDuration = 0.72;
            e.warnAlert = false;
            e.attackHasHit = false;
            e.vx = e.facing * 640;
            this.queueSfx('broom');
          }
          continue;
        }
        if (e.state === 'CHARGE') {
          e.stateTimer += dt;
          e.walkTime += dt;
          e.cellIdx = Math.floor(e.walkTime * 15) % 2 === 0 ? 2 : 3;
          e.x = clamp(
            e.x + e.vx * dt,
            Math.max(60, this.cameraMinX + 40),
            Math.min(this.worldWidth - 60, this.cameraMaxX + CANVAS_WIDTH - 40)
          );
          if (!e.attackHasHit) {
            for (const p of livingPlayers) {
              if (Math.abs(p.footY - e.footY) > 42) continue;
              if (Math.abs(p.x - e.x) > 85) continue;
              this.damagePlayer(p, base.dmg, e.facing, 280);
              e.attackHasHit = true;
              break;
            }
          }
          if (e.stateTimer >= e.stateDuration) {
            e.state = 'IDLE';
            e.vx = 0;
            e.telegraphTimer = 0;
            this.aiDirector.releaseToken(e.id, true);
          }
          continue;
        }

        e.facing = dx >= 0 ? 1 : -1;
        let moving = false;

        if (hasToken) {
          // Move to tactical mid-range lane & launch WARN -> CHARGE
          if (absDy > 20) {
            e.footY = clamp(
              e.footY + Math.sign(dy) * base.speed * 0.68 * dt,
              this.floorMinY,
              this.floorMaxY
            );
            moving = true;
          }
          if (absDx > 430) {
            e.x += Math.sign(dx) * base.speed * dt;
            moving = true;
          } else if (absDx < 205) {
            e.x -= Math.sign(dx) * base.speed * 0.78 * dt;
            moving = true;
          } else if (absDy <= 26) {
            e.state = 'WARN';
            e.stateTimer = 0;
            e.warnAlert = true;
            this.queueSfx('dasherAlert');
            continue;
          }
        } else {
          // Circling / staging at safe distance waiting for an Attack Token
          const toX = desiredX - e.x;
          const toY = desiredFootY - e.footY;
          if (Math.abs(toX) > 22) {
            e.x += Math.sign(toX) * base.speed * 0.54 * dt;
            moving = true;
          }
          if (Math.abs(toY) > 16) {
            e.footY = clamp(
              e.footY + Math.sign(toY) * base.speed * 0.44 * dt,
              this.floorMinY,
              this.floorMaxY
            );
            moving = true;
          }
          if (absDx < 175 && absDy < 44) {
            e.x -= Math.sign(dx || 1) * base.speed * 0.58 * dt;
            moving = true;
          }
        }

        e.walkTime += dt;
        e.cellIdx = moving ? (Math.floor(e.walkTime * 8) % 2 === 0 ? 2 : 3) : 0;
        e.x = clamp(e.x, 45, this.worldWidth - 45);
        continue;
      }

      // ---- ARREMESSADOR DE TI (CONSUMES ATTACK TOKEN: TELEGRAPH -> THROW PROJECTILE) ----
      if (e.kind === 'ti') {
        if (e.state === 'ATTACK') {
          e.cellIdx = 3; // throw pose
          e.stateTimer += dt;
          if (!e.attackHasHit && e.stateTimer >= 0.2) {
            e.attackHasHit = true;
            this.spawnTiProjectile(e);
          }
          if (e.stateTimer >= 0.52) {
            e.state = 'IDLE';
            e.telegraphTimer = 0;
            this.aiDirector.releaseToken(e.id, true);
          }
          continue;
        }

        e.facing = dx >= 0 ? 1 : -1;
        let moving = false;

        if (hasToken) {
          if (absDy > 24) {
            e.footY = clamp(
              e.footY + Math.sign(dy) * base.speed * 0.64 * dt,
              this.floorMinY,
              this.floorMaxY
            );
            moving = true;
          }
          if (absDx > 465) {
            e.x += Math.sign(dx) * base.speed * dt;
            moving = true;
          } else if (absDx < 235) {
            e.x -= Math.sign(dx) * base.speed * 0.85 * dt;
            moving = true;
          } else if (absDy <= 32) {
            // Brief telegraph pause before releasing the projectile
            e.telegraphTimer += dt;
            if (e.telegraphTimer >= telegraphSec) {
              e.telegraphTimer = 0;
              e.state = 'ATTACK';
              e.stateTimer = 0;
              e.attackHasHit = false;
              continue;
            }
          } else {
            e.telegraphTimer = 0;
          }
        } else {
          // Circling / pacing at safe ranged distance waiting for an Attack Token
          e.telegraphTimer = 0;
          const toX = desiredX - e.x;
          const toY = desiredFootY - e.footY;
          if (Math.abs(toX) > 22) {
            e.x += Math.sign(toX) * base.speed * 0.52 * dt;
            moving = true;
          }
          if (Math.abs(toY) > 16) {
            e.footY = clamp(
              e.footY + Math.sign(toY) * base.speed * 0.44 * dt,
              this.floorMinY,
              this.floorMaxY
            );
            moving = true;
          }
          if (absDx < 200 && absDy < 46) {
            e.x -= Math.sign(dx || 1) * base.speed * 0.62 * dt;
            moving = true;
          }
        }

        e.x = clamp(
          e.x,
          Math.max(55, this.cameraMinX + 45),
          Math.min(this.worldWidth - 55, this.cameraMaxX + CANVAS_WIDTH - 45)
        );
        e.walkTime += dt;
        e.cellIdx = moving ? (Math.floor(e.walkTime * 7) % 2 === 0 ? 1 : 2) : 0;
        continue;
      }

      // ---- ZUMBIS DO ESCRITÓRIO (Estagiário, Analista, Supervisor) ----
      if (e.state === 'ATTACK') {
        e.cellIdx = 3;
        e.stateTimer += dt;
        if (!e.attackHasHit && e.stateTimer >= 0.22 && e.stateTimer <= 0.36) {
          for (const p of livingPlayers) {
            if (Math.abs(p.footY - e.footY) > 46) continue;
            const pdx = (p.x - e.x) * e.facing;
            if (pdx < -20 || pdx > base.rangeX) continue;
            this.damagePlayer(p, base.dmg, e.facing, 180);
            e.attackHasHit = true;
            break;
          }
        }
        if (e.stateTimer >= 0.56) {
          e.state = 'WALK';
          e.telegraphTimer = 0;
          this.aiDirector.releaseToken(e.id, true);
        }
        continue;
      }

      e.facing = dx >= 0 ? 1 : -1;
      let moving = false;

      if (hasToken) {
        // Walk into assigned left/right flanking slot (player.x ± 95, aligned footY)
        const toSlotX = desiredX - e.x;
        const toSlotY = desiredFootY - e.footY;

        if (Math.abs(toSlotX) > 18) {
          e.x += Math.sign(toSlotX) * base.speed * dt;
          moving = true;
        }
        if (Math.abs(toSlotY) > 20) {
          e.footY = clamp(
            e.footY + Math.sign(toSlotY) * base.speed * 0.6 * dt,
            this.floorMinY,
            this.floorMaxY
          );
          moving = true;
        }
        e.x = clamp(e.x, 45, this.worldWidth - 45);

        // Once positioned in flanking slot & in melee reach -> brief telegraph pause, then strike!
        if (
          Math.abs(toSlotX) <= 28 &&
          absDx <= base.rangeX + 12 &&
          absDy <= 30
        ) {
          e.telegraphTimer += dt;
          if (e.telegraphTimer >= telegraphSec) {
            e.telegraphTimer = 0;
            e.state = 'ATTACK';
            e.stateTimer = 0;
            e.attackHasHit = false;
            continue;
          }
        } else {
          e.telegraphTimer = Math.max(0, e.telegraphTimer - dt * 1.5);
        }
      } else {
        // CIRCLING STATE (no token): keep safe 180px–280px distance / staggered lane, pacing slowly!
        e.telegraphTimer = 0;
        const toOrbitX = desiredX - e.x;
        const toOrbitY = desiredFootY - e.footY;

        if (Math.abs(toOrbitX) > 20) {
          e.x += Math.sign(toOrbitX) * base.speed * 0.52 * dt;
          moving = true;
        }
        if (Math.abs(toOrbitY) > 16) {
          e.footY = clamp(
            e.footY + Math.sign(toOrbitY) * base.speed * 0.44 * dt,
            this.floorMinY,
            this.floorMaxY
          );
          moving = true;
        }
        // If player rushes right up to a circling enemy, gently back off / step aside
        if (absDx < 155 && absDy < 42) {
          e.x -= Math.sign(dx || 1) * base.speed * 0.56 * dt;
          moving = true;
        }
        e.x = clamp(e.x, 45, this.worldWidth - 45);
      }

      e.walkTime += dt;
      e.cellIdx = moving ? (Math.floor(e.walkTime * (hasToken ? 7 : 5)) % 2 === 0 ? 1 : 2) : 0;
    }

    // Soft Enemy Pushbox Repulsion so grounded enemies never stack on the same pixel
    this.aiDirector.resolveEnemyPushboxes(this.enemies, {
      minX: 45,
      maxX: this.worldWidth - 45,
      floorMinY: this.floorMinY,
      floorMaxY: this.floorMaxY,
    });
  }

  private spawnTiProjectile(e: M16Enemy): void {
    const r = Math.random();
    let kind: M16ProjectileKind;
    if (e.heavyThrowBias) {
      kind = r < 0.45 ? 'monitor' : r < 0.72 ? 'toner' : r < 0.88 ? 'keyboard' : 'mouse';
    } else {
      kind = r < 0.34 ? 'mouse' : r < 0.65 ? 'keyboard' : r < 0.86 ? 'toner' : 'monitor';
    }
    const spec = PROJ_SPECS[kind];
    this.queueSfx('throwItem');
    this.projectiles.push({
      id: this.nextEntityId++,
      kind,
      x: e.x + e.facing * 48,
      y: e.footY - 108,
      footY: e.footY,
      vx: e.facing * spec.speed,
      rot: 0,
      facing: e.facing,
      damage: spec.dmg,
      life: 2.3,
    });
  }

  private updateProjectiles(dt: number): void {
    const livingPlayers = this.getLivingPlayers();
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.rot += pr.facing * 12 * dt;
      pr.life -= dt;
      if (pr.life <= 0 || pr.x < -80 || pr.x > this.worldWidth + 80) {
        this.projectiles.splice(i, 1);
        continue;
      }

      let hit = false;
      for (const p of livingPlayers) {
        if (Math.abs(p.footY - pr.footY) > 44) continue;
        if (Math.abs(p.x - pr.x) > 54) continue;
        if (p.airY < -95) continue;
        this.damagePlayer(
          p,
          pr.damage,
          pr.facing,
          pr.kind === 'monitor' ? 280 : 140
        );
        hit = true;
        break;
      }
      if (hit) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private downPlayer(p: M16Player, hitDir: 1 | -1): void {
    p.hp = 0;
    p.downed = true;
    p.reviveProgress = 0;
    p.timesDowned += 1;
    p.action = 'KO';
    p.actionTimer = 0;
    p.actionDuration = 0;
    p.superArmor = false;
    p.canCancelWindow = 0;
    p.chainPunchCount = 0;
    if (p.fighterId === 'angolek') {
      p.airY = 0;
      p.vy = 0;
      p.grounded = true;
    }
    p.vx = hitDir * 140;
    p.vz = 0;
    this.queueSfx('ko');
    const hasLivingTeammate = this.players.some(
      (other) => other.slotId !== p.slotId && !other.downed && other.hp > 0
    );
    this.showToast(
      hasLivingTeammate
        ? `${p.config.shortName} CAIU! APROXIME-SE PARA REVIVER!`
        : `${p.config.shortName} CAIU!`
    );
  }

  private damagePlayer(
    p: M16Player,
    rawDmg: number,
    hitDir: 1 | -1,
    knockbackX: number
  ): void {
    if (p.downed || p.hp <= 0 || p.invuln > 0) return;

    // Guarding mitigates 75% damage & prevents stun
    if (p.action === 'GUARD') {
      const chip = Math.max(1, Math.round(rawDmg * 0.25));
      p.hp = Math.max(1, p.hp - chip);
      p.meter = Math.min(100, p.meter + 5);
      p.x = clamp(p.x + hitDir * 24, 60, this.worldWidth - 60);
      this.queueSfx('block');
      return;
    }

    // Super Armor during ALL 100% Supers:
    // NEVER interrupts, NEVER applies hitstun, NEVER applies knockback — takes 50% dmg + golden-white flash,
    // ONLY falling if HP actually reaches 0!
    if (p.superArmor) {
      const armorDmg = Math.max(1, Math.round(rawDmg * 0.5));
      p.hp = Math.max(0, p.hp - armorDmg);
      p.armorFlash = 0.2;
      if (p.hp > 0) {
        this.queueSfx('superArmor');
        return;
      }
      this.downPlayer(p, hitDir);
      return;
    }

    p.hp = Math.max(0, p.hp - rawDmg);
    p.hitFlash = 0.16;
    p.meter = Math.min(100, p.meter + 8);
    p.combo = 0;

    if (p.hp <= 0) {
      this.downPlayer(p, hitDir);
    } else {
      p.action = 'HURT';
      p.actionTimer = 0;
      p.actionDuration = 0.28;
      p.vx = hitDir * knockbackX * 0.55;
      p.vz = 0;
      this.queueSfx('punch');
    }
  }

  private updateItemsAndRevives(dt: number): void {
    const living = this.getLivingPlayers();

    // Pickup Coffee (+30% HP) & Marmita (+75% HP)
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.bobPhase += dt * 5.2;
      let picked = false;
      for (const p of living) {
        if (Math.abs(p.x - it.x) < 62 && Math.abs(p.footY - it.footY) < 42) {
          const healPct = it.kind === 'marmita' ? 0.75 : 0.3;
          const healAmt = Math.round(p.maxHp * healPct);
          p.hp = Math.min(p.maxHp, p.hp + healAmt);
          p.displayHp = Math.max(p.displayHp, p.hp);
          p.itemsPicked += 1;
          this.queueSfx('pickupItem');
          this.showToast(
            `${p.config.shortName}: ${it.kind === 'marmita' ? 'MARMITA +75% HP!' : 'CAFE +30% HP!'}`
          );
          picked = true;
          break;
        }
      }
      if (picked) this.items.splice(i, 1);
    }

    // Co-op Revive (stand near downed teammate for 2.0 seconds -> revives at 50% HP + 2s invuln!)
    for (const downedP of this.players) {
      if (!downedP.downed) continue;
      let rescuer: M16Player | null = null;
      for (const ally of living) {
        if (ally.slotId === downedP.slotId) continue;
        if (
          Math.abs(ally.x - downedP.x) < REVIVE_DIST_X &&
          Math.abs(ally.footY - downedP.footY) < REVIVE_DIST_Y
        ) {
          rescuer = ally;
          break;
        }
      }

      if (rescuer) {
        downedP.reviveProgress = Math.min(
          1,
          downedP.reviveProgress + dt / REVIVE_DURATION
        );
        if (downedP.reviveProgress >= 1) {
          downedP.downed = false;
          downedP.reviveProgress = 0;
          downedP.hp = Math.round(downedP.maxHp * 0.5);
          downedP.displayHp = downedP.hp;
          downedP.invuln = 2.0;
          downedP.action = 'IDLE';
          rescuer.revivesGiven += 1;
          this.queueSfx('reviveChime');
          this.showToast(
            `${rescuer.config.shortName} REVIVEU ${downedP.config.shortName}!`
          );
        }
      } else {
        downedP.reviveProgress = Math.max(0, downedP.reviveProgress - dt * 0.45);
      }
    }
  }

  private checkTeamWipe(dt: number): void {
    if (this.players.length === 0) return;
    const allDown = this.players.every((p) => p.downed || p.hp <= 0);
    if (!allDown) {
      this.teamWipeDelay = 0;
      return;
    }
    if (this.phase === 'PLAYING') {
      this.teamWipeDelay += dt;
      // Pause ~0.8s after the fall so player clearly sees the KO, then open arcade CONTINUE?
      if (this.teamWipeDelay >= 0.8) {
        this.teamWipeDelay = 0;
        this.phase = 'CONTINUE';
        this.continueTimer = 10.0;
        this.lastContinueWhole = 10;
        this.gameOverTriggered = false;
        this.bannerText = null;
        this.bannerSub = null;
        this.queueSfx('continueTick');
        this.emitHud();
        this.broadcastSnapshot();
      }
    }
  }

  private spawnWindowShards(): void {
    const winX = this.worldWidth - 115;
    const winY = 395;
    for (let i = 0; i < 30; i++) {
      this.glassShards.push({
        x: winX + (Math.random() * 90 - 45),
        y: winY + (Math.random() * 140 - 70),
        vx: -260 + Math.random() * 520,
        vy: -360 + Math.random() * 260,
        size: 8 + Math.random() * 12,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
        life: 1.1 + Math.random() * 0.7,
        color: i % 3 === 0 ? '#e0f2fe' : i % 3 === 1 ? '#7dd3fc' : '#ffffff',
      });
    }
  }

  private triggerWindowBreakEscape(): void {
    this.windowBroken = true;
    this.windowReady = false;
    this.goArrowActive = false;
    this.phase = 'WINDOW_ESCAPE';
    this.windowEscapeTimer = 1.75;
    this.screenShake = 16;
    this.screenFlashColor = '#bae6fd';
    this.screenFlashAlpha = 0.72;
    this.bannerText = 'FUGA PELO 5º ANDAR!';
    this.bannerSub = 'JANELA ESTILHACADA!';
    this.queueSfx('glassShatter');
    this.spawnWindowShards();
  }

  // =========================================================================
  // SECTION 6: DUAL SUB-BOSS — ANGOLEK P2 (CLANDESTINO) + KWID BRANCO
  // =========================================================================

  private spawnKwidDebris(x: number, footY: number): void {
    const colors = ['#ffffff', '#e2e8f0', '#facc15', '#f97316', '#94a3b8'];
    for (let i = 0; i < 34; i++) {
      this.glassShards.push({
        x: x + (Math.random() * 240 - 120),
        y: footY - 45 - Math.random() * 95,
        vx: -340 + Math.random() * 680,
        vy: -520 + Math.random() * 260,
        size: 8 + Math.random() * 14,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 16,
        life: 1.0 + Math.random() * 0.7,
        color: colors[i % colors.length],
      });
    }
  }

  private damageKwid(
    attacker: M16Player,
    rawDamage: number,
    sfx: 'punch' | 'kick' | 'heavy'
  ): void {
    const kw = this.kwidBoss;
    if (!kw || kw.destroyed) return;

    const dmg = Math.max(1, Math.round(rawDamage));
    kw.hp = Math.max(0, kw.hp - dmg);
    kw.shakeTimer = 0.16;
    kw.hitFlash = 0.12;

    attacker.damageDealt += dmg;
    attacker.kwidDamageDealt += dmg;
    attacker.combo += 1;
    attacker.comboTimer = 2.4;

    const ratio = kw.hp / Math.max(1, kw.maxHp);
    const nextStage: 0 | 1 | 2 | 3 =
      kw.hp <= 0 ? 3 : ratio <= 0.33 ? 2 : ratio <= 0.66 ? 1 : 0;
    if (nextStage > kw.stage) {
      kw.stage = nextStage;
      this.spawnKwidDebris(kw.x, kw.footY);
    }

    this.spawnVfx({
      t: 'HIT_SPARK',
      ownerSlot: attacker.slotId,
      x: kw.x + (Math.random() * 120 - 60),
      y: kw.footY - 78 + (Math.random() * 34 - 17),
      footY: kw.footY + 6,
      vx: 0,
      vy: 0,
      facing: attacker.facing,
      scale: sfx === 'heavy' ? 1.3 : 1.0,
      rot: Math.random() * Math.PI * 2,
      duration: 0.16,
      damage: 0,
      hitsRemaining: 0,
    });

    if (kw.hp <= 0) {
      this.explodeKwid(true);
    } else {
      this.queueSfx(sfx === 'heavy' ? 'kwidHeavy' : 'kwidHit');
      if (sfx === 'heavy') {
        this.screenShake = Math.max(this.screenShake, 7);
      }
    }
  }

  private explodeKwid(destroyedByPlayers: boolean): void {
    const kw = this.kwidBoss;
    if (!kw || kw.destroyed) return;
    kw.hp = 0;
    kw.stage = 3;
    kw.destroyed = true;
    kw.shakeTimer = 0.32;
    kw.hitFlash = 0.22;

    this.queueSfx('kwidExplode');
    this.screenShake = 18;
    this.screenFlashColor = '#fde047';
    this.screenFlashAlpha = 0.62;
    this.spawnKwidDebris(kw.x, kw.footY);

    if (destroyedByPlayers && this.subBoss && this.subBoss.action !== 'KO') {
      // ROUTE B: KWID DESTROYED FIRST -> TRIGGER ANGOLEK MODO FÚRIA! (+2000 PTS BONUS!)
      const sb = this.subBoss;
      sb.furyMode = true;
      sb.scale = 1.3;
      sb.attackCooldown = 0.5;
      sb.hitFlash = 0.28;
      if (sb.hp < sb.maxHp * 0.4) {
        sb.hp = Math.min(sb.maxHp, sb.hp + Math.round(sb.maxHp * 0.15));
      }
      this.furyRouteBonus = true;
      this.superBanner = '★ ANGOLEK MODO FURIA! (+2000 PTS BONUS!) ★';
      this.superBannerTimer = 3.2;
      this.showToast('KWID DESTRUIDO! ANGOLEK ENFURECEU!');
      this.queueSfx('toFraco');
      this.screenShake = 20;
    } else if (!this.subBoss || this.subBoss.action === 'KO') {
      // Route A chain-reaction explosion complete -> clear Section 6!
      this.bossClearDelay = 1.65;
      this.bannerText = 'ESTACIONAMENTO LIMPO!';
      this.bannerSub = 'ANGOLEK E KWID DERROTADOS!';
      this.bannerTimer = 2.0;
    }
  }

  private damageSubBoss(
    attacker: M16Player,
    rawDamage: number,
    knockbackX: number,
    knockbackY: number,
    stunSec: number,
    sfx: 'punch' | 'kick' | 'heavy'
  ): void {
    const sb = this.subBoss;
    if (!sb || sb.action === 'KO') return;

    const dmg = Math.max(1, Math.round(rawDamage));
    sb.hp = Math.max(0, sb.hp - dmg);
    sb.hitFlash = 0.13;

    attacker.damageDealt += dmg;
    attacker.combo += 1;
    attacker.comboTimer = 2.4;

    this.spawnVfx({
      t: 'HIT_SPARK',
      ownerSlot: attacker.slotId,
      x: sb.x,
      y: sb.footY + sb.airY - 96 * sb.scale,
      footY: sb.footY + 4,
      vx: 0,
      vy: 0,
      facing: attacker.facing,
      scale: sfx === 'heavy' ? 1.25 : 0.95,
      rot: Math.random() * Math.PI * 2,
      duration: 0.16,
      damage: 0,
      hitsRemaining: 0,
    });

    if (sfx === 'heavy') {
      this.screenShake = Math.max(this.screenShake, 7);
    }
    this.queueSfx(sfx);

    if (sb.hp <= 0) {
      sb.action = 'KO';
      sb.actionTimer = 0;
      sb.cellIdx = 12;
      sb.warnAlert = false;
      sb.vx = attacker.facing * Math.max(240, knockbackX);
      sb.vz = 0;
      sb.vy = -240;
      sb.airY = Math.min(sb.airY, -4);
      attacker.kills += 1;
      attacker.meter = Math.min(100, attacker.meter + 18);
      this.queueSfx('ko');
      this.screenShake = Math.max(this.screenShake, 14);

      // Cleanly K.O. any summoned parking-lot reinforcements
      for (const e of this.enemies) {
        if (e.state !== 'KO') {
          this.aiDirector.removeEnemy(e.id);
          e.hp = 0;
          e.state = 'KO';
          e.stateTimer = 0;
          e.deadTimer = 0.9;
          e.vy = -180;
        }
      }

      if (this.kwidBoss && !this.kwidBoss.destroyed) {
        // ROUTE A: Angolek KO'd while Kwid intact -> Kwid explodes in chain reaction 0.5s later!
        this.kwidAutoExplodeTimer = 0.52;
        this.showToast('ANGOLEK NOCAUTEADO! KWID EM CURTO-CIRCUITO!');
      } else {
        // ROUTE B: Fury Angolek defeated after Kwid destruction!
        this.bossClearDelay = 1.65;
        this.bannerText = 'ANGOLEK FURIA DERROTADO!';
        this.bannerSub = '+2000 PTS BONUS PARA TODA A EQUIPE!';
        this.bannerTimer = 2.0;
      }
      return;
    }

    // Super Armor during Voo Rasante dive (cannot be interrupted mid-flight!)
    if (sb.action === 'VOO_RASANTE') {
      return;
    }

    // Brief flinch on non-dive states (shorter in Fury Mode)
    sb.warnAlert = false;
    sb.action = 'HURT';
    sb.actionTimer = 0;
    sb.actionDuration = sb.furyMode ? Math.min(0.16, stunSec) : Math.min(0.24, stunSec);
    sb.cellIdx = 11;
    sb.vx = attacker.facing * knockbackX * (sb.furyMode ? 0.55 : 0.78);
    sb.vz = 0;
    if (knockbackY < 0 && !sb.furyMode) {
      sb.vy = knockbackY * 0.7;
      sb.airY = Math.min(sb.airY, -2);
    }
  }

  private updateSubBossAndKwid(dt: number): void {
    const kw = this.kwidBoss;
    const sb = this.subBoss;

    if (kw) {
      if (kw.shakeTimer > 0) kw.shakeTimer = Math.max(0, kw.shakeTimer - dt);
      if (kw.hitFlash > 0) kw.hitFlash = Math.max(0, kw.hitFlash - dt);
    }

    // Route A chain-reaction Kwid auto-explosion timer
    if (this.kwidAutoExplodeTimer > 0) {
      this.kwidAutoExplodeTimer -= dt;
      if (this.kwidAutoExplodeTimer <= 0) {
        this.kwidAutoExplodeTimer = 0;
        this.explodeKwid(false);
      }
    }

    // Post-victory dramatic pause before advancing from Act 2 (Section 6) -> Act 3 (Section 7 Parque Beira-Rio!)
    if (this.bossClearDelay > 0) {
      this.bossClearDelay -= dt;
      if (this.bossClearDelay <= 0) {
        this.bossClearDelay = 0;
        if (this.sectionIndex + 1 < MISSION_16C_STAGES.length) {
          this.loadSection(this.sectionIndex + 1, false);
        } else {
          this.finishAct(true);
        }
        return;
      }
    }

    if (!sb) return;

    if (sb.hitFlash > 0) sb.hitFlash = Math.max(0, sb.hitFlash - dt);
    if (sb.attackCooldown > 0) sb.attackCooldown = Math.max(0, sb.attackCooldown - dt);
    for (const [slot, cd] of sb.swoopCooldowns.entries()) {
      if (cd <= dt) sb.swoopCooldowns.delete(slot);
      else sb.swoopCooldowns.set(slot, cd - dt);
    }

    // Gravity for KO / HURT knockups
    if (sb.action !== 'VOO_RASANTE' && (sb.airY < 0 || sb.vy < 0)) {
      sb.vy += GRAVITY * dt;
      sb.airY += sb.vy * dt;
      if (sb.airY >= 0) {
        sb.airY = 0;
        sb.vy = 0;
      }
    }

    if (sb.action === 'KO') {
      sb.cellIdx = 12;
      sb.x = clamp(sb.x + sb.vx * dt, 70, this.worldWidth - 70);
      sb.vx *= Math.max(0, 1 - dt * 5.5);
      return;
    }

    // 50% HP Reinforcements (once): 1–2 zombies enter and are controlled by AI Director
    if (!sb.reinforcementsSpawned && sb.hp <= sb.maxHp * 0.5) {
      sb.reinforcementsSpawned = true;
      this.showToast('REFORCOS DO ESTACIONAMENTO!');
      this.spawnEnemyFromSpec({ kind: 'analista', side: 'left', delay: 0, laneRatio: 0.3 });
      this.spawnEnemyFromSpec({ kind: 'estagiario', side: 'right', delay: 0, laneRatio: 0.78 });
    }

    const living = this.getLivingPlayers();
    if (living.length === 0) {
      sb.action = 'IDLE';
      sb.cellIdx = 0;
      sb.warnAlert = false;
      sb.vx = 0;
      sb.vz = 0;
      return;
    }

    // Pick nearest living player
    let target = living[0];
    let bestDist = Infinity;
    for (const p of living) {
      const d = Math.hypot(p.x - sb.x, (p.footY - sb.footY) * 1.4);
      if (d < bestDist) {
        bestDist = d;
        target = p;
      }
    }

    const fury = sb.furyMode;
    sb.actionTimer += dt;

    if (sb.action === 'HURT') {
      sb.cellIdx = 11;
      sb.x = clamp(sb.x + sb.vx * dt, 70, this.worldWidth - 70);
      sb.vx *= Math.max(0, 1 - dt * 7);
      if (sb.actionTimer >= sb.actionDuration) {
        sb.action = 'IDLE';
        sb.actionTimer = 0;
        sb.vx = 0;
      }
      return;
    }

    if (sb.action === 'PUNCH' || sb.action === 'KICK') {
      const isKick = sb.action === 'KICK';
      sb.cellIdx = isKick ? 6 : 5;
      sb.vx *= Math.max(0, 1 - dt * 10);
      sb.x = clamp(sb.x + sb.vx * dt, 70, this.worldWidth - 70);

      const activeStart = fury ? 0.1 : 0.13;
      const activeEnd = fury ? 0.24 : 0.3;
      if (
        !sb.attackHasHit &&
        sb.actionTimer >= activeStart &&
        sb.actionTimer <= activeEnd
      ) {
        const reach = (isKick ? 132 : 116) * sb.scale;
        for (const p of living) {
          if (Math.abs(p.footY - sb.footY) > DEPTH_TOLERANCE) continue;
          const dx = (p.x - sb.x) * sb.facing;
          if (dx >= -24 && dx <= reach) {
            sb.attackHasHit = true;
            this.damagePlayer(
              p,
              fury ? (isKick ? 19 : 16) : isKick ? 15 : 12,
              sb.facing,
              isKick ? 300 : 220
            );
            break;
          }
        }
      }
      if (sb.actionTimer >= sb.actionDuration) {
        sb.action = 'IDLE';
        sb.actionTimer = 0;
        sb.attackCooldown = fury
          ? 0.58 + Math.random() * 0.35
          : 1.0 + Math.random() * 0.5;
      }
      return;
    }

    if (sb.action === 'TO_FRACO') {
      sb.cellIdx = 8;
      if (!sb.attackHasHit && sb.actionTimer >= (fury ? 0.14 : 0.18)) {
        sb.attackHasHit = true;
        this.queueSfx('toFraco');
        this.spawnVfx({
          t: 'SONIC_WAVE',
          ownerSlot: 0, // Hostile Sub-Boss projectile
          x: sb.x + sb.facing * (62 * sb.scale),
          y: sb.footY - 102 * sb.scale,
          footY: sb.footY,
          vx: sb.facing * (fury ? 940 : 780),
          vy: 0,
          facing: sb.facing,
          scale: fury ? 1.2 : 1.0,
          w: fury ? 156 : 128,
          duration: 1.6,
          damage: fury ? 18 : 14,
          hitsRemaining: 2,
        });
      }
      if (sb.actionTimer >= sb.actionDuration) {
        sb.action = 'IDLE';
        sb.actionTimer = 0;
        sb.attackCooldown = fury
          ? 0.72 + Math.random() * 0.35
          : 1.25 + Math.random() * 0.5;
      }
      return;
    }

    if (sb.action === 'VOO_WARN') {
      sb.cellIdx = 4; // Crouch telegraph pose
      sb.warnAlert = true;
      sb.facing = target.x >= sb.x ? 1 : -1;
      sb.swoopDir = sb.facing;
      // Gently align lane during warning telegraph
      const dy = target.footY - sb.footY;
      sb.footY = clamp(
        sb.footY + Math.sign(dy) * Math.min(Math.abs(dy), 120 * dt),
        this.floorMinY + 8,
        this.floorMaxY - 8
      );
      if (sb.actionTimer >= sb.actionDuration) {
        sb.action = 'VOO_RASANTE';
        sb.actionTimer = 0;
        sb.actionDuration = fury ? 0.78 : 0.86;
        sb.cellIdx = 9;
        sb.warnAlert = false;
        sb.airY = -52;
        sb.swoopCooldowns.clear();
        this.queueSfx('vooRasante');
        this.spawnVfx({
          t: 'WIND_CONE',
          ownerSlot: 0,
          x: sb.x + sb.swoopDir * (76 * sb.scale),
          y: sb.footY + sb.airY - 64 * sb.scale,
          footY: sb.footY + 2,
          vx: 0,
          vy: 0,
          facing: sb.swoopDir,
          scale: sb.scale,
          duration: sb.actionDuration,
          damage: 0,
          hitsRemaining: 0,
        });
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: 0,
          x: sb.x - sb.swoopDir * 24,
          y: sb.footY + sb.airY - 72,
          footY: sb.footY + 2,
          vx: 0,
          vy: 0,
          facing: sb.swoopDir,
          scale: fury ? 1.25 : 1.05,
          rot: 0,
          vRot: 5.5,
          duration: 0.42,
          damage: 0,
          hitsRemaining: 0,
        });
      }
      return;
    }

    if (sb.action === 'VOO_RASANTE') {
      sb.cellIdx = 9;
      sb.facing = sb.swoopDir;
      const swoopSpeed = fury ? 880 : 720;
      sb.x = clamp(sb.x + sb.swoopDir * swoopSpeed * dt, 78, this.worldWidth - 78);
      sb.airY = -52 + Math.sin(sb.actionTimer * 30) * 5;

      for (const p of living) {
        if ((sb.swoopCooldowns.get(p.slotId) ?? 0) > 0) continue;
        if (Math.abs(p.footY - sb.footY) > DEPTH_TOLERANCE + 10) continue;
        if (Math.abs(p.x - sb.x) > 84 * sb.scale) continue;
        sb.swoopCooldowns.set(p.slotId, 0.38);
        this.damagePlayer(p, fury ? 20 : 15, sb.swoopDir, 340);
        this.spawnVfx({
          t: 'FEATHER_BURST',
          ownerSlot: 0,
          x: p.x,
          y: p.footY - 90,
          footY: p.footY + 2,
          vx: 0,
          vy: 0,
          facing: sb.swoopDir,
          scale: 1.0,
          rot: Math.random() * Math.PI * 2,
          vRot: 5.5,
          duration: 0.36,
          damage: 0,
          hitsRemaining: 0,
        });
      }

      const hitEdge =
        (sb.swoopDir === 1 && sb.x >= this.worldWidth - 84) ||
        (sb.swoopDir === -1 && sb.x <= 84);
      if (hitEdge || sb.actionTimer >= sb.actionDuration) {
        sb.action = 'IDLE';
        sb.actionTimer = 0;
        sb.airY = 0;
        sb.vy = 0;
        sb.cellIdx = 0;
        sb.attackCooldown = fury
          ? 0.78 + Math.random() * 0.35
          : 1.3 + Math.random() * 0.45;
        this.queueSfx('land');
      }
      return;
    }

    // IDLE / WALK agile 2.5D movement & attack selection
    sb.facing = target.x >= sb.x ? 1 : -1;
    const dx = target.x - sb.x;
    const absDx = Math.abs(dx);
    const dy = target.footY - sb.footY;
    const absDy = Math.abs(dy);

    sb.strafeTimer -= dt;
    if (sb.strafeTimer <= 0) {
      sb.strafeSign = Math.random() < 0.5 ? 1 : -1;
      sb.strafeTimer = 0.8 + Math.random() * 0.9;
    }

    const moveSpeed = fury ? 268 : 206; // +30% speed in Fury Mode!
    const preferredX = absDx > 220 ? target.x - sb.facing * 95 : target.x - sb.facing * 105;
    const desiredVx =
      Math.abs(preferredX - sb.x) > 24
        ? Math.sign(preferredX - sb.x) * moveSpeed
        : 0;
    const desiredVz =
      absDy > 20
        ? Math.sign(dy) * moveSpeed * 0.62
        : sb.strafeSign * moveSpeed * 0.28;

    sb.x = clamp(sb.x + desiredVx * dt, 78, this.worldWidth - 78);
    sb.footY = clamp(
      sb.footY + desiredVz * dt,
      this.floorMinY + 10,
      this.floorMaxY - 10
    );

    if (Math.abs(desiredVx) > 10 || Math.abs(desiredVz) > 10) {
      sb.action = 'WALK';
      sb.walkTime += dt * (fury ? 1.3 : 1.0);
      sb.cellIdx = Math.floor(sb.walkTime * 9) % 2 === 0 ? 1 : 2;
    } else {
      sb.action = 'IDLE';
      sb.cellIdx = 0;
    }

    // Choose next attack when cooldown expires
    if (sb.attackCooldown <= 0) {
      const roll = Math.random();
      if (absDx <= 125 * sb.scale && absDy <= DEPTH_TOLERANCE) {
        // Close range melee: Punch or Kick
        const isKick = roll < 0.45;
        sb.action = isKick ? 'KICK' : 'PUNCH';
        sb.actionTimer = 0;
        sb.actionDuration = fury ? (isKick ? 0.36 : 0.32) : isKick ? 0.46 : 0.42;
        sb.attackHasHit = false;
        sb.vx = sb.facing * 140;
        this.queueSfx('whiff');
      } else if (absDx >= 170 && absDx <= 680 && absDy <= DEPTH_TOLERANCE + 22) {
        if (roll < 0.52) {
          // Voo Rasante with ~450ms "!" warning above head!
          sb.action = 'VOO_WARN';
          sb.actionTimer = 0;
          sb.actionDuration = fury ? 0.36 : 0.45;
          sb.warnAlert = true;
          sb.swoopDir = sb.facing;
          this.queueSfx('dasherAlert');
        } else {
          // Ranged "Tô Fraco!" sonic wave
          sb.action = 'TO_FRACO';
          sb.actionTimer = 0;
          sb.actionDuration = fury ? 0.42 : 0.54;
          sb.attackHasHit = false;
        }
      } else if (absDx > 240 && roll < 0.42) {
        // Long-range gap closer: Tô Fraco!
        sb.action = 'TO_FRACO';
        sb.actionTimer = 0;
        sb.actionDuration = fury ? 0.42 : 0.54;
        sb.attackHasHit = false;
      }
    }
  }

  // =========================================================================
  // SECTIONS 8 & 9: FINAL BOSS — TÉCNICO DE CLIMATIZAÇÃO (FASE 1 DIA / FASE 2 NOITE TURBO)
  // =========================================================================

  private spawnBossIceBlast(fb: M16FinalBoss): void {
    const isPhase2 = fb.bossPhase === 2;
    this.queueSfx('iceBlast');
    this.spawnVfx({
      t: 'ICE_BLAST',
      ownerSlot: 0, // Hostile boss projectile!
      x: fb.x + fb.facing * 92,
      y: fb.footY + fb.airY - 118,
      footY: fb.footY,
      vx: fb.facing * (isPhase2 ? 840 : 740),
      vy: 0,
      facing: fb.facing,
      scale: 1.0,
      w: 185,
      duration: 2.0,
      damage: isPhase2 ? 17 : 14,
      hitsRemaining: 2,
    });
  }

  private spawnBossIcePools(fb: M16FinalBoss): void {
    const living = this.getLivingPlayers();
    const count = living.length >= 2 ? 3 : 2;
    const minX = 165;
    const maxX = CANVAS_WIDTH - 165;
    const bandH = Math.max(40, this.floorMaxY - this.floorMinY);

    for (let i = 0; i < count; i++) {
      let px: number;
      let py: number;
      if (i < living.length) {
        const target = living[i];
        px = clamp(
          target.x + (Math.random() * 140 - 70),
          minX,
          maxX
        );
        py = clamp(
          target.footY + (Math.random() * 36 - 18),
          this.floorMinY + 18,
          this.floorMaxY - 16
        );
      } else {
        px = clamp(
          240 + Math.random() * (CANVAS_WIDTH - 480),
          minX,
          maxX
        );
        py = Math.round(
          this.floorMinY + 0.22 * bandH + Math.random() * (bandH * 0.56)
        );
      }

      // Avoid stacking directly on top of an existing pool
      if (
        this.icePools.some(
          (pl) => Math.abs(pl.x - px) < 135 && Math.abs(pl.footY - py) < 42
        )
      ) {
        px = clamp(px + (px > CANVAS_WIDTH * 0.5 ? -185 : 185), minX, maxX);
      }

      this.icePools.push({
        id: this.nextEntityId++,
        x: Math.round(px),
        footY: Math.round(clamp(py, this.floorMinY + 16, this.floorMaxY - 14)),
        age: 0,
        duration: 6.5,
      });
    }

    // Cap concurrent pools so the arena stays readable and fair
    while (this.icePools.length > 4) {
      this.icePools.shift();
    }

    this.queueSfx('icePool');
    this.screenShake = Math.max(this.screenShake, 8);
    this.showToast('CUIDADO! POCAS CONGELADAS! PULE ↑↑ PARA ESCAPAR!');
    // Brief frost flash from remote
    if (fb.bossPhase === 2) {
      this.screenFlashColor = '#38bdf8';
      this.screenFlashAlpha = Math.max(this.screenFlashAlpha, 0.22);
    }
  }

  private damageFinalBoss(
    attacker: M16Player,
    rawDamage: number,
    knockbackX: number,
    knockbackY: number,
    stunSec: number,
    sfx: 'punch' | 'kick' | 'heavy'
  ): void {
    const fb = this.finalBoss;
    if (!fb || fb.action === 'KO' || fb.action === 'TAUNT') return;

    // Guard / Evade [7]: mitigates 65% damage and never staggers
    if (fb.action === 'GUARD') {
      const chip = Math.max(1, Math.round(rawDamage * 0.35));
      fb.hp = Math.max(1, fb.hp - chip);
      fb.x = clamp(fb.x + attacker.facing * 26, 85, this.worldWidth - 85);
      attacker.damageDealt += chip;
      this.queueSfx('block');
      this.spawnVfx({
        t: 'HIT_SPARK',
        ownerSlot: attacker.slotId,
        x: fb.x - fb.facing * 32,
        y: fb.footY + fb.airY - 110,
        footY: fb.footY + 4,
        vx: 0,
        vy: 0,
        facing: attacker.facing,
        scale: 0.9,
        isGuard: true,
        rot: Math.random() * Math.PI * 2,
        duration: 0.16,
        damage: 0,
        hitsRemaining: 0,
      });
      return;
    }

    const dmg = Math.max(1, Math.round(rawDamage));
    fb.hp = Math.max(0, fb.hp - dmg);
    fb.hitFlash = 0.13;
    fb.comboHitsTaken += 1;

    attacker.damageDealt += dmg;
    attacker.combo += 1;
    attacker.comboTimer = 2.4;

    this.spawnVfx({
      t: 'HIT_SPARK',
      ownerSlot: attacker.slotId,
      x: fb.x,
      y: fb.footY + fb.airY - 112,
      footY: fb.footY + 4,
      vx: 0,
      vy: 0,
      facing: attacker.facing,
      scale: sfx === 'heavy' ? 1.3 : 0.98,
      rot: Math.random() * Math.PI * 2,
      duration: 0.16,
      damage: 0,
      hitsRemaining: 0,
    });

    if (sfx === 'heavy') {
      this.screenShake = Math.max(this.screenShake, 7);
    }
    this.queueSfx(sfx);

    if (fb.hp <= 0) {
      attacker.kills += 1;
      attacker.meter = Math.min(100, attacker.meter + 20);
      fb.warnAlert = false;

      // Clear any remaining summoned reinforcements & hostile boss ice blasts
      for (const e of this.enemies) {
        if (e.state !== 'KO') {
          this.aiDirector.removeEnemy(e.id);
          e.hp = 0;
          e.state = 'KO';
          e.stateTimer = 0;
          e.deadTimer = 0.85;
          e.vy = -180;
        }
      }
      for (let i = this.vfx.length - 1; i >= 0; i--) {
        if (this.vfx[i].ownerSlot === 0 && this.vfx[i].t === 'ICE_BLAST') {
          this.vfx.splice(i, 1);
        }
      }

      if (fb.bossPhase === 1) {
        // PHASE 1 DEFEATED -> LAUGHING TAUNT [10] -> TRANSITION TO TRECHO 9 (PORTAL JAPONES NOITE)!
        fb.action = 'TAUNT';
        fb.actionTimer = 0;
        fb.cellIdx = 10;
        fb.vx = 0;
        fb.vz = 0;
        fb.vy = 0;
        fb.airY = 0;
        this.queueSfx('bossTurboLaugh');
        this.screenShake = 16;
        this.screenFlashColor = '#0c4a6e';
        this.screenFlashAlpha = 0.72;
        this.bannerText = 'MODO 16°C TURBO MAXIMO!!';
        this.bannerSub = 'O TECNICO LIGOU O AR NO MAXIMO...';
        this.bannerTimer = 2.4;
        this.finalBossTransitionTimer = 2.0;
      } else {
        // PHASE 2 DEFEATED -> DRAMATIC SLOW-MO K.O. [9] + GOLDEN FLASH + CAMPAIGN VICTORY!
        fb.action = 'KO';
        fb.actionTimer = 0;
        fb.cellIdx = 9;
        fb.vx = attacker.facing * Math.max(220, knockbackX);
        fb.vz = 0;
        fb.vy = -260;
        fb.airY = Math.min(fb.airY, -4);
        this.icePools = [];
        for (const p of this.players) {
          p.chilled = false;
        }
        this.finalBossSlowMoTimer = 0.85;
        this.screenShake = 18;
        this.screenFlashColor = '#fde047';
        this.screenFlashAlpha = 0.65;
        this.queueSfx('ko');
        this.queueSfx('campaignVictory');
        this.bannerText = 'AR-CONDICIONADO EM 22°C!';
        this.bannerSub = 'MISSAO CUMPRIDA! A EQUIPE VENCEU!';
        this.bannerTimer = 3.2;
        this.finalBossVictoryDelay = 2.55;
      }
      return;
    }

    // Super armor during casting/summoning states
    if (
      fb.action === 'SUMMON' ||
      fb.action === 'ICE_FIRE' ||
      fb.action === 'POOL_CAST'
    ) {
      return;
    }

    // Anti-infinite combo escape: Guard / Evade [7] after 4 rapid hits!
    if (fb.comboHitsTaken >= 4) {
      fb.comboHitsTaken = 0;
      fb.warnAlert = false;
      fb.action = 'GUARD';
      fb.actionTimer = 0;
      fb.actionDuration = 0.44;
      fb.cellIdx = 7;
      fb.vx = -attacker.facing * 230;
      fb.vz = 0;
      this.queueSfx('block');
      return;
    }

    // Brief hurt flinch [8]
    fb.warnAlert = false;
    fb.action = 'HURT';
    fb.actionTimer = 0;
    fb.actionDuration =
      fb.bossPhase === 2 ? Math.min(0.15, stunSec) : Math.min(0.22, stunSec);
    fb.cellIdx = 8;
    fb.vx = attacker.facing * knockbackX * (fb.bossPhase === 2 ? 0.5 : 0.72);
    fb.vz = 0;
    if (knockbackY < 0 && fb.bossPhase === 1) {
      fb.vy = knockbackY * 0.65;
      fb.airY = Math.min(fb.airY, -2);
    }
  }

  private updateFinalBossAndIcePools(simDt: number, realDt: number): void {
    // 1. Update Frozen Ground Pools (Trecho 9)
    for (let i = this.icePools.length - 1; i >= 0; i--) {
      const pl = this.icePools[i];
      pl.age += simDt;
      if (pl.age >= pl.duration) {
        this.icePools.splice(i, 1);
      }
    }

    // 2. Phase 1 -> Phase 2 (Trecho 8 -> Trecho 9) transition timer
    if (this.finalBossTransitionTimer > 0) {
      this.finalBossTransitionTimer -= realDt;
      if (this.finalBossTransitionTimer <= 0) {
        this.finalBossTransitionTimer = 0;
        if (this.sectionIndex + 1 < MISSION_16C_STAGES.length) {
          this.loadSection(this.sectionIndex + 1, false);
        } else {
          this.finishAct(true);
        }
        return;
      }
    }

    // 3. Phase 2 Grand Finale Campaign Victory timer
    if (this.finalBossVictoryDelay > 0) {
      this.finalBossVictoryDelay -= realDt;
      if (this.finalBossVictoryDelay <= 0) {
        this.finalBossVictoryDelay = 0;
        this.finishAct(true);
        return;
      }
    }

    const fb = this.finalBoss;
    if (!fb) return;

    const dt = simDt;
    if (fb.hitFlash > 0) fb.hitFlash = Math.max(0, fb.hitFlash - dt);
    if (fb.attackCooldown > 0) {
      fb.attackCooldown = Math.max(0, fb.attackCooldown - dt);
    }
    if (fb.poolCooldown > 0) {
      fb.poolCooldown = Math.max(0, fb.poolCooldown - dt);
    }

    // Gravity for KO / HURT knockups
    if (fb.airY < 0 || fb.vy < 0) {
      fb.vy += GRAVITY * dt;
      fb.airY += fb.vy * dt;
      if (fb.airY >= 0) {
        fb.airY = 0;
        fb.vy = 0;
      }
    }

    if (fb.action === 'KO') {
      fb.cellIdx = 9;
      fb.x = clamp(fb.x + fb.vx * dt, 85, this.worldWidth - 85);
      fb.vx *= Math.max(0, 1 - dt * 5.2);
      return;
    }

    if (fb.action === 'TAUNT') {
      fb.cellIdx = 10;
      fb.actionTimer += dt;
      return;
    }

    const living = this.getLivingPlayers();
    if (living.length === 0) {
      fb.action = 'IDLE';
      fb.cellIdx = 0;
      fb.warnAlert = false;
      fb.vx = 0;
      fb.vz = 0;
      return;
    }

    // Target nearest living player
    let target = living[0];
    let bestDist = Infinity;
    for (const p of living) {
      const d = Math.hypot(p.x - fb.x, (p.footY - fb.footY) * 1.4);
      if (d < bestDist) {
        bestDist = d;
        target = p;
      }
    }

    const isPhase2 = fb.bossPhase === 2;
    const spdMult = isPhase2 ? 1.2 : 1.0;
    fb.actionTimer += dt;

    if (fb.action === 'HURT') {
      fb.cellIdx = 8;
      fb.x = clamp(fb.x + fb.vx * dt, 85, this.worldWidth - 85);
      fb.vx *= Math.max(0, 1 - dt * 7);
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.vx = 0;
      }
      return;
    }

    if (fb.action === 'GUARD') {
      fb.cellIdx = 7;
      fb.x = clamp(fb.x + fb.vx * dt, 85, this.worldWidth - 85);
      fb.vx *= Math.max(0, 1 - dt * 6);
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.vx = 0;
        fb.attackCooldown = Math.min(fb.attackCooldown, 0.35);
      }
      return;
    }

    if (fb.action === 'WRENCH') {
      fb.cellIdx = 3;
      if (
        !fb.attackHasHit &&
        fb.actionTimer >= 0.17 &&
        fb.actionTimer <= 0.32
      ) {
        for (const p of living) {
          if (Math.abs(p.footY - fb.footY) > 54) continue;
          const pdx = (p.x - fb.x) * fb.facing;
          if (pdx < -25 || pdx > 138) continue;
          this.damagePlayer(p, isPhase2 ? 18 : 15, fb.facing, 280);
          fb.attackHasHit = true;
          this.queueSfx('heavy');
          this.screenShake = Math.max(this.screenShake, 7);
          break;
        }
      }
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.attackCooldown = isPhase2 ? 0.68 : 0.92;
      }
      return;
    }

    if (fb.action === 'ICE_AIM') {
      fb.cellIdx = 4;
      fb.warnAlert = true;
      fb.facing = target.x >= fb.x ? 1 : -1;
      if (fb.actionTimer >= fb.actionDuration) {
        fb.warnAlert = false;
        fb.action = 'ICE_FIRE';
        fb.actionTimer = 0;
        fb.actionDuration = isPhase2 ? 0.56 : 0.36;
        fb.cellIdx = 5;
        fb.shotsRemaining = isPhase2 ? 2 : 1;
        fb.nextShotTimer = 0;
      }
      return;
    }

    if (fb.action === 'ICE_FIRE') {
      fb.cellIdx = 5;
      if (fb.shotsRemaining > 0) {
        fb.nextShotTimer -= dt;
        if (fb.nextShotTimer <= 0) {
          this.spawnBossIceBlast(fb);
          fb.shotsRemaining -= 1;
          fb.nextShotTimer = 0.22;
        }
      }
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.attackCooldown = isPhase2 ? 0.82 : 1.15;
      }
      return;
    }

    if (fb.action === 'POOL_AIM') {
      fb.cellIdx = 4;
      fb.warnAlert = true;
      if (fb.actionTimer >= fb.actionDuration) {
        fb.warnAlert = false;
        fb.action = 'POOL_CAST';
        fb.actionTimer = 0;
        fb.actionDuration = 0.42;
        fb.cellIdx = 5;
        fb.attackHasHit = false;
      }
      return;
    }

    if (fb.action === 'POOL_CAST') {
      fb.cellIdx = 5;
      if (!fb.attackHasHit && fb.actionTimer >= 0.1) {
        fb.attackHasHit = true;
        this.spawnBossIcePools(fb);
      }
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.poolCooldown = 6.2;
        fb.attackCooldown = 0.72;
      }
      return;
    }

    if (fb.action === 'SUMMON') {
      fb.cellIdx = 6;
      if (!fb.attackHasHit && fb.actionTimer >= 0.24) {
        fb.attackHasHit = true;
        this.queueSfx('dasherAlert');
        if (fb.bossPhase === 1) {
          this.showToast('REFORCOS DO AR-CONDICIONADO!');
          this.spawnEnemyFromSpec({
            kind: 'analista',
            side: 'left',
            delay: 0,
            laneRatio: 0.28,
          });
          this.spawnEnemyFromSpec({
            kind: 'estagiario',
            side: 'right',
            delay: 0,
            laneRatio: 0.76,
          });
          this.spawnEnemyFromSpec({
            kind: 'dasher',
            side: 'right',
            delay: 0,
            laneRatio: 0.5,
          });
        } else {
          this.showToast('ULTIMA ONDA CONGELADA!');
          this.spawnEnemyFromSpec({
            kind: 'supervisor',
            side: 'left',
            delay: 0,
            laneRatio: 0.3,
          });
          this.spawnEnemyFromSpec({
            kind: 'dasher',
            side: 'right',
            delay: 0,
            laneRatio: 0.55,
          });
          this.spawnEnemyFromSpec({
            kind: 'ti',
            side: 'left',
            delay: 0,
            laneRatio: 0.78,
            heavyThrowBias: true,
          });
        }
      }
      if (fb.actionTimer >= fb.actionDuration) {
        fb.action = 'IDLE';
        fb.actionTimer = 0;
        fb.attackCooldown = 0.9;
      }
      return;
    }

    // ---- NEUTRAL AI DECISION (IDLE / WALK) ----
    // Trigger one-time reinforcements summon: <= 60% HP (Phase 1) or <= 45% HP (Phase 2)
    const summonThreshold = isPhase2 ? 0.45 : 0.6;
    if (!fb.summonTriggered && fb.hp <= fb.maxHp * summonThreshold) {
      fb.summonTriggered = true;
      fb.action = 'SUMMON';
      fb.actionTimer = 0;
      fb.actionDuration = 0.78;
      fb.cellIdx = 6;
      fb.attackHasHit = false;
      fb.warnAlert = false;
      fb.vx = 0;
      fb.vz = 0;
      return;
    }

    const dx = target.x - fb.x;
    const dy = target.footY - fb.footY;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    fb.facing = dx >= 0 ? 1 : -1;

    // Slowly decay comboHitsTaken while neutral
    if (fb.comboHitsTaken > 0 && Math.random() < dt * 2) {
      fb.comboHitsTaken = Math.max(0, fb.comboHitsTaken - 1);
    }

    // Movement: pace & align lanes to strike or fire ice blasts
    const walkSpd = 195 * spdMult;
    let moving = false;
    fb.strafeTimer -= dt;
    if (fb.strafeTimer <= 0) {
      fb.strafeTimer = 1.1 + Math.random() * 1.1;
      fb.strafeSign = Math.random() < 0.5 ? 1 : -1;
    }

    const desiredDist = fb.attackCooldown <= 0.15 ? 105 : 230;
    if (absDx > desiredDist + 24) {
      fb.x += Math.sign(dx) * walkSpd * dt;
      moving = true;
    } else if (absDx < desiredDist - 40) {
      fb.x -= Math.sign(dx || 1) * walkSpd * 0.72 * dt;
      moving = true;
    }

    if (absDy > 22) {
      fb.footY = clamp(
        fb.footY + Math.sign(dy) * walkSpd * 0.65 * dt,
        this.floorMinY,
        this.floorMaxY
      );
      moving = true;
    } else if (fb.attackCooldown > 0.3) {
      fb.footY = clamp(
        fb.footY + fb.strafeSign * walkSpd * 0.28 * dt,
        this.floorMinY,
        this.floorMaxY
      );
    }

    fb.x = clamp(fb.x, 85, this.worldWidth - 85);
    fb.walkTime += dt * spdMult;
    fb.action = moving ? 'WALK' : 'IDLE';
    fb.cellIdx = moving ? (Math.floor(fb.walkTime * 8) % 2 === 0 ? 1 : 2) : 0;

    // Attack Selection when ready
    if (fb.attackCooldown <= 0) {
      // Phase 2 Frozen Ground Pools every ~6s
      if (isPhase2 && fb.poolCooldown <= 0 && this.icePools.length < 3) {
        fb.action = 'POOL_AIM';
        fb.actionTimer = 0;
        fb.actionDuration = 0.42;
        fb.cellIdx = 4;
        fb.warnAlert = true;
        this.queueSfx('dasherAlert');
        return;
      }

      if (absDx <= 132 && absDy <= 46) {
        // Close-range Wrench strike [3]
        fb.action = 'WRENCH';
        fb.actionTimer = 0;
        fb.actionDuration = isPhase2 ? 0.46 : 0.56;
        fb.cellIdx = 3;
        fb.attackHasHit = false;
      } else if (absDy <= 52 && absDx >= 150) {
        // Mid/Long-range Aim Remote [4] -> Fire Ice Blast [5] (Double Shot in Phase 2!)
        fb.action = 'ICE_AIM';
        fb.actionTimer = 0;
        fb.actionDuration = isPhase2 ? 0.36 : 0.42;
        fb.cellIdx = 4;
        fb.warnAlert = true;
        this.queueSfx('dasherAlert');
      }
    }
  }

  private finishAct(campaignVictory = true): void {
    if (this.phase === 'ACT_CLEAR') return;
    this.phase = 'ACT_CLEAR';
    if (campaignVictory && !this.stage.finalBossPhase) {
      this.queueSfx('victory');
    }

    const furyBonusPoints = this.furyRouteBonus ? 2000 : 0;

    const sorted = [...this.players].sort(
      (a, b) =>
        b.damageDealt + b.kills * 35 - (a.damageDealt + a.kills * 35)
    );
    const mvpSlot = sorted[0]?.slotId ?? 1;

    // Assign all 6 comic team titles cleanly without overlapping non-MVP slots
    const assignedTitle = new Map<number, { title: string; color: string }>();
    assignedTitle.set(mvpSlot, {
      title: 'FUNCIONARIO DO MES (MVP)',
      color: '#facc15',
    });

    const pickUnassigned = (
      list: M16Player[],
      predicate: (p: M16Player) => boolean,
      score: (p: M16Player) => number
    ): M16Player | undefined =>
      list
        .filter((p) => !assignedTitle.has(p.slotId) && predicate(p))
        .sort((a, b) => score(b) - score(a))[0];

    const angel = pickUnassigned(
      this.players,
      (p) => p.revivesGiven > 0,
      (p) => p.revivesGiven
    );
    if (angel) {
      assignedTitle.set(angel.slotId, {
        title: 'ANJO DA GUARDA',
        color: '#4ade80',
      });
    }

    const kwidChamp = pickUnassigned(
      this.players,
      (p) => p.kwidDamageDealt > 0,
      (p) => p.kwidDamageDealt
    );
    if (kwidChamp) {
      assignedTitle.set(kwidChamp.slotId, {
        title: 'DESTRUIDOR DE KWID',
        color: '#f97316',
      });
    }

    const coffeeLover = pickUnassigned(
      this.players,
      (p) => p.itemsPicked > 0,
      (p) => p.itemsPicked
    );
    if (coffeeLover) {
      assignedTitle.set(coffeeLover.slotId, {
        title: 'VICIADO EM CAFE',
        color: '#fb923c',
      });
    }

    const rhTerror = pickUnassigned(
      this.players,
      (p) => p.kills > 0,
      (p) => p.kills
    );
    if (rhTerror) {
      assignedTitle.set(rhTerror.slotId, {
        title: 'TERROR DO RH',
        color: '#f43f5e',
      });
    }

    const atestado = pickUnassigned(
      this.players,
      (p) => p.timesDowned >= 1,
      (p) => p.timesDowned
    );
    if (atestado) {
      assignedTitle.set(atestado.slotId, {
        title: 'ATESTADO MEDICO',
        color: '#c084fc',
      });
    }

    const summaries: Mission16PlayerSummary[] = sorted.map((p) => {
      const isMvp = p.slotId === mvpSlot;
      const badge = assignedTitle.get(p.slotId) ?? {
        title: 'SOBREVIVENTE DO 16°C',
        color: '#38bdf8',
      };

      return {
        slotId: p.slotId,
        fighterId: p.fighterId,
        palette: p.palette,
        name: p.config.shortName,
        damageDealt: Math.round(p.damageDealt),
        kwidDamageDealt: Math.round(p.kwidDamageDealt),
        kills: p.kills,
        revivesGiven: p.revivesGiven,
        itemsPicked: p.itemsPicked,
        timesDowned: p.timesDowned,
        portraitUrl: p.portraitUrl,
        victoryUrl: p.victoryUrl,
        isMvp,
        comicTitle: badge.title,
        comicBadgeColor: badge.color,
      };
    });

    const result: Mission16Result = {
      actNumber: this.stage.act,
      roomCode: this.net.roomCode || '0000',
      durationSec: Math.round(this.elapsedTotal),
      continuesUsed: this.continuesUsed,
      totalKills: this.players.reduce((s, p) => s + p.kills, 0),
      furyRouteBonus: this.furyRouteBonus,
      furyBonusPoints,
      campaignVictory,
      reachedSectionNumber: this.stage.sectionNumber,
      reachedSectionName: this.stage.name,
      players: summaries,
    };

    this.net.broadcast({ type: 'm16_act_clear', result });
    this.onActComplete(result);
  }

  private broadcastSnapshot(): void {
    const guests = this.net.getGuestSlots();
    if (guests.length === 0) {
      this.sfxQueue.length = 0;
      return;
    }

    const activeWave = this.stage.waves[this.waveIndex];
    const waveLabel =
      this.waveStarted && activeWave ? activeWave.label : null;

    const pkt: NetM16StatePacket = {
      type: 'm16_state',
      seq: ++this.netSeq,
      sectionIndex: this.sectionIndex,
      sectionName: this.stage.name,
      sectionSub: this.stage.subtitle,
      direction: this.stage.direction ?? 'ltr',
      phase: this.phase,
      continueTimer: Number(this.continueTimer.toFixed(1)),
      cameraMinX: Math.round(this.cameraMinX),
      cameraMaxX: Math.round(this.cameraMaxX),
      goArrowActive: this.goArrowActive,
      tetherBlockedSlots: Array.from(this.tetherBlockedSlots),
      tetherLaggingSlots: Array.from(this.tetherLaggingSlots),
      elevatorLeftOpen: this.elevatorLeftOpen,
      elevatorRightOpen: this.elevatorRightOpen,
      windowBroken: this.windowBroken,
      windowReady: this.windowReady,
      waveLabel,
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      superBanner: this.superBanner,
      toastText: this.toastText,
      screenShake: Math.round(this.screenShake),
      screenFlashColor: this.screenFlashColor,
      screenFlashAlpha: Number(this.screenFlashAlpha.toFixed(2)),
      players: this.players.map(
        (p): NetM16PlayerState => ({
          slotId: p.slotId,
          fighterId: p.fighterId,
          palette: p.palette,
          x: Math.round(p.x),
          footY: Math.round(p.footY),
          airY: Math.round(p.airY),
          facing: p.facing,
          action: p.action,
          cellIdx: getPlayerRenderCell(p),
          hp: Math.round(p.hp),
          displayHp: Math.round(p.displayHp),
          maxHp: p.maxHp,
          meter: Math.round(p.meter),
          downed: p.downed,
          reviveProgress: Number(p.reviveProgress.toFixed(2)),
          invuln: Number(p.invuln.toFixed(2)),
          hitFlash: Number(p.hitFlash.toFixed(2)),
          armorFlash: Number(p.armorFlash.toFixed(2)),
          combo: p.combo,
          kills: p.kills,
          damageDealt: Math.round(p.damageDealt),
          kwidDamageDealt: Math.round(p.kwidDamageDealt),
          revivesGiven: p.revivesGiven,
          itemsPicked: p.itemsPicked,
          escapedWindow: p.escapedWindow,
          chilled: p.chilled,
        })
      ),
      enemies: this.enemies.map(
        (e): NetM16EnemyState => ({
          id: e.id,
          kind: e.kind,
          x: Math.round(e.x),
          footY: Math.round(e.footY),
          airY: Math.round(e.airY),
          facing: e.facing,
          state: e.state,
          cellIdx: e.cellIdx,
          hp: Math.round(e.hp),
          maxHp: e.maxHp,
          hitFlash: Number(e.hitFlash.toFixed(2)),
          alpha: Number(e.alpha.toFixed(2)),
          warnAlert: e.warnAlert,
        })
      ),
      subBoss: this.subBoss
        ? ({
            x: Math.round(this.subBoss.x),
            footY: Math.round(this.subBoss.footY),
            airY: Math.round(this.subBoss.airY),
            facing: this.subBoss.facing,
            action: this.subBoss.action,
            cellIdx: this.subBoss.cellIdx,
            hp: Math.round(this.subBoss.hp),
            maxHp: this.subBoss.maxHp,
            hitFlash: Number(this.subBoss.hitFlash.toFixed(2)),
            furyMode: this.subBoss.furyMode,
            scale: Number(this.subBoss.scale.toFixed(2)),
            warnAlert: this.subBoss.warnAlert,
            alpha: Number(this.subBoss.alpha.toFixed(2)),
          } satisfies NetM16SubBossState)
        : null,
      kwid: this.kwidBoss
        ? ({
            x: Math.round(this.kwidBoss.x),
            footY: Math.round(this.kwidBoss.footY),
            hp: Math.round(this.kwidBoss.hp),
            maxHp: this.kwidBoss.maxHp,
            stage: this.kwidBoss.stage,
            shakeTimer: Number(this.kwidBoss.shakeTimer.toFixed(2)),
            hitFlash: Number(this.kwidBoss.hitFlash.toFixed(2)),
            destroyed: this.kwidBoss.destroyed,
          } satisfies NetM16KwidState)
        : null,
      finalBoss: this.finalBoss
        ? ({
            x: Math.round(this.finalBoss.x),
            footY: Math.round(this.finalBoss.footY),
            airY: Math.round(this.finalBoss.airY),
            facing: this.finalBoss.facing,
            action: this.finalBoss.action,
            cellIdx: this.finalBoss.cellIdx,
            hp: Math.round(this.finalBoss.hp),
            maxHp: this.finalBoss.maxHp,
            bossPhase: this.finalBoss.bossPhase,
            hitFlash: Number(this.finalBoss.hitFlash.toFixed(2)),
            warnAlert: this.finalBoss.warnAlert,
            alpha: Number(this.finalBoss.alpha.toFixed(2)),
          } satisfies NetM16FinalBossState)
        : null,
      icePools: this.icePools.map(
        (pl): NetM16IcePoolState => ({
          id: pl.id,
          x: pl.x,
          footY: pl.footY,
          age: Number(pl.age.toFixed(2)),
          duration: pl.duration,
        })
      ),
      props: this.props.map(
        (pr): NetM16PropState => ({
          id: pr.id,
          kind: pr.kind,
          x: pr.x,
          footY: pr.footY,
          broken: pr.broken,
          hitFlash: Number(pr.hitFlash.toFixed(2)),
        })
      ),
      items: this.items.map(
        (it): NetM16ItemState => ({
          id: it.id,
          kind: it.kind,
          x: it.x,
          footY: it.footY,
          bobPhase: Number(it.bobPhase.toFixed(2)),
        })
      ),
      projectiles: this.projectiles.map(
        (pr): NetM16ProjectileState => ({
          id: pr.id,
          kind: pr.kind,
          x: Math.round(pr.x),
          y: Math.round(pr.y),
          footY: Math.round(pr.footY),
          rot: Number(pr.rot.toFixed(2)),
          facing: pr.facing,
        })
      ),
      vfx: this.vfx
        .filter((v) => !(v.delay && v.delay > 0))
        .map(
          (v): NetFfaVfxItem => ({
            id: v.id,
            t: v.t,
            owner: v.ownerSlot,
            x: Math.round(v.x),
            y: Math.round(v.y),
            footY: Math.round(v.footY),
            facing: v.facing,
            scale: Number(v.scale.toFixed(2)),
            idx: v.idx,
            layer: v.layer,
            w: v.w !== undefined ? Math.round(v.w) : undefined,
            h: v.h !== undefined ? Math.round(v.h) : undefined,
            rot: v.rot !== undefined ? Number(v.rot.toFixed(3)) : undefined,
            isGuard: v.isGuard,
            tx: v.tx !== undefined ? Math.round(v.tx) : undefined,
            ty: v.ty !== undefined ? Math.round(v.ty) : undefined,
            aiming: v.aiming,
            mount: v.mount,
            age: Number(v.age.toFixed(2)),
          })
        ),
      sfxQueue: [...this.sfxQueue],
    };

    this.sfxQueue.length = 0;
    this.net.broadcast(pkt);
  }

  private emitHud(overrideWaveLabel?: string | null): void {
    const activeWave = this.stage.waves[this.waveIndex];
    const waveLabel =
      overrideWaveLabel !== undefined
        ? overrideWaveLabel
        : this.waveStarted && activeWave
          ? activeWave.label
          : null;

    const hudPlayers: Mission16HudPlayer[] = this.players.map((p) => ({
      slotId: p.slotId,
      fighterId: p.fighterId,
      palette: p.palette,
      name: p.config.shortName,
      hp: Math.round(p.hp),
      displayHp: Math.round(p.displayHp),
      maxHp: p.maxHp,
      meter: Math.round(p.meter),
      downed: p.downed,
      reviveProgress: p.reviveProgress,
      kills: p.kills,
      combo: p.combo,
      isLocal: p.slotId === this.localSlotId,
    }));

    const bossHud: Mission16BossHudState | null =
      this.stage.subBossParking && (this.subBoss || this.kwidBoss)
        ? {
            angolekHp: Math.round(this.subBoss?.hp ?? 0),
            angolekMaxHp: this.subBoss?.maxHp ?? 340,
            angolekFury: Boolean(this.subBoss?.furyMode),
            angolekAlive: Boolean(this.subBoss && this.subBoss.action !== 'KO'),
            kwidHp: Math.round(this.kwidBoss?.hp ?? 0),
            kwidMaxHp: this.kwidBoss?.maxHp ?? 320,
            kwidStage: this.kwidBoss?.stage ?? 0,
            kwidDestroyed: Boolean(this.kwidBoss?.destroyed),
          }
        : null;

    const finalBossHud: Mission16FinalBossHudState | null =
      this.stage.finalBossPhase && this.finalBoss
        ? {
            name:
              this.finalBoss.bossPhase === 2
                ? 'TECNICO DE CLIMATIZACAO (16°C TURBO)'
                : 'TECNICO DE CLIMATIZACAO',
            hp: Math.round(this.finalBoss.hp),
            maxHp: this.finalBoss.maxHp,
            bossPhase: this.finalBoss.bossPhase,
            alive:
              this.finalBoss.action !== 'KO' &&
              this.finalBoss.action !== 'TAUNT',
          }
        : null;

    this.onHudUpdate({
      roomCode: this.net.roomCode || '0000',
      playerCount: Math.max(1, this.players.length),
      maxPlayers: M16_MAX_PLAYERS,
      localSlotId: this.localSlotId,
      actNumber: this.stage.act,
      sectionIndex: this.sectionIndex,
      sectionTotal: MISSION_16C_STAGES.length,
      sectionName: this.stage.name,
      sectionSub: this.stage.subtitle,
      direction: this.stage.direction ?? 'ltr',
      waveLabel,
      phase: this.phase,
      continueTimer: Math.ceil(this.continueTimer),
      bannerText: this.bannerText,
      bannerSub: this.bannerSub,
      superBanner: this.superBanner,
      toastText: this.toastText,
      showGoArrow: this.goArrowActive,
      showWaitTeam: this.tetherBlockedSlots.has(this.localSlotId),
      showCatchUpArrow: this.tetherLaggingSlots.has(this.localSlotId),
      windowReady: this.windowReady,
      bossHud,
      finalBossHud,
      players: hudPlayers,
      paused: this.paused,
      showCommandList: this.showCommandList,
      pingMs: this.net.pingMs,
      isHost: this.role === 'host',
    });
  }

  // =========================================================================
  // PURE PIXEL NEAREST-NEIGHBOR 2.5D RENDERER (1x FIXED CAMERA + Y-SORTING)
  // =========================================================================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const shakeX =
      this.screenShake > 0 ? Math.round((Math.random() - 0.5) * this.screenShake) : 0;
    const shakeY =
      this.screenShake > 0 ? Math.round((Math.random() - 0.5) * this.screenShake) : 0;
    const camX = Math.round(this.cameraX) - shakeX;

    ctx.save();
    ctx.translate(-camX, shakeY);

    // 1) Draw Stage Background (with Parallax camX for Trecho 7 Parque Beira-Rio!)
    this.renderBackground(ctx, camX);

    // 1.5) Draw Trecho 9 Frozen Ground Pools strictly BEHIND all ground shadows, props, enemies & fighters!
    if (this.icePools.length > 0) {
      this.renderIcePools(ctx);
    }

    // 2) Draw Trecho 3 Open Elevator Door Overlays [16] aligned over FL 16 bays
    if (this.stage.bgKind === 'elevador') {
      this.renderElevatorDoors(ctx);
    }

    // 3) Draw Trecho 4 Shattered Window Overlay [17] when broken (or subtle prompt frame when ready)
    if (this.stage.windowEscape) {
      this.renderQuintoWindow(ctx);
    }

    const vfxToDraw: Array<{
      t: NetFfaVfxItem['t'];
      x: number;
      y: number;
      footY: number;
      facing: 1 | -1;
      scale: number;
      idx?: number;
      layer?: 'back' | 'front';
      w?: number;
      h?: number;
      rot?: number;
      isGuard?: boolean;
      tx?: number;
      ty?: number;
      aiming?: boolean;
      mount?: 'left' | 'top' | 'right';
      age: number;
      duration?: number;
    }> =
      this.role === 'host'
        ? this.vfx
            .filter((v) => !(v.delay && v.delay > 0))
            .map((v) => ({
              t: v.t,
              x: v.x,
              y: v.y,
              footY: v.footY,
              facing: v.facing,
              scale: v.scale,
              idx: v.idx,
              layer: v.layer,
              w: v.w,
              h: v.h,
              rot: v.rot,
              isGuard: v.isGuard,
              tx: v.tx,
              ty: v.ty,
              aiming: v.aiming,
              mount: v.mount,
              age: v.age,
              duration: v.duration,
            }))
        : this.guestVfx.map((v) => ({
            t: v.t,
            x: v.x,
            y: v.y,
            footY: v.footY,
            facing: v.facing,
            scale: v.scale,
            idx: v.idx,
            layer: v.layer,
            w: v.w,
            h: v.h,
            rot: v.rot,
            isGuard: v.isGuard,
            tx: v.tx,
            ty: v.ty,
            aiming: v.aiming,
            mount: v.mount,
            age: v.age ?? 0,
          }));

    // 3.5) Back-layer PPT slides (behind all fighters, enemies, props)
    for (const v of vfxToDraw) {
      if (v.t === 'PPT' && v.layer === 'back') {
        this.renderVfxItem(ctx, v);
      }
    }

    // 4) Y-Sorted 2.5D Drawables (props, items, enemies, players, projectiles, VFX)
    const drawList: Array<{ sortY: number; priority: number; draw: () => void }> = [];

    for (const pr of this.props) {
      drawList.push({
        sortY: pr.footY,
        priority: 1,
        draw: () => this.renderProp(ctx, pr),
      });
    }

    for (const it of this.items) {
      drawList.push({
        sortY: it.footY + 1,
        priority: 1,
        draw: () => this.renderItem(ctx, it),
      });
    }

    for (const e of this.enemies) {
      drawList.push({
        sortY: e.footY,
        priority: 1,
        draw: () => this.renderEnemy(ctx, e),
      });
    }

    if (this.kwidBoss) {
      const kw = this.kwidBoss;
      drawList.push({
        sortY: kw.footY,
        priority: 1,
        draw: () => this.renderKwidBoss(ctx, kw),
      });
    }

    if (this.subBoss) {
      const sb = this.subBoss;
      drawList.push({
        sortY: sb.footY,
        priority: 2,
        draw: () => this.renderSubBoss(ctx, sb),
      });
    }

    if (this.finalBoss) {
      const fb = this.finalBoss;
      drawList.push({
        sortY: fb.footY,
        priority: 2,
        draw: () => this.renderFinalBoss(ctx, fb),
      });
    }

    for (const p of this.players) {
      drawList.push({
        sortY: p.footY,
        priority: 2,
        draw: () => this.renderPlayer(ctx, p),
      });
    }

    for (const proj of this.projectiles) {
      drawList.push({
        sortY: proj.footY + 2,
        priority: 2,
        draw: () => this.renderProjectile(ctx, proj),
      });
    }

    for (const v of vfxToDraw) {
      if (v.t === 'PPT' && v.layer === 'back') continue;
      if (v.t === 'HABITESE') {
        const isBlueprint = v.idx === 1 || (v.idx === undefined && v.age < 0.32);
        const isHouse = !isBlueprint && (v.idx === 2 || (v.idx === undefined && v.age < 0.87));
        const sortY = isBlueprint ? v.footY - 3 : isHouse ? v.footY + 3 : 9500;
        drawList.push({
          sortY,
          priority: isBlueprint ? 0 : 3,
          draw: () => this.renderVfxItem(ctx, v),
        });
        continue;
      }
      if (v.t === 'CAFFEINE_AURA') {
        // Strictly behind Miguel at his footY
        drawList.push({
          sortY: v.footY - 1,
          priority: 0,
          draw: () => this.renderVfxItem(ctx, v),
        });
        continue;
      }
      const isOverlayVfx =
        v.t === 'HIT_SPARK' ||
        v.t === 'CCTV_CAM' ||
        v.t === 'LASER_SHOT' ||
        v.t === 'PIGEON' ||
        v.t === 'FEATHER_BURST' ||
        v.t === 'STAMP_MARK' ||
        v.t === 'CAFFEINE_CAP' ||
        v.t === 'CAFFEINE_TRAIL' ||
        v.t === 'SUPER_RING';
      drawList.push({
        sortY: isOverlayVfx ? 9500 : v.footY + (v.t === 'PPT' ? 6 : 2),
        priority: 3,
        draw: () => this.renderVfxItem(ctx, v),
      });
    }

    drawList.sort((a, b) =>
      a.sortY !== b.sortY ? a.sortY - b.sortY : a.priority - b.priority
    );
    for (const item of drawList) {
      item.draw();
    }

    // 5) Pixel glass shards (Trecho 4 finale)
    for (const sh of this.glassShards) {
      ctx.save();
      ctx.translate(Math.round(sh.x), Math.round(sh.y));
      ctx.rotate(sh.rot);
      ctx.fillStyle = sh.color;
      ctx.fillRect(-sh.size * 0.5, -sh.size * 0.35, sh.size, sh.size * 0.7);
      ctx.restore();
    }

    ctx.restore(); // undo camera translate

    // 5.5) Pixelated falling snowflakes overlay in Trecho 9 (Portal Japonês Noite — 16°C Turbo!)
    if (this.snowflakes.length > 0) {
      ctx.save();
      for (const fl of this.snowflakes) {
        ctx.fillStyle = fl.size >= 6 ? 'rgba(224,242,254,0.85)' : 'rgba(125,211,252,0.72)';
        ctx.fillRect(Math.round(fl.x), Math.round(fl.y), fl.size, fl.size);
      }
      ctx.restore();
    }

    // Screen flash overlay
    if (this.screenFlashAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = this.screenFlashAlpha;
      ctx.fillStyle = this.screenFlashColor;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderBackground(ctx: CanvasRenderingContext2D, camX: number): void {
    const m16 = this.assets.mission16;
    if (this.stage.bgKind === 'corredor_tiled') {
      const tiles = this.stage.tileCount ?? 3;
      const tileW = Math.round(this.worldWidth / tiles);
      for (let i = 0; i < tiles; i++) {
        ctx.drawImage(m16.bgCorredor, i * tileW, 0, tileW, CANVAS_HEIGHT);
      }
      return;
    }
    if (this.stage.bgKind === 'rua_itajai') {
      const tiles = this.stage.tileCount ?? 3;
      const tileW = Math.round(this.worldWidth / tiles);
      for (let i = 0; i < tiles; i++) {
        const bg = i % 2 === 1 ? m16.bgRua2 : m16.bgRua1;
        ctx.drawImage(bg, i * tileW, 0, tileW, CANVAS_HEIGHT);
      }
      return;
    }
    if (this.stage.bgKind === 'parque_beira_rio') {
      // 3-Layer Pure Pixel Parallax (Nearest Neighbor, integer coordinates!)
      // Layer 1: Sky & Mountains (0.25x infinite seamless loop)
      const skyOff =
        (((Math.round(camX * 0.25) % CANVAS_WIDTH) + CANVAS_WIDTH) %
          CANVAS_WIDTH);
      const skyBaseX = camX - skyOff;
      ctx.drawImage(m16.bgParqueSky, skyBaseX, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.drawImage(
        m16.bgParqueSky,
        skyBaseX + CANVAS_WIDTH,
        0,
        CANVAS_WIDTH,
        CANVAS_HEIGHT
      );

      // Layer 2: Midground [mid_2 (Benches) | mid_1 (Skatepark) | mid_2 (Benches)] at 1.0x
      const tiles = this.stage.tileCount ?? 3;
      const tileW = Math.round(this.worldWidth / tiles);
      for (let i = 0; i < tiles; i++) {
        const mid = i === 1 ? m16.bgParqueMid1 : m16.bgParqueMid2;
        ctx.drawImage(mid, i * tileW, 0, tileW, CANVAS_HEIGHT);
      }

      // Layer 3: Walkable Beira-Rio Paved Ground (1.0x across all 3 blocks)
      for (let i = 0; i < tiles; i++) {
        ctx.drawImage(m16.bgParqueChao, i * tileW, 0, tileW, CANVAS_HEIGHT);
      }
      return;
    }
    if (this.stage.bgKind === 'torii_dia') {
      ctx.drawImage(this.assets.arenas.torii_dia, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      return;
    }
    if (this.stage.bgKind === 'torii_noite') {
      ctx.drawImage(this.assets.arenas.torii_noite, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      return;
    }
    if (this.stage.bgKind === 'estacionamento') {
      ctx.drawImage(this.assets.arenas.kwid, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      return;
    }
    if (this.stage.bgKind === 'elevador') {
      ctx.drawImage(m16.bgElevador, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      return;
    }
    const img =
      this.stage.bgKind === 'quinto'
        ? this.assets.arenas.quinto
        : this.assets.arenas.escritorio;
    ctx.drawImage(img, 0, 0, this.worldWidth, CANVAS_HEIGHT);
  }

  private renderIcePools(ctx: CanvasRenderingContext2D): void {
    const cell = this.assets.mission16.bossGeloVfx[1];
    if (!cell) return;
    const w = 190;
    const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
    for (const pl of this.icePools) {
      const fadeIn = Math.min(1, pl.age / 0.22);
      const remaining = Math.max(0, pl.duration - pl.age);
      const fadeOut = remaining < 0.75 ? remaining / 0.75 : 1;
      const blink =
        remaining < 0.9 && Math.floor(performance.now() / 85) % 2 === 0
          ? 0.55
          : 1;
      ctx.save();
      ctx.globalAlpha = clamp(fadeIn * fadeOut * blink * 0.95, 0, 1);
      ctx.drawImage(
        cell.canvas,
        Math.round(pl.x - w * 0.5),
        Math.round(pl.footY - h * 0.52),
        w,
        h
      );
      ctx.restore();
    }
  }

  private renderElevatorDoors(ctx: CanvasRenderingContext2D): void {
    const openDoor = this.assets.mission16.objetos[16];
    if (!openDoor) return;

    const drawBay = (bay: {
      readonly x0: number;
      readonly x1: number;
      readonly y0: number;
      readonly y1: number;
    }) => {
      const bx = Math.round(bay.x0 * CANVAS_WIDTH);
      const by = Math.round(bay.y0 * CANVAS_HEIGHT);
      const bw = Math.round((bay.x1 - bay.x0) * CANVAS_WIDTH);
      const bh = Math.round((bay.y1 - bay.y0) * CANVAS_HEIGHT);
      ctx.drawImage(openDoor.canvas, bx, by, bw, bh);
    };

    if (this.elevatorLeftOpen) drawBay(ELEVATOR_BAYS.left);
    if (this.elevatorRightOpen) drawBay(ELEVATOR_BAYS.right);
  }

  private renderQuintoWindow(ctx: CanvasRenderingContext2D): void {
    const winW = 210;
    const winH = 235;
    const winX = this.worldWidth - winW - 22;
    const winY = 278;

    if (this.windowBroken) {
      const brokenWin = this.assets.mission16.objetos[17];
      if (brokenWin) {
        ctx.drawImage(brokenWin.canvas, winX, winY, winW, winH);
      }
    } else if (this.windowReady) {
      // Blinking cyan target frame showing breakable 5th-floor escape window
      const blink = Math.floor(performance.now() / 220) % 2 === 0;
      ctx.save();
      ctx.strokeStyle = blink ? '#38bdf8' : '#fef08a';
      ctx.lineWidth = 4;
      ctx.strokeRect(winX, winY, winW, winH);
      ctx.restore();
    }
  }

  private renderProp(ctx: CanvasRenderingContext2D, pr: M16Prop): void {
    const m16 = this.assets.mission16;
    const isStreet = pr.kind === 'cone' || pr.kind === 'bag' || pr.kind === 'parcel';
    const isPark = pr.kind === 'bench' || pr.kind === 'snack' || pr.kind === 'crate';

    let cell: SpriteCell | undefined;
    let w = 0;
    let h = 0;

    if (isPark) {
      const baseIdx = pr.kind === 'bench' ? 0 : pr.kind === 'snack' ? 1 : 2;
      const intactCell = m16.propsParque[baseIdx];
      cell = m16.propsParque[pr.broken ? baseIdx + 3 : baseIdx];
      if (!cell || !intactCell) return;
      const targetIntactH = pr.kind === 'snack' ? 132 : pr.kind === 'bench' ? 96 : 94;
      const scale = targetIntactH / Math.max(1, intactCell.height);
      w = Math.round(cell.width * scale);
      h = Math.round(cell.height * scale);
    } else if (isStreet) {
      const baseIdx = pr.kind === 'cone' ? 0 : pr.kind === 'bag' ? 1 : 2;
      const intactCell = m16.propsRua[baseIdx];
      cell = m16.propsRua[pr.broken ? baseIdx + 3 : baseIdx];
      if (!cell || !intactCell) return;
      const targetIntactH = pr.kind === 'bag' ? 98 : pr.kind === 'parcel' ? 92 : 94;
      const scale = targetIntactH / Math.max(1, intactCell.height);
      w = Math.round(cell.width * scale);
      h = Math.round(cell.height * scale);
    } else {
      const idx =
        pr.kind === 'trash'
          ? pr.broken
            ? 7
            : 6
          : pr.kind === 'box'
            ? pr.broken
              ? 9
              : 8
            : pr.broken
              ? 11
              : 10;
      cell = m16.objetos[idx];
      if (!cell) return;
      const scale = pr.kind === 'cart' ? 1.55 : 1.32;
      w = Math.round(cell.width * scale);
      h = Math.round(cell.height * scale);
    }

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(pr.x, pr.footY, Math.round(w * 0.42), 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(cell.canvas, Math.round(pr.x - w * 0.5), Math.round(pr.footY - h + 6), w, h);
    ctx.restore();
  }

  /**
   * Fast iOS-safe pure-pixel sprite tinting via a single reusable offscreen canvas (ZERO ctx.filter!).
   */
  private drawTintedCell(
    ctx: CanvasRenderingContext2D,
    cell: SpriteCell,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    tintColor: string
  ): void {
    if (!this.tintCanvas) {
      this.tintCanvas = document.createElement('canvas');
      this.tintCtx = this.tintCanvas.getContext('2d');
    }
    const tc = this.tintCanvas;
    const tctx = this.tintCtx;
    if (!tctx) {
      ctx.drawImage(cell.canvas, dx, dy, dw, dh);
      return;
    }
    if (tc.width !== cell.width || tc.height !== cell.height) {
      tc.width = cell.width;
      tc.height = cell.height;
    }
    tctx.clearRect(0, 0, tc.width, tc.height);
    tctx.globalCompositeOperation = 'source-over';
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(cell.canvas, 0, 0);
    tctx.globalCompositeOperation = 'source-atop';
    tctx.fillStyle = tintColor;
    tctx.fillRect(0, 0, tc.width, tc.height);
    tctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(tc, dx, dy, dw, dh);
  }

  private renderKwidBoss(ctx: CanvasRenderingContext2D, kw: M16KwidBoss): void {
    const baseCell = this.assets.kwid[0];
    const cell = this.assets.kwid[kw.stage] ?? baseCell;
    if (!cell || !baseCell) return;

    const scale = KWID_TARGET_WIDTH / Math.max(1, baseCell.width);
    const drawW = Math.round(cell.width * scale);
    const drawH = Math.round(cell.height * scale);

    let ox = 0;
    let oy = 0;
    if (kw.shakeTimer > 0) {
      ox = Math.round((Math.random() - 0.5) * 12);
      oy = Math.round((Math.random() - 0.5) * 6);
    }

    ctx.save();
    // Asphalt shadow under Kwid tires
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.ellipse(kw.x, kw.footY + 2, Math.round(drawW * 0.44), 16, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(Math.round(kw.x + ox), Math.round(kw.footY + 6 + oy));
    ctx.scale(-1, 1); // Facing LEFT toward the approaching players!
    if (kw.hitFlash > 0) {
      this.drawTintedCell(
        ctx,
        cell,
        Math.round(-drawW * 0.5),
        -drawH,
        drawW,
        drawH,
        'rgba(255,255,255,0.68)'
      );
    } else {
      ctx.drawImage(cell.canvas, Math.round(-drawW * 0.5), -drawH, drawW, drawH);
    }
    ctx.restore();
  }

  private renderSubBoss(ctx: CanvasRenderingContext2D, sb: M16SubBoss): void {
    const angolekAssets = this.assets.fighters.angolek;
    const cells =
      angolekAssets.p2AltCells && angolekAssets.p2AltCells.length > 0
        ? angolekAssets.p2AltCells
        : angolekAssets.cells;
    if (!cells || cells.length === 0) return;

    const cell = cells[clamp(sb.cellIdx, 0, cells.length - 1)] ?? cells[0];
    const idleH = Math.max(1, cells[0]?.height ?? 100);
    const scale = (TARGET_IDLE_HEIGHT * sb.scale) / idleH;
    const w = Math.round(cell.width * scale);
    const h = Math.round(cell.height * scale);

    ctx.save();
    ctx.globalAlpha = sb.alpha;

    // Ground shadow (expanded in Fury Mode)
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(
      sb.x,
      sb.footY,
      Math.round(48 * sb.scale),
      Math.round(12 * sb.scale),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // Subtle fiery pixel ring on ground when in Fury Mode
    if (sb.furyMode && sb.action !== 'KO') {
      const pulse = Math.floor(performance.now() / 85) % 2 === 0;
      ctx.fillStyle = pulse ? 'rgba(239,68,68,0.48)' : 'rgba(254,240,138,0.42)';
      ctx.beginPath();
      ctx.ellipse(
        sb.x,
        sb.footY - 2,
        Math.round(58 * sb.scale),
        Math.round(16 * sb.scale),
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    ctx.save();
    ctx.translate(Math.round(sb.x), Math.round(sb.footY + sb.airY + 4));
    ctx.scale(sb.facing, 1);

    if (sb.hitFlash > 0) {
      this.drawTintedCell(
        ctx,
        cell,
        Math.round(-w * 0.5),
        -h,
        w,
        h,
        'rgba(255,255,255,0.72)'
      );
    } else if (sb.furyMode && sb.action !== 'KO') {
      // Continuous fast iOS-safe alternating RED / WHITE Fury Mode flash (ZERO ctx.filter!)
      const flashWhite = Math.floor(performance.now() / 85) % 2 === 0;
      this.drawTintedCell(
        ctx,
        cell,
        Math.round(-w * 0.5),
        -h,
        w,
        h,
        flashWhite ? 'rgba(255,255,255,0.46)' : 'rgba(239,35,35,0.54)'
      );
    } else {
      ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
    }
    ctx.restore();

    // "!" Alert icon [12] above head during Voo Rasante warning (~450ms)
    if (sb.warnAlert) {
      const alertCell = this.assets.mission16.objetos[12];
      if (alertCell) {
        const aw = Math.round(alertCell.width * 1.05);
        const ah = Math.round(alertCell.height * 1.05);
        const bounce = Math.round(Math.sin(performance.now() * 0.028) * 7);
        ctx.drawImage(
          alertCell.canvas,
          Math.round(sb.x - aw * 0.5),
          Math.round(sb.footY - h - ah - 12 + bounce),
          aw,
          ah
        );
      }
    }

    ctx.restore();
  }

  private renderFinalBoss(ctx: CanvasRenderingContext2D, fb: M16FinalBoss): void {
    const cells = this.assets.mission16.bossTecnico;
    if (!cells || cells.length === 0) return;

    const cell = cells[clamp(fb.cellIdx, 0, cells.length - 1)] ?? cells[0];
    const idleH = Math.max(1, cells[0]?.height ?? 100);
    const scale = (TARGET_IDLE_HEIGHT * 1.18) / idleH;
    const w = Math.round(cell.width * scale);
    const h = Math.round(cell.height * scale);

    ctx.save();
    ctx.globalAlpha = fb.alpha;

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.56)';
    ctx.beginPath();
    ctx.ellipse(fb.x, fb.footY, 56, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Phase 2 (Trecho 9): Pulsing pixelated cyan-white Frost Aura around the boss!
    if (fb.bossPhase === 2 && fb.action !== 'KO') {
      const now = performance.now();
      const pulse = Math.floor(now / 95) % 2 === 0;
      ctx.fillStyle = pulse ? 'rgba(56,189,248,0.44)' : 'rgba(224,242,254,0.38)';
      ctx.beginPath();
      ctx.ellipse(fb.x, fb.footY - 2, 72, 18, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pixel frost sparks orbiting upward
      for (let i = 0; i < 6; i++) {
        const ang = now * 0.004 + (i * Math.PI) / 3;
        const px = Math.round((fb.x + Math.cos(ang) * 58) / 4) * 4;
        const py =
          Math.round((fb.footY - 30 - ((now * 0.08 + i * 38) % (h * 0.85))) / 4) * 4;
        ctx.fillStyle = i % 2 === 0 ? '#e0f2fe' : '#38bdf8';
        ctx.fillRect(px - 3, py - 3, 6, 6);
      }
    }

    ctx.save();
    ctx.translate(Math.round(fb.x), Math.round(fb.footY + fb.airY + 4));
    ctx.scale(fb.facing, 1);

    if (fb.hitFlash > 0) {
      this.drawTintedCell(
        ctx,
        cell,
        Math.round(-w * 0.5),
        -h,
        w,
        h,
        'rgba(255,255,255,0.74)'
      );
    } else if (fb.bossPhase === 2 && fb.action !== 'KO') {
      const flashCyan = Math.floor(performance.now() / 120) % 2 === 0;
      this.drawTintedCell(
        ctx,
        cell,
        Math.round(-w * 0.5),
        -h,
        w,
        h,
        flashCyan ? 'rgba(56,189,248,0.28)' : 'rgba(224,242,254,0.22)'
      );
    } else {
      ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
    }
    ctx.restore();

    // "!" Alert icon [12] above head when telegraphing Ice Blast or Frozen Pools
    if (fb.warnAlert) {
      const alertCell = this.assets.mission16.objetos[12];
      if (alertCell) {
        const aw = Math.round(alertCell.width * 1.08);
        const ah = Math.round(alertCell.height * 1.08);
        const bounce = Math.round(Math.sin(performance.now() * 0.028) * 7);
        ctx.drawImage(
          alertCell.canvas,
          Math.round(fb.x - aw * 0.5),
          Math.round(fb.footY - h - ah - 12 + bounce),
          aw,
          ah
        );
      }
    }

    ctx.restore();
  }

  private renderItem(ctx: CanvasRenderingContext2D, it: M16Item): void {
    const cell = this.assets.mission16.objetos[it.kind === 'coffee' ? 0 : 1];
    if (!cell) return;

    const scale = it.kind === 'marmita' ? 1.05 : 1.0;
    const w = Math.round(cell.width * scale);
    const h = Math.round(cell.height * scale);
    const bob = Math.round(Math.sin(it.bobPhase) * 6);

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(it.x, it.footY, Math.round(w * 0.36), 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle golden pickup glow underneath
    ctx.fillStyle = 'rgba(250,204,21,0.32)';
    ctx.beginPath();
    ctx.ellipse(it.x, it.footY - 2, Math.round(w * 0.44), 9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.drawImage(
      cell.canvas,
      Math.round(it.x - w * 0.5),
      Math.round(it.footY - h - 8 + bob),
      w,
      h
    );
    ctx.restore();
  }

  private renderEnemy(ctx: CanvasRenderingContext2D, e: M16Enemy): void {
    const m16 = this.assets.mission16;
    let rowCells: SpriteCell[] | undefined;
    if (e.kind === 'estagiario') rowCells = m16.zumbis[0];
    else if (e.kind === 'analista') rowCells = m16.zumbis[1];
    else if (e.kind === 'supervisor') rowCells = m16.zumbis[2];
    else if (e.kind === 'dasher') rowCells = m16.especiais[0];
    else rowCells = m16.especiais[1];

    if (!rowCells || rowCells.length === 0) return;
    const cell = rowCells[clamp(e.cellIdx, 0, rowCells.length - 1)] ?? rowCells[0];
    const idleH = Math.max(1, rowCells[0]?.height ?? 100);
    const scale = (TARGET_IDLE_HEIGHT * ENEMY_BASE_STATS[e.kind].scaleMult) / idleH;
    const w = Math.round(cell.width * scale);
    const h = Math.round(cell.height * scale);

    ctx.save();
    ctx.globalAlpha = e.alpha;

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(e.x, e.footY, 44, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(Math.round(e.x), Math.round(e.footY + e.airY + 4));
    ctx.scale(e.facing, 1);
    if (e.hitFlash > 0) {
      ctx.filter = 'brightness(2.6) contrast(1.4)';
    }
    ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
    ctx.restore();

    // Compact enemy HP bar when damaged
    if (e.state !== 'KO' && e.hp < e.maxHp) {
      const barW = 68;
      const barH = 7;
      const bx = Math.round(e.x - barW * 0.5);
      const by = Math.round(e.footY + e.airY - h - 14);
      ctx.fillStyle = '#000';
      ctx.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(bx, by, Math.round(barW * clamp(e.hp / e.maxHp, 0, 1)), barH);
    }

    // Dasher "!" Alert Icon [12] above head during crouch/warn
    if (e.warnAlert) {
      const alertCell = m16.objetos[12];
      if (alertCell) {
        const aw = Math.round(alertCell.width * 0.95);
        const ah = Math.round(alertCell.height * 0.95);
        const bounce = Math.round(Math.sin(performance.now() * 0.025) * 6);
        ctx.drawImage(
          alertCell.canvas,
          Math.round(e.x - aw * 0.5),
          Math.round(e.footY - h - ah - 10 + bounce),
          aw,
          ah
        );
      }
    }

    ctx.restore();
  }

  private renderPlayer(ctx: CanvasRenderingContext2D, p: M16Player): void {
    const cellIdx =
      this.role === 'guest' && p.remoteCellIdx !== null
        ? p.remoteCellIdx
        : getPlayerRenderCell(p);
    const cell = p.cells[cellIdx] ?? p.cells[0];
    if (!cell) return;

    const w = Math.round(cell.width * p.spriteScale * p.scaleX);
    const h = Math.round(cell.height * p.spriteScale * p.scaleY);

    ctx.save();

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.footY, 48, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Invulnerability blink (Drop-In or post-revive)
    const blinkHide =
      p.invuln > 0 && Math.floor(performance.now() / 70) % 2 === 0;
    if (!blinkHide) {
      ctx.save();
      ctx.translate(Math.round(p.x), Math.round(p.footY + p.airY + 4));
      ctx.scale(p.facing, 1);
      if (p.armorFlash > 0) {
        ctx.filter = 'brightness(2.4) sepia(0.8) saturate(2.5)';
        ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
      } else if (p.hitFlash > 0) {
        ctx.filter = 'brightness(2.6) contrast(1.4)';
        ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
      } else if (p.chilled) {
        this.drawTintedCell(
          ctx,
          cell,
          Math.round(-w * 0.5),
          -h,
          w,
          h,
          'rgba(56,189,248,0.44)'
        );
      } else {
        ctx.drawImage(cell.canvas, Math.round(-w * 0.5), -h, w, h);
      }
      ctx.restore();
    }

    // Compact P1..P6 pixel indicator above head
    const tagY = Math.round(p.footY + p.airY - h - 18);
    const isMe = p.slotId === this.localSlotId;
    const tagText = isMe ? `P${p.slotId} ★` : `P${p.slotId}`;
    ctx.font = 'bold 11px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#000';
    ctx.fillText(tagText, Math.round(p.x) + 2, tagY + 2);
    ctx.fillStyle = p.downed ? '#f87171' : isMe ? '#facc15' : '#38bdf8';
    ctx.fillText(tagText, Math.round(p.x), tagY);

    // Downed pulsing Revive Heart [13] + 2s progress bar (only in Co-op with 2+ players)
    if (p.downed && this.players.length > 1) {
      const heart = this.assets.mission16.objetos[13];
      if (heart) {
        const pulse = 0.85 + Math.sin(performance.now() * 0.01) * 0.14;
        const hw = Math.round(heart.width * pulse * 0.9);
        const hh = Math.round(heart.height * pulse * 0.9);
        ctx.drawImage(
          heart.canvas,
          Math.round(p.x - hw * 0.5),
          Math.round(p.footY - h - hh - 30),
          hw,
          hh
        );
      }
      const barW = 78;
      const barH = 10;
      const bx = Math.round(p.x - barW * 0.5);
      const by = Math.round(p.footY - h - 22);
      ctx.fillStyle = '#000';
      ctx.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(bx, by, Math.round(barW * clamp(p.reviveProgress, 0, 1)), barH);
    }

    ctx.restore();
  }

  private renderProjectile(ctx: CanvasRenderingContext2D, pr: M16Projectile): void {
    const spec = PROJ_SPECS[pr.kind];
    const cell = this.assets.mission16.objetos[spec.objIdx];
    if (!cell) return;
    const w = Math.round(cell.width * spec.scale);
    const h = Math.round(cell.height * spec.scale);

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(pr.x, pr.footY, 22, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(Math.round(pr.x), Math.round(pr.y));
    ctx.rotate(pr.rot);
    ctx.drawImage(cell.canvas, Math.round(-w * 0.5), Math.round(-h * 0.5), w, h);
    ctx.restore();
  }

  private renderVfxItem(
    ctx: CanvasRenderingContext2D,
    v: {
      t: NetFfaVfxItem['t'];
      x: number;
      y: number;
      footY: number;
      facing: 1 | -1;
      scale: number;
      idx?: number;
      layer?: 'back' | 'front';
      w?: number;
      h?: number;
      rot?: number;
      isGuard?: boolean;
      tx?: number;
      ty?: number;
      aiming?: boolean;
      mount?: 'left' | 'top' | 'right';
      age: number;
      duration?: number;
    }
  ): void {
    ctx.imageSmoothingEnabled = false;

    if (v.t === 'PPT') {
      const cell = this.assets.vfx[v.idx === 2 ? 2 : 1];
      if (!cell) return;
      const w = v.w ?? 158;
      const h = v.h ?? 112;
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      if (v.rot) ctx.rotate(v.rot);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'PIGEON') {
      const cell = this.assets.vfx[0];
      if (!cell) return;
      const w = Math.round(92 * v.scale);
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      const flap = 1 + Math.sin(v.age * 32) * 0.14;
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, flap);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'FIRE_PILLAR') {
      const cell = this.assets.vfx[3];
      if (!cell) return;
      const dur = v.duration ?? 0.78;
      const riseT = Math.min(1, v.age / 0.14);
      const fadeT = v.age > dur - 0.22 ? Math.max(0, (dur - v.age) / 0.22) : 1;
      const pulse = 1 + Math.sin(v.age * 36) * 0.08;
      const drawW = Math.round((v.w ?? 145) * (0.92 + Math.sin(v.age * 28) * 0.1));
      const drawH = Math.round((v.h ?? 330) * riseT * pulse);
      ctx.save();
      ctx.globalAlpha = fadeT;
      ctx.translate(Math.round(v.x), Math.round(v.footY + 6));
      ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
      ctx.restore();
      return;
    }

    if (v.t === 'HIT_SPARK') {
      const cell = this.assets.vfx[4];
      if (!cell) return;
      const dur = v.duration ?? 0.16;
      const t = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const size = Math.round(98 * v.scale * (0.7 + t * 0.65));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      if (v.rot) ctx.rotate(v.rot);
      if (v.isGuard) {
        ctx.filter = 'hue-rotate(165deg) saturate(1.8) brightness(1.2)';
      }
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.filter = 'none';
      ctx.restore();
      return;
    }

    if (v.t === 'RAT') {
      const cell = this.assets.gabrielVfx[0];
      if (!cell) return;
      const w = 104;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.footY + 4));
      ctx.scale(v.facing, 1);
      ctx.rotate(Math.sin(v.age * 34) * 0.08);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'MIGUEL') {
      const isAntiAir = v.idx === 2;
      const cell = this.assets.gabrielVfx[isAntiAir ? 2 : 1];
      if (!cell) return;
      const w = isAntiAir ? 158 : 148;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'WASHING_MACHINE') {
      const cell = this.assets.caioVfx[0];
      if (!cell) return;
      const dur = v.duration ?? 1.72;
      const h = 195;
      const w = Math.round((cell.width / Math.max(1, cell.height)) * h);
      const fade = v.age > dur - 0.25 ? Math.max(0, (dur - v.age) / 0.25) : 1;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(Math.round(v.x + Math.sin(v.age * 78) * 4), Math.round(v.footY + 6));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'WHIRLPOOL') {
      const cell = this.assets.caioVfx[1];
      if (!cell) return;
      const dur = v.duration ?? 1.65;
      const rise = Math.min(1, v.age / 0.16);
      const fade = v.age > dur - 0.25 ? Math.max(0, (dur - v.age) / 0.25) : 1;
      const h = Math.round(315 * rise);
      const w = Math.round((cell.width / Math.max(1, cell.height)) * h);
      const spinFlip = Math.floor(v.age * 16) % 2 === 0 ? 1 : -1;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(Math.round(v.x), Math.round(v.footY + 8));
      ctx.scale(spinFlip, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'STAMP_MARK') {
      const cell = this.assets.caioVfx[2];
      if (!cell) return;
      const dur = v.duration ?? 0.46;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const size = Math.round(168 * v.scale * (0.75 + p * 0.55));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.9);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.restore();
      return;
    }

    if (v.t === 'CCTV_CAM') {
      const cell = this.assets.edgarVfx[0];
      if (!cell) return;
      const dur = v.duration ?? 0.92;
      const fade = v.age > dur - 0.18 ? Math.max(0, (dur - v.age) / 0.18) : 1;
      const scale = v.mount === 'top' ? 0.92 : 1;
      const rot = v.mount === 'top' ? 0.55 * v.facing : 0;
      const w = Math.round(112 * scale);
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      const lensX = Math.round(v.x + v.facing * 30 * scale);
      const lensY = Math.round(v.y + (rot !== 0 ? 26 : 12));

      if (v.aiming && v.tx !== undefined && v.ty !== undefined) {
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.strokeStyle = '#ff1e1e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lensX, lensY);
        ctx.lineTo(Math.round(v.tx), Math.round(v.ty));
        ctx.stroke();
        ctx.strokeRect(Math.round(v.tx - 16), Math.round(v.ty - 16), 32, 32);
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.rotate(rot);
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'LASER_SHOT') {
      const cell = this.assets.edgarVfx[1];
      if (!cell) return;
      const w = 152;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.rotate(v.rot ?? 0);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'CARAMELO') {
      const isBelt = v.idx === 3;
      const cell = this.assets.edgarVfx[isBelt ? 3 : 2];
      if (!cell) return;
      const h = 112;
      const w = Math.round((cell.width / Math.max(1, cell.height)) * h);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.footY + 4));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'SONIC_WAVE') {
      const cell = this.assets.angolekVfx[0];
      if (!cell) return;
      const w = v.w ?? 128;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'WIND_CONE') {
      const cell = this.assets.angolekVfx[1];
      if (!cell) return;
      const w = Math.round(168 * (1 + Math.sin(v.age * 42) * 0.08));
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'FEATHER_BURST') {
      const cell = this.assets.angolekVfx[2];
      if (!cell) return;
      const dur = v.duration ?? 0.38;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const size = Math.round(126 * v.scale * (0.75 + p * 0.65));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.85);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      if (v.rot) ctx.rotate(v.rot);
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.restore();
      return;
    }

    if (v.t === 'SUPER_RING') {
      // Pure pixel stepped burst matching ffaEngine.ts (no smooth anti-aliased arc)
      const dur = v.duration ?? 0.28;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const rx = Math.round(v.x);
      const ry = Math.round(v.y);
      const r = Math.round((32 + p * 84) / 4) * 4;
      const inner = Math.round((r * 0.64) / 4) * 4;
      const alpha = Math.max(0, 1 - p);

      ctx.save();
      ctx.globalAlpha = alpha;
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2 + p * 0.5;
        const px = Math.round((rx + Math.cos(ang) * r) / 4) * 4;
        const py = Math.round((ry + Math.sin(ang) * r) / 4) * 4;
        ctx.fillStyle = i % 2 === 0 ? '#38bdf8' : '#fef08a';
        ctx.fillRect(px - 4, py - 4, 8, 8);
      }
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const px = Math.round((rx + Math.cos(ang) * inner) / 4) * 4;
        const py = Math.round((ry + Math.sin(ang) * inner) / 4) * 4;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - 2, py - 2, 4, 4);
      }
      ctx.restore();
      return;
    }

    if (v.t === 'EVICTION_WAVE') {
      const cell = this.assets.viniVfx[0];
      if (!cell) return;
      const w = v.w ?? 160;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'HABITESE') {
      const isBlueprint = v.idx === 1 || (v.idx === undefined && v.age < 0.32);
      if (isBlueprint) {
        const cell = this.assets.viniVfx[1];
        if (!cell) return;
        const p = Math.min(1, v.age / 0.14);
        const w = Math.round(206 * (0.28 + 0.72 * p));
        const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.footY + 4));
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h * 0.72), w, h);
        ctx.restore();
        return;
      }

      const isHouse = v.idx === 2 || (v.idx === undefined && v.age < 0.87);
      if (isHouse) {
        const cell = this.assets.viniVfx[2];
        if (!cell) return;
        const houseAge = Math.max(0, v.age - 0.32);
        const growP = Math.min(1, houseAge / 0.14);
        const w = 198;
        const fullH = Math.round((cell.height / Math.max(1, cell.width)) * w);
        const curH = Math.max(24, Math.round(fullH * (0.18 + 0.82 * growP)));
        const shakeX = Math.round(Math.sin(houseAge * 72) * 5);
        const shakeY = Math.round(Math.cos(houseAge * 62) * 3);
        ctx.save();
        ctx.translate(Math.round(v.x) + shakeX, Math.round(v.footY + 10) + shakeY);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -curH, w, curH);
        ctx.restore();
        return;
      }

      const cell = this.assets.viniVfx[3];
      if (!cell) return;
      const expAge = Math.max(0, v.age - 0.87);
      const p = Math.min(1, expAge / 0.35);
      const w = Math.round(244 * (0.78 + p * 0.42));
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, (p - 0.55) / 0.45));
      ctx.translate(Math.round(v.x), Math.round(v.footY - 76));
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'CODE_SOLO') {
      // Miguel Solo de Código: print("Hello World") — NEVER mirror horizontally!
      const cell = this.assets.miguelVfx[0];
      if (!cell) return;
      const h = v.h ?? 56;
      const w = v.w ?? Math.round((cell.width / Math.max(1, cell.height)) * h);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'CAFFEINE_CAP') {
      const cell = this.assets.miguelVfx[1];
      if (!cell) return;
      const dur = v.duration ?? 0.46;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const scale = 0.88 + p * 0.28;
      const alpha = Math.max(0, 1 - Math.max(0, (p - 0.55) / 0.45));
      const w = Math.round(118 * scale);
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      if (v.rot) ctx.rotate(v.rot);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'CAFFEINE_AURA') {
      const cell = this.assets.miguelVfx[2];
      if (!cell) return;
      const dur = v.duration ?? 1.2;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const pulse = 0.96 + Math.sin(v.age * 36) * 0.06;
      const alpha = p > 0.85 ? Math.max(0, 1 - (p - 0.85) / 0.15) : 0.94;
      const h = Math.round(268 * pulse);
      const w = Math.round((cell.width / Math.max(1, cell.height)) * h);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'CAFFEINE_TRAIL') {
      const cell = this.assets.miguelVfx[3];
      if (!cell) return;
      const dur = v.duration ?? 0.21;
      const p = clamp(v.age / Math.max(0.01, dur), 0, 1);
      const scale = v.scale * (0.92 + p * 0.25);
      const alpha = Math.max(0, 1 - p * 0.92);
      const w = Math.round(160 * scale);
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.t === 'ICE_BLAST') {
      const cell = this.assets.mission16.bossGeloVfx[0];
      if (!cell) return;
      const w = v.w ?? 185;
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
    }
  }
}

import { FfaAiDirector, FfaCpuDirective } from './aiDirector';
import { PlayerActionKey, PlayerInputState, InputManager } from './input';
import { getFighterConfig, getStageConfig, hasNativeAltPalette } from './roster';
import { sound } from './sound';
import {
  createSkinSafeCellDataUrl,
  createSkinSafeVariantCells,
} from './spriteProcessor';
import { FfaNetworkManager } from './networkManager';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CpuDifficulty,
  FFA_DEPTH_TOLERANCE,
  FFA_KO_TARGET,
  FFA_MAX_HP_RATIO,
  FfaLeaderboardEntry,
  FfaRosterSlot,
  FighterAction,
  FighterConfig,
  FighterId,
  FighterPalette,
  GameAssets,
  MatchHudState,
  MatchResult,
  MoveSpec,
  NetFfaFighterTuple,
  NetFfaStatePacket,
  NetFfaVfxItem,
  OnlineRole,
  SfxEventName,
  SpriteCell,
  StageId,
} from './types';

const GRAVITY = 2250;
const COMBO_CANCEL_WINDOW = 0.24;
const RESPAWN_DELAY = 2.0;
const INVULN_DURATION = 2.0;
const DOUBLE_TAP_UP_WINDOW = 0.26;
const CHORD_WINDOW = 0.085;
const VISIBLE_CPU_POOL: FighterId[] = [
  'will',
  'gabriel',
  'caio',
  'paulo',
  'edgar',
  'vini',
  'miguel',
];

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

interface FfaAiBrain {
  thinkTimer: number;
  attackCooldown: number;
  defenseCooldown: number;
  guardHoldTimer: number;
  targetIdx: number;
  retargetTimer: number;
  strafeSign: 1 | -1;
  strafeTimer: number;
  comboQueue: Array<'kick' | 'heavy'>;
  comboStepTimer: number;
}

interface FfaFighter {
  slotIndex: number;
  slotId: number; // 1..8 network/display slot ID
  label: string; // 'P1'..'P8' | 'VOCE' | 'CPU'
  isHuman: boolean;
  config: FighterConfig;
  paletteVariant: number;
  cells: SpriteCell[];
  portraitUrl: string;
  victoryUrl: string;

  x: number;
  footY: number;
  airOffsetY: number; // <= 0 when airborne
  targetX: number;
  targetFootY: number;
  targetAirOffsetY: number;
  remoteCellIndex: number | null;
  vx: number;
  vz: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;

  hp: number;
  displayHp: number;
  maxHp: number;
  meter: number;

  kos: number;
  deaths: number;
  damageDealt: number;

  action: FighterAction;
  actionTimer: number;
  actionDuration: number;
  moveHasHit: boolean;
  canCancelWindow: number;
  chainPunchCount: number;
  walkAnimTime: number;

  // Special state fields
  broomHitCooldown: number;
  broomHitsLanded: number;
  broomDir: 1 | -1;
  stampDashDir: 1 | -1;
  stampSoundPlayed: boolean;
  diveDir: 1 | -1;
  diveHitCooldown: number;
  diveHitsLanded: number;
  caffeineDir: 1 | -1;
  caffeinePunchStep: number;
  caffeineAuraPlayed: boolean;

  // Hit/combo/invuln/respawn
  superArmor: boolean;
  armorFlashTimer: number;
  hitFlashTimer: number;
  invulnTimer: number;
  respawnTimer: number;
  isDead: boolean;
  lastAttackerIdx: number | null;
  lastAttackerTimer: number;
  comboCount: number;
  comboResetTimer: number;
  scaleX: number;
  scaleY: number;
  spinAngle: number;
  alreadyHitIds: Set<number>;
  lastSpecialHitTime: Map<number, number>;

  // Human double-tap Up tracker
  lastUpTapTime: number;

  // CPU AI state
  ai: FfaAiBrain;
}

type FfaVfx =
  | {
      id: number;
      kind: 'PPT';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      facing: 1 | -1;
      vfxIndex: 1 | 2;
      layer: 'back' | 'front';
      width: number;
      height: number;
      damage: number;
      hitDone: boolean;
      life: number;
      rotation: number;
    }
  | {
      id: number;
      kind: 'PIGEON';
      ownerIdx: number;
      targetIdx: number;
      x: number;
      footY: number;
      y: number;
      startX: number;
      startY: number;
      orbitAngle: number;
      orbitRadius: number;
      phase: number;
      life: number;
      maxLife: number;
      hitTimer: number;
      hitsRemaining: number;
      facing: 1 | -1;
      scale: number;
    }
  | {
      id: number;
      kind: 'FIRE_PILLAR';
      ownerIdx: number;
      x: number;
      footY: number;
      delay: number;
      age: number;
      duration: number;
      width: number;
      maxHeight: number;
      hitInterval: number;
      hitTimer: number;
      hitsRemaining: number;
      soundPlayed: boolean;
    }
  | {
      id: number;
      kind: 'HIT_SPARK';
      x: number;
      footY: number;
      y: number;
      age: number;
      duration: number;
      scale: number;
      rotation: number;
      isGuard?: boolean;
    }
  | {
      id: number;
      kind: 'RAT';
      ownerIdx: number;
      x: number;
      footY: number;
      vx: number;
      facing: 1 | -1;
      delay: number;
      age: number;
      hitDone: boolean;
      squeakPlayed: boolean;
    }
  | {
      id: number;
      kind: 'MIGUEL';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      vy: number;
      facing: 1 | -1;
      mode: 'GROUND' | 'ANTI_AIR';
      passedOwner: boolean;
      hitsRemaining: number;
      hitCooldown: number;
      age: number;
      maxLife: number;
    }
  | {
      id: number;
      kind: 'WASHING_MACHINE';
      ownerIdx: number;
      x: number;
      footY: number;
      facing: 1 | -1;
      age: number;
      duration: number;
    }
  | {
      id: number;
      kind: 'WHIRLPOOL';
      ownerIdx: number;
      x: number;
      footY: number;
      vx: number;
      facing: 1 | -1;
      age: number;
      duration: number;
      hitTimer: number;
      hitsLanded: number;
      maxHits: number;
    }
  | {
      id: number;
      kind: 'STAMP_MARK';
      x: number;
      footY: number;
      y: number;
      age: number;
      duration: number;
      scale: number;
    }
  | {
      id: number;
      kind: 'CCTV_CAM';
      ownerIdx: number;
      mount: 'left' | 'top' | 'right';
      x: number;
      footY: number;
      y: number;
      facing: 1 | -1;
      aimDuration: number;
      age: number;
      duration: number;
      targetIdx: number;
      targetX: number;
      targetY: number;
      fired: boolean;
    }
  | {
      id: number;
      kind: 'LASER_SHOT';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      vy: number;
      angle: number;
      hitDone: boolean;
      life: number;
    }
  | {
      id: number;
      kind: 'CARAMELO';
      ownerIdx: number;
      x: number;
      footY: number;
      vx: number;
      facing: 1 | -1;
      phase: 'APPROACH' | 'BELT_CHARGE';
      hitsRemaining: number;
      hitCooldown: number;
      age: number;
      maxLife: number;
    }
  | {
      id: number;
      kind: 'SONIC_WAVE';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      facing: 1 | -1;
      width: number;
      height: number;
      damage: number;
      hitDone: boolean;
      life: number;
    }
  | {
      id: number;
      kind: 'WIND_CONE';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      facing: 1 | -1;
      age: number;
      duration: number;
    }
  | {
      id: number;
      kind: 'FEATHER_BURST';
      x: number;
      footY: number;
      y: number;
      age: number;
      duration: number;
      scale: number;
      rotation: number;
      vRot: number;
    }
  | {
      id: number;
      kind: 'SUPER_RING';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      age: number;
      duration: number;
      color: string;
    }
  | {
      id: number;
      kind: 'EVICTION_WAVE';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      facing: 1 | -1;
      width: number;
      height: number;
      damage: number;
      hitDone: boolean;
      life: number;
    }
  | {
      id: number;
      kind: 'HABITESE';
      ownerIdx: number;
      targetIdx: number;
      x: number;
      footY: number;
      facing: 1 | -1;
      age: number;
      phase: 'BLUEPRINT' | 'HOUSE' | 'EXPLOSION';
      buildSoundPlayed: boolean;
      explodeSoundPlayed: boolean;
      houseHitsLanded: number;
      houseHitTimer: number;
      explosionHitDone: boolean;
    }
  | {
      id: number;
      kind: 'CODE_SOLO';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      vx: number;
      facing: 1 | -1;
      width: number;
      height: number;
      damage: number;
      hitCounts: Map<number, number>;
      hitCooldowns: Map<number, number>;
      maxHitsPerTarget: number;
      life: number;
    }
  | {
      id: number;
      kind: 'CAFFEINE_CAP';
      x: number;
      footY: number;
      y: number;
      vx: number;
      vy: number;
      facing: 1 | -1;
      age: number;
      duration: number;
      rotation: number;
      vRot: number;
    }
  | {
      id: number;
      kind: 'CAFFEINE_AURA';
      ownerIdx: number;
      x: number;
      footY: number;
      y: number;
      age: number;
      duration: number;
    }
  | {
      id: number;
      kind: 'CAFFEINE_TRAIL';
      x: number;
      footY: number;
      y: number;
      facing: 1 | -1;
      age: number;
      duration: number;
      scale: number;
    };

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  rotation?: number;
  shape: 'square' | 'feather' | 'bubble';
}

interface FloatingKoPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  duration: number;
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  kind: 'cold' | 'warm' | 'leaf' | 'firefly';
  alpha: number;
  phase: number;
  color?: string;
}

interface HitPayload {
  damage: number;
  knockbackX: number;
  knockbackY: number;
  hitstop: number;
  hitstun: number;
  blockstun?: number;
  isHeavy: boolean;
  isSpecial: boolean;
  meterGainHit?: number;
  meterGainBlock?: number;
  hitType:
    | 'punch'
    | 'kick'
    | 'heavy'
    | 'broom'
    | 'ppt'
    | 'pigeon'
    | 'fire'
    | 'rat'
    | 'miguel'
    | 'stamp'
    | 'whirlpool'
    | 'laser'
    | 'caramelo'
    | 'toFraco'
    | 'vooRasante'
    | 'eviction'
    | 'habitese'
    | 'codeSolo'
    | 'caffeinePunch';
}

export interface FfaOnlineEngineSession {
  role: OnlineRole;
  net: FfaNetworkManager;
  mySlotId: number;
  initialRoster?: FfaRosterSlot[];
}

export interface FfaEngineInitOptions {
  canvas: HTMLCanvasElement;
  assets: GameAssets;
  stageId: StageId;
  cpuDifficulty: CpuDifficulty;
  p1Fighter: FighterId;
  p1Palette?: FighterPalette;
  playerCount: number;
  input: InputManager;
  online?: FfaOnlineEngineSession | null;
  onHudUpdate: (hud: MatchHudState) => void;
  onMatchFinish: (result: MatchResult) => void;
}

export class FreeForAllEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: GameAssets;
  private stageId: StageId;
  private cpuDifficulty: CpuDifficulty;
  private p1FighterId: FighterId;
  private p1Palette: FighterPalette;
  private playerCount: number;
  private input: InputManager;

  private onHudUpdate: (hud: MatchHudState) => void;
  private onMatchFinish: (result: MatchResult) => void;

  private fighters: FfaFighter[] = [];
  private aiDirector: FfaAiDirector;
  private cpuDirectives = new Map<number, FfaCpuDirective>();
  private vfxList: FfaVfx[] = [];
  private particles: Particle[] = [];
  private koPopups: FloatingKoPopup[] = [];
  private ambientMotes: AmbientMote[] = [];

  private matchPhase: 'INTRO' | 'FIGHTING' | 'FINISH' | 'OVER' = 'INTRO';
  private phaseTimer = 0;
  private elapsedSeconds = 0;
  private announcement: string | null = null;
  private announcementSub: string | null = null;
  private fightBannerTimer = 0;

  private hitstopTimer = 0;
  private superBannerTimer = 0;
  private superFlashBanner: string | null = null;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private screenFlashAlpha = 0;
  private screenFlashColor = '#ffffff';
  private slowMoTimer = 0;

  private paused = false;
  private showCommandList = false;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private hudEmitAccum = 0;
  private destroyed = false;
  private matchFinishedEmitted = false;

  private stageWorldWidth = CANVAS_WIDTH;
  private floorMinY = 518;
  private floorMaxY = 684;
  private cameraX = 0;
  private nextVfxId = 1;
  private championIdx: number | null = null;
  private expiredGuestSparkIds = new Set<number>();
  private armorTintCanvas: HTMLCanvasElement | null = null;

  // Online P2P state
  private online: FfaOnlineEngineSession | null = null;
  private unsubOnlinePacket: (() => void) | null = null;
  private unsubOnlineGuestDrop: (() => void) | null = null;
  private remoteInputs = new Map<
    number,
    { state: PlayerInputState; jumpSeq: number; jumpQueued: boolean }
  >();
  private guestInputHeartbeat: number | null = null;
  private pendingSfx: SfxEventName[] = [];
  private netStateAccum = 0;
  private netStateSeq = 0;

  constructor(opts: FfaEngineInitOptions) {
    this.canvas = opts.canvas;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto 2D indisponível no canvas.');
    }
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;

    this.assets = opts.assets;
    this.stageId = opts.stageId;
    this.cpuDifficulty = opts.cpuDifficulty;
    this.aiDirector = new FfaAiDirector(opts.cpuDifficulty);
    this.p1FighterId = opts.p1Fighter;
    this.p1Palette = opts.p1Palette ?? 'p1';
    this.playerCount = Math.max(3, Math.min(8, Math.round(opts.playerCount)));
    this.input = opts.input;
    this.online = opts.online ?? null;
    this.onHudUpdate = opts.onHudUpdate;
    this.onMatchFinish = opts.onMatchFinish;

    const stageCfg = getStageConfig(this.stageId);
    this.floorMinY = Math.round(CANVAS_HEIGHT * (stageCfg.floorMinY ?? 0.72));
    this.floorMaxY = Math.round(CANVAS_HEIGHT * (stageCfg.floorMaxY ?? 0.95));

    this.stageWorldWidth = this.computeStageWorldWidth();
    this.initAmbientMotes();
    this.setupMatch();
    this.bindOnlineSession();
  }

  private computeStageWorldWidth(): number {
    const bg =
      this.assets.arenas[this.stageId] ?? this.assets.arenas.escritorio;
    if (!bg || !bg.naturalWidth || !bg.naturalHeight) return CANVAS_WIDTH;
    const aspect = bg.naturalWidth / bg.naturalHeight;
    if (aspect <= 1.85) return CANVAS_WIDTH;
    return Math.round(CANVAS_HEIGHT * aspect);
  }

  private getLeftBound(): number {
    return 58;
  }

  private getRightBound(): number {
    return this.stageWorldWidth - 58;
  }

  private initAmbientMotes(): void {
    this.ambientMotes = [];
    if (this.stageId === 'torii_dia') {
      const leafColors = ['#4ade80', '#22c55e', '#86efac', '#84cc16', '#fde047'];
      for (let i = 0; i < 14; i++) {
        this.ambientMotes.push({
          x: Math.random() * CANVAS_WIDTH,
          y: 70 + Math.random() * 440,
          vx: 32 + Math.random() * 46,
          vy: 14 + Math.random() * 24,
          size: 5 + Math.floor(Math.random() * 3),
          kind: 'leaf',
          alpha: 0.55 + Math.random() * 0.28,
          phase: Math.random() * Math.PI * 2,
          color: leafColors[i % leafColors.length],
        });
      }
      return;
    }

    if (this.stageId === 'torii_noite') {
      const fireflyColors = ['#fef08a', '#fde047', '#bef264', '#bae6fd'];
      for (let i = 0; i < 18; i++) {
        this.ambientMotes.push({
          x: 70 + Math.random() * (CANVAS_WIDTH - 140),
          y: 190 + Math.random() * 360,
          vx: (Math.random() - 0.5) * 20,
          vy: (Math.random() - 0.5) * 16,
          size: 4 + (i % 2) * 2,
          kind: 'firefly',
          alpha: 0.4 + Math.random() * 0.45,
          phase: Math.random() * Math.PI * 2,
          color: fireflyColors[i % fireflyColors.length],
        });
      }
      return;
    }

    if (this.stageId === 'estacionamento') {
      for (let i = 0; i < 16; i++) {
        this.ambientMotes.push({
          x: 60 + Math.random() * (CANVAS_WIDTH - 120),
          y: 110 + Math.random() * 440,
          vx: -10 + Math.random() * 20,
          vy: -8 - Math.random() * 14,
          size: 3 + (i % 3),
          kind: 'warm',
          alpha: 0.22 + Math.random() * 0.28,
          phase: Math.random() * Math.PI * 2,
        });
      }
      return;
    }

    if (this.stageId === 'quinto') {
      const worldW = Math.max(CANVAS_WIDTH, this.stageWorldWidth);
      for (let i = 0; i < 34; i++) {
        const cool = i % 3 === 0;
        this.ambientMotes.push({
          x: 60 + Math.random() * (worldW - 120),
          y: 110 + Math.random() * 440,
          vx: cool ? 14 + Math.random() * 18 : -8 + Math.random() * 16,
          vy: cool ? 6 + Math.random() * 10 : -7 - Math.random() * 11,
          size: 3 + (i % 2),
          kind: cool ? 'cold' : 'warm',
          alpha: 0.16 + Math.random() * 0.18,
          phase: Math.random() * Math.PI * 2,
        });
      }
      return;
    }

    if (this.stageId === 'colaboration') {
      for (let i = 0; i < 16; i++) {
        this.ambientMotes.push({
          x: 60 + Math.random() * (CANVAS_WIDTH - 120),
          y: 105 + Math.random() * 440,
          vx: 8 + Math.random() * 14,
          vy: -6 - Math.random() * 10,
          size: 3 + (i % 2),
          kind: 'warm',
          alpha: 0.15 + Math.random() * 0.16,
          phase: Math.random() * Math.PI * 2,
        });
      }
      return;
    }

    for (let i = 0; i < 24; i++) {
      const cold = i < 14;
      this.ambientMotes.push({
        x: cold ? Math.random() * 540 : 760 + Math.random() * 520,
        y: 120 + Math.random() * 440,
        vx: cold ? 22 + Math.random() * 38 : -8 + Math.random() * 16,
        vy: cold ? 14 + Math.random() * 24 : -10 - Math.random() * 14,
        size: cold ? 3 + Math.random() * 4 : 3 + Math.random() * 3,
        kind: cold ? 'cold' : 'warm',
        alpha: 0.25 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private setupMatch(): void {
    this.vfxList = [];
    this.particles = [];
    this.koPopups = [];
    this.expiredGuestSparkIds.clear();
    this.hitstopTimer = 0;
    this.superBannerTimer = 0;
    this.superFlashBanner = null;
    this.shakeTimer = 0;
    this.screenFlashAlpha = 0;
    this.slowMoTimer = 0;
    this.elapsedSeconds = 0;
    this.championIdx = null;
    this.matchFinishedEmitted = false;

    const leftBound = this.getLeftBound() + 45;
    const rightBound = this.getRightBound() - 45;

    let slots: FfaRosterSlot[];
    if (this.online?.initialRoster && this.online.initialRoster.length > 0) {
      slots = this.online.initialRoster;
      this.playerCount = slots.length;
    } else {
      const counts = new Map<FighterId, number>();
      const chosenIds: FighterId[] = [this.p1FighterId];
      counts.set(this.p1FighterId, 1);

      const shuffled = [...VISIBLE_CPU_POOL].sort(() => Math.random() - 0.5);
      let poolCursor = 0;

      for (let i = 1; i < this.playerCount; i++) {
        let id: FighterId;
        if (i <= shuffled.length) {
          const unused = shuffled.find((cand) => !counts.has(cand));
          id = unused ?? shuffled[poolCursor % shuffled.length];
          poolCursor++;
        } else {
          id =
            VISIBLE_CPU_POOL[
              Math.floor(Math.random() * VISIBLE_CPU_POOL.length)
            ];
        }
        chosenIds.push(id);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }

      const usedVariants = new Map<FighterId, Set<number>>();
      const claimVariant = (id: FighterId, preferred?: number): number => {
        let taken = usedVariants.get(id);
        if (!taken) {
          taken = new Set<number>();
          usedVariants.set(id, taken);
        }
        if (preferred !== undefined && !taken.has(preferred)) {
          taken.add(preferred);
          return preferred;
        }
        let v = 0;
        while (taken.has(v)) v++;
        taken.add(v);
        return v;
      };

      const p1Preferred =
        hasNativeAltPalette(this.p1FighterId) && this.p1Palette === 'p2'
          ? 1
          : 0;

      slots = chosenIds.map((id, idx) => {
        const variantIdx =
          idx === 0 ? claimVariant(id, p1Preferred) : claimVariant(id);
        return {
          slotId: idx + 1,
          fighterId: id,
          colorVariant: variantIdx,
          palette: variantIdx === 1 ? 'p2' : 'p1',
          isHuman: idx === 0,
          label: idx === 0 ? 'VOCE' : 'CPU',
        };
      });
    }

    const centerWorldX = this.stageWorldWidth * 0.5;
    const isWideArena = this.stageWorldWidth > CANVAS_WIDTH;
    const spawnLeft = isWideArena
      ? Math.max(leftBound, centerWorldX - 500)
      : leftBound;
    const spawnRight = isWideArena
      ? Math.min(rightBound, centerWorldX + 500)
      : rightBound;
    const spawnSpanX = Math.max(360, spawnRight - spawnLeft);

    this.fighters = slots.map((slot, idx) => {
      const id = slot.fighterId;
      const cfg = getFighterConfig(id);
      const variantIdx = slot.colorVariant;

      const baseSprites = this.assets.fighters[id];
      const cells =
        variantIdx === 0
          ? baseSprites.cells
          : variantIdx === 1
            ? baseSprites.p2AltCells
            : createSkinSafeVariantCells(
                baseSprites.cells,
                variantIdx,
                cfg.altPaletteMap,
                id
              );

      const portraitUrl =
        variantIdx === 0
          ? baseSprites.portraitUrl
          : variantIdx === 1
            ? baseSprites.portraitAltUrl
            : createSkinSafeCellDataUrl(
                baseSprites.cells[14],
                variantIdx,
                cfg.altPaletteMap,
                id
              );

      const victoryUrl =
        variantIdx === 0
          ? baseSprites.victoryUrl
          : variantIdx === 1
            ? baseSprites.victoryAltUrl
            : createSkinSafeCellDataUrl(
                baseSprites.cells[13],
                variantIdx,
                cfg.altPaletteMap,
                id
              );

      const tX = slots.length > 1 ? idx / (slots.length - 1) : 0.5;
      const x =
        idx === 0 && !this.online
          ? Math.max(spawnLeft, Math.min(spawnRight, centerWorldX - 240))
          : spawnLeft + tX * spawnSpanX;
      const depthBand = (idx % 3) / 2; // 0, 0.5, 1
      const spanZ = Math.max(40, this.floorMaxY - this.floorMinY - 56);
      const footY = Math.round(
        this.floorMinY + 28 + depthBand * spanZ
      );
      const maxHp = Math.round(cfg.maxHp * FFA_MAX_HP_RATIO);

      return {
        slotIndex: idx,
        slotId: slot.slotId,
        label: slot.label,
        isHuman: slot.isHuman,
        config: cfg,
        paletteVariant: variantIdx,
        cells,
        portraitUrl,
        victoryUrl,
        x,
        footY,
        airOffsetY: 0,
        targetX: x,
        targetFootY: footY,
        targetAirOffsetY: 0,
        remoteCellIndex: null,
        vx: 0,
        vz: 0,
        vy: 0,
        facing: x <= centerWorldX ? 1 : -1,
        grounded: true,
        hp: maxHp,
        displayHp: maxHp,
        maxHp,
        meter: 0,
        kos: 0,
        deaths: 0,
        damageDealt: 0,
        action: 'IDLE',
        actionTimer: 0,
        actionDuration: 0,
        moveHasHit: false,
        canCancelWindow: 0,
        chainPunchCount: 0,
        walkAnimTime: 0,
        broomHitCooldown: 0,
        broomHitsLanded: 0,
        broomDir: 1,
        stampDashDir: 1,
        stampSoundPlayed: false,
        diveDir: 1,
        diveHitCooldown: 0,
        diveHitsLanded: 0,
        caffeineDir: 1,
        caffeinePunchStep: 0,
        caffeineAuraPlayed: false,
        superArmor: false,
        armorFlashTimer: 0,
        hitFlashTimer: 0,
        invulnTimer: 0,
        respawnTimer: 0,
        isDead: false,
        lastAttackerIdx: null,
        lastAttackerTimer: 0,
        comboCount: 0,
        comboResetTimer: 0,
        scaleX: 1,
        scaleY: 1,
        spinAngle: 0,
        alreadyHitIds: new Set<number>(),
        lastSpecialHitTime: new Map<number, number>(),
        lastUpTapTime: -10,
        ai: {
          thinkTimer: 0.15 + Math.random() * 0.35,
          attackCooldown: 0.25 + Math.random() * 0.4,
          defenseCooldown: 0,
          guardHoldTimer: 0,
          targetIdx: 0,
          retargetTimer: Math.random() * 0.6,
          strafeSign: idx % 2 === 0 ? 1 : -1,
          strafeTimer: 0.8 + Math.random() * 1.1,
          comboQueue: [],
          comboStepTimer: 0,
        },
      };
    });

    if (this.online?.role === 'host') {
      this.remoteInputs.clear();
      for (const f of this.fighters) {
        if (f.isHuman && f.slotId > 1) {
          this.remoteInputs.set(f.slotId, {
            state: InputManager.createBlankPlayerState(),
            jumpSeq: 0,
            jumpQueued: false,
          });
        }
      }
    }

    this.matchPhase = 'INTRO';
    this.phaseTimer = 1.05;
    this.announcement = 'FREE-FOR-ALL';
    this.announcementSub = `${this.playerCount} LUTADORES · META ${FFA_KO_TARGET} K.O.s`;
    this.fightBannerTimer = 0;
    this.pendingSfx = [];
    this.netStateAccum = 0;

    this.updateCamera(0, true);
    sound.roundAnnounce();
    this.emitHud(true);
  }

  private bindOnlineSession(): void {
    if (!this.online) return;
    const { role, net } = this.online;

    if (role === 'host') {
      this.unsubOnlinePacket = net.onPacket((pkt, fromSlotId) => {
        if (this.destroyed || pkt.type !== 'ffa_input') return;
        const entry = this.remoteInputs.get(fromSlotId);
        if (!entry) return;
        const res = InputManager.applyRemoteFfaInput(
          entry.state,
          pkt,
          entry.jumpSeq
        );
        entry.jumpSeq = res.nextJumpSeq;
        if (res.jumpTriggered) {
          entry.jumpQueued = true;
        }
      });

      this.unsubOnlineGuestDrop = net.onGuestDrop((droppedSlotId) => {
        if (this.destroyed) return;
        this.remoteInputs.delete(droppedSlotId);
        const f = this.getFighterBySlotId(droppedSlotId);
        if (f && f.isHuman) {
          f.isHuman = false;
          f.label = 'CPU';
          this.emitHud(true);
        }
      });
      return;
    }

    // Online Guest mode
    this.unsubOnlinePacket = net.onPacket((pkt) => {
      if (this.destroyed) return;
      if (pkt.type === 'ffa_state') {
        this.applyGuestStateSnapshot(pkt);
      } else if (pkt.type === 'ffa_over') {
        this.handleGuestMatchOver(pkt);
      }
    });

    this.guestInputHeartbeat = window.setInterval(() => {
      if (this.destroyed || this.online?.role !== 'guest') return;
      if (this.matchPhase === 'OVER') return;
      this.online.net.sendToHost(this.input.getFfaGuestInputPacket());
    }, 60);
  }

  private getLocalFighter(): FfaFighter | undefined {
    const targetSlot = this.online ? this.online.mySlotId : 1;
    return (
      this.fighters.find((f) => f.slotId === targetSlot) ?? this.fighters[0]
    );
  }

  private getFighterBySlotId(slotId: number): FfaFighter | undefined {
    return this.fighters.find((f) => f.slotId === slotId);
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (this.destroyed) return;
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      this.step(rawDt);
      this.render();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    this.destroyed = true;
    this.unsubOnlinePacket?.();
    this.unsubOnlinePacket = null;
    this.unsubOnlineGuestDrop?.();
    this.unsubOnlineGuestDrop = null;
    if (this.guestInputHeartbeat !== null) {
      window.clearInterval(this.guestInputHeartbeat);
      this.guestInputHeartbeat = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    this.emitHud(true);
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public setShowCommandList(show: boolean): void {
    this.showCommandList = show;
    this.emitHud(true);
  }

  public isShowingCommandList(): boolean {
    return this.showCommandList;
  }

  public restartMatch(): void {
    this.paused = false;
    this.showCommandList = false;
    this.setupMatch();
  }

  private playSfx(name: SfxEventName): void {
    sound.playByName(name);
    if (this.online?.role === 'host') {
      this.pendingSfx.push(name);
    }
  }

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  private updateCamera(dt: number, immediate = false): void {
    if (this.stageWorldWidth <= CANVAS_WIDTH) {
      this.cameraX = 0;
      return;
    }
    const local = this.getLocalFighter();
    if (!local) return;
    const maxCamX = this.stageWorldWidth - CANVAS_WIDTH;
    const desired = Math.max(0, Math.min(maxCamX, local.x - CANVAS_WIDTH * 0.5));
    if (immediate) {
      this.cameraX = desired;
    } else {
      this.cameraX += (desired - this.cameraX) * Math.min(1, dt * 8.5);
    }
  }

  private step(rawDt: number): void {
    if (this.online?.role === 'guest') {
      this.stepGuest(rawDt);
      return;
    }

    if (!this.online && (this.paused || this.showCommandList)) {
      this.input.consumeFrameEdges();
      return;
    }

    this.updateAmbientMotes(rawDt);
    this.updatePopups(rawDt);
    this.updateHitSparksRealTime(rawDt);

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - rawDt);
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - rawDt * 2.4);
    }

    if (this.superBannerTimer > 0) {
      this.superBannerTimer = Math.max(0, this.superBannerTimer - rawDt);
      if (this.superBannerTimer <= 0) {
        this.superFlashBanner = null;
      }
    }

    if (this.fightBannerTimer > 0) {
      this.fightBannerTimer -= rawDt;
      if (this.fightBannerTimer <= 0 && this.matchPhase === 'FIGHTING') {
        this.announcement = null;
        this.announcementSub = null;
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      this.input.consumeFrameEdges();
      return;
    }

    let dt = rawDt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      dt = rawDt * 0.34;
    }

    // Smooth HP trails
    for (const f of this.fighters) {
      if (f.displayHp > f.hp) {
        f.displayHp = Math.max(f.hp, f.displayHp - 65 * rawDt);
      } else {
        f.displayHp = f.hp;
      }
    }

    this.updateParticles(dt);

    if (this.matchPhase === 'INTRO') {
      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0) {
        this.matchPhase = 'FIGHTING';
        this.announcement = 'FIGHT!';
        this.announcementSub = null;
        this.fightBannerTimer = 0.85;
        this.playSfx('fight');
        this.emitHud(true);
      }
      this.updateCamera(rawDt);
      this.input.consumeFrameEdges();
      return;
    }

    if (this.matchPhase === 'FINISH') {
      this.phaseTimer -= rawDt;
      for (const f of this.fighters) {
        this.updateFighterPhysicsOnly(f, dt);
      }
      this.updateVfx(dt);
      this.updateCamera(rawDt);
      if (this.phaseTimer <= 0) {
        this.finishMatch();
      }
      this.input.consumeFrameEdges();
      this.hudEmitAccum += rawDt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHud(false);
      }
      return;
    }

    if (this.matchPhase === 'OVER') {
      this.input.consumeFrameEdges();
      return;
    }

    // Active FIGHTING loop
    this.elapsedSeconds += dt;

    // Update centralized AI Director once per Host tick (Offline & Online Host authoritative)
    this.cpuDirectives = this.aiDirector.update(
      dt,
      this.fighters.map((f) => ({
        slotIndex: f.slotIndex,
        isHuman: f.isHuman,
        x: f.x,
        footY: f.footY,
        hp: f.hp,
        alive: !f.isDead && f.action !== 'KO',
        incapacitated: f.isDead || f.action === 'HURT' || f.action === 'KO',
        isAttacking:
          f.action === 'PUNCH' ||
          f.action === 'KICK' ||
          f.action === 'HEAVY' ||
          f.action === 'SPECIAL_1' ||
          f.action === 'SPECIAL_2',
      })),
      {
        leftBound: this.getLeftBound(),
        rightBound: this.getRightBound(),
        floorMinY: this.floorMinY,
        floorMaxY: this.floorMaxY,
      }
    );

    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      if (f.isDead) {
        f.respawnTimer -= rawDt;
        this.updateFighterPhysicsOnly(f, dt);
        if (f.respawnTimer <= 0) {
          this.respawnFighter(f);
        }
        continue;
      }

      if (f.invulnTimer > 0) {
        f.invulnTimer = Math.max(0, f.invulnTimer - rawDt);
      }
      if (f.lastAttackerTimer > 0) {
        f.lastAttackerTimer -= rawDt;
        if (f.lastAttackerTimer <= 0) {
          f.lastAttackerIdx = null;
        }
      }

      const remoteEntry = f.isHuman && f.slotId > 1
        ? this.remoteInputs.get(f.slotId)
        : undefined;
      const inp = !f.isHuman
        ? this.updateCpuAi(f, dt)
        : f.slotId === 1 || !this.online
          ? this.input.p1
          : remoteEntry
            ? remoteEntry.state
            : createBlankInput();
      this.updateFighter(f, inp, dt, remoteEntry?.jumpQueued ?? false);
    }

    // Soft 2.5D separation so overlapping bodies stay distinct
    this.resolveAllPushboxes();

    // Melee & special hitboxes
    for (const f of this.fighters) {
      if (!f.isDead && f.hp > 0) {
        this.checkFighterAttacks(f);
      }
    }

    // VFX projectiles & summons
    this.updateVfx(dt);

    // Smooth camera follows local fighter
    this.updateCamera(rawDt);

    this.input.consumeFrameEdges();
    if (this.online?.role === 'host') {
      for (const entry of this.remoteInputs.values()) {
        InputManager.consumePlayerEdges(entry.state);
        entry.jumpQueued = false;
      }
      this.netStateAccum += rawDt;
      if (this.netStateAccum >= 0.035) {
        this.netStateAccum = 0;
        this.broadcastHostState();
      }
    }

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.045) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private stepGuest(rawDt: number): void {
    this.updateAmbientMotes(rawDt);
    this.updatePopups(rawDt);
    this.updateParticles(rawDt);
    this.updateHitSparksRealTime(rawDt);

    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - rawDt);
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - rawDt * 2.4);
    }

    // Keep SUPER_RING smooth on Guest between snapshots
    let pruneRings = false;
    for (const v of this.vfxList) {
      if (v.kind === 'SUPER_RING') {
        v.age += rawDt;
        const owner = this.fighters[v.ownerIdx];
        if (owner) {
          v.x = owner.x;
          v.footY = owner.footY;
          v.y = owner.footY + owner.airOffsetY - 108;
        }
        if (v.age >= v.duration) pruneRings = true;
      }
    }
    if (pruneRings) {
      this.vfxList = this.vfxList.filter(
        (v) => v.kind !== 'SUPER_RING' || v.age < v.duration
      );
    }

    const lerp = Math.min(1, rawDt * 24);
    for (const f of this.fighters) {
      f.x += (f.targetX - f.x) * lerp;
      f.footY += (f.targetFootY - f.footY) * lerp;
      f.airOffsetY += (f.targetAirOffsetY - f.airOffsetY) * lerp;
      if (f.displayHp > f.hp) {
        f.displayHp = Math.max(f.hp, f.displayHp - 65 * rawDt);
      } else {
        f.displayHp = f.hp;
      }
      if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - rawDt);
      if (f.armorFlashTimer > 0) f.armorFlashTimer = Math.max(0, f.armorFlashTimer - rawDt);
      if (f.invulnTimer > 0) f.invulnTimer = Math.max(0, f.invulnTimer - rawDt);
    }

    this.updateCamera(rawDt);
    this.input.consumeFrameEdges();

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.045) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private broadcastHostState(): void {
    if (this.online?.role !== 'host') return;
    let leader = this.fighters[0];
    for (const f of this.fighters) {
      if (
        !leader ||
        f.kos > leader.kos ||
        (f.kos === leader.kos && f.deaths < leader.deaths)
      ) {
        leader = f;
      }
    }
    const mySlotId = this.online.mySlotId;
    const tuples: NetFfaFighterTuple[] = this.fighters.map((f) => [
      f.slotId,
      f.config.id,
      f.paletteVariant,
      Math.round(f.x),
      Math.round(f.footY),
      Math.round(Math.max(0, -f.airOffsetY)),
      f.facing,
      f.action,
      this.getSpriteCellIndex(f),
      f.isDead && f.respawnTimer < RESPAWN_DELAY - 1.2
        ? -1
        : Math.max(0, Math.round(f.hp)),
      f.maxHp,
      Math.round(f.meter),
      f.kos,
      f.deaths,
      Number(f.invulnTimer.toFixed(2)),
      Number(f.hitFlashTimer.toFixed(2)),
      f.isHuman,
      f.label,
      Number(f.armorFlashTimer.toFixed(2)),
    ]);

    const pkt: NetFfaStatePacket = {
      type: 'ffa_state',
      seq: ++this.netStateSeq,
      fighters: tuples,
      vfx: this.serializeVfxToNet(),
      leaderSlotId: leader?.slotId ?? 1,
      leaderLabel:
        leader?.slotId === mySlotId
          ? leader.label
          : leader?.isHuman
            ? leader.label
            : leader?.config.shortName ?? 'CPU',
      leaderKos: leader?.kos ?? 0,
      phase: this.matchPhase,
      timer: Math.round(this.elapsedSeconds),
      announcement: this.announcement,
      announcementSub: this.announcementSub,
      superFlashBanner: this.superFlashBanner,
      superFreeze: false,
      superCasterSlotId: null,
      screenShake: this.shakeTimer > 0 ? Math.round(this.shakeIntensity) : 0,
      screenFlashColor: this.screenFlashColor,
      screenFlashAlpha: Number(this.screenFlashAlpha.toFixed(2)),
      sfxQueue: this.pendingSfx.length > 0 ? [...this.pendingSfx] : [],
    };
    this.pendingSfx = [];
    this.online.net.broadcast(pkt);
  }

  private serializeVfxToNet(): NetFfaVfxItem[] {
    const out: NetFfaVfxItem[] = [];
    for (const v of this.vfxList) {
      if (v.kind === 'PPT') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'PPT',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          idx: v.vfxIndex,
          layer: v.layer,
          w: v.width,
          h: v.height,
          rot: Number(v.rotation.toFixed(3)),
        });
      } else if (v.kind === 'PIGEON') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'PIGEON',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: Number(v.scale.toFixed(2)),
          age: Number(v.life.toFixed(2)),
          rot: Number(v.phase.toFixed(2)),
        });
      } else if (v.kind === 'FIRE_PILLAR') {
        if (v.delay > 0) continue;
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'FIRE_PILLAR',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: 1,
          scale: 1,
          w: v.width,
          h: v.maxHeight,
          age: Number(v.age.toFixed(2)),
          rot: v.duration,
        });
      } else if (v.kind === 'HIT_SPARK') {
        out.push({
          id: v.id,
          t: 'HIT_SPARK',
          owner: 1,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: Number(v.scale.toFixed(2)),
          rot: Number(v.rotation.toFixed(2)),
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
          isGuard: v.isGuard,
        });
      } else if (v.kind === 'RAT') {
        if (v.delay > 0) continue;
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'RAT',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          age: Number(v.age.toFixed(2)),
        });
      } else if (v.kind === 'MIGUEL') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'MIGUEL',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          idx: v.mode === 'ANTI_AIR' ? 2 : 1,
        });
      } else if (v.kind === 'WASHING_MACHINE') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'WASHING_MACHINE',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          age: Number(v.age.toFixed(2)),
          rot: v.duration,
        });
      } else if (v.kind === 'WHIRLPOOL') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'WHIRLPOOL',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          age: Number(v.age.toFixed(2)),
          rot: v.duration,
        });
      } else if (v.kind === 'STAMP_MARK') {
        out.push({
          id: v.id,
          t: 'STAMP_MARK',
          owner: 1,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: v.scale,
          age: Number(v.age.toFixed(2)),
          rot: v.duration,
        });
      } else if (v.kind === 'CCTV_CAM') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'CCTV_CAM',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          mount: v.mount,
          aiming: !v.fired,
          tx: Math.round(v.targetX),
          ty: Math.round(v.targetY),
          age: Number(v.age.toFixed(2)),
          rot: v.duration,
        });
      } else if (v.kind === 'LASER_SHOT') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'LASER_SHOT',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: 1,
          rot: Number(v.angle.toFixed(3)),
        });
      } else if (v.kind === 'CARAMELO') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'CARAMELO',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          idx: v.phase === 'BELT_CHARGE' ? 3 : 2,
        });
      } else if (v.kind === 'SONIC_WAVE') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'SONIC_WAVE',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          w: v.width,
        });
      } else if (v.kind === 'WIND_CONE') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'WIND_CONE',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          age: Number(v.age.toFixed(2)),
        });
      } else if (v.kind === 'FEATHER_BURST') {
        out.push({
          id: v.id,
          t: 'FEATHER_BURST',
          owner: 1,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: Number(v.scale.toFixed(2)),
          rot: Number(v.rotation.toFixed(2)),
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
        });
      } else if (v.kind === 'SUPER_RING') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'SUPER_RING',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: 1,
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
        });
      } else if (v.kind === 'EVICTION_WAVE') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'EVICTION_WAVE',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          w: v.width,
        });
      } else if (v.kind === 'HABITESE') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'HABITESE',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.footY),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          age: Number(v.age.toFixed(2)),
          idx: v.phase === 'BLUEPRINT' ? 1 : v.phase === 'HOUSE' ? 2 : 3,
        });
      } else if (v.kind === 'CODE_SOLO') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'CODE_SOLO',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1, // NEVER mirror print("Hello World")
          scale: 1,
          w: v.width,
        });
      } else if (v.kind === 'CAFFEINE_CAP') {
        out.push({
          id: v.id,
          t: 'CAFFEINE_CAP',
          owner: 0,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: 1,
          rot: Number(v.rotation.toFixed(2)),
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
        });
      } else if (v.kind === 'CAFFEINE_AURA') {
        const owner = this.fighters[v.ownerIdx]?.slotId ?? 1;
        out.push({
          id: v.id,
          t: 'CAFFEINE_AURA',
          owner,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: 1,
          scale: 1,
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
        });
      } else if (v.kind === 'CAFFEINE_TRAIL') {
        out.push({
          id: v.id,
          t: 'CAFFEINE_TRAIL',
          owner: 0,
          x: Math.round(v.x),
          y: Math.round(v.y),
          footY: Math.round(v.footY),
          facing: v.facing,
          scale: Number(v.scale.toFixed(2)),
          age: Number(v.age.toFixed(2)),
          idx: Math.round(v.duration * 1000),
        });
      }
    }
    return out;
  }

  private convertNetVfxToLocal(v: NetFfaVfxItem): FfaVfx | null {
    const ownerIdx = this.fighters.findIndex((f) => f.slotId === v.owner);
    const safeOwnerIdx = ownerIdx >= 0 ? ownerIdx : 0;
    switch (v.t) {
      case 'PPT':
        return {
          id: v.id,
          kind: 'PPT',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          facing: v.facing,
          vfxIndex: v.idx === 2 ? 2 : 1,
          layer: v.layer ?? 'front',
          width: v.w ?? 158,
          height: v.h ?? 112,
          damage: 0,
          hitDone: false,
          life: 1,
          rotation: v.rot ?? 0,
        };
      case 'PIGEON':
        return {
          id: v.id,
          kind: 'PIGEON',
          ownerIdx: safeOwnerIdx,
          targetIdx: -1,
          x: v.x,
          footY: v.footY,
          y: v.y,
          startX: v.x,
          startY: v.y,
          orbitAngle: 0,
          orbitRadius: 80,
          phase: v.rot ?? 0,
          life: v.age ?? 0,
          maxLife: 1.55,
          hitTimer: 0,
          hitsRemaining: 0,
          facing: v.facing,
          scale: v.scale,
        };
      case 'FIRE_PILLAR':
        return {
          id: v.id,
          kind: 'FIRE_PILLAR',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          delay: 0,
          age: v.age ?? 0,
          duration: v.rot ?? 0.95,
          width: v.w ?? 145,
          maxHeight: v.h ?? 330,
          hitInterval: 0.2,
          hitTimer: 0,
          hitsRemaining: 0,
          soundPlayed: true,
        };
      case 'HIT_SPARK':
        return {
          id: v.id,
          kind: 'HIT_SPARK',
          x: v.x,
          footY: v.footY,
          y: v.y,
          age: v.age ?? 0,
          duration: Math.max(0.05, (v.idx ?? 180) / 1000),
          scale: v.scale,
          rotation: v.rot ?? 0,
          isGuard: v.isGuard,
        };
      case 'RAT':
        return {
          id: v.id,
          kind: 'RAT',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          vx: 0,
          facing: v.facing,
          delay: 0,
          age: v.age ?? 0,
          hitDone: false,
          squeakPlayed: true,
        };
      case 'MIGUEL':
        return {
          id: v.id,
          kind: 'MIGUEL',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          vy: 0,
          facing: v.facing,
          mode: v.idx === 2 ? 'ANTI_AIR' : 'GROUND',
          passedOwner: true,
          hitsRemaining: 0,
          hitCooldown: 0,
          age: 0,
          maxLife: 1.6,
        };
      case 'WASHING_MACHINE':
        return {
          id: v.id,
          kind: 'WASHING_MACHINE',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          facing: v.facing,
          age: v.age ?? 0,
          duration: v.rot ?? 1.72,
        };
      case 'WHIRLPOOL':
        return {
          id: v.id,
          kind: 'WHIRLPOOL',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          vx: 0,
          facing: v.facing,
          age: v.age ?? 0,
          duration: v.rot ?? 1.65,
          hitTimer: 0,
          hitsLanded: 0,
          maxHits: 6,
        };
      case 'STAMP_MARK':
        return {
          id: v.id,
          kind: 'STAMP_MARK',
          x: v.x,
          footY: v.footY,
          y: v.y,
          age: v.age ?? 0,
          duration: v.rot ?? 0.42,
          scale: v.scale,
        };
      case 'CCTV_CAM':
        return {
          id: v.id,
          kind: 'CCTV_CAM',
          ownerIdx: safeOwnerIdx,
          mount: v.mount ?? 'top',
          x: v.x,
          footY: v.footY,
          y: v.y,
          facing: v.facing,
          aimDuration: 0.35,
          age: v.age ?? 0,
          duration: v.rot ?? 0.72,
          targetIdx: -1,
          targetX: v.tx ?? v.x,
          targetY: v.ty ?? v.y,
          fired: !v.aiming,
        };
      case 'LASER_SHOT':
        return {
          id: v.id,
          kind: 'LASER_SHOT',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          vy: 0,
          angle: v.rot ?? 0,
          hitDone: false,
          life: 1,
        };
      case 'CARAMELO':
        return {
          id: v.id,
          kind: 'CARAMELO',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          vx: 0,
          facing: v.facing,
          phase: v.idx === 3 ? 'BELT_CHARGE' : 'APPROACH',
          hitsRemaining: 0,
          hitCooldown: 0,
          age: 0,
          maxLife: 1.9,
        };
      case 'SONIC_WAVE':
        return {
          id: v.id,
          kind: 'SONIC_WAVE',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          facing: v.facing,
          width: v.w ?? 128,
          height: 128,
          damage: 0,
          hitDone: false,
          life: 1,
        };
      case 'WIND_CONE':
        return {
          id: v.id,
          kind: 'WIND_CONE',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          facing: v.facing,
          age: v.age ?? 0,
          duration: 0.9,
        };
      case 'FEATHER_BURST':
        return {
          id: v.id,
          kind: 'FEATHER_BURST',
          x: v.x,
          footY: v.footY,
          y: v.y,
          age: v.age ?? 0,
          duration: Math.max(0.05, (v.idx ?? 450) / 1000),
          scale: v.scale,
          rotation: v.rot ?? 0,
          vRot: 0,
        };
      case 'SUPER_RING': {
        const ownerF = this.fighters[safeOwnerIdx];
        return {
          id: v.id,
          kind: 'SUPER_RING',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          age: v.age ?? 0,
          duration: Math.max(0.1, (v.idx ?? 260) / 1000),
          color: ownerF?.config.accentColor ?? '#facc15',
        };
      }
      case 'EVICTION_WAVE':
        return {
          id: v.id,
          kind: 'EVICTION_WAVE',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          facing: v.facing,
          width: v.w ?? 156,
          height: 140,
          damage: 0,
          hitDone: false,
          life: 1,
        };
      case 'HABITESE':
        return {
          id: v.id,
          kind: 'HABITESE',
          ownerIdx: safeOwnerIdx,
          targetIdx: -1,
          x: v.x,
          footY: v.footY,
          facing: v.facing,
          age: v.age ?? 0,
          phase:
            v.idx === 1 ? 'BLUEPRINT' : v.idx === 2 ? 'HOUSE' : 'EXPLOSION',
          buildSoundPlayed: true,
          explodeSoundPlayed: true,
          houseHitsLanded: 4,
          houseHitTimer: 1,
          explosionHitDone: true,
        };
      case 'CODE_SOLO':
        return {
          id: v.id,
          kind: 'CODE_SOLO',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          facing: 1,
          width: v.w ?? 290,
          height: 56,
          damage: 0,
          hitCounts: new Map<number, number>(),
          hitCooldowns: new Map<number, number>(),
          maxHitsPerTarget: 4,
          life: 1,
        };
      case 'CAFFEINE_CAP':
        return {
          id: v.id,
          kind: 'CAFFEINE_CAP',
          x: v.x,
          footY: v.footY,
          y: v.y,
          vx: 0,
          vy: 0,
          facing: v.facing,
          age: v.age ?? 0,
          duration: Math.max(0.1, (v.idx ?? 460) / 1000),
          rotation: v.rot ?? 0,
          vRot: 0,
        };
      case 'CAFFEINE_AURA':
        return {
          id: v.id,
          kind: 'CAFFEINE_AURA',
          ownerIdx: safeOwnerIdx,
          x: v.x,
          footY: v.footY,
          y: v.y,
          age: v.age ?? 0,
          duration: Math.max(0.1, (v.idx ?? 1180) / 1000),
        };
      case 'CAFFEINE_TRAIL':
        return {
          id: v.id,
          kind: 'CAFFEINE_TRAIL',
          x: v.x,
          footY: v.footY,
          y: v.y,
          facing: v.facing,
          age: v.age ?? 0,
          duration: Math.max(0.08, (v.idx ?? 180) / 1000),
          scale: v.scale || 1,
        };
      default:
        return null;
    }
  }

  private applyGuestStateSnapshot(pkt: NetFfaStatePacket): void {
    for (const sfx of pkt.sfxQueue) {
      sound.playByName(sfx);
    }

    this.matchPhase = pkt.phase;
    this.elapsedSeconds = pkt.timer;
    this.announcement = pkt.announcement;
    this.announcementSub = pkt.announcementSub;
    this.superFlashBanner = pkt.superFlashBanner;

    if (pkt.screenShake > 0) {
      this.triggerShake(0.14, pkt.screenShake);
    }
    this.screenFlashColor = pkt.screenFlashColor;
    if (pkt.screenFlashAlpha > 0.05) {
      this.screenFlashAlpha = Math.max(this.screenFlashAlpha, pkt.screenFlashAlpha);
    }

    const mySlotId = this.online?.mySlotId ?? 1;

    for (const tuple of pkt.fighters) {
      const [
        slotId,
        _fighterId,
        _colorVariant,
        tx,
        tFootY,
        jumpH,
        facing,
        animState,
        animFrame,
        hp,
        maxHp,
        special,
        kos,
        deaths,
        invuln,
        hitFlash,
        isHuman,
        label,
        armorFlash,
      ] = tuple;

      const f = this.getFighterBySlotId(slotId);
      if (!f) continue;

      if (kos > f.kos) {
        const isMe = slotId === mySlotId;
        this.koPopups.push({
          x: f.x,
          y: f.footY + f.airOffsetY - 175,
          text: isMe ? '+1 K.O.!' : `${label} +1 K.O.!`,
          color: isMe ? '#fde047' : '#38bdf8',
          age: 0,
          duration: 1.15,
        });
      }

      const deadNow = hp <= 0;
      const hiddenNow = hp < 0;
      const respawnedOrTeleported =
        (!deadNow && f.isDead) ||
        Math.hypot(tx - f.x, tFootY - f.footY) > 220;

      if (respawnedOrTeleported) {
        f.x = tx;
        f.footY = tFootY;
        f.airOffsetY = -jumpH;
      }

      f.targetX = tx;
      f.targetFootY = tFootY;
      f.targetAirOffsetY = -jumpH;
      f.facing = facing;
      f.action = animState;
      f.remoteCellIndex = animFrame;
      f.isDead = deadNow;
      f.respawnTimer = hiddenNow ? 0.2 : deadNow ? RESPAWN_DELAY : 0;
      f.hp = Math.max(0, hp);
      f.maxHp = maxHp;
      f.meter = special;
      f.kos = kos;
      f.deaths = deaths;
      f.invulnTimer = invuln;
      f.hitFlashTimer = hitFlash;
      f.armorFlashTimer = armorFlash ?? 0;
      f.superArmor = f.action === 'SPECIAL_2' && f.hp > 0;
      f.isHuman = isHuman;
      f.label = label;
      f.grounded = jumpH <= 2;
    }

    const prevSparkAge = new Map<number, number>();
    for (const old of this.vfxList) {
      if (old.kind === 'HIT_SPARK') {
        prevSparkAge.set(old.id, old.age);
      }
    }

    const mappedVfx: FfaVfx[] = [];
    for (const item of pkt.vfx) {
      if (item.t === 'HIT_SPARK') {
        if (this.expiredGuestSparkIds.has(item.id)) continue;
        const converted = this.convertNetVfxToLocal(item);
        if (converted && converted.kind === 'HIT_SPARK') {
          const prevAge = prevSparkAge.get(item.id);
          if (prevAge !== undefined) {
            converted.age = Math.max(converted.age, prevAge);
          }
          if (converted.age < converted.duration) {
            mappedVfx.push(converted);
          } else {
            this.expiredGuestSparkIds.add(item.id);
          }
        }
        continue;
      }
      const converted = this.convertNetVfxToLocal(item);
      if (converted) mappedVfx.push(converted);
    }
    this.vfxList = mappedVfx;
    this.emitHud(false);
  }

  private handleGuestMatchOver(pkt: {
    ranking: FfaLeaderboardEntry[];
    winner: FfaLeaderboardEntry | null;
    stageId: StageId;
    playerCount: number;
  }): void {
    if (this.matchFinishedEmitted) return;
    this.matchFinishedEmitted = true;
    this.matchPhase = 'OVER';

    const mySlotId = this.online?.mySlotId ?? 1;
    const champ = pkt.winner ?? pkt.ranking[0];
    const me = pkt.ranking.find((s) => s.slotId === mySlotId);
    const iWon = Boolean(champ && champ.slotId === mySlotId);

    const grade: 'S' | 'A' | 'B' | 'C' = iWon
      ? (me?.deaths ?? 0) <= 3
        ? 'S'
        : 'A'
      : (me?.kos ?? 0) >= 8
        ? 'B'
        : 'C';

    const result: MatchResult = {
      mode: 'FFA_ONLINE',
      stageId: pkt.stageId,
      winnerSlot: iWon ? 1 : 2,
      winnerFighterId: champ?.fighterId ?? this.p1FighterId,
      winnerAltPalette: (champ?.paletteVariant ?? 0) > 0,
      perfectWin: iWon && (me?.deaths ?? 0) === 0,
      roundsP1: me?.kos ?? 0,
      roundsP2: champ?.kos ?? 0,
      kwidDestroyed: false,
      kwidFinalStage: 0,
      kwidRemainingHpPct: 100,
      timeRemaining: Math.round(this.elapsedSeconds),
      p1Score: (me?.kos ?? 0) * 1000 + (me?.damageDealt ?? 0) * 10,
      p2Score: 0,
      p1FighterId: me?.fighterId ?? this.p1FighterId,
      p2FighterId: null,
      grade,
      ffaPlayerCount: pkt.playerCount,
      ffaLocalSlotId: mySlotId,
      ffaStandings: pkt.ranking,
    };

    this.onMatchFinish(result);
  }

  private resolveAllPushboxes(): void {
    const leftBound = this.getLeftBound();
    const rightBound = this.getRightBound();

    for (let i = 0; i < this.fighters.length; i++) {
      const a = this.fighters[i];
      if (a.isDead || a.action === 'KO') continue;
      if (a.action === 'SPECIAL_2' && a.config.id === 'angolek') continue;
      if (Math.abs(a.airOffsetY) >= 20) continue;

      for (let j = i + 1; j < this.fighters.length; j++) {
        const b = this.fighters[j];
        if (b.isDead || b.action === 'KO') continue;
        if (b.action === 'SPECIAL_2' && b.config.id === 'angolek') continue;
        if (Math.abs(b.airOffsetY) >= 20) continue;

        const bothCpu = !a.isHuman && !b.isHuman;
        const minDistX = bothCpu ? 82 : 72;
        const minDistZ = bothCpu ? 28 : 24;

        const dz = Math.abs(b.footY - a.footY);
        if (dz >= minDistZ) continue;

        const dx = b.x - a.x;
        const absDx = Math.abs(dx);
        if (absDx < minDistX) {
          const push = (minDistX - absDx) * 0.42;
          const dir = dx !== 0 ? Math.sign(dx) : i % 2 === 0 ? 1 : -1;
          a.x = Math.max(leftBound, Math.min(rightBound, a.x - dir * push));
          b.x = Math.max(leftBound, Math.min(rightBound, b.x + dir * push));

          if (absDx < 52) {
            const zDir = b.footY >= a.footY ? 1 : -1;
            const zPush = (minDistZ - dz) * 0.25;
            a.footY = Math.max(
              this.floorMinY,
              Math.min(this.floorMaxY, a.footY - zDir * zPush)
            );
            b.footY = Math.max(
              this.floorMinY,
              Math.min(this.floorMaxY, b.footY + zDir * zPush)
            );
          }
        }
      }
    }
  }

  // =========================================================================
  // HUMAN & CPU INPUT / MOVEMENT (2.5D)
  // =========================================================================

  private isGuardChordActive(inp: PlayerInputState): boolean {
    if (inp.held.punch && inp.held.kick) return true;
    const now = performance.now() / 1000;
    if (
      inp.justPressed.punch &&
      (inp.held.kick || now - inp.lastPressTime.kick < 0.065)
    ) {
      return true;
    }
    if (
      inp.justPressed.kick &&
      (inp.held.punch || now - inp.lastPressTime.punch < 0.065)
    ) {
      return true;
    }
    return false;
  }

  private isKickHeavyJumpChord(inp: PlayerInputState): boolean {
    const now = performance.now() / 1000;
    if (
      inp.justPressed.kick &&
      (inp.held.heavy || now - inp.lastPressTime.heavy < CHORD_WINDOW)
    ) {
      return true;
    }
    if (
      inp.justPressed.heavy &&
      (inp.held.kick || now - inp.lastPressTime.kick < CHORD_WINDOW)
    ) {
      return true;
    }
    return false;
  }

  private updateFighter(
    f: FfaFighter,
    inp: PlayerInputState,
    dt: number,
    remoteJumpQueued = false
  ): void {
    if (f.hp <= 0 && !f.isDead) {
      this.handleFighterKO(f, f.lastAttackerIdx, -f.facing as 1 | -1);
      return;
    }

    const leftBound = this.getLeftBound();
    const rightBound = this.getRightBound();
    const now = performance.now() / 1000;

    f.actionTimer += dt;
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    if (f.armorFlashTimer > 0) {
      f.armorFlashTimer = Math.max(0, f.armorFlashTimer - dt);
    }
    f.superArmor = this.hasSuperArmor(f);
    if (f.canCancelWindow > 0) f.canCancelWindow = Math.max(0, f.canCancelWindow - dt);
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 16);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 16);

    if (f.comboResetTimer > 0) {
      f.comboResetTimer -= dt;
      if (f.comboResetTimer <= 0) f.comboCount = 0;
    }

    if (f.grounded && Math.abs(f.spinAngle) > 0.001) {
      f.spinAngle = 0;
    }

    // Track human double-tap UP timestamps safely (remote guests emit explicit jumpQueued)
    let doubleTapUpJump = false;
    if (f.isHuman && f.slotId > 1 && this.online?.role === 'host') {
      doubleTapUpJump = remoteJumpQueued;
    } else if (f.isHuman && inp.justPressed.up) {
      if (now - f.lastUpTapTime <= DOUBLE_TAP_UP_WINDOW) {
        doubleTapUpJump = true;
        f.lastUpTapTime = -10;
      } else {
        f.lastUpTapTime = now;
      }
    } else if (!f.isHuman && inp.justPressed.up) {
      // CPU AI triggers jump directly via justPressed.up + kick+heavy/flag
      doubleTapUpJump = true;
    }

    const guardRequested = f.grounded && this.isGuardChordActive(inp);
    const chordJumpRequested = f.grounded && this.isKickHeavyJumpChord(inp);

    // Special 1: Will's Broom Rush
    if (f.action === 'SPECIAL_1' && f.config.id === 'will') {
      f.broomHitCooldown = Math.max(0, f.broomHitCooldown - dt);
      f.vx = f.broomDir * 920;
      f.x += f.vx * dt;

      if (Math.random() < 0.65) {
        this.particles.push({
          x: f.x + f.broomDir * 48,
          y: f.footY - 12 - Math.random() * 24,
          vx: -f.broomDir * (90 + Math.random() * 140),
          vy: -30 - Math.random() * 90,
          size: 6 + Math.random() * 6,
          color: Math.random() < 0.5 ? '#fde047' : '#e2e8f0',
          alpha: 0.9,
          life: 0,
          maxLife: 0.28,
          gravity: 220,
          shape: 'square',
        });
      }

      const hitWall =
        (f.broomDir === 1 && f.x >= rightBound - 12) ||
        (f.broomDir === -1 && f.x <= leftBound + 12);
      f.x = Math.max(leftBound, Math.min(rightBound, f.x));
      if (hitWall || f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.action = 'IDLE';
        f.actionTimer = 0;
      }
      return;
    }

    // Special 1: Caio's Stamp Lunge
    if (f.action === 'SPECIAL_1' && f.config.id === 'caio') {
      if (f.actionTimer <= 0.26) {
        f.vx = f.stampDashDir * 960;
        f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
      } else {
        f.vx *= Math.max(0, 1 - dt * 14);
        f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
        if (!f.stampSoundPlayed && !f.moveHasHit) {
          f.stampSoundPlayed = true;
          this.playSfx('stamp');
          this.triggerShake(0.14, 6);
        }
      }
      if (f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.action = 'IDLE';
        f.actionTimer = 0;
      }
      return;
    }

    // Super: Angolek's VOO RASANTE
    if (f.action === 'SPECIAL_2' && f.config.id === 'angolek') {
      f.diveHitCooldown = Math.max(0, f.diveHitCooldown - dt);
      f.vx = f.diveDir * 1140;
      f.x += f.vx * dt;
      f.airOffsetY = -54 + Math.sin(f.actionTimer * 32) * 4;
      f.grounded = false;

      if (Math.random() < 0.8) {
        this.particles.push({
          x: f.x - f.diveDir * 44,
          y: f.footY + f.airOffsetY - 68 + (Math.random() - 0.5) * 48,
          vx: -f.diveDir * (140 + Math.random() * 160),
          vy: (Math.random() - 0.5) * 140,
          size: 7 + Math.random() * 5,
          color: Math.random() < 0.55 ? '#334155' : Math.random() < 0.6 ? '#f8fafc' : '#facc15',
          alpha: 0.95,
          life: 0,
          maxLife: 0.42,
          gravity: 160,
          shape: 'feather',
        });
      }

      const hitWall =
        (f.diveDir === 1 && f.x >= rightBound - 12) ||
        (f.diveDir === -1 && f.x <= leftBound + 12);
      f.x = Math.max(leftBound, Math.min(rightBound, f.x));
      if (hitWall || f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.vy = 0;
        f.airOffsetY = 0;
        f.grounded = true;
        f.scaleX = 1.12;
        f.scaleY = 0.88;
        f.action = 'IDLE';
        f.actionTimer = 0;
        this.playSfx('land');
      }
      return;
    }

    // Super: Miguel's BOOST DE CAFEÍNA — Phase 1 coffee power-up (~420ms) + Phase 2 4-punch dash barrage (~760ms)
    if (f.action === 'SPECIAL_2' && f.config.id === 'miguel') {
      const PHASE1_END = 0.42;
      if (f.actionTimer < PHASE1_END) {
        f.vx = 0;
        f.vz = 0;
        if (!f.caffeineAuraPlayed && f.actionTimer >= 0.12) {
          f.caffeineAuraPlayed = true;
          this.playSfx('miguelCaffeineAura');
          this.triggerShake(0.16, 4);
        }
        if (Math.random() < 0.6) {
          this.particles.push({
            x: f.x + (Math.random() - 0.5) * 84,
            y: f.footY + f.airOffsetY - 6 - Math.random() * 24,
            vx: (Math.random() - 0.5) * 45,
            vy: -155 - Math.random() * 180,
            size: 5 + Math.random() * 5,
            color: Math.random() < 0.65 ? '#facc15' : '#fef08a',
            alpha: 0.95,
            life: 0,
            maxLife: 0.32,
            gravity: -60,
            shape: 'square',
          });
        }
      } else {
        const phase2Time = f.actionTimer - PHASE1_END;
        const targetStep = Math.min(4, Math.floor(phase2Time / 0.1875) + 1);
        if (targetStep > f.caffeinePunchStep) {
          f.caffeinePunchStep = targetStep;
          f.alreadyHitIds.clear();
          const isFinisher = targetStep === 4;
          f.vx = f.caffeineDir * (isFinisher ? 780 : 650);
          f.scaleX = isFinisher ? 1.16 : 1.08;
          f.scaleY = isFinisher ? 0.9 : 0.95;
          this.playSfx('miguelCaffeinePunch');
          this.triggerShake(isFinisher ? 0.2 : 0.09, isFinisher ? 8 : 4);
          this.vfxList.push({
            id: this.nextVfxId++,
            kind: 'CAFFEINE_TRAIL',
            x: f.x + f.caffeineDir * (isFinisher ? 104 : 88),
            footY: f.footY,
            y: f.footY + f.airOffsetY - 124,
            facing: f.caffeineDir,
            age: 0,
            duration: isFinisher ? 0.24 : 0.17,
            scale: isFinisher ? 1.28 : 1.0,
          });
        }

        f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
        f.vx *= Math.max(0, 1 - dt * 5.8);
        if (Math.random() < 0.65) {
          this.particles.push({
            x: f.x - f.caffeineDir * 22 + (Math.random() - 0.5) * 30,
            y: f.footY + f.airOffsetY - 20 - Math.random() * 140,
            vx: -f.caffeineDir * (130 + Math.random() * 150),
            vy: -40 - Math.random() * 75,
            size: 5 + Math.random() * 5,
            color: Math.random() < 0.55 ? '#facc15' : '#f97316',
            alpha: 0.95,
            life: 0,
            maxLife: 0.24,
            gravity: 60,
            shape: 'square',
          });
        }
      }

      if (f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.action = 'IDLE';
        f.actionTimer = 0;
        f.caffeinePunchStep = 0;
      }
      return;
    }

    // Frame-1 Guard while holding PUNCH + KICK: also cancels fresh unhit PUNCH/KICK startup (< 75ms)!
    if (
      guardRequested &&
      (f.action === 'IDLE' ||
        f.action === 'WALK_FWD' ||
        f.action === 'WALK_BACK' ||
        f.action === 'GUARD' ||
        ((f.action === 'PUNCH' || f.action === 'KICK') &&
          !f.moveHasHit &&
          f.actionTimer < 0.075))
    ) {
      if (f.action !== 'GUARD') {
        f.action = 'GUARD';
        f.actionTimer = 0;
        f.actionDuration = 0.22;
        f.vx = 0;
        f.vz = 0;
      }
      f.canCancelWindow = 0;
      this.applyPhysics(f, dt, 1450);
      return;
    }

    // Chord Jump (KICK + HEAVY): cancel fresh unhit KICK/HEAVY startup (< 85ms) cleanly into JUMP!
    if (
      chordJumpRequested &&
      (f.action === 'IDLE' ||
        f.action === 'WALK_FWD' ||
        f.action === 'WALK_BACK' ||
        ((f.action === 'KICK' || f.action === 'HEAVY') &&
          !f.moveHasHit &&
          f.actionTimer < 0.085))
    ) {
      this.startJump(f, inp);
      this.applyPhysics(f, dt, 0);
      return;
    }

    // Busy states
    const isBusy =
      f.action === 'PUNCH' ||
      f.action === 'KICK' ||
      f.action === 'HEAVY' ||
      f.action === 'SPECIAL_1' ||
      f.action === 'SPECIAL_2' ||
      f.action === 'HURT' ||
      f.action === 'GUARD' ||
      f.action === 'KO' ||
      f.action === 'VICTORY';

    if (isBusy) {
      this.applyPhysics(
        f,
        dt,
        f.action === 'GUARD' ? 1450 : f.action === 'HURT' ? 1400 : 1900
      );

      // Hit-cancel window (~240ms)
      if (
        (f.action === 'PUNCH' || f.action === 'KICK' || f.action === 'HEAVY') &&
        f.moveHasHit &&
        f.canCancelWindow > 0
      ) {
        if (f.grounded && inp.justPressed.special) {
          if (f.meter >= 100) {
            this.triggerSuperSpecial(f);
            return;
          }
          if (f.meter >= 50) {
            this.triggerSpecial1(f);
            return;
          }
        }
        if (f.action === 'PUNCH') {
          if (inp.justPressed.kick) {
            this.startNormalMove(f, 'KICK', f.config.moves.kick, true);
            return;
          }
          if (inp.justPressed.punch && f.chainPunchCount < 2) {
            this.startNormalMove(f, 'PUNCH', f.config.moves.punch, true);
            return;
          }
        } else if (f.action === 'KICK') {
          if (f.grounded && inp.justPressed.heavy) {
            this.startNormalMove(f, 'HEAVY', f.config.moves.heavy, true);
            return;
          }
        }
      }

      if (f.action === 'GUARD' && f.grounded && guardRequested) {
        // Keep guard active while both punch + kick remain held
        f.actionTimer = 0;
        return;
      }

      if (f.action !== 'KO' && f.action !== 'VICTORY') {
        if (f.actionTimer >= f.actionDuration) {
          f.action = f.grounded ? 'IDLE' : 'JUMP';
          f.actionTimer = 0;
          f.canCancelWindow = 0;
          f.chainPunchCount = 0;
          if (f.grounded) f.spinAngle = 0;
        }
      }
      return;
    }

    // Special / Automatic Super on `special` press
    if (f.grounded && (inp.justPressed.special || (f.meter >= 100 && InputManager.isSuperRequested(inp)))) {
      if (f.meter >= 100) {
        this.triggerSuperSpecial(f);
        return;
      }
      if (f.meter >= 50) {
        this.triggerSpecial1(f);
        return;
      }
    }

    // Double-tap UP jump (when grounded)
    if (f.grounded && doubleTapUpJump) {
      this.startJump(f, inp);
      this.applyPhysics(f, dt, 0);
      return;
    }

    // Normal Attacks
    if (inp.justPressed.heavy && f.grounded) {
      this.startNormalMove(f, 'HEAVY', f.config.moves.heavy, false);
      return;
    }
    if (inp.justPressed.kick) {
      this.startNormalMove(f, 'KICK', f.config.moves.kick, false);
      return;
    }
    if (inp.justPressed.punch) {
      this.startNormalMove(f, 'PUNCH', f.config.moves.punch, false);
      return;
    }

    // 4-Way Grounded Movement (Left/Right + Up/Down depth; NO crouch!)
    if (f.grounded) {
      let vx = 0;
      let vz = 0;

      if (inp.held.right && !inp.held.left) {
        vx = f.config.walkSpeed;
        f.facing = 1;
      } else if (inp.held.left && !inp.held.right) {
        vx = -f.config.walkSpeed;
        f.facing = -1;
      }

      const depthSpeed = f.config.walkSpeed * 0.62;
      if (inp.held.up && !inp.held.down) {
        vz = -depthSpeed;
      } else if (inp.held.down && !inp.held.up) {
        vz = depthSpeed;
      }

      f.vx = vx;
      f.vz = vz;

      if (vx !== 0 || vz !== 0) {
        f.action = 'WALK_FWD';
        f.walkAnimTime += dt;
      } else {
        f.action = 'IDLE';
      }

      f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
      f.footY = Math.max(
        this.floorMinY,
        Math.min(this.floorMaxY, f.footY + f.vz * dt)
      );
    } else {
      // Mid-air horizontal control
      if (inp.held.right && !inp.held.left) {
        f.facing = 1;
      } else if (inp.held.left && !inp.held.right) {
        f.facing = -1;
      }
      this.applyPhysics(f, dt, 0);
      f.action = 'JUMP';
    }
  }

  private startJump(f: FfaFighter, inp: PlayerInputState): void {
    f.grounded = false;
    f.vy = f.config.jumpVelocity;
    f.vx =
      inp.held.right && !inp.held.left
        ? f.config.walkSpeed * 0.92
        : inp.held.left && !inp.held.right
          ? -f.config.walkSpeed * 0.92
          : 0;
    if (f.vx > 0) f.facing = 1;
    else if (f.vx < 0) f.facing = -1;
    f.vz = 0;
    f.action = 'JUMP';
    f.actionTimer = 0;
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.scaleX = 0.86;
    f.scaleY = 1.15;
    this.playSfx('jump');
  }

  private updateFighterPhysicsOnly(f: FfaFighter, dt: number): void {
    f.actionTimer += dt;
    f.superArmor = this.hasSuperArmor(f);
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    if (f.armorFlashTimer > 0) {
      f.armorFlashTimer = Math.max(0, f.armorFlashTimer - dt);
    }
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);
    this.applyPhysics(f, dt, 1200);
  }

  private applyPhysics(
    f: FfaFighter,
    dt: number,
    groundFriction: number
  ): void {
    const leftBound = this.getLeftBound();
    const rightBound = this.getRightBound();
    f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));

    if (!f.grounded) {
      f.vy += GRAVITY * dt;
      f.airOffsetY += f.vy * dt;
      if (f.airOffsetY >= 0) {
        f.airOffsetY = 0;
        f.vy = 0;
        f.grounded = true;
        f.scaleX = 1.14;
        f.scaleY = 0.88;
        this.playSfx('land');
        if (f.action === 'JUMP') {
          f.action = 'IDLE';
          f.vx = 0;
        }
      }
    } else if (groundFriction > 0 && Math.abs(f.vx) > 0) {
      const sign = Math.sign(f.vx);
      f.vx = sign * Math.max(0, Math.abs(f.vx) - groundFriction * dt);
    }
  }

  private startNormalMove(
    f: FfaFighter,
    action: 'PUNCH' | 'KICK' | 'HEAVY',
    spec: MoveSpec,
    isCancel = false
  ): void {
    f.action = action;
    f.actionTimer = isCancel ? spec.startup * 0.35 : 0;
    f.actionDuration = spec.startup + spec.active + spec.recovery;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    if (action === 'PUNCH') {
      f.chainPunchCount = isCancel ? f.chainPunchCount + 1 : 1;
    } else {
      f.chainPunchCount = 0;
    }
    if (f.grounded) {
      f.vx = f.facing * (action === 'HEAVY' ? 140 : isCancel ? 74 : 46);
      f.vz = 0;
    }
    this.playSfx('whiff');
  }

  // =========================================================================
  // CPU 2.5D AI
  // =========================================================================

  private updateCpuAi(f: FfaFighter, dt: number): PlayerInputState {
    const inp = createBlankInput();
    const brain = f.ai;

    brain.thinkTimer -= dt;
    brain.attackCooldown = Math.max(0, brain.attackCooldown - dt);
    brain.defenseCooldown = Math.max(0, brain.defenseCooldown - dt);
    brain.retargetTimer -= dt;
    brain.strafeTimer -= dt;

    if (brain.strafeTimer <= 0) {
      brain.strafeSign = brain.strafeSign === 1 ? -1 : 1;
      brain.strafeTimer = 0.7 + Math.random() * 1.1;
    }

    if (f.action === 'HURT' || f.action === 'KO' || !f.grounded) {
      brain.comboQueue = [];
      brain.comboStepTimer = 0;
    }

    // Hold guard if still within guard hold duration
    if (brain.guardHoldTimer > 0) {
      brain.guardHoldTimer -= dt;
      inp.held.punch = true;
      inp.held.kick = true;
      if (brain.guardHoldTimer <= 0) {
        // Brief breather after guarding before re-engaging
        this.aiDirector.releaseCpuToken(f.slotIndex, true);
      }
      return inp;
    }

    // Consult centralized AI Director for target, Attack Token, and opposite-side Flanking Slot
    const dir = this.cpuDirectives.get(f.slotIndex);
    let target =
      dir && dir.targetIdx >= 0 ? this.fighters[dir.targetIdx] : undefined;

    if (!target || target.slotIndex === f.slotIndex || target.isDead) {
      return inp;
    }
    brain.targetIdx = target.slotIndex;

    const hasToken = dir?.hasAttackToken ?? true;
    const isCircling = dir?.circling ?? false;
    const desiredX = dir?.desiredX ?? target.x;
    const desiredFootY = dir?.desiredFootY ?? target.footY;

    const dx = target.x - f.x;
    const dz = target.footY - f.footY;
    const absDx = Math.abs(dx);
    const absDz = Math.abs(dz);
    const forwardKey: PlayerActionKey = dx >= 0 ? 'right' : 'left';

    const blockChance =
      this.cpuDifficulty === 'dificil'
        ? 0.64
        : this.cpuDifficulty === 'medio'
          ? 0.36
          : 0.14;
    const reactionMin =
      this.cpuDifficulty === 'dificil'
        ? 0.17
        : this.cpuDifficulty === 'medio'
          ? 0.38
          : 0.72;
    const reactionMax =
      this.cpuDifficulty === 'dificil'
        ? 0.3
        : this.cpuDifficulty === 'medio'
          ? 0.62
          : 1.1;

    // 1. Combo chain execution (only while holding Attack Token)
    if (brain.comboQueue.length > 0 && f.grounded) {
      if (!hasToken) {
        brain.comboQueue = [];
      } else {
        brain.comboStepTimer -= dt;
        if (brain.comboStepTimer <= 0) {
          const nextMove = brain.comboQueue.shift();
          if (nextMove && absDx < 168 && absDz <= FFA_DEPTH_TOLERANCE) {
            inp.held[nextMove] = true;
            inp.justPressed[nextMove] = true;
            brain.comboStepTimer = nextMove === 'kick' ? 0.2 : 0.26;
            if (brain.comboQueue.length === 0) {
              brain.attackCooldown =
                reactionMin + Math.random() * (reactionMax - reactionMin);
              if (target.isHuman) {
                this.aiDirector.releaseCpuToken(f.slotIndex, true);
              }
            }
            return inp;
          } else {
            brain.comboQueue = [];
          }
        }
      }
    }

    // 2. Reactive Guard when nearby enemy swings on same depth lane
    if (brain.defenseCooldown <= 0 && f.grounded) {
      const threatNear = this.fighters.some((other) => {
        if (other.slotIndex === f.slotIndex || other.isDead) return false;
        const nearX = Math.abs(other.x - f.x) < 195;
        const nearZ = Math.abs(other.footY - f.footY) <= FFA_DEPTH_TOLERANCE + 10;
        const attacking =
          other.action === 'PUNCH' ||
          other.action === 'KICK' ||
          other.action === 'HEAVY' ||
          other.action === 'SPECIAL_1' ||
          other.action === 'SPECIAL_2';
        return nearX && nearZ && attacking;
      });

      if (threatNear) {
        brain.defenseCooldown =
          this.cpuDifficulty === 'dificil'
            ? 0.18
            : this.cpuDifficulty === 'medio'
              ? 0.34
              : 0.58;
        if (Math.random() < blockChance) {
          brain.guardHoldTimer =
            this.cpuDifficulty === 'dificil' ? 0.28 : 0.22;
          brain.comboQueue = [];
          inp.held.punch = true;
          inp.held.kick = true;
          return inp;
        }
      }
    }

    // 3. 2.5D Flanking-Slot Positioning OR Safe Circling (190–260px)
    if (isCircling || !hasToken) {
      const toOrbitX = desiredX - f.x;
      const toOrbitZ = desiredFootY - f.footY;
      if (Math.abs(toOrbitX) > 22) {
        inp.held[toOrbitX > 0 ? 'right' : 'left'] = true;
      } else if (absDx < 165 && absDz < 46) {
        inp.held[dx >= 0 ? 'left' : 'right'] = true;
      }
      if (Math.abs(toOrbitZ) > 18) {
        inp.held[toOrbitZ > 0 ? 'down' : 'up'] = true;
      }
      // Do not rush in or pile attacks onto a human whose tokens are full!
      return inp;
    }

    // Walk into assigned left/right flanking slot around target
    const toSlotX = desiredX - f.x;
    const toSlotZ = desiredFootY - f.footY;
    if (Math.abs(toSlotX) > 22) {
      inp.held[toSlotX > 0 ? 'right' : 'left'] = true;
    } else if (absDx < 62) {
      inp.held[dx >= 0 ? 'left' : 'right'] = true;
    }

    if (Math.abs(toSlotZ) > 20) {
      inp.held[toSlotZ > 0 ? 'down' : 'up'] = true;
    } else if (absDx > 240 && Math.random() < 0.25) {
      inp.held[brain.strafeSign > 0 ? 'down' : 'up'] = true;
    }

    // 4. Offensive actions when aligned in depth & holding an Attack Token
    if (brain.thinkTimer <= 0 && brain.attackCooldown <= 0 && f.grounded) {
      const delay = reactionMin + Math.random() * (reactionMax - reactionMin);
      brain.thinkTimer = delay;

      const superChance =
        this.cpuDifficulty === 'dificil'
          ? 0.78
          : this.cpuDifficulty === 'medio'
            ? 0.42
            : 0.18;
      const sp1Chance =
        this.cpuDifficulty === 'dificil'
          ? 0.6
          : this.cpuDifficulty === 'medio'
            ? 0.38
            : 0.16;

      if (absDz <= FFA_DEPTH_TOLERANCE - 6) {
        // Super (>= 100%)
        if (f.meter >= 100 && absDx < 660 && Math.random() < superChance) {
          f.facing = dx >= 0 ? 1 : -1;
          inp.held.special = true;
          inp.justPressed.special = true;
          brain.attackCooldown = delay + 0.35;
          if (target.isHuman) {
            this.aiDirector.releaseCpuToken(f.slotIndex, true);
          }
          return inp;
        }

        // Special 1 (>= 50%)
        if (
          f.meter >= 50 &&
          absDx > 90 &&
          absDx < 620 &&
          Math.random() < sp1Chance
        ) {
          f.facing = dx >= 0 ? 1 : -1;
          inp.held.special = true;
          inp.justPressed.special = true;
          brain.attackCooldown = delay + 0.25;
          if (target.isHuman) {
            this.aiDirector.releaseCpuToken(f.slotIndex, true);
          }
          return inp;
        }

        // Close range normals & combos
        if (absDx < 138) {
          f.facing = dx >= 0 ? 1 : -1;
          const r = Math.random();
          if (r < 0.46) {
            inp.held.punch = true;
            inp.justPressed.punch = true;
            const comboChance =
              this.cpuDifficulty === 'dificil'
                ? 0.68
                : this.cpuDifficulty === 'medio'
                  ? 0.32
                  : 0.06;
            if (Math.random() < comboChance) {
              brain.comboQueue =
                this.cpuDifficulty === 'dificil' ? ['kick', 'heavy'] : ['kick'];
              brain.comboStepTimer = 0.17;
              brain.attackCooldown = 0.14;
            } else {
              brain.attackCooldown = delay;
              if (target.isHuman) {
                this.aiDirector.releaseCpuToken(f.slotIndex, true);
              }
            }
          } else if (r < 0.8) {
            inp.held.kick = true;
            inp.justPressed.kick = true;
            brain.attackCooldown = delay;
            if (target.isHuman) {
              this.aiDirector.releaseCpuToken(f.slotIndex, true);
            }
          } else {
            inp.held.heavy = true;
            inp.justPressed.heavy = true;
            brain.attackCooldown = delay + 0.1;
            if (target.isHuman) {
              this.aiDirector.releaseCpuToken(f.slotIndex, true);
            }
          }
          return inp;
        }

        // Occasional jump-in
        if (absDx >= 170 && absDx < 320 && Math.random() < 0.1) {
          f.facing = dx >= 0 ? 1 : -1;
          inp.justPressed.up = true;
          inp.held[forwardKey] = true;
          brain.attackCooldown = delay;
          return inp;
        }
      }
    }

    // Air attack while jumping near target
    if (
      !f.grounded &&
      absDx < 145 &&
      absDz <= FFA_DEPTH_TOLERANCE &&
      brain.attackCooldown <= 0 &&
      Math.random() < 0.55
    ) {
      f.facing = dx >= 0 ? 1 : -1;
      inp.held.kick = true;
      inp.justPressed.kick = true;
      brain.attackCooldown = 0.35;
    }

    return inp;
  }

  // =========================================================================
  // TARGETING & SPECIAL MOVES
  // =========================================================================

  private getClosestLivingOpponent(
    attacker: FfaFighter,
    preferSameLane = false
  ): FfaFighter | null {
    let best: FfaFighter | null = null;
    let bestScore = Infinity;

    for (const cand of this.fighters) {
      if (cand.slotIndex === attacker.slotIndex || cand.isDead || cand.hp <= 0) {
        continue;
      }
      const dx = Math.abs(cand.x - attacker.x);
      const dz = Math.abs(cand.footY - attacker.footY);
      const score = dx + dz * (preferSameLane ? 3.0 : 1.4);
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best;
  }

  private triggerSpecial1(f: FfaFighter): void {
    f.meter = Math.max(0, f.meter - 50);
    f.action = 'SPECIAL_1';
    f.actionTimer = 0;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.vx = 0;
    f.vz = 0;

    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;

    if (f.config.id === 'will') {
      f.actionDuration = 1.15;
      f.broomHitCooldown = 0;
      f.broomHitsLanded = 0;
      f.broomDir = f.facing;
      f.scaleX = 1.12;
      f.scaleY = 0.92;
      this.playSfx('broom');
      this.triggerShake(0.22, 6);
    } else if (f.config.id === 'gabriel') {
      f.actionDuration = 0.72;
      const originX =
        f.facing === 1
          ? Math.max(camLeft - 75, f.x - 140)
          : Math.min(camRight + 75, f.x + 140);
      for (let i = 0; i < 5; i++) {
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'RAT',
          ownerIdx: f.slotIndex,
          x: originX - f.facing * (i * 42),
          footY: f.footY,
          vx: f.facing * (760 + (i % 2) * 55),
          facing: f.facing,
          delay: i * 0.125,
          age: 0,
          hitDone: false,
          squeakPlayed: false,
        });
      }
      this.playSfx('flute');
      this.triggerShake(0.18, 5);
    } else if (f.config.id === 'caio') {
      f.actionDuration = 0.56;
      f.stampDashDir = f.facing;
      f.stampSoundPlayed = false;
      f.scaleX = 1.14;
      f.scaleY = 0.9;
      this.playSfx('whiff');
      this.triggerShake(0.14, 5);
    } else if (f.config.id === 'edgar') {
      f.actionDuration = 0.72;
      const target = this.getClosestLivingOpponent(f, false);
      const tx = target ? target.x : f.x + f.facing * 240;
      const tFootY = target ? target.footY : f.footY;
      const ty = target ? target.footY + target.airOffsetY - 115 : f.footY - 115;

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
          facing: tx >= camCenterX ? 1 : -1,
          aimDuration: 0.47,
        },
        { mount: 'right', x: camRight - 76, y: 210, facing: -1, aimDuration: 0.6 },
      ];

      for (const cam of camConfigs) {
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'CCTV_CAM',
          ownerIdx: f.slotIndex,
          mount: cam.mount,
          x: cam.x,
          footY: tFootY,
          y: cam.y,
          facing: cam.facing,
          aimDuration: cam.aimDuration,
          age: 0,
          duration: cam.aimDuration + 0.38,
          targetIdx: target ? target.slotIndex : -1,
          targetX: tx,
          targetY: ty,
          fired: false,
        });
      }
      this.playSfx('cctvBeep');
      this.triggerShake(0.15, 4);
    } else if (f.config.id === 'angolek') {
      f.actionDuration = 0.48;
      f.scaleX = 1.1;
      f.scaleY = 0.94;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'SONIC_WAVE',
        ownerIdx: f.slotIndex,
        x: f.x + f.facing * 58,
        footY: f.footY,
        y: f.footY + f.airOffsetY - 102,
        vx: f.facing * 1080,
        facing: f.facing,
        width: 128,
        height: 128,
        damage: 15,
        hitDone: false,
        life: 1.8,
      });
      this.playSfx('toFraco');
      this.triggerShake(0.16, 5);
    } else if (f.config.id === 'vini') {
      // VINI — ORDEM DE DESPEJO (fast wave of papers/stamps with massive knockback)
      f.actionDuration = 0.48;
      f.scaleX = 1.12;
      f.scaleY = 0.92;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'EVICTION_WAVE',
        ownerIdx: f.slotIndex,
        x: f.x + f.facing * 74,
        footY: f.footY,
        y: f.footY + f.airOffsetY - 110,
        vx: f.facing * 1060,
        facing: f.facing,
        width: 156,
        height: 140,
        damage: 16,
        hitDone: false,
        life: 1.7,
      });
      this.playSfx('evictionWave');
      this.triggerShake(0.16, 6);
    } else if (f.config.id === 'miguel') {
      // MIGUEL — SOLO DE CÓDIGO (piercing print("Hello World") — NEVER flipped horizontally!)
      f.actionDuration = 0.5;
      f.scaleX = 1.08;
      f.scaleY = 0.95;
      const codeCell = this.assets.miguelVfx[0];
      const drawH = 56;
      const drawW = codeCell
        ? Math.round((codeCell.width / Math.max(1, codeCell.height)) * drawH)
        : 290;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CODE_SOLO',
        ownerIdx: f.slotIndex,
        x: f.x + f.facing * Math.round(drawW * 0.34 + 46),
        footY: f.footY,
        y: f.footY + f.airOffsetY - 122,
        vx: f.facing * 740,
        facing: f.facing,
        width: drawW,
        height: drawH,
        damage: 6,
        hitCounts: new Map<number, number>(),
        hitCooldowns: new Map<number, number>(),
        maxHitsPerTarget: 4,
        life: 6.5,
      });
      this.playSfx('miguelCodeSolo');
      this.triggerShake(0.14, 4);
    } else {
      // PAULO — PPT
      f.actionDuration = 0.62;
      const startX = f.facing === 1 ? camLeft - 110 : camRight + 110;
      const heights = [-195, -135, -225, -95, -165];
      const layers: Array<'back' | 'front'> = ['back', 'front', 'back', 'front', 'front'];
      for (let i = 0; i < 5; i++) {
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'PPT',
          ownerIdx: f.slotIndex,
          x: startX + i * 165 * -f.facing,
          footY: f.footY,
          y: f.footY + heights[i],
          vx: f.facing * 980,
          facing: f.facing,
          vfxIndex: i % 2 === 0 ? 1 : 2,
          layer: layers[i],
          width: 158,
          height: 112,
          damage: 6,
          hitDone: false,
          life: 2.2,
          rotation: (i % 2 === 0 ? -0.04 : 0.04) * f.facing,
        });
      }
      this.playSfx('ppt');
      setTimeout(() => !this.destroyed && this.playSfx('ppt'), 110);
      setTimeout(() => !this.destroyed && this.playSfx('ppt'), 220);
      this.triggerShake(0.2, 5);
    }

    this.emitHud(true);
  }

  private triggerSuperSpecial(f: FfaFighter): void {
    f.meter = 0;
    f.action = 'SPECIAL_2';
    f.superArmor = true;
    f.actionTimer = 0;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.vx = 0;
    f.vz = 0;
    f.scaleX = 1.15;
    f.scaleY = 1.08;

    // ZERO Super Freeze in FFA: fluid 60 FPS action + local burst ring + compact 1.2s top banner
    this.superFlashBanner = `★ ${f.config.shortName}: ${f.config.special2.name}! ★`;
    this.superBannerTimer = 1.2;
    this.playSfx('super');
    this.triggerShake(0.2, 7);
    this.vfxList.push({
      id: this.nextVfxId++,
      kind: 'SUPER_RING',
      ownerIdx: f.slotIndex,
      x: f.x,
      footY: f.footY,
      y: f.footY + f.airOffsetY - 108,
      age: 0,
      duration: 0.26,
      color: f.config.accentColor,
    });

    const target = this.getClosestLivingOpponent(f, false);
    const tx = target ? target.x : f.x + f.facing * 260;
    const tFootY = target ? target.footY : f.footY;
    const tAirY = target ? target.airOffsetY : 0;

    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;
    const leftBound = this.getLeftBound();
    const rightBound = this.getRightBound();

    if (f.config.id === 'will') {
      f.actionDuration = 1.05;
      this.playSfx('pigeon');
      const totalPigeons = 7;
      for (let i = 0; i < totalPigeons; i++) {
        const angle = (i / totalPigeons) * Math.PI * 2;
        const fromLeft = i % 2 === 0;
        const startX = fromLeft ? camLeft - 90 - i * 40 : camRight + 90 + i * 40;
        const startY = 80 + (i % 4) * 70;
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'PIGEON',
          ownerIdx: f.slotIndex,
          targetIdx: target ? target.slotIndex : -1,
          x: startX,
          footY: tFootY,
          y: startY,
          startX,
          startY,
          orbitAngle: angle,
          orbitRadius: 75 + (i % 3) * 28,
          phase: i * 0.12,
          life: 0,
          maxLife: 1.65,
          hitTimer: 0.14 + i * 0.125,
          hitsRemaining: i < 6 ? 1 : 0,
          facing: fromLeft ? 1 : -1,
          scale: 0.92 + (i % 3) * 0.12,
        });
      }
    } else if (f.config.id === 'gabriel') {
      f.actionDuration = 1.05;
      this.playSfx('miguel');
      const startX = f.facing === 1 ? camLeft - 115 : camRight + 115;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'MIGUEL',
        ownerIdx: f.slotIndex,
        x: startX,
        footY: f.footY,
        y: f.footY + 4,
        vx: f.facing * 1240,
        vy: 0,
        facing: f.facing,
        mode: 'GROUND',
        passedOwner: false,
        hitsRemaining: 3,
        hitCooldown: 0,
        age: 0,
        maxLife: 1.65,
      });
    } else if (f.config.id === 'caio') {
      f.actionDuration = 1.15;
      this.playSfx('whirlpool');
      const washerX = Math.max(
        leftBound + 20,
        Math.min(rightBound - 20, f.x + f.facing * 125)
      );
      const vortexX = Math.max(
        leftBound + 70,
        Math.min(rightBound - 70, f.x + f.facing * 300)
      );
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WASHING_MACHINE',
        ownerIdx: f.slotIndex,
        x: washerX,
        footY: f.footY,
        facing: f.facing,
        age: 0,
        duration: 1.72,
      });
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WHIRLPOOL',
        ownerIdx: f.slotIndex,
        x: vortexX,
        footY: f.footY,
        vx: f.facing * 88,
        facing: f.facing,
        age: 0,
        duration: 1.65,
        hitTimer: 0.08,
        hitsLanded: 0,
        maxHits: 6,
      });
    } else if (f.config.id === 'edgar') {
      f.actionDuration = 1.0;
      this.playSfx('caramelo');
      const startX = f.facing === 1 ? camLeft - 125 : camRight + 125;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CARAMELO',
        ownerIdx: f.slotIndex,
        x: startX,
        footY: f.footY,
        vx: f.facing * 980,
        facing: f.facing,
        phase: 'APPROACH',
        hitsRemaining: 3,
        hitCooldown: 0,
        age: 0,
        maxLife: 1.9,
      });
    } else if (f.config.id === 'angolek') {
      f.actionDuration = 0.95;
      f.diveDir = f.facing;
      f.diveHitCooldown = 0;
      f.diveHitsLanded = 0;
      f.airOffsetY = -54;
      f.grounded = false;
      this.playSfx('vooRasante');

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WIND_CONE',
        ownerIdx: f.slotIndex,
        x: f.x + f.facing * 76,
        footY: f.footY,
        y: f.footY + f.airOffsetY - 64,
        facing: f.facing,
        age: 0,
        duration: 0.9,
      });
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'FEATHER_BURST',
        x: f.x - f.facing * 24,
        footY: f.footY,
        y: f.footY + f.airOffsetY - 72,
        age: 0,
        duration: 0.42,
        scale: 1.05,
        rotation: 0,
        vRot: 5.5,
      });
    } else if (f.config.id === 'vini') {
      // VINI — HABITE-SE! (3-phase construction trap on closest living opponent; zero Super Freeze in FFA)
      f.actionDuration = 1.05;
      const clampedTx = Math.max(
        leftBound + 45,
        Math.min(rightBound - 45, tx)
      );
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'HABITESE',
        ownerIdx: f.slotIndex,
        targetIdx: target ? target.slotIndex : -1,
        x: clampedTx,
        footY: tFootY,
        facing: f.facing,
        age: 0,
        phase: 'BLUEPRINT',
        buildSoundPlayed: false,
        explodeSoundPlayed: false,
        houseHitsLanded: 0,
        houseHitTimer: 0.04,
        explosionHitDone: false,
      });
    } else if (f.config.id === 'miguel') {
      // MIGUEL — BOOST DE CAFEÍNA (Zero freeze in FFA: bottle cap + foot-anchored Golden Aura + 4-punch dash barrage!)
      f.actionDuration = 1.18;
      f.caffeineDir = f.facing;
      f.caffeinePunchStep = 0;
      f.caffeineAuraPlayed = false;
      this.playSfx('miguelCaffeineCap');

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CAFFEINE_CAP',
        x: f.x + f.facing * 26,
        footY: f.footY,
        y: f.footY + f.airOffsetY - 186,
        vx: f.facing * 95,
        vy: -240,
        facing: f.facing,
        age: 0,
        duration: 0.46,
        rotation: 0,
        vRot: f.facing * 5.2,
      });

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CAFFEINE_AURA',
        ownerIdx: f.slotIndex,
        x: f.x,
        footY: f.footY,
        y: f.footY + f.airOffsetY + 6,
        age: 0,
        duration: 1.18,
      });
    } else {
      // PAULO — CHURRAS (spawns 3 pillars on closest target's position)
      f.actionDuration = 1.05;
      this.playSfx('churras');
      const offsets = [0, -95, 95];
      offsets.forEach((off, idx) => {
        const pillarX = Math.max(
          leftBound + 30,
          Math.min(rightBound - 30, tx + off)
        );
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'FIRE_PILLAR',
          ownerIdx: f.slotIndex,
          x: pillarX,
          footY: tFootY,
          delay: idx * 0.14,
          age: 0,
          duration: 0.95,
          width: 145,
          maxHeight: 330 + (idx === 0 ? 50 : 0) + Math.abs(tAirY) * 0.25,
          hitInterval: 0.18,
          hitTimer: 0.04,
          hitsRemaining: idx === 0 ? 2 : 1,
          soundPlayed: false,
        });
      });
    }

    this.emitHud(true);
  }

  // =========================================================================
  // 2.5D MULTI-TARGET HIT DETECTION & K.O. / RESPAWN
  // =========================================================================

  private checkFighterAttacks(attacker: FfaFighter): void {
    const feetScreenY = attacker.footY + attacker.airOffsetY;

    if (attacker.action === 'SPECIAL_1' && attacker.config.id === 'will') {
      if (attacker.broomHitCooldown <= 0 && attacker.broomHitsLanded < 5) {
        const box = {
          left: attacker.broomDir === 1 ? attacker.x - 20 : attacker.x - 145,
          right: attacker.broomDir === 1 ? attacker.x + 145 : attacker.x + 20,
          top: feetScreenY - 165,
          bottom: feetScreenY + 4,
        };
        const hit = this.applyBoxToAllEnemies(attacker, attacker.footY, box, {
          damage: 6,
          knockbackX: 210,
          knockbackY: -90,
          hitstop: 0.04,
          hitstun: 0.28,
          isHeavy: false,
          isSpecial: true,
          hitType: 'broom',
        });
        if (hit !== 'none') {
          attacker.broomHitsLanded += 1;
          attacker.broomHitCooldown = 0.13;
        }
      }
      return;
    }

    if (attacker.action === 'SPECIAL_1' && attacker.config.id === 'caio') {
      if (
        !attacker.moveHasHit &&
        attacker.actionTimer >= 0.08 &&
        attacker.actionTimer <= 0.36
      ) {
        const box = {
          left: attacker.stampDashDir === 1 ? attacker.x - 10 : attacker.x - 168,
          right: attacker.stampDashDir === 1 ? attacker.x + 168 : attacker.x + 10,
          top: feetScreenY - 195,
          bottom: feetScreenY + 4,
        };
        const hit = this.applyBoxToAllEnemies(attacker, attacker.footY, box, {
          damage: 20,
          knockbackX: 520,
          knockbackY: -220,
          hitstop: 0.085,
          hitstun: 0.46,
          isHeavy: true,
          isSpecial: true,
          hitType: 'stamp',
        });
        if (hit !== 'none') {
          attacker.moveHasHit = true;
          attacker.stampSoundPlayed = true;
          this.playSfx('stamp');
          this.triggerShake(0.28, 12);
          this.vfxList.push({
            id: this.nextVfxId++,
            kind: 'STAMP_MARK',
            x: attacker.x + attacker.stampDashDir * 95,
            footY: attacker.footY,
            y: feetScreenY - 112,
            age: 0,
            duration: 0.42,
            scale: 1.2,
          });
        }
      }
      return;
    }

    if (attacker.action === 'SPECIAL_2' && attacker.config.id === 'angolek') {
      if (attacker.diveHitCooldown <= 0 && attacker.diveHitsLanded < 6) {
        const box = {
          left: attacker.diveDir === 1 ? attacker.x - 45 : attacker.x - 135,
          right: attacker.diveDir === 1 ? attacker.x + 135 : attacker.x + 45,
          top: feetScreenY - 165,
          bottom: feetScreenY + 35,
        };
        const isFinal = attacker.diveHitsLanded >= 5;
        const hit = this.applyBoxToAllEnemies(attacker, attacker.footY, box, {
          damage: isFinal ? 11 : 6,
          knockbackX: isFinal ? 540 : 175,
          knockbackY: isFinal ? -320 : -110,
          hitstop: isFinal ? 0.075 : 0.03,
          hitstun: isFinal ? 0.48 : 0.32,
          isHeavy: isFinal,
          isSpecial: true,
          hitType: 'vooRasante',
        });
        if (hit !== 'none') {
          attacker.diveHitsLanded += 1;
          attacker.diveHitCooldown = 0.125;
          this.triggerShake(isFinal ? 0.28 : 0.12, isFinal ? 12 : 7);
          this.vfxList.push({
            id: this.nextVfxId++,
            kind: 'FEATHER_BURST',
            x: attacker.x + attacker.diveDir * 55,
            footY: attacker.footY,
            y: feetScreenY - 78,
            age: 0,
            duration: 0.45,
            scale: isFinal ? 1.35 : 0.95,
            rotation: Math.random() * Math.PI * 2,
            vRot: (Math.random() < 0.5 ? 1 : -1) * 7,
          });
        }
      }
      return;
    }

    // Miguel "BOOST DE CAFEÍNA" Phase 2: 4-punch golden aura dash barrage hitting all enemies in depth lane
    if (attacker.action === 'SPECIAL_2' && attacker.config.id === 'miguel') {
      if (attacker.caffeinePunchStep >= 1) {
        const isFinisher = attacker.caffeinePunchStep === 4;
        const reach = isFinisher ? 168 : 148;
        const box = {
          left:
            attacker.caffeineDir === 1 ? attacker.x - 16 : attacker.x - reach,
          right:
            attacker.caffeineDir === 1 ? attacker.x + reach : attacker.x + 16,
          top: feetScreenY - 196,
          bottom: feetScreenY + 10,
        };
        const hit = this.applyBoxToAllEnemies(attacker, attacker.footY, box, {
          damage: isFinisher ? 15 : 8,
          knockbackX: isFinisher ? 620 : 155,
          knockbackY: isFinisher ? -320 : 0,
          hitstop: isFinisher ? 0.085 : 0.036,
          hitstun: isFinisher ? 0.52 : 0.34,
          isHeavy: isFinisher,
          isSpecial: true,
          hitType: 'caffeinePunch',
        });
        if (hit !== 'none') {
          this.triggerShake(isFinisher ? 0.26 : 0.1, isFinisher ? 11 : 5);
        }
      }
      return;
    }

    if (
      attacker.action !== 'PUNCH' &&
      attacker.action !== 'KICK' &&
      attacker.action !== 'HEAVY'
    ) {
      return;
    }
    if (attacker.moveHasHit) return;

    const spec =
      attacker.action === 'PUNCH'
        ? attacker.config.moves.punch
        : attacker.action === 'KICK'
          ? attacker.config.moves.kick
          : attacker.config.moves.heavy;

    if (
      attacker.actionTimer < spec.startup ||
      attacker.actionTimer > spec.startup + spec.active
    ) {
      return;
    }

    const box = {
      left: attacker.facing === 1 ? attacker.x + 10 : attacker.x - spec.rangeX,
      right: attacker.facing === 1 ? attacker.x + spec.rangeX : attacker.x - 10,
      top: feetScreenY - spec.reachYTop,
      bottom:
        feetScreenY - spec.reachYBottom + (attacker.grounded ? 35 : 65),
    };

    const effectiveKnockbackX =
      attacker.action === 'PUNCH'
        ? Math.min(spec.knockbackX, 112)
        : attacker.action === 'KICK'
          ? Math.min(spec.knockbackX, 142)
          : spec.knockbackX;

    const outcome = this.applyBoxToAllEnemies(attacker, attacker.footY, box, {
      damage: spec.damage,
      knockbackX: effectiveKnockbackX,
      knockbackY: spec.knockbackY,
      hitstop: spec.hitstop,
      hitstun: spec.hitstun,
      blockstun: spec.blockstun,
      isHeavy: !!spec.isHeavy,
      isSpecial: false,
      meterGainHit: spec.meterGainHit,
      meterGainBlock: spec.meterGainBlock,
      hitType:
        attacker.action === 'PUNCH'
          ? 'punch'
          : attacker.action === 'KICK'
            ? 'kick'
            : 'heavy',
    });

    if (outcome !== 'none') {
      attacker.moveHasHit = true;
      if (
        outcome === 'hit' &&
        (attacker.action === 'PUNCH' ||
          attacker.action === 'KICK' ||
          attacker.action === 'HEAVY')
      ) {
        attacker.canCancelWindow = COMBO_CANCEL_WINDOW;
      }
    }
  }

  private boxesOverlap(
    a: { left: number; right: number; top: number; bottom: number },
    b: { left: number; right: number; top: number; bottom: number }
  ): boolean {
    return (
      a.left <= b.right &&
      a.right >= b.left &&
      a.top <= b.bottom &&
      a.bottom >= b.top
    );
  }

  private applyBoxToAllEnemies(
    attacker: FfaFighter,
    attackFootY: number,
    box: { left: number; right: number; top: number; bottom: number },
    hitInfo: HitPayload
  ): 'hit' | 'block' | 'none' {
    let bestOutcome: 'hit' | 'block' | 'none' = 'none';

    for (const defender of this.fighters) {
      if (defender.slotIndex === attacker.slotIndex) continue;
      if (defender.isDead || defender.hp <= 0 || defender.invulnTimer > 0) {
        continue;
      }
      // Strict 2.5D depth lane tolerance check
      if (Math.abs(attackFootY - defender.footY) > FFA_DEPTH_TOLERANCE) {
        continue;
      }

      const scaleFactor = 1 + (defender.config.scale - 1) * 0.45;
      const defHeight = Math.round(220 * scaleFactor);
      const defHalfW = Math.round(48 * Math.sqrt(scaleFactor));
      const defScreenY = defender.footY + defender.airOffsetY;
      const defBox = {
        left: defender.x - defHalfW,
        right: defender.x + defHalfW,
        top: defScreenY - defHeight,
        bottom: defScreenY,
      };

      if (!this.boxesOverlap(box, defBox)) continue;

      if (
        !hitInfo.isSpecial ||
        hitInfo.hitType === 'stamp' ||
        hitInfo.hitType === 'caffeinePunch'
      ) {
        if (attacker.alreadyHitIds.has(defender.slotIndex)) continue;
        attacker.alreadyHitIds.add(defender.slotIndex);
      } else {
        const nowSec = performance.now() / 1000;
        const lastT = attacker.lastSpecialHitTime.get(defender.slotIndex) ?? -10;
        const minGap = hitInfo.hitType === 'codeSolo' ? 0.095 : 0.12;
        if (nowSec - lastT < minGap) continue;
        attacker.lastSpecialHitTime.set(defender.slotIndex, nowSec);
      }

      const sparkX =
        (Math.max(box.left, defBox.left) + Math.min(box.right, defBox.right)) *
        0.5;
      const sparkY =
        (Math.max(box.top, defBox.top) + Math.min(box.bottom, defBox.bottom)) *
        0.5;

      const outcome = this.applyHitToFighter(
        attacker,
        defender,
        hitInfo,
        sparkX,
        sparkY
      );
      if (outcome === 'hit') {
        bestOutcome = 'hit';
      } else if (outcome === 'block' && bestOutcome === 'none') {
        bestOutcome = 'block';
      }
    }

    return bestOutcome;
  }

  private applyHitToFighter(
    attacker: FfaFighter,
    defender: FfaFighter,
    hitInfo: HitPayload,
    sparkX: number,
    sparkY: number
  ): 'hit' | 'block' {
    const pushDir: 1 | -1 = attacker.x <= defender.x ? 1 : -1;
    const isGuarding = defender.grounded && defender.action === 'GUARD';

    defender.lastAttackerIdx = attacker.slotIndex;
    defender.lastAttackerTimer = 4.0;

    if (isGuarding) {
      // Auto-turn toward incoming attack on omni-directional Guard!
      defender.facing = attacker.x >= defender.x ? 1 : -1;
      const chipDamage = Math.max(1, Math.round(hitInfo.damage * 0.25));
      defender.hp = Math.max(0, defender.hp - chipDamage);
      attacker.damageDealt += chipDamage;

      if (defender.hp <= 0) {
        this.handleFighterKO(defender, attacker.slotIndex, pushDir);
        this.playSfx('heavy');
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'HIT_SPARK',
          x: sparkX,
          footY: defender.footY,
          y: sparkY,
          age: 0,
          duration: 0.17,
          scale: 1.35,
          rotation: Math.random() * Math.PI * 2,
          isGuard: false,
        });
        this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
        return 'hit';
      }

      const blockstunDuration =
        hitInfo.blockstun ??
        (hitInfo.isHeavy ? 0.21 : hitInfo.isSpecial ? 0.17 : 0.135);
      defender.action = 'GUARD';
      defender.actionTimer = 0;
      defender.actionDuration = blockstunDuration;
      defender.vx = pushDir * (hitInfo.isHeavy || hitInfo.isSpecial ? 350 : 255);
      if (attacker.grounded) {
        attacker.vx = -pushDir * 105;
      }
      defender.meter = Math.min(100, defender.meter + 8);
      if (!hitInfo.isSpecial) {
        attacker.meter = Math.min(
          100,
          attacker.meter + (hitInfo.meterGainBlock ?? 4)
        );
      }

      this.hitstopTimer = Math.max(
        this.hitstopTimer,
        Math.min(hitInfo.hitstop, hitInfo.isHeavy ? 0.075 : 0.05)
      );
      this.playSfx('block');

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'HIT_SPARK',
        x: sparkX,
        footY: defender.footY,
        y: sparkY,
        age: 0,
        duration: 0.16,
        scale: 0.85,
        rotation: Math.random() * Math.PI,
        isGuard: true,
      });
      return 'block';
    }

    // SUPER ARMOR (all 8 fighters during 100% Super SPECIAL_2):
    // Uninterruptible (no hitStun, no knockback, no cancel!), takes 50% damage, golden-white ~105ms flash + metallic clang SFX.
    // Exception: if reduced damage drops hp <= 0, fighter immediately falls into K.O. normally!
    if (this.hasSuperArmor(defender)) {
      const armorDamage = Math.max(1, Math.round(hitInfo.damage * 0.5));
      defender.hp = Math.max(0, defender.hp - armorDamage);
      attacker.damageDealt += armorDamage;
      if (!hitInfo.isSpecial) {
        attacker.meter = Math.min(
          100,
          attacker.meter + (hitInfo.meterGainHit ?? 9)
        );
      }

      if (defender.hp <= 0) {
        this.handleFighterKO(defender, attacker.slotIndex, pushDir);
        this.playSfx('heavy');
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'HIT_SPARK',
          x: sparkX,
          footY: defender.footY,
          y: sparkY,
          age: 0,
          duration: 0.175,
          scale: 1.35,
          rotation: Math.random() * Math.PI * 2,
        });
        this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
        return 'hit';
      }

      defender.armorFlashTimer = 0.105;
      this.hitstopTimer = Math.max(
        this.hitstopTimer,
        Math.min(hitInfo.hitstop, 0.045)
      );
      this.triggerShake(0.08, 4);
      this.playSfx('superArmor');
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'HIT_SPARK',
        x: sparkX,
        footY: defender.footY,
        y: sparkY,
        age: 0,
        duration: 0.15,
        scale: 1.05,
        rotation: Math.random() * Math.PI * 2,
      });
      this.spawnHitParticles(sparkX, sparkY, 'superArmor', pushDir);
      return 'hit';
    }

    const continuing = defender.action === 'HURT' || !defender.grounded;
    if (!continuing) attacker.comboCount = 0;
    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.25;

    const scale =
      attacker.comboCount <= 1
        ? 1
        : attacker.comboCount === 2
          ? 0.85
          : attacker.comboCount === 3
            ? 0.7
            : 0.55;
    const scaledDamage = Math.max(1, Math.round(hitInfo.damage * scale));

    defender.hp = Math.max(0, defender.hp - scaledDamage);
    attacker.damageDealt += scaledDamage;
    defender.hitFlashTimer = 0.12;
    defender.scaleX = 0.88;
    defender.scaleY = 1.12;
    defender.canCancelWindow = 0;
    defender.chainPunchCount = 0;

    if (!hitInfo.isSpecial) {
      attacker.meter = Math.min(
        100,
        attacker.meter + (hitInfo.meterGainHit ?? 9)
      );
    }
    defender.meter = Math.min(
      100,
      defender.meter + Math.round(scaledDamage * 0.85)
    );

    if (defender.hp <= 0) {
      if (!defender.isHuman) {
        this.aiDirector.releaseCpuToken(defender.slotIndex, false);
      }
      this.handleFighterKO(defender, attacker.slotIndex, pushDir);
    } else {
      if (!defender.isHuman) {
        this.aiDirector.releaseCpuToken(defender.slotIndex, true);
      }
      defender.action = 'HURT';
      defender.actionTimer = 0;
      defender.actionDuration = hitInfo.hitstun;
      defender.vx = pushDir * hitInfo.knockbackX;
      if (hitInfo.knockbackY < 0) {
        defender.vy = hitInfo.knockbackY;
        defender.grounded = false;
      }
      this.hitstopTimer = Math.max(this.hitstopTimer, hitInfo.hitstop);
      if (hitInfo.isHeavy || hitInfo.isSpecial) {
        this.triggerShake(0.16, hitInfo.isHeavy ? 8 : 5);
      }
    }

    if (
      hitInfo.hitType === 'heavy' ||
      hitInfo.hitType === 'fire' ||
      hitInfo.hitType === 'miguel' ||
      hitInfo.hitType === 'caramelo' ||
      hitInfo.hitType === 'toFraco' ||
      hitInfo.hitType === 'stamp' ||
      hitInfo.hitType === 'eviction' ||
      hitInfo.hitType === 'habitese' ||
      (hitInfo.hitType === 'caffeinePunch' && hitInfo.isHeavy)
    ) {
      this.playSfx('heavy');
    } else if (
      hitInfo.hitType === 'kick' ||
      hitInfo.hitType === 'laser' ||
      hitInfo.hitType === 'vooRasante' ||
      hitInfo.hitType === 'caffeinePunch'
    ) {
      this.playSfx('kick');
    } else {
      this.playSfx('punch');
    }

    this.vfxList.push({
      id: this.nextVfxId++,
      kind: 'HIT_SPARK',
      x: sparkX,
      footY: defender.footY,
      y: sparkY,
      age: 0,
      duration: hitInfo.isHeavy ? 0.175 : 0.16,
      scale: hitInfo.isHeavy ? 1.35 : 0.95,
      rotation: Math.random() * Math.PI * 2,
    });

    this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
    return 'hit';
  }

  private handleFighterKO(
    victim: FfaFighter,
    attackerIdx: number | null,
    pushDir: 1 | -1
  ): void {
    if (victim.isDead) return;
    victim.hp = 0;
    victim.isDead = true;
    victim.deaths += 1;
    victim.respawnTimer = RESPAWN_DELAY;
    victim.action = 'KO';
    victim.actionTimer = 0;
    victim.actionDuration = 0;
    victim.canCancelWindow = 0;
    victim.chainPunchCount = 0;
    victim.spinAngle = 0;
    victim.superArmor = false;
    victim.armorFlashTimer = 0;
    victim.hitFlashTimer = 0.16;
    victim.vx = pushDir * 290;
    victim.vy = -330;
    victim.grounded = false;

    this.triggerShake(0.32, 9);
    this.playSfx('ko');

    if (
      attackerIdx !== null &&
      attackerIdx !== victim.slotIndex &&
      this.fighters[attackerIdx]
    ) {
      const killer = this.fighters[attackerIdx];
      killer.kos += 1;
      const mySlotId = this.online ? this.online.mySlotId : 1;
      const killerIsMe = killer.slotId === mySlotId;
      const killerLabel = killerIsMe
        ? '+1 K.O.!'
        : `${killer.isHuman ? killer.label : killer.config.shortName} +1 K.O.!`;
      this.koPopups.push({
        x: victim.x,
        y: victim.footY + victim.airOffsetY - 175,
        text: killerLabel,
        color: killerIsMe ? '#fde047' : '#38bdf8',
        age: 0,
        duration: 1.15,
      });

      if (killer.kos >= FFA_KO_TARGET && this.matchPhase === 'FIGHTING') {
        this.matchPhase = 'FINISH';
        this.championIdx = killer.slotIndex;
        this.phaseTimer = 1.8;
        this.slowMoTimer = 1.4;
        this.hitstopTimer = 0.14;
        this.screenFlashAlpha = 0.72;
        this.screenFlashColor = '#ffffff';
        this.announcement = 'FIM DE LUTA!';
        this.announcementSub = killerIsMe
          ? `VOCE VENCEU COM ${FFA_KO_TARGET} K.O.s!`
          : `${killer.isHuman ? `${killer.label} (${killer.config.name})` : killer.config.name} ATINGIU ${FFA_KO_TARGET} K.O.s!`;
        this.playSfx('victory');
      }
    }

    this.emitHud(true);
  }

  private respawnFighter(f: FfaFighter): void {
    const leftBound = this.getLeftBound() + 45;
    const rightBound = this.getRightBound() - 45;

    // On ultra-wide arenas, keep respawns within +-800px of the active brawl center so action stays hot
    let actionCenterX = this.stageWorldWidth * 0.5;
    if (this.stageWorldWidth > CANVAS_WIDTH) {
      let sumX = 0;
      let livingCount = 0;
      for (const other of this.fighters) {
        if (other.slotIndex === f.slotIndex || other.isDead) continue;
        sumX += other.x;
        livingCount += 1;
      }
      if (livingCount > 0) {
        actionCenterX = sumX / livingCount;
      }
    }

    const respawnLeft =
      this.stageWorldWidth > CANVAS_WIDTH
        ? Math.max(leftBound, actionCenterX - 800)
        : leftBound;
    const respawnRight =
      this.stageWorldWidth > CANVAS_WIDTH
        ? Math.min(rightBound, actionCenterX + 800)
        : rightBound;

    // Pick safest open point among 12 candidate spots maximizing distance to nearest living fighter
    let bestX = Math.max(respawnLeft, Math.min(respawnRight, actionCenterX));
    let bestY = (this.floorMinY + this.floorMaxY) * 0.5;
    let bestMinDist = -1;

    const spanZ = Math.max(40, this.floorMaxY - this.floorMinY - 48);
    const spanRespawnX = Math.max(120, respawnRight - respawnLeft);
    for (let c = 0; c < 12; c++) {
      const cx = respawnLeft + Math.random() * spanRespawnX;
      const cy =
        this.floorMinY +
        24 +
        Math.random() * spanZ;

      let minDist = Infinity;
      for (const other of this.fighters) {
        if (other.slotIndex === f.slotIndex || other.isDead) continue;
        const d = Math.hypot(other.x - cx, (other.footY - cy) * 1.4);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestX = cx;
        bestY = cy;
      }
    }

    f.isDead = false;
    f.hp = f.maxHp;
    f.displayHp = f.maxHp;
    f.x = bestX;
    f.footY = Math.round(bestY);
    f.airOffsetY = 0;
    f.vx = 0;
    f.vz = 0;
    f.vy = 0;
    f.grounded = true;
    f.facing = bestX <= actionCenterX ? 1 : -1;
    f.action = 'IDLE';
    f.actionTimer = 0;
    f.actionDuration = 0;
    f.invulnTimer = INVULN_DURATION;
    f.lastAttackerIdx = null;
    f.lastAttackerTimer = 0;
    f.spinAngle = 0;
    f.scaleX = 1;
    f.scaleY = 1;
    f.caffeinePunchStep = 0;
    f.caffeineAuraPlayed = false;
    f.superArmor = false;
    f.armorFlashTimer = 0;
    f.alreadyHitIds.clear();
    f.lastSpecialHitTime.clear();

    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2;
      this.particles.push({
        x: f.x,
        y: f.footY - 70,
        vx: Math.cos(angle) * 150,
        vy: Math.sin(angle) * 90 - 40,
        size: 6,
        color: f.isHuman ? '#38bdf8' : '#fef08a',
        alpha: 0.9,
        life: 0,
        maxLife: 0.35,
        gravity: 160,
        shape: 'square',
      });
    }

    this.emitHud(true);
  }

  private finishMatch(): void {
    if (this.matchFinishedEmitted) return;
    this.matchFinishedEmitted = true;
    this.matchPhase = 'OVER';

    const standings: FfaLeaderboardEntry[] = [...this.fighters]
      .sort((a, b) => {
        if (b.kos !== a.kos) return b.kos - a.kos;
        if (a.deaths !== b.deaths) return a.deaths - b.deaths;
        return b.damageDealt - a.damageDealt;
      })
      .map((f) => ({
        slotIndex: f.slotIndex,
        slotId: f.slotId,
        label: f.label,
        fighterId: f.config.id,
        name: f.config.name,
        isHuman: f.isHuman,
        paletteVariant: f.paletteVariant,
        kos: f.kos,
        deaths: f.deaths,
        damageDealt: Math.round(f.damageDealt),
        portraitUrl: f.portraitUrl,
        victoryUrl: f.victoryUrl,
      }));

    const champ =
      (this.championIdx !== null &&
        standings.find((s) => s.slotIndex === this.championIdx)) ||
      standings[0];

    const mySlotId = this.online ? this.online.mySlotId : 1;
    const localEntry =
      standings.find((s) => s.slotId === mySlotId) ??
      standings.find((s) => s.isHuman);
    const localWon = Boolean(champ && champ.slotId === mySlotId);
    const grade: 'S' | 'A' | 'B' | 'C' = localWon
      ? (localEntry?.deaths ?? 0) <= 3
        ? 'S'
        : 'A'
      : (localEntry?.kos ?? 0) >= 8
        ? 'B'
        : 'C';

    const result: MatchResult = {
      mode: this.online ? 'FFA_ONLINE' : 'FFA_OFFLINE',
      stageId: this.stageId,
      winnerSlot: localWon ? 1 : 2,
      winnerFighterId: champ?.fighterId ?? this.p1FighterId,
      winnerAltPalette: (champ?.paletteVariant ?? 0) > 0,
      perfectWin: localWon && (localEntry?.deaths ?? 0) === 0,
      roundsP1: localEntry?.kos ?? 0,
      roundsP2: champ?.kos ?? 0,
      kwidDestroyed: false,
      kwidFinalStage: 0,
      kwidRemainingHpPct: 100,
      timeRemaining: Math.round(this.elapsedSeconds),
      p1Score: (localEntry?.kos ?? 0) * 1000 + (localEntry?.damageDealt ?? 0) * 10,
      p2Score: 0,
      p1FighterId: localEntry?.fighterId ?? this.p1FighterId,
      p2FighterId: null,
      grade,
      ffaPlayerCount: this.playerCount,
      ffaLocalSlotId: mySlotId,
      ffaStandings: standings,
    };

    if (this.online?.role === 'host') {
      this.broadcastHostState();
      this.online.net.broadcast({
        type: 'ffa_over',
        ranking: standings,
        winner: champ ?? null,
        stageId: this.stageId,
        playerCount: this.playerCount,
      });
    }

    this.onMatchFinish(result);
  }

  // =========================================================================
  // VFX UPDATES
  // =========================================================================

  private updateHitSparksRealTime(rawDt: number): void {
    if (this.vfxList.length === 0) return;
    let removed = false;
    for (const v of this.vfxList) {
      if (v.kind === 'HIT_SPARK') {
        v.age += rawDt;
        if (v.age >= v.duration) {
          removed = true;
          if (this.online?.role === 'guest') {
            if (this.expiredGuestSparkIds.size > 200) {
              this.expiredGuestSparkIds.clear();
            }
            this.expiredGuestSparkIds.add(v.id);
          }
        }
      }
    }
    if (removed) {
      this.vfxList = this.vfxList.filter(
        (v) => v.kind !== 'HIT_SPARK' || v.age < v.duration
      );
    }
  }

  private updateVfx(dt: number): void {
    const next: FfaVfx[] = [];
    const leftBound = this.getLeftBound();
    const rightBound = this.getRightBound();

    for (const v of this.vfxList) {
      if (v.kind === 'HIT_SPARK') {
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'PPT') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = this.fighters[v.ownerIdx];
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - v.width * 0.44,
            right: v.x + v.width * 0.44,
            top: v.y - v.height * 0.44,
            bottom: v.y + v.height * 0.44,
          };
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: v.damage,
            knockbackX: 190,
            knockbackY: 0,
            hitstop: 0.03,
            hitstun: 0.26,
            isHeavy: false,
            isSpecial: true,
            hitType: 'ppt',
          });
          if (hit !== 'none') {
            v.hitDone = true;
            this.spawnHitParticles(v.x, v.y, 'ppt', v.facing);
          }
        }
        const off =
          (v.facing === 1 && v.x > this.stageWorldWidth + 220) ||
          (v.facing === -1 && v.x < -220);
        if (!v.hitDone && !off && v.life > 0) next.push(v);
        continue;
      }

      if (v.kind === 'PIGEON') {
        v.life += dt;
        const owner = this.fighters[v.ownerIdx];
        if (!owner) continue;
        let target = this.fighters[v.targetIdx];
        if (!target || target.isDead) {
          target = this.getClosestLivingOpponent(owner, false) ?? target;
          if (target && !target.isDead) v.targetIdx = target.slotIndex;
        }
        const cx = target ? target.x : owner.x + owner.facing * 240;
        const cFootY = target ? target.footY : owner.footY;
        const cy = target ? target.footY + target.airOffsetY - 115 : owner.footY - 115;
        v.footY = cFootY;

        if (v.life < 0.38) {
          const t = Math.min(1, v.life / 0.38);
          const ease = 1 - Math.pow(1 - t, 3);
          const prevX = v.x;
          v.x = v.startX + (cx + Math.cos(v.orbitAngle) * v.orbitRadius - v.startX) * ease;
          v.y = v.startY + (cy + Math.sin(v.orbitAngle) * 55 - v.startY) * ease;
          v.facing = v.x >= prevX ? 1 : -1;
        } else if (v.life < v.maxLife - 0.35) {
          v.orbitAngle += dt * 9.5;
          const dive = Math.sin(v.life * 14 + v.phase * 10);
          const desiredX =
            cx + Math.cos(v.orbitAngle) * (v.orbitRadius * (0.45 + 0.55 * Math.abs(dive)));
          const desiredY = cy + Math.sin(v.orbitAngle * 1.4) * 72;
          v.facing = desiredX >= v.x ? 1 : -1;
          v.x += (desiredX - v.x) * Math.min(1, dt * 14);
          v.y += (desiredY - v.y) * Math.min(1, dt * 14);

          v.hitTimer -= dt;
          if (v.hitsRemaining > 0 && v.hitTimer <= 0) {
            v.hitsRemaining -= 1;
            const hitBox = {
              left: v.x - 58,
              right: v.x + 58,
              top: v.y - 58,
              bottom: v.y + 58,
            };
            const hit = this.applyBoxToAllEnemies(owner, v.footY, hitBox, {
              damage: 7,
              knockbackX: 75,
              knockbackY: -60,
              hitstop: 0.03,
              hitstun: 0.32,
              isHeavy: false,
              isSpecial: true,
              hitType: 'pigeon',
            });
            if (hit !== 'none') this.triggerShake(0.14, 7);
          }
        } else {
          v.x += v.facing * 680 * dt;
          v.y -= 520 * dt;
        }
        if (v.life < v.maxLife) next.push(v);
        continue;
      }

      if (v.kind === 'FIRE_PILLAR') {
        if (v.delay > 0) {
          v.delay -= dt;
          next.push(v);
          continue;
        }
        v.age += dt;
        if (!v.soundPlayed) {
          v.soundPlayed = true;
          this.triggerShake(0.24, 11);
        }
        if (Math.random() < 0.7) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * v.width * 0.7,
            y: v.footY - Math.random() * 140,
            vx: (Math.random() - 0.5) * 90,
            vy: -220 - Math.random() * 260,
            size: 5 + Math.random() * 6,
            color: Math.random() < 0.5 ? '#fde047' : '#f97316',
            alpha: 1,
            life: 0,
            maxLife: 0.45,
            gravity: -60,
            shape: 'square',
          });
        }
        const owner = this.fighters[v.ownerIdx];
        if (owner && v.hitsRemaining > 0) {
          v.hitTimer -= dt;
          if (v.hitTimer <= 0 && v.age < v.duration * 0.72) {
            v.hitTimer = v.hitInterval;
            v.hitsRemaining -= 1;
            const currentH = v.maxHeight * Math.min(1, v.age / 0.14);
            const box = {
              left: v.x - v.width * 0.48,
              right: v.x + v.width * 0.48,
              top: v.footY - currentH,
              bottom: v.footY + 6,
            };
            this.applyBoxToAllEnemies(owner, v.footY, box, {
              damage: 9,
              knockbackX: 140,
              knockbackY: -310,
              hitstop: 0.05,
              hitstun: 0.38,
              isHeavy: true,
              isSpecial: true,
              hitType: 'fire',
            });
          }
        }
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'RAT') {
        if (v.delay > 0) {
          v.delay -= dt;
          next.push(v);
          continue;
        }
        v.age += dt;
        if (!v.squeakPlayed) {
          v.squeakPlayed = true;
          this.playSfx('rat');
        }
        v.x += v.vx * dt;
        const owner = this.fighters[v.ownerIdx];
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - 44,
            right: v.x + 44,
            top: v.footY - 72,
            bottom: v.footY + 4,
          };
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: 5,
            knockbackX: 115,
            knockbackY: 0,
            hitstop: 0.025,
            hitstun: 0.25,
            isHeavy: false,
            isSpecial: true,
            hitType: 'rat',
          });
          if (hit !== 'none') {
            v.hitDone = true;
            this.playSfx('rat');
          }
        }
        const off =
          (v.facing === 1 && v.x > this.stageWorldWidth + 160) ||
          (v.facing === -1 && v.x < -160);
        if (!v.hitDone && !off && v.age < 2.4) next.push(v);
        continue;
      }

      if (v.kind === 'MIGUEL') {
        v.age += dt;
        v.hitCooldown = Math.max(0, v.hitCooldown - dt);
        const owner = this.fighters[v.ownerIdx];
        if (owner && !v.passedOwner) {
          const passed =
            (v.facing === 1 && v.x >= owner.x + 25) ||
            (v.facing === -1 && v.x <= owner.x - 25);
          if (passed) {
            v.passedOwner = true;
            if (owner.action === 'SPECIAL_2') {
              owner.action = 'IDLE';
              owner.actionTimer = 0;
            }
          }
        }

        if (v.mode === 'GROUND' && owner) {
          const airTarget = this.fighters.find(
            (cand) =>
              cand.slotIndex !== owner.slotIndex &&
              !cand.isDead &&
              Math.abs(cand.footY - v.footY) <= FFA_DEPTH_TOLERANCE &&
              cand.airOffsetY < -35 &&
              (cand.x - v.x) * v.facing > -60 &&
              Math.abs(cand.x - v.x) < 460
          );
          if (airTarget) {
            v.mode = 'ANTI_AIR';
            const aimX = airTarget.x + airTarget.vx * 0.1;
            const aimY = airTarget.footY + airTarget.airOffsetY - 105;
            const dx = aimX - v.x;
            const dy = aimY - (v.y - 45);
            const len = Math.max(1, Math.hypot(dx, dy));
            v.vx = (dx / len) * 1360;
            v.vy = Math.min(-340, (dy / len) * 1360);
            v.facing = v.vx >= 0 ? 1 : -1;
            this.playSfx('miguel');
          }
        }

        v.x += v.vx * dt;
        v.y += v.vy * dt;

        if (owner && v.hitsRemaining > 0 && v.hitCooldown <= 0) {
          const box =
            v.mode === 'ANTI_AIR'
              ? { left: v.x - 75, right: v.x + 75, top: v.y - 135, bottom: v.y + 15 }
              : { left: v.x - 72, right: v.x + 72, top: v.y - 120, bottom: v.y + 6 };
          const isFinal = v.hitsRemaining === 1;
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: 14,
            knockbackX: isFinal ? 470 : 180,
            knockbackY: isFinal ? -360 : -140,
            hitstop: isFinal ? 0.075 : 0.035,
            hitstun: 0.42,
            isHeavy: true,
            isSpecial: true,
            hitType: 'miguel',
          });
          if (hit !== 'none') {
            v.hitsRemaining -= 1;
            v.hitCooldown = 0.125;
            this.triggerShake(0.24, 11);
          }
        }

        const off =
          v.x > this.stageWorldWidth + 220 ||
          v.x < -220 ||
          v.y < -180 ||
          v.y > CANVAS_HEIGHT + 160;
        if (!off && v.age < v.maxLife) next.push(v);
        continue;
      }

      if (v.kind === 'WASHING_MACHINE') {
        v.age += dt;
        if (Math.random() < 0.5) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * 110,
            y: v.footY - 60 - Math.random() * 90,
            vx: v.facing * (70 + Math.random() * 140),
            vy: -90 - Math.random() * 130,
            size: 7 + Math.random() * 6,
            color: Math.random() < 0.5 ? '#e0f2fe' : '#38bdf8',
            alpha: 0.95,
            life: 0,
            maxLife: 0.48,
            gravity: 340,
            shape: 'bubble',
          });
        }
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'WHIRLPOOL') {
        v.age += dt;
        v.x = Math.max(leftBound + 40, Math.min(rightBound - 40, v.x + v.vx * dt));
        const owner = this.fighters[v.ownerIdx];

        if (Math.random() < 0.8) {
          const ang = Math.random() * Math.PI * 2;
          this.particles.push({
            x: v.x + Math.cos(ang) * (40 + Math.random() * 75),
            y: v.footY - 30 - Math.random() * 240,
            vx: Math.cos(ang) * 110 + (Math.random() - 0.5) * 60,
            vy: -130 - Math.random() * 180,
            size: 7 + Math.random() * 8,
            color: Math.random() < 0.55 ? '#ffffff' : '#7dd3fc',
            alpha: 0.95,
            life: 0,
            maxLife: 0.55,
            gravity: -40,
            shape: 'bubble',
          });
        }

        // Gentle suction pull on depth-matched enemies (never pulls/spins Super Armor or guarding!)
        if (owner && v.age < v.duration - 0.2) {
          for (const opp of this.fighters) {
            if (
              opp.slotIndex === owner.slotIndex ||
              opp.isDead ||
              this.hasSuperArmor(opp) ||
              opp.action === 'GUARD'
            ) {
              continue;
            }
            if (Math.abs(opp.footY - v.footY) > FFA_DEPTH_TOLERANCE) continue;
            const dx = v.x - opp.x;
            if (Math.abs(dx) < 320) {
              opp.x = Math.max(
                leftBound,
                Math.min(rightBound, opp.x + dx * Math.min(1, dt * 4.5))
              );
              if (Math.abs(dx) < 140 && v.hitsLanded > 0) {
                opp.spinAngle += dt * 16;
              }
            }
          }
        }

        if (owner && v.hitsLanded < v.maxHits && v.age < v.duration - 0.16) {
          v.hitTimer -= dt;
          if (v.hitTimer <= 0) {
            const box = {
              left: v.x - 135,
              right: v.x + 135,
              top: v.footY - 315,
              bottom: v.footY + 12,
            };
            const isFinal = v.hitsLanded === v.maxHits - 1;
            const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
              damage: isFinal ? 12 : 6,
              knockbackX: isFinal ? 580 : 20,
              knockbackY: isFinal ? -420 : -110,
              hitstop: isFinal ? 0.08 : 0.025,
              hitstun: isFinal ? 0.5 : 0.34,
              isHeavy: isFinal,
              isSpecial: true,
              hitType: 'whirlpool',
            });
            if (hit !== 'none') {
              v.hitsLanded += 1;
              v.hitTimer = 0.2;
              this.triggerShake(isFinal ? 0.28 : 0.1, isFinal ? 12 : 5);
            } else {
              v.hitTimer = 0.06;
            }
          }
        }

        if (v.age < v.duration) {
          next.push(v);
        } else {
          for (const f of this.fighters) {
            if (Math.abs(f.spinAngle) > 0.01) f.spinAngle = 0;
          }
        }
        continue;
      }

      if (v.kind === 'STAMP_MARK') {
        v.age += dt;
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'CCTV_CAM') {
        v.age += dt;
        const owner = this.fighters[v.ownerIdx];
        if (owner && !v.fired) {
          let target = this.fighters[v.targetIdx];
          if (!target || target.isDead) {
            target = this.getClosestLivingOpponent(owner, false) ?? target;
            if (target && !target.isDead) v.targetIdx = target.slotIndex;
          }
          if (target) {
            v.targetX = target.x;
            v.targetY = target.footY + target.airOffsetY - 115;
            v.footY = target.footY;
          }
          if (v.mount === 'top') {
            v.facing = v.targetX >= v.x ? 1 : -1;
          }

          if (v.age >= v.aimDuration) {
            v.fired = true;
            const lensX = v.x + v.facing * 32;
            const lensY = v.y + (v.mount === 'top' ? 28 : 12);
            const dx = v.targetX - lensX;
            const dy = v.targetY - lensY;
            const len = Math.max(1, Math.hypot(dx, dy));
            const speed = 1360;
            this.vfxList.push({
              id: this.nextVfxId++,
              kind: 'LASER_SHOT',
              ownerIdx: v.ownerIdx,
              x: lensX,
              footY: v.footY,
              y: lensY,
              vx: (dx / len) * speed,
              vy: (dy / len) * speed,
              angle: Math.atan2(dy, dx),
              hitDone: false,
              life: 1.4,
            });
            this.playSfx('laser');
            this.triggerShake(0.1, 4);
          }
        }
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'LASER_SHOT') {
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.life -= dt;
        const owner = this.fighters[v.ownerIdx];
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - 36,
            right: v.x + 36,
            top: v.y - 36,
            bottom: v.y + 36,
          };
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: 7,
            knockbackX: 165,
            knockbackY: -60,
            hitstop: 0.03,
            hitstun: 0.27,
            isHeavy: false,
            isSpecial: true,
            hitType: 'laser',
          });
          if (hit !== 'none') v.hitDone = true;
        }
        const off =
          v.x < -140 ||
          v.x > this.stageWorldWidth + 140 ||
          v.y < -140 ||
          v.y > CANVAS_HEIGHT + 140;
        if (!v.hitDone && !off && v.life > 0) next.push(v);
        continue;
      }

      if (v.kind === 'CARAMELO') {
        v.age += dt;
        v.hitCooldown = Math.max(0, v.hitCooldown - dt);
        const owner = this.fighters[v.ownerIdx];
        if (v.phase === 'APPROACH' && owner) {
          const reached =
            (v.facing === 1 && v.x >= owner.x + 52) ||
            (v.facing === -1 && v.x <= owner.x - 52);
          if (reached) {
            v.phase = 'BELT_CHARGE';
            v.vx = v.facing * 1280;
            this.playSfx('caramelo');
            this.triggerShake(0.24, 9);
            if (owner.action === 'SPECIAL_2') {
              owner.action = 'IDLE';
              owner.actionTimer = 0;
            }
          }
        }
        v.x += v.vx * dt;
        if (
          v.phase === 'BELT_CHARGE' &&
          owner &&
          v.hitsRemaining > 0 &&
          v.hitCooldown <= 0
        ) {
          const box = {
            left: v.x - 108,
            right: v.x + 108,
            top: v.footY - 230,
            bottom: v.footY + 6,
          };
          const isFinal = v.hitsRemaining === 1;
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: 15,
            knockbackX: isFinal ? 580 : 210,
            knockbackY: isFinal ? -360 : -150,
            hitstop: isFinal ? 0.08 : 0.04,
            hitstun: 0.48,
            isHeavy: true,
            isSpecial: true,
            hitType: 'caramelo',
          });
          if (hit !== 'none') {
            v.hitsRemaining -= 1;
            v.hitCooldown = 0.125;
            this.triggerShake(0.3, 13);
          }
        }
        const off =
          (v.facing === 1 && v.x > this.stageWorldWidth + 240) ||
          (v.facing === -1 && v.x < -240);
        if (!off && v.age < v.maxLife) next.push(v);
        continue;
      }

      if (v.kind === 'SONIC_WAVE') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = this.fighters[v.ownerIdx];
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - v.width * 0.44,
            right: v.x + v.width * 0.44,
            top: v.y - v.height * 0.44,
            bottom: v.y + v.height * 0.44,
          };
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: v.damage,
            knockbackX: 340,
            knockbackY: -120,
            hitstop: 0.055,
            hitstun: 0.34,
            isHeavy: true,
            isSpecial: true,
            hitType: 'toFraco',
          });
          if (hit !== 'none') {
            v.hitDone = true;
            this.triggerShake(0.2, 8);
          }
        }
        const off =
          (v.facing === 1 && v.x > this.stageWorldWidth + 180) ||
          (v.facing === -1 && v.x < -180);
        if (!v.hitDone && !off && v.life > 0) next.push(v);
        continue;
      }

      if (v.kind === 'WIND_CONE') {
        v.age += dt;
        const owner = this.fighters[v.ownerIdx];
        if (
          owner &&
          owner.action === 'SPECIAL_2' &&
          owner.config.id === 'angolek'
        ) {
          v.facing = owner.diveDir;
          v.footY = owner.footY;
          v.x = owner.x + owner.diveDir * 76;
          v.y = owner.footY + owner.airOffsetY - 64;
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'FEATHER_BURST') {
        v.age += dt;
        v.rotation += v.vRot * dt;
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'SUPER_RING') {
        v.age += dt;
        const owner = this.fighters[v.ownerIdx];
        if (owner) {
          v.x = owner.x;
          v.footY = owner.footY;
          v.y = owner.footY + owner.airOffsetY - 108;
        }
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'EVICTION_WAVE') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = this.fighters[v.ownerIdx];
        if (Math.random() < 0.45) {
          this.particles.push({
            x: v.x - v.facing * 26 + (Math.random() - 0.5) * 18,
            y: v.y + (Math.random() - 0.5) * 56,
            vx: -v.facing * (70 + Math.random() * 110),
            vy: -30 + (Math.random() - 0.5) * 80,
            size: 5 + Math.random() * 4,
            color: Math.random() < 0.65 ? '#fef3c7' : '#ef4444',
            alpha: 0.9,
            life: 0,
            maxLife: 0.24,
            gravity: 160,
            shape: 'square',
          });
        }
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - v.width * 0.44,
            right: v.x + v.width * 0.44,
            top: v.y - v.height * 0.44,
            bottom: v.y + v.height * 0.44,
          };
          const hit = this.applyBoxToAllEnemies(owner, v.footY, box, {
            damage: v.damage,
            knockbackX: 640,
            knockbackY: -220,
            hitstop: 0.085,
            hitstun: 0.44,
            isHeavy: true,
            isSpecial: true,
            hitType: 'eviction',
          });
          if (hit !== 'none') {
            v.hitDone = true;
            this.triggerShake(0.24, 10);
          }
        }
        const off =
          (v.facing === 1 && v.x > this.stageWorldWidth + 180) ||
          (v.facing === -1 && v.x < -180);
        if (!v.hitDone && !off && v.life > 0) next.push(v);
        continue;
      }

      if (v.kind === 'HABITESE') {
        v.age += dt;
        const owner = this.fighters[v.ownerIdx];
        const BLUEPRINT_END = 0.32;
        const HOUSE_END = 0.87;
        const TOTAL_END = 1.22;

        if (v.age < BLUEPRINT_END) {
          v.phase = 'BLUEPRINT';
          if (owner) {
            for (const f of this.fighters) {
              if (
                f.slotIndex === owner.slotIndex ||
                f.isDead ||
                f.hp <= 0 ||
                f.invulnTimer > 0 ||
                this.hasSuperArmor(f)
              ) {
                continue;
              }
              if (
                Math.abs(f.footY - v.footY) <= FFA_DEPTH_TOLERANCE + 16 &&
                Math.abs(f.x - v.x) <= 95
              ) {
                f.x += (v.x - f.x) * Math.min(1, dt * 11);
                f.footY += (v.footY - f.footY) * Math.min(1, dt * 11);
                f.vx *= 0.25;
                f.vz *= 0.25;
              }
            }
          }
        } else if (v.age < HOUSE_END) {
          v.phase = 'HOUSE';
          if (!v.buildSoundPlayed) {
            v.buildSoundPlayed = true;
            this.playSfx('habiteseBuild');
            this.triggerShake(0.22, 6);
          }
          if (owner) {
            // Pull & keep nearby targets trapped inside the shaking brick house (never traps Super Armor!)
            for (const f of this.fighters) {
              if (
                f.slotIndex === owner.slotIndex ||
                f.isDead ||
                f.hp <= 0 ||
                f.invulnTimer > 0 ||
                this.hasSuperArmor(f)
              ) {
                continue;
              }
              if (
                Math.abs(f.footY - v.footY) <= FFA_DEPTH_TOLERANCE + 18 &&
                Math.abs(f.x - v.x) <= 105
              ) {
                f.x += (v.x - f.x) * Math.min(1, dt * 16);
                f.footY += (v.footY - f.footY) * Math.min(1, dt * 16);
                f.vx = 0;
                f.vz = 0;
                if (!f.grounded && f.airOffsetY < 0) {
                  f.airOffsetY = Math.min(0, f.airOffsetY + 460 * dt);
                  if (f.airOffsetY >= 0) {
                    f.airOffsetY = 0;
                    f.grounded = true;
                    f.vy = 0;
                  }
                }
              }
            }

            v.houseHitTimer -= dt;
            if (v.houseHitsLanded < 4 && v.houseHitTimer <= 0) {
              const box = {
                left: v.x - 102,
                right: v.x + 102,
                top: v.footY - 210,
                bottom: v.footY + 12,
              };
              this.applyBoxToAllEnemies(owner, v.footY, box, {
                damage: 6,
                knockbackX: 18,
                knockbackY: 0,
                hitstop: 0.02,
                hitstun: 0.24,
                isHeavy: false,
                isSpecial: true,
                hitType: 'habitese',
              });
              v.houseHitsLanded += 1;
              v.houseHitTimer = 0.13;
              this.triggerShake(0.09, 5);
            }
          }
        } else {
          v.phase = 'EXPLOSION';
          if (!v.explodeSoundPlayed) {
            v.explodeSoundPlayed = true;
            this.playSfx('habiteseExplode');
            this.triggerShake(0.32, 13);
            this.screenFlashColor = '#fde68a';
            this.screenFlashAlpha = 0.32;
            const brickColors = ['#c2410c', '#ea580c', '#9a3412', '#f59e0b', '#e7e5e4'];
            for (let i = 0; i < 18; i++) {
              const ang = (i / 18) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
              const spd = 210 + Math.random() * 340;
              this.particles.push({
                x: v.x + (Math.random() - 0.5) * 40,
                y: v.footY - 82 + (Math.random() - 0.5) * 54,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 170,
                size: 6 + Math.random() * 6,
                color: brickColors[i % brickColors.length],
                alpha: 1,
                life: 0,
                maxLife: 0.44 + Math.random() * 0.22,
                gravity: 960,
                shape: 'square',
              });
            }
          }
          if (!v.explosionHitDone && owner) {
            v.explosionHitDone = true;
            const box = {
              left: v.x - 125,
              right: v.x + 125,
              top: v.footY - 230,
              bottom: v.footY + 14,
            };
            this.applyBoxToAllEnemies(owner, v.footY, box, {
              damage: 15,
              knockbackX: 590,
              knockbackY: -395,
              hitstop: 0.08,
              hitstun: 0.52,
              isHeavy: true,
              isSpecial: true,
              hitType: 'habitese',
            });
          }
        }

        if (v.age < TOTAL_END) next.push(v);
        continue;
      }

      if (v.kind === 'CODE_SOLO') {
        v.x += v.vx * dt;
        v.life -= dt;
        for (const [k, cd] of v.hitCooldowns.entries()) {
          if (cd <= dt) v.hitCooldowns.delete(k);
          else v.hitCooldowns.set(k, cd - dt);
        }
        const owner = this.fighters[v.ownerIdx];

        if (Math.random() < 0.5) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * v.width * 0.85,
            y: v.y + (Math.random() - 0.5) * v.height * 0.7,
            vx: -v.facing * (70 + Math.random() * 110),
            vy: (Math.random() - 0.5) * 70,
            size: 4 + Math.random() * 4,
            color: Math.random() < 0.55 ? '#22d3ee' : '#fde047',
            alpha: 0.9,
            life: 0,
            maxLife: 0.24,
            gravity: 40,
            shape: 'square',
          });
        }

        // Pierces through every enemy in depth lane, up to 4 rapid hits (~110ms apart) per enemy!
        if (owner) {
          const box = {
            left: v.x - v.width * 0.46,
            right: v.x + v.width * 0.46,
            top: v.y - v.height * 0.55,
            bottom: v.y + v.height * 0.55,
          };
          for (const defender of this.fighters) {
            if (defender.slotIndex === owner.slotIndex) continue;
            if (defender.isDead || defender.hp <= 0 || defender.invulnTimer > 0) continue;
            if (Math.abs(v.footY - defender.footY) > FFA_DEPTH_TOLERANCE) continue;

            const hitsSoFar = v.hitCounts.get(defender.slotIndex) ?? 0;
            if (hitsSoFar >= v.maxHitsPerTarget) continue;
            if ((v.hitCooldowns.get(defender.slotIndex) ?? 0) > 0) continue;

            const scaleFactor = 1 + (defender.config.scale - 1) * 0.45;
            const defHeight = Math.round(220 * scaleFactor);
            const defHalfW = Math.round(48 * Math.sqrt(scaleFactor));
            const defScreenY = defender.footY + defender.airOffsetY;
            const defBox = {
              left: defender.x - defHalfW,
              right: defender.x + defHalfW,
              top: defScreenY - defHeight,
              bottom: defScreenY,
            };
            if (!this.boxesOverlap(box, defBox)) continue;

            const isFinalHit = hitsSoFar >= v.maxHitsPerTarget - 1;
            const sparkX =
              (Math.max(box.left, defBox.left) + Math.min(box.right, defBox.right)) * 0.5;
            const sparkY =
              (Math.max(box.top, defBox.top) + Math.min(box.bottom, defBox.bottom)) * 0.5;
            this.applyHitToFighter(
              owner,
              defender,
              {
                damage: v.damage,
                knockbackX: isFinalHit ? 310 : 72,
                knockbackY: isFinalHit ? -140 : 0,
                hitstop: isFinalHit ? 0.05 : 0.02,
                hitstun: isFinalHit ? 0.36 : 0.24,
                isHeavy: isFinalHit,
                isSpecial: true,
                hitType: 'codeSolo',
              },
              sparkX,
              sparkY
            );
            v.hitCounts.set(defender.slotIndex, hitsSoFar + 1);
            v.hitCooldowns.set(defender.slotIndex, 0.11);
            this.triggerShake(isFinalHit ? 0.15 : 0.07, isFinalHit ? 6 : 3);
          }
        }

        const off =
          (v.facing === 1 && v.x - v.width * 0.5 > this.stageWorldWidth + 180) ||
          (v.facing === -1 && v.x + v.width * 0.5 < -180);
        if (!off && v.life > 0) next.push(v);
        continue;
      }

      if (v.kind === 'CAFFEINE_CAP') {
        v.age += dt;
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.vy += 520 * dt;
        v.rotation += v.vRot * dt;
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'CAFFEINE_AURA') {
        v.age += dt;
        const owner = this.fighters[v.ownerIdx];
        if (owner) {
          v.x = owner.x;
          v.footY = owner.footY;
          v.y = owner.footY + owner.airOffsetY + 6;
        }
        const stillActive =
          owner &&
          !owner.isDead &&
          owner.action === 'SPECIAL_2' &&
          owner.config.id === 'miguel' &&
          v.age < v.duration;
        if (stillActive) next.push(v);
        continue;
      }

      if (v.kind === 'CAFFEINE_TRAIL') {
        v.age += dt;
        if (v.age < v.duration) next.push(v);
      }
    }

    this.vfxList = next;
  }

  private spawnHitParticles(
    x: number,
    y: number,
    hitType: string,
    dir: number
  ): void {
    const count =
      hitType === 'heavy' ||
      hitType === 'fire' ||
      hitType === 'stamp' ||
      hitType === 'caramelo' ||
      hitType === 'miguel' ||
      hitType === 'toFraco' ||
      hitType === 'vooRasante' ||
      hitType === 'eviction' ||
      hitType === 'habitese' ||
      hitType === 'caffeinePunch'
        ? 12
        : 7;
    const colors =
      hitType === 'fire'
        ? ['#fde047', '#f97316', '#ef4444']
        : hitType === 'ppt'
          ? ['#38bdf8', '#f97316', '#ffffff']
          : hitType === 'pigeon'
            ? ['#ffffff', '#cbd5e1', '#94a3b8']
            : hitType === 'whirlpool'
              ? ['#ffffff', '#7dd3fc', '#38bdf8']
              : hitType === 'eviction'
                ? ['#fef3c7', '#ef4444', '#ffffff']
                : hitType === 'habitese'
                  ? ['#ea580c', '#c2410c', '#fde68a']
                  : hitType === 'codeSolo'
                    ? ['#22d3ee', '#fde047', '#ffffff']
                    : hitType === 'superArmor'
                      ? ['#ffffff', '#fef08a', '#f59e0b']
                      : hitType === 'caffeinePunch'
                      ? ['#facc15', '#fef08a', '#f97316']
                      : ['#fef08a', '#fb923c', '#ffffff'];

    for (let i = 0; i < count; i++) {
      this.particles.push({
        x,
        y,
        vx: dir * (120 + Math.random() * 260) + (Math.random() - 0.5) * 160,
        vy: -140 - Math.random() * 200,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        alpha: 1,
        life: 0,
        maxLife: 0.34 + Math.random() * 0.22,
        gravity: hitType === 'whirlpool' ? 200 : 720,
        shape:
          hitType === 'pigeon' || hitType === 'vooRasante'
            ? 'feather'
            : hitType === 'whirlpool'
              ? 'bubble'
              : 'square',
      });
    }
  }

  private updateParticles(dt: number): void {
    const alive: Particle[] = [];
    for (const p of this.particles) {
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = 1 - p.life / p.maxLife;
      alive.push(p);
    }
    this.particles = alive;
  }

  private updatePopups(dt: number): void {
    const next: FloatingKoPopup[] = [];
    for (const pop of this.koPopups) {
      pop.age += dt;
      pop.y -= 52 * dt;
      if (pop.age < pop.duration) next.push(pop);
    }
    this.koPopups = next;
  }

  private updateAmbientMotes(dt: number): void {
    for (const m of this.ambientMotes) {
      m.phase += dt * 2.4;
      if (m.kind === 'leaf') {
        m.x += m.vx * dt;
        m.y += (m.vy + Math.sin(m.phase) * 18) * dt;
        if (m.x > CANVAS_WIDTH + 24 || m.y > this.floorMaxY) {
          m.x = -20 - Math.random() * 140;
          m.y = 40 + Math.random() * 340;
        }
      } else if (m.kind === 'firefly') {
        m.x += (m.vx + Math.cos(m.phase * 0.8) * 14) * dt;
        m.y += (m.vy + Math.sin(m.phase * 1.1) * 12) * dt;
        if (m.x < 40) m.x = CANVAS_WIDTH - 40;
        if (m.x > CANVAS_WIDTH - 40) m.x = 40;
        if (m.y < 140) m.y = 540;
        if (m.y > 590) m.y = 180;
      } else if (this.stageId === 'quinto') {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        const maxX = Math.max(CANVAS_WIDTH, this.stageWorldWidth) - 40;
        if (m.x < 40) m.x = maxX;
        if (m.x > maxX) m.x = 40;
        if (m.y < 95) m.y = 550;
        if (m.y > 580) m.y = 110;
      } else if (m.kind === 'cold') {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (m.x > 600 || m.y > 620) {
          m.x = Math.random() * 240;
          m.y = 140 + Math.random() * 180;
        }
      } else {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (
          this.stageId === 'estacionamento' ||
          this.stageId === 'colaboration'
        ) {
          if (m.y < 80 || m.x < 10 || m.x > CANVAS_WIDTH - 10) {
            m.x = 60 + Math.random() * (CANVAS_WIDTH - 120);
            m.y = 480 + Math.random() * 140;
          }
        } else if (m.y < 100 || m.x < 700 || m.x > CANVAS_WIDTH) {
          m.x = 880 + Math.random() * 380;
          m.y = 480 + Math.random() * 140;
        }
      }
    }
  }

  // =========================================================================
  // Y-SORTED 2.5D PIXEL-ART RENDERER
  // =========================================================================

  private getSpriteCellIndex(f: FfaFighter): number {
    switch (f.action) {
      case 'IDLE':
        return 0;
      case 'WALK_FWD':
      case 'WALK_BACK':
        return Math.floor(f.walkAnimTime * 8) % 2 === 0 ? 1 : 2;
      case 'JUMP':
        return 3;
      case 'PUNCH':
        return 5;
      case 'KICK':
        return 6;
      case 'HEAVY':
        return 7;
      case 'SPECIAL_1':
        return 8;
      case 'SPECIAL_2':
        if (f.config.id === 'miguel') {
          if (f.actionTimer < 0.42) return 9;
          const stepIdx = Math.min(3, Math.floor((f.actionTimer - 0.42) / 0.1875));
          return stepIdx % 2 === 0 ? 7 : 5;
        }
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

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.imageSmoothingEnabled = false;

    const camX = Math.round(this.cameraX);

    ctx.save();
    if (this.shakeTimer > 0) {
      const mag = this.shakeIntensity * Math.min(1, this.shakeTimer * 4);
      ctx.translate(
        Math.round((Math.random() - 0.5) * 2 * mag),
        Math.round((Math.random() - 0.5) * 2 * mag)
      );
    }
    if (camX !== 0) ctx.translate(-camX, 0);

    // 1. Arena Background
    const bg = this.assets.arenas[this.stageId] ?? this.assets.arenas.escritorio;
    ctx.drawImage(bg, 0, 0, this.stageWorldWidth, CANVAS_HEIGHT);

    // Atmospheric motes
    for (const m of this.ambientMotes) {
      if (m.kind === 'leaf') {
        ctx.save();
        ctx.globalAlpha = m.alpha;
        ctx.fillStyle = m.color ?? '#4ade80';
        ctx.fillRect(Math.round(m.x), Math.round(m.y), Math.round(m.size), 3);
        ctx.restore();
      } else if (m.kind === 'firefly') {
        const pulse = 0.25 + (Math.sin(m.phase * 1.6) * 0.5 + 0.5) * 0.75;
        ctx.save();
        ctx.globalAlpha = m.alpha * pulse;
        ctx.fillStyle = '#fefce8';
        ctx.fillRect(Math.round(m.x), Math.round(m.y), Math.round(m.size), Math.round(m.size));
        ctx.restore();
      } else {
        ctx.fillStyle =
          m.kind === 'cold'
            ? `rgba(186, 230, 253, ${m.alpha.toFixed(2)})`
            : `rgba(254, 240, 138, ${m.alpha.toFixed(2)})`;
        ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size, m.size);
      }
    }

    // 2. Back PPT slides
    for (const v of this.vfxList) {
      if (v.kind === 'PPT' && v.layer === 'back') this.drawVfxItem(v);
    }

    // 3. Ground Shadows for all visible fighters (anchored strictly at footY)
    for (const f of this.fighters) {
      if (f.isDead && f.respawnTimer < RESPAWN_DELAY - 1.2) continue;
      this.renderFighterShadow(f);
    }

    // 4. Strict Y-Sorted Pass (Fighters + Grounded/Depth VFX sorted ascending by footY)
    const drawQueue: Array<{
      sortY: number;
      priority: number;
      draw: () => void;
    }> = [];

    for (const f of this.fighters) {
      if (f.isDead && f.respawnTimer < RESPAWN_DELAY - 1.2) continue;
      drawQueue.push({
        sortY: f.footY,
        priority: f.isHuman ? 2 : 1,
        draw: () => this.renderFighter(f),
      });
    }

    for (const v of this.vfxList) {
      if (v.kind === 'PPT' && v.layer === 'back') continue;
      if (v.kind === 'HABITESE') {
        const sortY =
          v.phase === 'BLUEPRINT'
            ? v.footY - 2
            : v.phase === 'HOUSE'
              ? v.footY + 3
              : 9500;
        drawQueue.push({
          sortY,
          priority: v.phase === 'BLUEPRINT' ? 0 : 3,
          draw: () => this.drawVfxItem(v),
        });
        continue;
      }
      if (v.kind === 'CAFFEINE_AURA') {
        // Drawn strictly behind Miguel at his footY
        drawQueue.push({
          sortY: v.footY - 0.5,
          priority: 0,
          draw: () => this.drawVfxItem(v),
        });
        continue;
      }
      const isOverlayVfx =
        v.kind === 'HIT_SPARK' ||
        v.kind === 'CCTV_CAM' ||
        v.kind === 'LASER_SHOT' ||
        v.kind === 'PIGEON' ||
        v.kind === 'FEATHER_BURST' ||
        v.kind === 'STAMP_MARK' ||
        v.kind === 'CAFFEINE_CAP' ||
        v.kind === 'CAFFEINE_TRAIL';
      drawQueue.push({
        sortY: isOverlayVfx ? 9500 : v.footY + 1,
        priority: 3,
        draw: () => this.drawVfxItem(v),
      });
    }

    drawQueue.sort((a, b) =>
      a.sortY !== b.sortY ? a.sortY - b.sortY : a.priority - b.priority
    );
    for (const item of drawQueue) {
      item.draw();
    }

    // 5. Particles
    this.renderParticles();

    // 6. Thin 3px Overhead HP Bars & Human Indicator (in world coords, above sprites)
    for (const f of this.fighters) {
      if (f.isDead || f.hp <= 0) continue;
      this.renderOverheadBar(f);
    }

    // 7. Floating "+1 K.O.!" popups
    for (const pop of this.koPopups) {
      const alpha = Math.max(0, 1 - pop.age / pop.duration);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 16px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000000';
      ctx.fillText(pop.text, Math.round(pop.x) + 2, Math.round(pop.y) + 2);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
      ctx.restore();
    }

    // 8. Screen flash
    if (this.screenFlashAlpha > 0) {
      ctx.fillStyle = this.screenFlashColor;
      ctx.globalAlpha = this.screenFlashAlpha * 0.55;
      ctx.fillRect(camX, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // 9. Screen-space discreet pixel directional arrows for off-screen opponents on wide arenas
    if (this.stageWorldWidth > CANVAS_WIDTH && this.matchPhase !== 'OVER') {
      this.renderOffscreenIndicators(camX);
    }
  }

  private renderOffscreenIndicators(camX: number): void {
    const local = this.getLocalFighter();
    let leftCount = 0;
    let rightCount = 0;

    for (const f of this.fighters) {
      if (f.isDead || f.hp <= 0) continue;
      if (local && f.slotIndex === local.slotIndex) continue;
      if (f.x < camX - 24) {
        leftCount += 1;
      } else if (f.x > camX + CANVAS_WIDTH + 24) {
        rightCount += 1;
      }
    }

    if (leftCount === 0 && rightCount === 0) return;

    const ctx = this.ctx;
    const now = performance.now();
    const bob = Math.round(Math.sin(now * 0.009) * 3);
    const pulseBright = Math.floor(now / 260) % 2 === 0;
    const cy = 356; // Safely below 92x92 top corner buttons and above bottom HUD/controls

    const drawEdgeBadge = (side: 'left' | 'right', count: number) => {
      const boxW = count > 1 ? 52 : 34;
      const boxH = 30;
      const bx =
        side === 'left'
          ? 12 + Math.min(0, bob)
          : CANVAS_WIDTH - 12 - boxW + Math.max(0, bob);
      const by = cy - Math.floor(boxH / 2);

      ctx.save();
      ctx.globalAlpha = 0.86;
      // Crisp 2px pixel shadow & dark arcade frame
      ctx.fillStyle = '#000000';
      ctx.fillRect(bx + 2, by + 2, boxW, boxH);
      ctx.fillStyle = '#090d1c';
      ctx.fillRect(bx, by, boxW, boxH);

      // Amber pixel border
      ctx.fillStyle = pulseBright ? '#facc15' : '#f59e0b';
      ctx.fillRect(bx, by, boxW, 2);
      ctx.fillRect(bx, by + boxH - 2, boxW, 2);
      ctx.fillRect(bx, by, 2, boxH);
      ctx.fillRect(bx + boxW - 2, by, 2, boxH);

      // Crisp pixel-art chevron arrow (◄ or ►)
      const arrowColor = pulseBright ? '#fef08a' : '#facc15';
      const arrowY = cy;
      ctx.fillStyle = arrowColor;
      if (side === 'left') {
        const tipX = bx + 8;
        for (let step = 0; step < 6; step++) {
          ctx.fillRect(tipX + step * 2, arrowY - step - 1, 2, (step + 1) * 2);
        }
        if (count > 1) {
          ctx.font = 'bold 11px "Press Start 2P", monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(String(count), bx + 26, cy + 1);
        }
      } else {
        const tipX = bx + boxW - 10;
        for (let step = 0; step < 6; step++) {
          ctx.fillRect(tipX - step * 2, arrowY - step - 1, 2, (step + 1) * 2);
        }
        if (count > 1) {
          ctx.font = 'bold 11px "Press Start 2P", monospace';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(String(count), bx + boxW - 24, cy + 1);
        }
      }
      ctx.restore();
    };

    if (leftCount > 0) drawEdgeBadge('left', leftCount);
    if (rightCount > 0) drawEdgeBadge('right', rightCount);
  }

  private renderFighterShadow(f: FfaFighter): void {
    const ctx = this.ctx;
    const heightAboveGround = Math.max(0, -f.airOffsetY);
    const factor = Math.max(0.4, 1 - heightAboveGround / 360);
    const isKoGrounded = f.action === 'KO' && f.grounded;
    const stanceScale = Math.sqrt(f.config.scale);
    const rx = (isKoGrounded ? 102 : 56) * stanceScale * factor;
    const ry = (isKoGrounded ? 14 : 12) * factor;
    const alpha = Math.max(0.18, 0.5 * factor);

    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(Math.round(f.x), Math.round(f.footY), rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private renderFighter(f: FfaFighter): void {
    const ctx = this.ctx;
    const baseSprites = this.assets.fighters[f.config.id];
    const cellIdx =
      this.online?.role === 'guest' && f.remoteCellIndex !== null
        ? f.remoteCellIndex
        : this.getSpriteCellIndex(f);
    const cell = f.cells[cellIdx] ?? f.cells[0];
    if (!cell) return;

    const breathScaleY =
      f.grounded && f.action === 'IDLE'
        ? 1 + (Math.sin(performance.now() * 0.006 + f.slotIndex) * 0.5 + 0.5) * 0.015
        : 1;

    // Strictly fixed 1x arcade sprite scale regardless of depth Y!
    const spriteScale =
      f.paletteVariant === 1 ? baseSprites.p2AltScale : baseSprites.scale;
    const drawW = Math.round(cell.width * spriteScale * f.scaleX);
    const drawH = Math.round(cell.height * spriteScale * f.scaleY * breathScaleY);
    const drawBaseX = Math.round(f.x);
    const drawBaseY = Math.round(f.footY + f.airOffsetY + 4);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    if (f.invulnTimer > 0) {
      ctx.globalAlpha = Math.floor(f.invulnTimer * 18) % 2 === 0 ? 0.32 : 0.92;
    }

    ctx.translate(drawBaseX, drawBaseY);
    ctx.scale(f.facing, 1);

    if (f.hitFlashTimer > 0 && Math.floor(f.hitFlashTimer * 40) % 2 === 0) {
      ctx.filter = 'brightness(2.2) contrast(1.1)';
    }

    const drawCellSprite = (source: HTMLCanvasElement) => {
      if (Math.abs(f.spinAngle) > 0.01) {
        ctx.save();
        ctx.translate(0, Math.round(-drawH * 0.5));
        ctx.rotate(f.spinAngle);
        ctx.drawImage(source, Math.round(-drawW / 2), Math.round(-drawH / 2), drawW, drawH);
        ctx.restore();
      } else {
        ctx.drawImage(source, Math.round(-drawW / 2), -drawH, drawW, drawH);
      }
    };

    drawCellSprite(cell.canvas);
    ctx.filter = 'none';

    // Super Armor hit flash (~105ms bright golden-white pixel-exact overlay — works on desktop & iOS Safari!)
    if (f.armorFlashTimer > 0 && f.action !== 'KO' && f.hp > 0) {
      if (!this.armorTintCanvas) {
        this.armorTintCanvas = document.createElement('canvas');
      }
      const tc = this.armorTintCanvas;
      if (tc.width !== cell.width || tc.height !== cell.height) {
        tc.width = cell.width;
        tc.height = cell.height;
      }
      const tCtx = tc.getContext('2d');
      if (tCtx) {
        tCtx.imageSmoothingEnabled = false;
        tCtx.globalCompositeOperation = 'source-over';
        tCtx.clearRect(0, 0, tc.width, tc.height);
        tCtx.drawImage(cell.canvas, 0, 0);
        tCtx.globalCompositeOperation = 'source-atop';
        tCtx.fillStyle =
          Math.floor(f.armorFlashTimer * 55) % 2 === 0 ? '#ffffff' : '#fde047';
        tCtx.fillRect(0, 0, tc.width, tc.height);
        tCtx.globalCompositeOperation = 'source-over';

        const armorAlpha = 0.78 * Math.min(1, f.armorFlashTimer / 0.105);
        ctx.save();
        ctx.globalAlpha = armorAlpha;
        drawCellSprite(tc);
        ctx.restore();
      }
    }

    if (f.action === 'GUARD') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(28, -drawH * 0.55, 56, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
    }

    ctx.restore();
  }

  private hasSuperArmor(f: FfaFighter): boolean {
    return f.action === 'SPECIAL_2' && f.hp > 0 && !f.isDead;
  }

  private renderOverheadBar(f: FfaFighter): void {
    const ctx = this.ctx;
    const baseSprites = this.assets.fighters[f.config.id];
    const cellIdx =
      this.online?.role === 'guest' && f.remoteCellIndex !== null
        ? f.remoteCellIndex
        : this.getSpriteCellIndex(f);
    const cell = f.cells[cellIdx] ?? f.cells[0];
    const spriteScale =
      f.paletteVariant === 1 ? baseSprites.p2AltScale : baseSprites.scale;
    const drawH = cell ? Math.round(cell.height * spriteScale * f.scaleY) : 210;
    const topY = Math.round(f.footY + f.airOffsetY - drawH - 12);
    const cx = Math.round(f.x);

    const barW = 58;
    const barH = 3;
    const pct = Math.max(0, Math.min(1, f.hp / f.maxHp));
    const fillW = Math.round(barW * pct);

    const mySlotId = this.online ? this.online.mySlotId : 1;
    const isMe = f.slotId === mySlotId;
    const isOtherHuman = f.isHuman && !isMe;

    ctx.save();
    // 1px black pixel frame
    ctx.fillStyle = '#080c18';
    ctx.fillRect(cx - barW / 2 - 1, topY - 1, barW + 2, barH + 2);
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(cx - barW / 2, topY, barW, barH);
    ctx.fillStyle = isMe
      ? pct <= 0.3
        ? '#facc15'
        : '#38bdf8'
      : isOtherHuman
        ? pct <= 0.3
          ? '#f97316'
          : '#facc15'
        : pct <= 0.3
          ? '#f97316'
          : '#ef4444';
    ctx.fillRect(cx - barW / 2, topY, fillW, barH);

    // Crisp "VOCE" over local player, "P1..P8" over remote humans, nothing over CPUs
    if (isMe || isOtherHuman) {
      const overheadText = isMe ? 'VOCE' : f.label;
      ctx.font = 'bold 10px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000000';
      ctx.fillText(overheadText, cx + 1, topY - 6);
      ctx.fillStyle = isMe ? '#38bdf8' : '#fde047';
      ctx.fillText(overheadText, cx, topY - 7);
    }
    ctx.restore();
  }

  private drawVfxItem(v: FfaVfx): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    if (v.kind === 'PPT') {
      const cell = this.assets.vfx[v.vfxIndex];
      if (!cell) return;
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.rotate(v.rotation);
      ctx.drawImage(cell.canvas, Math.round(-v.width / 2), Math.round(-v.height / 2), v.width, v.height);
      ctx.restore();
      return;
    }

    if (v.kind === 'PIGEON') {
      const cell = this.assets.vfx[0];
      if (!cell) return;
      const w = Math.round(92 * v.scale);
      const h = Math.round((cell.height / cell.width) * w);
      const flap = 1 + Math.sin(v.life * 32 + v.phase * 8) * 0.14;
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, flap);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'FIRE_PILLAR') {
      if (v.delay > 0) return;
      const cell = this.assets.vfx[3];
      if (!cell) return;
      const riseT = Math.min(1, v.age / 0.14);
      const fadeT = v.age > v.duration - 0.22 ? Math.max(0, (v.duration - v.age) / 0.22) : 1;
      const pulse = 1 + Math.sin(v.age * 36) * 0.08;
      const drawH = Math.round(v.maxHeight * riseT * pulse);
      const drawW = Math.round(v.width * (0.92 + Math.sin(v.age * 28) * 0.1));
      ctx.save();
      ctx.globalAlpha = fadeT;
      ctx.translate(Math.round(v.x), Math.round(v.footY + 6));
      ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
      ctx.restore();
      return;
    }

    if (v.kind === 'HIT_SPARK') {
      const cell = this.assets.vfx[4];
      if (!cell) return;
      const t = v.age / v.duration;
      const size = Math.round(98 * v.scale * (0.7 + t * 0.65));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.rotate(v.rotation);
      if (v.isGuard) {
        ctx.filter = 'hue-rotate(165deg) saturate(1.8) brightness(1.2)';
      }
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.filter = 'none';
      ctx.restore();
      return;
    }

    if (v.kind === 'RAT') {
      if (v.delay > 0) return;
      const cell = this.assets.gabrielVfx[0];
      if (!cell) return;
      const w = 104;
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.footY + 4));
      ctx.scale(v.facing, 1);
      ctx.rotate(Math.sin(v.age * 34) * 0.08);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'MIGUEL') {
      const cell = this.assets.gabrielVfx[v.mode === 'ANTI_AIR' ? 2 : 1];
      if (!cell) return;
      const w = v.mode === 'ANTI_AIR' ? 158 : 148;
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'WASHING_MACHINE') {
      const cell = this.assets.caioVfx[0];
      if (!cell) return;
      const h = 195;
      const w = Math.round((cell.width / cell.height) * h);
      const fade = v.age > v.duration - 0.25 ? Math.max(0, (v.duration - v.age) / 0.25) : 1;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(Math.round(v.x + Math.sin(v.age * 78) * 4), Math.round(v.footY + 6));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'WHIRLPOOL') {
      const cell = this.assets.caioVfx[1];
      if (!cell) return;
      const rise = Math.min(1, v.age / 0.16);
      const fade = v.age > v.duration - 0.25 ? Math.max(0, (v.duration - v.age) / 0.25) : 1;
      const h = Math.round(315 * rise);
      const w = Math.round((cell.width / cell.height) * h);
      const spinFlip = Math.floor(v.age * 16) % 2 === 0 ? 1 : -1;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(Math.round(v.x), Math.round(v.footY + 8));
      ctx.scale(spinFlip, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'STAMP_MARK') {
      const cell = this.assets.caioVfx[2];
      if (!cell) return;
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
      const size = Math.round(168 * v.scale * (0.75 + p * 0.55));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.9);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.restore();
      return;
    }

    if (v.kind === 'CCTV_CAM') {
      const cell = this.assets.edgarVfx[0];
      if (!cell) return;
      const fade = v.age > v.duration - 0.18 ? Math.max(0, (v.duration - v.age) / 0.18) : 1;
      const scale = v.mount === 'top' ? 0.92 : 1;
      const rot = v.mount === 'top' ? 0.55 * v.facing : 0;
      const w = Math.round(112 * scale);
      const h = Math.round((cell.height / cell.width) * w);
      const lensX = Math.round(v.x + v.facing * 30 * scale);
      const lensY = Math.round(v.y + (rot !== 0 ? 26 : 12));

      if (!v.fired) {
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.strokeStyle = '#ff1e1e';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lensX, lensY);
        ctx.lineTo(Math.round(v.targetX), Math.round(v.targetY));
        ctx.stroke();
        ctx.strokeRect(Math.round(v.targetX - 16), Math.round(v.targetY - 16), 32, 32);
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

    if (v.kind === 'LASER_SHOT') {
      const cell = this.assets.edgarVfx[1];
      if (!cell) return;
      const w = 152;
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.rotate(v.angle);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'CARAMELO') {
      const isBelt = v.phase === 'BELT_CHARGE';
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

    if (v.kind === 'SONIC_WAVE') {
      const cell = this.assets.angolekVfx[0];
      if (!cell) return;
      const w = v.width;
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'WIND_CONE') {
      const cell = this.assets.angolekVfx[1];
      if (!cell) return;
      const w = Math.round(168 * (1 + Math.sin(v.age * 42) * 0.08));
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'FEATHER_BURST') {
      const cell = this.assets.angolekVfx[2];
      if (!cell) return;
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
      const size = Math.round(126 * v.scale * (0.75 + p * 0.65));
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.85);
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.rotate(v.rotation);
      ctx.drawImage(cell.canvas, Math.round(-size / 2), Math.round(-size / 2), size, size);
      ctx.restore();
      return;
    }

    if (v.kind === 'SUPER_RING') {
      // Pure pixel stepped burst strictly around caster — no smooth anti-aliased circle or screen freeze!
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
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
        ctx.fillStyle = i % 2 === 0 ? v.color : '#fef08a';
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

    if (v.kind === 'EVICTION_WAVE') {
      const cell = this.assets.viniVfx[0];
      if (!cell) return;
      const w = v.width;
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'HABITESE') {
      if (v.phase === 'BLUEPRINT') {
        const cell = this.assets.viniVfx[1];
        if (!cell) return;
        const p = Math.min(1, v.age / 0.14);
        const w = Math.round(206 * (0.28 + 0.72 * p));
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.footY + 4));
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h * 0.72), w, h);
        ctx.restore();
        return;
      }

      if (v.phase === 'HOUSE') {
        const cell = this.assets.viniVfx[2];
        if (!cell) return;
        const houseAge = Math.max(0, v.age - 0.32);
        const growP = Math.min(1, houseAge / 0.14);
        const w = 198;
        const fullH = Math.round((cell.height / cell.width) * w);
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
      const h = Math.round((cell.height / cell.width) * w);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, (p - 0.55) / 0.45));
      ctx.translate(Math.round(v.x), Math.round(v.footY - 76));
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'CODE_SOLO') {
      // Miguel Solo de Código: print("Hello World") — NEVER mirror horizontally!
      const cell = this.assets.miguelVfx[0];
      if (!cell) return;
      const w = v.width;
      const h = v.height;
      ctx.save();
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'CAFFEINE_CAP') {
      const cell = this.assets.miguelVfx[1];
      if (!cell) return;
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
      const scale = 0.88 + p * 0.28;
      const alpha = Math.max(0, 1 - Math.max(0, (p - 0.55) / 0.45));
      const w = Math.round(118 * scale);
      const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(v.x), Math.round(v.y));
      ctx.scale(v.facing, 1);
      ctx.rotate(v.rotation);
      ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
      ctx.restore();
      return;
    }

    if (v.kind === 'CAFFEINE_AURA') {
      const cell = this.assets.miguelVfx[2];
      if (!cell) return;
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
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

    if (v.kind === 'CAFFEINE_TRAIL') {
      const cell = this.assets.miguelVfx[3];
      if (!cell) return;
      const p = Math.min(1, v.age / Math.max(0.01, v.duration));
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
    }
  }

  private renderParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      if (p.shape === 'bubble') {
        const s = Math.max(4, Math.round(p.size));
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      } else if (p.shape === 'feather') {
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(p.life * 6);
        ctx.fillRect(-p.size, -2, p.size * 2, 4);
      } else {
        ctx.fillRect(
          Math.round(p.x - p.size / 2),
          Math.round(p.y - p.size / 2),
          Math.round(p.size),
          Math.round(p.size)
        );
      }
      ctx.restore();
    }
  }

  private emitHud(_force: boolean): void {
    const local = this.getLocalFighter();
    if (!local) return;

    const mySlotId = this.online ? this.online.mySlotId : 1;
    let leader = local;
    for (const f of this.fighters) {
      if (
        f.kos > leader.kos ||
        (f.kos === leader.kos && f.deaths < leader.deaths)
      ) {
        leader = f;
      }
    }

    const leaderLabel =
      leader.slotId === mySlotId
        ? 'VOCE'
        : leader.isHuman
          ? `${leader.label} ${leader.config.shortName}`
          : leader.config.shortName;

    this.onHudUpdate({
      mode: this.online ? 'FFA_ONLINE' : 'FFA_OFFLINE',
      timer: Math.round(this.elapsedSeconds),
      roundNumber: 1,
      announcement: this.announcement,
      announcementSub: this.announcementSub,
      superFlashBanner: this.superFlashBanner,
      p1: {
        slot: 1,
        fighterId: local.config.id,
        name: local.config.name,
        archetype: local.config.archetype,
        hp: Math.ceil(local.hp),
        displayHp: local.displayHp,
        maxHp: local.maxHp,
        meter: Math.round(local.meter),
        roundsWon: local.kos,
        combo: local.comboCount,
        score: local.kos * 1000,
        isCpu: false,
        isAltPalette: local.paletteVariant > 0,
      },
      p2: null,
      kwid: {
        active: false,
        hp: 0,
        displayHp: 0,
        maxHp: 1,
        stage: 0,
      },
      ffa: {
        playerCount: this.playerCount,
        koTarget: FFA_KO_TARGET,
        humanKos: local.kos,
        leaderName: leaderLabel,
        leaderKos: leader.kos,
        isHumanLeader: leader.slotId === mySlotId,
        localSlotId: local.slotId,
        localLabel: this.online ? `P${local.slotId}` : 'VOCE',
      },
      paused: this.paused,
      showCommandList: this.showCommandList,
    });
  }
}

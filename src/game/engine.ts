import { FighterAI } from './ai';
import { InputManager, PlayerInputState } from './input';
import { NetworkManager } from './networkManager';
import { getFighterConfig, getStageConfig, resolveMatchPalettes } from './roster';
import { sound } from './sound';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CpuDifficulty,
  FighterAction,
  FighterConfig,
  FighterId,
  FighterPalette,
  GameAssets,
  GameMode,
  KWID_GROUND_Y,
  KWID_TARGET_WIDTH,
  MatchHudState,
  MatchResult,
  MoveSpec,
  NetFighterState,
  NetGameStatePacket,
  NetVfxState,
  OnlineRole,
  SfxEventName,
  STAGE_LEFT,
  STAGE_RIGHT,
  StageId,
} from './types';

const GRAVITY = 2250;
const ROUND_TIME_NORMAL = 60;
const ROUND_TIME_BONUS = 40;
const NORMAL_1V1_HP_MULT = 1.5;
const TENTH_HOUR_FREEZE_DURATION = 1.3;
const TENTH_HOUR_PULSE_DURATION = 0.16;
const COMBO_CANCEL_WINDOW = 0.24;
const MAX_FIGHTER_SEPARATION = 1120;

interface RuntimeFighter {
  slot: 1 | 2;
  config: FighterConfig;
  isCpu: boolean;
  isAltPalette: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  hp: number;
  displayHp: number;
  maxHp: number;
  meter: number;
  roundsWon: number;
  score: number;

  action: FighterAction;
  actionTimer: number;
  actionDuration: number;
  moveHasHit: boolean;
  canCancelWindow: number;
  chainPunchCount: number;
  crouchKickActive: boolean;
  walkAnimTime: number;

  // Broom dash state (Will Especial 1)
  broomHitCooldown: number;
  broomHitsLanded: number;
  broomDir: 1 | -1;

  // Caio Stamp dash state (Caio Especial 1)
  stampDashDir: 1 | -1;
  stampSoundPlayed: boolean;

  // Angolek Voo Rasante dive state (Angolek Super)
  diveDir: 1 | -1;
  diveHitCooldown: number;
  diveHitsLanded: number;
  diveBaseY: number;

  // Miguel Boost de Cafeína state (Miguel Super)
  caffeineDir: 1 | -1;
  caffeinePunchStep: number;
  caffeineStepHitDone: boolean;
  caffeineAuraPlayed: boolean;

  // Hit & combo tracking
  superArmor: boolean;
  armorFlashTimer: number;
  hitFlashTimer: number;
  comboCount: number;
  comboResetTimer: number;
  scaleX: number;
  scaleY: number;
  spinAngle: number;
  alreadyHitIds: Set<number>;
  lastSpecialHitTime: Map<number, number>;
}

interface KwidTarget {
  active: boolean;
  x: number;
  y: number;
  hp: number;
  displayHp: number;
  maxHp: number;
  stage: 0 | 1 | 2 | 3;
  shakeTimer: number;
  shakeIntensity: number;
  hitFlashTimer: number;
  smokeTimer: number;
}

interface PptSlideEntity {
  id: number;
  kind: 'PPT';
  ownerSlot: 1 | 2;
  x: number;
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

interface PigeonEntity {
  id: number;
  kind: 'PIGEON';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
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

interface FirePillarEntity {
  id: number;
  kind: 'FIRE_PILLAR';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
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

interface HitSparkEntity {
  id: number;
  kind: 'HIT_SPARK';
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
  rotation: number;
  isGuard?: boolean;
}

interface RatEntity {
  id: number;
  kind: 'RAT';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  delay: number;
  age: number;
  hitDone: boolean;
  squeakPlayed: boolean;
}

interface MiguelEntity {
  id: number;
  kind: 'MIGUEL';
  ownerSlot: 1 | 2;
  x: number;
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

interface WashingMachineEntity {
  id: number;
  kind: 'WASHING_MACHINE';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  facing: 1 | -1;
  age: number;
  duration: number;
}

interface WhirlpoolEntity {
  id: number;
  kind: 'WHIRLPOOL';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  age: number;
  duration: number;
  hitTimer: number;
  hitsLanded: number;
  maxHits: number;
  finishedThrow: boolean;
}

interface StampMarkEntity {
  id: number;
  kind: 'STAMP_MARK';
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
}

interface CctvCameraEntity {
  id: number;
  kind: 'CCTV_CAM';
  ownerSlot: 1 | 2;
  mount: 'left' | 'top' | 'right';
  x: number;
  y: number;
  facing: 1 | -1;
  aimDuration: number;
  age: number;
  duration: number;
  targetX: number;
  targetY: number;
  fired: boolean;
}

interface LaserShotEntity {
  id: number;
  kind: 'LASER_SHOT';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hitDone: boolean;
  life: number;
}

interface CarameloEntity {
  id: number;
  kind: 'CARAMELO';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  phase: 'APPROACH' | 'BELT_CHARGE';
  hitsRemaining: number;
  hitCooldown: number;
  age: number;
  maxLife: number;
}

interface SonicWaveEntity {
  id: number;
  kind: 'SONIC_WAVE';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  width: number;
  height: number;
  damage: number;
  hitDone: boolean;
  life: number;
}

interface WindConeEntity {
  id: number;
  kind: 'WIND_CONE';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  facing: 1 | -1;
  age: number;
  duration: number;
}

interface FeatherBurstEntity {
  id: number;
  kind: 'FEATHER_BURST';
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
  rotation: number;
  vRot: number;
}

interface EvictionWaveEntity {
  id: number;
  kind: 'EVICTION_WAVE';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  width: number;
  height: number;
  damage: number;
  hitDone: boolean;
  life: number;
}

interface HabiteseEntity {
  id: number;
  kind: 'HABITESE';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  facing: 1 | -1;
  isKwidTarget: boolean;
  age: number;
  phase: 'BLUEPRINT' | 'HOUSE' | 'EXPLOSION';
  buildSoundPlayed: boolean;
  explodeSoundPlayed: boolean;
  houseHitsLanded: number;
  houseHitTimer: number;
  explosionHitDone: boolean;
}

interface CodeSoloEntity {
  id: number;
  kind: 'CODE_SOLO';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  vx: number;
  facing: 1 | -1;
  width: number;
  height: number;
  damage: number;
  hitsLanded: number;
  maxHits: number;
  hitCooldown: number;
  life: number;
}

interface CaffeineCapEntity {
  id: number;
  kind: 'CAFFEINE_CAP';
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  age: number;
  duration: number;
  rotation: number;
  vRot: number;
}

interface CaffeineAuraEntity {
  id: number;
  kind: 'CAFFEINE_AURA';
  ownerSlot: 1 | 2;
  x: number;
  y: number;
  age: number;
  duration: number;
}

interface CaffeineTrailEntity {
  id: number;
  kind: 'CAFFEINE_TRAIL';
  x: number;
  y: number;
  facing: 1 | -1;
  age: number;
  duration: number;
  scale: number;
}

interface GuestInterpolatedVfx extends NetVfxState {
  renderX: number;
  renderY: number;
  localAge?: number;
}

type VfxEntity =
  | PptSlideEntity
  | PigeonEntity
  | FirePillarEntity
  | HitSparkEntity
  | RatEntity
  | MiguelEntity
  | WashingMachineEntity
  | WhirlpoolEntity
  | StampMarkEntity
  | CctvCameraEntity
  | LaserShotEntity
  | CarameloEntity
  | SonicWaveEntity
  | WindConeEntity
  | FeatherBurstEntity
  | EvictionWaveEntity
  | HabiteseEntity
  | CodeSoloEntity
  | CaffeineCapEntity
  | CaffeineAuraEntity
  | CaffeineTrailEntity;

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
  vRot?: number;
  shape: 'square' | 'shard' | 'feather' | 'smoke' | 'bubble';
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

type RoundPhase =
  | 'INTRO'
  | 'FIGHTING'
  | 'ROUND_END'
  | 'MATCH_OVER';

export interface EngineInitOptions {
  canvas: HTMLCanvasElement;
  assets: GameAssets;
  mode: GameMode;
  stageId: StageId;
  cpuDifficulty?: CpuDifficulty;
  p1Fighter: FighterId;
  p2Fighter: FighterId | null;
  p1Palette?: FighterPalette;
  p2Palette?: FighterPalette;
  input: InputManager;
  onHudUpdate: (hud: MatchHudState) => void;
  onMatchFinish: (result: MatchResult) => void;
  online?: {
    role: OnlineRole;
    net: NetworkManager;
  } | null;
}

export class OfficeFighterEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: GameAssets;
  private mode: GameMode;
  private stageId: StageId;
  private p1Palette: FighterPalette;
  private p2Palette: FighterPalette;
  private input: InputManager;
  private ai: FighterAI;

  private onHudUpdate: (hud: MatchHudState) => void;
  private onMatchFinish: (result: MatchResult) => void;

  private p1!: RuntimeFighter;
  private p2: RuntimeFighter | null = null;
  private kwid!: KwidTarget;

  private vfxList: VfxEntity[] = [];
  private particles: Particle[] = [];
  private ambientMotes: AmbientMote[] = [];

  private roundNumber = 1;
  private roundPhase: RoundPhase = 'INTRO';
  private phaseTimer = 0;
  private timer = ROUND_TIME_NORMAL;
  private announcement: string | null = null;
  private announcementSub: string | null = null;
  private fightBannerTimer = 0;

  // Arcade feel timers
  private hitstopTimer = 0;
  private superFreezeTimer = 0;
  private superFlashBanner: string | null = null;
  private superCasterSlot: 1 | 2 | null = null;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private screenFlashAlpha = 0;
  private screenFlashColor = '#ffffff';
  private slowMoTimer = 0;

  // 10ª HORA! Sudden Death state (normal 1v1 only)
  private tenthHourActive = false;
  private tenthHourFreezeTimer = 0;
  private tenthHourDrainAccum = 0;
  private tenthHourPulseFlash = 0;
  private redTintCanvas: HTMLCanvasElement | null = null;

  private paused = false;
  private showCommandList = false;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private hudEmitAccum = 0;
  private destroyed = false;
  private matchFinishedEmitted = false;
  private perfectFlag = false;

  // Wide-arena horizontal camera (16:9 stages keep stageWorldWidth = 1280 & cameraX = 0)
  private stageWorldWidth = CANVAS_WIDTH;
  private cameraX = 0;
  private targetCameraX = 0;

  // Online Host-Authoritative / Guest Interpolation state
  private online: { role: OnlineRole; net: NetworkManager } | null = null;
  private unsubscribeNet: (() => void) | null = null;
  private guestHeartbeatId: number | null = null;
  private netSendAccum = 0;
  private pendingSfxQueue: SfxEventName[] = [];
  private nextVfxId = 1;
  private remoteP1Target: { x: number; y: number } | null = null;
  private remoteP2Target: { x: number; y: number } | null = null;
  private remoteP1Frame: number | null = null;
  private remoteP2Frame: number | null = null;
  private remoteVfx: GuestInterpolatedVfx[] = [];

  constructor(opts: EngineInitOptions) {
    this.canvas = opts.canvas;
    const ctx = opts.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto 2D indisponível no canvas.');
    }
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;

    this.assets = opts.assets;
    this.mode = opts.mode;
    this.stageId = opts.stageId;
    this.p1Palette = opts.p1Palette ?? 'p1';
    this.p2Palette = opts.p2Palette ?? 'p1';
    this.input = opts.input;
    this.ai = new FighterAI(opts.cpuDifficulty ?? 'medio');
    this.onHudUpdate = opts.onHudUpdate;
    this.onMatchFinish = opts.onMatchFinish;
    this.online = opts.online ?? null;

    this.stageWorldWidth = this.computeStageWorldWidth();
    this.initAmbientMotes();
    this.setupMatch(opts.p1Fighter, opts.p2Fighter);

    // Wire WebRTC P2P listeners for Online Host & Guest
    if (this.online) {
      const { role, net } = this.online;
      this.unsubscribeNet = net.onPacket((pkt) => {
        if (this.destroyed) return;
        if (role === 'host' && pkt.type === 'p2_input') {
          this.input.applyRemoteP2Input(pkt);
        } else if (role === 'guest') {
          if (pkt.type === 'game_state') {
            this.applyRemoteGameState(pkt);
          } else if (pkt.type === 'match_result') {
            if (!this.matchFinishedEmitted) {
              this.matchFinishedEmitted = true;
              this.roundPhase = 'MATCH_OVER';
              this.onMatchFinish(pkt.result);
            }
          }
        }
      });

      // Guest sends 50ms heartbeat of P2 button states in addition to instant change packets
      if (role === 'guest') {
        this.guestHeartbeatId = window.setInterval(() => {
          if (!this.destroyed && net.isConnected()) {
            net.send(this.input.getGuestInputPacket());
          }
        }, 50);
      }
    }
  }

  private playSfx(name: SfxEventName): void {
    // Guest plays SFX exclusively from Host's authoritative sfxQueue
    if (this.online?.role === 'guest') return;
    sound.playByName(name);
    if (this.online?.role === 'host') {
      this.pendingSfxQueue.push(name);
    }
  }

  private initAmbientMotes(): void {
    this.ambientMotes = [];
    if (this.stageId === 'torii_dia') {
      // Subtle pixel leaves drifting across the Japanese Torii plaza breeze
      const leafColors = ['#4ade80', '#22c55e', '#86efac', '#84cc16', '#fde047'];
      for (let i = 0; i < 14; i++) {
        this.ambientMotes.push({
          x: Math.random() * CANVAS_WIDTH,
          y: 70 + Math.random() * 480,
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
      // Subtle warm fireflies / night glow dots around the Torii gate and bushes
      const fireflyColors = ['#fef08a', '#fde047', '#bef264', '#bae6fd'];
      for (let i = 0; i < 18; i++) {
        this.ambientMotes.push({
          x: 70 + Math.random() * (CANVAS_WIDTH - 140),
          y: 190 + Math.random() * 390,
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
      // Warm afternoon sunlight dust motes drifting lazily over the parking lot
      for (let i = 0; i < 16; i++) {
        this.ambientMotes.push({
          x: 60 + Math.random() * (CANVAS_WIDTH - 120),
          y: 110 + Math.random() * 480,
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
      // Subtle bright office sunlight & AC duct motes spanning the full ultra-panoramic floor
      const worldW = Math.max(CANVAS_WIDTH, this.stageWorldWidth);
      for (let i = 0; i < 34; i++) {
        const cool = i % 3 === 0;
        this.ambientMotes.push({
          x: 60 + Math.random() * (worldW - 120),
          y: 110 + Math.random() * 470,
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
      // Gentle daylight dust motes drifting softly from the left auditorium windows
      for (let i = 0; i < 16; i++) {
        this.ambientMotes.push({
          x: 60 + Math.random() * (CANVAS_WIDTH - 120),
          y: 105 + Math.random() * 470,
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

    // Default Office Arena: cold AC mist left + warm sun motes right
    for (let i = 0; i < 28; i++) {
      const cold = i < 16;
      this.ambientMotes.push({
        x: cold ? Math.random() * 540 : 760 + Math.random() * 520,
        y: 120 + Math.random() * 480,
        vx: cold ? 22 + Math.random() * 38 : -8 + Math.random() * 16,
        vy: cold ? 14 + Math.random() * 24 : -10 - Math.random() * 14,
        size: cold ? 3 + Math.random() * 4 : 3 + Math.random() * 3,
        kind: cold ? 'cold' : 'warm',
        alpha: 0.25 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  private getGroundY(): number {
    if (this.kwid?.active) return KWID_GROUND_Y;
    return getStageConfig(this.stageId).groundY;
  }

  private computeStageWorldWidth(): number {
    if (this.kwid?.active) return CANVAS_WIDTH;
    const bg =
      this.assets.arenas[this.stageId] ?? this.assets.arenas.escritorio;
    if (!bg || !bg.naturalWidth || !bg.naturalHeight) return CANVAS_WIDTH;
    const aspect = bg.naturalWidth / bg.naturalHeight;
    if (aspect <= 1.85) return CANVAS_WIDTH;
    return Math.round(CANVAS_HEIGHT * aspect);
  }

  private getStageLeftBound(): number {
    return this.stageWorldWidth > CANVAS_WIDTH ? 40 : STAGE_LEFT;
  }

  private getStageRightBound(): number {
    return this.stageWorldWidth > CANVAS_WIDTH
      ? this.stageWorldWidth - 40
      : STAGE_RIGHT;
  }

  private updateCamera(dt: number, immediate = false): void {
    if (this.stageWorldWidth <= CANVAS_WIDTH || this.kwid?.active) {
      this.cameraX = 0;
      this.targetCameraX = 0;
      return;
    }
    const midX = this.p2 ? (this.p1.x + this.p2.x) * 0.5 : this.p1.x;
    const maxCamX = Math.max(0, this.stageWorldWidth - CANVAS_WIDTH);
    this.targetCameraX = Math.max(
      0,
      Math.min(maxCamX, midX - CANVAS_WIDTH * 0.5)
    );
    if (immediate) {
      this.cameraX = this.targetCameraX;
    } else {
      const smooth = 1 - Math.exp(-10 * dt);
      this.cameraX += (this.targetCameraX - this.cameraX) * smooth;
    }
  }

  private createFighter(
    slot: 1 | 2,
    id: FighterId,
    isCpu: boolean,
    isAltPalette: boolean
  ): RuntimeFighter {
    const config = getFighterConfig(id);
    const isBonus = this.mode === 'BONUS_1P' || this.mode === 'BONUS_2P';
    const groundY = isBonus
      ? KWID_GROUND_Y
      : getStageConfig(this.stageId).groundY;
    const maxHp = isBonus
      ? config.maxHp
      : Math.round(config.maxHp * NORMAL_1V1_HP_MULT);
    return {
      slot,
      config,
      isCpu,
      isAltPalette,
      x: slot === 1 ? 340 : 940,
      y: groundY,
      vx: 0,
      vy: 0,
      facing: slot === 1 ? 1 : -1,
      grounded: true,
      hp: maxHp,
      displayHp: maxHp,
      maxHp,
      meter: 0,
      roundsWon: 0,
      score: 0,
      action: 'IDLE',
      actionTimer: 0,
      actionDuration: 0,
      moveHasHit: false,
      canCancelWindow: 0,
      chainPunchCount: 0,
      crouchKickActive: false,
      walkAnimTime: 0,
      broomHitCooldown: 0,
      broomHitsLanded: 0,
      broomDir: 1,
      stampDashDir: 1,
      stampSoundPlayed: false,
      diveDir: 1,
      diveHitCooldown: 0,
      diveHitsLanded: 0,
      diveBaseY: groundY,
      caffeineDir: 1,
      caffeinePunchStep: 0,
      caffeineStepHitDone: false,
      caffeineAuraPlayed: false,
      superArmor: false,
      armorFlashTimer: 0,
      hitFlashTimer: 0,
      comboCount: 0,
      comboResetTimer: 0,
      scaleX: 1,
      scaleY: 1,
      spinAngle: 0,
      alreadyHitIds: new Set<number>(),
      lastSpecialHitTime: new Map<number, number>(),
    };
  }

  private setupMatch(p1Id: FighterId, p2Id: FighterId | null): void {
    const isBonus = this.mode === 'BONUS_1P' || this.mode === 'BONUS_2P';
    const hasP2 =
      this.mode === 'ARCADE_CPU' ||
      this.mode === 'PVP' ||
      this.mode === 'BONUS_2P';
    const actualP2 = hasP2
      ? (p2Id ?? (p1Id === 'will' ? 'paulo' : 'will'))
      : null;
    const { p1Alt, p2Alt } = resolveMatchPalettes(
      p1Id,
      actualP2,
      this.p1Palette,
      this.p2Palette
    );

    this.p1 = this.createFighter(1, p1Id, false, p1Alt);

    if (this.mode === 'ARCADE_CPU' || this.mode === 'PVP') {
      this.p2 = this.createFighter(
        2,
        actualP2!,
        this.mode === 'ARCADE_CPU',
        p2Alt
      );
    } else if (this.mode === 'BONUS_2P') {
      this.p2 = this.createFighter(2, actualP2!, false, p2Alt);
    } else {
      this.p2 = null;
    }

    const kwidMaxHp = this.mode === 'BONUS_2P' ? 500 : 300;
    this.kwid = {
      active: isBonus,
      x: CANVAS_WIDTH / 2,
      y: KWID_GROUND_Y,
      hp: kwidMaxHp,
      displayHp: kwidMaxHp,
      maxHp: kwidMaxHp,
      stage: 0,
      shakeTimer: 0,
      shakeIntensity: 0,
      hitFlashTimer: 0,
      smokeTimer: 0,
    };

    this.stageWorldWidth = this.computeStageWorldWidth();
    this.roundNumber = 1;
    this.matchFinishedEmitted = false;
    this.startRound();
  }

  private startRound(): void {
    const isBonus = this.kwid.active;
    this.stageWorldWidth = this.computeStageWorldWidth();
    this.vfxList = [];
    this.particles = [];
    this.ai.reset();
    this.hitstopTimer = 0;
    this.superFreezeTimer = 0;
    this.superFlashBanner = null;
    this.superCasterSlot = null;
    this.slowMoTimer = 0;
    this.fightBannerTimer = 0;
    this.tenthHourActive = false;
    this.tenthHourFreezeTimer = 0;
    this.tenthHourDrainAccum = 0;
    this.tenthHourPulseFlash = 0;

    // Reset fighters centered in world (for 1280px arenas: 330 & 950)
    const center = this.stageWorldWidth * 0.5;
    this.resetFighterForRound(this.p1, isBonus ? 250 : center - 310, 1);
    if (this.p2) {
      this.resetFighterForRound(this.p2, isBonus ? 1030 : center + 310, -1);
    }
    this.updateCamera(0, true);

    this.timer = isBonus ? ROUND_TIME_BONUS : ROUND_TIME_NORMAL;
    this.roundPhase = 'INTRO';
    this.phaseTimer = 1.65;

    if (isBonus) {
      this.announcement = 'FASE BÔNUS!';
      this.announcementSub = 'DETONE O KWID DA DIRETORIA!';
    } else if (this.roundNumber >= 3) {
      this.announcement = 'FINAL ROUND';
      this.announcementSub =
        this.stageId === 'escritorio'
          ? 'CONTROLE DO AR-CONDICIONADO'
          : getStageConfig(this.stageId).name;
    } else {
      this.announcement = `ROUND ${this.roundNumber}`;
      this.announcementSub =
        this.stageId === 'escritorio'
          ? 'A BATALHA DA MESA ÚNICA'
          : `${getStageConfig(this.stageId).name} • ${getStageConfig(this.stageId).location}`;
    }

    this.playSfx('round');
    this.emitHud(true);
    if (this.online?.role === 'host') {
      this.sendHostSnapshot();
    }
  }

  private resetFighterForRound(
    f: RuntimeFighter,
    startX: number,
    facing: 1 | -1
  ): void {
    f.x = startX;
    f.y = this.getGroundY();
    f.vx = 0;
    f.vy = 0;
    f.facing = facing;
    f.grounded = true;
    f.hp = f.maxHp;
    f.displayHp = f.maxHp;
    // Keep 35% of meter between rounds like classic arcade sequels, start round 1 at 0 (bonus starts with 50% for instant fun!)
    if (this.kwid.active) {
      f.meter = 50;
    } else if (this.roundNumber === 1) {
      f.meter = 0;
    } else {
      f.meter = Math.min(100, Math.round(f.meter * 0.5));
    }
    f.action = 'IDLE';
    f.actionTimer = 0;
    f.actionDuration = 0;
    f.moveHasHit = false;
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.crouchKickActive = false;
    f.superArmor = false;
    f.armorFlashTimer = 0;
    f.hitFlashTimer = 0;
    f.comboCount = 0;
    f.comboResetTimer = 0;
    f.scaleX = 1;
    f.scaleY = 1;
    f.spinAngle = 0;
    f.stampSoundPlayed = false;
    f.diveDir = facing;
    f.diveHitCooldown = 0;
    f.diveHitsLanded = 0;
    f.caffeineDir = facing;
    f.caffeinePunchStep = 0;
    f.caffeineStepHitDone = false;
    f.caffeineAuraPlayed = false;
    f.diveBaseY = this.getGroundY();
    f.alreadyHitIds.clear();
    f.lastSpecialHitTime.clear();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (this.destroyed) return;
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      if (this.online?.role === 'guest') {
        // Guest runs smooth 60 FPS visual interpolation toward Host snapshots
        this.updateGuestInterpolation(dt);
      } else if (this.online?.role === 'host') {
        // Host always advances authoritative simulation even if local overlay is open
        this.update(dt);
        this.netSendAccum += dt;
        if (this.netSendAccum >= 1 / 38) {
          this.netSendAccum = 0;
          this.sendHostSnapshot();
        }
      } else if (!this.paused && !this.showCommandList) {
        this.update(dt);
      }

      this.render();
      this.input.consumeFrameEdges();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.unsubscribeNet) {
      this.unsubscribeNet();
      this.unsubscribeNet = null;
    }
    if (this.guestHeartbeatId !== null) {
      window.clearInterval(this.guestHeartbeatId);
      this.guestHeartbeatId = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.showCommandList = false;
    if (this.online) {
      this.input.setLocalInputBlocked(this.paused || this.showCommandList);
    } else {
      this.input.clearAll();
    }
    this.emitHud(true);
  }

  public setShowCommandList(show: boolean): void {
    this.showCommandList = show;
    if (show) this.paused = false;
    if (this.online) {
      this.input.setLocalInputBlocked(this.paused || this.showCommandList);
    } else {
      this.input.clearAll();
    }
    this.emitHud(true);
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public isShowingCommandList(): boolean {
    return this.showCommandList;
  }

  public restartMatch(): void {
    this.paused = false;
    this.showCommandList = false;
    this.input.setLocalInputBlocked(false);
    this.setupMatch(this.p1.config.id, this.p2 ? this.p2.config.id : null);
  }

  // =========================================================================
  // ONLINE HOST SNAPSHOT SERIALIZATION (~38 Hz) & GUEST INTERPOLATION (60 FPS)
  // =========================================================================

  private serializeFighter(f: RuntimeFighter): NetFighterState {
    return {
      x: Math.round(f.x * 10) / 10,
      y: Math.round(f.y * 10) / 10,
      facing: f.facing,
      grounded: f.grounded,
      animState: f.action,
      animFrame: this.getSpriteCellIndex(f),
      hp: Math.ceil(f.hp),
      displayHp: Math.round(f.displayHp * 10) / 10,
      maxHp: f.maxHp,
      special: Math.round(f.meter),
      roundsWon: f.roundsWon,
      score: f.score,
      combo: f.comboCount,
      hitFlash: Math.round(f.hitFlashTimer * 100) / 100,
      armorFlash:
        f.armorFlashTimer > 0.005
          ? Math.round(f.armorFlashTimer * 100) / 100
          : undefined,
      scaleX: Math.round(f.scaleX * 100) / 100,
      scaleY: Math.round(f.scaleY * 100) / 100,
      spin:
        Math.abs(f.spinAngle) > 0.01
          ? Math.round(f.spinAngle * 100) / 100
          : undefined,
    };
  }

  private serializeVfx(): NetVfxState[] {
    const out: NetVfxState[] = [];
    for (const v of this.vfxList) {
      if (v.kind === 'PPT') {
        out.push({
          id: v.id,
          t: v.vfxIndex,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
          layer: v.layer,
          w: v.width,
          h: v.height,
          rot: Math.round(v.rotation * 100) / 100,
        });
      } else if (v.kind === 'PIGEON') {
        const flap = 1 + Math.sin(v.life * 32 + v.phase * 8) * 0.14;
        out.push({
          id: v.id,
          t: 0,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: Math.round(v.scale * 100) / 100,
          rot: Math.round(flap * 100) / 100,
        });
      } else if (v.kind === 'FIRE_PILLAR') {
        if (v.delay > 0) continue;
        const riseT = Math.min(1, v.age / 0.14);
        const fadeT =
          v.age > v.duration - 0.22
            ? Math.max(0, (v.duration - v.age) / 0.22)
            : 1;
        const pulse = 1 + Math.sin(v.age * 36) * 0.08;
        out.push({
          id: v.id,
          t: 3,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: 1,
          w: Math.round(v.width * (0.92 + Math.sin(v.age * 28) * 0.1)),
          h: Math.round(v.maxHeight * riseT * pulse),
          alpha: Math.round(fadeT * 100) / 100,
        });
      } else if (v.kind === 'HIT_SPARK') {
        const progress = Math.min(1, v.age / Math.max(0.01, v.duration));
        out.push({
          id: v.id,
          t: 4,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: Math.round(v.scale * (0.7 + progress * 0.65) * 100) / 100,
          rot: Math.round(v.rotation * 100) / 100,
          alpha: Math.round(Math.max(0, 1 - progress) * 100) / 100,
          isGuard: v.isGuard,
        });
      } else if (v.kind === 'RAT') {
        if (v.delay > 0) continue;
        out.push({
          id: v.id,
          t: 5,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
          rot: Math.round(Math.sin(v.age * 34) * 8) / 100,
        });
      } else if (v.kind === 'MIGUEL') {
        out.push({
          id: v.id,
          t: v.mode === 'ANTI_AIR' ? 7 : 6,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
        });
      } else if (v.kind === 'WASHING_MACHINE') {
        const fade =
          v.age > v.duration - 0.25
            ? Math.max(0, (v.duration - v.age) / 0.25)
            : 1;
        out.push({
          id: v.id,
          t: 8,
          x: Math.round(v.x + Math.sin(v.age * 78) * 5),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
          alpha: Math.round(fade * 100) / 100,
        });
      } else if (v.kind === 'WHIRLPOOL') {
        const rise = Math.min(1, v.age / 0.16);
        const fade =
          v.age > v.duration - 0.25
            ? Math.max(0, (v.duration - v.age) / 0.25)
            : 1;
        out.push({
          id: v.id,
          t: 9,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: Math.floor(v.age * 16) % 2 === 0 ? 1 : -1,
          scale: Math.round(rise * 100) / 100,
          alpha: Math.round(fade * 100) / 100,
        });
      } else if (v.kind === 'STAMP_MARK') {
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        out.push({
          id: v.id,
          t: 10,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: Math.round(v.scale * (0.75 + p * 0.55) * 100) / 100,
          alpha: Math.round(Math.max(0, 1 - p * 0.9) * 100) / 100,
        });
      } else if (v.kind === 'CCTV_CAM') {
        const fade =
          v.age > v.duration - 0.18
            ? Math.max(0, (v.duration - v.age) / 0.18)
            : 1;
        out.push({
          id: v.id,
          t: 11,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: v.mount === 'top' ? 0.92 : 1,
          rot: v.mount === 'top' ? 0.55 * v.facing : 0,
          alpha: Math.round(fade * 100) / 100,
          tx: Math.round(v.targetX),
          ty: Math.round(v.targetY),
          aiming: !v.fired,
        });
      } else if (v.kind === 'LASER_SHOT') {
        out.push({
          id: v.id,
          t: 12,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: 1,
          rot: Math.round(v.angle * 100) / 100,
        });
      } else if (v.kind === 'CARAMELO') {
        out.push({
          id: v.id,
          t: v.phase === 'BELT_CHARGE' ? 14 : 13,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: v.phase === 'BELT_CHARGE' ? 1.24 : 1,
        });
      } else if (v.kind === 'SONIC_WAVE') {
        out.push({
          id: v.id,
          t: 15,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
          w: v.width,
          h: v.height,
        });
      } else if (v.kind === 'WIND_CONE') {
        const pulse = 1 + Math.sin(v.age * 42) * 0.08;
        out.push({
          id: v.id,
          t: 16,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: Math.round(pulse * 100) / 100,
        });
      } else if (v.kind === 'FEATHER_BURST') {
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        out.push({
          id: v.id,
          t: 17,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: Math.round(v.scale * (0.75 + p * 0.65) * 100) / 100,
          rot: Math.round(v.rotation * 100) / 100,
          alpha: Math.round(Math.max(0, 1 - p * 0.85) * 100) / 100,
        });
      } else if (v.kind === 'EVICTION_WAVE') {
        out.push({
          id: v.id,
          t: 18,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: 1,
          w: v.width,
          h: v.height,
        });
      } else if (v.kind === 'HABITESE') {
        if (v.phase === 'BLUEPRINT') {
          const pop = Math.min(1, v.age / 0.1);
          const baseW = v.isKwidTarget ? 345 : 225;
          out.push({
            id: v.id,
            t: 19,
            x: Math.round(v.x),
            y: Math.round(v.y),
            facing: 1,
            scale: Math.round(pop * 100) / 100,
            layer: 'back',
            w: baseW,
            alpha: 0.96,
          });
        } else if (v.phase === 'HOUSE') {
          const phaseAge = Math.max(0, v.age - 0.32);
          const grow = Math.min(1, phaseAge / 0.14);
          const rumbleX = Math.round(Math.sin(v.age * 92) * 6);
          const baseW = v.isKwidTarget ? 380 : 250;
          out.push({
            id: v.id,
            t: 20,
            x: Math.round(v.x + rumbleX),
            y: Math.round(v.y),
            facing: 1,
            scale: Math.round(grow * 100) / 100,
            layer: 'front',
            w: baseW,
          });
        } else {
          const phaseAge = Math.max(0, v.age - 0.87);
          const p = Math.min(1, phaseAge / 0.35);
          const baseW = v.isKwidTarget ? 390 : 280;
          out.push({
            id: v.id,
            t: 21,
            x: Math.round(v.x),
            y: Math.round(v.y - (v.isKwidTarget ? 115 : 125)),
            facing: 1,
            scale: Math.round((0.8 + p * 0.45) * 100) / 100,
            layer: 'front',
            w: baseW,
            alpha: Math.round(Math.max(0, 1 - Math.max(0, (p - 0.45) / 0.55)) * 100) / 100,
          });
        }
      } else if (v.kind === 'CODE_SOLO') {
        out.push({
          id: v.id,
          t: 22,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1, // NEVER mirror print("Hello World")
          scale: 1,
          w: v.width,
          h: v.height,
        });
      } else if (v.kind === 'CAFFEINE_CAP') {
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        out.push({
          id: v.id,
          t: 23,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: Math.round((0.88 + p * 0.28) * 100) / 100,
          rot: Math.round(v.rotation * 100) / 100,
          alpha: Math.round(Math.max(0, 1 - Math.max(0, (p - 0.55) / 0.45)) * 100) / 100,
        });
      } else if (v.kind === 'CAFFEINE_AURA') {
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        const pulse = 0.96 + Math.sin(v.age * 36) * 0.06;
        const alpha = p > 0.85 ? Math.max(0, 1 - (p - 0.85) / 0.15) : 0.94;
        out.push({
          id: v.id,
          t: 24,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: 1,
          scale: Math.round(pulse * 100) / 100,
          layer: 'back',
          alpha: Math.round(alpha * 100) / 100,
        });
      } else if (v.kind === 'CAFFEINE_TRAIL') {
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        out.push({
          id: v.id,
          t: 25,
          x: Math.round(v.x),
          y: Math.round(v.y),
          facing: v.facing,
          scale: Math.round(v.scale * (0.92 + p * 0.25) * 100) / 100,
          alpha: Math.round(Math.max(0, 1 - p * 0.92) * 100) / 100,
        });
      }
    }
    return out;
  }

  private sendHostSnapshot(): void {
    if (!this.online || this.online.role !== 'host') return;
    if (!this.online.net.isConnected()) return;

    const p1Wins = this.p1.roundsWon;
    const p2Wins = this.p2?.roundsWon ?? 0;
    const winner: 1 | 2 | 'DRAW' | null =
      this.roundPhase === 'MATCH_OVER'
        ? p1Wins > p2Wins
          ? 1
          : p2Wins > p1Wins
            ? 2
            : 'DRAW'
        : null;

    const sfxQueue =
      this.pendingSfxQueue.length > 0 ? [...this.pendingSfxQueue] : [];
    this.pendingSfxQueue.length = 0;

    const packet: NetGameStatePacket = {
      type: 'game_state',
      p1: this.serializeFighter(this.p1),
      p2: this.p2 ? this.serializeFighter(this.p2) : null,
      kwid: {
        active: this.kwid.active,
        hp: Math.ceil(this.kwid.hp),
        displayHp: Math.round(this.kwid.displayHp * 10) / 10,
        maxHp: this.kwid.maxHp,
        damageStage: this.kwid.stage,
        shakeTimer: Math.round(this.kwid.shakeTimer * 100) / 100,
        hitFlash: Math.round(this.kwid.hitFlashTimer * 100) / 100,
      },
      vfx: this.serializeVfx(),
      phase: this.roundPhase,
      round: this.roundNumber,
      timer: Math.ceil(this.timer),
      announcement: this.announcement,
      announcementSub: this.announcementSub,
      superFlashBanner: this.superFlashBanner,
      superFlash: Math.round(this.screenFlashAlpha * 100) / 100,
      superFreeze: this.superFreezeTimer > 0,
      superCasterSlot: this.superCasterSlot,
      screenShake:
        this.shakeTimer > 0 ? Math.round(this.shakeIntensity * 10) / 10 : 0,
      screenFlashColor: this.screenFlashColor,
      winner,
      sfxQueue,
      cameraX: Math.round(this.cameraX * 10) / 10,
      tenthHourActive: this.tenthHourActive,
      tenthHourFreezeTimer: Math.round(this.tenthHourFreezeTimer * 100) / 100,
      tenthHourPulseFlash: Math.round(this.tenthHourPulseFlash * 100) / 100,
    };

    this.online.net.send(packet);
  }

  private applyRemoteFighter(
    f: RuntimeFighter,
    netF: NetFighterState,
    slot: 1 | 2
  ): void {
    const prevTarget = slot === 1 ? this.remoteP1Target : this.remoteP2Target;
    // Snap immediately on first packet or large round-reset teleport
    if (!prevTarget || Math.hypot(netF.x - f.x, netF.y - f.y) > 260) {
      f.x = netF.x;
      f.y = netF.y;
    }
    if (slot === 1) {
      this.remoteP1Target = { x: netF.x, y: netF.y };
      this.remoteP1Frame = netF.animFrame;
    } else {
      this.remoteP2Target = { x: netF.x, y: netF.y };
      this.remoteP2Frame = netF.animFrame;
    }

    f.facing = netF.facing;
    f.grounded = netF.grounded;
    f.action = netF.animState;
    f.hp = netF.hp;
    f.displayHp = netF.displayHp;
    f.maxHp = netF.maxHp;
    f.meter = netF.special;
    f.roundsWon = netF.roundsWon;
    f.score = netF.score;
    f.comboCount = netF.combo;
    f.hitFlashTimer = netF.hitFlash;
    f.armorFlashTimer = netF.armorFlash ?? 0;
    f.superArmor = f.action === 'SPECIAL_2' && f.hp > 0;
    f.scaleX = netF.scaleX;
    f.scaleY = netF.scaleY;
    f.spinAngle = netF.spin ?? 0;
  }

  private applyRemoteGameState(pkt: NetGameStatePacket): void {
    this.applyRemoteFighter(this.p1, pkt.p1, 1);
    if (this.p2 && pkt.p2) {
      this.applyRemoteFighter(this.p2, pkt.p2, 2);
    }

    // Kwid state
    this.kwid.active = pkt.kwid.active;
    this.kwid.hp = pkt.kwid.hp;
    this.kwid.displayHp = pkt.kwid.displayHp;
    this.kwid.maxHp = pkt.kwid.maxHp;
    this.kwid.stage = pkt.kwid.damageStage;
    this.kwid.shakeTimer = pkt.kwid.shakeTimer;
    this.kwid.shakeIntensity = pkt.kwid.shakeTimer > 0 ? 7 : 0;
    this.kwid.hitFlashTimer = pkt.kwid.hitFlash;

    // Match metadata & visual juice
    this.roundPhase = pkt.phase;
    this.roundNumber = pkt.round;
    this.timer = pkt.timer;
    this.announcement = pkt.announcement;
    this.announcementSub = pkt.announcementSub;
    this.superFlashBanner = pkt.superFlashBanner;
    this.superFreezeTimer = pkt.superFreeze ? 0.22 : 0;
    this.superCasterSlot = pkt.superCasterSlot;
    this.tenthHourActive = Boolean(pkt.tenthHourActive);
    this.tenthHourFreezeTimer = pkt.tenthHourFreezeTimer ?? 0;
    this.tenthHourPulseFlash = pkt.tenthHourPulseFlash ?? 0;
    this.screenFlashAlpha = pkt.superFlash;
    this.screenFlashColor = pkt.screenFlashColor || '#ffffff';
    if (pkt.screenShake > 0) {
      this.shakeTimer = 0.14;
      this.shakeIntensity = pkt.screenShake;
    }
    if (typeof pkt.cameraX === 'number') {
      const maxCamX = Math.max(0, this.stageWorldWidth - CANVAS_WIDTH);
      const clampedCam = Math.max(0, Math.min(maxCamX, pkt.cameraX));
      if (Math.abs(this.cameraX - clampedCam) > 260) {
        this.cameraX = clampedCam;
      }
      this.targetCameraX = clampedCam;
    }

    // Reconcile VFX list preserving renderX/renderY for smooth 60 FPS lerp
    const prevById = new Map<number, GuestInterpolatedVfx>();
    for (const old of this.remoteVfx) {
      prevById.set(old.id, old);
    }
    this.remoteVfx = pkt.vfx
      .filter((item) => {
        if (item.t !== 4) return true;
        const prev = prevById.get(item.id);
        return !prev || (prev.localAge ?? 0) < 0.18;
      })
      .map((item) => {
        const prev = prevById.get(item.id);
        if (prev && Math.hypot(item.x - prev.renderX, item.y - prev.renderY) < 280) {
          return {
            ...item,
            renderX: prev.renderX,
            renderY: prev.renderY,
            localAge: prev.localAge ?? 0,
          };
        }
        return {
          ...item,
          renderX: item.x,
          renderY: item.y,
          localAge: 0,
        };
      });

    // Play synchronized Web Audio retro SFX on Guest!
    if (pkt.sfxQueue && pkt.sfxQueue.length > 0) {
      for (const sfx of pkt.sfxQueue) {
        sound.playByName(sfx);
      }
    }

    this.emitHud(false);
  }

  private updateGuestInterpolation(dt: number): void {
    // Frame-rate independent smooth lerp (~0.45 at 60fps)
    const lerpFactor = 1 - Math.pow(1 - 0.45, dt * 60);

    if (this.remoteP1Target) {
      this.p1.x += (this.remoteP1Target.x - this.p1.x) * lerpFactor;
      this.p1.y += (this.remoteP1Target.y - this.p1.y) * lerpFactor;
    }
    if (this.p2 && this.remoteP2Target) {
      this.p2.x += (this.remoteP2Target.x - this.p2.x) * lerpFactor;
      this.p2.y += (this.remoteP2Target.y - this.p2.y) * lerpFactor;
    }
    this.cameraX += (this.targetCameraX - this.cameraX) * lerpFactor;

    let pruneGuestSpark = false;
    for (const v of this.remoteVfx) {
      v.renderX += (v.x - v.renderX) * lerpFactor;
      v.renderY += (v.y - v.renderY) * lerpFactor;
      if (v.t === 4) {
        v.localAge = (v.localAge ?? 0) + dt;
        v.alpha = Math.max(0, 1 - v.localAge / 0.17);
        if (v.localAge >= 0.18) {
          pruneGuestSpark = true;
        }
      }
    }
    if (pruneGuestSpark) {
      this.remoteVfx = this.remoteVfx.filter(
        (v) => v.t !== 4 || (v.localAge ?? 0) < 0.18
      );
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 2.5);
    }
    if (this.tenthHourFreezeTimer > 0) {
      this.tenthHourFreezeTimer = Math.max(0, this.tenthHourFreezeTimer - dt);
    }
    if (this.tenthHourPulseFlash > 0) {
      this.tenthHourPulseFlash = Math.max(0, this.tenthHourPulseFlash - dt);
    }
    if (this.p1.armorFlashTimer > 0) {
      this.p1.armorFlashTimer = Math.max(0, this.p1.armorFlashTimer - dt);
    }
    if (this.p2 && this.p2.armorFlashTimer > 0) {
      this.p2.armorFlashTimer = Math.max(0, this.p2.armorFlashTimer - dt);
    }

    this.updateAmbientMotes(dt);
    this.updateKwid(dt);
    this.updateParticles(dt);
  }

  // =========================================================================
  // MAIN SIMULATION UPDATE
  // =========================================================================

  private update(rawDt: number): void {
    // Update screen flash, shake, and Hit Sparks in real time (never freeze sparks on K.O.!)
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - rawDt * 2.8);
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - rawDt);
    }
    if (this.tenthHourPulseFlash > 0) {
      this.tenthHourPulseFlash = Math.max(0, this.tenthHourPulseFlash - rawDt);
    }
    this.updateHitSparksRealTime(rawDt);

    // 10ª HORA! dramatic Time-Stop pause (~1.3s)
    if (this.tenthHourFreezeTimer > 0) {
      this.tenthHourFreezeTimer = Math.max(0, this.tenthHourFreezeTimer - rawDt);
      if (this.tenthHourFreezeTimer <= 0) {
        this.emitHud(true);
      } else {
        this.hudEmitAccum += rawDt;
        if (this.hudEmitAccum >= 0.05) {
          this.hudEmitAccum = 0;
          this.emitHud(false);
        }
      }
      return;
    }

    // Super freeze dramatic pause
    if (this.superFreezeTimer > 0) {
      this.superFreezeTimer = Math.max(0, this.superFreezeTimer - rawDt);
      if (this.superFreezeTimer <= 0) {
        this.superFlashBanner = null;
        this.superCasterSlot = null;
      }
      this.hudEmitAccum += rawDt;
      if (this.hudEmitAccum >= 0.05) {
        this.hudEmitAccum = 0;
        this.emitHud(false);
      }
      return;
    }

    // Hit-stop impact freeze frames
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      this.updateParticles(rawDt * 0.25);
      return;
    }

    // Slow motion on K.O.
    let dt = rawDt;
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      dt = rawDt * 0.32;
    }

    this.updateAmbientMotes(dt);
    this.updateTrailingBars(rawDt);

    // Phase management
    if (this.roundPhase === 'INTRO') {
      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0.55 && this.announcement !== 'FIGHT!') {
        this.announcement = this.kwid.active ? 'DETONE!' : 'FIGHT!';
        this.announcementSub = null;
        this.playSfx('fight');
        this.emitHud(true);
      }
      if (this.phaseTimer <= 0) {
        this.roundPhase = 'FIGHTING';
        this.announcement = null;
        this.announcementSub = null;
        this.fightBannerTimer = 0;
        this.emitHud(true);
      }
      this.updateParticles(dt);
      return;
    }

    if (this.roundPhase === 'FIGHTING') {
      if (this.kwid.active) {
        this.timer = Math.max(0, this.timer - dt);
      } else if (!this.tenthHourActive) {
        this.timer = Math.max(0, this.timer - dt);
        if (this.timer <= 0 && this.p2) {
          // Activate 10ª HORA! Sudden Death with ~1.3s Time-Stop instead of Time Over
          this.timer = 0;
          this.tenthHourActive = true;
          this.tenthHourFreezeTimer = TENTH_HOUR_FREEZE_DURATION;
          this.tenthHourDrainAccum = 0;
          this.tenthHourPulseFlash = 0;
          this.screenFlashAlpha = 0.72;
          this.screenFlashColor = '#ef4444';
          this.shakeTimer = Math.max(this.shakeTimer, 0.35);
          this.shakeIntensity = Math.max(this.shakeIntensity, 6);
          this.playSfx('tenthHourSiren');
          this.emitHud(true);
          if (this.online?.role === 'host') {
            this.sendHostSnapshot();
          }
          return;
        }
      } else {
        this.timer = 0;
      }

      // Update fighters
      const p1Input = this.input.p1;
      let p2Input: PlayerInputState | null = null;
      if (this.p2) {
        if (this.p2.isCpu) {
          const incomingThreat = this.hasIncomingProjectileFor(2);
          p2Input = this.ai.update(
            dt,
            this.p2,
            this.p1,
            incomingThreat,
            this.roundNumber
          );
        } else {
          p2Input = this.input.p2;
        }
      }

      this.updateFighter(this.p1, p1Input, dt);
      if (this.p2 && p2Input) {
        this.updateFighter(this.p2, p2Input, dt);
      }

      // Resolve fighter-to-fighter pushbox in PvP / Arcade
      if (!this.kwid.active && this.p2) {
        this.resolveFighterPushbox(this.p1, this.p2);
        this.updateAutoFacing(this.p1, this.p2.x);
        this.updateAutoFacing(this.p2, this.p1.x);
      } else if (this.kwid.active) {
        this.updateAutoFacing(this.p1, this.kwid.x);
        if (this.p2) this.updateAutoFacing(this.p2, this.kwid.x);
      }

      // Check melee attacks
      this.checkFighterAttacks(this.p1, dt);
      if (this.p2) {
        this.checkFighterAttacks(this.p2, dt);
      }

      // Update VFX & Kwid & Camera
      this.updateVfx(dt);
      this.updateKwid(dt);
      this.updateParticles(dt);
      this.updateCamera(dt);

      // 10ª HORA! 1 HP/sec continuous drain ignoring guard + soft red sprite pulse
      if (!this.kwid.active && this.tenthHourActive && this.p2) {
        this.tenthHourDrainAccum += dt;
        while (this.tenthHourDrainAccum >= 1.0) {
          this.tenthHourDrainAccum -= 1.0;
          if (this.p1.hp > 0 && this.p2.hp > 0) {
            this.p1.hp = Math.max(0, this.p1.hp - 1);
            this.p2.hp = Math.max(0, this.p2.hp - 1);
            this.tenthHourPulseFlash = TENTH_HOUR_PULSE_DURATION;
            this.playSfx('tenthHourPulse');
          }
        }
      }

      // Check round end conditions
      this.checkRoundEnd();
    } else if (this.roundPhase === 'ROUND_END') {
      this.updateFighterPhysicsOnly(this.p1, dt);
      if (this.p2) this.updateFighterPhysicsOnly(this.p2, dt);
      this.updateVfx(dt);
      this.updateKwid(dt);
      this.updateParticles(dt);
      this.updateCamera(dt);

      this.phaseTimer -= rawDt;
      if (this.phaseTimer <= 0) {
        if (this.kwid.active) {
          this.finishMatch();
        } else {
          // Check Best of 3 match win
          const p1Wins = this.p1.roundsWon;
          const p2Wins = this.p2?.roundsWon ?? 0;
          if (p1Wins >= 2 || p2Wins >= 2) {
            this.finishMatch();
          } else {
            this.roundNumber += 1;
            this.startRound();
          }
        }
      }
    } else if (this.roundPhase === 'MATCH_OVER') {
      this.updateParticles(dt);
    }

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.04) {
      this.hudEmitAccum = 0;
      this.emitHud(false);
    }
  }

  private updateTrailingBars(dt: number): void {
    const drain = 42 * dt;
    if (this.p1.displayHp > this.p1.hp) {
      this.p1.displayHp = Math.max(this.p1.hp, this.p1.displayHp - drain);
    } else {
      this.p1.displayHp = this.p1.hp;
    }
    if (this.p2) {
      if (this.p2.displayHp > this.p2.hp) {
        this.p2.displayHp = Math.max(this.p2.hp, this.p2.displayHp - drain);
      } else {
        this.p2.displayHp = this.p2.hp;
      }
    }
    if (this.kwid.active) {
      if (this.kwid.displayHp > this.kwid.hp) {
        this.kwid.displayHp = Math.max(
          this.kwid.hp,
          this.kwid.displayHp - 95 * dt
        );
      } else {
        this.kwid.displayHp = this.kwid.hp;
      }
    }
  }

  private updateAutoFacing(f: RuntimeFighter, targetX: number): void {
    if (
      f.grounded &&
      (f.action === 'IDLE' ||
        f.action === 'WALK_FWD' ||
        f.action === 'WALK_BACK' ||
        f.action === 'CROUCH')
    ) {
      if (Math.abs(targetX - f.x) > 12) {
        f.facing = targetX >= f.x ? 1 : -1;
      }
    }
  }

  private hasIncomingProjectileFor(slot: 1 | 2): boolean {
    const f = slot === 1 ? this.p1 : this.p2;
    if (!f) return false;
    for (const v of this.vfxList) {
      if (v.kind === 'PPT' && v.ownerSlot !== slot && !v.hitDone) {
        if (Math.abs(v.x - f.x) < 260) return true;
      }
      if (v.kind === 'FIRE_PILLAR' && v.ownerSlot !== slot) {
        if (Math.abs(v.x - f.x) < 120) return true;
      }
      if (v.kind === 'RAT' && v.ownerSlot !== slot && !v.hitDone && v.delay <= 0) {
        if (Math.abs(v.x - f.x) < 220) return true;
      }
      if (v.kind === 'MIGUEL' && v.ownerSlot !== slot && v.hitsRemaining > 0) {
        if (Math.abs(v.x - f.x) < 300) return true;
      }
      if (v.kind === 'WHIRLPOOL' && v.ownerSlot !== slot) {
        if (Math.abs(v.x - f.x) < 240) return true;
      }
      if (v.kind === 'LASER_SHOT' && v.ownerSlot !== slot && !v.hitDone) {
        if (Math.hypot(v.x - f.x, v.y - (f.y - 110)) < 270) return true;
      }
      if (v.kind === 'CARAMELO' && v.ownerSlot !== slot && v.hitsRemaining > 0) {
        if (Math.abs(v.x - f.x) < 320) return true;
      }
      if (v.kind === 'SONIC_WAVE' && v.ownerSlot !== slot && !v.hitDone) {
        if (Math.abs(v.x - f.x) < 280) return true;
      }
      if (v.kind === 'WIND_CONE' && v.ownerSlot !== slot) {
        if (Math.abs(v.x - f.x) < 340) return true;
      }
      if (v.kind === 'EVICTION_WAVE' && v.ownerSlot !== slot && !v.hitDone) {
        if (Math.abs(v.x - f.x) < 300) return true;
      }
      if (v.kind === 'CODE_SOLO' && v.ownerSlot !== slot && v.hitsLanded < v.maxHits) {
        if (Math.abs(v.x - f.x) < 340) return true;
      }
    }
    return false;
  }

  // =========================================================================
  // FIGHTER CONTROLS & STATE MACHINE
  // =========================================================================

  private updateFighter(
    f: RuntimeFighter,
    inp: PlayerInputState,
    dt: number
  ): void {
    // Absolute K.O. invariant: hp <= 0 must NEVER stay standing/guarding
    if (f.hp <= 0 && f.action !== 'KO') {
      this.forceFighterKO(f, -f.facing as 1 | -1);
    }

    const leftBound = this.getStageLeftBound();
    const rightBound = this.getStageRightBound();

    f.actionTimer += dt;
    f.superArmor = this.hasSuperArmor(f);
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    if (f.armorFlashTimer > 0) {
      f.armorFlashTimer = Math.max(0, f.armorFlashTimer - dt);
    }
    if (f.canCancelWindow > 0) {
      f.canCancelWindow = Math.max(0, f.canCancelWindow - dt);
    }

    // Recover squash & stretch smoothly
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 16);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 16);

    if (f.comboResetTimer > 0) {
      f.comboResetTimer -= dt;
      if (f.comboResetTimer <= 0) {
        f.comboCount = 0;
      }
    }

    // Clear whirlpool spin cleanly whenever fighter lands or recovers
    if (f.grounded && Math.abs(f.spinAngle) > 0.001) {
      f.spinAngle = 0;
    }

    // Special 1: Will's Broom Rush ("LIMPEZA DO CORREDOR") continuous horizontal sweep
    if (f.action === 'SPECIAL_1' && f.config.id === 'will') {
      f.broomHitCooldown = Math.max(0, f.broomHitCooldown - dt);
      const speed = 920;
      f.vx = f.broomDir * speed;
      f.x += f.vx * dt;

      // Spawn sweeping dust & sparkle trail
      if (Math.random() < 0.65) {
        this.particles.push({
          x: f.x + f.broomDir * 48,
          y: this.getGroundY() - 12 - Math.random() * 24,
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
        (f.broomDir === 1 && f.x >= rightBound - 20) ||
        (f.broomDir === -1 && f.x <= leftBound + 20);
      f.x = Math.max(leftBound, Math.min(rightBound, f.x));

      if (hitWall || f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.action = 'IDLE';
        f.actionTimer = 0;
      }
      return;
    }

    // Special 1: Caio's Stamp Lunge ("CLIENTE SATISFEITO") — explosive ~260px forward dash
    if (f.action === 'SPECIAL_1' && f.config.id === 'caio') {
      if (f.actionTimer <= 0.26) {
        f.vx = f.stampDashDir * 1000;
        f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
        if (Math.random() < 0.55) {
          this.particles.push({
            x: f.x - f.stampDashDir * 24,
            y: this.getGroundY() - 10 - Math.random() * 18,
            vx: -f.stampDashDir * (120 + Math.random() * 120),
            vy: -30 - Math.random() * 70,
            size: 6 + Math.random() * 5,
            color: Math.random() < 0.5 ? '#ef4444' : '#f8fafc',
            alpha: 0.9,
            life: 0,
            maxLife: 0.24,
            gravity: 240,
            shape: 'square',
          });
        }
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

    // Super (Special 2): Angolek's "VOO RASANTE" — airborne horizontal dive across the arena!
    if (f.action === 'SPECIAL_2' && f.config.id === 'angolek') {
      f.diveHitCooldown = Math.max(0, f.diveHitCooldown - dt);
      const speed = 1160;
      f.vx = f.diveDir * speed;
      f.x += f.vx * dt;
      f.y = f.diveBaseY - 54 + Math.sin(f.actionTimer * 32) * 4;
      f.grounded = false;

      // Spotted feathers & speed wind stream trailing behind Angolek
      if (Math.random() < 0.8) {
        this.particles.push({
          x: f.x - f.diveDir * 44,
          y: f.y - 68 + (Math.random() - 0.5) * 48,
          vx: -f.diveDir * (140 + Math.random() * 160),
          vy: (Math.random() - 0.5) * 140,
          size: 7 + Math.random() * 5,
          color:
            Math.random() < 0.55
              ? '#334155'
              : Math.random() < 0.6
                ? '#f8fafc'
                : '#facc15',
          alpha: 0.95,
          life: 0,
          maxLife: 0.42,
          gravity: 160,
          shape: 'feather',
        });
      }

      const hitWall =
        (f.diveDir === 1 && f.x >= rightBound - 20) ||
        (f.diveDir === -1 && f.x <= leftBound + 20);
      f.x = Math.max(leftBound, Math.min(rightBound, f.x));

      if (hitWall || f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.vy = 0;
        f.y = this.getGroundY();
        f.grounded = true;
        f.scaleX = 1.12;
        f.scaleY = 0.88;
        f.action = 'IDLE';
        f.actionTimer = 0;
        this.playSfx('land');
      }
      return;
    }

    // Super (Special 2): Miguel's "BOOST DE CAFEÍNA" — Phase 1 coffee power-up (~420ms) + Phase 2 4-punch golden aura dash barrage (~750ms)
    if (f.action === 'SPECIAL_2' && f.config.id === 'miguel') {
      const PHASE1_END = 0.42;
      if (f.actionTimer < PHASE1_END) {
        f.vx = 0;
        if (!f.caffeineAuraPlayed && f.actionTimer >= 0.12) {
          f.caffeineAuraPlayed = true;
          this.playSfx('miguelCaffeineAura');
          this.triggerShake(0.18, 5);
        }
        // Rising golden energy sparks from Miguel's feet during coffee power-up
        if (Math.random() < 0.65) {
          this.particles.push({
            x: f.x + (Math.random() - 0.5) * 86,
            y: f.y - 6 - Math.random() * 24,
            vx: (Math.random() - 0.5) * 45,
            vy: -160 - Math.random() * 190,
            size: 5 + Math.random() * 5,
            color: Math.random() < 0.65 ? '#facc15' : '#fef08a',
            alpha: 0.95,
            life: 0,
            maxLife: 0.34,
            gravity: -60,
            shape: 'square',
          });
        }
      } else {
        // Phase 2: 4 rapid dash punches alternating [7] -> [5] -> [7] -> [5]
        const phase2Time = f.actionTimer - PHASE1_END;
        const targetStep = Math.min(4, Math.floor(phase2Time / 0.1875) + 1);
        if (targetStep > f.caffeinePunchStep) {
          f.caffeinePunchStep = targetStep;
          f.caffeineStepHitDone = false;
          const isFinisher = targetStep === 4;
          f.vx = f.caffeineDir * (isFinisher ? 780 : 650);
          f.scaleX = isFinisher ? 1.16 : 1.08;
          f.scaleY = isFinisher ? 0.9 : 0.95;
          this.playSfx('miguelCaffeinePunch');
          this.triggerShake(isFinisher ? 0.22 : 0.1, isFinisher ? 8 : 4);

          // Golden horizontal dash/impact trail in front of Miguel's fist
          this.vfxList.push({
            id: this.nextVfxId++,
            kind: 'CAFFEINE_TRAIL',
            x: f.x + f.caffeineDir * (isFinisher ? 104 : 88),
            y: f.y - 124,
            facing: f.caffeineDir,
            age: 0,
            duration: isFinisher ? 0.24 : 0.17,
            scale: isFinisher ? 1.28 : 1.0,
          });
        }

        // Smooth dash forward + trail sparks
        f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
        f.vx *= Math.max(0, 1 - dt * 5.8);
        if (Math.random() < 0.7) {
          this.particles.push({
            x: f.x - f.caffeineDir * 22 + (Math.random() - 0.5) * 32,
            y: f.y - 20 - Math.random() * 140,
            vx: -f.caffeineDir * (130 + Math.random() * 160),
            vy: -40 - Math.random() * 80,
            size: 5 + Math.random() * 5,
            color: Math.random() < 0.55 ? '#facc15' : '#f97316',
            alpha: 0.95,
            life: 0,
            maxLife: 0.26,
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
        f.caffeineStepHitDone = false;
      }
      return;
    }

    // Busy states (attacks, hurt, guard, specials, ko)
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
      // Apply knockback / air physics during busy state
      this.applyPhysics(f, dt, f.action === 'HURT' ? 1400 : 1900);

      // Arcade Hit-Cancel & Special-Cancel window (~240ms after connecting a normal hit — NEVER on whiff!)
      if (
        (f.action === 'PUNCH' || f.action === 'KICK' || f.action === 'HEAVY') &&
        f.moveHasHit &&
        f.canCancelWindow > 0
      ) {
        // 1. Special Cancel (PUNCH, KICK, Agachado+KICK, or HEAVY -> Special 1 / Super)
        if (f.grounded && f.meter >= 100 && InputManager.isSuperRequested(inp)) {
          this.triggerSuperSpecial(f);
          return;
        }
        if (f.grounded && f.meter >= 50 && inp.justPressed.special) {
          this.triggerSpecial1(f);
          return;
        }

        // 2. Normal Target-Combo Chain Cancel
        if (f.action === 'PUNCH') {
          if (inp.justPressed.kick) {
            this.startNormalMove(f, 'KICK', f.config.moves.kick, true, inp.held.down);
            return;
          }
          if (inp.justPressed.punch && f.chainPunchCount < 2) {
            this.startNormalMove(f, 'PUNCH', f.config.moves.punch, true, false);
            return;
          }
        } else if (f.action === 'KICK') {
          if (f.grounded && inp.justPressed.heavy) {
            this.startNormalMove(f, 'HEAVY', f.config.moves.heavy, true, false);
            return;
          }
        }
      }

      if (f.action !== 'KO' && f.action !== 'VICTORY') {
        if (f.actionTimer >= f.actionDuration) {
          f.action = f.grounded ? 'IDLE' : 'JUMP';
          f.actionTimer = 0;
          f.canCancelWindow = 0;
          f.chainPunchCount = 0;
          f.crouchKickActive = false;
          if (f.grounded) f.spinAngle = 0;
        }
      }
      return;
    }

    // Check Special 2 (Super) — 100% meter
    if (f.grounded && f.meter >= 100 && InputManager.isSuperRequested(inp)) {
      this.triggerSuperSpecial(f);
      return;
    }

    // Check Special 1 — 50% meter
    if (f.grounded && f.meter >= 50 && inp.justPressed.special) {
      this.triggerSpecial1(f);
      return;
    }

    // Normal Attacks (grounded or air)
    if (inp.justPressed.heavy && f.grounded) {
      this.startNormalMove(f, 'HEAVY', f.config.moves.heavy, false, false);
      return;
    }
    if (inp.justPressed.kick) {
      this.startNormalMove(f, 'KICK', f.config.moves.kick, false, inp.held.down);
      return;
    }
    if (inp.justPressed.punch) {
      this.startNormalMove(f, 'PUNCH', f.config.moves.punch, false, false);
      return;
    }

    // Jump
    if (f.grounded && inp.justPressed.up) {
      f.grounded = false;
      f.vy = f.config.jumpVelocity;
      f.vx = inp.held.right
        ? f.config.walkSpeed * 0.92
        : inp.held.left
          ? -f.config.walkSpeed * 0.92
          : 0;
      f.action = 'JUMP';
      f.actionTimer = 0;
      f.scaleX = 0.86;
      f.scaleY = 1.15;
      this.playSfx('jump');
      this.applyPhysics(f, dt, 0);
      return;
    }

    // Grounded movement / crouch
    if (f.grounded) {
      if (inp.held.down) {
        f.vx = 0;
        f.action = 'CROUCH';
      } else if (inp.held.right && !inp.held.left) {
        f.vx = f.config.walkSpeed;
        f.action = f.facing === 1 ? 'WALK_FWD' : 'WALK_BACK';
        f.walkAnimTime += dt;
      } else if (inp.held.left && !inp.held.right) {
        f.vx = -f.config.walkSpeed;
        f.action = f.facing === -1 ? 'WALK_FWD' : 'WALK_BACK';
        f.walkAnimTime += dt;
      } else {
        f.vx = 0;
        f.action = 'IDLE';
      }
      f.x = Math.max(leftBound, Math.min(rightBound, f.x + f.vx * dt));
    } else {
      // Mid-air slight drift
      this.applyPhysics(f, dt, 0);
      f.action = 'JUMP';
    }
  }

  private updateFighterPhysicsOnly(f: RuntimeFighter, dt: number): void {
    if (f.hp <= 0 && f.action !== 'KO') {
      f.action = 'KO';
      f.spinAngle = 0;
      f.canCancelWindow = 0;
    }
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
    f: RuntimeFighter,
    dt: number,
    groundFriction: number
  ): void {
    const leftBound = this.getStageLeftBound();
    const rightBound = this.getStageRightBound();
    f.x += f.vx * dt;
    f.x = Math.max(leftBound, Math.min(rightBound, f.x));

    if (!f.grounded) {
      f.vy += GRAVITY * dt;
      f.y += f.vy * dt;
      const groundY = this.getGroundY();
      if (f.y >= groundY) {
        f.y = groundY;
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

  private resolveFighterPushbox(a: RuntimeFighter, b: RuntimeFighter): void {
    const leftBound = this.getStageLeftBound();
    const rightBound = this.getStageRightBound();

    // Allow Angolek's VOO RASANTE super dive to sweep cleanly without pushbox snag
    const isAngolekDive =
      (a.action === 'SPECIAL_2' && a.config.id === 'angolek') ||
      (b.action === 'SPECIAL_2' && b.config.id === 'angolek');

    // Only separate when both are near ground level so jump-overs work cleanly
    if (!isAngolekDive && Math.abs(a.y - b.y) <= 105) {
      const minDist = 82;
      const dx = b.x - a.x;
      const absDx = Math.abs(dx);
      if (absDx < minDist) {
        const push = (minDist - absDx) * 0.5;
        const dir = dx >= 0 ? 1 : -1;
        a.x = Math.max(leftBound, Math.min(rightBound, a.x - dir * push));
        b.x = Math.max(leftBound, Math.min(rightBound, b.x + dir * push));
      }
    }

    // On wide arenas, cap maximum horizontal separation so neither fighter leaves the viewport
    if (this.stageWorldWidth > CANVAS_WIDTH) {
      const dxAfter = b.x - a.x;
      const absAfter = Math.abs(dxAfter);
      if (absAfter > MAX_FIGHTER_SEPARATION) {
        const excess = (absAfter - MAX_FIGHTER_SEPARATION) * 0.5;
        const dir = dxAfter >= 0 ? 1 : -1;
        a.x = Math.max(leftBound, Math.min(rightBound, a.x + dir * excess));
        b.x = Math.max(leftBound, Math.min(rightBound, b.x - dir * excess));
      }
    }
  }

  private startNormalMove(
    f: RuntimeFighter,
    action: 'PUNCH' | 'KICK' | 'HEAVY',
    spec: MoveSpec,
    isCancel = false,
    isCrouchKick = false
  ): void {
    f.action = action;
    // Slightly snappier transition when chain-canceling on hit
    f.actionTimer = isCancel ? spec.startup * 0.35 : 0;
    f.actionDuration = spec.startup + spec.active + spec.recovery;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    f.crouchKickActive = action === 'KICK' && isCrouchKick && f.grounded;
    if (action === 'PUNCH') {
      f.chainPunchCount = isCancel ? f.chainPunchCount + 1 : 1;
    } else {
      f.chainPunchCount = 0;
    }
    if (f.grounded) {
      f.vx = f.facing * (action === 'HEAVY' ? 145 : isCancel ? 78 : 50);
    }
    this.playSfx('whiff');
  }

  // =========================================================================
  // SPECIAL MOVES IMPLEMENTATION (FAITHFUL TO SPEC)
  // =========================================================================

  private triggerSpecial1(f: RuntimeFighter): void {
    f.meter = Math.max(0, f.meter - 50);
    f.action = 'SPECIAL_1';
    f.actionTimer = 0;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.crouchKickActive = false;
    f.vx = 0;

    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;

    if (f.config.id === 'will') {
      // WILL ROCHA — Especial 1: "LIMPEZA DO CORREDOR"
      f.actionDuration = 1.25;
      f.broomHitCooldown = 0;
      f.broomHitsLanded = 0;
      f.broomDir = f.facing;
      f.scaleX = 1.12;
      f.scaleY = 0.92;
      this.playSfx('broom');
      this.triggerShake(0.25, 6);
    } else if (f.config.id === 'gabriel') {
      // GABRIEL — Especial 1: "PRAGA URBANA"
      // Pose slot 8 (flute), invokes a wave of 5 giant rats hugging the ground!
      f.actionDuration = 0.72;
      const gy = this.getGroundY();
      const originX =
        f.facing === 1
          ? Math.max(camLeft - 75, f.x - 140)
          : Math.min(camRight + 75, f.x + 140);
      for (let i = 0; i < 5; i++) {
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'RAT',
          ownerSlot: f.slot,
          x: originX - f.facing * (i * 42),
          y: gy + 4,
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
      // CAIO — Especial 1: "CLIENTE SATISFEITO"
      // Pose slot 8 (giant stamp), explosive ~260px lunge forward with heavy hit-stop!
      f.actionDuration = 0.56;
      f.stampDashDir = f.facing;
      f.stampSoundPlayed = false;
      f.scaleX = 1.14;
      f.scaleY = 0.9;
      this.playSfx('whiff');
      this.triggerShake(0.14, 5);
    } else if (f.config.id === 'edgar') {
      // EDGAR — Especial 1: "CIRCUITO FECHADO"
      // Pose slot 8 (smartphone), spawns 3 CCTV cameras (left, top center, right) with 350ms red laser lock-on!
      f.actionDuration = 0.72;
      const target = this.getPrimaryTargetPosition(f);
      const tx = target.x;
      const ty = target.y - (this.kwid.active ? 95 : 115);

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
          ownerSlot: f.slot,
          mount: cam.mount,
          x: cam.x,
          y: cam.y,
          facing: cam.facing,
          aimDuration: cam.aimDuration,
          age: 0,
          duration: cam.aimDuration + 0.38,
          targetX: tx,
          targetY: ty,
          fired: false,
        });
      }
      this.playSfx('cctvBeep');
      this.triggerShake(0.15, 4);
    } else if (f.config.id === 'angolek') {
      // ANGOLEK — Especial 1: "TÔ FRACO!"
      // Holds wide-open beak pose [8] and fires high-speed sonic wave across arena
      f.actionDuration = 0.48;
      f.scaleX = 1.1;
      f.scaleY = 0.94;
      const gy = this.getGroundY();
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'SONIC_WAVE',
        ownerSlot: f.slot,
        x: f.x + f.facing * 58,
        y: Math.min(gy - 92, f.y - 102),
        vx: f.facing * 1080,
        facing: f.facing,
        width: 128,
        height: 128,
        damage: this.kwid.active ? 18 : 15,
        hitDone: false,
        life: 1.8,
      });
      this.playSfx('toFraco');
      this.triggerShake(0.16, 5);
    } else if (f.config.id === 'vini') {
      // VINI — Especial 1: "ORDEM DE DESPEJO"
      // Pose slot 8 (slapping giant eviction notice forward), fires fast paper/stamp shockwave with huge knockback!
      f.actionDuration = 0.56;
      f.scaleX = 1.12;
      f.scaleY = 0.92;
      const gy = this.getGroundY();
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'EVICTION_WAVE',
        ownerSlot: f.slot,
        x: f.x + f.facing * 74,
        y: Math.min(gy - 96, f.y - 110),
        vx: f.facing * 1060,
        facing: f.facing,
        width: 168,
        height: 150,
        damage: this.kwid.active ? 20 : 16,
        hitDone: false,
        life: 1.8,
      });
      this.playSfx('evictionWave');
      this.triggerShake(0.18, 6);
    } else if (f.config.id === 'miguel') {
      // MIGUEL — Especial 1: "SOLO DE CÓDIGO"
      // Pose slot 8 (playing keyboard diagonally), fires piercing print("Hello World") code line (NEVER flipped horizontally!)
      f.actionDuration = 0.52;
      f.scaleX = 1.08;
      f.scaleY = 0.95;
      const gy = this.getGroundY();
      const codeCell = this.assets.miguelVfx[0];
      const drawH = 56; // ~1/4 of character height (~228px)
      const drawW = codeCell
        ? Math.round((codeCell.width / Math.max(1, codeCell.height)) * drawH)
        : 290;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CODE_SOLO',
        ownerSlot: f.slot,
        x: f.x + f.facing * Math.round(drawW * 0.34 + 48),
        y: Math.min(gy - 108, f.y - 122),
        vx: f.facing * 740,
        facing: f.facing,
        width: drawW,
        height: drawH,
        damage: this.kwid.active ? 8 : 6,
        hitsLanded: 0,
        maxHits: 4,
        hitCooldown: 0,
        life: 6.5,
      });
      this.playSfx('miguelCodeSolo');
      this.triggerShake(0.14, 4);
    } else {
      // PAULO — Especial 1: "PPT"
      f.actionDuration = 0.62;
      const startX = f.facing === 1 ? camLeft - 110 : camRight + 110;
      const gy = this.getGroundY();
      const heights = [gy - 195, gy - 135, gy - 225, gy - 95, gy - 165];
      const layers: Array<'back' | 'front'> = ['back', 'front', 'back', 'front', 'front'];

      for (let i = 0; i < 5; i++) {
        const staggerOffset = i * 165 * -f.facing;
        const slideIndex: 1 | 2 = i % 2 === 0 ? 1 : 2;
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'PPT',
          ownerSlot: f.slot,
          x: startX + staggerOffset,
          y: heights[i],
          vx: f.facing * 980,
          facing: f.facing,
          vfxIndex: slideIndex,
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

  private triggerSuperSpecial(f: RuntimeFighter): void {
    f.meter = 0;
    f.action = 'SPECIAL_2';
    f.superArmor = true;
    f.actionTimer = 0;
    f.moveHasHit = false;
    f.alreadyHitIds.clear();
    f.canCancelWindow = 0;
    f.chainPunchCount = 0;
    f.crouchKickActive = false;
    f.vx = 0;
    f.scaleX = 1.15;
    f.scaleY = 1.08;

    // Dramatic Super Freeze Flash
    this.superFreezeTimer = 0.44;
    this.superCasterSlot = f.slot;
    this.screenFlashAlpha = 0.65;
    this.screenFlashColor = f.config.accentColor;
    this.superFlashBanner = `SUPER! ${f.config.special2.name}!`;
    this.playSfx('super');
    this.triggerShake(0.35, 10);

    const targetPos = this.getPrimaryTargetPosition(f);
    const gy = this.getGroundY();
    const camLeft = this.cameraX;
    const camRight = this.cameraX + CANVAS_WIDTH;
    const leftBound = this.getStageLeftBound();
    const rightBound = this.getStageRightBound();

    if (f.config.id === 'will') {
      // WILL ROCHA — Super: "POMPO CLOUD"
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
          ownerSlot: f.slot,
          x: startX,
          y: startY,
          startX,
          startY,
          targetX: targetPos.x + Math.cos(angle) * 65,
          targetY: targetPos.y - 115 + Math.sin(angle) * 45,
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
      // GABRIEL — Super: "MIGUELITO"
      // Pose slot 9 (crouched with back turned calling Miguel), Miguel sprints from back edge!
      // Automatically stands back up (IDLE) once Miguel passes Gabriel!
      f.actionDuration = 1.05;
      this.playSfx('miguel');

      const startX = f.facing === 1 ? camLeft - 115 : camRight + 115;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'MIGUEL',
        ownerSlot: f.slot,
        x: startX,
        y: gy + 4,
        vx: f.facing * 1240,
        vy: 0,
        facing: f.facing,
        mode: 'GROUND',
        passedOwner: false,
        hitsRemaining: 2,
        hitCooldown: 0,
        age: 0,
        maxLife: 1.65,
      });
    } else if (f.config.id === 'caio') {
      // CAIO — Super: "CICLO PESADO"
      // Pose slot 9, invokes rumbling Industrial Washing Machine + Giant Water/Soap Whirlpool!
      f.actionDuration = 1.15;
      this.playSfx('whirlpool');

      const washerX = Math.max(
        leftBound + 20,
        Math.min(rightBound - 20, f.x + f.facing * 125)
      );
      const vortexX = this.kwid.active
        ? this.kwid.x
        : Math.max(
            leftBound + 70,
            Math.min(rightBound - 70, f.x + f.facing * 310)
          );

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WASHING_MACHINE',
        ownerSlot: f.slot,
        x: washerX,
        y: gy + 6,
        facing: f.facing,
        age: 0,
        duration: 1.72,
      });

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WHIRLPOOL',
        ownerSlot: f.slot,
        x: vortexX,
        y: gy + 8,
        vx: this.kwid.active ? 0 : f.facing * 88,
        facing: f.facing,
        age: 0,
        duration: 1.65,
        hitTimer: 0.08,
        hitsLanded: 0,
        maxHits: 6,
        finishedThrow: false,
      });
    } else if (f.config.id === 'edgar') {
      // EDGAR — Super: "VIGIA CARAMELO"
      // Pose slot 9 (holding belt out), Caramelo runs from behind Edgar, bites belt at Edgar's front & charges!
      f.actionDuration = 1.0;
      this.playSfx('caramelo');

      const startX = f.facing === 1 ? camLeft - 125 : camRight + 125;
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CARAMELO',
        ownerSlot: f.slot,
        x: startX,
        y: gy + 4,
        vx: f.facing * 980,
        facing: f.facing,
        phase: 'APPROACH',
        hitsRemaining: 2,
        hitCooldown: 0,
        age: 0,
        maxLife: 1.9,
      });
    } else if (f.config.id === 'angolek') {
      // ANGOLEK — Super: "VOO RASANTE"
      // Lifts ~54px above GROUND_Y in horizontal flying dive pose [9] with Wind Cone ahead & Feather Bursts!
      f.actionDuration = 0.95;
      f.diveDir = f.facing;
      f.diveHitCooldown = 0;
      f.diveHitsLanded = 0;
      f.diveBaseY = gy;
      f.y = gy - 54;
      f.grounded = false;
      this.playSfx('vooRasante');

      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'WIND_CONE',
        ownerSlot: f.slot,
        x: f.x + f.facing * 76,
        y: f.y - 64,
        facing: f.facing,
        age: 0,
        duration: 0.9,
      });
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'FEATHER_BURST',
        x: f.x - f.facing * 24,
        y: f.y - 72,
        age: 0,
        duration: 0.42,
        scale: 1.05,
        rotation: 0,
        vRot: 5.5,
      });
    } else if (f.config.id === 'vini') {
      // VINI — Super: "HABITE-SE!"
      // Pose slot 9 (hard hat throwing blueprint): 3-phase Blueprint -> Brick House (4 internal hits) -> Rubble Explosion!
      f.actionDuration = 1.05;
      const clampedX = Math.max(
        leftBound + 75,
        Math.min(rightBound - 75, targetPos.x)
      );
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'HABITESE',
        ownerSlot: f.slot,
        x: clampedX,
        y: gy + 6,
        facing: f.facing,
        isKwidTarget: this.kwid.active,
        age: 0,
        phase: 'BLUEPRINT',
        buildSoundPlayed: false,
        explodeSoundPlayed: false,
        houseHitsLanded: 0,
        houseHitTimer: 0.06,
        explosionHitDone: false,
      });
    } else if (f.config.id === 'miguel') {
      // MIGUEL — Super: "BOOST DE CAFEÍNA"
      // Phase 1 (~420ms): Pose [9] drinking coffee, bottle cap + splash [1] rises, Golden Aura [2] anchors to feet!
      // Phase 2 (~750ms): 4 rapid lunging punches alternating [7] -> [5] -> [7] -> [5] with golden dash trail [3] & big knockback on 4th hit!
      f.actionDuration = 1.18;
      f.caffeineDir = f.facing;
      f.caffeinePunchStep = 0;
      f.caffeineStepHitDone = false;
      f.caffeineAuraPlayed = false;
      this.playSfx('miguelCaffeineCap');

      // Bottle cap + coffee splash rising above Miguel's stainless bottle
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CAFFEINE_CAP',
        x: f.x + f.facing * 26,
        y: f.y - 186,
        vx: f.facing * 95,
        vy: -240,
        facing: f.facing,
        age: 0,
        duration: 0.46,
        rotation: 0,
        vRot: f.facing * 5.2,
      });

      // Super-Saiyan Golden Aura strictly anchored to Miguel's feet behind his body!
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'CAFFEINE_AURA',
        ownerSlot: f.slot,
        x: f.x,
        y: f.y + 6,
        age: 0,
        duration: 1.18,
      });
    } else {
      // PAULO — Super: "CHURRAS"
      f.actionDuration = 1.05;
      this.playSfx('churras');

      const offsets = [0, -95, 95];
      offsets.forEach((off, idx) => {
        const pillarX = Math.max(
          leftBound + 30,
          Math.min(rightBound - 30, targetPos.x + off)
        );
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'FIRE_PILLAR',
          ownerSlot: f.slot,
          x: pillarX,
          y: gy + 6,
          delay: idx * 0.14,
          age: 0,
          duration: 0.95,
          width: 145,
          maxHeight: 330 + (idx === 0 ? 50 : 0),
          hitInterval: 0.18,
          hitTimer: 0.04,
          hitsRemaining: idx === 0 ? 2 : 1,
          soundPlayed: false,
        });
      });
    }

    this.emitHud(true);
  }

  private getPrimaryTargetPosition(attacker: RuntimeFighter): {
    x: number;
    y: number;
  } {
    if (this.kwid.active) {
      return { x: this.kwid.x, y: this.kwid.y };
    }
    const opp = attacker.slot === 1 ? this.p2 : this.p1;
    if (opp) {
      return { x: opp.x, y: opp.y };
    }
    return { x: CANVAS_WIDTH / 2, y: this.getGroundY() };
  }

  // =========================================================================
  // COLLISION & DAMAGE SYSTEM
  // =========================================================================

  private checkFighterAttacks(attacker: RuntimeFighter, _dt: number): void {
    // 1. Will's Broom Rush continuous multi-hit hitbox
    if (attacker.action === 'SPECIAL_1' && attacker.config.id === 'will') {
      if (attacker.broomHitCooldown <= 0 && attacker.broomHitsLanded < 5) {
        const box = {
          left: attacker.broomDir === 1 ? attacker.x - 20 : attacker.x - 145,
          right: attacker.broomDir === 1 ? attacker.x + 145 : attacker.x + 20,
          top: attacker.y - 165,
          bottom: attacker.y,
        };
        const hit = this.applyAttackBoxToTargets(attacker, box, {
          damage: 6,
          knockbackX: 210,
          knockbackY: -90,
          hitstop: 0.045,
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

    // 1B. Caio's Stamp Lunge ("CLIENTE SATISFEITO") heavy impact hitbox
    if (attacker.action === 'SPECIAL_1' && attacker.config.id === 'caio') {
      if (
        !attacker.moveHasHit &&
        attacker.actionTimer >= 0.08 &&
        attacker.actionTimer <= 0.36
      ) {
        const box = {
          left:
            attacker.stampDashDir === 1 ? attacker.x - 10 : attacker.x - 168,
          right:
            attacker.stampDashDir === 1 ? attacker.x + 168 : attacker.x + 10,
          top: attacker.y - 195,
          bottom: attacker.y,
        };
        const hit = this.applyAttackBoxToTargets(attacker, box, {
          damage: this.kwid.active ? 26 : 20,
          knockbackX: 520,
          knockbackY: -220,
          hitstop: 0.09,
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
          const impactX = attacker.x + attacker.stampDashDir * 95;
          const impactY = attacker.y - 112;
          this.vfxList.push({
            id: this.nextVfxId++,
            kind: 'STAMP_MARK',
            x: impactX,
            y: impactY,
            age: 0,
            duration: 0.42,
            scale: 1.2,
          });
        }
      }
      return;
    }

    // 1C. Angolek's "VOO RASANTE" multi-hit airborne dive (5-6 fast hits)
    if (attacker.action === 'SPECIAL_2' && attacker.config.id === 'angolek') {
      if (attacker.diveHitCooldown <= 0 && attacker.diveHitsLanded < 6) {
        const box = {
          left: attacker.diveDir === 1 ? attacker.x - 45 : attacker.x - 135,
          right: attacker.diveDir === 1 ? attacker.x + 135 : attacker.x + 45,
          top: attacker.y - 165,
          bottom: attacker.y + 35,
        };
        const isFinal = attacker.diveHitsLanded >= 5;
        const hit = this.applyAttackBoxToTargets(attacker, box, {
          damage: this.kwid.active ? 7 : isFinal ? 8 : 5,
          knockbackX: isFinal ? 540 : 175,
          knockbackY: isFinal ? -320 : -110,
          hitstop: isFinal ? 0.08 : 0.032,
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
            y: attacker.y - 78,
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

    // 1D. Miguel's "BOOST DE CAFEÍNA" Phase 2 — 4-punch golden aura dash barrage ([7]->[5]->[7]->[5])
    if (attacker.action === 'SPECIAL_2' && attacker.config.id === 'miguel') {
      if (attacker.caffeinePunchStep >= 1 && !attacker.caffeineStepHitDone) {
        const isFinisher = attacker.caffeinePunchStep === 4;
        const reach = isFinisher ? 168 : 148;
        const box = {
          left:
            attacker.caffeineDir === 1 ? attacker.x - 16 : attacker.x - reach,
          right:
            attacker.caffeineDir === 1 ? attacker.x + reach : attacker.x + 16,
          top: attacker.y - 196,
          bottom: attacker.y + 8,
        };
        const hit = this.applyAttackBoxToTargets(attacker, box, {
          damage: this.kwid.active
            ? isFinisher
              ? 24
              : 15
            : isFinisher
              ? 15
              : 8,
          knockbackX: isFinisher ? 620 : 155,
          knockbackY: isFinisher ? -320 : 0,
          hitstop: isFinisher ? 0.095 : 0.042,
          hitstun: isFinisher ? 0.52 : 0.36,
          isHeavy: isFinisher,
          isSpecial: true,
          hitType: 'caffeinePunch',
        });
        if (hit !== 'none') {
          attacker.caffeineStepHitDone = true;
          this.triggerShake(isFinisher ? 0.28 : 0.12, isFinisher ? 12 : 6);
        }
      }
      return;
    }

    // 2. Standard melee moves (PUNCH, KICK, HEAVY)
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

    const isCrouchKick = attacker.action === 'KICK' && attacker.crouchKickActive;
    const rangeX = isCrouchKick ? spec.rangeX + 12 : spec.rangeX;
    const box = {
      left: attacker.facing === 1 ? attacker.x + 10 : attacker.x - rangeX,
      right: attacker.facing === 1 ? attacker.x + rangeX : attacker.x - 10,
      top: isCrouchKick ? attacker.y - 122 : attacker.y - spec.reachYTop,
      bottom: isCrouchKick
        ? attacker.y + 4
        : attacker.y - spec.reachYBottom + (attacker.grounded ? 35 : 65),
    };

    // Authentic CPS-2 / SFA3 frame timings (snappy isolated recovery + responsive ~240ms hit-cancel chains)
    const effectiveKnockbackX =
      attacker.action === 'PUNCH'
        ? Math.min(spec.knockbackX, 112)
        : attacker.action === 'KICK'
          ? Math.min(spec.knockbackX, 142)
          : spec.knockbackX;

    const outcome = this.applyAttackBoxToTargets(attacker, box, {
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
      // Open ~240ms hit-cancel window ONLY when PUNCH, KICK, or HEAVY connects cleanly (never on whiff!)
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

  private getComboDamageScale(hitNumber: number): number {
    if (hitNumber <= 1) return 1.0;
    if (hitNumber === 2) return 0.85;
    if (hitNumber === 3) return 0.7;
    return 0.55;
  }

  private hasSuperArmor(f: RuntimeFighter): boolean {
    return f.action === 'SPECIAL_2' && f.hp > 0;
  }

  private forceFighterKO(defender: RuntimeFighter, pushDir: 1 | -1): void {
    defender.hp = 0;
    defender.action = 'KO';
    defender.superArmor = false;
    defender.armorFlashTimer = 0;
    defender.actionTimer = 0;
    defender.actionDuration = 0;
    defender.canCancelWindow = 0;
    defender.chainPunchCount = 0;
    defender.crouchKickActive = false;
    defender.spinAngle = 0;
    defender.hitFlashTimer = 0.16;
    defender.scaleX = 0.88;
    defender.scaleY = 1.12;
    defender.vx = pushDir * 310;
    defender.vy = -340;
    defender.grounded = false;
    this.hitstopTimer = 0.14;
    this.slowMoTimer = 0.9;
    this.triggerShake(0.45, 13);
    this.screenFlashAlpha = 0.7;
    this.screenFlashColor = '#ffffff';
  }

  private applyAttackBoxToTargets(
    attacker: RuntimeFighter,
    box: { left: number; right: number; top: number; bottom: number },
    hitInfo: {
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
  ): 'hit' | 'block' | 'none' {
    if (this.kwid.active) {
      const kwidHalfW = KWID_TARGET_WIDTH * 0.45;
      const kwidBox = {
        left: this.kwid.x - kwidHalfW,
        right: this.kwid.x + kwidHalfW,
        top: this.kwid.y - 185,
        bottom: this.kwid.y,
      };
      if (this.boxesOverlap(box, kwidBox)) {
        const kwidId = 99;
        if (!hitInfo.isSpecial || hitInfo.hitType === 'stamp') {
          if (attacker.alreadyHitIds.has(kwidId)) return 'none';
          attacker.alreadyHitIds.add(kwidId);
        } else {
          const nowSec = performance.now() / 1000;
          const lastT = attacker.lastSpecialHitTime.get(kwidId) ?? -10;
          const minGap = hitInfo.hitType === 'codeSolo' ? 0.095 : 0.12;
          if (nowSec - lastT < minGap) return 'none';
          attacker.lastSpecialHitTime.set(kwidId, nowSec);
        }
        const sparkX =
          (Math.max(box.left, kwidBox.left) + Math.min(box.right, kwidBox.right)) *
          0.5;
        const sparkY =
          (Math.max(box.top, kwidBox.top) + Math.min(box.bottom, kwidBox.bottom)) *
          0.5;
        this.damageKwid(attacker, hitInfo, sparkX, sparkY);
        return 'hit';
      }
      return 'none';
    }

    const defender = attacker.slot === 1 ? this.p2 : this.p1;
    if (!defender || defender.action === 'KO' || defender.hp <= 0) return 'none';

    const scaleFactor = 1 + (defender.config.scale - 1) * 0.45;
    const defHeight =
      defender.action === 'CROUCH'
        ? Math.round(145 * scaleFactor)
        : Math.round(220 * scaleFactor);
    const defHalfW = Math.round(48 * Math.sqrt(scaleFactor));
    const defBox = {
      left: defender.x - defHalfW,
      right: defender.x + defHalfW,
      top: defender.y - defHeight,
      bottom: defender.y,
    };

    if (!this.boxesOverlap(box, defBox)) return 'none';

    if (!hitInfo.isSpecial || hitInfo.hitType === 'stamp') {
      if (attacker.alreadyHitIds.has(defender.slot)) return 'none';
      attacker.alreadyHitIds.add(defender.slot);
    } else {
      const nowSec = performance.now() / 1000;
      const lastT = attacker.lastSpecialHitTime.get(defender.slot) ?? -10;
      const minGap = hitInfo.hitType === 'codeSolo' ? 0.095 : 0.12;
      if (nowSec - lastT < minGap) return 'none';
      attacker.lastSpecialHitTime.set(defender.slot, nowSec);
    }

    const sparkX =
      (Math.max(box.left, defBox.left) + Math.min(box.right, defBox.right)) * 0.5;
    const sparkY =
      (Math.max(box.top, defBox.top) + Math.min(box.bottom, defBox.bottom)) * 0.5;

    return this.applyHitToFighter(attacker, defender, hitInfo, sparkX, sparkY);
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

  private isHoldingBack(f: RuntimeFighter): boolean {
    const inp = f.slot === 1 ? this.input.p1 : this.p2?.isCpu ? null : this.input.p2;
    if (f.isCpu) {
      // CPU signals blocking by walking back or crouch-blocking
      return f.action === 'WALK_BACK' || f.action === 'GUARD';
    }
    if (!inp) return false;
    return f.facing === 1 ? inp.held.left : inp.held.right;
  }

  private applyHitToFighter(
    attacker: RuntimeFighter,
    defender: RuntimeFighter,
    hitInfo: {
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
    },
    sparkX: number,
    sparkY: number
  ): 'hit' | 'block' {
    const canBlock =
      defender.grounded &&
      (defender.action === 'IDLE' ||
        defender.action === 'WALK_BACK' ||
        defender.action === 'CROUCH' ||
        defender.action === 'GUARD') &&
      this.isHoldingBack(defender);

    const pushDir: 1 | -1 = attacker.x <= defender.x ? 1 : -1;

    if (canBlock) {
      // Defense: 75% damage reduction, blocks knockback — EXCEPT lethal chip ALWAYS breaks guard into K.O.!
      const chipDamage = Math.max(1, Math.round(hitInfo.damage * 0.25));
      defender.hp = Math.max(0, defender.hp - chipDamage);

      if (defender.hp <= 0) {
        // Guard Break K.O. — immediately drop defender to KO (slot [12]) with knockback fall!
        this.forceFighterKO(defender, pushDir);
        this.playSfx('heavy');
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'HIT_SPARK',
          x: sparkX,
          y: sparkY,
          age: 0,
          duration: 0.17,
          scale: 1.35,
          rotation: Math.random() * Math.PI * 2,
          isGuard: false,
        });
        this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
        this.emitHud(true);
        return 'hit';
      }

      const blockstunDuration =
        hitInfo.blockstun ??
        (hitInfo.isHeavy ? 0.21 : hitInfo.isSpecial ? 0.17 : 0.135);
      defender.action = 'GUARD';
      defender.actionTimer = 0;
      defender.actionDuration = blockstunDuration;
      defender.vx = pushDir * 85; // Tiny block pushback only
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
        y: sparkY,
        age: 0,
        duration: 0.16,
        scale: 0.85,
        rotation: Math.random() * Math.PI,
        isGuard: true,
      });
      this.emitHud(false);
      return 'block';
    }

    // SUPER ARMOR (all 8 fighters during 100% Super SPECIAL_2):
    // Uninterruptible (no hitStun, no knockback, no cancel!), takes 50% damage, golden-white ~105ms flash + metallic clang SFX.
    // Exception: if reduced damage drops hp <= 0, fighter immediately falls into K.O. normally!
    if (this.hasSuperArmor(defender)) {
      const armorDamage = Math.max(1, Math.round(hitInfo.damage * 0.5));
      defender.hp = Math.max(0, defender.hp - armorDamage);
      attacker.score += armorDamage * 30;
      if (!hitInfo.isSpecial) {
        attacker.meter = Math.min(
          100,
          attacker.meter + (hitInfo.meterGainHit ?? 9)
        );
      }

      if (defender.hp <= 0) {
        this.forceFighterKO(defender, pushDir);
        this.playSfx('heavy');
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'HIT_SPARK',
          x: sparkX,
          y: sparkY,
          age: 0,
          duration: 0.175,
          scale: 1.35,
          rotation: Math.random() * Math.PI * 2,
        });
        this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
        this.emitHud(true);
        return 'hit';
      }

      // Absorbed by Super Armor — keep Super animation & velocity 100% uninterrupted!
      defender.armorFlashTimer = 0.105;
      this.hitstopTimer = Math.max(
        this.hitstopTimer,
        Math.min(hitInfo.hitstop, 0.045)
      );
      this.triggerShake(0.09, 4);
      this.playSfx('superArmor');
      this.vfxList.push({
        id: this.nextVfxId++,
        kind: 'HIT_SPARK',
        x: sparkX,
        y: sparkY,
        age: 0,
        duration: 0.15,
        scale: 1.05,
        rotation: Math.random() * Math.PI * 2,
      });
      this.spawnHitParticles(sparkX, sparkY, 'superArmor', pushDir);
      this.emitHud(false);
      return 'hit';
    }

    // Clean hit! Track true combo chain + progressive damage scaling (100% / 85% / 70% / 55%)
    const continuingTrueCombo =
      defender.action === 'HURT' || !defender.grounded;
    if (!continuingTrueCombo) {
      attacker.comboCount = 0;
    }
    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.25;

    const scaledDamage = Math.max(
      1,
      Math.round(hitInfo.damage * this.getComboDamageScale(attacker.comboCount))
    );

    defender.hp = Math.max(0, defender.hp - scaledDamage);
    defender.hitFlashTimer = 0.12;
    defender.scaleX = 0.88;
    defender.scaleY = 1.12;
    defender.canCancelWindow = 0;
    defender.chainPunchCount = 0;
    defender.crouchKickActive = false;

    if (!hitInfo.isSpecial) {
      attacker.meter = Math.min(
        100,
        attacker.meter + (hitInfo.meterGainHit ?? 9)
      );
    }
    defender.meter = Math.min(100, defender.meter + Math.round(scaledDamage * 0.85));

    attacker.score += scaledDamage * 30;

    if (defender.hp <= 0) {
      this.forceFighterKO(defender, pushDir);
    } else {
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
        this.triggerShake(0.18, hitInfo.isHeavy ? 9 : 6);
      }
    }

    // SFX by hit type
    if (
      hitInfo.hitType === 'heavy' ||
      hitInfo.hitType === 'fire' ||
      hitInfo.hitType === 'miguel' ||
      hitInfo.hitType === 'caramelo' ||
      hitInfo.hitType === 'toFraco' ||
      hitInfo.hitType === 'eviction' ||
      hitInfo.hitType === 'habitese' ||
      (hitInfo.hitType === 'caffeinePunch' && hitInfo.isHeavy)
    ) {
      this.playSfx('heavy');
    } else if (hitInfo.hitType === 'stamp') {
      // Dedicated stamp slam SFX plays from Caio Special 1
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

    // Hit Spark sprite (vfx[4])
    this.vfxList.push({
      id: this.nextVfxId++,
      kind: 'HIT_SPARK',
      x: sparkX,
      y: sparkY,
      age: 0,
      duration: hitInfo.isHeavy ? 0.175 : 0.16,
      scale: hitInfo.isHeavy ? 1.35 : 0.95,
      rotation: Math.random() * Math.PI * 2,
    });

    // Impact particle burst
    this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
    this.emitHud(false);
    return 'hit';
  }

  private damageKwid(
    attacker: RuntimeFighter,
    hitInfo: {
      damage: number;
      hitstop: number;
      isHeavy: boolean;
      isSpecial: boolean;
      meterGainHit?: number;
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
    },
    sparkX: number,
    sparkY: number
  ): void {
    if (this.kwid.hp <= 0) return;

    if (attacker.comboResetTimer <= 0) {
      attacker.comboCount = 0;
    }
    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.25;

    const scaledDamage = Math.max(
      1,
      Math.round(hitInfo.damage * this.getComboDamageScale(attacker.comboCount))
    );

    const prevStage = this.kwid.stage;
    this.kwid.hp = Math.max(0, this.kwid.hp - scaledDamage);
    this.kwid.hitFlashTimer = 0.11;
    this.kwid.shakeTimer = 0.15;
    this.kwid.shakeIntensity = hitInfo.isHeavy ? 9 : 5;

    // Update Kwid damage stage: 100-76% (0), 75-41% (1), 40-1% (2), 0% (3)
    const pct = (this.kwid.hp / this.kwid.maxHp) * 100;
    if (this.kwid.hp <= 0) {
      this.kwid.stage = 3;
    } else if (pct <= 40) {
      this.kwid.stage = 2;
    } else if (pct <= 75) {
      this.kwid.stage = 1;
    } else {
      this.kwid.stage = 0;
    }

    // Points + combo + meter
    let pts = scaledDamage * 25;
    if (hitInfo.isHeavy) pts += 100;
    if (hitInfo.isSpecial) pts += 120;
    if (this.kwid.stage > prevStage) {
      pts += 500; // Stage break bonus!
      this.triggerShake(0.3, 12);
    }
    if (this.kwid.hp <= 0) {
      pts += 1000; // Finisher bonus!
    }
    attacker.score += pts;

    if (!hitInfo.isSpecial) {
      attacker.meter = Math.min(
        100,
        attacker.meter + (hitInfo.meterGainHit ?? 10)
      );
    }

    this.hitstopTimer = Math.max(this.hitstopTimer, hitInfo.hitstop * 0.85);
    this.triggerShake(hitInfo.isHeavy ? 0.2 : 0.1, hitInfo.isHeavy ? 8 : 4);

    if (this.kwid.hp <= 0) {
      this.playSfx('kwidExplode');
      this.screenFlashAlpha = 0.78;
      this.screenFlashColor = '#fed7aa';
      this.triggerShake(0.55, 16);
      this.spawnKwidDebris(this.kwid.x, this.kwid.y - 90, 34);
    } else {
      this.playSfx(hitInfo.isHeavy || hitInfo.isSpecial ? 'kwidHeavy' : 'kwidHit');
      this.spawnKwidDebris(sparkX, sparkY, hitInfo.isHeavy ? 14 : 8);
    }

    this.vfxList.push({
      id: this.nextVfxId++,
      kind: 'HIT_SPARK',
      x: sparkX,
      y: sparkY,
      age: 0,
      duration: hitInfo.isHeavy ? 0.175 : 0.16,
      scale: hitInfo.isHeavy ? 1.4 : 1.0,
      rotation: Math.random() * Math.PI * 2,
    });
    this.emitHud(false);
  }

  // =========================================================================
  // VFX & KWID UPDATES
  // =========================================================================

  private updateHitSparksRealTime(rawDt: number): void {
    if (this.vfxList.length === 0) return;
    let removed = false;
    for (const v of this.vfxList) {
      if (v.kind === 'HIT_SPARK') {
        v.age += rawDt;
        if (v.age >= v.duration) removed = true;
      }
    }
    if (removed) {
      this.vfxList = this.vfxList.filter(
        (v) => v.kind !== 'HIT_SPARK' || v.age < v.duration
      );
    }
  }

  private updateVfx(dt: number): void {
    const next: VfxEntity[] = [];

    for (const v of this.vfxList) {
      if (v.kind === 'HIT_SPARK') {
        // Aged and pruned in real-time by updateHitSparksRealTime
        if (v.age < v.duration) next.push(v);
        continue;
      }

      if (v.kind === 'PPT') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - v.width * 0.44,
            right: v.x + v.width * 0.44,
            top: v.y - v.height * 0.44,
            bottom: v.y + v.height * 0.44,
          };
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: v.damage,
            knockbackX: 190,
            knockbackY: 0,
            hitstop: 0.032,
            hitstun: 0.26,
            isHeavy: false,
            isSpecial: true,
            hitType: 'ppt',
          });
          if (hit !== 'none') {
            v.hitDone = true;
            // Slide bursts into chart confetti
            this.spawnHitParticles(v.x, v.y, 'ppt', v.facing);
          }
        }

        const offScreen =
          (v.facing === 1 && v.x > this.stageWorldWidth + 220) ||
          (v.facing === -1 && v.x < -220);
        if (!v.hitDone && !offScreen && v.life > 0) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'PIGEON') {
        v.life += dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (!owner) continue;

        const targetPos = this.getPrimaryTargetPosition(owner);
        const cx = targetPos.x;
        const cy = targetPos.y - 115;

        if (v.life < 0.38) {
          // Swoop in fast from screen edges
          const t = Math.min(1, v.life / 0.38);
          const ease = 1 - Math.pow(1 - t, 3);
          const prevX = v.x;
          v.x = v.startX + (cx + Math.cos(v.orbitAngle) * v.orbitRadius - v.startX) * ease;
          v.y = v.startY + (cy + Math.sin(v.orbitAngle) * 55 - v.startY) * ease;
          v.facing = v.x >= prevX ? 1 : -1;
        } else if (v.life < v.maxLife - 0.35) {
          // Furious diving swarm circling around target
          v.orbitAngle += dt * 9.5;
          const dive = Math.sin(v.life * 14 + v.phase * 10);
          const desiredX = cx + Math.cos(v.orbitAngle) * (v.orbitRadius * (0.45 + 0.55 * Math.abs(dive)));
          const desiredY = cy + Math.sin(v.orbitAngle * 1.4) * 72;
          v.facing = desiredX >= v.x ? 1 : -1;
          v.x += (desiredX - v.x) * Math.min(1, dt * 14);
          v.y += (desiredY - v.y) * Math.min(1, dt * 14);

          // Spawn feathers
          if (Math.random() < 0.25) {
            this.particles.push({
              x: v.x,
              y: v.y,
              vx: -v.facing * (35 + Math.random() * 55),
              vy: 20 + Math.random() * 45,
              size: 7,
              color: Math.random() < 0.5 ? '#e2e8f0' : '#94a3b8',
              alpha: 0.95,
              life: 0,
              maxLife: 0.65,
              gravity: 40,
              shape: 'feather',
            });
          }

          // Deal frantic swarm hit
          v.hitTimer -= dt;
          if (v.hitsRemaining > 0 && v.hitTimer <= 0) {
            v.hitsRemaining -= 1;
            const hitBox = {
              left: v.x - 58,
              right: v.x + 58,
              top: v.y - 58,
              bottom: v.y + 58,
            };
            const hit = this.applyAttackBoxToTargets(owner, hitBox, {
              damage: 5,
              knockbackX: 75,
              knockbackY: -60,
              hitstop: 0.03,
              hitstun: 0.32,
              isHeavy: false,
              isSpecial: true,
              hitType: 'pigeon',
            });
            if (hit !== 'none') {
              this.triggerShake(0.14, 7);
            }
          }
        } else {
          // Fly away upward
          v.x += v.facing * 680 * dt;
          v.y -= 520 * dt;
        }

        if (v.life < v.maxLife) {
          next.push(v);
        }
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

        // Erupt rising embers
        if (Math.random() < 0.7) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * v.width * 0.7,
            y: v.y - Math.random() * 140,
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

        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (owner && v.hitsRemaining > 0) {
          v.hitTimer -= dt;
          if (v.hitTimer <= 0 && v.age < v.duration * 0.72) {
            v.hitTimer = v.hitInterval;
            v.hitsRemaining -= 1;
            const currentH =
              v.maxHeight * Math.min(1, v.age / 0.14);
            const box = {
              left: v.x - v.width * 0.48,
              right: v.x + v.width * 0.48,
              top: v.y - currentH,
              bottom: v.y,
            };
            this.applyAttackBoxToTargets(owner, box, {
              damage: 9,
              knockbackX: 140,
              knockbackY: -310,
              hitstop: 0.055,
              hitstun: 0.38,
              isHeavy: true,
              isSpecial: true,
              hitType: 'fire',
            });
          }
        }

        if (v.age < v.duration) {
          next.push(v);
        }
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
        const gy = this.getGroundY();
        v.y = gy + 4;

        // Scurry dust puffs
        if (Math.random() < 0.35) {
          this.particles.push({
            x: v.x - v.facing * 26,
            y: gy - 6,
            vx: -v.facing * (60 + Math.random() * 70),
            vy: -25 - Math.random() * 45,
            size: 5,
            color: '#cbd5e1',
            alpha: 0.85,
            life: 0,
            maxLife: 0.24,
            gravity: 220,
            shape: 'square',
          });
        }

        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (!v.hitDone && owner) {
          const box = {
            left: v.x - 44,
            right: v.x + 44,
            top: gy - 72,
            bottom: gy + 4,
          };
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: 5,
            knockbackX: 115,
            knockbackY: 0,
            hitstop: 0.03,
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

        const offScreen =
          (v.facing === 1 && v.x > this.stageWorldWidth + 160) ||
          (v.facing === -1 && v.x < -160);
        if (!v.hitDone && !offScreen && v.age < 2.4) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'MIGUEL') {
        v.age += dt;
        v.hitCooldown = Math.max(0, v.hitCooldown - dt);
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        const opp = v.ownerSlot === 1 ? this.p2 : this.p1;
        const gy = this.getGroundY();

        // Once Miguel passes Gabriel, Gabriel stands back up (IDLE) facing the rival!
        if (owner && !v.passedOwner) {
          const passed =
            (v.facing === 1 && v.x >= owner.x + 25) ||
            (v.facing === -1 && v.x <= owner.x - 25);
          if (passed) {
            v.passedOwner = true;
            if (owner.action === 'SPECIAL_2') {
              owner.action = 'IDLE';
              owner.actionTimer = 0;
              const target = this.getPrimaryTargetPosition(owner);
              owner.facing = target.x >= owner.x ? 1 : -1;
            }
          }
        }

        // Anti-Air Intelligence: if opponent jumps (y < groundY - 35), Miguel leaps diagonally upward to intercept!
        if (
          v.mode === 'GROUND' &&
          !this.kwid.active &&
          opp &&
          opp.action !== 'KO' &&
          opp.y < gy - 35
        ) {
          const aheadOfMiguel = (opp.x - v.x) * v.facing > -60;
          if (aheadOfMiguel && Math.abs(opp.x - v.x) < 460) {
            v.mode = 'ANTI_AIR';
            const aimX = opp.x + opp.vx * 0.1;
            const aimY = opp.y - 105;
            const dx = aimX - v.x;
            const dy = aimY - (v.y - 45);
            const len = Math.max(1, Math.hypot(dx, dy));
            const speed = 1360;
            v.vx = (dx / len) * speed;
            v.vy = Math.min(-340, (dy / len) * speed);
            v.facing = v.vx >= 0 ? 1 : -1;
            this.playSfx('miguel');
          }
        }

        v.x += v.vx * dt;
        v.y += v.vy * dt;

        // Speed trail particles
        if (Math.random() < 0.65) {
          this.particles.push({
            x: v.x - v.facing * 35,
            y: v.y - 36 + (Math.random() - 0.5) * 32,
            vx: -v.facing * (120 + Math.random() * 140),
            vy: -30 - Math.random() * 60,
            size: 6 + Math.random() * 5,
            color: Math.random() < 0.5 ? '#ffffff' : '#a3e635',
            alpha: 0.9,
            life: 0,
            maxLife: 0.25,
            gravity: 160,
            shape: 'square',
          });
        }

        if (owner && v.hitsRemaining > 0 && v.hitCooldown <= 0) {
          const box =
            v.mode === 'ANTI_AIR'
              ? {
                  left: v.x - 75,
                  right: v.x + 75,
                  top: v.y - 135,
                  bottom: v.y + 15,
                }
              : {
                  left: v.x - 72,
                  right: v.x + 72,
                  top: v.y - 120,
                  bottom: v.y + 6,
                };
          const isFinalHit = v.hitsRemaining === 1;
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: this.kwid.active ? 17 : 14,
            knockbackX: isFinalHit ? 470 : 180,
            knockbackY: isFinalHit ? -360 : -140,
            hitstop: isFinalHit ? 0.08 : 0.04,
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

        const offScreen =
          v.x > this.stageWorldWidth + 220 ||
          v.x < -220 ||
          v.y < -180 ||
          v.y > CANVAS_HEIGHT + 160;
        if (!offScreen && v.age < v.maxLife) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'WASHING_MACHINE') {
        v.age += dt;
        // Sudsy water droplets flying off rumbling industrial washing machine
        if (Math.random() < 0.5) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * 110,
            y: v.y - 60 - Math.random() * 90,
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
        if (v.age < v.duration) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'WHIRLPOOL') {
        const leftBound = this.getStageLeftBound();
        const rightBound = this.getStageRightBound();
        v.age += dt;
        v.x = Math.max(
          leftBound + 60,
          Math.min(rightBound - 60, v.x + v.vx * dt)
        );
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        const opp = v.ownerSlot === 1 ? this.p2 : this.p1;
        const gy = this.getGroundY();

        // Abundant white & light-blue pixel soap bubbles spiraling out!
        if (Math.random() < 0.85) {
          const angle = Math.random() * Math.PI * 2;
          this.particles.push({
            x: v.x + Math.cos(angle) * (40 + Math.random() * 75),
            y: gy - 30 - Math.random() * 240,
            vx: Math.cos(angle) * 110 + (Math.random() - 0.5) * 60,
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

        // Suction pull + airborne spin on rival fighter (NEVER pulls/spins a fighter in Super Armor or guarding!)
        if (
          !this.kwid.active &&
          opp &&
          opp.action !== 'KO' &&
          !this.hasSuperArmor(opp) &&
          !this.isHoldingBack(opp) &&
          !v.finishedThrow
        ) {
          const dx = v.x - opp.x;
          if (Math.abs(dx) < 350 && v.age < v.duration - 0.2) {
            const pullStrength = Math.abs(dx) < 145 ? 11 : 4.8;
            opp.x = Math.max(
              leftBound,
              Math.min(rightBound, opp.x + dx * Math.min(1, dt * pullStrength))
            );
            if (Math.abs(dx) < 150 && v.hitsLanded > 0) {
              // Lift into the air and spin inside the soap tornado!
              const desiredY = gy - 125 + Math.sin(v.age * 16) * 28;
              opp.y += (desiredY - opp.y) * Math.min(1, dt * 10);
              opp.vy = -40;
              opp.grounded = false;
              opp.spinAngle += dt * 17;
            }
          }
        }

        // Multi-hit spin cycle (5-6 hits, final hit hurls opponent far away!)
        if (owner && v.hitsLanded < v.maxHits && v.age < v.duration - 0.16) {
          v.hitTimer -= dt;
          if (v.hitTimer <= 0) {
            const box = {
              left: v.x - 135,
              right: v.x + 135,
              top: gy - 315,
              bottom: gy + 10,
            };
            const isFinal = v.hitsLanded === v.maxHits - 1;
            const hit = this.applyAttackBoxToTargets(owner, box, {
              damage: this.kwid.active ? 6 : isFinal ? 9 : 4,
              knockbackX: isFinal ? 620 : 18,
              knockbackY: isFinal ? -440 : -110,
              hitstop: isFinal ? 0.085 : 0.025,
              hitstun: isFinal ? 0.52 : 0.34,
              isHeavy: isFinal,
              isSpecial: true,
              hitType: 'whirlpool',
            });
            if (hit !== 'none') {
              v.hitsLanded += 1;
              v.hitTimer = 0.2;
              this.triggerShake(isFinal ? 0.28 : 0.1, isFinal ? 12 : 5);
              if (isFinal) {
                v.finishedThrow = true;
                if (
                  opp &&
                  opp.action !== 'KO' &&
                  hit === 'hit' &&
                  !this.hasSuperArmor(opp)
                ) {
                  opp.spinAngle = 0;
                  opp.vx = v.facing * 620;
                  opp.vy = -440;
                  opp.grounded = false;
                }
              }
            } else {
              v.hitTimer = 0.06;
            }
          }
        }

        if (v.age >= v.duration) {
          if (opp && Math.abs(opp.spinAngle) > 0.01) {
            opp.spinAngle = 0;
            if (!this.hasSuperArmor(opp)) {
              opp.vx = v.facing * 420;
              opp.vy = -320;
            }
          }
        } else {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'STAMP_MARK') {
        v.age += dt;
        if (v.age < v.duration) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CCTV_CAM') {
        v.age += dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (owner && !v.fired) {
          // Continuously track opponent with the red laser sight during lock-on!
          const target = this.getPrimaryTargetPosition(owner);
          v.targetX = target.x;
          v.targetY = target.y - (this.kwid.active ? 95 : 115);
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
            const angle = Math.atan2(dy, dx);

            this.vfxList.push({
              id: this.nextVfxId++,
              kind: 'LASER_SHOT',
              ownerSlot: v.ownerSlot,
              x: lensX,
              y: lensY,
              vx: (dx / len) * speed,
              vy: (dy / len) * speed,
              angle,
              hitDone: false,
              life: 1.4,
            });
            this.playSfx('laser');
            this.triggerShake(0.1, 4);
          }
        }

        if (v.age < v.duration) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'LASER_SHOT') {
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.life -= dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;

        if (Math.random() < 0.6) {
          this.particles.push({
            x: v.x,
            y: v.y,
            vx: -v.vx * 0.08 + (Math.random() - 0.5) * 60,
            vy: -v.vy * 0.08 + (Math.random() - 0.5) * 60,
            size: 5,
            color: Math.random() < 0.5 ? '#ef4444' : '#fca5a5',
            alpha: 0.95,
            life: 0,
            maxLife: 0.18,
            gravity: 0,
            shape: 'square',
          });
        }

        if (!v.hitDone && owner) {
          const box = {
            left: v.x - 34,
            right: v.x + 34,
            top: v.y - 34,
            bottom: v.y + 34,
          };
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: this.kwid.active ? 9 : 7,
            knockbackX: 165,
            knockbackY: -60,
            hitstop: 0.035,
            hitstun: 0.27,
            isHeavy: false,
            isSpecial: true,
            hitType: 'laser',
          });
          if (hit !== 'none') {
            v.hitDone = true;
          }
        }

        const offScreen =
          v.x < -140 ||
          v.x > this.stageWorldWidth + 140 ||
          v.y < -140 ||
          v.y > CANVAS_HEIGHT + 140;
        if (!v.hitDone && !offScreen && v.life > 0) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CARAMELO') {
        v.age += dt;
        v.hitCooldown = Math.max(0, v.hitCooldown - dt);
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        const gy = this.getGroundY();
        v.y = gy + 4;

        // Phase 1 -> Phase 2: Upon reaching the front of Edgar, Caramelo bites the belt and blasts forward!
        if (v.phase === 'APPROACH' && owner) {
          const reachedFront =
            (v.facing === 1 && v.x >= owner.x + 52) ||
            (v.facing === -1 && v.x <= owner.x - 52);
          if (reachedFront) {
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

        // Explosive golden/dust sprint particles during belt charge
        if (Math.random() < (v.phase === 'BELT_CHARGE' ? 0.85 : 0.45)) {
          this.particles.push({
            x: v.x - v.facing * 52,
            y: gy - 18 - Math.random() * 85,
            vx: -v.facing * (140 + Math.random() * 190),
            vy: -40 - Math.random() * 110,
            size: 6 + Math.random() * 6,
            color:
              v.phase === 'BELT_CHARGE' && Math.random() < 0.55
                ? '#f59e0b'
                : '#fde68a',
            alpha: 0.95,
            life: 0,
            maxLife: 0.3,
            gravity: 220,
            shape: 'square',
          });
        }

        // Giant unstoppable hitbox (hits grounded AND mid-jump opponents + Kwid!)
        if (
          v.phase === 'BELT_CHARGE' &&
          owner &&
          v.hitsRemaining > 0 &&
          v.hitCooldown <= 0
        ) {
          const box = {
            left: v.x - 108,
            right: v.x + 108,
            top: gy - 230,
            bottom: gy + 6,
          };
          const isFinal = v.hitsRemaining === 1;
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: this.kwid.active ? 19 : 15,
            knockbackX: isFinal ? 600 : 210,
            knockbackY: isFinal ? -360 : -150,
            hitstop: isFinal ? 0.085 : 0.04,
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

        const offScreen =
          (v.facing === 1 && v.x > this.stageWorldWidth + 240) ||
          (v.facing === -1 && v.x < -240);
        if (!offScreen && v.age < v.maxLife) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'SONIC_WAVE') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;

        if (Math.random() < 0.65) {
          this.particles.push({
            x: v.x - v.facing * 24,
            y: v.y + (Math.random() - 0.5) * 76,
            vx: -v.facing * (90 + Math.random() * 120),
            vy: (Math.random() - 0.5) * 90,
            size: 5 + Math.random() * 4,
            color: Math.random() < 0.55 ? '#38bdf8' : '#facc15',
            alpha: 0.9,
            life: 0,
            maxLife: 0.24,
            gravity: 0,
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
          const hit = this.applyAttackBoxToTargets(owner, box, {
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

        const offScreen =
          (v.facing === 1 && v.x > this.stageWorldWidth + 180) ||
          (v.facing === -1 && v.x < -180);
        if (!v.hitDone && !offScreen && v.life > 0) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'WIND_CONE') {
        v.age += dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (
          owner &&
          owner.action === 'SPECIAL_2' &&
          owner.config.id === 'angolek'
        ) {
          v.facing = owner.diveDir;
          v.x = owner.x + owner.diveDir * 76;
          v.y = owner.y - 64;
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'FEATHER_BURST') {
        v.age += dt;
        v.rotation += v.vRot * dt;
        if (v.age < v.duration) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'EVICTION_WAVE') {
        v.x += v.vx * dt;
        v.life -= dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;

        // Fluttering notice papers & red stamp sparks trailing behind the wave
        if (Math.random() < 0.72) {
          this.particles.push({
            x: v.x - v.facing * 26 + (Math.random() - 0.5) * 24,
            y: v.y + (Math.random() - 0.5) * 86,
            vx: -v.facing * (85 + Math.random() * 140),
            vy: -40 + (Math.random() - 0.5) * 110,
            size: 6 + Math.random() * 5,
            color:
              Math.random() < 0.5
                ? '#fef3c7'
                : Math.random() < 0.65
                  ? '#ef4444'
                  : '#f97316',
            alpha: 0.95,
            life: 0,
            maxLife: 0.28,
            gravity: 160,
            shape: 'square',
          });
        }

        if (!v.hitDone && owner) {
          const box = {
            left: v.x - v.width * 0.44,
            right: v.x + v.width * 0.44,
            top: v.y - v.height * 0.46,
            bottom: v.y + v.height * 0.46,
          };
          const hit = this.applyAttackBoxToTargets(owner, box, {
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
            this.triggerShake(0.24, 11);
          }
        }

        const offScreen =
          (v.facing === 1 && v.x > this.stageWorldWidth + 200) ||
          (v.facing === -1 && v.x < -200);
        if (!v.hitDone && !offScreen && v.life > 0) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'HABITESE') {
        v.age += dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        const opp = v.ownerSlot === 1 ? this.p2 : this.p1;
        const gy = this.getGroundY();
        const leftBound = this.getStageLeftBound();
        const rightBound = this.getStageRightBound();

        const BLUEPRINT_END = 0.32;
        const HOUSE_END = 0.87;
        const TOTAL_END = 1.22;

        if (v.age < BLUEPRINT_END) {
          v.phase = 'BLUEPRINT';
          // Track opponent slightly during initial blueprint unroll, then snare them briefly (never interrupts Super Armor or Guard!)
          if (!v.isKwidTarget && opp && opp.action !== 'KO') {
            if (v.age < 0.09) {
              v.x = Math.max(
                leftBound + 75,
                Math.min(rightBound - 75, opp.x)
              );
            }
            if (
              !this.hasSuperArmor(opp) &&
              !this.isHoldingBack(opp) &&
              Math.abs(opp.x - v.x) < 135 &&
              opp.y > gy - 115
            ) {
              opp.x += (v.x - opp.x) * Math.min(1, dt * 14);
              opp.vx = 0;
              if (opp.grounded && opp.action !== 'HURT') {
                opp.action = 'HURT';
                opp.actionTimer = 0;
                opp.actionDuration = 0.24;
              }
            }
          }
          if (Math.random() < 0.55) {
            this.particles.push({
              x: v.x + (Math.random() - 0.5) * (v.isKwidTarget ? 280 : 180),
              y: gy - 6,
              vx: (Math.random() - 0.5) * 60,
              vy: -60 - Math.random() * 80,
              size: 5 + Math.random() * 4,
              color: Math.random() < 0.55 ? '#60a5fa' : '#ffffff',
              alpha: 0.9,
              life: 0,
              maxLife: 0.3,
              gravity: 80,
              shape: 'square',
            });
          }
        } else if (v.age < HOUSE_END) {
          v.phase = 'HOUSE';
          if (!v.buildSoundPlayed) {
            v.buildSoundPlayed = true;
            this.playSfx('habiteseBuild');
            this.triggerShake(0.22, 7);
          }

          // Keep opponent trapped inside the shaking brick house during construction (never traps Super Armor!)
          if (
            !v.isKwidTarget &&
            opp &&
            opp.action !== 'KO' &&
            !this.hasSuperArmor(opp)
          ) {
            if (Math.abs(opp.x - v.x) < 145) {
              opp.x += (v.x - opp.x) * Math.min(1, dt * 16);
              opp.vx = 0;
              if (opp.y < gy) {
                opp.y = Math.min(gy, opp.y + 420 * dt);
              }
            }
          }

          // Dust & brick chips flying from shaking house
          if (Math.random() < 0.65) {
            this.particles.push({
              x: v.x + (Math.random() - 0.5) * (v.isKwidTarget ? 300 : 190),
              y: gy - 40 - Math.random() * 140,
              vx: (Math.random() - 0.5) * 180,
              vy: -80 - Math.random() * 120,
              size: 5 + Math.random() * 5,
              color: Math.random() < 0.5 ? '#d97706' : '#e2e8f0',
              alpha: 0.9,
              life: 0,
              maxLife: 0.32,
              gravity: 540,
              shape: 'square',
            });
          }

          // 4 rapid internal hits inside the brick house (each >= 0.125s apart)
          if (owner && v.houseHitsLanded < 4) {
            v.houseHitTimer -= dt;
            if (v.houseHitTimer <= 0) {
              const halfW = v.isKwidTarget ? 195 : 132;
              const box = {
                left: v.x - halfW,
                right: v.x + halfW,
                top: gy - 245,
                bottom: gy + 10,
              };
              const hit = this.applyAttackBoxToTargets(owner, box, {
                damage: v.isKwidTarget ? 6 : 4,
                knockbackX: 8,
                knockbackY: 0,
                hitstop: 0.02,
                hitstun: 0.28,
                isHeavy: false,
                isSpecial: true,
                hitType: 'habitese',
              });
              if (hit !== 'none') {
                v.houseHitsLanded += 1;
                v.houseHitTimer = 0.13;
                this.triggerShake(0.12, 6);
              } else {
                v.houseHitTimer = 0.05;
              }
            }
          }
        } else {
          v.phase = 'EXPLOSION';
          if (!v.explodeSoundPlayed) {
            v.explodeSoundPlayed = true;
            this.playSfx('habiteseExplode');
            this.triggerShake(0.34, 14);
            this.screenFlashAlpha = 0.45;
            this.screenFlashColor = '#fed7aa';

            // Brick, roof tile & dust rubble explosion particles
            for (let i = 0; i < 22; i++) {
              const ang = Math.random() * Math.PI * 2;
              const spd = 160 + Math.random() * 380;
              this.particles.push({
                x: v.x + (Math.random() - 0.5) * 90,
                y: gy - 110 + (Math.random() - 0.5) * 90,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 190,
                size: 7 + Math.random() * 7,
                color:
                  i % 3 === 0
                    ? '#c2410c'
                    : i % 3 === 1
                      ? '#f59e0b'
                      : '#e2e8f0',
                alpha: 1,
                life: 0,
                maxLife: 0.55 + Math.random() * 0.35,
                gravity: 960,
                rotation: Math.random() * Math.PI * 2,
                vRot: (Math.random() - 0.5) * 14,
                shape: 'shard',
              });
            }
          }

          if (!v.explosionHitDone && owner) {
            v.explosionHitDone = true;
            const halfW = v.isKwidTarget ? 225 : 175;
            const box = {
              left: v.x - halfW,
              right: v.x + halfW,
              top: gy - 270,
              bottom: gy + 12,
            };
            this.applyAttackBoxToTargets(owner, box, {
              damage: v.isKwidTarget ? 18 : 12,
              knockbackX: 590,
              knockbackY: -395,
              hitstop: 0.09,
              hitstun: 0.52,
              isHeavy: true,
              isSpecial: true,
              hitType: 'habitese',
            });
          }
        }

        if (v.age < TOTAL_END) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CODE_SOLO') {
        v.x += v.vx * dt;
        v.life -= dt;
        if (v.hitCooldown > 0) v.hitCooldown = Math.max(0, v.hitCooldown - dt);
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;

        // Crisp cyan & yellow pixel sparks trailing the print("Hello World") code line
        if (Math.random() < 0.55) {
          this.particles.push({
            x: v.x + (Math.random() - 0.5) * v.width * 0.85,
            y: v.y + (Math.random() - 0.5) * v.height * 0.7,
            vx: -v.facing * (70 + Math.random() * 110),
            vy: (Math.random() - 0.5) * 75,
            size: 4 + Math.random() * 4,
            color: Math.random() < 0.55 ? '#22d3ee' : '#fde047',
            alpha: 0.9,
            life: 0,
            maxLife: 0.24,
            gravity: 40,
            shape: 'square',
          });
        }

        // Pierces through opponent / Kwid dealing 3 to 4 rapid hits (~110ms apart)
        if (owner && v.hitsLanded < v.maxHits && v.hitCooldown <= 0) {
          const box = {
            left: v.x - v.width * 0.46,
            right: v.x + v.width * 0.46,
            top: v.y - v.height * 0.55,
            bottom: v.y + v.height * 0.55,
          };
          const isFinalHit = v.hitsLanded >= v.maxHits - 1;
          const hit = this.applyAttackBoxToTargets(owner, box, {
            damage: v.damage,
            knockbackX: isFinalHit ? 310 : 72,
            knockbackY: isFinalHit ? -140 : 0,
            hitstop: isFinalHit ? 0.055 : 0.024,
            hitstun: isFinalHit ? 0.36 : 0.24,
            isHeavy: isFinalHit,
            isSpecial: true,
            hitType: 'codeSolo',
          });
          if (hit !== 'none') {
            v.hitsLanded += 1;
            v.hitCooldown = 0.11;
            this.triggerShake(isFinalHit ? 0.16 : 0.08, isFinalHit ? 6 : 3);
          }
        }

        const offScreen =
          (v.facing === 1 && v.x - v.width * 0.5 > this.stageWorldWidth + 180) ||
          (v.facing === -1 && v.x + v.width * 0.5 < -180);
        if (!offScreen && v.life > 0) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CAFFEINE_CAP') {
        v.age += dt;
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.vy += 520 * dt;
        v.rotation += v.vRot * dt;
        if (v.age < v.duration) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CAFFEINE_AURA') {
        v.age += dt;
        const owner = v.ownerSlot === 1 ? this.p1 : this.p2;
        if (owner) {
          // Strictly anchored to Miguel's feet every frame during Phase 1 & Phase 2!
          v.x = owner.x;
          v.y = owner.y + 6;
        }
        const stillActive =
          owner &&
          owner.action === 'SPECIAL_2' &&
          owner.config.id === 'miguel' &&
          v.age < v.duration;
        if (stillActive) {
          next.push(v);
        }
        continue;
      }

      if (v.kind === 'CAFFEINE_TRAIL') {
        v.age += dt;
        if (v.age < v.duration) {
          next.push(v);
        }
      }
    }

    this.vfxList = next;
  }

  private updateKwid(dt: number): void {
    if (!this.kwid.active) return;
    if (this.kwid.shakeTimer > 0) {
      this.kwid.shakeTimer = Math.max(0, this.kwid.shakeTimer - dt);
    }
    if (this.kwid.hitFlashTimer > 0) {
      this.kwid.hitFlashTimer = Math.max(0, this.kwid.hitFlashTimer - dt);
    }

    // Smoke & flames for damaged stages (stage 2 smoke, stage 3 fire + smoke)
    if (this.kwid.stage >= 2) {
      this.kwid.smokeTimer -= dt;
      if (this.kwid.smokeTimer <= 0) {
        this.kwid.smokeTimer = this.kwid.stage === 3 ? 0.045 : 0.11;
        this.particles.push({
          // Hood / engine is now on the LEFT side because the Kwid faces left!
          x: this.kwid.x - 85 + (Math.random() - 0.5) * 45,
          y: this.kwid.y - 105,
          vx: (Math.random() - 0.5) * 35,
          vy: -75 - Math.random() * 65,
          size: 12 + Math.random() * 14,
          color:
            this.kwid.stage === 3 && Math.random() < 0.48
              ? Math.random() < 0.5
                ? '#f97316'
                : '#facc15'
              : '#475569',
          alpha: 0.72,
          life: 0,
          maxLife: 0.75,
          gravity: -25,
          shape: 'smoke',
        });
      }
    }
  }

  private checkRoundEnd(): void {
    if (this.kwid.active) {
      if (this.kwid.hp <= 0) {
        this.roundPhase = 'ROUND_END';
        this.phaseTimer = 2.0;
        this.announcement = 'K.O.!';
        this.announcementSub = 'CARRO DA DIRETORIA DETONADO!';
        this.p1.action = 'VICTORY';
        if (this.p2) this.p2.action = 'VICTORY';
        this.playSfx('victory');
        this.emitHud(true);
      } else if (this.timer <= 0) {
        this.roundPhase = 'ROUND_END';
        this.phaseTimer = 1.8;
        this.announcement = 'TIME OVER!';
        this.announcementSub = 'FIM DA FASE BÔNUS';
        this.playSfx('ko');
        this.emitHud(true);
      }
      return;
    }

    if (!this.p2) return;

    const p1Dead = this.p1.hp <= 0;
    const p2Dead = this.p2.hp <= 0;

    if (!p1Dead && !p2Dead) return;

    // Stop red drain pulse immediately once someone hits K.O.
    this.tenthHourPulseFlash = 0;

    // Guarantee KO pose invariant on round end
    if (p1Dead && this.p1.action !== 'KO') {
      this.p1.action = 'KO';
      this.p1.vx = -this.p1.facing * 240;
      this.p1.spinAngle = 0;
      this.p1.canCancelWindow = 0;
    }
    if (p2Dead && this.p2.action !== 'KO') {
      this.p2.action = 'KO';
      this.p2.vx = -this.p2.facing * 240;
      this.p2.spinAngle = 0;
      this.p2.canCancelWindow = 0;
    }

    this.roundPhase = 'ROUND_END';
    this.phaseTimer = 2.4;
    this.perfectFlag = false;

    if (p1Dead && p2Dead) {
      this.announcement = 'DOUBLE K.O.!';
      this.announcementSub = this.tenthHourActive
        ? 'EMPATE NA 10ª HORA!'
        : 'EMPATE NA MESA ÚNICA';
      this.playSfx('ko');
    } else if (p2Dead) {
      this.p1.roundsWon += 1;
      this.p1.action = 'VICTORY';
      this.p1.vx = 0;
      const isPerfect = this.p1.hp >= this.p1.maxHp;
      this.perfectFlag = isPerfect;
      this.announcement = isPerfect ? 'PERFECT!' : 'K.O.!';
      this.announcementSub = `${this.p1.config.name} VENCE O ROUND!`;
      this.playSfx('ko');
    } else if (p1Dead) {
      this.p2.roundsWon += 1;
      this.p2.action = 'VICTORY';
      this.p2.vx = 0;
      const isPerfect = this.p2.hp >= this.p2.maxHp;
      this.perfectFlag = isPerfect;
      this.announcement = isPerfect ? 'PERFECT!' : 'K.O.!';
      this.announcementSub = `${this.p2.config.name} VENCE O ROUND!`;
      this.playSfx('ko');
    }

    this.emitHud(true);
  }

  private finishMatch(): void {
    if (this.matchFinishedEmitted) return;
    this.matchFinishedEmitted = true;
    this.roundPhase = 'MATCH_OVER';

    const emitResult = (res: MatchResult) => {
      if (this.online?.role === 'host') {
        this.sendHostSnapshot();
        this.online.net.send({ type: 'match_result', result: res });
      }
      this.onMatchFinish(res);
    };

    if (this.kwid.active) {
      const destroyed = this.kwid.hp <= 0;
      const remainingPct = Math.round((this.kwid.hp / this.kwid.maxHp) * 100);
      const timeRem = Math.ceil(this.timer);
      let grade: 'S' | 'A' | 'B' | 'C' = 'C';
      if (destroyed && timeRem >= 12) grade = 'S';
      else if (destroyed) grade = 'A';
      else if (remainingPct <= 40) grade = 'B';

      const winnerSlot: 1 | 2 | 'DRAW' | null =
        this.mode === 'BONUS_2P' && this.p2
          ? this.p1.score > this.p2.score
            ? 1
            : this.p2.score > this.p1.score
              ? 2
              : 'DRAW'
          : 1;

      emitResult({
        mode: this.mode,
        winnerSlot,
        winnerFighterId:
          winnerSlot === 2 && this.p2 ? this.p2.config.id : this.p1.config.id,
        winnerAltPalette:
          winnerSlot === 2 && this.p2
            ? this.p2.isAltPalette
            : this.p1.isAltPalette,
        perfectWin: destroyed && timeRem >= 12,
        roundsP1: 0,
        roundsP2: 0,
        kwidDestroyed: destroyed,
        kwidFinalStage: this.kwid.stage,
        kwidRemainingHpPct: remainingPct,
        timeRemaining: timeRem,
        p1Score: this.p1.score,
        p2Score: this.p2?.score ?? 0,
        p1FighterId: this.p1.config.id,
        p2FighterId: this.p2?.config.id ?? null,
        p1AltPalette: this.p1.isAltPalette,
        p2AltPalette: this.p2?.isAltPalette ?? false,
        grade,
      });
      return;
    }

    const p1Wins = this.p1.roundsWon;
    const p2Wins = this.p2?.roundsWon ?? 0;
    const winnerSlot: 1 | 2 | 'DRAW' =
      p1Wins > p2Wins ? 1 : p2Wins > p1Wins ? 2 : 'DRAW';
    const winner =
      winnerSlot === 1 ? this.p1 : winnerSlot === 2 ? this.p2 : null;

    const gy = this.getGroundY();
    const p1Pose: 'VICTORY' | 'KO' =
      winnerSlot === 1
        ? 'VICTORY'
        : winnerSlot === 2
          ? 'KO'
          : this.p1.hp > 0
            ? 'VICTORY'
            : 'KO';
    const p2Pose: 'VICTORY' | 'KO' =
      winnerSlot === 2
        ? 'VICTORY'
        : winnerSlot === 1
          ? 'KO'
          : (this.p2?.hp ?? 0) > 0
            ? 'VICTORY'
            : 'KO';

    this.playSfx('victory');

    emitResult({
      mode: this.mode,
      stageId: this.stageId,
      winnerSlot,
      winnerFighterId: winner?.config.id ?? this.p1.config.id,
      winnerAltPalette: winner?.isAltPalette ?? this.p1.isAltPalette,
      perfectWin: this.perfectFlag,
      roundsP1: p1Wins,
      roundsP2: p2Wins,
      kwidDestroyed: false,
      kwidFinalStage: 0,
      kwidRemainingHpPct: 100,
      timeRemaining: Math.ceil(this.timer),
      p1Score: this.p1.score,
      p2Score: this.p2?.score ?? 0,
      p1FighterId: this.p1.config.id,
      p2FighterId: this.p2?.config.id ?? null,
      p1AltPalette: this.p1.isAltPalette,
      p2AltPalette: this.p2?.isAltPalette ?? false,
      grade: 'S',
      finalScene: {
        stageId: this.stageId,
        cameraX: Math.round(this.cameraX),
        groundY: gy,
        p1: {
          fighterId: this.p1.config.id,
          x: Math.round(this.p1.x),
          y: gy,
          facing: this.p1.facing,
          isAltPalette: this.p1.isAltPalette,
          pose: p1Pose,
        },
        p2: this.p2
          ? {
              fighterId: this.p2.config.id,
              x: Math.round(this.p2.x),
              y: gy,
              facing: this.p2.facing,
              isAltPalette: this.p2.isAltPalette,
              pose: p2Pose,
            }
          : null,
      },
    });
  }

  // =========================================================================
  // PARTICLES & EFFECTS HELPERS
  // =========================================================================

  private triggerShake(duration: number, intensity: number): void {
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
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
        ? 14
        : 8;
    const colors =
      hitType === 'fire'
        ? ['#fde047', '#f97316', '#ef4444']
        : hitType === 'ppt'
          ? ['#38bdf8', '#f97316', '#ffffff']
          : hitType === 'pigeon'
            ? ['#ffffff', '#cbd5e1', '#94a3b8']
            : hitType === 'whirlpool'
              ? ['#ffffff', '#7dd3fc', '#38bdf8']
              : hitType === 'stamp' || hitType === 'laser' || hitType === 'eviction'
                ? ['#ef4444', '#fef3c7', '#f97316']
                : hitType === 'habitese'
                  ? ['#c2410c', '#f59e0b', '#e2e8f0']
                  : hitType === 'codeSolo'
                    ? ['#22d3ee', '#fde047', '#ffffff']
                    : hitType === 'superArmor'
                      ? ['#ffffff', '#fef08a', '#f59e0b']
                      : hitType === 'caffeinePunch'
                      ? ['#facc15', '#fef08a', '#f97316']
                      : hitType === 'caramelo' || hitType === 'miguel'
                        ? ['#fde047', '#f59e0b', '#ffffff']
                        : hitType === 'toFraco'
                          ? ['#38bdf8', '#facc15', '#ffffff']
                          : hitType === 'vooRasante'
                            ? ['#334155', '#f8fafc', '#facc15']
                            : ['#fef08a', '#fb923c', '#ffffff'];

    for (let i = 0; i < count; i++) {
      this.particles.push({
        x,
        y,
        vx: dir * (120 + Math.random() * 290) + (Math.random() - 0.5) * 180,
        vy: -140 - Math.random() * 220,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        alpha: 1,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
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

  private spawnKwidDebris(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const isGlass = i % 2 === 0;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 60,
        y: y + (Math.random() - 0.5) * 40,
        vx: (Math.random() - 0.5) * 520,
        vy: -220 - Math.random() * 340,
        size: isGlass ? 6 + Math.random() * 7 : 8 + Math.random() * 9,
        color: isGlass
          ? Math.random() < 0.5
            ? '#bae6fd'
            : '#e0f2fe'
          : Math.random() < 0.6
            ? '#f8fafc'
            : '#334155',
        alpha: 1,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        gravity: 1150,
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 14,
        shape: 'shard',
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
      if (p.rotation !== undefined && p.vRot !== undefined) {
        p.rotation += p.vRot * dt;
      }
      // Bounce debris off ground
      if (p.shape === 'shard' && p.y > KWID_GROUND_Y) {
        p.y = KWID_GROUND_Y;
        p.vy *= -0.35;
        p.vx *= 0.7;
      }
      p.alpha = 1 - p.life / p.maxLife;
      alive.push(p);
    }
    this.particles = alive;
  }

  private updateAmbientMotes(dt: number): void {
    if (this.kwid.active) return;
    for (const m of this.ambientMotes) {
      m.phase += dt * 2.4;
      if (m.kind === 'leaf') {
        m.x += m.vx * dt;
        m.y += (m.vy + Math.sin(m.phase) * 18) * dt;
        if (m.x > CANVAS_WIDTH + 24 || m.y > this.getGroundY() - 10) {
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
        if (m.y < 95) m.y = 560;
        if (m.y > 590) m.y = 110;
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
  // CRISP PIXEL-ART CANVAS RENDERER
  // =========================================================================

  private render(): void {
    const ctx = this.ctx;

    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    ctx.imageSmoothingEnabled = false;

    const camX = Math.round(this.cameraX);

    ctx.save();

    // Camera Shake offset (snapped to integer pixels to avoid sub-pixel jitter)
    let shakeOx = 0;
    let shakeOy = 0;
    if (this.shakeTimer > 0) {
      const mag = this.shakeIntensity * Math.min(1, this.shakeTimer * 4);
      shakeOx += Math.round((Math.random() - 0.5) * 2 * mag);
      shakeOy += Math.round((Math.random() - 0.5) * 2 * mag);
    }
    // 10ª HORA! subtle continuous building tremor (±1.5px to ±2px) while round is active
    if (
      this.tenthHourActive &&
      !this.kwid.active &&
      this.roundPhase === 'FIGHTING'
    ) {
      const t = performance.now() * 0.045;
      shakeOx += Math.round(Math.sin(t * 1.7) * 1.6 + Math.cos(t * 3.1) * 0.4);
      shakeOy += Math.round(Math.cos(t * 2.3) * 1.4);
    }
    if (shakeOx !== 0 || shakeOy !== 0) {
      ctx.translate(shakeOx, shakeOy);
    }

    // Horizontal camera pan for wide stages (0 for standard 16:9 stages)
    if (camX !== 0) {
      ctx.translate(-camX, 0);
    }

    // 1. Arena Background
    const bg = this.kwid.active
      ? this.assets.arenas.kwid
      : this.assets.arenas[this.stageId] ?? this.assets.arenas.escritorio;
    ctx.drawImage(bg, 0, 0, this.stageWorldWidth, CANVAS_HEIGHT);

    // Subtle stage-specific pixel-art atmospheric particles
    if (!this.kwid.active) {
      for (const m of this.ambientMotes) {
        if (m.kind === 'leaf') {
          const rx = Math.round(m.x);
          const ry = Math.round(m.y);
          const s = Math.round(m.size);
          const tilt = Math.sin(m.phase) >= 0 ? 1 : -1;
          ctx.save();
          ctx.globalAlpha = m.alpha;
          ctx.fillStyle = m.color ?? '#4ade80';
          ctx.fillRect(rx, ry, s, Math.max(2, Math.round(s * 0.55)));
          ctx.fillRect(
            rx + tilt * Math.max(2, Math.round(s * 0.5)),
            ry + Math.max(2, Math.round(s * 0.4)),
            Math.max(2, Math.round(s * 0.7)),
            Math.max(2, Math.round(s * 0.5))
          );
          ctx.restore();
        } else if (m.kind === 'firefly') {
          const pulse = 0.25 + (Math.sin(m.phase * 1.6) * 0.5 + 0.5) * 0.75;
          const rx = Math.round(m.x);
          const ry = Math.round(m.y);
          const s = Math.round(m.size);
          ctx.save();
          // Subtle outer pixel halo
          ctx.globalAlpha = m.alpha * pulse * 0.35;
          ctx.fillStyle = m.color ?? '#fde047';
          ctx.fillRect(rx - 2, ry - 2, s + 4, s + 4);
          // Crisp bright pixel core
          ctx.globalAlpha = m.alpha * pulse;
          ctx.fillStyle = '#fefce8';
          ctx.fillRect(rx, ry, s, s);
          ctx.restore();
        } else {
          ctx.fillStyle =
            m.kind === 'cold'
              ? `rgba(186, 230, 253, ${m.alpha.toFixed(2)})`
              : `rgba(254, 240, 138, ${m.alpha.toFixed(2)})`;
          ctx.fillRect(Math.round(m.x), Math.round(m.y), m.size, m.size);
        }
      }
    }

    // 10ª HORA! background-only tense darkening (BEHIND fighters so characters remain 100% lit!)
    if (this.tenthHourActive && !this.kwid.active) {
      ctx.fillStyle =
        this.tenthHourFreezeTimer > 0
          ? 'rgba(42, 0, 0, 0.46)'
          : 'rgba(25, 0, 0, 0.36)';
      ctx.fillRect(camX - 8, -8, CANVAS_WIDTH + 16, CANVAS_HEIGHT + 16);
    }

    // Super Freeze dark dramatic backdrop (covers visible viewport at camX)
    if (this.superFreezeTimer > 0) {
      ctx.fillStyle = 'rgba(4, 8, 22, 0.72)';
      ctx.fillRect(camX - 8, -8, CANVAS_WIDTH + 16, CANVAS_HEIGHT + 16);

      const caster =
        this.superCasterSlot === 1
          ? this.p1
          : this.superCasterSlot === 2
            ? this.p2
            : null;
      if (caster) {
        const ringT = 1 - this.superFreezeTimer / 0.44;
        const radius = 60 + ringT * 260;
        ctx.save();
        ctx.strokeStyle = caster.config.accentColor;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(caster.x, caster.y - 120, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(caster.x, caster.y - 120, radius * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Back-layer VFX (e.g. Paulo's PPT slides passing BEHIND him!)
    this.renderVfxLayer('back');

    // 3. Kwid Bonus Target (if active)
    if (this.kwid.active) {
      this.renderKwid();
    }

    // 4. Fighters (with ground shadows)
    this.renderFighterShadow(this.p1);
    if (this.p2) this.renderFighterShadow(this.p2);

    // Draw caster on top during super freeze
    if (this.p2 && this.superCasterSlot === 1) {
      this.renderFighter(this.p2);
      this.renderFighter(this.p1);
    } else {
      this.renderFighter(this.p1);
      if (this.p2) this.renderFighter(this.p2);
    }

    // 5. Front-layer VFX (front PPT slides, Pompo Cloud pigeons, Churras flames, Hit Sparks)
    this.renderVfxLayer('front');

    // 6. Particles
    this.renderParticles();

    // 7. Screen flash (Super / KO)
    if (this.screenFlashAlpha > 0) {
      ctx.fillStyle = this.screenFlashColor;
      ctx.globalAlpha = this.screenFlashAlpha * 0.55;
      ctx.fillRect(camX, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // 8. Crisp readable UI labels on main canvas (Bonus 2P player badges)
    if (this.mode === 'BONUS_2P') {
      this.renderSharpPlayerBadge(this.p1, camX);
      if (this.p2) this.renderSharpPlayerBadge(this.p2, camX);
    }
  }

  private renderSharpPlayerBadge(f: RuntimeFighter, camX = 0): void {
    const main = this.ctx;
    const sprites = this.assets.fighters[f.config.id];
    const cellIdx = this.getSpriteCellIndex(f);
    const cell = f.isAltPalette
      ? sprites.p2AltCells[cellIdx] ?? sprites.p2AltCells[0]
      : sprites.cells[cellIdx] ?? sprites.cells[0];
    const spriteScale = f.isAltPalette ? sprites.p2AltScale : sprites.scale;
    const drawH = cell ? Math.round(cell.height * spriteScale * f.scaleY) : 220;
    const drawBaseY = Math.round(f.y + 4);
    const screenX = Math.round(f.x - camX);
    const label = f.slot === 1 ? '1P' : '2P';

    main.save();
    main.font = 'bold 13px "Press Start 2P", monospace';
    main.textAlign = 'center';
    main.fillStyle = '#000000';
    main.fillText(label, screenX + 2, Math.round(drawBaseY - drawH - 12));
    main.fillStyle = f.slot === 1 ? '#38bdf8' : '#facc15';
    main.fillText(label, screenX, Math.round(drawBaseY - drawH - 14));
    main.restore();
  }

  private renderFighterShadow(f: RuntimeFighter): void {
    const ctx = this.ctx;
    const groundY = this.getGroundY();
    const heightAboveGround = Math.max(0, groundY - f.y);
    const factor = Math.max(0.4, 1 - heightAboveGround / 360);
    const isKoGrounded = f.action === 'KO' && f.grounded;
    const stanceScale = Math.sqrt(f.config.scale);
    const rx = (isKoGrounded ? 108 : 60) * stanceScale * factor;
    const ry = (isKoGrounded ? 15 : 13) * factor;
    const alpha = Math.max(0.18, 0.52 * factor);

    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(Math.round(f.x), groundY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private getSpriteCellIndex(f: RuntimeFighter): number {
    if (this.online?.role === 'guest') {
      const remoteIdx = f.slot === 1 ? this.remoteP1Frame : this.remoteP2Frame;
      if (remoteIdx !== null) return remoteIdx;
    }
    switch (f.action) {
      case 'IDLE':
        return 0;
      case 'WALK_FWD':
      case 'WALK_BACK':
        return Math.floor(f.walkAnimTime * 8) % 2 === 0 ? 1 : 2;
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
        if (f.config.id === 'miguel') {
          if (f.actionTimer < 0.42) return 9; // Phase 1: drinking coffee from stainless bottle
          const stepIdx = Math.min(3, Math.floor((f.actionTimer - 0.42) / 0.1875));
          return stepIdx % 2 === 0 ? 7 : 5; // Phase 2: 4-punch rush alternating [7]->[5]->[7]->[5]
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

  private renderFighter(f: RuntimeFighter): void {
    const ctx = this.ctx;
    const sprites = this.assets.fighters[f.config.id];
    const cellIdx = this.getSpriteCellIndex(f);
    const cell = f.isAltPalette
      ? sprites.p2AltCells[cellIdx]
      : sprites.cells[cellIdx];
    if (!cell) return;

    // Subtle breathing strictly via foot-anchored scaleY (1.0 -> 1.015), NEVER moving y!
    const idleBreathScaleY =
      f.grounded && f.action === 'IDLE'
        ? 1 + (Math.sin(performance.now() * 0.006 + f.slot) * 0.5 + 0.5) * 0.015
        : 1;

    const spriteScale = f.isAltPalette ? sprites.p2AltScale : sprites.scale;
    const drawW = Math.round(cell.width * spriteScale * f.scaleX);
    const drawH = Math.round(
      cell.height * spriteScale * f.scaleY * idleBreathScaleY
    );

    // Anchor bottom edge at f.y + 4 snapped to integer pixels so shoes overlap center of shadow cleanly
    const drawBaseX = Math.round(f.x);
    const drawBaseY = Math.round(f.y + 4);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(drawBaseX, drawBaseY);
    ctx.scale(f.facing, 1);

    // Hit white flash feedback
    if (f.hitFlashTimer > 0 && Math.floor(f.hitFlashTimer * 40) % 2 === 0) {
      ctx.filter = 'brightness(2.2) contrast(1.1)';
    }

    const drawCellSprite = (source: HTMLCanvasElement) => {
      if (Math.abs(f.spinAngle) > 0.01) {
        ctx.save();
        ctx.translate(0, Math.round(-drawH * 0.5));
        ctx.rotate(f.spinAngle);
        ctx.drawImage(
          source,
          Math.round(-drawW / 2),
          Math.round(-drawH / 2),
          drawW,
          drawH
        );
        ctx.restore();
      } else {
        // Bottom-center anchoring strictly at (0, 0)
        ctx.drawImage(source, Math.round(-drawW / 2), -drawH, drawW, drawH);
      }
    };

    drawCellSprite(cell.canvas);
    ctx.filter = 'none';

    // Super Armor hit flash (~105ms bright golden-white pixel-exact overlay — works on desktop & iOS Safari!)
    if (f.armorFlashTimer > 0 && f.action !== 'KO' && f.hp > 0) {
      if (!this.redTintCanvas) {
        this.redTintCanvas = document.createElement('canvas');
      }
      const tc = this.redTintCanvas;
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

    // 10ª HORA! soft pixel-exact red pulse tint on 1-HP/sec drain tick (~160ms, works on iOS Safari too!)
    if (
      this.tenthHourPulseFlash > 0 &&
      !this.kwid.active &&
      f.action !== 'KO' &&
      f.hp > 0
    ) {
      if (!this.redTintCanvas) {
        this.redTintCanvas = document.createElement('canvas');
      }
      const tc = this.redTintCanvas;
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
        tCtx.fillStyle = '#ef4444';
        tCtx.fillRect(0, 0, tc.width, tc.height);
        tCtx.globalCompositeOperation = 'source-over';

        const pulseAlpha =
          0.46 * Math.min(1, this.tenthHourPulseFlash / TENTH_HOUR_PULSE_DURATION);
        ctx.save();
        ctx.globalAlpha = pulseAlpha;
        drawCellSprite(tc);
        ctx.restore();
      }
    }

    // Guard shield arc feedback
    if (f.action === 'GUARD') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(32, -drawH * 0.55, 58, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderKwid(): void {
    const ctx = this.ctx;
    const baseCell = this.assets.kwid[0];
    const cell = this.assets.kwid[this.kwid.stage] ?? baseCell;
    if (!cell || !baseCell) return;

    const scale = KWID_TARGET_WIDTH / baseCell.width;
    const drawW = Math.round(cell.width * scale);
    const drawH = Math.round(cell.height * scale);

    // Rock-solid on asphalt; trembles only during brief ~150ms hit impact
    let ox = 0;
    let oy = 0;
    if (this.kwid.shakeTimer > 0) {
      const decay = Math.min(1, this.kwid.shakeTimer / 0.15);
      ox = Math.round((Math.random() - 0.5) * 2 * this.kwid.shakeIntensity * decay);
      oy = Math.round((Math.random() - 0.5) * 4 * decay);
    }

    // Wide dark oval shadow fixed firmly on KWID_GROUND_Y
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath();
    ctx.ellipse(
      Math.round(this.kwid.x),
      KWID_GROUND_Y,
      drawW * 0.48,
      20,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Base of Kwid tires anchored firmly at KWID_GROUND_Y + 6 overlapping the shadow
    // Flipped horizontally (scale(-1, 1)) so front hood faces LEFT toward P1 (classic SF2 bonus car!)
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(
      Math.round(this.kwid.x + ox),
      Math.round(KWID_GROUND_Y + 6 + oy)
    );
    ctx.scale(-1, 1);
    if (this.kwid.hitFlashTimer > 0) {
      ctx.filter = 'brightness(1.85)';
    }
    ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
    ctx.filter = 'none';
    ctx.restore();
  }

  private renderVfxLayer(layer: 'back' | 'front'): void {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;

    // Guest renders smoothly interpolated remote VFX snapshots received from Host
    if (this.online?.role === 'guest') {
      for (const v of this.remoteVfx) {
        if (v.t === 1 || v.t === 2) {
          if ((v.layer ?? 'front') !== layer) continue;
          const cell = this.assets.vfx[v.t];
          if (!cell) continue;
          const w = v.w ?? 158;
          const h = v.h ?? 112;
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.rotate(v.rot ?? 0);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 19) {
          // Vini Habite-se Phase 1: Blueprint on ground (drawn behind fighters)
          if (layer !== 'back') continue;
          const cell = this.assets.viniVfx[1];
          if (!cell) continue;
          const w = Math.round((v.w ?? 225) * Math.max(0.2, v.scale));
          const h = Math.round((cell.height / cell.width) * w * 0.62);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 0.96;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h * 0.72), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 24) {
          // Miguel Boost de Cafeína: Golden Aura strictly anchored to feet behind Miguel
          if (layer !== 'back') continue;
          const cell = this.assets.miguelVfx[2];
          if (!cell) continue;
          const h = Math.round(268 * Math.max(0.5, v.scale));
          const w = Math.round((cell.width / Math.max(1, cell.height)) * h);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 0.94;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (layer !== 'front') continue;
        if (v.t === 0) {
          const cell = this.assets.vfx[0];
          if (!cell) continue;
          const w = Math.round(92 * v.scale);
          const h = Math.round((cell.height / cell.width) * w);
          const flap = v.rot && v.rot > 0.5 ? v.rot : 1;
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, flap);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 3) {
          const cell = this.assets.vfx[3];
          if (!cell) continue;
          const drawW = v.w ?? 145;
          const drawH = v.h ?? 330;
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
          ctx.beginPath();
          ctx.ellipse(0, -6, drawW * 0.55, 18, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
          ctx.restore();
          continue;
        }
        if (v.t === 4) {
          const cell = this.assets.vfx[4];
          if (!cell) continue;
          const size = Math.round(98 * v.scale);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.rotate(v.rot ?? 0);
          if (v.isGuard) {
            ctx.filter = 'hue-rotate(165deg) saturate(1.8) brightness(1.2)';
          }
          ctx.drawImage(
            cell.canvas,
            Math.round(-size / 2),
            Math.round(-size / 2),
            size,
            size
          );
          ctx.filter = 'none';
          ctx.restore();
          continue;
        }
        if (v.t === 5) {
          // Gabriel Rat
          const cell = this.assets.gabrielVfx[0];
          if (!cell) continue;
          const w = 104;
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.rotate(v.rot ?? 0);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 6 || v.t === 7) {
          // Gabriel Miguel (6=ground run, 7=diagonal anti-air jump)
          const cell = this.assets.gabrielVfx[v.t === 7 ? 2 : 1];
          if (!cell) continue;
          const w = v.t === 7 ? 158 : 148;
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 8) {
          // Caio Washing Machine
          const cell = this.assets.caioVfx[0];
          if (!cell) continue;
          const h = 195;
          const w = Math.round((cell.width / cell.height) * h);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 9) {
          // Caio Water & Soap Whirlpool
          const cell = this.assets.caioVfx[1];
          if (!cell) continue;
          const h = Math.round(310 * Math.max(0.2, v.scale));
          const w = Math.round((cell.width / cell.height) * h);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 10) {
          // Caio Red Stamp Explosion Mark
          const cell = this.assets.caioVfx[2];
          if (!cell) continue;
          const size = Math.round(168 * v.scale);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(
            cell.canvas,
            Math.round(-size / 2),
            Math.round(-size / 2),
            size,
            size
          );
          ctx.restore();
          continue;
        }
        if (v.t === 11) {
          // Edgar CCTV Camera + red aiming laser sight
          this.drawCctvCameraAndLaser(
            ctx,
            v.renderX,
            v.renderY,
            v.facing,
            v.scale,
            v.rot ?? 0,
            v.alpha ?? 1,
            Boolean(v.aiming),
            v.tx ?? v.renderX,
            v.ty ?? v.renderY
          );
          continue;
        }
        if (v.t === 12) {
          // Edgar Laser Blast
          const cell = this.assets.edgarVfx[1];
          if (!cell) continue;
          const w = 152;
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.rotate(v.rot ?? 0);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 13 || v.t === 14) {
          // Edgar Caramelo (13=run, 14=belt charge)
          const cell = this.assets.edgarVfx[v.t === 14 ? 3 : 2];
          if (!cell) continue;
          const w = Math.round((v.t === 14 ? 196 : 162) * v.scale);
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 15) {
          // Angolek Sonic Wave ("Tô Fraco!")
          const cell = this.assets.angolekVfx[0];
          if (!cell) continue;
          const w = v.w ?? 128;
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 16) {
          // Angolek High-Speed Wind Cone ("Voo Rasante")
          const cell = this.assets.angolekVfx[1];
          if (!cell) continue;
          const w = Math.round(168 * v.scale);
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.globalAlpha = 0.92;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 17) {
          // Angolek Spotted Feathers Burst
          const cell = this.assets.angolekVfx[2];
          if (!cell) continue;
          const size = Math.round(126 * v.scale);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.rotate(v.rot ?? 0);
          ctx.drawImage(
            cell.canvas,
            Math.round(-size / 2),
            Math.round(-size / 2),
            size,
            size
          );
          ctx.restore();
          continue;
        }
        if (v.t === 18) {
          // Vini Eviction Shockwave ("Ordem de Despejo")
          const cell = this.assets.viniVfx[0];
          if (!cell) continue;
          const w = v.w ?? 168;
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 20) {
          // Vini Habite-se Phase 2: Growing & Shaking Brick House
          const cell = this.assets.viniVfx[2];
          if (!cell) continue;
          const fullW = v.w ?? 250;
          const fullH = Math.round((cell.height / cell.width) * fullW);
          const grow = Math.max(0.15, v.scale);
          const drawH = Math.round(fullH * grow);
          ctx.save();
          ctx.fillStyle = 'rgba(0,0,0,0.48)';
          ctx.beginPath();
          ctx.ellipse(Math.round(v.renderX), Math.round(v.renderY - 4), fullW * 0.46, 14, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(cell.canvas, Math.round(-fullW / 2), -drawH, fullW, drawH);
          ctx.restore();
          continue;
        }
        if (v.t === 21) {
          // Vini Habite-se Phase 3: Rubble & Brick Explosion
          const cell = this.assets.viniVfx[3];
          if (!cell) continue;
          const w = Math.round((v.w ?? 280) * v.scale);
          const h = Math.round((cell.height / cell.width) * w);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 22) {
          // Miguel Solo de Código: print("Hello World") — NEVER flip horizontally!
          const cell = this.assets.miguelVfx[0];
          if (!cell) continue;
          const h = v.h ?? 56;
          const w = v.w ?? Math.round((cell.width / Math.max(1, cell.height)) * h);
          ctx.save();
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 23) {
          // Miguel Boost de Cafeína: Flying bottle cap + coffee splash
          const cell = this.assets.miguelVfx[1];
          if (!cell) continue;
          const w = Math.round(118 * v.scale);
          const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.rotate(v.rot ?? 0);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
          continue;
        }
        if (v.t === 25) {
          // Miguel Boost de Cafeína: Golden horizontal dash/impact trail
          const cell = this.assets.miguelVfx[3];
          if (!cell) continue;
          const w = Math.round(160 * v.scale);
          const h = Math.round((cell.height / Math.max(1, cell.width)) * w);
          ctx.save();
          ctx.globalAlpha = v.alpha ?? 1;
          ctx.translate(Math.round(v.renderX), Math.round(v.renderY));
          ctx.scale(v.facing, 1);
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
        }
      }
      return;
    }

    for (const v of this.vfxList) {
      if (v.kind === 'PPT') {
        if (v.layer !== layer) continue;
        const cell = this.assets.vfx[v.vfxIndex];
        if (!cell) continue;
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.rotate(v.rotation);
        ctx.drawImage(
          cell.canvas,
          Math.round(-v.width / 2),
          Math.round(-v.height / 2),
          v.width,
          v.height
        );
        ctx.restore();
        continue;
      }

      if (v.kind === 'HABITESE' && v.phase === 'BLUEPRINT') {
        if (layer !== 'back') continue;
        const cell = this.assets.viniVfx[1];
        if (!cell) continue;
        const pop = Math.min(1, v.age / 0.1);
        const baseW = v.isKwidTarget ? 345 : 225;
        const w = Math.round(baseW * Math.max(0.2, pop));
        const h = Math.round((cell.height / cell.width) * w * 0.62);
        ctx.save();
        ctx.globalAlpha = 0.96;
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h * 0.72), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'CAFFEINE_AURA') {
        if (layer !== 'back') continue;
        const cell = this.assets.miguelVfx[2];
        if (!cell) continue;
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
        continue;
      }

      if (layer !== 'front') continue;

      if (v.kind === 'PIGEON') {
        const cell = this.assets.vfx[0];
        if (!cell) continue;
        const w = Math.round(92 * v.scale);
        const h = Math.round((cell.height / cell.width) * w);
        const flap = 1 + Math.sin(v.life * 32 + v.phase * 8) * 0.14;
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, flap);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'FIRE_PILLAR') {
        if (v.delay > 0) continue;
        const cell = this.assets.vfx[3];
        if (!cell) continue;
        const riseT = Math.min(1, v.age / 0.14);
        const fadeT =
          v.age > v.duration - 0.22
            ? Math.max(0, (v.duration - v.age) / 0.22)
            : 1;
        const pulse = 1 + Math.sin(v.age * 36) * 0.08;
        const drawH = Math.round(v.maxHeight * riseT * pulse);
        const drawW = Math.round(v.width * (0.92 + Math.sin(v.age * 28) * 0.1));

        ctx.save();
        ctx.globalAlpha = fadeT;
        ctx.translate(Math.round(v.x), Math.round(v.y));
        // Subtle heat glow under pillar
        ctx.fillStyle = 'rgba(249, 115, 22, 0.35)';
        ctx.beginPath();
        ctx.ellipse(0, -6, drawW * 0.55, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
        ctx.restore();
        continue;
      }

      if (v.kind === 'HIT_SPARK') {
        const cell = this.assets.vfx[4];
        if (!cell) continue;
        const t = v.age / v.duration;
        const scale = v.scale * (0.7 + t * 0.65);
        const size = Math.round(98 * scale);

        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t);
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.rotate(v.rotation);
        if (v.isGuard) {
          ctx.filter = 'hue-rotate(165deg) saturate(1.8) brightness(1.2)';
        }
        ctx.drawImage(
          cell.canvas,
          Math.round(-size / 2),
          Math.round(-size / 2),
          size,
          size
        );
        ctx.filter = 'none';
        ctx.restore();
        continue;
      }

      if (v.kind === 'RAT') {
        if (v.delay > 0) continue;
        const cell = this.assets.gabrielVfx[0];
        if (!cell) continue;
        const w = 104;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(Math.round(v.x), Math.round(v.y - 3), 38, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.rotate(Math.sin(v.age * 34) * 0.08);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'MIGUEL') {
        const cell = this.assets.gabrielVfx[v.mode === 'ANTI_AIR' ? 2 : 1];
        if (!cell) continue;
        const w = v.mode === 'ANTI_AIR' ? 158 : 148;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        if (v.mode === 'GROUND') {
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.beginPath();
          ctx.ellipse(Math.round(v.x), Math.round(v.y - 4), 52, 10, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'WASHING_MACHINE') {
        const cell = this.assets.caioVfx[0];
        if (!cell) continue;
        const h = 195;
        const w = Math.round((cell.width / cell.height) * h);
        const fade =
          v.age > v.duration - 0.25
            ? Math.max(0, (v.duration - v.age) / 0.25)
            : 1;
        const rumbleX = Math.round(Math.sin(v.age * 78) * 5);
        const rumbleY = Math.round(Math.cos(v.age * 62) * 3);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.ellipse(Math.round(v.x), Math.round(v.y - 4), w * 0.48, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.translate(Math.round(v.x + rumbleX), Math.round(v.y + rumbleY));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'WHIRLPOOL') {
        const cell = this.assets.caioVfx[1];
        if (!cell) continue;
        const rise = Math.min(1, v.age / 0.16);
        const fade =
          v.age > v.duration - 0.25
            ? Math.max(0, (v.duration - v.age) / 0.25)
            : 1;
        const pulse = 1 + Math.sin(v.age * 28) * 0.06;
        const h = Math.round(315 * rise * pulse);
        const w = Math.round((cell.width / cell.height) * h);
        const spinFlip = Math.floor(v.age * 16) % 2 === 0 ? 1 : -1;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.beginPath();
        ctx.ellipse(Math.round(v.x), Math.round(v.y - 6), w * 0.42, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(spinFlip, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'STAMP_MARK') {
        const cell = this.assets.caioVfx[2];
        if (!cell) continue;
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        const size = Math.round(168 * v.scale * (0.75 + p * 0.55));
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p * 0.9);
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.drawImage(
          cell.canvas,
          Math.round(-size / 2),
          Math.round(-size / 2),
          size,
          size
        );
        ctx.restore();
        continue;
      }

      if (v.kind === 'CCTV_CAM') {
        const fade =
          v.age > v.duration - 0.18
            ? Math.max(0, (v.duration - v.age) / 0.18)
            : 1;
        this.drawCctvCameraAndLaser(
          ctx,
          v.x,
          v.y,
          v.facing,
          v.mount === 'top' ? 0.92 : 1,
          v.mount === 'top' ? 0.55 * v.facing : 0,
          fade,
          !v.fired,
          v.targetX,
          v.targetY
        );
        continue;
      }

      if (v.kind === 'LASER_SHOT') {
        const cell = this.assets.edgarVfx[1];
        if (!cell) continue;
        const w = 152;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.rotate(v.angle);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'CARAMELO') {
        const isBelt = v.phase === 'BELT_CHARGE';
        const cell = this.assets.edgarVfx[isBelt ? 3 : 2];
        if (!cell) continue;
        const w = isBelt ? 242 : 162;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.48)';
        ctx.beginPath();
        ctx.ellipse(
          Math.round(v.x),
          Math.round(v.y - 4),
          isBelt ? 88 : 56,
          12,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), -h, w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'SONIC_WAVE') {
        const cell = this.assets.angolekVfx[0];
        if (!cell) continue;
        const w = v.width;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'WIND_CONE') {
        const cell = this.assets.angolekVfx[1];
        if (!cell) continue;
        const pulse = 1 + Math.sin(v.age * 42) * 0.08;
        const w = Math.round(168 * pulse);
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.globalAlpha = 0.92;
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'FEATHER_BURST') {
        const cell = this.assets.angolekVfx[2];
        if (!cell) continue;
        const p = Math.min(1, v.age / Math.max(0.01, v.duration));
        const size = Math.round(126 * v.scale * (0.75 + p * 0.65));
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p * 0.85);
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.rotate(v.rotation);
        ctx.drawImage(
          cell.canvas,
          Math.round(-size / 2),
          Math.round(-size / 2),
          size,
          size
        );
        ctx.restore();
        continue;
      }

      if (v.kind === 'EVICTION_WAVE') {
        const cell = this.assets.viniVfx[0];
        if (!cell) continue;
        const w = v.width;
        const h = Math.round((cell.height / cell.width) * w);
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.scale(v.facing, 1);
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'HABITESE') {
        if (v.phase === 'HOUSE') {
          const cell = this.assets.viniVfx[2];
          if (!cell) continue;
          const phaseAge = Math.max(0, v.age - 0.32);
          const grow = Math.min(1, phaseAge / 0.14);
          const fullW = v.isKwidTarget ? 380 : 250;
          const fullH = Math.round((cell.height / cell.width) * fullW);
          const drawH = Math.round(fullH * Math.max(0.15, grow));
          const rumbleX = Math.round(Math.sin(v.age * 92) * 6);
          ctx.save();
          ctx.fillStyle = 'rgba(0,0,0,0.48)';
          ctx.beginPath();
          ctx.ellipse(
            Math.round(v.x),
            Math.round(v.y - 4),
            fullW * 0.46,
            14,
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.translate(Math.round(v.x + rumbleX), Math.round(v.y));
          ctx.drawImage(cell.canvas, Math.round(-fullW / 2), -drawH, fullW, drawH);
          ctx.restore();
        } else if (v.phase === 'EXPLOSION') {
          const cell = this.assets.viniVfx[3];
          if (!cell) continue;
          const phaseAge = Math.max(0, v.age - 0.87);
          const p = Math.min(1, phaseAge / 0.35);
          const baseW = v.isKwidTarget ? 390 : 280;
          const scale = 0.8 + p * 0.45;
          const w = Math.round(baseW * scale);
          const h = Math.round((cell.height / cell.width) * w);
          const alpha = Math.max(0, 1 - Math.max(0, (p - 0.45) / 0.55));
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(
            Math.round(v.x),
            Math.round(v.y - (v.isKwidTarget ? 115 : 125))
          );
          ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
          ctx.restore();
        }
        continue;
      }

      if (v.kind === 'CODE_SOLO') {
        // Miguel Solo de Código: print("Hello World") — NEVER mirror horizontally!
        const cell = this.assets.miguelVfx[0];
        if (!cell) continue;
        const w = v.width;
        const h = v.height;
        ctx.save();
        ctx.translate(Math.round(v.x), Math.round(v.y));
        ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
        ctx.restore();
        continue;
      }

      if (v.kind === 'CAFFEINE_CAP') {
        const cell = this.assets.miguelVfx[1];
        if (!cell) continue;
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
        continue;
      }

      if (v.kind === 'CAFFEINE_TRAIL') {
        const cell = this.assets.miguelVfx[3];
        if (!cell) continue;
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
  }

  private drawCctvCameraAndLaser(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    facing: 1 | -1,
    scale: number,
    rot: number,
    alpha: number,
    aiming: boolean,
    tx: number,
    ty: number
  ): void {
    const cell = this.assets.edgarVfx[0];
    if (!cell) return;
    const w = Math.round(112 * scale);
    const h = Math.round((cell.height / cell.width) * w);
    const lensX = Math.round(x + facing * 30 * scale);
    const lensY = Math.round(y + (rot !== 0 ? 26 : 12));

    // Red aiming laser lock-on beam before firing!
    if (aiming) {
      const flicker = Math.floor(performance.now() / 45) % 2 === 0;
      ctx.save();
      ctx.globalAlpha = alpha * (flicker ? 0.92 : 0.55);
      ctx.strokeStyle = '#ff1e1e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lensX, lensY);
      ctx.lineTo(Math.round(tx), Math.round(ty));
      ctx.stroke();

      // Inner bright core line
      ctx.strokeStyle = '#fecaca';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lensX, lensY);
      ctx.lineTo(Math.round(tx), Math.round(ty));
      ctx.stroke();

      // Target lock reticle square on rival
      ctx.strokeStyle = '#ff1e1e';
      ctx.lineWidth = 3;
      ctx.strokeRect(Math.round(tx - 16), Math.round(ty - 16), 32, 32);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(tx - 3), Math.round(ty - 3), 6, 6);
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate(rot);
    ctx.scale(facing, 1);
    ctx.drawImage(cell.canvas, Math.round(-w / 2), Math.round(-h / 2), w, h);
    ctx.restore();
  }

  private renderParticles(): void {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;

      if (p.shape === 'smoke') {
        ctx.beginPath();
        ctx.arc(Math.round(p.x), Math.round(p.y), p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'bubble') {
        const s = Math.max(4, Math.round(p.size));
        const rx = Math.round(p.x - s / 2);
        const ry = Math.round(p.y - s / 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, s, s);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(rx + 2, ry + 2, 2, 2);
      } else if (p.shape === 'feather') {
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(p.life * 6);
        ctx.fillRect(-p.size, -2, p.size * 2, 4);
      } else if (p.shape === 'shard') {
        ctx.translate(Math.round(p.x), Math.round(p.y));
        ctx.rotate(p.rotation ?? 0);
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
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

  // =========================================================================
  // HUD SNAPSHOT EMISSION
  // =========================================================================

  private emitHud(_force: boolean): void {
    const toSnap = (f: RuntimeFighter) => ({
      slot: f.slot,
      fighterId: f.config.id,
      name: f.config.name,
      archetype: f.config.archetype,
      hp: Math.ceil(f.hp),
      displayHp: f.displayHp,
      maxHp: f.maxHp,
      meter: Math.round(f.meter),
      roundsWon: f.roundsWon,
      combo: f.comboCount,
      score: f.score,
      isCpu: f.isCpu,
      isAltPalette: f.isAltPalette,
    });

    this.onHudUpdate({
      mode: this.mode,
      timer: Math.ceil(this.timer),
      roundNumber: this.roundNumber,
      announcement: this.announcement,
      announcementSub: this.announcementSub,
      superFlashBanner: this.superFlashBanner,
      p1: toSnap(this.p1),
      p2: this.p2 ? toSnap(this.p2) : null,
      kwid: {
        active: this.kwid.active,
        hp: Math.ceil(this.kwid.hp),
        displayHp: this.kwid.displayHp,
        maxHp: this.kwid.maxHp,
        stage: this.kwid.stage,
      },
      paused: this.paused,
      showCommandList: this.showCommandList,
      tenthHourActive: this.tenthHourActive && !this.kwid.active,
      tenthHourFreeze: this.tenthHourFreezeTimer > 0 && !this.kwid.active,
    });
  }
}

import { FighterAI } from './ai';
import { InputManager, PlayerInputState } from './input';
import { NetworkManager } from './networkManager';
import { getFighterConfig, getStageConfig } from './roster';
import { sound } from './sound';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FighterAction,
  FighterConfig,
  FighterId,
  GameAssets,
  GameMode,
  GraphicMode,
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
const ROUND_TIME_NORMAL = 99;
const ROUND_TIME_BONUS = 40;

const RES_16BIT = { w: 384, h: 216 } as const;
const RES_32BIT = { w: 512, h: 288 } as const;

// Precomputed 16-bit SNES RGB555-style color quantization lookup table
const QUANTIZE_16BIT_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  QUANTIZE_16BIT_LUT[i] = Math.min(255, Math.round(i / 12) * 12);
}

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
  meter: number;
  roundsWon: number;
  score: number;

  action: FighterAction;
  actionTimer: number;
  actionDuration: number;
  moveHasHit: boolean;
  walkAnimTime: number;

  // Broom dash state (Will Especial 1)
  broomHitCooldown: number;
  broomHitsLanded: number;
  broomDir: 1 | -1;

  // Hit & combo tracking
  hitFlashTimer: number;
  comboCount: number;
  comboResetTimer: number;
  scaleX: number;
  scaleY: number;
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

interface GuestInterpolatedVfx extends NetVfxState {
  renderX: number;
  renderY: number;
}

type VfxEntity =
  | PptSlideEntity
  | PigeonEntity
  | FirePillarEntity
  | HitSparkEntity;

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
  shape: 'square' | 'shard' | 'feather' | 'smoke';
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
  graphicMode: GraphicMode;
  p1Fighter: FighterId;
  p2Fighter: FighterId | null;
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
  private mainCtx: CanvasRenderingContext2D;
  private offscreenCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private graphicMode: GraphicMode;
  private assets: GameAssets;
  private mode: GameMode;
  private stageId: StageId;
  private input: InputManager;
  private ai = new FighterAI();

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

  private paused = false;
  private showCommandList = false;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private hudEmitAccum = 0;
  private destroyed = false;
  private matchFinishedEmitted = false;
  private perfectFlag = false;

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
    const mainCtx = opts.canvas.getContext('2d');
    if (!mainCtx) {
      throw new Error('Contexto 2D indisponível no canvas.');
    }
    this.mainCtx = mainCtx;
    this.graphicMode = opts.graphicMode;

    // Dedicated offscreen pixel-grid canvas (384x216 in 16-BIT, 512x288 in 32-BIT)
    this.offscreenCanvas = document.createElement('canvas');
    const res = this.graphicMode === '16bit' ? RES_16BIT : RES_32BIT;
    this.offscreenCanvas.width = res.w;
    this.offscreenCanvas.height = res.h;
    const offCtx = this.offscreenCanvas.getContext('2d', {
      willReadFrequently: true,
    });
    if (!offCtx) {
      throw new Error('Contexto offscreen indisponível.');
    }
    this.ctx = offCtx;

    this.assets = opts.assets;
    this.mode = opts.mode;
    this.stageId = opts.stageId;
    this.input = opts.input;
    this.onHudUpdate = opts.onHudUpdate;
    this.onMatchFinish = opts.onMatchFinish;
    this.online = opts.online ?? null;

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

  public setGraphicMode(mode: GraphicMode): void {
    if (this.graphicMode === mode) return;
    this.graphicMode = mode;
    const res = mode === '16bit' ? RES_16BIT : RES_32BIT;
    this.offscreenCanvas.width = res.w;
    this.offscreenCanvas.height = res.h;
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

  private createFighter(
    slot: 1 | 2,
    id: FighterId,
    isCpu: boolean,
    isAltPalette: boolean
  ): RuntimeFighter {
    const config = getFighterConfig(id);
    const groundY =
      this.mode === 'BONUS_1P' || this.mode === 'BONUS_2P'
        ? KWID_GROUND_Y
        : getStageConfig(this.stageId).groundY;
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
      hp: config.maxHp,
      displayHp: config.maxHp,
      meter: 0,
      roundsWon: 0,
      score: 0,
      action: 'IDLE',
      actionTimer: 0,
      actionDuration: 0,
      moveHasHit: false,
      walkAnimTime: 0,
      broomHitCooldown: 0,
      broomHitsLanded: 0,
      broomDir: 1,
      hitFlashTimer: 0,
      comboCount: 0,
      comboResetTimer: 0,
      scaleX: 1,
      scaleY: 1,
    };
  }

  private setupMatch(p1Id: FighterId, p2Id: FighterId | null): void {
    const isBonus = this.mode === 'BONUS_1P' || this.mode === 'BONUS_2P';
    const isMirror = !isBonus && p2Id === p1Id;

    this.p1 = this.createFighter(1, p1Id, false, false);

    if (this.mode === 'ARCADE_CPU' || this.mode === 'PVP') {
      const actualP2 = p2Id ?? (p1Id === 'will' ? 'paulo' : 'will');
      this.p2 = this.createFighter(
        2,
        actualP2,
        this.mode === 'ARCADE_CPU',
        isMirror
      );
    } else if (this.mode === 'BONUS_2P') {
      const actualP2 = p2Id ?? (p1Id === 'will' ? 'paulo' : 'will');
      this.p2 = this.createFighter(2, actualP2, false, actualP2 === p1Id);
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

    this.roundNumber = 1;
    this.matchFinishedEmitted = false;
    this.startRound();
  }

  private startRound(): void {
    const isBonus = this.kwid.active;
    this.vfxList = [];
    this.particles = [];
    this.ai.reset();
    this.hitstopTimer = 0;
    this.superFreezeTimer = 0;
    this.superFlashBanner = null;
    this.superCasterSlot = null;
    this.slowMoTimer = 0;
    this.fightBannerTimer = 0;

    // Reset fighters
    this.resetFighterForRound(this.p1, isBonus ? 250 : 330, 1);
    if (this.p2) {
      this.resetFighterForRound(this.p2, isBonus ? 1030 : 950, -1);
    }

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
    f.hp = f.config.maxHp;
    f.displayHp = f.config.maxHp;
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
    f.hitFlashTimer = 0;
    f.comboCount = 0;
    f.comboResetTimer = 0;
    f.scaleX = 1;
    f.scaleY = 1;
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
      maxHp: f.config.maxHp,
      special: Math.round(f.meter),
      roundsWon: f.roundsWon,
      score: f.score,
      combo: f.comboCount,
      hitFlash: Math.round(f.hitFlashTimer * 100) / 100,
      scaleX: Math.round(f.scaleX * 100) / 100,
      scaleY: Math.round(f.scaleY * 100) / 100,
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
    f.meter = netF.special;
    f.roundsWon = netF.roundsWon;
    f.score = netF.score;
    f.comboCount = netF.combo;
    f.hitFlashTimer = netF.hitFlash;
    f.scaleX = netF.scaleX;
    f.scaleY = netF.scaleY;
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
    this.screenFlashAlpha = pkt.superFlash;
    this.screenFlashColor = pkt.screenFlashColor || '#ffffff';
    if (pkt.screenShake > 0) {
      this.shakeTimer = 0.14;
      this.shakeIntensity = pkt.screenShake;
    }

    // Reconcile VFX list preserving renderX/renderY for smooth 60 FPS lerp
    const prevById = new Map<number, GuestInterpolatedVfx>();
    for (const old of this.remoteVfx) {
      prevById.set(old.id, old);
    }
    this.remoteVfx = pkt.vfx.map((item) => {
      const prev = prevById.get(item.id);
      if (prev && Math.hypot(item.x - prev.renderX, item.y - prev.renderY) < 280) {
        return {
          ...item,
          renderX: prev.renderX,
          renderY: prev.renderY,
        };
      }
      return {
        ...item,
        renderX: item.x,
        renderY: item.y,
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

    for (const v of this.remoteVfx) {
      v.renderX += (v.x - v.renderX) * lerpFactor;
      v.renderY += (v.y - v.renderY) * lerpFactor;
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }
    if (this.screenFlashAlpha > 0) {
      this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 2.5);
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
    this.updateHitSparksRealTime(rawDt);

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
      this.timer = Math.max(0, this.timer - dt);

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

      // Update VFX & Kwid
      this.updateVfx(dt);
      this.updateKwid(dt);
      this.updateParticles(dt);

      // Check round end conditions
      this.checkRoundEnd();
    } else if (this.roundPhase === 'ROUND_END') {
      this.updateFighterPhysicsOnly(this.p1, dt);
      if (this.p2) this.updateFighterPhysicsOnly(this.p2, dt);
      this.updateVfx(dt);
      this.updateKwid(dt);
      this.updateParticles(dt);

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
    const drain = 34 * dt;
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
        const dist = Math.abs(v.x - f.x);
        if (dist < 260) return true;
      }
      if (v.kind === 'FIRE_PILLAR' && v.ownerSlot !== slot) {
        if (Math.abs(v.x - f.x) < 120) return true;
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
    f.actionTimer += dt;
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);

    // Recover squash & stretch smoothly
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 16);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 16);

    if (f.comboResetTimer > 0) {
      f.comboResetTimer -= dt;
      if (f.comboResetTimer <= 0) {
        f.comboCount = 0;
      }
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
        (f.broomDir === 1 && f.x >= STAGE_RIGHT - 20) ||
        (f.broomDir === -1 && f.x <= STAGE_LEFT + 20);
      f.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x));

      if (hitWall || f.actionTimer >= f.actionDuration) {
        f.vx = 0;
        f.action = 'IDLE';
        f.actionTimer = 0;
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

      if (f.action !== 'KO' && f.action !== 'VICTORY') {
        if (f.actionTimer >= f.actionDuration) {
          f.action = f.grounded ? 'IDLE' : 'JUMP';
          f.actionTimer = 0;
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
      this.startNormalMove(f, 'HEAVY', f.config.moves.heavy);
      return;
    }
    if (inp.justPressed.kick) {
      this.startNormalMove(f, 'KICK', f.config.moves.kick);
      return;
    }
    if (inp.justPressed.punch) {
      this.startNormalMove(f, 'PUNCH', f.config.moves.punch);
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
      f.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x + f.vx * dt));
    } else {
      // Mid-air slight drift
      this.applyPhysics(f, dt, 0);
      f.action = 'JUMP';
    }
  }

  private updateFighterPhysicsOnly(f: RuntimeFighter, dt: number): void {
    f.actionTimer += dt;
    if (f.hitFlashTimer > 0) f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);
    this.applyPhysics(f, dt, 1200);
  }

  private applyPhysics(
    f: RuntimeFighter,
    dt: number,
    groundFriction: number
  ): void {
    f.x += f.vx * dt;
    f.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x));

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
    // Only separate when both are near ground level so jump-overs work cleanly
    if (Math.abs(a.y - b.y) > 105) return;
    const minDist = 82;
    const dx = b.x - a.x;
    const absDx = Math.abs(dx);
    if (absDx < minDist) {
      const push = (minDist - absDx) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      a.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, a.x - dir * push));
      b.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, b.x + dir * push));
    }
  }

  private startNormalMove(
    f: RuntimeFighter,
    action: 'PUNCH' | 'KICK' | 'HEAVY',
    spec: MoveSpec
  ): void {
    f.action = action;
    f.actionTimer = 0;
    f.actionDuration = spec.startup + spec.active + spec.recovery;
    f.moveHasHit = false;
    if (f.grounded) {
      f.vx = f.facing * (action === 'HEAVY' ? 120 : 45);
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
    f.vx = 0;

    if (f.config.id === 'will') {
      // WILL ROCHA — Especial 1: "LIMPEZA DO CORREDOR"
      // Sweeps rapidly across full horizontal screen with broom (slot 8)
      f.actionDuration = 1.25;
      f.broomHitCooldown = 0;
      f.broomHitsLanded = 0;
      f.broomDir = f.facing;
      f.scaleX = 1.12;
      f.scaleY = 0.92;
      this.playSfx('broom');
      this.triggerShake(0.25, 6);
    } else {
      // PAULO — Especial 1: "PPT"
      // Pose slot 8 (laptop), spawns 5 PowerPoint slides from Paulo's screen edge
      // crossing behind & in front of him at varied heights!
      f.actionDuration = 0.62;
      const startX = f.facing === 1 ? -110 : CANVAS_WIDTH + 110;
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
    f.actionTimer = 0;
    f.vx = 0;
    f.scaleX = 1.15;
    f.scaleY = 1.08;

    // Dramatic Super Freeze Flash
    this.superFreezeTimer = 0.44;
    this.superCasterSlot = f.slot;
    this.screenFlashAlpha = 0.65;
    this.screenFlashColor = f.config.id === 'will' ? '#38bdf8' : '#f97316';
    this.superFlashBanner = `SUPER! ${f.config.special2.name}!`;
    this.playSfx('super');
    this.triggerShake(0.35, 10);

    const targetPos = this.getPrimaryTargetPosition(f);

    if (f.config.id === 'will') {
      // WILL ROCHA — Super: "POMPO CLOUD"
      // Pose slot 9 (arms raised), summons 7 furious pigeons (vfx[0]) diving around target for 6 hits!
      f.actionDuration = 1.05;
      this.playSfx('pigeon');

      const totalPigeons = 7;
      for (let i = 0; i < totalPigeons; i++) {
        const angle = (i / totalPigeons) * Math.PI * 2;
        const fromLeft = i % 2 === 0;
        const startX = fromLeft ? -90 - i * 40 : CANVAS_WIDTH + 90 + i * 40;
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
          maxLife: 1.55,
          hitTimer: 0.14 + i * 0.11,
          // Distribute 6 frantic hits across the 7-pigeon swarm (first 6 pigeons carry a guaranteed hit burst)
          hitsRemaining: i < 6 ? 1 : 0,
          facing: fromLeft ? 1 : -1,
          scale: 0.92 + (i % 3) * 0.12,
        });
      }
    } else {
      // PAULO — Super: "CHURRAS"
      // Pose slot 9 (BBQ apron + tongs), erupts 3 giant flame pillars (vfx[3]) directly beneath target's feet!
      f.actionDuration = 1.05;
      this.playSfx('churras');

      const offsets = [0, -95, 95];
      offsets.forEach((off, idx) => {
        const pillarX = Math.max(
          STAGE_LEFT + 30,
          Math.min(STAGE_RIGHT - 30, targetPos.x + off)
        );
        this.vfxList.push({
          id: this.nextVfxId++,
          kind: 'FIRE_PILLAR',
          ownerSlot: f.slot,
          x: pillarX,
          y: this.getGroundY() + 6,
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
        if (hit) {
          attacker.broomHitsLanded += 1;
          attacker.broomHitCooldown = 0.13;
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

    const box = {
      left:
        attacker.facing === 1 ? attacker.x + 10 : attacker.x - spec.rangeX,
      right:
        attacker.facing === 1 ? attacker.x + spec.rangeX : attacker.x - 10,
      top: attacker.y - spec.reachYTop,
      bottom: attacker.y - spec.reachYBottom + (attacker.grounded ? 35 : 65),
    };

    const hit = this.applyAttackBoxToTargets(attacker, box, {
      damage: spec.damage,
      knockbackX: spec.knockbackX,
      knockbackY: spec.knockbackY,
      hitstop: spec.hitstop,
      hitstun: spec.hitstun,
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

    if (hit) {
      attacker.moveHasHit = true;
    }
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
      isHeavy: boolean;
      isSpecial: boolean;
      meterGainHit?: number;
      meterGainBlock?: number;
      hitType: 'punch' | 'kick' | 'heavy' | 'broom' | 'ppt' | 'pigeon' | 'fire';
    }
  ): boolean {
    if (this.kwid.active) {
      const kwidHalfW = KWID_TARGET_WIDTH * 0.45;
      const kwidBox = {
        left: this.kwid.x - kwidHalfW,
        right: this.kwid.x + kwidHalfW,
        top: this.kwid.y - 185,
        bottom: this.kwid.y,
      };
      if (this.boxesOverlap(box, kwidBox)) {
        const sparkX =
          (Math.max(box.left, kwidBox.left) + Math.min(box.right, kwidBox.right)) *
          0.5;
        const sparkY =
          (Math.max(box.top, kwidBox.top) + Math.min(box.bottom, kwidBox.bottom)) *
          0.5;
        this.damageKwid(attacker, hitInfo, sparkX, sparkY);
        return true;
      }
      return false;
    }

    const defender = attacker.slot === 1 ? this.p2 : this.p1;
    if (!defender || defender.action === 'KO') return false;

    const defHeight = defender.action === 'CROUCH' ? 145 : 220;
    const defBox = {
      left: defender.x - 48,
      right: defender.x + 48,
      top: defender.y - defHeight,
      bottom: defender.y,
    };

    if (!this.boxesOverlap(box, defBox)) return false;

    const sparkX =
      (Math.max(box.left, defBox.left) + Math.min(box.right, defBox.right)) * 0.5;
    const sparkY =
      (Math.max(box.top, defBox.top) + Math.min(box.bottom, defBox.bottom)) * 0.5;

    this.applyHitToFighter(attacker, defender, hitInfo, sparkX, sparkY);
    return true;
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
      isHeavy: boolean;
      isSpecial: boolean;
      meterGainHit?: number;
      meterGainBlock?: number;
      hitType: 'punch' | 'kick' | 'heavy' | 'broom' | 'ppt' | 'pigeon' | 'fire';
    },
    sparkX: number,
    sparkY: number
  ): void {
    const canBlock =
      defender.grounded &&
      (defender.action === 'IDLE' ||
        defender.action === 'WALK_BACK' ||
        defender.action === 'CROUCH' ||
        defender.action === 'GUARD') &&
      this.isHoldingBack(defender);

    const pushDir = attacker.x <= defender.x ? 1 : -1;

    if (canBlock) {
      // Defense: 75% damage reduction, blocks knockback!
      const chipDamage = Math.max(1, Math.round(hitInfo.damage * 0.25));
      defender.hp = Math.max(1, defender.hp - chipDamage); // Normal chip doesn't cheap-KO unless already at 1
      if (hitInfo.isSpecial && defender.hp <= 1) {
        defender.hp = 0;
      }
      defender.action = 'GUARD';
      defender.actionTimer = 0;
      defender.actionDuration = 0.22;
      defender.vx = pushDir * 85; // Tiny block pushback only
      defender.meter = Math.min(100, defender.meter + 8);
      if (!hitInfo.isSpecial) {
        attacker.meter = Math.min(
          100,
          attacker.meter + (hitInfo.meterGainBlock ?? 4)
        );
      }

      this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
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
      return;
    }

    // Clean hit!
    defender.hp = Math.max(0, defender.hp - hitInfo.damage);
    defender.hitFlashTimer = 0.14;
    defender.scaleX = 0.88;
    defender.scaleY = 1.12;

    if (!hitInfo.isSpecial) {
      attacker.meter = Math.min(
        100,
        attacker.meter + (hitInfo.meterGainHit ?? 9)
      );
    }
    defender.meter = Math.min(100, defender.meter + Math.round(hitInfo.damage * 0.85));

    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.15;
    attacker.score += hitInfo.damage * 30;

    if (defender.hp <= 0) {
      defender.action = 'KO';
      defender.actionTimer = 0;
      defender.vx = pushDir * 310;
      defender.vy = -340;
      defender.grounded = false;
      this.hitstopTimer = 0.14;
      this.slowMoTimer = 0.9;
      this.triggerShake(0.45, 13);
      this.screenFlashAlpha = 0.7;
      this.screenFlashColor = '#ffffff';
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
    if (hitInfo.hitType === 'heavy' || hitInfo.hitType === 'fire') {
      this.playSfx('heavy');
    } else if (hitInfo.hitType === 'kick') {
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
      duration: hitInfo.isHeavy ? 0.24 : 0.18,
      scale: hitInfo.isHeavy ? 1.35 : 0.95,
      rotation: Math.random() * Math.PI * 2,
    });

    // Impact particle burst
    this.spawnHitParticles(sparkX, sparkY, hitInfo.hitType, pushDir);
    this.emitHud(false);
  }

  private damageKwid(
    attacker: RuntimeFighter,
    hitInfo: {
      damage: number;
      hitstop: number;
      isHeavy: boolean;
      isSpecial: boolean;
      meterGainHit?: number;
      hitType: 'punch' | 'kick' | 'heavy' | 'broom' | 'ppt' | 'pigeon' | 'fire';
    },
    sparkX: number,
    sparkY: number
  ): void {
    if (this.kwid.hp <= 0) return;

    const prevStage = this.kwid.stage;
    this.kwid.hp = Math.max(0, this.kwid.hp - hitInfo.damage);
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
    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.25;
    let pts = hitInfo.damage * 25;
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
      duration: hitInfo.isHeavy ? 0.24 : 0.18,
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
          if (hit) {
            v.hitDone = true;
            // Slide bursts into chart confetti
            this.spawnHitParticles(v.x, v.y, 'ppt', v.facing);
          }
        }

        const offScreen =
          (v.facing === 1 && v.x > CANVAS_WIDTH + 220) ||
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
            if (hit) {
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
    const timeUp = this.timer <= 0;

    if (!p1Dead && !p2Dead && !timeUp) return;

    this.roundPhase = 'ROUND_END';
    this.phaseTimer = 2.4;
    this.perfectFlag = false;

    if (p1Dead && p2Dead) {
      this.announcement = 'DOUBLE K.O.!';
      this.announcementSub = 'EMPATE NA MESA ÚNICA';
      this.playSfx('ko');
    } else if (p2Dead || (timeUp && this.p1.hp > this.p2.hp)) {
      this.p1.roundsWon += 1;
      this.p1.action = 'VICTORY';
      this.p1.vx = 0;
      const isPerfect = this.p1.hp >= this.p1.config.maxHp;
      this.perfectFlag = isPerfect;
      this.announcement = timeUp ? 'TIME OVER!' : isPerfect ? 'PERFECT!' : 'K.O.!';
      this.announcementSub = `${this.p1.config.name} VENCE O ROUND!`;
      if (timeUp) this.playSfx('victory');
      else this.playSfx('ko');
    } else if (p1Dead || (timeUp && this.p2.hp > this.p1.hp)) {
      this.p2.roundsWon += 1;
      this.p2.action = 'VICTORY';
      this.p2.vx = 0;
      const isPerfect = this.p2.hp >= this.p2.config.maxHp;
      this.perfectFlag = isPerfect;
      this.announcement = timeUp ? 'TIME OVER!' : isPerfect ? 'PERFECT!' : 'K.O.!';
      this.announcementSub = `${this.p2.config.name} VENCE O ROUND!`;
      if (timeUp) this.playSfx('victory');
      else this.playSfx('ko');
    } else {
      this.announcement = 'TIME OVER!';
      this.announcementSub = 'EMPATE!';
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
          winnerSlot === 2 && this.p2 ? this.p2.isAltPalette : false,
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

    this.playSfx('victory');

    emitResult({
      mode: this.mode,
      stageId: this.stageId,
      winnerSlot,
      winnerFighterId: winner?.config.id ?? this.p1.config.id,
      winnerAltPalette: winner?.isAltPalette ?? false,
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
      grade: 'S',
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
    const count = hitType === 'heavy' || hitType === 'fire' ? 14 : 8;
    const colors =
      hitType === 'fire'
        ? ['#fde047', '#f97316', '#ef4444']
        : hitType === 'ppt'
          ? ['#38bdf8', '#f97316', '#ffffff']
          : hitType === 'pigeon'
            ? ['#ffffff', '#cbd5e1', '#94a3b8']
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
        gravity: 720,
        shape: hitType === 'pigeon' ? 'feather' : 'square',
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
        if (m.y < 100 || m.x < 700 || m.x > CANVAS_WIDTH) {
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
    const offW = this.offscreenCanvas.width;
    const offH = this.offscreenCanvas.height;

    ctx.clearRect(0, 0, offW, offH);
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    // Scale logical 1280x720 world coordinates cleanly into the low-res pixel grid
    ctx.scale(offW / CANVAS_WIDTH, offH / CANVAS_HEIGHT);

    // Camera Shake offset
    if (this.shakeTimer > 0) {
      const mag = this.shakeIntensity * Math.min(1, this.shakeTimer * 4);
      const ox = Math.round((Math.random() - 0.5) * 2 * mag);
      const oy = Math.round((Math.random() - 0.5) * 2 * mag);
      ctx.translate(ox, oy);
    }

    // 1. Arena Background
    const bg = this.kwid.active
      ? this.assets.arenas.kwid
      : this.assets.arenas[this.stageId] ?? this.assets.arenas.escritorio;
    ctx.drawImage(bg, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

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

    // Super Freeze dark dramatic backdrop
    if (this.superFreezeTimer > 0) {
      ctx.fillStyle = 'rgba(4, 8, 22, 0.72)';
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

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
        ctx.strokeStyle =
          caster.config.id === 'will' ? '#38bdf8' : '#f97316';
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
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // 8. 16-BIT Mode: Apply SNES color-palette quantization over the unified 384x216 world buffer
    if (this.graphicMode === '16bit') {
      const frame = ctx.getImageData(0, 0, offW, offH);
      const data = frame.data;
      const lut = QUANTIZE_16BIT_LUT;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = lut[data[i]];
        data[i + 1] = lut[data[i + 1]];
        data[i + 2] = lut[data[i + 2]];
      }
      ctx.putImageData(frame, 0, 0);
    }

    // 9. Transfer low-res pixel-grid world to main 1280x720 canvas with sharp nearest-neighbor pixels
    const main = this.mainCtx;
    main.imageSmoothingEnabled = false;
    main.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    main.drawImage(
      this.offscreenCanvas,
      0,
      0,
      offW,
      offH,
      0,
      0,
      CANVAS_WIDTH,
      CANVAS_HEIGHT
    );

    // 10. Crisp readable UI labels on main canvas (Bonus 2P player badges stay razor sharp!)
    if (this.mode === 'BONUS_2P') {
      this.renderSharpPlayerBadge(this.p1);
      if (this.p2) this.renderSharpPlayerBadge(this.p2);
    }
  }

  private renderSharpPlayerBadge(f: RuntimeFighter): void {
    const main = this.mainCtx;
    const sprites = this.assets.fighters[f.config.id];
    const cell = sprites.cells[this.getSpriteCellIndex(f)] ?? sprites.cells[0];
    const drawH = cell ? Math.round(cell.height * sprites.scale * f.scaleY) : 220;
    const drawBaseY = Math.round(f.y + 4);
    const label = f.slot === 1 ? '1P' : '2P';

    main.save();
    main.font = 'bold 13px "Press Start 2P", monospace';
    main.textAlign = 'center';
    main.fillStyle = '#000000';
    main.fillText(label, Math.round(f.x) + 2, Math.round(drawBaseY - drawH - 12));
    main.fillStyle = f.slot === 1 ? '#38bdf8' : '#facc15';
    main.fillText(label, Math.round(f.x), Math.round(drawBaseY - drawH - 14));
    main.restore();
  }

  private renderFighterShadow(f: RuntimeFighter): void {
    const ctx = this.ctx;
    const groundY = this.getGroundY();
    const heightAboveGround = Math.max(0, groundY - f.y);
    const factor = Math.max(0.4, 1 - heightAboveGround / 360);
    const isKoGrounded = f.action === 'KO' && f.grounded;
    const rx = (isKoGrounded ? 108 : 60) * factor;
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

    const drawW = Math.round(cell.width * sprites.scale * f.scaleX);
    const drawH = Math.round(
      cell.height * sprites.scale * f.scaleY * idleBreathScaleY
    );

    // Anchor bottom edge at f.y + 4 so shoes overlap center of ground shadow with zero gap
    const drawBaseY = Math.round(f.y + 4);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(f.x), drawBaseY);
    ctx.scale(f.facing, 1);

    // Hit white flash feedback
    if (f.hitFlashTimer > 0 && Math.floor(f.hitFlashTimer * 40) % 2 === 0) {
      ctx.filter = 'brightness(2.2) contrast(1.1)';
    }

    // Bottom-center anchoring strictly at (0, 0)
    ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
    ctx.filter = 'none';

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
      }
    }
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
      maxHp: f.config.maxHp,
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
    });
  }
}

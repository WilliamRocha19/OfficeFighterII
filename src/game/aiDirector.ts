import { CpuDifficulty, M16EnemyKind } from './types';

/* ============================================================================
 * CENTRALIZED AI DIRECTOR
 * Beat 'Em Up Attack Tokens + Flanking Slots (Streets of Rage / TMNT style)
 * Shared by:
 *   1. MISSÃO 16°C (Mission16AiDirector — Authoritative on Host)
 *   2. FREE-FOR-ALL Offline & Online (FfaAiDirector — Authoritative on Host)
 * ========================================================================== */

export type FlankSide = -1 | 1; // -1 = left (player.x - 95), +1 = right (player.x + 95)

export interface AiDirectorTuning {
  /** Base max active Attack Tokens per human player */
  maxTokensPerHuman: number;
  /** Max active tokens when >= 4 attackers crowd the same human (used for 'dificil' 2..3 scaling) */
  maxTokensPerHumanCrowd: number;
  /** Minimum interval (seconds) between token grants/swaps on the same player */
  tokenSwapInterval: number;
  /** Pre-attack telegraph / wind-up pause (seconds) before striking in Missão 16°C */
  telegraphSec: number;
  /** Individual cooldown range (seconds) after releasing a token in Missão 16°C (1.2s..2.0s) */
  m16CooldownMin: number;
  m16CooldownMax: number;
  /** Brief breather cooldown (seconds) after combo/guard/hurt in FFA */
  ffaBreatherMin: number;
  ffaBreatherMax: number;
}

export const AI_DIRECTOR_TUNING: Record<CpuDifficulty, AiDirectorTuning> = {
  facil: {
    maxTokensPerHuman: 1,
    maxTokensPerHumanCrowd: 1,
    tokenSwapInterval: 0.7,
    telegraphSec: 0.48,
    m16CooldownMin: 1.55,
    m16CooldownMax: 2.0,
    ffaBreatherMin: 0.8,
    ffaBreatherMax: 1.3,
  },
  medio: {
    maxTokensPerHuman: 2,
    maxTokensPerHumanCrowd: 2,
    tokenSwapInterval: 0.45,
    telegraphSec: 0.35,
    m16CooldownMin: 1.35,
    m16CooldownMax: 1.75,
    ffaBreatherMin: 0.5,
    ffaBreatherMax: 0.9,
  },
  dificil: {
    maxTokensPerHuman: 2,
    maxTokensPerHumanCrowd: 3,
    tokenSwapInterval: 0.25,
    telegraphSec: 0.22,
    m16CooldownMin: 1.2,
    m16CooldownMax: 1.5,
    ffaBreatherMin: 0.28,
    ffaBreatherMax: 0.52,
  },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/* ============================================================================
 * 1. MISSÃO 16°C — BEAT 'EM UP AI DIRECTOR
 * ========================================================================== */

export interface M16DirectorPlayerView {
  slotId: number;
  x: number;
  footY: number;
  alive: boolean;
}

export interface M16DirectorEnemyView {
  id: number;
  kind: M16EnemyKind;
  x: number;
  footY: number;
  alive: boolean;
  /** True when currently in HURT or KO (cannot hold/claim tokens) */
  incapacitated: boolean;
  /** True when already mid-strike (WARN, CHARGE, ATTACK) */
  busyAttacking: boolean;
}

export interface M16EnemyDirective {
  targetSlotId: number;
  hasToken: boolean;
  /** Assigned melee side (-1 left / +1 right) if melee enemy holds a token, else null */
  flankSide: FlankSide | null;
  /** Desired world X position (either flanking slot X or circling/staging X) */
  desiredX: number;
  /** Desired depth Y position */
  desiredFootY: number;
  /** True when enemy does NOT hold a token and should slowly orbit/circle */
  circling: boolean;
  /** Configured telegraph pause (seconds) before releasing attack */
  telegraphSec: number;
}

interface M16EnemyRecord {
  targetSlotId: number | null;
  hasToken: boolean;
  flankSide: FlankSide | null;
  tokenHoldTime: number;
  tokenCooldown: number;
  rebalanceTimer: number;
  orbitSide: FlankSide;
  orbitRadius: number;
  orbitLaneSign: -1 | 1;
  orbitLaneMag: number;
  orbitShiftTimer: number;
}

interface M16PlayerSlotState {
  leftHolderId: number | null;
  rightHolderId: number | null;
  tokenHolderIds: Set<number>;
  nextGrantTimer: number;
}

export const M16_MELEE_SLOT_OFFSET_X = 95;
export const M16_CIRCLE_MIN_X = 180;
export const M16_CIRCLE_MAX_X = 280;

function isMeleeEnemyKind(kind: M16EnemyKind): boolean {
  return kind === 'estagiario' || kind === 'analista' || kind === 'supervisor';
}

export class Mission16AiDirector {
  private difficulty: CpuDifficulty;
  private enemies = new Map<number, M16EnemyRecord>();
  private playerSlots = new Map<number, M16PlayerSlotState>();

  constructor(difficulty: CpuDifficulty = 'medio') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: CpuDifficulty): void {
    this.difficulty = difficulty;
  }

  public getTuning(): AiDirectorTuning {
    return AI_DIRECTOR_TUNING[this.difficulty];
  }

  public reset(): void {
    this.enemies.clear();
    this.playerSlots.clear();
  }

  private getOrCreatePlayerSlot(slotId: number): M16PlayerSlotState {
    let ps = this.playerSlots.get(slotId);
    if (!ps) {
      ps = {
        leftHolderId: null,
        rightHolderId: null,
        tokenHolderIds: new Set<number>(),
        nextGrantTimer: 0,
      };
      this.playerSlots.set(slotId, ps);
    }
    return ps;
  }

  private getOrCreateEnemyRec(id: number): M16EnemyRecord {
    let rec = this.enemies.get(id);
    if (!rec) {
      rec = {
        targetSlotId: null,
        hasToken: false,
        flankSide: null,
        tokenHoldTime: 0,
        tokenCooldown: randRange(0.25, 0.7),
        rebalanceTimer: randRange(0.7, 1.3),
        orbitSide: id % 2 === 0 ? 1 : -1,
        orbitRadius: M16_CIRCLE_MIN_X + ((id * 37) % (M16_CIRCLE_MAX_X - M16_CIRCLE_MIN_X)),
        orbitLaneSign: id % 3 === 0 ? -1 : 1,
        orbitLaneMag: 46 + ((id * 29) % 34),
        orbitShiftTimer: randRange(1.4, 2.5),
      };
      this.enemies.set(id, rec);
    }
    return rec;
  }

  /**
   * Immediately frees an enemy's Attack Token & melee flanking slot.
   * Called whenever an enemy finishes its attack/charge OR takes damage/KO.
   */
  public releaseToken(enemyId: number, applyIndividualCooldown = true): void {
    const rec = this.enemies.get(enemyId);
    if (!rec) return;

    const tuning = this.getTuning();

    if (rec.hasToken && rec.targetSlotId !== null) {
      const ps = this.playerSlots.get(rec.targetSlotId);
      if (ps) {
        ps.tokenHolderIds.delete(enemyId);
        if (ps.leftHolderId === enemyId) ps.leftHolderId = null;
        if (ps.rightHolderId === enemyId) ps.rightHolderId = null;
        // Enforce minimum interval between token swaps on this human player
        ps.nextGrantTimer = Math.max(ps.nextGrantTimer, tuning.tokenSwapInterval);
      }
    }

    rec.hasToken = false;
    rec.flankSide = null;
    rec.tokenHoldTime = 0;

    if (applyIndividualCooldown) {
      rec.tokenCooldown = Math.max(
        rec.tokenCooldown,
        randRange(tuning.m16CooldownMin, tuning.m16CooldownMax)
      );
    }
  }

  public removeEnemy(enemyId: number): void {
    this.releaseToken(enemyId, false);
    this.enemies.delete(enemyId);
  }

  /**
   * Steps the Beat 'Em Up AI Director once per simulation tick (Host authoritative).
   * Returns a map of directives keyed by enemy ID.
   */
  public update(
    dt: number,
    players: M16DirectorPlayerView[],
    enemies: M16DirectorEnemyView[],
    bounds: {
      minX: number;
      maxX: number;
      floorMinY: number;
      floorMaxY: number;
    }
  ): Map<number, M16EnemyDirective> {
    const tuning = this.getTuning();
    const directives = new Map<number, M16EnemyDirective>();

    const livingPlayers = players.filter((p) => p.alive);
    const livingPlayerMap = new Map<number, M16DirectorPlayerView>();
    for (const p of livingPlayers) {
      livingPlayerMap.set(p.slotId, p);
      const ps = this.getOrCreatePlayerSlot(p.slotId);
      if (ps.nextGrantTimer > 0) {
        ps.nextGrantTimer = Math.max(0, ps.nextGrantTimer - dt);
      }
    }

    // Prune dead/gone players from playerSlots
    for (const [slotId, ps] of this.playerSlots.entries()) {
      if (!livingPlayerMap.has(slotId)) {
        for (const holderId of ps.tokenHolderIds) {
          const rec = this.enemies.get(holderId);
          if (rec) {
            rec.hasToken = false;
            rec.flankSide = null;
            rec.tokenHoldTime = 0;
          }
        }
        this.playerSlots.delete(slotId);
      }
    }

    // Track active enemy IDs & prune removed/KO enemies
    const activeEnemyIds = new Set<number>();
    const enemyViewMap = new Map<number, M16DirectorEnemyView>();
    for (const e of enemies) {
      if (!e.alive) {
        this.removeEnemy(e.id);
        continue;
      }
      activeEnemyIds.add(e.id);
      enemyViewMap.set(e.id, e);
    }
    for (const id of Array.from(this.enemies.keys())) {
      if (!activeEnemyIds.has(id)) {
        this.removeEnemy(id);
      }
    }

    if (livingPlayers.length === 0) {
      return directives;
    }

    // Advance timers & release invalid/incapacitated/stale tokens
    for (const e of enemies) {
      if (!e.alive) continue;
      const rec = this.getOrCreateEnemyRec(e.id);

      if (rec.tokenCooldown > 0) {
        rec.tokenCooldown = Math.max(0, rec.tokenCooldown - dt);
      }
      if (rec.rebalanceTimer > 0) {
        rec.rebalanceTimer -= dt;
      }
      rec.orbitShiftTimer -= dt;
      if (rec.orbitShiftTimer <= 0) {
        rec.orbitShiftTimer = randRange(1.6, 2.7);
        if (Math.random() < 0.55) {
          rec.orbitLaneSign = rec.orbitLaneSign === 1 ? -1 : 1;
        }
        if (Math.random() < 0.35) {
          rec.orbitSide = rec.orbitSide === 1 ? -1 : 1;
        }
        rec.orbitRadius = randRange(M16_CIRCLE_MIN_X, M16_CIRCLE_MAX_X);
      }

      if (e.incapacitated) {
        if (rec.hasToken) {
          this.releaseToken(e.id, true);
        }
        continue;
      }

      if (rec.hasToken) {
        // Verify target still alive
        if (rec.targetSlotId === null || !livingPlayerMap.has(rec.targetSlotId)) {
          this.releaseToken(e.id, false);
        } else if (!e.busyAttacking) {
          // If an enemy holds a token too long chasing a kiting player without swinging, recycle it
          rec.tokenHoldTime += dt;
          if (rec.tokenHoldTime > 3.1) {
            this.releaseToken(e.id, false);
            rec.tokenCooldown = 0.45;
          }
        }
      }
    }

    // Validate playerSlots references (defensive cleanup)
    for (const [slotId, ps] of this.playerSlots.entries()) {
      for (const holderId of Array.from(ps.tokenHolderIds)) {
        const rec = this.enemies.get(holderId);
        if (!rec || !rec.hasToken || rec.targetSlotId !== slotId) {
          ps.tokenHolderIds.delete(holderId);
        }
      }
      if (ps.leftHolderId !== null && !ps.tokenHolderIds.has(ps.leftHolderId)) {
        ps.leftHolderId = null;
      }
      if (ps.rightHolderId !== null && !ps.tokenHolderIds.has(ps.rightHolderId)) {
        ps.rightHolderId = null;
      }
    }

    // STEP A: Co-op Smart Target Distribution (spread horde across living teammates)
    const assignedCounts = new Map<number, number>();
    for (const p of livingPlayers) {
      assignedCounts.set(p.slotId, 0);
    }

    // Count enemies whose target is locked right now (holding token or mid-attack)
    for (const e of enemies) {
      if (!e.alive) continue;
      const rec = this.getOrCreateEnemyRec(e.id);
      if (rec.targetSlotId !== null && !livingPlayerMap.has(rec.targetSlotId)) {
        rec.targetSlotId = null;
      }
      if (rec.targetSlotId !== null && (rec.hasToken || e.busyAttacking)) {
        assignedCounts.set(
          rec.targetSlotId,
          (assignedCounts.get(rec.targetSlotId) ?? 0) + 1
        );
      }
    }

    // Assign or rebalance remaining enemies to the living player with fewest assigned enemies
    for (const e of enemies) {
      if (!e.alive) continue;
      const rec = this.getOrCreateEnemyRec(e.id);
      if (rec.hasToken || e.busyAttacking) continue;

      const needsTarget =
        rec.targetSlotId === null || !livingPlayerMap.has(rec.targetSlotId);
      const shouldRebalance = !needsTarget && rec.rebalanceTimer <= 0 && !e.incapacitated;

      if (needsTarget || shouldRebalance) {
        let bestSlotId = livingPlayers[0].slotId;
        let bestScore = Infinity;

        for (const p of livingPlayers) {
          const load = assignedCounts.get(p.slotId) ?? 0;
          const dist = Math.hypot(p.x - e.x, (p.footY - e.footY) * 1.35);
          // Strong load-balancing weight (460px per extra assigned enemy) spreads enemies across Co-op team
          const stickyBonus = rec.targetSlotId === p.slotId ? -70 : 0;
          const score = load * 460 + dist + stickyBonus;
          if (score < bestScore) {
            bestScore = score;
            bestSlotId = p.slotId;
          }
        }

        rec.targetSlotId = bestSlotId;
        rec.rebalanceTimer = randRange(1.0, 1.8);
      }

      if (rec.targetSlotId !== null) {
        assignedCounts.set(
          rec.targetSlotId,
          (assignedCounts.get(rec.targetSlotId) ?? 0) + 1
        );
      }
    }

    // STEP B: Grant Attack Tokens per living human player (respecting difficulty cap & swap interval)
    for (const p of livingPlayers) {
      const ps = this.getOrCreatePlayerSlot(p.slotId);
      const totalAssigned = assignedCounts.get(p.slotId) ?? 0;
      const tokenCap =
        totalAssigned >= 4
          ? tuning.maxTokensPerHumanCrowd
          : tuning.maxTokensPerHuman;

      if (ps.tokenHolderIds.size >= tokenCap || ps.nextGrantTimer > 0) {
        continue;
      }

      // Gather eligible candidates targeting this player
      const candidates: Array<{ e: M16DirectorEnemyView; rec: M16EnemyRecord; score: number }> = [];
      const hasFreeMeleeSlot = ps.leftHolderId === null || ps.rightHolderId === null;

      for (const e of enemies) {
        if (!e.alive || e.incapacitated) continue;
        const rec = this.getOrCreateEnemyRec(e.id);
        if (rec.targetSlotId !== p.slotId) continue;
        if (rec.hasToken || rec.tokenCooldown > 0) continue;

        const isMelee = isMeleeEnemyKind(e.kind);
        // Melee zombies require at least one free flanking slot (max 2 melee slots per player)
        if (isMelee && !hasFreeMeleeSlot) continue;

        // Ignore enemies still far off-screen
        if (e.x < bounds.minX - 60 || e.x > bounds.maxX + 60) continue;

        const dx = Math.abs(p.x - e.x);
        const dy = Math.abs(p.footY - e.footY);
        let score = dx + dy * 1.3;

        // Give Dasher / TI slight priority when already positioned in their ideal firing zone
        if (e.kind === 'dasher' && dx >= 195 && dx <= 460) {
          score -= 110;
        } else if (e.kind === 'ti' && dx >= 230 && dx <= 490) {
          score -= 95;
        }

        candidates.push({ e, rec, score });
      }

      if (candidates.length === 0) continue;
      candidates.sort((a, b) => a.score - b.score);

      const chosen = candidates[0];
      const chosenIsMelee = isMeleeEnemyKind(chosen.e.kind);
      let assignedSide: FlankSide | null = null;

      if (chosenIsMelee) {
        const leftX = p.x - M16_MELEE_SLOT_OFFSET_X;
        const rightX = p.x + M16_MELEE_SLOT_OFFSET_X;
        const leftBlocked = leftX < bounds.minX + 26;
        const rightBlocked = rightX > bounds.maxX - 26;

        if (ps.leftHolderId === null && ps.rightHolderId === null) {
          if (leftBlocked && !rightBlocked) {
            assignedSide = 1;
          } else if (rightBlocked && !leftBlocked) {
            assignedSide = -1;
          } else {
            assignedSide = chosen.e.x <= p.x ? -1 : 1;
          }
        } else if (ps.leftHolderId === null) {
          assignedSide = -1;
        } else if (ps.rightHolderId === null) {
          assignedSide = 1;
        }

        if (assignedSide === null) continue;
        if (assignedSide === -1) ps.leftHolderId = chosen.e.id;
        else ps.rightHolderId = chosen.e.id;
      }

      chosen.rec.hasToken = true;
      chosen.rec.flankSide = assignedSide;
      chosen.rec.tokenHoldTime = 0;
      ps.tokenHolderIds.add(chosen.e.id);
      ps.nextGrantTimer = tuning.tokenSwapInterval;
    }

    // STEP C: Build per-enemy movement & combat directives
    for (const e of enemies) {
      if (!e.alive) continue;
      const rec = this.getOrCreateEnemyRec(e.id);
      const targetSlotId = rec.targetSlotId ?? livingPlayers[0].slotId;
      const target = livingPlayerMap.get(targetSlotId) ?? livingPlayers[0];

      let desiredX = target.x;
      let desiredFootY = target.footY;
      let circling = !rec.hasToken;

      if (rec.hasToken) {
        if (isMeleeEnemyKind(e.kind)) {
          const side: FlankSide = rec.flankSide ?? (e.x <= target.x ? -1 : 1);
          desiredX = clamp(
            target.x + side * M16_MELEE_SLOT_OFFSET_X,
            bounds.minX + 20,
            bounds.maxX - 20
          );
          desiredFootY = clamp(target.footY, bounds.floorMinY, bounds.floorMaxY);
        } else if (e.kind === 'dasher') {
          const side: FlankSide = e.x <= target.x ? -1 : 1;
          desiredX = clamp(
            target.x + side * 310,
            bounds.minX + 30,
            bounds.maxX - 30
          );
          desiredFootY = clamp(target.footY, bounds.floorMinY, bounds.floorMaxY);
        } else {
          // Arremessador de TI
          const side: FlankSide = e.x <= target.x ? -1 : 1;
          desiredX = clamp(
            target.x + side * 355,
            bounds.minX + 35,
            bounds.maxX - 35
          );
          desiredFootY = clamp(target.footY, bounds.floorMinY, bounds.floorMaxY);
        }
      } else {
        // CIRCLING / ORBITING: Stay 180px–280px away horizontally (or further for ranged/dasher)
        // and stagger footY so enemies ring around the player without piling on top!
        const extraRange = e.kind === 'ti' ? 85 : e.kind === 'dasher' ? 55 : 0;
        const radius = rec.orbitRadius + extraRange;

        // Flip orbit side if hugging wall/camera edge
        let side = rec.orbitSide;
        const candX = target.x + side * radius;
        if (candX < bounds.minX + 32) side = 1;
        else if (candX > bounds.maxX - 32) side = -1;
        rec.orbitSide = side;

        desiredX = clamp(
          target.x + side * radius,
          bounds.minX + 26,
          bounds.maxX - 26
        );

        let candY = target.footY + rec.orbitLaneSign * rec.orbitLaneMag;
        if (candY < bounds.floorMinY + 6 || candY > bounds.floorMaxY - 6) {
          rec.orbitLaneSign = rec.orbitLaneSign === 1 ? -1 : 1;
          candY = target.footY + rec.orbitLaneSign * rec.orbitLaneMag;
        }
        desiredFootY = clamp(candY, bounds.floorMinY + 4, bounds.floorMaxY - 4);
      }

      directives.set(e.id, {
        targetSlotId: target.slotId,
        hasToken: rec.hasToken,
        flankSide: rec.flankSide,
        desiredX,
        desiredFootY,
        circling,
        telegraphSec: tuning.telegraphSec,
      });
    }

    return directives;
  }

  /**
   * Soft Enemy Pushbox separation: prevents grounded enemies from ever stacking
   * on the exact same pixel in Missão 16°C.
   */
  public resolveEnemyPushboxes(
    enemies: Array<{
      x: number;
      footY: number;
      airY: number;
      state: string;
    }>,
    bounds: {
      minX: number;
      maxX: number;
      floorMinY: number;
      floorMaxY: number;
    }
  ): void {
    const minDistX = 68;
    const minDistZ = 28;

    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      if (a.state === 'KO' || a.state === 'CHARGE' || a.airY < -14) continue;

      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        if (b.state === 'KO' || b.state === 'CHARGE' || b.airY < -14) continue;

        const dz = Math.abs(b.footY - a.footY);
        if (dz >= minDistZ) continue;

        const dx = b.x - a.x;
        const absDx = Math.abs(dx);
        if (absDx < minDistX) {
          const pushX = (minDistX - absDx) * 0.34;
          const dirX = dx !== 0 ? Math.sign(dx) : i % 2 === 0 ? 1 : -1;
          a.x = clamp(a.x - dirX * pushX, bounds.minX, bounds.maxX);
          b.x = clamp(b.x + dirX * pushX, bounds.minX, bounds.maxX);

          if (absDx < 46) {
            const dirZ = b.footY >= a.footY ? 1 : -1;
            const pushZ = (minDistZ - dz) * 0.24;
            a.footY = clamp(a.footY - dirZ * pushZ, bounds.floorMinY, bounds.floorMaxY);
            b.footY = clamp(b.footY + dirZ * pushZ, bounds.floorMinY, bounds.floorMaxY);
          }
        }
      }
    }
  }
}

/* ============================================================================
 * 2. FREE-FOR-ALL (OFFLINE & ONLINE) — AI DIRECTOR
 * ========================================================================== */

export interface FfaDirectorFighterView {
  slotIndex: number;
  isHuman: boolean;
  x: number;
  footY: number;
  hp: number;
  alive: boolean;
  incapacitated: boolean;
  isAttacking: boolean;
}

export interface FfaCpuDirective {
  /** Chosen target fighter slotIndex (-1 if no living opponent) */
  targetIdx: number;
  /** Whether this CPU is currently authorized to attack its target */
  hasAttackToken: boolean;
  /** Assigned flanking side (-1 left / +1 right) around target */
  flankSide: FlankSide | null;
  /** Desired X coordinate (either flanking slot or 190–260px circling spot) */
  desiredX: number;
  /** Desired depth Y coordinate */
  desiredFootY: number;
  /** True only when all human tokens are full AND no other living CPU is available */
  circling: boolean;
}

interface FfaCpuRecord {
  targetIdx: number;
  hasToken: boolean;
  flankSide: FlankSide | null;
  tokenHoldTime: number;
  breatherTimer: number;
  retargetTimer: number;
  orbitSide: FlankSide;
  orbitRadius: number;
  orbitLaneSign: -1 | 1;
  orbitShiftTimer: number;
}

interface FfaTargetSlots {
  leftCpuIdx: number | null;
  rightCpuIdx: number | null;
  tokenHolders: Set<number>;
  nextGrantTimer: number;
}

export const FFA_FLANK_OFFSET_X = 102;
export const FFA_CIRCLE_MIN_X = 190;
export const FFA_CIRCLE_MAX_X = 260;

export class FfaAiDirector {
  private difficulty: CpuDifficulty;
  private cpus = new Map<number, FfaCpuRecord>();
  private targets = new Map<number, FfaTargetSlots>();

  constructor(difficulty: CpuDifficulty = 'medio') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: CpuDifficulty): void {
    this.difficulty = difficulty;
  }

  public getTuning(): AiDirectorTuning {
    return AI_DIRECTOR_TUNING[this.difficulty];
  }

  public reset(): void {
    this.cpus.clear();
    this.targets.clear();
  }

  private getOrCreateTarget(slotIdx: number): FfaTargetSlots {
    let ts = this.targets.get(slotIdx);
    if (!ts) {
      ts = {
        leftCpuIdx: null,
        rightCpuIdx: null,
        tokenHolders: new Set<number>(),
        nextGrantTimer: 0,
      };
      this.targets.set(slotIdx, ts);
    }
    return ts;
  }

  private getOrCreateCpu(cpuIdx: number): FfaCpuRecord {
    let rec = this.cpus.get(cpuIdx);
    if (!rec) {
      rec = {
        targetIdx: -1,
        hasToken: false,
        flankSide: null,
        tokenHoldTime: 0,
        breatherTimer: 0,
        retargetTimer: randRange(0.25, 0.75),
        orbitSide: cpuIdx % 2 === 0 ? 1 : -1,
        orbitRadius: FFA_CIRCLE_MIN_X + ((cpuIdx * 31) % (FFA_CIRCLE_MAX_X - FFA_CIRCLE_MIN_X)),
        orbitLaneSign: cpuIdx % 2 === 0 ? 1 : -1,
        orbitShiftTimer: randRange(1.2, 2.2),
      };
      this.cpus.set(cpuIdx, rec);
    }
    return rec;
  }

  /**
   * Releases a CPU's token/flanking slot and gives it a short breather
   * (called after finishing a combo/special, guarding, taking a hit, or KO).
   */
  public releaseCpuToken(cpuIdx: number, applyBreather = true): void {
    const rec = this.cpus.get(cpuIdx);
    if (!rec) return;

    const tuning = this.getTuning();
    if (rec.targetIdx >= 0) {
      const ts = this.targets.get(rec.targetIdx);
      if (ts) {
        if (ts.tokenHolders.delete(cpuIdx)) {
          ts.nextGrantTimer = Math.max(ts.nextGrantTimer, tuning.tokenSwapInterval);
        }
        if (ts.leftCpuIdx === cpuIdx) ts.leftCpuIdx = null;
        if (ts.rightCpuIdx === cpuIdx) ts.rightCpuIdx = null;
      }
    }

    rec.hasToken = false;
    rec.flankSide = null;
    rec.tokenHoldTime = 0;

    if (applyBreather) {
      rec.breatherTimer = Math.max(
        rec.breatherTimer,
        randRange(tuning.ffaBreatherMin, tuning.ffaBreatherMax)
      );
    }
  }

  private assignSideForTarget(
    cpu: FfaDirectorFighterView,
    target: FfaDirectorFighterView,
    ts: FfaTargetSlots,
    leftBound: number,
    rightBound: number
  ): FlankSide | null {
    const leftBlocked = target.x - FFA_FLANK_OFFSET_X < leftBound + 24;
    const rightBlocked = target.x + FFA_FLANK_OFFSET_X > rightBound - 24;

    if (ts.leftCpuIdx === null && ts.rightCpuIdx === null) {
      if (leftBlocked && !rightBlocked) return 1;
      if (rightBlocked && !leftBlocked) return -1;
      return cpu.x <= target.x ? -1 : 1;
    }
    if (ts.leftCpuIdx === null) return -1;
    if (ts.rightCpuIdx === null) return 1;
    return null;
  }

  /**
   * Runs once per Host tick before CPU AI decisions in Free-For-All.
   */
  public update(
    dt: number,
    fighters: FfaDirectorFighterView[],
    bounds: {
      leftBound: number;
      rightBound: number;
      floorMinY: number;
      floorMaxY: number;
    }
  ): Map<number, FfaCpuDirective> {
    const tuning = this.getTuning();
    const directives = new Map<number, FfaCpuDirective>();

    const fighterByIdx = new Map<number, FfaDirectorFighterView>();
    const livingFighters: FfaDirectorFighterView[] = [];
    const livingCpus: FfaDirectorFighterView[] = [];

    for (const f of fighters) {
      fighterByIdx.set(f.slotIndex, f);
      if (f.alive) {
        livingFighters.push(f);
        if (!f.isHuman) livingCpus.push(f);
        const ts = this.getOrCreateTarget(f.slotIndex);
        if (ts.nextGrantTimer > 0) {
          ts.nextGrantTimer = Math.max(0, ts.nextGrantTimer - dt);
        }
      }
    }

    // Clear target slots for dead fighters
    for (const [slotIdx, ts] of this.targets.entries()) {
      const f = fighterByIdx.get(slotIdx);
      if (!f || !f.alive) {
        for (const holderIdx of ts.tokenHolders) {
          const rec = this.cpus.get(holderIdx);
          if (rec) {
            rec.hasToken = false;
            rec.flankSide = null;
            rec.targetIdx = -1;
            rec.tokenHoldTime = 0;
          }
        }
        this.targets.delete(slotIdx);
      }
    }

    // Advance CPU timers & release invalid/hurt/dead tokens
    for (const f of fighters) {
      if (f.isHuman) continue;
      const rec = this.getOrCreateCpu(f.slotIndex);

      if (!f.alive || f.incapacitated) {
        if (rec.hasToken || rec.flankSide !== null) {
          this.releaseCpuToken(f.slotIndex, !f.alive ? false : true);
        }
        if (!f.alive) rec.targetIdx = -1;
        continue;
      }

      if (rec.breatherTimer > 0) {
        rec.breatherTimer = Math.max(0, rec.breatherTimer - dt);
      }
      if (rec.retargetTimer > 0) {
        rec.retargetTimer -= dt;
      }
      rec.orbitShiftTimer -= dt;
      if (rec.orbitShiftTimer <= 0) {
        rec.orbitShiftTimer = randRange(1.2, 2.3);
        if (Math.random() < 0.5) rec.orbitLaneSign = rec.orbitLaneSign === 1 ? -1 : 1;
        if (Math.random() < 0.35) rec.orbitSide = rec.orbitSide === 1 ? -1 : 1;
        rec.orbitRadius = randRange(FFA_CIRCLE_MIN_X, FFA_CIRCLE_MAX_X);
      }

      // Verify existing target is still alive
      const curTarget = rec.targetIdx >= 0 ? fighterByIdx.get(rec.targetIdx) : undefined;
      if (!curTarget || !curTarget.alive || curTarget.slotIndex === f.slotIndex) {
        this.releaseCpuToken(f.slotIndex, false);
        rec.targetIdx = -1;
      } else if (rec.hasToken) {
        rec.tokenHoldTime += dt;
        // Recycle human tokens after sustained engagement so CPUs naturally rotate
        if (curTarget.isHuman && !f.isAttacking && rec.tokenHoldTime > 3.6) {
          this.releaseCpuToken(f.slotIndex, true);
        }
      }
    }

    // Defensive cleanup of stale target references
    for (const [tIdx, ts] of this.targets.entries()) {
      for (const hIdx of Array.from(ts.tokenHolders)) {
        const rec = this.cpus.get(hIdx);
        const cpu = fighterByIdx.get(hIdx);
        if (!rec || !cpu || !cpu.alive || !rec.hasToken || rec.targetIdx !== tIdx) {
          ts.tokenHolders.delete(hIdx);
        }
      }
      if (ts.leftCpuIdx !== null && !ts.tokenHolders.has(ts.leftCpuIdx)) {
        ts.leftCpuIdx = null;
      }
      if (ts.rightCpuIdx !== null && !ts.tokenHolders.has(ts.rightCpuIdx)) {
        ts.rightCpuIdx = null;
      }
    }

    // Count total CPUs alive to determine 'dificil' crowd cap (2..3)
    const humanTokenCap =
      livingCpus.length >= 4
        ? tuning.maxTokensPerHumanCrowd
        : tuning.maxTokensPerHuman;

    // Sort CPUs so closer / ready CPUs claim slots cleanly
    const activeCpus = livingCpus.filter((c) => !c.incapacitated);

    for (const cpu of activeCpus) {
      const rec = this.getOrCreateCpu(cpu.slotIndex);

      // Keep existing active token target unless retarget timer elapsed while idle
      if (rec.hasToken && rec.targetIdx >= 0) {
        continue;
      }

      // Evaluate opponents
      const opponents = livingFighters.filter((o) => o.slotIndex !== cpu.slotIndex);
      if (opponents.length === 0) {
        rec.targetIdx = -1;
        continue;
      }

      // Helper to check if target can accept a new Attack Token from this CPU
      const canClaimTarget = (cand: FfaDirectorFighterView): boolean => {
        const ts = this.getOrCreateTarget(cand.slotIndex);
        if (cand.isHuman) {
          if (ts.tokenHolders.size >= humanTokenCap) return false;
          if (ts.nextGrantTimer > 0) return false;
          if (rec.breatherTimer > 0) return false;
          // At most 2 melee flanking slots; a 3rd token (on dificil) is allowed as ranged/pressure
          return true;
        } else {
          // CPU vs CPU: cap at 2 attackers per CPU so fights spread across the whole arena!
          if (ts.tokenHolders.size >= 2) return false;
          return true;
        }
      };

      // Rank candidates: closest + low HP bonus, prioritizing targets with open tokens/slots
      const scored = opponents.map((cand) => {
        const dist = Math.hypot(cand.x - cpu.x, (cand.footY - cpu.footY) * 1.55);
        const hpBonus = cand.hp < 26 ? -65 : 0;
        const ts = this.getOrCreateTarget(cand.slotIndex);
        const crowdPenalty = ts.tokenHolders.size * (cand.isHuman ? 280 : 220);
        const stickyBonus = rec.targetIdx === cand.slotIndex ? -45 : 0;
        return {
          cand,
          claimable: canClaimTarget(cand),
          score: dist + hpBonus + crowdPenalty + stickyBonus,
        };
      });
      scored.sort((a, b) => a.score - b.score);

      if (rec.breatherTimer > 0) {
        // Short breather after combo/guard/hurt: hold safe spacing briefly before re-engaging
        const fallbackTarget = scored[0].cand;
        rec.targetIdx = fallbackTarget.slotIndex;
        rec.hasToken = false;
        rec.flankSide = null;
        continue;
      }

      // 1) Try best claimable opponent first.
      //    If preferred human's tokens are full, this AUTOMATICALLY picks another available CPU!
      const picked = scored.find((s) => s.claimable);

      if (picked) {
        const target = picked.cand;
        const ts = this.getOrCreateTarget(target.slotIndex);
        const side = this.assignSideForTarget(
          cpu,
          target,
          ts,
          bounds.leftBound,
          bounds.rightBound
        );

        rec.targetIdx = target.slotIndex;
        rec.hasToken = true;
        rec.flankSide = side;
        rec.tokenHoldTime = 0;
        rec.retargetTimer = randRange(0.85, 1.5);
        ts.tokenHolders.add(cpu.slotIndex);
        if (side === -1) ts.leftCpuIdx = cpu.slotIndex;
        else if (side === 1) ts.rightCpuIdx = cpu.slotIndex;
        if (target.isHuman) {
          ts.nextGrantTimer = tuning.tokenSwapInterval;
        }
      } else {
        // No open token right now (e.g., all human tokens are full):
        // Automatically switch to another living CPU on the floor so fights spread out!
        const otherCpu = scored.find((s) => !s.cand.isHuman);
        if (otherCpu) {
          rec.targetIdx = otherCpu.cand.slotIndex;
          rec.hasToken = true;
          rec.flankSide = cpu.x <= otherCpu.cand.x ? -1 : 1;
          rec.retargetTimer = randRange(0.7, 1.2);
        } else {
          // Only human(s) left and all human tokens are full -> circle politely at 190–260px!
          rec.targetIdx = scored[0].cand.slotIndex;
          rec.hasToken = false;
          rec.flankSide = null;
          rec.retargetTimer = 0.45;
        }
      }
    }

    // Build final directives for every living CPU
    for (const cpu of livingCpus) {
      const rec = this.getOrCreateCpu(cpu.slotIndex);
      const target = rec.targetIdx >= 0 ? fighterByIdx.get(rec.targetIdx) : undefined;
      if (!target || !target.alive) {
        directives.set(cpu.slotIndex, {
          targetIdx: -1,
          hasAttackToken: false,
          flankSide: null,
          desiredX: cpu.x,
          desiredFootY: cpu.footY,
          circling: false,
        });
        continue;
      }

      if (rec.hasToken) {
        // Opposite-side flanking position (left or right of target)
        const side: FlankSide = rec.flankSide ?? (cpu.x <= target.x ? -1 : 1);
        // If a 3rd CPU has a token without a melee flank slot (on DIFICIL), keep slight mid-range pressure
        const distX = rec.flankSide !== null ? FFA_FLANK_OFFSET_X : 175;
        const desiredX = clamp(
          target.x + side * distX,
          bounds.leftBound + 20,
          bounds.rightBound - 20
        );
        const laneBias = ((cpu.slotIndex % 3) - 1) * 10;
        const desiredFootY = clamp(
          target.footY + laneBias,
          bounds.floorMinY,
          bounds.floorMaxY
        );
        directives.set(cpu.slotIndex, {
          targetIdx: target.slotIndex,
          hasAttackToken: true,
          flankSide: side,
          desiredX,
          desiredFootY,
          circling: false,
        });
      } else {
        // Circling at 190–260px waiting for a human token to open
        let side = rec.orbitSide;
        const candX = target.x + side * rec.orbitRadius;
        if (candX < bounds.leftBound + 32) side = 1;
        else if (candX > bounds.rightBound - 32) side = -1;
        rec.orbitSide = side;

        const desiredX = clamp(
          target.x + side * rec.orbitRadius,
          bounds.leftBound + 24,
          bounds.rightBound - 24
        );
        let candY = target.footY + rec.orbitLaneSign * 56;
        if (candY < bounds.floorMinY + 8 || candY > bounds.floorMaxY - 8) {
          rec.orbitLaneSign = rec.orbitLaneSign === 1 ? -1 : 1;
          candY = target.footY + rec.orbitLaneSign * 56;
        }
        const desiredFootY = clamp(candY, bounds.floorMinY + 4, bounds.floorMaxY - 4);

        directives.set(cpu.slotIndex, {
          targetIdx: target.slotIndex,
          hasAttackToken: false,
          flankSide: null,
          desiredX,
          desiredFootY,
          circling: true,
        });
      }
    }

    return directives;
  }
}

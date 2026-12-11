import { PlayerActionKey, PlayerInputState } from './input';
import { CpuDifficulty, FighterAction } from './types';

export interface AiFighterView {
  x: number;
  y: number;
  facing: 1 | -1;
  hp: number;
  meter: number;
  action: FighterAction;
  grounded: boolean;
}

interface DifficultyTuning {
  actionIntervalMin: number; // seconds between decisions/attacks
  actionIntervalMax: number;
  blockChance: number; // 0..1 reactive defense rate
  blockJumpAttacks: boolean; // actively blocks jumping opponents
  jumpOverProjectileChance: number;
  special1Chance: number;
  superChance: number;
  antiAirChance: number;
  comboChainChance: number; // chance to follow punch -> kick -> heavy
  comboMaxHits: 1 | 2 | 3;
  approachWeight: number;
  idleWeightClose: number;
  jumpInChance: number;
  airAttackChance: number;
  punishBonus: boolean;
}

const DIFFICULTY_TUNING: Record<CpuDifficulty, DifficultyTuning> = {
  facil: {
    actionIntervalMin: 0.75,
    actionIntervalMax: 1.15,
    blockChance: 0.15,
    blockJumpAttacks: false,
    jumpOverProjectileChance: 0.1,
    special1Chance: 0.15,
    superChance: 0.06,
    antiAirChance: 0.12,
    comboChainChance: 0.04,
    comboMaxHits: 1,
    approachWeight: 0.48,
    idleWeightClose: 0.56,
    jumpInChance: 0.06,
    airAttackChance: 0.28,
    punishBonus: false,
  },
  medio: {
    actionIntervalMin: 0.42,
    actionIntervalMax: 0.65,
    blockChance: 0.4,
    blockJumpAttacks: false,
    jumpOverProjectileChance: 0.28,
    special1Chance: 0.36,
    superChance: 0.28,
    antiAirChance: 0.36,
    comboChainChance: 0.28,
    comboMaxHits: 2,
    approachWeight: 0.62,
    idleWeightClose: 0.28,
    jumpInChance: 0.12,
    airAttackChance: 0.62,
    punishBonus: false,
  },
  dificil: {
    actionIntervalMin: 0.18,
    actionIntervalMax: 0.3,
    blockChance: 0.7,
    blockJumpAttacks: true,
    jumpOverProjectileChance: 0.45,
    special1Chance: 0.62,
    superChance: 0.82,
    antiAirChance: 0.68,
    comboChainChance: 0.72,
    comboMaxHits: 3,
    approachWeight: 0.76,
    idleWeightClose: 0.1,
    jumpInChance: 0.2,
    airAttackChance: 0.9,
    punishBonus: true,
  },
};

const KEYS: PlayerActionKey[] = [
  'up',
  'down',
  'left',
  'right',
  'punch',
  'kick',
  'heavy',
  'special',
];

function createAiInput(): PlayerInputState {
  const held = {} as Record<PlayerActionKey, boolean>;
  const justPressed = {} as Record<PlayerActionKey, boolean>;
  const lastPressTime = {} as Record<PlayerActionKey, number>;
  for (const k of KEYS) {
    held[k] = false;
    justPressed[k] = false;
    lastPressTime[k] = -10;
  }
  return { held, justPressed, lastPressTime };
}

function randRange(min: number, max: number): number {
  return min + Math.random() * Math.max(0, max - min);
}

/**
 * Arcade CPU Fighter Controller with 3 genuinely balanced difficulty tiers:
 * - facil   (750–1150ms reaction, ~15% block, rare specials, clear openings)
 * - medio   (420–650ms reaction, ~40% block, balanced specials & occasional Super)
 * - dificil (180–300ms reaction, ~70% block incl. jumps/specials, punch->kick->heavy combos & strategic Supers)
 */
export class FighterAI {
  private difficulty: CpuDifficulty;
  private thinkTimer = 0.25;
  private currentIntent:
    | 'APPROACH'
    | 'RETREAT'
    | 'BLOCK'
    | 'CROUCH'
    | 'IDLE' = 'APPROACH';
  private intentDuration = 0.3;
  private attackCooldown = 0.45;
  private defenseCheckCooldown = 0;
  private comboQueue: Array<'kick' | 'heavy'> = [];
  private comboStepTimer = 0;

  constructor(difficulty: CpuDifficulty = 'medio') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: CpuDifficulty): void {
    this.difficulty = difficulty;
  }

  public reset(): void {
    const cfg = DIFFICULTY_TUNING[this.difficulty];
    this.thinkTimer = randRange(
      cfg.actionIntervalMin * 0.5,
      cfg.actionIntervalMax * 0.65
    );
    this.currentIntent = 'APPROACH';
    this.intentDuration = 0.28;
    this.attackCooldown = randRange(
      cfg.actionIntervalMin * 0.65,
      cfg.actionIntervalMax * 0.85
    );
    this.defenseCheckCooldown = 0;
    this.comboQueue = [];
    this.comboStepTimer = 0;
  }

  public update(
    dt: number,
    self: AiFighterView,
    opponent: AiFighterView,
    incomingThreat: boolean,
    roundNumber: number
  ): PlayerInputState {
    const input = createAiInput();
    const cfg = DIFFICULTY_TUNING[this.difficulty];

    this.thinkTimer -= dt;
    this.intentDuration -= dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.defenseCheckCooldown = Math.max(0, this.defenseCheckCooldown - dt);

    // Cancel any queued combo if CPU gets hit, knocked out, or airborne
    if (self.action === 'HURT' || self.action === 'KO' || !self.grounded) {
      this.comboQueue = [];
      this.comboStepTimer = 0;
    }

    const dx = opponent.x - self.x;
    const dist = Math.abs(dx);
    const forwardKey: PlayerActionKey = dx >= 0 ? 'right' : 'left';
    const backKey: PlayerActionKey = dx >= 0 ? 'left' : 'right';

    // Mild round escalation on Medium/Hard while keeping Easy beginner-friendly
    const roundAggroBoost =
      this.difficulty === 'facil'
        ? 0
        : Math.min(0.1, (roundNumber - 1) * 0.05);

    const opponentAttacking =
      opponent.action === 'PUNCH' ||
      opponent.action === 'KICK' ||
      opponent.action === 'HEAVY' ||
      opponent.action === 'SPECIAL_1' ||
      opponent.action === 'SPECIAL_2';

    const opponentJumpingIn = !opponent.grounded && dist < 215;
    const isThreatened =
      incomingThreat ||
      (opponentAttacking && dist < 225) ||
      (cfg.blockJumpAttacks && opponentJumpingIn);

    // 1. Execute active combo follow-ups (punch -> kick -> heavy) cleanly
    if (this.comboQueue.length > 0 && self.grounded) {
      this.comboStepTimer -= dt;
      const readyForNext =
        self.action === 'IDLE' ||
        self.action === 'WALK_FWD' ||
        self.action === 'WALK_BACK' ||
        this.comboStepTimer <= 0;

      if (readyForNext && this.comboStepTimer <= 0) {
        const nextMove = this.comboQueue.shift();
        if (nextMove && dist < (nextMove === 'kick' ? 168 : 158)) {
          input.held[nextMove] = true;
          input.justPressed[nextMove] = true;
          this.comboStepTimer = nextMove === 'kick' ? 0.21 : 0.28;
          if (this.comboQueue.length === 0) {
            this.attackCooldown = randRange(
              cfg.actionIntervalMin,
              cfg.actionIntervalMax
            );
          }
          return input;
        } else {
          this.comboQueue = [];
        }
      }
    }

    // 2. Reactive defense when threatened (normals, specials, projectiles, jump-ins on Hard)
    if (isThreatened && this.defenseCheckCooldown <= 0) {
      this.defenseCheckCooldown =
        this.difficulty === 'dificil'
          ? 0.14
          : this.difficulty === 'medio'
            ? 0.28
            : 0.52;

      if (Math.random() < cfg.blockChance) {
        this.currentIntent = 'BLOCK';
        this.intentDuration =
          this.difficulty === 'dificil'
            ? 0.32
            : this.difficulty === 'medio'
              ? 0.25
              : 0.2;
        this.comboQueue = [];
        input.held[backKey] = true;
        return input;
      } else if (
        incomingThreat &&
        self.grounded &&
        Math.random() < cfg.jumpOverProjectileChance
      ) {
        input.held.up = true;
        input.justPressed.up = true;
        input.held[forwardKey] = true;
        this.thinkTimer = randRange(
          cfg.actionIntervalMin * 0.7,
          cfg.actionIntervalMax * 0.85
        );
        return input;
      }
    }

    // 3. Re-evaluate tactical movement intent periodically
    if (this.intentDuration <= 0) {
      const r = Math.random();
      if (dist > 340) {
        const approachChance =
          this.difficulty === 'facil' ? 0.62 : Math.min(0.9, cfg.approachWeight + 0.14);
        this.currentIntent = r < approachChance ? 'APPROACH' : 'IDLE';
        this.intentDuration =
          this.difficulty === 'facil'
            ? randRange(0.45, 0.78)
            : randRange(0.24, 0.46);
      } else if (dist > 155) {
        const aggro = Math.min(0.88, cfg.approachWeight + roundAggroBoost);
        if (r < aggro) {
          this.currentIntent = 'APPROACH';
        } else if (r < aggro + (this.difficulty === 'facil' ? 0.34 : 0.14)) {
          this.currentIntent = 'IDLE';
        } else if (r < aggro + 0.24) {
          this.currentIntent = 'CROUCH';
        } else {
          this.currentIntent = 'RETREAT';
        }
        this.intentDuration =
          this.difficulty === 'facil'
            ? randRange(0.42, 0.75)
            : randRange(0.18, 0.36);
      } else {
        if (r < cfg.idleWeightClose) {
          this.currentIntent = 'IDLE';
        } else if (r < cfg.idleWeightClose + cfg.blockChance * 0.45) {
          this.currentIntent = 'BLOCK';
        } else if (r < cfg.idleWeightClose + cfg.blockChance * 0.45 + 0.25) {
          this.currentIntent = 'APPROACH';
        } else {
          this.currentIntent = 'RETREAT';
        }
        this.intentDuration =
          this.difficulty === 'facil'
            ? randRange(0.38, 0.68)
            : randRange(0.14, 0.28);
      }
    }

    // Apply movement intent
    if (this.currentIntent === 'APPROACH') {
      input.held[forwardKey] = true;
    } else if (
      this.currentIntent === 'BLOCK' ||
      (this.currentIntent === 'RETREAT' && this.difficulty !== 'facil')
    ) {
      input.held[backKey] = true;
    } else if (this.currentIntent === 'RETREAT' && this.difficulty === 'facil') {
      // On Easy, retreat only when opponent is not swinging so Easy doesn't get accidental blocks
      if (!opponentAttacking && !incomingThreat) {
        input.held[backKey] = true;
      }
    } else if (this.currentIntent === 'CROUCH') {
      input.held.down = true;
    }

    // 4. Offensive decision making (respects per-difficulty reaction interval)
    const opponentOpenToPunish =
      cfg.punishBonus &&
      (opponent.action === 'HURT' ||
        opponent.action === 'HEAVY' ||
        opponent.action === 'SPECIAL_1');

    if (
      (this.thinkTimer <= 0 || opponentOpenToPunish) &&
      this.attackCooldown <= 0 &&
      self.grounded
    ) {
      const nextDelay = randRange(
        cfg.actionIntervalMin,
        cfg.actionIntervalMax
      );
      this.thinkTimer = nextDelay;

      // Super Special 2 (100% meter)
      if (self.meter >= 100 && dist < 740 && Math.random() < cfg.superChance) {
        input.held.down = true;
        input.held.special = true;
        input.justPressed.special = true;
        this.attackCooldown = nextDelay + 0.35;
        return input;
      }

      // Special 1 (50% meter)
      if (
        self.meter >= 50 &&
        dist > 115 &&
        dist < 720 &&
        Math.random() < cfg.special1Chance
      ) {
        input.held.special = true;
        input.justPressed.special = true;
        this.attackCooldown = nextDelay + 0.25;
        return input;
      }

      // Anti-air when opponent jumps in close
      if (
        !opponent.grounded &&
        dist < 180 &&
        Math.random() < cfg.antiAirChance
      ) {
        input.held.heavy = true;
        input.justPressed.heavy = true;
        this.attackCooldown = nextDelay;
        return input;
      }

      // Close-range melee mixups & combos
      if (dist < 135) {
        const roll = Math.random();
        if (roll < 0.46) {
          input.held.punch = true;
          input.justPressed.punch = true;
          // Queue punch -> kick (-> heavy on Hard) combo if rolled
          if (
            cfg.comboMaxHits >= 2 &&
            Math.random() < cfg.comboChainChance
          ) {
            this.comboQueue =
              cfg.comboMaxHits >= 3 ? ['kick', 'heavy'] : ['kick'];
            this.comboStepTimer = 0.17;
            this.attackCooldown = 0.14;
          } else {
            this.attackCooldown = nextDelay;
          }
        } else if (roll < 0.8) {
          input.held.kick = true;
          input.justPressed.kick = true;
          if (
            cfg.comboMaxHits >= 3 &&
            Math.random() < cfg.comboChainChance * 0.75
          ) {
            this.comboQueue = ['heavy'];
            this.comboStepTimer = 0.22;
            this.attackCooldown = 0.16;
          } else {
            this.attackCooldown = nextDelay;
          }
        } else {
          input.held.heavy = true;
          input.justPressed.heavy = true;
          this.attackCooldown = nextDelay + 0.08;
        }
        return input;
      }

      // Mid-range poke or jump-in
      if (dist >= 135 && dist < 195) {
        const roll = Math.random();
        if (roll < 0.48) {
          input.held.kick = true;
          input.justPressed.kick = true;
          this.attackCooldown = nextDelay;
        } else if (roll < 0.72) {
          input.held.heavy = true;
          input.justPressed.heavy = true;
          this.attackCooldown = nextDelay + 0.08;
        } else if (roll < 0.72 + cfg.jumpInChance) {
          input.held.up = true;
          input.justPressed.up = true;
          input.held[forwardKey] = true;
          this.attackCooldown = nextDelay;
        }
        return input;
      }

      // Occasional jump-in from further away
      if (dist >= 220 && dist < 390 && Math.random() < cfg.jumpInChance) {
        input.held.up = true;
        input.justPressed.up = true;
        input.held[forwardKey] = true;
        this.attackCooldown = nextDelay;
      }
    }

    // 5. Air attack while jumping close to opponent
    if (
      !self.grounded &&
      dist < 165 &&
      this.attackCooldown <= 0 &&
      Math.random() < cfg.airAttackChance
    ) {
      input.held.kick = true;
      input.justPressed.kick = true;
      this.attackCooldown = randRange(
        cfg.actionIntervalMin * 0.7,
        cfg.actionIntervalMax * 0.9
      );
    }

    return input;
  }
}

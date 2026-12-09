import { PlayerActionKey, PlayerInputState } from './input';
import { FighterAction } from './types';

export interface AiFighterView {
  x: number;
  y: number;
  facing: 1 | -1;
  hp: number;
  meter: number;
  action: FighterAction;
  grounded: boolean;
}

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

/**
 * Challenging 90s Arcade CPU Fighter Controller.
 * Performs footsies, reactive blocking, anti-air kicks, combos, and specials.
 */
export class FighterAI {
  private thinkTimer = 0;
  private currentIntent:
    | 'APPROACH'
    | 'RETREAT'
    | 'BLOCK'
    | 'CROUCH'
    | 'IDLE' = 'APPROACH';
  private intentDuration = 0.25;
  private attackCooldown = 0.35;

  public reset(): void {
    this.thinkTimer = 0.15;
    this.currentIntent = 'APPROACH';
    this.intentDuration = 0.25;
    this.attackCooldown = 0.45;
  }

  public update(
    dt: number,
    self: AiFighterView,
    opponent: AiFighterView,
    incomingThreat: boolean,
    roundNumber: number
  ): PlayerInputState {
    const input = createAiInput();
    this.thinkTimer -= dt;
    this.intentDuration -= dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    const dx = opponent.x - self.x;
    const dist = Math.abs(dx);
    const forwardKey: PlayerActionKey = dx >= 0 ? 'right' : 'left';
    const backKey: PlayerActionKey = dx >= 0 ? 'left' : 'right';

    // Scale aggressiveness slightly by round number
    const aggro = 0.58 + Math.min(0.22, (roundNumber - 1) * 0.1);

    const opponentAttacking =
      opponent.action === 'PUNCH' ||
      opponent.action === 'KICK' ||
      opponent.action === 'HEAVY' ||
      opponent.action === 'SPECIAL_1' ||
      opponent.action === 'SPECIAL_2';

    // Reactive defense when threatened
    if (
      (incomingThreat || (opponentAttacking && dist < 210)) &&
      this.thinkTimer <= 0.08
    ) {
      if (Math.random() < 0.62) {
        this.currentIntent = 'BLOCK';
        this.intentDuration = 0.26;
      } else if (incomingThreat && self.grounded && Math.random() < 0.45) {
        input.held.up = true;
        input.justPressed.up = true;
        input.held[forwardKey] = true;
        this.thinkTimer = 0.22;
        return input;
      }
    }

    // Re-evaluate tactical intent periodically
    if (this.intentDuration <= 0) {
      const r = Math.random();
      if (dist > 340) {
        this.currentIntent = r < 0.8 ? 'APPROACH' : 'IDLE';
        this.intentDuration = 0.28 + Math.random() * 0.28;
      } else if (dist > 155) {
        if (r < aggro) {
          this.currentIntent = 'APPROACH';
        } else if (r < 0.84) {
          this.currentIntent = 'RETREAT';
        } else {
          this.currentIntent = 'CROUCH';
        }
        this.intentDuration = 0.2 + Math.random() * 0.22;
      } else {
        if (r < 0.36) {
          this.currentIntent = 'BLOCK';
        } else if (r < 0.65) {
          this.currentIntent = 'RETREAT';
        } else {
          this.currentIntent = 'IDLE';
        }
        this.intentDuration = 0.16 + Math.random() * 0.18;
      }
    }

    // Apply movement intent
    if (this.currentIntent === 'APPROACH') {
      input.held[forwardKey] = true;
    } else if (this.currentIntent === 'RETREAT' || this.currentIntent === 'BLOCK') {
      input.held[backKey] = true;
    } else if (this.currentIntent === 'CROUCH') {
      input.held.down = true;
    }

    // Attack decision making
    if (this.thinkTimer <= 0 && this.attackCooldown <= 0 && self.grounded) {
      this.thinkTimer = 0.1 + Math.random() * 0.12;

      // Super Special 2 (100% meter)
      if (self.meter >= 100 && dist < 700 && Math.random() < 0.55) {
        input.held.down = true;
        input.held.special = true;
        input.justPressed.special = true;
        this.attackCooldown = 0.75;
        return input;
      }

      // Special 1 (50% meter)
      if (self.meter >= 50 && dist > 140 && dist < 720 && Math.random() < 0.34) {
        input.held.special = true;
        input.justPressed.special = true;
        this.attackCooldown = 0.65;
        return input;
      }

      // Anti-air when opponent jumps in close
      if (!opponent.grounded && dist < 175 && Math.random() < 0.55) {
        input.held.heavy = true;
        input.justPressed.heavy = true;
        this.attackCooldown = 0.45;
        return input;
      }

      // Close-range melee mixups
      if (dist < 130) {
        const roll = Math.random();
        if (roll < 0.44) {
          input.held.punch = true;
          input.justPressed.punch = true;
          this.attackCooldown = 0.24;
        } else if (roll < 0.78) {
          input.held.kick = true;
          input.justPressed.kick = true;
          this.attackCooldown = 0.34;
        } else {
          input.held.heavy = true;
          input.justPressed.heavy = true;
          this.attackCooldown = 0.5;
        }
        return input;
      }

      // Mid-range poke or jump-in
      if (dist >= 130 && dist < 195) {
        const roll = Math.random();
        if (roll < 0.5) {
          input.held.kick = true;
          input.justPressed.kick = true;
          this.attackCooldown = 0.38;
        } else if (roll < 0.72) {
          input.held.heavy = true;
          input.justPressed.heavy = true;
          this.attackCooldown = 0.52;
        } else if (roll < 0.84) {
          input.held.up = true;
          input.justPressed.up = true;
          input.held[forwardKey] = true;
          this.attackCooldown = 0.45;
        }
        return input;
      }

      // Occasional jump-in from further away
      if (dist >= 220 && dist < 390 && Math.random() < 0.14) {
        input.held.up = true;
        input.justPressed.up = true;
        input.held[forwardKey] = true;
        this.attackCooldown = 0.45;
      }
    }

    // Air attack while jumping close to opponent
    if (!self.grounded && dist < 165 && this.attackCooldown <= 0) {
      input.held.kick = true;
      input.justPressed.kick = true;
      this.attackCooldown = 0.35;
    }

    return input;
  }
}

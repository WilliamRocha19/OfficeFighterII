export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
export const GROUND_Y = 655;
export const KWID_GROUND_Y = 640;
export const TARGET_IDLE_HEIGHT = 228;
export const KWID_TARGET_WIDTH = 385;
export const STAGE_LEFT = 95;
export const STAGE_RIGHT = 1185;

export type ScreenState =
  | 'LOADING'
  | 'TITLE'
  | 'SELECT'
  | 'PLAYING'
  | 'VICTORY';

export type GameMode =
  | 'ARCADE_CPU'
  | 'PVP'
  | 'BONUS_1P'
  | 'BONUS_2P';

export type GraphicMode = '16bit' | '32bit';

export type VirtualUiAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'punch'
  | 'kick'
  | 'heavy'
  | 'special'
  | 'start'
  | 'select';

export type VirtualUiInputHandler = (
  action: VirtualUiAction,
  pressed: boolean
) => void;

export type FighterId = 'will' | 'paulo';

export type FighterAction =
  | 'IDLE'
  | 'WALK_FWD'
  | 'WALK_BACK'
  | 'JUMP'
  | 'CROUCH'
  | 'PUNCH'
  | 'KICK'
  | 'HEAVY'
  | 'SPECIAL_1'
  | 'SPECIAL_2'
  | 'GUARD'
  | 'HURT'
  | 'KO'
  | 'VICTORY';

export interface SpriteCell {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface FighterSprites {
  cells: SpriteCell[]; // 15 cells
  p2AltCells: SpriteCell[]; // Mirror match hue-shifted cells
  scale: number; // Derived from Idle (cell 0) height -> TARGET_IDLE_HEIGHT
  portraitUrl: string;
  portraitAltUrl: string;
  bigPortraitUrl: string;
  bigPortraitAltUrl: string;
  bigPortrait16Url: string;
  bigPortraitAlt16Url: string;
  bigPortrait32Url: string;
  bigPortraitAlt32Url: string;
  victoryUrl: string;
  victoryAltUrl: string;
}

export interface GameAssets {
  fighters: Record<FighterId, FighterSprites>;
  vfx: SpriteCell[]; // 5 cells: [0] pigeon, [1] ppt1, [2] ppt2, [3] fire pillar, [4] hit spark
  kwid: SpriteCell[]; // 4 cells: [0] intact, [1] light, [2] heavy, [3] burning wreck
  kwidUrls: string[];
  kwidUrls16: string[];
  kwidUrls32: string[];
  arenas: {
    escritorio: HTMLImageElement;
    kwid: HTMLImageElement;
  };
  arenaUrls16: {
    escritorio: string;
    kwid: string;
  };
  arenaUrls32: {
    escritorio: string;
    kwid: string;
  };
}

export interface MoveSpec {
  startup: number; // seconds
  active: number; // seconds
  recovery: number; // seconds
  damage: number;
  rangeX: number;
  reachYTop: number; // offset above feet
  reachYBottom: number; // offset above feet
  knockbackX: number;
  knockbackY: number;
  hitstop: number; // seconds
  hitstun: number; // seconds
  meterGainHit: number;
  meterGainBlock: number;
  isHeavy?: boolean;
}

export interface SpecialMoveMeta {
  name: string;
  cost: number;
  commandP1: string;
  commandP2: string;
  summary: string;
}

export interface FighterConfig {
  id: FighterId;
  name: string;
  shortName: string;
  archetype: string;
  victoryQuote: string;
  accentColor: string;
  secondaryColor: string;
  walkSpeed: number;
  jumpVelocity: number;
  maxHp: number;
  sheetUrl: string;
  bigPortraitUrl?: string;
  special1: SpecialMoveMeta;
  special2: SpecialMoveMeta;
  moves: {
    punch: MoveSpec;
    kick: MoveSpec;
    heavy: MoveSpec;
  };
}

export interface HudFighterSnapshot {
  slot: 1 | 2;
  fighterId: FighterId;
  name: string;
  archetype: string;
  hp: number;
  displayHp: number; // trailing bar
  maxHp: number;
  meter: number; // 0..100
  roundsWon: number;
  combo: number;
  score: number;
  isCpu: boolean;
  isAltPalette: boolean;
}

export interface HudKwidSnapshot {
  active: boolean;
  hp: number;
  displayHp: number;
  maxHp: number;
  stage: 0 | 1 | 2 | 3;
}

export interface MatchHudState {
  mode: GameMode;
  timer: number;
  roundNumber: number;
  announcement: string | null;
  announcementSub: string | null;
  superFlashBanner: string | null;
  p1: HudFighterSnapshot;
  p2: HudFighterSnapshot | null;
  kwid: HudKwidSnapshot;
  paused: boolean;
  showCommandList: boolean;
}

export interface MatchResult {
  mode: GameMode;
  winnerSlot: 1 | 2 | 'DRAW' | null;
  winnerFighterId: FighterId | null;
  winnerAltPalette: boolean;
  perfectWin: boolean;
  roundsP1: number;
  roundsP2: number;
  // Bonus mode fields
  kwidDestroyed: boolean;
  kwidFinalStage: 0 | 1 | 2 | 3;
  kwidRemainingHpPct: number;
  timeRemaining: number;
  p1Score: number;
  p2Score: number;
  p1FighterId: FighterId;
  p2FighterId: FighterId | null;
  grade: 'S' | 'A' | 'B' | 'C';
}

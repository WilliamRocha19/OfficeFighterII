export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
export const GROUND_Y = 655;
export const TORII_GROUND_Y = 648;
export const KWID_GROUND_Y = 640;
export const TARGET_IDLE_HEIGHT = 228;
export const KWID_TARGET_WIDTH = 385;
export const STAGE_LEFT = 95;
export const STAGE_RIGHT = 1185;

export const FFA_FLOOR_MIN_Y = 518; // ~72% of 720p (208px on 288p grid)
export const FFA_FLOOR_MAX_Y = 684; // ~95% of 720p (274px on 288p grid)
export const FFA_DEPTH_TOLERANCE = 58; // ~23px on 288p grid
export const FFA_KO_TARGET = 15;
export const FFA_MAX_HP_RATIO = 0.95;

export type StageId =
  | 'escritorio'
  | 'torii_dia'
  | 'torii_noite'
  | 'estacionamento'
  | 'quinto'
  | 'colaboration';
export type StageOptionId = StageId | 'random';

export interface StageConfig {
  id: StageOptionId;
  name: string;
  shortName: string;
  location: string;
  groundY: number;
  floorMinY?: number;
  floorMaxY?: number;
  imageUrl?: string;
  isRandom?: boolean;
}

export type ScreenState =
  | 'LOADING'
  | 'TITLE'
  | 'FFA_SETUP'
  | 'FFA_ONLINE_LOBBY'
  | 'ONLINE_LOBBY'
  | 'M16_JOIN'
  | 'SELECT'
  | 'STAGE_SELECT'
  | 'PLAYING'
  | 'VICTORY'
  | 'M16_RESULT';

export type GameMode =
  | 'ARCADE_CPU'
  | 'PVP'
  | 'BONUS_1P'
  | 'BONUS_2P'
  | 'FFA_OFFLINE'
  | 'FFA_ONLINE'
  | 'MISSION_16C';

export type GraphicMode = '32bit';

export type CpuDifficulty = 'facil' | 'medio' | 'dificil';

export const CPU_DIFFICULTY_LABELS: Record<CpuDifficulty, string> = {
  facil: 'FACIL',
  medio: 'MEDIO',
  dificil: 'DIFICIL',
};

export type OnlineRole = 'host' | 'guest';
export type OnlineSubMode = 'PVP' | 'BONUS_2P';

export type SfxEventName =
  | 'whiff'
  | 'jump'
  | 'land'
  | 'punch'
  | 'kick'
  | 'heavy'
  | 'block'
  | 'broom'
  | 'super'
  | 'pigeon'
  | 'ppt'
  | 'churras'
  | 'kwidHit'
  | 'kwidHeavy'
  | 'kwidExplode'
  | 'round'
  | 'fight'
  | 'ko'
  | 'victory'
  | 'flute'
  | 'rat'
  | 'miguel'
  | 'stamp'
  | 'whirlpool'
  | 'cctvBeep'
  | 'laser'
  | 'caramelo'
  | 'toFraco'
  | 'vooRasante'
  | 'evictionWave'
  | 'habiteseBuild'
  | 'habiteseExplode'
  | 'tenthHourSiren'
  | 'tenthHourPulse'
  | 'miguelCodeSolo'
  | 'miguelCaffeineCap'
  | 'miguelCaffeineAura'
  | 'miguelCaffeinePunch'
  | 'superArmor'
  | 'elevatorDing'
  | 'dasherAlert'
  | 'glassShatter'
  | 'reviveChime'
  | 'pickupItem'
  | 'propBreak'
  | 'throwItem'
  | 'continueTick'
  | 'iceBlast'
  | 'icePool'
  | 'bossTurboLaugh'
  | 'campaignVictory';

export interface NetP2InputPacket {
  type: 'p2_input';
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  punch: boolean;
  kick: boolean;
  heavy: boolean;
  special: boolean;
}

export type FighterPalette = 'p1' | 'p2';

export interface NetSelectStatePacket {
  type: 'select_state';
  role: 'p1' | 'p2';
  col: number;
  row: number;
  confirmed: boolean;
  fighterId: FighterId | null;
  palette?: FighterPalette;
}

export interface NetStageSelectStatePacket {
  type: 'stage_select_state';
  cursor: number;
  isRouletting?: boolean;
  previewStageId?: StageId;
}

export interface NetStartMatchPacket {
  type: 'start_match';
  mode: OnlineSubMode;
  p1FighterId: FighterId;
  p2FighterId: FighterId;
  p1Palette?: FighterPalette;
  p2Palette?: FighterPalette;
  stageId?: StageId;
}

export interface NetFighterState {
  x: number;
  y: number;
  facing: 1 | -1;
  grounded: boolean;
  animState: FighterAction;
  animFrame: number;
  hp: number;
  displayHp: number;
  maxHp: number;
  special: number;
  roundsWon: number;
  score: number;
  combo: number;
  hitFlash: number;
  armorFlash?: number;
  scaleX: number;
  scaleY: number;
  spin?: number;
}

export interface NetKwidState {
  active: boolean;
  hp: number;
  displayHp: number;
  maxHp: number;
  damageStage: 0 | 1 | 2 | 3;
  shakeTimer: number;
  hitFlash: number;
}

export interface NetVfxState {
  id: number;
  // 0: pigeon, 1: ppt1, 2: ppt2, 3: fire pillar, 4: hit spark,
  // 5: gabriel rat, 6: gabriel miguel run, 7: gabriel miguel jump,
  // 8: caio washing machine, 9: caio whirlpool, 10: caio stamp mark,
  // 11: edgar cctv camera, 12: edgar laser shot, 13: edgar caramelo run, 14: edgar caramelo belt,
  // 15: angolek sonic wave, 16: angolek wind cone, 17: angolek spotted feathers,
  // 18: vini eviction shockwave, 19: vini habite-se blueprint, 20: vini habite-se house, 21: vini habite-se explosion,
  // 22: miguel print("Hello World") code line, 23: miguel bottle cap + coffee splash, 24: miguel golden aura, 25: miguel golden dash trail
  t:
    | 0
    | 1
    | 2
    | 3
    | 4
    | 5
    | 6
    | 7
    | 8
    | 9
    | 10
    | 11
    | 12
    | 13
    | 14
    | 15
    | 16
    | 17
    | 18
    | 19
    | 20
    | 21
    | 22
    | 23
    | 24
    | 25;
  x: number;
  y: number;
  facing: 1 | -1;
  scale: number;
  layer?: 'back' | 'front';
  w?: number;
  h?: number;
  rot?: number;
  alpha?: number;
  isGuard?: boolean;
  tx?: number;
  ty?: number;
  aiming?: boolean;
}

export interface NetGameStatePacket {
  type: 'game_state';
  p1: NetFighterState;
  p2: NetFighterState | null;
  kwid: NetKwidState;
  vfx: NetVfxState[];
  phase: 'INTRO' | 'FIGHTING' | 'ROUND_END' | 'MATCH_OVER';
  round: number;
  timer: number;
  announcement: string | null;
  announcementSub: string | null;
  superFlashBanner: string | null;
  superFlash: number;
  superFreeze: boolean;
  superCasterSlot: 1 | 2 | null;
  screenShake: number;
  screenFlashColor: string;
  winner: 1 | 2 | 'DRAW' | null;
  sfxQueue: SfxEventName[];
  cameraX?: number;
  tenthHourActive?: boolean;
  tenthHourFreezeTimer?: number;
  tenthHourPulseFlash?: number;
}

export type NetPacket =
  | { type: 'room_info'; mode: OnlineSubMode }
  | NetSelectStatePacket
  | {
      type: 'go_stage_select';
      mode: OnlineSubMode;
      p1FighterId: FighterId;
      p2FighterId: FighterId;
      p1Palette?: FighterPalette;
      p2Palette?: FighterPalette;
    }
  | NetStageSelectStatePacket
  | NetStartMatchPacket
  | NetP2InputPacket
  | NetGameStatePacket
  | { type: 'match_result'; result: MatchResult }
  | { type: 'go_select'; mode: OnlineSubMode }
  | { type: 'post_match_action'; action: 'rematch' | 'change_fighters' | 'bonus' }
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number }
  | { type: 'leave' };

export interface FfaRosterSlot {
  slotId: number; // 1..8
  fighterId: FighterId;
  colorVariant: number; // 0, 1, 2...
  palette?: FighterPalette;
  isHuman: boolean;
  label: string; // 'P1'..'P8' or 'CPU'
}

export interface NetFfaInputPacket {
  type: 'ffa_input';
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpTrigger: boolean;
  jumpSeq: number;
  punch: boolean;
  kick: boolean;
  heavy: boolean;
  special: boolean;
}

export type NetFfaFighterTuple = [
  number, // 0: slotId (1..8)
  FighterId, // 1: fighterId
  number, // 2: colorVariant
  number, // 3: x
  number, // 4: footY
  number, // 5: jumpH (>= 0 above ground)
  1 | -1, // 6: facing
  FighterAction, // 7: animState
  number, // 8: animFrame (sprite cell index 0..14)
  number, // 9: hp (-1 when dead & hidden)
  number, // 10: maxHp
  number, // 11: special (0..100)
  number, // 12: kos
  number, // 13: deaths
  number, // 14: invuln
  number, // 15: hitFlash
  boolean, // 16: isHuman
  string, // 17: label ('P1'..'P8' | 'CPU')
  number?, // 18: armorFlash (Super Armor golden-white hit flash)
];

export interface NetFfaVfxItem {
  id: number;
  t:
    | 'PPT'
    | 'PIGEON'
    | 'FIRE_PILLAR'
    | 'HIT_SPARK'
    | 'RAT'
    | 'MIGUEL'
    | 'WASHING_MACHINE'
    | 'WHIRLPOOL'
    | 'STAMP_MARK'
    | 'CCTV_CAM'
    | 'LASER_SHOT'
    | 'CARAMELO'
    | 'SONIC_WAVE'
    | 'WIND_CONE'
    | 'FEATHER_BURST'
    | 'SUPER_RING'
    | 'EVICTION_WAVE'
    | 'HABITESE'
    | 'CODE_SOLO'
    | 'CAFFEINE_CAP'
    | 'CAFFEINE_AURA'
    | 'CAFFEINE_TRAIL'
    | 'ICE_BLAST';
  owner: number; // slotId 1..8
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
  alpha?: number;
  isGuard?: boolean;
  tx?: number;
  ty?: number;
  aiming?: boolean;
  mount?: 'left' | 'top' | 'right';
  age?: number;
}

export interface NetFfaStatePacket {
  type: 'ffa_state';
  seq: number;
  fighters: NetFfaFighterTuple[];
  vfx: NetFfaVfxItem[];
  leaderSlotId: number;
  leaderLabel: string;
  leaderKos: number;
  phase: 'INTRO' | 'FIGHTING' | 'FINISH' | 'OVER';
  timer: number;
  announcement: string | null;
  announcementSub: string | null;
  superFlashBanner: string | null;
  superFreeze: boolean;
  superCasterSlotId: number | null;
  screenShake: number;
  screenFlashColor: string;
  screenFlashAlpha: number;
  sfxQueue: SfxEventName[];
}

export type FfaNetPacket =
  | {
      type: 'ffa_welcome';
      roomCode: string;
      assignedSlotId: number;
      totalPlayers: number;
      humanSlots: number[];
      cpuDifficulty: CpuDifficulty;
    }
  | {
      type: 'ffa_lobby_update';
      totalPlayers: number;
      humanSlots: number[];
      cpuDifficulty: CpuDifficulty;
    }
  | { type: 'ffa_reject'; reason: string }
  | {
      type: 'ffa_go_select';
      totalPlayers: number;
      humanSlots: number[];
      cpuDifficulty: CpuDifficulty;
    }
  | {
      type: 'ffa_pick';
      slotId: number;
      fighterId: FighterId | null;
      confirmed: boolean;
      palette?: FighterPalette;
    }
  | {
      type: 'ffa_picks_status';
      readySlots: number[];
      totalHumans: number;
      humanSlots: number[];
    }
  | { type: 'ffa_go_stage_select'; humanSlots: number[] }
  | {
      type: 'ffa_stage_state';
      cursor: number;
      isRouletting?: boolean;
      previewStageId?: StageId;
    }
  | {
      type: 'ffa_start';
      stageId: StageId;
      roster: FfaRosterSlot[];
      cpuDifficulty: CpuDifficulty;
      totalPlayers: number;
    }
  | NetFfaInputPacket
  | NetFfaStatePacket
  | {
      type: 'ffa_over';
      ranking: FfaLeaderboardEntry[];
      winner: FfaLeaderboardEntry | null;
      stageId: StageId;
      playerCount: number;
    }
  | { type: 'ffa_ping'; t: number }
  | { type: 'ffa_pong'; t: number }
  | { type: 'ffa_leave' }
  | { type: 'ffa_host_leave' };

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

export type FighterId =
  | 'will'
  | 'gabriel'
  | 'caio'
  | 'paulo'
  | 'edgar'
  | 'vini'
  | 'miguel'
  | 'angolek';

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
  p2AltScale: number; // Derived from P2 Alt Idle (cell 0) height -> TARGET_IDLE_HEIGHT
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
  gabrielVfx: SpriteCell[]; // 3 cells: [0] rat, [1] miguel run, [2] miguel jump
  caioVfx: SpriteCell[]; // 3 cells: [0] washing machine, [1] whirlpool, [2] stamp mark
  edgarVfx: SpriteCell[]; // 4 cells: [0] cctv camera, [1] laser shot, [2] caramelo run, [3] caramelo belt
  angolekVfx: SpriteCell[]; // 3 cells: [0] sonic wave, [1] wind cone, [2] spotted feathers
  viniVfx: SpriteCell[]; // 4 cells: [0] eviction wave, [1] blueprint, [2] brick house, [3] rubble explosion
  miguelVfx: SpriteCell[]; // 4 cells: [0] print("Hello World"), [1] bottle cap + coffee splash, [2] golden aura, [3] golden dash trail
  kwid: SpriteCell[]; // 4 cells: [0] intact, [1] light, [2] heavy, [3] burning wreck
  kwidUrls: string[];
  kwidUrls16: string[];
  kwidUrls32: string[];
  arenas: {
    escritorio: HTMLImageElement;
    torii_dia: HTMLImageElement;
    torii_noite: HTMLImageElement;
    estacionamento: HTMLImageElement;
    quinto: HTMLImageElement;
    colaboration: HTMLImageElement;
    kwid: HTMLImageElement;
  };
  arenaUrls16: {
    escritorio: string;
    torii_dia: string;
    torii_noite: string;
    estacionamento: string;
    quinto: string;
    colaboration: string;
    kwid: string;
  };
  arenaUrls32: {
    escritorio: string;
    torii_dia: string;
    torii_noite: string;
    estacionamento: string;
    quinto: string;
    colaboration: string;
    kwid: string;
  };
  mission16: Mission16Assets;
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
  blockstun: number; // seconds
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
  scale: number; // Proportional visual height/width multiplier anchored at feet (1.0 standard, 1.13 taller)
  sheetUrl: string;
  sheetP2?: string;
  bigPortraitUrl?: string;
  portraitP2?: string;
  altPaletteMap?: Record<string, string>;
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

export interface FfaLeaderboardEntry {
  slotIndex: number;
  slotId?: number;
  label?: string;
  fighterId: FighterId;
  name: string;
  isHuman: boolean;
  paletteVariant: number;
  kos: number;
  deaths: number;
  damageDealt: number;
  portraitUrl: string;
  victoryUrl: string;
}

export interface FfaHudState {
  playerCount: number;
  koTarget: number;
  humanKos: number;
  leaderName: string;
  leaderKos: number;
  isHumanLeader: boolean;
  localSlotId?: number;
  localLabel?: string;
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
  ffa?: FfaHudState;
  paused: boolean;
  showCommandList: boolean;
  tenthHourActive?: boolean;
  tenthHourFreeze?: boolean;
}

export interface VictoryFighterSnapshot {
  fighterId: FighterId;
  x: number;
  y: number;
  facing: 1 | -1;
  isAltPalette: boolean;
  pose: 'VICTORY' | 'KO';
}

export interface VictorySceneSnapshot {
  stageId: StageId;
  cameraX: number;
  groundY: number;
  p1: VictoryFighterSnapshot;
  p2: VictoryFighterSnapshot | null;
}

export interface MatchResult {
  mode: GameMode;
  stageId?: StageId;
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
  p1AltPalette?: boolean;
  p2AltPalette?: boolean;
  grade: 'S' | 'A' | 'B' | 'C';
  finalScene?: VictorySceneSnapshot;
  // Free-For-All fields
  ffaPlayerCount?: number;
  ffaLocalSlotId?: number;
  ffaStandings?: FfaLeaderboardEntry[];
}

/* ============================================================================
 * MISSÃO 16°C (BEAT 'EM UP CO-OP DROP-IN 1–6 JOGADORES)
 * ========================================================================== */

export type M16EnemyKind =
  | 'estagiario'
  | 'analista'
  | 'supervisor'
  | 'dasher'
  | 'ti';

export type M16EnemyState =
  | 'IDLE'
  | 'WALK'
  | 'WARN'
  | 'CHARGE'
  | 'ATTACK'
  | 'HURT'
  | 'KNOCKDOWN'
  | 'KO';

export type M16PropKind =
  | 'trash'
  | 'box'
  | 'cart'
  | 'cone'
  | 'bag'
  | 'parcel'
  | 'bench'
  | 'snack'
  | 'crate';
export type M16ItemKind = 'coffee' | 'marmita';
export type M16ProjectileKind = 'mouse' | 'keyboard' | 'toner' | 'monitor';

export type M16SubBossAction =
  | 'IDLE'
  | 'WALK'
  | 'PUNCH'
  | 'KICK'
  | 'TO_FRACO'
  | 'VOO_WARN'
  | 'VOO_RASANTE'
  | 'HURT'
  | 'KO';

export type M16FinalBossAction =
  | 'IDLE'
  | 'WALK'
  | 'WRENCH'
  | 'ICE_AIM'
  | 'ICE_FIRE'
  | 'POOL_AIM'
  | 'POOL_CAST'
  | 'SUMMON'
  | 'GUARD'
  | 'HURT'
  | 'TAUNT'
  | 'KO';

export interface Mission16Assets {
  zumbis: SpriteCell[][]; // [row 0..2][col 0..5] (Estagiário, Analista, Supervisor)
  especiais: SpriteCell[][]; // [row 0..1][col 0..5] (Dasher, Arremessador TI)
  objetos: SpriteCell[]; // 18 trimmed sprites from beatemup_etapa1_objetos.png (6x3)
  objetoUrls: string[]; // data URLs for HUD/UI sprites (heart, arrow, coffee, marmita, etc.)
  propsRua: SpriteCell[]; // 6 trimmed sprites from props_rua_sheet.png (3x2)
  propsParque: SpriteCell[]; // 6 trimmed sprites from props_parque_sheet.png (3x2)
  bossTecnico: SpriteCell[]; // 12 sprites from boss_tecnico_clima_sheet.png (sliceByColumnGaps 3x4)
  bossTecnicoPortraitUrl: string; // slot [11] HUD portrait
  bossGeloVfx: SpriteCell[]; // 2 trimmed sprites from boss_gelo_vfx.png (2x1): [0] ice blast, [1] frozen pool
  bgCorredor: HTMLImageElement; // bg_mod_corredor_escritorio.png (512x288)
  bgElevador: HTMLImageElement; // bg_elevador_hold.png (512x288)
  bgRua1: HTMLImageElement; // bg_mod_rua_itajai_1.png (512x288)
  bgRua2: HTMLImageElement; // bg_mod_rua_itajai_2.png (512x288)
  bgParqueSky: HTMLImageElement; // bg_parque_sky.png (512x288)
  bgParqueMid1: HTMLImageElement; // bg_parque_mid_1.png (512x288)
  bgParqueMid2: HTMLImageElement; // bg_parque_mid_2.png (512x288)
  bgParqueChao: HTMLImageElement; // bg_parque_chao.png (512x288)
  bgCorredorUrl: string;
  bgElevadorUrl: string;
  bgRua1Url: string;
  bgRua2Url: string;
}

export interface NetM16InputPacket {
  type: 'm16_input';
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpTrigger: boolean;
  jumpSeq: number;
  punch: boolean;
  kick: boolean;
  heavy: boolean;
  special: boolean;
}

export interface NetM16PlayerState {
  slotId: number; // 1..6
  fighterId: FighterId;
  palette: FighterPalette;
  x: number;
  footY: number;
  airY: number; // <= 0
  facing: 1 | -1;
  action: FighterAction;
  cellIdx: number;
  hp: number;
  displayHp: number;
  maxHp: number;
  meter: number;
  downed: boolean;
  reviveProgress: number; // 0..1
  invuln: number;
  hitFlash: number;
  armorFlash: number;
  combo: number;
  kills: number;
  damageDealt: number;
  kwidDamageDealt?: number;
  revivesGiven: number;
  itemsPicked: number;
  escapedWindow?: boolean;
  chilled?: boolean;
}

export interface NetM16EnemyState {
  id: number;
  kind: M16EnemyKind;
  x: number;
  footY: number;
  airY: number;
  facing: 1 | -1;
  state: M16EnemyState;
  cellIdx: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  alpha: number;
  warnAlert: boolean;
}

export interface NetM16SubBossState {
  x: number;
  footY: number;
  airY: number;
  facing: 1 | -1;
  action: M16SubBossAction;
  cellIdx: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  furyMode: boolean;
  scale: number;
  warnAlert: boolean;
  alpha: number;
}

export interface NetM16KwidState {
  x: number;
  footY: number;
  hp: number;
  maxHp: number;
  stage: 0 | 1 | 2 | 3;
  shakeTimer: number;
  hitFlash: number;
  destroyed: boolean;
}

export interface NetM16FinalBossState {
  x: number;
  footY: number;
  airY: number;
  facing: 1 | -1;
  action: M16FinalBossAction;
  cellIdx: number;
  hp: number;
  maxHp: number;
  bossPhase: 1 | 2;
  hitFlash: number;
  warnAlert: boolean;
  alpha: number;
}

export interface NetM16IcePoolState {
  id: number;
  x: number;
  footY: number;
  age: number;
  duration: number;
}

export interface NetM16PropState {
  id: number;
  kind: M16PropKind;
  x: number;
  footY: number;
  broken: boolean;
  hitFlash: number;
}

export interface NetM16ItemState {
  id: number;
  kind: M16ItemKind;
  x: number;
  footY: number;
  bobPhase: number;
}

export interface NetM16ProjectileState {
  id: number;
  kind: M16ProjectileKind;
  x: number;
  y: number;
  footY: number;
  rot: number;
  facing: 1 | -1;
}

export interface NetM16StatePacket {
  type: 'm16_state';
  seq: number;
  sectionIndex: number; // 0..8
  sectionName: string;
  sectionSub: string;
  direction?: 'ltr' | 'rtl';
  phase:
    | 'INTRO'
    | 'PLAYING'
    | 'SECTION_CLEAR'
    | 'CONTINUE'
    | 'WINDOW_ESCAPE'
    | 'ACT_CLEAR';
  continueTimer: number; // 10..0
  cameraMinX: number;
  cameraMaxX: number;
  goArrowActive: boolean;
  tetherBlockedSlots: number[];
  tetherLaggingSlots: number[];
  elevatorLeftOpen: boolean;
  elevatorRightOpen: boolean;
  windowBroken: boolean;
  windowReady: boolean;
  waveLabel: string | null;
  bannerText: string | null;
  bannerSub: string | null;
  superBanner: string | null;
  toastText: string | null;
  screenShake: number;
  screenFlashColor: string;
  screenFlashAlpha: number;
  players: NetM16PlayerState[];
  enemies: NetM16EnemyState[];
  subBoss?: NetM16SubBossState | null;
  kwid?: NetM16KwidState | null;
  finalBoss?: NetM16FinalBossState | null;
  icePools?: NetM16IcePoolState[];
  props: NetM16PropState[];
  items: NetM16ItemState[];
  projectiles: NetM16ProjectileState[];
  vfx: NetFfaVfxItem[];
  sfxQueue: SfxEventName[];
}

export interface Mission16PlayerSummary {
  slotId: number;
  fighterId: FighterId;
  palette: FighterPalette;
  name: string;
  damageDealt: number;
  kwidDamageDealt?: number;
  kills: number;
  revivesGiven: number;
  itemsPicked: number;
  timesDowned: number;
  portraitUrl: string;
  victoryUrl: string;
  isMvp: boolean;
  comicTitle: string;
  comicBadgeColor: string;
}

export interface Mission16Result {
  actNumber: number;
  roomCode: string;
  durationSec: number;
  continuesUsed: number;
  totalKills: number;
  furyRouteBonus?: boolean;
  furyBonusPoints?: number;
  campaignVictory?: boolean;
  reachedSectionNumber?: number;
  reachedSectionName?: string;
  players: Mission16PlayerSummary[];
}

export interface Mission16HudPlayer {
  slotId: number;
  fighterId: FighterId;
  palette: FighterPalette;
  name: string;
  hp: number;
  displayHp: number;
  maxHp: number;
  meter: number;
  downed: boolean;
  reviveProgress: number;
  kills: number;
  combo: number;
  isLocal: boolean;
}

export interface Mission16BossHudState {
  angolekHp: number;
  angolekMaxHp: number;
  angolekFury: boolean;
  angolekAlive: boolean;
  kwidHp: number;
  kwidMaxHp: number;
  kwidStage: 0 | 1 | 2 | 3;
  kwidDestroyed: boolean;
}

export interface Mission16FinalBossHudState {
  name: string;
  hp: number;
  maxHp: number;
  bossPhase: 1 | 2;
  alive: boolean;
}

export interface Mission16HudState {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  localSlotId: number;
  actNumber: number;
  sectionIndex: number;
  sectionTotal: number;
  sectionName: string;
  sectionSub: string;
  direction?: 'ltr' | 'rtl';
  waveLabel: string | null;
  phase:
    | 'INTRO'
    | 'PLAYING'
    | 'SECTION_CLEAR'
    | 'CONTINUE'
    | 'WINDOW_ESCAPE'
    | 'ACT_CLEAR';
  continueTimer: number;
  bannerText: string | null;
  bannerSub: string | null;
  superBanner: string | null;
  toastText: string | null;
  showGoArrow: boolean;
  showWaitTeam: boolean;
  showCatchUpArrow: boolean;
  windowReady: boolean;
  bossHud?: Mission16BossHudState | null;
  finalBossHud?: Mission16FinalBossHudState | null;
  players: Mission16HudPlayer[];
  paused: boolean;
  showCommandList: boolean;
  pingMs: number | null;
  isHost: boolean;
}

export type M16NetPacket =
  | {
      type: 'm16_welcome';
      roomCode: string;
      assignedSlotId: number;
      sectionIndex: number;
      playerCount: number;
    }
  | {
      type: 'm16_join';
      fighterId: FighterId;
      palette: FighterPalette;
    }
  | { type: 'm16_reject'; reason: string }
  | { type: 'm16_afk_kick'; reason: string }
  | { type: 'm16_continue_request' }
  | { type: 'm16_restart_act' }
  | NetM16InputPacket
  | NetM16StatePacket
  | { type: 'm16_act_clear'; result: Mission16Result }
  | { type: 'm16_ping'; t: number }
  | { type: 'm16_pong'; t: number }
  | { type: 'm16_leave' }
  | { type: 'm16_host_leave' };

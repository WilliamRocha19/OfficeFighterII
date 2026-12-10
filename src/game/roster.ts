import {
  FighterConfig,
  FighterId,
  GROUND_Y,
  StageConfig,
  StageId,
  TORII_GROUND_Y,
} from './types';

export const ASSET_URLS = {
  willSheet: '/assets/aistudio/will_sheet_24f74324.jpg',
  pauloSheet: '/assets/aistudio/paulo_sheet_35791af0.jpg',
  willPortrait: '/assets/aistudio/will_portrait_c1199bd9.jpg',
  pauloPortrait: '/assets/aistudio/paulo_portrait_df463718.jpg',
  vfxSheet: '/assets/aistudio/vfx_sheet_88f12aa8.jpg',
  kwidSheet: '/assets/aistudio/kwid_sheet_64d0cd41.jpg',
  arenaEscritorio: '/assets/aistudio/arena_escritorio_aa0f07fa.jpg',
  arenaToriiDia: '/assets/aistudio/arena_torii_dia_3f052589.jpg',
  arenaToriiNoite: '/assets/aistudio/arena_torii_noite_e7f44b12.jpg',
  arenaKwid: '/assets/aistudio/arena_kwid_9cc3f433.jpg',
} as const;

export const PLAYABLE_STAGE_IDS: StageId[] = [
  'escritorio',
  'torii_dia',
  'torii_noite',
];

export const STAGES_LIST: StageConfig[] = [
  {
    id: 'escritorio',
    name: 'MESA CONGELADA',
    shortName: 'MESA CONGELADA',
    location: 'ESCRITORIO • ZONA ARTICA',
    groundY: GROUND_Y,
    imageUrl: ASSET_URLS.arenaEscritorio,
  },
  {
    id: 'torii_dia',
    name: 'PORTAL JAPONES (DIA)',
    shortName: 'PORTAL (DIA)',
    location: 'ITAJAI - SC • DIA',
    groundY: TORII_GROUND_Y,
    imageUrl: ASSET_URLS.arenaToriiDia,
  },
  {
    id: 'torii_noite',
    name: 'PORTAL JAPONES (NOITE)',
    shortName: 'PORTAL (NOITE)',
    location: 'ITAJAI - SC • NOITE',
    groundY: TORII_GROUND_Y,
    imageUrl: ASSET_URLS.arenaToriiNoite,
  },
  {
    id: 'random',
    name: 'ALEATORIO',
    shortName: 'ALEATORIO',
    location: 'SORTEIO DE ARENA',
    groundY: GROUND_Y,
    isRandom: true,
  },
];

export function getStageConfig(id: StageId): StageConfig {
  return STAGES_LIST.find((s) => s.id === id) ?? STAGES_LIST[0];
}

export function pickRandomStageId(): StageId {
  const idx = Math.floor(Math.random() * PLAYABLE_STAGE_IDS.length);
  return PLAYABLE_STAGE_IDS[idx] ?? 'escritorio';
}

export const FIGHTERS_ROSTER: FighterConfig[] = [
  {
    id: 'will',
    name: 'WILL ROCHA',
    shortName: 'WILL',
    archetype: 'Da Limpeza',
    victoryQuote: '“Área limpa!”',
    accentColor: '#38bdf8',
    secondaryColor: '#1d4ed8',
    walkSpeed: 340,
    jumpVelocity: -820,
    maxHp: 100,
    sheetUrl: ASSET_URLS.willSheet,
    bigPortraitUrl: ASSET_URLS.willPortrait,
    special1: {
      name: 'LIMPEZA DO CORREDOR',
      cost: 50,
      commandP1: 'J',
      commandP2: 'Num 3',
      summary: 'Dispara varrendo toda a tela com a vassoura em alta velocidade causando múltiplos hits.',
    },
    special2: {
      name: 'POMPO CLOUD',
      cost: 100,
      commandP1: 'S + J  ou  Y + J',
      commandP2: '↓ + Num 3  ou  Num 5 + Num 3',
      summary: 'Super! Invoca 7 pombos furiosos mergulhando sobre o alvo em uma rajada frenética de 6 hits.',
    },
    moves: {
      punch: {
        startup: 0.06,
        active: 0.11,
        recovery: 0.12,
        damage: 6,
        rangeX: 118,
        reachYTop: 185,
        reachYBottom: 85,
        knockbackX: 160,
        knockbackY: 0,
        hitstop: 0.045,
        hitstun: 0.22,
        meterGainHit: 9,
        meterGainBlock: 4,
      },
      kick: {
        startup: 0.1,
        active: 0.13,
        recovery: 0.17,
        damage: 9,
        rangeX: 148,
        reachYTop: 165,
        reachYBottom: 55,
        knockbackX: 250,
        knockbackY: 0,
        hitstop: 0.06,
        hitstun: 0.28,
        meterGainHit: 12,
        meterGainBlock: 6,
      },
      heavy: {
        startup: 0.15,
        active: 0.14,
        recovery: 0.25,
        damage: 15,
        rangeX: 138,
        reachYTop: 225,
        reachYBottom: 60,
        knockbackX: 430,
        knockbackY: -220,
        hitstop: 0.095,
        hitstun: 0.4,
        meterGainHit: 16,
        meterGainBlock: 8,
        isHeavy: true,
      },
    },
  },
  {
    id: 'paulo',
    name: 'PAULO',
    shortName: 'PAULO',
    archetype: 'Projetos',
    victoryQuote: '“17:01, Trabalhei demais hoje.”',
    accentColor: '#f59e0b',
    secondaryColor: '#dc2626',
    walkSpeed: 325,
    jumpVelocity: -810,
    maxHp: 100,
    sheetUrl: ASSET_URLS.pauloSheet,
    bigPortraitUrl: ASSET_URLS.pauloPortrait,
    special1: {
      name: 'PPT',
      cost: 50,
      commandP1: 'J',
      commandP2: 'Num 3',
      summary: 'Aperta a tecla no notebook e dispara 5 slides de PowerPoint cruzando por trás e pela frente.',
    },
    special2: {
      name: 'CHURRAS',
      cost: 100,
      commandP1: 'S + J  ou  Y + J',
      commandP2: '↓ + Num 3  ou  Num 5 + Num 3',
      summary: 'Super! Veste o avental de churrasco e explode 3 pilares gigantes de chamas sob os pés do alvo.',
    },
    moves: {
      punch: {
        startup: 0.06,
        active: 0.11,
        recovery: 0.13,
        damage: 6,
        rangeX: 120,
        reachYTop: 185,
        reachYBottom: 85,
        knockbackX: 165,
        knockbackY: 0,
        hitstop: 0.045,
        hitstun: 0.22,
        meterGainHit: 9,
        meterGainBlock: 4,
      },
      kick: {
        startup: 0.1,
        active: 0.13,
        recovery: 0.17,
        damage: 9,
        rangeX: 152,
        reachYTop: 165,
        reachYBottom: 55,
        knockbackX: 255,
        knockbackY: 0,
        hitstop: 0.06,
        hitstun: 0.28,
        meterGainHit: 12,
        meterGainBlock: 6,
      },
      heavy: {
        startup: 0.15,
        active: 0.14,
        recovery: 0.24,
        damage: 16,
        rangeX: 148,
        reachYTop: 195,
        reachYBottom: 70,
        knockbackX: 460,
        knockbackY: -180,
        hitstop: 0.095,
        hitstun: 0.4,
        meterGainHit: 16,
        meterGainBlock: 8,
        isHeavy: true,
      },
    },
  },
];

// Standard 12-slot roster layout (4 columns x 3 rows: indices 0..11)
export const BASE_ROSTER_SLOTS: Array<FighterId | null> = [
  'will',
  null,
  null,
  'paulo',
  null,
  null,
  null,
  null,
  null,
  null,
  null,
  null,
];

// Dedicated hidden row (Row 3: indices 12, 13, 14, 15).
// To make future hidden fighters immediately playable, simply register their FighterId here!
export const SECRET_ROSTER_SLOTS: Array<FighterId | null> = [
  null,
  null,
  null,
  null,
];

export function getFighterConfig(id: FighterId): FighterConfig {
  return FIGHTERS_ROSTER.find((f) => f.id === id) ?? FIGHTERS_ROSTER[0];
}

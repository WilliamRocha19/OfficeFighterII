import type { M16EnemyKind, M16ItemKind, M16PropKind } from './types';

export type M16StageBgKind =
  | 'corredor_tiled'
  | 'escritorio'
  | 'elevador'
  | 'quinto'
  | 'rua_itajai'
  | 'estacionamento'
  | 'parque_beira_rio'
  | 'torii_dia'
  | 'torii_noite';

export interface M16EnemySpawnSpec {
  kind: M16EnemyKind;
  side: 'left' | 'right' | 'elevator_left' | 'elevator_right';
  delay: number; // seconds after wave starts
  /** Optional relative footY ratio (0..1 within floorMinY..floorMaxY) */
  laneRatio?: number;
  /** Optional forced projectile bias for Arremessador TI (e.g. 'monitor' in Section 4) */
  heavyThrowBias?: boolean;
}

export interface M16WaveSpec {
  id: string;
  label: string;
  /** Relative trigger X (0..1 of worldWidth). Wave starts once any player crosses triggerX */
  triggerRatio: number;
  /** Relative right camera lock boundary (0..1 of worldWidth) while wave is active */
  lockRightRatio: number;
  /** Relative left camera boundary (0..1 of worldWidth) while wave is active */
  lockLeftRatio: number;
  /** Extra spawns added when 2-3 players or 4-6 players are in the room */
  extraCoopSpawns?: M16EnemySpawnSpec[];
  spawns: M16EnemySpawnSpec[];
  elevatorDoors?: 'left' | 'right' | 'both';
}

export interface M16PropPlacement {
  kind: M16PropKind;
  xRatio: number; // 0..1 of worldWidth
  laneRatio: number; // 0..1 between floorMinY and floorMaxY
  drop?: M16ItemKind;
}

export interface Mission16StageDef {
  id: string;
  act: number;
  sectionNumber: number;
  name: string;
  subtitle: string;
  bgKind: M16StageBgKind;
  /** Fixed world width in 1280x720 logical pixels, or 'from_image' to match arena natural aspect at 720p */
  worldWidth: number | 'from_image';
  tileCount?: number;
  floorMinY: number; // ratio of 720
  floorMaxY: number; // ratio of 720
  holdTheLine?: boolean;
  windowEscape?: boolean;
  /** True when players drop from the sky on entry (e.g. landing on Rua de Itajaí after the 5th-floor jump) */
  landingDrop?: boolean;
  /** Optional traversal direction (default 'ltr'; 'rtl' for Trecho 7 Beira-Rio right-to-left) */
  direction?: 'ltr' | 'rtl';
  /** True for Section 6 Parking Lot Dual Sub-Boss (Angolek P2 + White Kwid) */
  subBossParking?: boolean;
  /** Final Boss phase for Sections 8 (Phase 1 Dia) & 9 (Phase 2 Noite Turbo) */
  finalBossPhase?: 1 | 2;
  props: M16PropPlacement[];
  waves: M16WaveSpec[];
}

export const ELEVATOR_BAYS = {
  left: { x0: 0.225, x1: 0.39, y0: 0.36, y1: 0.76 },
  right: { x0: 0.605, x1: 0.77, y0: 0.36, y1: 0.76 },
} as const;

/**
 * Modular Act 1 campaign definition for MISSÃO 16°C (ready for Acts 2 & 3 expansion).
 */
export const MISSION_16C_STAGES: Mission16StageDef[] = [
  // =========================================================================
  // TRECHO 1 — CORREDOR CONGELADO (bg_mod_corredor_escritorio tiled 3x = 3840px)
  // =========================================================================
  {
    id: 'act1_corredor',
    act: 1,
    sectionNumber: 1,
    name: 'CORREDOR CONGELADO',
    subtitle: 'ATO 1 · TRECHO 1 — 16°C NO AR-CONDICIONADO',
    bgKind: 'corredor_tiled',
    worldWidth: 3840,
    tileCount: 3,
    floorMinY: 0.72,
    floorMaxY: 0.95,
    props: [
      { kind: 'trash', xRatio: 0.14, laneRatio: 0.15, drop: 'coffee' },
      { kind: 'box', xRatio: 0.31, laneRatio: 0.78, drop: 'coffee' },
      { kind: 'cart', xRatio: 0.54, laneRatio: 0.22, drop: 'marmita' },
      { kind: 'trash', xRatio: 0.72, laneRatio: 0.82, drop: 'coffee' },
      { kind: 'box', xRatio: 0.87, laneRatio: 0.2, drop: 'marmita' },
    ],
    waves: [
      {
        id: 'corredor_w1',
        label: 'HORDA 1/3',
        triggerRatio: 0.12,
        lockLeftRatio: 0.0,
        lockRightRatio: 0.36,
        spawns: [
          { kind: 'estagiario', side: 'right', delay: 0.1, laneRatio: 0.3 },
          { kind: 'estagiario', side: 'right', delay: 0.45, laneRatio: 0.75 },
          { kind: 'estagiario', side: 'left', delay: 0.8, laneRatio: 0.5 },
          { kind: 'analista', side: 'right', delay: 1.2, laneRatio: 0.48 },
        ],
        extraCoopSpawns: [
          { kind: 'estagiario', side: 'right', delay: 0.65, laneRatio: 0.2 },
          { kind: 'analista', side: 'left', delay: 1.5, laneRatio: 0.78 },
        ],
      },
      {
        id: 'corredor_w2',
        label: 'HORDA 2/3',
        triggerRatio: 0.46,
        lockLeftRatio: 0.33,
        lockRightRatio: 0.69,
        spawns: [
          { kind: 'estagiario', side: 'right', delay: 0.1, laneRatio: 0.25 },
          { kind: 'analista', side: 'right', delay: 0.4, laneRatio: 0.72 },
          { kind: 'dasher', side: 'right', delay: 0.9, laneRatio: 0.52 },
          { kind: 'estagiario', side: 'left', delay: 1.15, laneRatio: 0.35 },
          { kind: 'analista', side: 'right', delay: 1.6, laneRatio: 0.82 },
        ],
        extraCoopSpawns: [
          { kind: 'dasher', side: 'left', delay: 1.4, laneRatio: 0.28 },
          { kind: 'analista', side: 'right', delay: 1.9, laneRatio: 0.6 },
        ],
      },
      {
        id: 'corredor_w3',
        label: 'HORDA 3/3',
        triggerRatio: 0.76,
        lockLeftRatio: 0.66,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'analista', side: 'right', delay: 0.1, laneRatio: 0.32 },
          { kind: 'ti', side: 'right', delay: 0.5, laneRatio: 0.68 },
          { kind: 'dasher', side: 'left', delay: 0.85, laneRatio: 0.45 },
          { kind: 'supervisor', side: 'right', delay: 1.25, laneRatio: 0.52 },
          { kind: 'estagiario', side: 'left', delay: 1.6, laneRatio: 0.8 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'right', delay: 1.5, laneRatio: 0.22 },
          { kind: 'ti', side: 'left', delay: 2.0, laneRatio: 0.76 },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 2 — MESA CONGELADA (reutiliza arena_escritorio.png)
  // =========================================================================
  {
    id: 'act1_mesa',
    act: 1,
    sectionNumber: 2,
    name: 'MESA CONGELADA',
    subtitle: 'ATO 1 · TRECHO 2 — SETOR DE PROJETOS',
    bgKind: 'escritorio',
    worldWidth: 'from_image',
    floorMinY: 0.72,
    floorMaxY: 0.95,
    props: [
      { kind: 'cart', xRatio: 0.26, laneRatio: 0.18, drop: 'coffee' },
      { kind: 'box', xRatio: 0.52, laneRatio: 0.82, drop: 'coffee' },
      { kind: 'cart', xRatio: 0.76, laneRatio: 0.22, drop: 'marmita' },
    ],
    waves: [
      {
        id: 'mesa_w1',
        label: 'ONDA 1/2',
        triggerRatio: 0.18,
        lockLeftRatio: 0.0,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'analista', side: 'right', delay: 0.15, laneRatio: 0.3 },
          { kind: 'analista', side: 'left', delay: 0.5, laneRatio: 0.72 },
          { kind: 'dasher', side: 'right', delay: 0.9, laneRatio: 0.5 },
          { kind: 'ti', side: 'right', delay: 1.35, laneRatio: 0.25 },
        ],
        extraCoopSpawns: [
          { kind: 'dasher', side: 'left', delay: 1.1, laneRatio: 0.76 },
          { kind: 'analista', side: 'right', delay: 1.6, laneRatio: 0.56 },
        ],
      },
      {
        id: 'mesa_w2',
        label: 'ONDA 2/2',
        triggerRatio: 0.18,
        lockLeftRatio: 0.0,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'supervisor', side: 'right', delay: 0.2, laneRatio: 0.42 },
          { kind: 'dasher', side: 'left', delay: 0.55, laneRatio: 0.68 },
          { kind: 'ti', side: 'right', delay: 0.9, laneRatio: 0.28 },
          { kind: 'analista', side: 'left', delay: 1.2, laneRatio: 0.34 },
          { kind: 'dasher', side: 'right', delay: 1.75, laneRatio: 0.8 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'left', delay: 1.4, laneRatio: 0.62 },
          { kind: 'ti', side: 'right', delay: 2.0, laneRatio: 0.46 },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 3 — HALL DOS ELEVADORES (HOLD THE LINE — bg_elevador_hold.png)
  // =========================================================================
  {
    id: 'act1_elevadores',
    act: 1,
    sectionNumber: 3,
    name: 'HALL DOS ELEVADORES',
    subtitle: 'ATO 1 · TRECHO 3 — SEGURE A POSICAO (FL 16)',
    bgKind: 'elevador',
    worldWidth: 1280,
    floorMinY: 0.74,
    floorMaxY: 0.95,
    holdTheLine: true,
    props: [
      { kind: 'trash', xRatio: 0.12, laneRatio: 0.22, drop: 'coffee' },
      { kind: 'cart', xRatio: 0.88, laneRatio: 0.24, drop: 'marmita' },
    ],
    waves: [
      {
        id: 'elev_w1',
        label: 'ELEVADOR 1/3',
        triggerRatio: 0.0,
        lockLeftRatio: 0.0,
        lockRightRatio: 1.0,
        elevatorDoors: 'both',
        spawns: [
          { kind: 'analista', side: 'elevator_left', delay: 0.35, laneRatio: 0.2 },
          { kind: 'supervisor', side: 'elevator_right', delay: 0.55, laneRatio: 0.25 },
          { kind: 'dasher', side: 'elevator_left', delay: 0.95, laneRatio: 0.45 },
          { kind: 'estagiario', side: 'elevator_right', delay: 1.25, laneRatio: 0.65 },
        ],
        extraCoopSpawns: [
          { kind: 'analista', side: 'elevator_left', delay: 1.45, laneRatio: 0.75 },
          { kind: 'ti', side: 'elevator_right', delay: 1.7, laneRatio: 0.4 },
        ],
      },
      {
        id: 'elev_w2',
        label: 'ELEVADOR 2/3',
        triggerRatio: 0.0,
        lockLeftRatio: 0.0,
        lockRightRatio: 1.0,
        elevatorDoors: 'both',
        spawns: [
          { kind: 'supervisor', side: 'elevator_left', delay: 0.35, laneRatio: 0.25 },
          { kind: 'ti', side: 'elevator_right', delay: 0.55, laneRatio: 0.35 },
          { kind: 'dasher', side: 'elevator_right', delay: 0.95, laneRatio: 0.68 },
          { kind: 'analista', side: 'elevator_left', delay: 1.25, laneRatio: 0.78 },
          { kind: 'ti', side: 'elevator_left', delay: 1.55, laneRatio: 0.42 },
        ],
        extraCoopSpawns: [
          { kind: 'dasher', side: 'elevator_right', delay: 1.75, laneRatio: 0.3 },
          { kind: 'supervisor', side: 'elevator_left', delay: 2.0, laneRatio: 0.6 },
        ],
      },
      {
        id: 'elev_w3',
        label: 'ELEVADOR 3/3',
        triggerRatio: 0.0,
        lockLeftRatio: 0.0,
        lockRightRatio: 1.0,
        elevatorDoors: 'both',
        spawns: [
          { kind: 'supervisor', side: 'elevator_left', delay: 0.35, laneRatio: 0.28 },
          { kind: 'supervisor', side: 'elevator_right', delay: 0.55, laneRatio: 0.32 },
          { kind: 'dasher', side: 'elevator_left', delay: 0.95, laneRatio: 0.62 },
          { kind: 'dasher', side: 'elevator_right', delay: 1.2, laneRatio: 0.74 },
          { kind: 'ti', side: 'elevator_left', delay: 1.55, laneRatio: 0.46, heavyThrowBias: true },
        ],
        extraCoopSpawns: [
          { kind: 'ti', side: 'elevator_right', delay: 1.85, laneRatio: 0.55, heavyThrowBias: true },
          { kind: 'supervisor', side: 'elevator_left', delay: 2.15, laneRatio: 0.8 },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 4 — QUINTO ANDAR + FUGA PELA JANELA (arena_quinto.png)
  // =========================================================================
  {
    id: 'act1_quinto',
    act: 1,
    sectionNumber: 4,
    name: 'QUINTO ANDAR',
    subtitle: 'ATO 1 · FINAL — CORRA ATE A JANELA!',
    bgKind: 'quinto',
    worldWidth: 'from_image',
    floorMinY: 0.75,
    floorMaxY: 0.96,
    windowEscape: true,
    props: [
      { kind: 'box', xRatio: 0.22, laneRatio: 0.2, drop: 'coffee' },
      { kind: 'cart', xRatio: 0.48, laneRatio: 0.24, drop: 'marmita' },
      { kind: 'trash', xRatio: 0.72, laneRatio: 0.8, drop: 'coffee' },
    ],
    waves: [
      {
        id: 'quinto_w1',
        label: 'HORDA FINAL 1/2',
        triggerRatio: 0.22,
        lockLeftRatio: 0.0,
        lockRightRatio: 0.64,
        spawns: [
          { kind: 'supervisor', side: 'right', delay: 0.15, laneRatio: 0.35 },
          { kind: 'dasher', side: 'right', delay: 0.55, laneRatio: 0.68 },
          { kind: 'ti', side: 'right', delay: 0.95, laneRatio: 0.28, heavyThrowBias: true },
          { kind: 'analista', side: 'left', delay: 1.25, laneRatio: 0.75 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'right', delay: 1.45, laneRatio: 0.52 },
          { kind: 'dasher', side: 'left', delay: 1.75, laneRatio: 0.3 },
        ],
      },
      {
        id: 'quinto_w2',
        label: 'ULTIMA BARREIRA!',
        triggerRatio: 0.62,
        lockLeftRatio: 0.45,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'supervisor', side: 'right', delay: 0.15, laneRatio: 0.3 },
          { kind: 'supervisor', side: 'left', delay: 0.5, laneRatio: 0.74 },
          { kind: 'dasher', side: 'right', delay: 0.85, laneRatio: 0.52 },
          { kind: 'ti', side: 'right', delay: 1.15, laneRatio: 0.24, heavyThrowBias: true },
          { kind: 'ti', side: 'left', delay: 1.55, laneRatio: 0.78, heavyThrowBias: true },
          { kind: 'dasher', side: 'right', delay: 1.95, laneRatio: 0.4 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'right', delay: 1.7, laneRatio: 0.66 },
          { kind: 'ti', side: 'right', delay: 2.2, laneRatio: 0.5, heavyThrowBias: true },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 5 — RUA DE ITAJAÍ (MODULAR ALTERNADO [1] -> [2] -> [1] = 3840px)
  // =========================================================================
  {
    id: 'act2_rua_itajai',
    act: 2,
    sectionNumber: 5,
    name: 'RUA DE ITAJAI',
    subtitle: 'ATO 2 · TRECHO 5 — RUMO AO ESTACIONAMENTO',
    bgKind: 'rua_itajai',
    worldWidth: 3840,
    tileCount: 3,
    floorMinY: 0.7,
    floorMaxY: 0.96,
    landingDrop: true,
    props: [
      { kind: 'cone', xRatio: 0.13, laneRatio: 0.28, drop: 'coffee' },
      { kind: 'bag', xRatio: 0.29, laneRatio: 0.76, drop: 'coffee' },
      { kind: 'parcel', xRatio: 0.46, laneRatio: 0.2, drop: 'marmita' },
      { kind: 'cone', xRatio: 0.62, laneRatio: 0.82, drop: 'coffee' },
      { kind: 'bag', xRatio: 0.76, laneRatio: 0.24, drop: 'coffee' },
      { kind: 'parcel', xRatio: 0.89, laneRatio: 0.72, drop: 'marmita' },
    ],
    waves: [
      {
        id: 'rua_w1',
        label: 'HORDA 1/3',
        triggerRatio: 0.14,
        lockLeftRatio: 0.0,
        lockRightRatio: 0.36,
        spawns: [
          { kind: 'analista', side: 'right', delay: 0.12, laneRatio: 0.32 },
          { kind: 'analista', side: 'right', delay: 0.48, laneRatio: 0.76 },
          { kind: 'dasher', side: 'right', delay: 0.88, laneRatio: 0.5 },
          { kind: 'ti', side: 'left', delay: 1.25, laneRatio: 0.38 },
        ],
        extraCoopSpawns: [
          { kind: 'analista', side: 'left', delay: 0.9, laneRatio: 0.72 },
          { kind: 'supervisor', side: 'right', delay: 1.55, laneRatio: 0.56 },
        ],
      },
      {
        id: 'rua_w2',
        label: 'HORDA 2/3',
        triggerRatio: 0.47,
        lockLeftRatio: 0.33,
        lockRightRatio: 0.69,
        spawns: [
          { kind: 'supervisor', side: 'right', delay: 0.15, laneRatio: 0.36 },
          { kind: 'dasher', side: 'left', delay: 0.5, laneRatio: 0.68 },
          { kind: 'ti', side: 'right', delay: 0.85, laneRatio: 0.26, heavyThrowBias: true },
          { kind: 'analista', side: 'right', delay: 1.2, laneRatio: 0.8 },
          { kind: 'dasher', side: 'right', delay: 1.65, laneRatio: 0.48 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'left', delay: 1.35, laneRatio: 0.3 },
          { kind: 'ti', side: 'left', delay: 1.9, laneRatio: 0.74 },
        ],
      },
      {
        id: 'rua_w3',
        label: 'HORDA 3/3',
        triggerRatio: 0.77,
        lockLeftRatio: 0.66,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'supervisor', side: 'right', delay: 0.12, laneRatio: 0.3 },
          { kind: 'supervisor', side: 'left', delay: 0.45, laneRatio: 0.74 },
          { kind: 'dasher', side: 'right', delay: 0.82, laneRatio: 0.52 },
          { kind: 'ti', side: 'right', delay: 1.18, laneRatio: 0.24, heavyThrowBias: true },
          { kind: 'ti', side: 'left', delay: 1.55, laneRatio: 0.82, heavyThrowBias: true },
          { kind: 'analista', side: 'right', delay: 1.9, laneRatio: 0.62 },
        ],
        extraCoopSpawns: [
          { kind: 'dasher', side: 'left', delay: 1.6, laneRatio: 0.36 },
          { kind: 'supervisor', side: 'right', delay: 2.1, laneRatio: 0.68 },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 6 — ESTACIONAMENTO: SUB-CHEFE DUPLO ANGOLEK P2 + KWID BRANCO!
  // =========================================================================
  {
    id: 'act2_estacionamento',
    act: 2,
    sectionNumber: 6,
    name: 'ESTACIONAMENTO',
    subtitle: 'SUB-CHEFE · VAGA RESERVADA DA DIRETORIA',
    bgKind: 'estacionamento',
    worldWidth: 1280,
    floorMinY: 0.73,
    floorMaxY: 0.95,
    subBossParking: true,
    props: [
      { kind: 'cone', xRatio: 0.11, laneRatio: 0.24, drop: 'coffee' },
      { kind: 'parcel', xRatio: 0.9, laneRatio: 0.82, drop: 'marmita' },
    ],
    waves: [],
  },

  // =========================================================================
  // TRECHO 7 — PARQUE DE ITAJAÍ (BEIRA-RIO — 3 CAMADAS PARALLAX, DIREITA → ESQUERDA!)
  // =========================================================================
  {
    id: 'act3_parque',
    act: 3,
    sectionNumber: 7,
    name: 'PARQUE BEIRA-RIO',
    subtitle: 'ATO 3 · TRECHO 7 — RUMO AO PORTAL JAPONES',
    bgKind: 'parque_beira_rio',
    worldWidth: 3840,
    tileCount: 3,
    floorMinY: 0.72,
    floorMaxY: 0.95,
    direction: 'rtl',
    props: [
      { kind: 'bench', xRatio: 0.86, laneRatio: 0.22, drop: 'coffee' },
      { kind: 'crate', xRatio: 0.72, laneRatio: 0.8, drop: 'coffee' },
      { kind: 'snack', xRatio: 0.54, laneRatio: 0.24, drop: 'marmita' },
      { kind: 'bench', xRatio: 0.39, laneRatio: 0.78, drop: 'coffee' },
      { kind: 'crate', xRatio: 0.24, laneRatio: 0.24, drop: 'coffee' },
      { kind: 'snack', xRatio: 0.11, laneRatio: 0.76, drop: 'marmita' },
    ],
    waves: [
      {
        id: 'parque_w1',
        label: 'HORDA 1/3',
        triggerRatio: 0.86,
        lockLeftRatio: 0.64,
        lockRightRatio: 1.0,
        spawns: [
          { kind: 'supervisor', side: 'left', delay: 0.12, laneRatio: 0.36 },
          { kind: 'analista', side: 'left', delay: 0.45, laneRatio: 0.76 },
          { kind: 'dasher', side: 'left', delay: 0.85, laneRatio: 0.52 },
          { kind: 'ti', side: 'right', delay: 1.25, laneRatio: 0.3, heavyThrowBias: true },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'right', delay: 1.05, laneRatio: 0.72 },
          { kind: 'dasher', side: 'left', delay: 1.65, laneRatio: 0.44 },
        ],
      },
      {
        id: 'parque_w2',
        label: 'HORDA 2/3',
        triggerRatio: 0.53,
        lockLeftRatio: 0.31,
        lockRightRatio: 0.67,
        spawns: [
          { kind: 'supervisor', side: 'left', delay: 0.12, laneRatio: 0.32 },
          { kind: 'dasher', side: 'right', delay: 0.45, laneRatio: 0.68 },
          { kind: 'ti', side: 'left', delay: 0.82, laneRatio: 0.26, heavyThrowBias: true },
          { kind: 'analista', side: 'left', delay: 1.2, laneRatio: 0.8 },
          { kind: 'dasher', side: 'left', delay: 1.6, laneRatio: 0.48 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'right', delay: 1.4, laneRatio: 0.34 },
          { kind: 'ti', side: 'right', delay: 1.9, laneRatio: 0.76, heavyThrowBias: true },
        ],
      },
      {
        id: 'parque_w3',
        label: 'HORDA 3/3',
        triggerRatio: 0.23,
        lockLeftRatio: 0.0,
        lockRightRatio: 0.34,
        spawns: [
          { kind: 'supervisor', side: 'left', delay: 0.12, laneRatio: 0.3 },
          { kind: 'supervisor', side: 'right', delay: 0.48, laneRatio: 0.74 },
          { kind: 'dasher', side: 'left', delay: 0.82, laneRatio: 0.52 },
          { kind: 'ti', side: 'left', delay: 1.18, laneRatio: 0.24, heavyThrowBias: true },
          { kind: 'ti', side: 'right', delay: 1.55, laneRatio: 0.82, heavyThrowBias: true },
          { kind: 'dasher', side: 'left', delay: 1.9, laneRatio: 0.62 },
        ],
        extraCoopSpawns: [
          { kind: 'supervisor', side: 'left', delay: 1.7, laneRatio: 0.4 },
          { kind: 'ti', side: 'left', delay: 2.15, laneRatio: 0.7, heavyThrowBias: true },
        ],
      },
    ],
  },

  // =========================================================================
  // TRECHO 8 — PORTAL JAPONÊS (DIA): CHEFE FINAL FASE 1 — TÉCNICO DE CLIMATIZAÇÃO!
  // =========================================================================
  {
    id: 'act3_portal_dia',
    act: 3,
    sectionNumber: 8,
    name: 'PORTAL JAPONES (DIA)',
    subtitle: 'CHEFE FINAL · FASE 1 — TECNICO DE CLIMATIZACAO',
    bgKind: 'torii_dia',
    worldWidth: 1280,
    floorMinY: 0.76,
    floorMaxY: 0.95,
    finalBossPhase: 1,
    props: [
      { kind: 'crate', xRatio: 0.12, laneRatio: 0.25, drop: 'coffee' },
      { kind: 'bench', xRatio: 0.88, laneRatio: 0.82, drop: 'marmita' },
    ],
    waves: [],
  },

  // =========================================================================
  // TRECHO 9 — PORTAL JAPONÊS (NOITE): CLÍMAX FASE 2 — TÉCNICO 16°C TURBO + POÇAS CONGELADAS!
  // =========================================================================
  {
    id: 'act3_portal_noite',
    act: 3,
    sectionNumber: 9,
    name: 'PORTAL JAPONES (NOITE)',
    subtitle: 'CLIMAX FINAL · TECNICO 16°C TURBO!',
    bgKind: 'torii_noite',
    worldWidth: 1280,
    floorMinY: 0.76,
    floorMaxY: 0.95,
    finalBossPhase: 2,
    props: [
      { kind: 'crate', xRatio: 0.12, laneRatio: 0.24, drop: 'marmita' },
      { kind: 'snack', xRatio: 0.88, laneRatio: 0.82, drop: 'coffee' },
    ],
    waves: [],
  },
];

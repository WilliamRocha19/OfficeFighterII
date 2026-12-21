import React, { useEffect, useRef, useState } from 'react';
import { getFighterConfig, getStageConfig } from '../game/roster';
import { sound } from '../game/sound';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FFA_KO_TARGET,
  GameAssets,
  MatchResult,
  StageId,
  VictoryFighterSnapshot,
  VictorySceneSnapshot,
  VirtualUiInputHandler,
} from '../game/types';
import { PixelText } from './PixelText';
import { TopCornerControls } from './TopCornerControls';

interface VictoryScreenProps {
  result: MatchResult;
  assets: GameAssets;
  onRematch: () => void;
  onPlayBonus: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  isOnline?: boolean;
  isOnlineHost?: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

interface VictorySceneCanvasProps {
  scene: VictorySceneSnapshot;
  assets: GameAssets;
}

/**
 * 4-Layer Native Pixel-Art Victory Stage Canvas:
 *   Layer 1: Current Arena background (respecting wide stage width & cameraX)
 *   Layer 2: Semi-transparent dark overlay rgba(0,0,0,0.65) ONLY over the stage (behind fighters)
 *   Layer 3: Both fighters IN FRONT of the dark layer at 100% normal brightness & colors
 *            (Loser fallen in slot [12] KO, Winner in slot [13] VICTORY, with ground shadows)
 */
const VictorySceneCanvas: React.FC<VictorySceneCanvasProps> = ({
  scene,
  assets,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const bg = assets.arenas[scene.stageId] ?? assets.arenas.escritorio;
    let stageWorldWidth = CANVAS_WIDTH;
    if (bg && bg.naturalWidth && bg.naturalHeight) {
      const aspect = bg.naturalWidth / bg.naturalHeight;
      if (aspect > 1.85) {
        stageWorldWidth = Math.round(CANVAS_HEIGHT * aspect);
      }
    }

    const maxCamX = Math.max(0, stageWorldWidth - CANVAS_WIDTH);
    const camX = Math.round(Math.max(0, Math.min(maxCamX, scene.cameraX)));

    // Layer 1: Stage background respecting cameraX
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (camX !== 0) {
      ctx.translate(-camX, 0);
    }
    if (bg) {
      ctx.drawImage(bg, 0, 0, stageWorldWidth, CANVAS_HEIGHT);
    }
    ctx.restore();

    // Layer 2: Semi-transparent dark layer ONLY over the stage (BEHIND fighters)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Layer 3: Both fighters IN FRONT of the dark layer at 100% brightness & colors
    ctx.save();
    if (camX !== 0) {
      ctx.translate(-camX, 0);
    }

    const drawFighterShadow = (f: VictoryFighterSnapshot) => {
      const config = getFighterConfig(f.fighterId);
      const isKo = f.pose === 'KO';
      const stanceScale = Math.sqrt(config.scale);
      const rx = (isKo ? 108 : 60) * stanceScale;
      const ry = isKo ? 15 : 13;

      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
      ctx.beginPath();
      ctx.ellipse(Math.round(f.x), scene.groundY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawFighterSprite = (f: VictoryFighterSnapshot) => {
      const sprites = assets.fighters[f.fighterId];
      if (!sprites) return;
      const cellIdx = f.pose === 'VICTORY' ? 13 : 12;
      const cell = f.isAltPalette
        ? sprites.p2AltCells[cellIdx]
        : sprites.cells[cellIdx];
      if (!cell) return;

      const spriteScale = f.isAltPalette ? sprites.p2AltScale : sprites.scale;
      const drawW = Math.round(cell.width * spriteScale);
      const drawH = Math.round(cell.height * spriteScale);
      const drawBaseX = Math.round(f.x);
      const drawBaseY = Math.round(scene.groundY + 4);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(drawBaseX, drawBaseY);
      ctx.scale(f.facing, 1);
      ctx.drawImage(cell.canvas, Math.round(-drawW / 2), -drawH, drawW, drawH);
      ctx.restore();
    };

    const fighters: VictoryFighterSnapshot[] = scene.p2
      ? [scene.p1, scene.p2]
      : [scene.p1];

    // Draw shadows first
    for (const f of fighters) {
      drawFighterShadow(f);
    }

    // Draw fallen loser (KO [12]) first, then illuminated winner (VICTORY [13]) on top
    const ordered = [...fighters].sort((a, b) => {
      if (a.pose === b.pose) return 0;
      return a.pose === 'KO' ? -1 : 1;
    });
    for (const f of ordered) {
      drawFighterSprite(f);
    }

    ctx.restore();
  }, [scene, assets]);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className="absolute inset-0 w-full h-full pixelated pointer-events-none"
    />
  );
};

export const VictoryScreen: React.FC<VictoryScreenProps> = ({
  result,
  assets,
  onRematch,
  onChangeFighters,
  onMainMenu,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  isOnline = false,
  isOnlineHost = true,
  virtualInputRef,
}) => {
  const isBonus = result.mode === 'BONUS_1P' || result.mode === 'BONUS_2P';
  const isFfa = result.mode === 'FFA_OFFLINE' || result.mode === 'FFA_ONLINE';
  const isFfaOnlineGuest = result.mode === 'FFA_ONLINE' && !isOnlineHost;
  const arenaUrls = assets.arenaUrls32;
  const kwidPreviews = assets.kwidUrls32;

  const actions = isFfaOnlineGuest
    ? [{ label: 'SAIR DA SALA', onClick: onMainMenu, primary: true }]
    : isFfa
      ? [
          { label: 'JOGAR NOVAMENTE', onClick: onRematch, primary: true },
          {
            label: isOnline ? 'TROCAR LUTADORES' : 'TROCAR LUTADOR',
            onClick: onChangeFighters,
            primary: false,
          },
          {
            label: isOnline ? 'SAIR DA SALA' : 'MENU PRINCIPAL',
            onClick: onMainMenu,
            primary: false,
          },
        ]
      : isBonus
        ? [
            { label: 'JOGAR NOVAMENTE', onClick: onRematch, primary: true },
            { label: 'TROCAR LUTADORES', onClick: onChangeFighters, primary: false },
            {
              label: isOnline ? 'SAIR DA SALA' : 'MENU PRINCIPAL',
              onClick: onMainMenu,
              primary: false,
            },
          ]
        : [
            { label: 'REVANCHE', onClick: onRematch, primary: true },
            { label: 'TROCAR LUTADORES', onClick: onChangeFighters, primary: false },
            {
              label: isOnline ? 'SAIR DA SALA' : 'MENU PRINCIPAL',
              onClick: onMainMenu,
              primary: false,
            },
          ];

  const [cursor, setCursor] = useState(0);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  // DuckStation virtual controller support in portrait mode
  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'left' || action === 'up') {
        sound.menuMove();
        setCursor((c) => (c - 1 + actions.length) % actions.length);
      } else if (action === 'right' || action === 'down') {
        sound.menuMove();
        setCursor((c) => (c + 1) % actions.length);
      } else if (
        action === 'punch' ||
        action === 'kick' ||
        action === 'special' ||
        action === 'start'
      ) {
        sound.menuSelect();
        actions[cursor].onClick();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowLeft' ||
        e.code === 'KeyA' ||
        e.code === 'ArrowUp' ||
        e.code === 'KeyW'
      ) {
        e.preventDefault();
        sound.menuMove();
        setCursor((c) => (c - 1 + actions.length) % actions.length);
      } else if (
        e.code === 'ArrowRight' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowDown' ||
        e.code === 'KeyS'
      ) {
        e.preventDefault();
        sound.menuMove();
        setCursor((c) => (c + 1) % actions.length);
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyG') {
        e.preventDefault();
        sound.menuSelect();
        actions[cursor].onClick();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  /* ================= FREE-FOR-ALL FINAL PODIUM & RANKING SCREEN ================= */
  if (isFfa && result.ffaStandings && result.ffaStandings.length > 0) {
    const standings = result.ffaStandings;
    const champion = standings[0];
    const champConfig = getFighterConfig(champion.fighterId);
    const ffaStageId: StageId = result.stageId ?? 'escritorio';
    const stageBgUrl = arenaUrls[ffaStageId] ?? arenaUrls.escritorio;
    const useTwoCols = standings.length > 5;
    const isMyEntry = (entry: (typeof standings)[number]) =>
      result.ffaLocalSlotId
        ? entry.slotId === result.ffaLocalSlotId
        : entry.isHuman;
    const champIsMe = isMyEntry(champion);

    return (
      <div className="relative w-full h-full overflow-hidden flex flex-col justify-between px-[116px] py-4 select-none bg-[#050814]">
        <TopCornerControls
          isMuted={isMuted}
          onToggleMute={onToggleMute}
          touchControlsEnabled={touchControlsEnabled}
          onToggleTouchControls={onToggleTouchControls}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
        />
        <img
          src={stageBgUrl}
          alt="Arena Free-For-All"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pixelated opacity-35"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(4,7,18,0.84) 0%, rgba(5,9,22,0.78) 50%, rgba(2,4,12,0.94) 100%)',
          }}
        />

        {/* Top Header */}
        <div className="relative z-10 flex flex-col items-center text-center gap-1">
          <div className="font-arcade text-[10px] text-cyan-300 tracking-wider arcade-text-shadow-sm tabular-nums">
            {result.mode === 'FFA_ONLINE' ? 'FREE-FOR-ALL ONLINE' : 'FREE-FOR-ALL'} ·{' '}
            {result.ffaPlayerCount ?? standings.length} JOGADORES · META {FFA_KO_TARGET} K.O.s
          </div>
          <PixelText
            text="PODIO FINAL"
            nativeSize={16}
            scale={3}
            italic={true}
            slantStep={2}
            colors={['#FFFFFF', '#FFE838', '#FF7700']}
            outlineColor="#080C18"
            shadowColor="#080C18"
            shadowOffset={2}
            align="center"
          />
        </div>

        {/* Center Spotlight (1st Place) + Ranked Classification Table */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-3 w-full max-w-[1040px] mx-auto my-2">
          {/* 1ST PLACE SPOTLIGHT CARD */}
          <div className="w-full pixel-arcade-panel !border-yellow-300 bg-[#090d1c]/95 px-5 py-3 flex items-center gap-5 shadow-[6px_6px_0_#000]">
            {/* Portrait [14] + Victory Pose [13] */}
            <div className="flex items-end gap-3 shrink-0">
              <img
                src={champion.portraitUrl || assets.fighters[champion.fighterId].portraitUrl}
                alt={champion.name}
                referrerPolicy="no-referrer"
                className="w-20 h-20 object-contain pixelated bg-[#050814] border-[3px] border-yellow-300"
              />
              <div className="w-20 h-24 bg-[#050814] border-[3px] border-amber-400 flex items-end justify-center p-1">
                <img
                  src={champion.victoryUrl || assets.fighters[champion.fighterId].victoryUrl}
                  alt={`${champion.name} Vitoria`}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain object-bottom pixelated"
                />
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap mb-1">
                <span className="px-2.5 py-1 bg-yellow-300 text-black font-arcade text-[10px] border-2 border-white">
                  1º LUGAR · CAMPEAO
                </span>
                {champIsMe ? (
                  <span className="px-2 py-0.5 bg-[#0099FF] text-black font-arcade text-[9px] border border-white">
                    {champion.label && champion.label !== 'VOCE'
                      ? `${champion.label} · VOCE`
                      : 'VOCE'}
                  </span>
                ) : champion.isHuman ? (
                  <span className="px-2 py-0.5 bg-amber-400 text-black font-arcade text-[9px] border border-white">
                    {champion.label ?? `P${champion.slotId ?? champion.slotIndex + 1}`}
                  </span>
                ) : null}
                <span className="ml-auto font-arcade text-[16px] text-yellow-300 tabular-nums arcade-text-shadow-sm">
                  {champion.kos} K.O.s
                </span>
              </div>

              <div className="py-0.5 overflow-hidden">
                <PixelText
                  text={champion.name}
                  nativeSize={16}
                  scale={2.6}
                  italic={true}
                  slantStep={2}
                  colors={['#FFFFFF', '#FEF08A', '#F97316']}
                  outlineColor="#080C18"
                  shadowColor="#550000"
                  shadowOffset={2}
                  align="left"
                />
              </div>

              <blockquote className="font-arcade text-[12px] text-amber-200 arcade-text-shadow-sm mt-1 truncate">
                {champConfig.victoryQuote}
              </blockquote>
            </div>
          </div>

          {/* RANKING CLASSIFICATION LIST */}
          <div className="w-full pixel-arcade-panel bg-[#080c1a]/95 p-3 shadow-[6px_6px_0_#000]">
            <div className="flex items-center justify-between border-b-2 border-slate-700 pb-1.5 mb-2 px-1">
              <span className="font-arcade text-[11px] text-sky-300 arcade-text-shadow-sm">
                CLASSIFICACAO GERAL
              </span>
              <span className="font-arcade text-[9px] text-slate-300 tabular-nums">
                K.O.s / MORTES
              </span>
            </div>

            <div
              className={`grid gap-2 ${
                useTwoCols ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {standings.map((entry, idx) => {
                const rank = idx + 1;
                const isFirst = rank === 1;
                const isMe = isMyEntry(entry);
                const rowBorder = isMe
                  ? 'border-sky-400 bg-[#0d2247]'
                  : isFirst
                    ? 'border-yellow-300 bg-[#1a1508]'
                    : 'border-slate-700 bg-[#0b1022]';
                const rankColor =
                  rank === 1
                    ? 'text-yellow-300'
                    : rank === 2
                      ? 'text-slate-100'
                      : rank === 3
                        ? 'text-amber-500'
                        : 'text-slate-400';

                return (
                  <div
                    key={`${entry.slotId ?? entry.slotIndex}-${entry.fighterId}`}
                    className={`border-2 px-3 py-1.5 flex items-center justify-between gap-2.5 ${rowBorder}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`font-arcade text-[13px] w-9 shrink-0 tabular-nums arcade-text-shadow-sm ${rankColor}`}
                      >
                        {rank}º
                      </span>
                      <img
                        src={entry.portraitUrl || assets.fighters[entry.fighterId].portraitUrl}
                        alt={entry.name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 object-contain pixelated bg-[#050814] border border-slate-600 shrink-0"
                      />
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-arcade text-[11px] text-white truncate arcade-text-shadow-sm">
                          {entry.name}
                        </span>
                        {isMe ? (
                          <span className="px-1.5 py-0.5 bg-[#0099FF] text-black font-arcade text-[8px] border border-white shrink-0">
                            {entry.label && entry.label !== 'VOCE'
                              ? `${entry.label} · VOCE`
                              : 'VOCE'}
                          </span>
                        ) : entry.isHuman ? (
                          <span className="px-1.5 py-0.5 bg-amber-400 text-black font-arcade text-[8px] border border-white shrink-0">
                            {entry.label ?? `P${entry.slotId ?? entry.slotIndex + 1}`}
                          </span>
                        ) : (
                          <span className="font-arcade text-[8px] text-slate-400 shrink-0">
                            CPU {entry.slotId ?? entry.slotIndex}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className="font-arcade text-[12px] text-amber-300 arcade-text-shadow-sm">
                        {entry.kos} K.O.s
                      </span>
                      <span className="font-arcade text-[9px] text-slate-400">
                        {entry.deaths} M
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Big Arcade Actions */}
        <div className="relative z-10 flex flex-col items-center gap-2">
          {isFfaOnlineGuest && (
            <div className="font-arcade text-[10px] text-cyan-300 animate-arcade-blink arcade-text-shadow-sm">
              AGUARDANDO HOST INICIAR NOVA PARTIDA...
            </div>
          )}
          <div className="flex items-center justify-center gap-4">
            {actions.map((act, idx) => {
              const active = cursor === idx;
              return (
                <button
                  key={act.label}
                  type="button"
                  onMouseEnter={() => {
                    setCursor(idx);
                    sound.menuMove();
                  }}
                  onClick={() => {
                    sound.menuSelect();
                    act.onClick();
                  }}
                  className={`pixel-arcade-btn px-6 py-3.5 font-arcade text-[13px] cursor-pointer whitespace-nowrap ${
                    active
                      ? 'pixel-btn-active border-white text-black'
                      : 'bg-[#090d1c] border-slate-500 text-white hover:border-amber-400'
                  }`}
                >
                  {active ? '▶ ' : ''}
                  {act.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  /* ================= KWID BONUS RESULT SCREEN (100% INTACT) ================= */
  if (isBonus) {
    const kwidImg = kwidPreviews[result.kwidFinalStage] ?? kwidPreviews[0];
    const p1Config = getFighterConfig(result.p1FighterId);
    const p2Config = result.p2FighterId ? getFighterConfig(result.p2FighterId) : null;

    const gradeColor =
      result.grade === 'S'
        ? 'text-yellow-300 border-yellow-300'
        : result.grade === 'A'
          ? 'text-cyan-300 border-cyan-300'
          : result.grade === 'B'
            ? 'text-emerald-300 border-emerald-300'
            : 'text-slate-300 border-slate-400';

    return (
      <div className="relative w-full h-full overflow-hidden flex flex-col justify-between px-[116px] py-6 select-none bg-[#050814]">
        <TopCornerControls
          isMuted={isMuted}
          onToggleMute={onToggleMute}
          touchControlsEnabled={touchControlsEnabled}
          onToggleTouchControls={onToggleTouchControls}
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
        />
        <img
          src={arenaUrls.kwid}
          alt="Estacionamento Diretoria"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pixelated opacity-40"
        />
        <div className="absolute inset-0 bg-[#050814]/82" />

        {/* Header */}
        <div className="relative z-10 text-center">
          <div className="font-arcade text-xs text-amber-300 tracking-wider arcade-text-shadow-sm">
            {isOnline ? 'ONLINE CO-OP · RESULTADO DA FASE BONUS' : 'RESULTADO DA FASE BONUS'}
          </div>
          {result.kwidDestroyed ? (
            <h1 className="font-arcade text-2xl text-yellow-300 arcade-text-shadow mt-2 leading-snug">
              CARRO DA DIRETORIA DETONADO! OH MY CAR!
            </h1>
          ) : (
            <h1 className="font-arcade text-xl text-red-400 arcade-text-shadow mt-2">
              TEMPO ESGOTADO! KWID SOBREVIVEU ({result.kwidRemainingHpPct}% HP)
            </h1>
          )}
        </div>

        {/* Center Display */}
        <div className="relative z-10 flex-1 grid grid-cols-12 gap-5 items-center max-w-[980px] w-full mx-auto my-3">
          <div className="col-span-6 flex flex-col items-center justify-center bg-[#090d1c] border-4 border-slate-500 p-4 shadow-[6px_6px_0_#000]">
            <img
              src={kwidImg}
              alt="Estado Final do Kwid"
              referrerPolicy="no-referrer"
              className="w-full max-w-[340px] h-auto object-contain pixelated -scale-x-100"
            />
            <div className="font-arcade text-xs text-slate-200 mt-3 tabular-nums arcade-text-shadow-sm">
              TEMPO RESTANTE: {result.timeRemaining}S
            </div>
          </div>

          <div className="col-span-6 flex flex-col gap-3">
            <div className="flex items-center justify-between bg-[#090d1c] border-4 border-slate-500 px-5 py-3 shadow-[5px_5px_0_#000]">
              <div>
                <div className="font-arcade text-xs text-slate-200 arcade-text-shadow-sm">
                  NOTA FINAL
                </div>
                <div className="font-arcade text-[8px] text-amber-300 mt-1.5">
                  {result.kwidDestroyed
                    ? 'DESTRUICAO TOTAL CONCLUIDA!'
                    : `DANO CAUSADO: ${100 - result.kwidRemainingHpPct}%`}
                </div>
              </div>
              <div
                className={`w-16 h-16 border-4 flex items-center justify-center font-arcade text-3xl arcade-text-shadow bg-[#050814] ${gradeColor}`}
              >
                {result.grade}
              </div>
            </div>

            <div className="bg-[#090d1c] border-[3px] border-sky-400 px-4 py-3 flex items-center justify-between shadow-[5px_5px_0_#000]">
              <div>
                <div className="font-arcade text-[10px] text-sky-400">
                  1P · {p1Config.name}
                  {result.mode === 'BONUS_2P' && result.winnerSlot === 1
                    ? ' ★ VENCEDOR'
                    : ''}
                </div>
                <div className="font-arcade text-lg text-white tabular-nums mt-1 arcade-text-shadow-sm">
                  {result.p1Score.toLocaleString('pt-BR')} PTS
                </div>
              </div>
              <img
                src={
                  result.p1AltPalette
                    ? assets.fighters[result.p1FighterId].portraitAltUrl
                    : assets.fighters[result.p1FighterId].portraitUrl
                }
                alt={p1Config.name}
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain pixelated border-2 border-sky-400 bg-slate-900"
              />
            </div>

            {result.mode === 'BONUS_2P' && p2Config && result.p2FighterId && (
              <div className="bg-[#090d1c] border-[3px] border-amber-400 px-4 py-3 flex items-center justify-between shadow-[5px_5px_0_#000]">
                <div>
                  <div className="font-arcade text-[10px] text-amber-300">
                    2P · {p2Config.name}
                    {result.winnerSlot === 2 ? ' ★ VENCEDOR' : ''}
                  </div>
                  <div className="font-arcade text-lg text-white tabular-nums mt-1 arcade-text-shadow-sm">
                    {result.p2Score.toLocaleString('pt-BR')} PTS
                  </div>
                </div>
                <img
                  src={
                    result.p2AltPalette
                      ? assets.fighters[result.p2FighterId].portraitAltUrl
                      : assets.fighters[result.p2FighterId].portraitUrl
                  }
                  alt={p2Config.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 object-contain pixelated border-2 border-amber-400 bg-slate-900"
                />
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="relative z-10 flex items-center justify-center gap-3.5">
          {actions.map((act, idx) => {
            const active = cursor === idx;
            return (
              <button
                key={act.label}
                type="button"
                onMouseEnter={() => {
                  setCursor(idx);
                  sound.menuMove();
                }}
                onClick={() => {
                  sound.menuSelect();
                  act.onClick();
                }}
                className={`pixel-arcade-btn px-5 py-3 font-arcade text-[11px] cursor-pointer whitespace-nowrap ${
                  active
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#090d1c] border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                {active ? '▶ ' : ''}
                {act.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  /* ================= NORMAL FIGHT 4-LAYER VICTORY SCREEN ================= */
  const winnerId = result.winnerFighterId ?? result.p1FighterId;
  const winnerConfig = getFighterConfig(winnerId);
  const winnerSprites = assets.fighters[winnerId];
  const portraitUrl = result.winnerAltPalette
    ? winnerSprites.portraitAltUrl
    : winnerSprites.portraitUrl;

  const winnerTag =
    result.winnerSlot === 1
      ? 'JOGADOR 1 VENCE!'
      : result.winnerSlot === 2
        ? result.mode === 'ARCADE_CPU'
          ? 'CPU VENCE!'
          : 'JOGADOR 2 VENCE!'
        : 'EMPATE!';

  const stageId: StageId = result.finalScene?.stageId ?? result.stageId ?? 'escritorio';
  const fallbackGroundY = getStageConfig(stageId).groundY;
  const sceneSnapshot: VictorySceneSnapshot = result.finalScene ?? {
    stageId,
    cameraX: 0,
    groundY: fallbackGroundY,
    p1: {
      fighterId: result.p1FighterId,
      x: 410,
      y: fallbackGroundY,
      facing: 1,
      isAltPalette: result.p1AltPalette ?? false,
      pose: result.winnerSlot === 2 ? 'KO' : 'VICTORY',
    },
    p2: result.p2FighterId
      ? {
          fighterId: result.p2FighterId,
          x: 870,
          y: fallbackGroundY,
          facing: -1,
          isAltPalette:
            result.p2AltPalette ?? result.p2FighterId === result.p1FighterId,
          pose: result.winnerSlot === 2 ? 'VICTORY' : 'KO',
        }
      : null,
  };

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-black">
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* Layers 1, 2 & 3: Arena -> Dark Overlay (0.65) -> Illuminated Fighters ([12] KO & [13] VICTORY) */}
      <VictorySceneCanvas scene={sceneSnapshot} assets={assets} />

      {/* Layer 4: Compact Upper/Center UI (leaves the floor & both illuminated fighters unobstructed!) */}
      <div className="relative z-10 w-full flex flex-col items-center pt-5 px-[116px]">
        {/* Top Classic Header */}
        <div className="text-center">
          <div className="font-arcade text-xs text-cyan-300 tracking-widest arcade-text-shadow-sm">
            {isOnline ? 'PVP ONLINE · ' : ''}FIM DE LUTA · ROUNDS {result.roundsP1} X{' '}
            {result.roundsP2}
          </div>
          <h1 className="font-arcade text-3xl text-yellow-300 arcade-text-shadow mt-2">
            {winnerConfig.name} — {winnerTag}
          </h1>
        </div>

        {/* Compact Victory Card: ONLY winner's slot [14] portrait + Victory Quote */}
        <div className="mt-4 w-full max-w-[780px] pixel-arcade-panel bg-[#090d1c]/92 px-5 py-4 flex items-center gap-5">
          <img
            src={portraitUrl}
            alt={winnerConfig.name}
            referrerPolicy="no-referrer"
            className="w-24 h-24 object-contain pixelated bg-[#050814] border-[3px] border-amber-300 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="font-arcade text-base text-white arcade-text-shadow-sm">
                {winnerConfig.name}
              </span>
              <span className="font-arcade text-[9px] text-amber-300">
                {winnerConfig.archetype.toUpperCase()}
              </span>
            </div>
            <blockquote className="font-arcade text-lg text-yellow-300 arcade-text-shadow leading-relaxed mt-2">
              {winnerConfig.victoryQuote}
            </blockquote>
          </div>
        </div>

        {/* Clean Action Buttons (still in upper-middle zone, well above fighters on the stage floor) */}
        <div className="mt-4 flex items-center justify-center gap-3.5">
          {actions.map((act, idx) => {
            const active = cursor === idx;
            return (
              <button
                key={act.label}
                type="button"
                onMouseEnter={() => {
                  setCursor(idx);
                  sound.menuMove();
                }}
                onClick={() => {
                  sound.menuSelect();
                  act.onClick();
                }}
                className={`pixel-arcade-btn px-5 py-2.5 font-arcade text-[11px] cursor-pointer whitespace-nowrap ${
                  active
                    ? 'pixel-btn-active border-white text-black'
                    : 'bg-[#090d1c]/95 border-slate-500 text-white hover:border-amber-400'
                }`}
              >
                {active ? '▶ ' : ''}
                {act.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

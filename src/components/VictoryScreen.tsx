import React, { useEffect, useRef, useState } from 'react';
import { getFighterConfig } from '../game/roster';
import { sound } from '../game/sound';
import {
  GameAssets,
  GraphicMode,
  MatchResult,
  VirtualUiInputHandler,
} from '../game/types';

interface VictoryScreenProps {
  result: MatchResult;
  assets: GameAssets;
  graphicMode: GraphicMode;
  onRematch: () => void;
  onPlayBonus: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
  isOnline?: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const VictoryScreen: React.FC<VictoryScreenProps> = ({
  result,
  assets,
  graphicMode,
  onRematch,
  onPlayBonus,
  onChangeFighters,
  onMainMenu,
  isOnline = false,
  virtualInputRef,
}) => {
  const isBonus = result.mode === 'BONUS_1P' || result.mode === 'BONUS_2P';
  const is16Bit = graphicMode === '16bit';
  const arenaUrls = is16Bit ? assets.arenaUrls16 : assets.arenaUrls32;
  const kwidPreviews = is16Bit ? assets.kwidUrls16 : assets.kwidUrls32;

  const actions = isBonus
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
        { label: 'FASE BONUS (KWID)', onClick: onPlayBonus, primary: false },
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
      if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        sound.menuMove();
        setCursor((c) => (c - 1 + actions.length) % actions.length);
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'ArrowDown' || e.code === 'KeyS') {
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
      <div className="relative w-full h-full overflow-hidden flex flex-col justify-between p-6 select-none bg-[#050814]">
        <img
          src={arenaUrls.kwid}
          alt="Estacionamento Diretoria"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pixelated opacity-40"
        />
        <div className="absolute inset-0 bg-[#050814]/82" />
        <div
          className={`pointer-events-none absolute inset-0 z-20 ${
            is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
          }`}
        />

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
                src={assets.fighters[result.p1FighterId].portraitUrl}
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
                  src={assets.fighters[result.p2FighterId].portraitUrl}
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

  /* ================= NORMAL FIGHT VICTORY SCREEN ================= */
  const winnerId = result.winnerFighterId ?? result.p1FighterId;
  const winnerConfig = getFighterConfig(winnerId);
  const winnerSprites = assets.fighters[winnerId];
  const portraitUrl = result.winnerAltPalette
    ? winnerSprites.portraitAltUrl
    : winnerSprites.portraitUrl;
  const victoryPoseUrl = result.winnerAltPalette
    ? winnerSprites.victoryAltUrl
    : winnerSprites.victoryUrl;

  const winnerTag =
    result.winnerSlot === 1
      ? 'JOGADOR 1 VENCE!'
      : result.winnerSlot === 2
        ? result.mode === 'ARCADE_CPU'
          ? 'CPU VENCE!'
          : 'JOGADOR 2 VENCE!'
        : 'EMPATE!';

  return (
    <div className="relative w-full h-full overflow-hidden flex flex-col justify-between p-6 select-none bg-[#050814]">
      <img
        src={arenaUrls[result.stageId ?? 'escritorio']}
        alt="Arena da Batalha"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-40"
      />
      <div className="absolute inset-0 bg-[#050814]/82" />
      <div
        className={`pointer-events-none absolute inset-0 z-20 ${
          is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
        }`}
      />

      {/* Top Winner Banner */}
      <div className="relative z-10 text-center">
        <div className="font-arcade text-xs text-cyan-300 tracking-widest arcade-text-shadow-sm">
          {isOnline ? 'PVP ONLINE · ' : ''}FIM DE LUTA · ROUNDS {result.roundsP1} X {result.roundsP2}
        </div>
        <h1 className="font-arcade text-3xl text-yellow-300 arcade-text-shadow mt-2">
          {winnerConfig.name} — {winnerTag}
        </h1>
      </div>

      {/* Center Showcase */}
      <div className="relative z-10 flex-1 flex flex-row items-center justify-center gap-8 max-w-[980px] w-full mx-auto my-2">
        <div className="flex items-end justify-center h-[310px] w-[250px] shrink-0">
          <img
            src={victoryPoseUrl}
            alt={`${winnerConfig.name} Vitória`}
            referrerPolicy="no-referrer"
            className="h-full w-auto object-contain pixelated drop-shadow-[0_10px_0_rgba(0,0,0,0.65)]"
          />
        </div>

        <div className="pixel-arcade-panel flex-1 p-6 flex flex-col gap-5">
          <div className="flex items-center gap-4 border-b-4 border-slate-700 pb-4">
            <img
              src={portraitUrl}
              alt={winnerConfig.name}
              referrerPolicy="no-referrer"
              className="w-24 h-24 object-contain pixelated bg-[#050814] border-[3px] border-amber-300 shrink-0"
            />
            <div>
              <div className="font-arcade text-xl text-white arcade-text-shadow-sm">
                {winnerConfig.name}
              </div>
              <div className="font-arcade text-[10px] text-amber-300 mt-2">
                {winnerConfig.archetype.toUpperCase()}
              </div>
              <div className="font-arcade text-[8px] text-slate-300 mt-2 leading-relaxed">
                O CONTROLE DO AR-CONDICIONADO E SEU!
              </div>
            </div>
          </div>

          <blockquote className="font-arcade text-2xl text-yellow-300 arcade-text-shadow leading-relaxed">
            {winnerConfig.victoryQuote}
          </blockquote>
        </div>
      </div>

      {/* Action Buttons */}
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
};

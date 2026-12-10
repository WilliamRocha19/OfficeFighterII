import React from 'react';
import { getFighterConfig } from '../game/roster';
import { sound } from '../game/sound';
import { GameAssets, GraphicMode, MatchResult } from '../game/types';

interface VictoryScreenProps {
  result: MatchResult;
  assets: GameAssets;
  graphicMode: GraphicMode;
  onRematch: () => void;
  onPlayBonus: () => void;
  onChangeFighters: () => void;
  onMainMenu: () => void;
}

export const VictoryScreen: React.FC<VictoryScreenProps> = ({
  result,
  assets,
  graphicMode,
  onRematch,
  onPlayBonus,
  onChangeFighters,
  onMainMenu,
}) => {
  const isBonus = result.mode === 'BONUS_1P' || result.mode === 'BONUS_2P';
  const is16Bit = graphicMode === '16bit';
  const arenaUrls = is16Bit ? assets.arenaUrls16 : assets.arenaUrls32;
  const kwidPreviews = is16Bit ? assets.kwidUrls16 : assets.kwidUrls32;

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
      <div className="relative w-full h-full overflow-hidden flex flex-col justify-between p-6">
        <img
          src={arenaUrls.kwid}
          alt="Estacionamento Diretoria"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover pixelated opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/90 via-slate-950/80 to-slate-950/95" />

        {/* Header */}
        <div className="relative z-10 text-center">
          <div className="font-arcade text-xs text-amber-300 tracking-wider">
            RESULTADO DA FASE BÔNUS
          </div>
          {result.kwidDestroyed ? (
            <h1 className="font-arcade text-xl sm:text-3xl text-yellow-300 arcade-text-shadow mt-2 leading-snug">
              CARRO DA DIRETORIA DETONADO! OH MY CAR!
            </h1>
          ) : (
            <h1 className="font-arcade text-xl sm:text-2xl text-red-400 arcade-text-shadow mt-2">
              TEMPO ESGOTADO! O KWID SOBREVIVEU ({result.kwidRemainingHpPct}% HP)
            </h1>
          )}
        </div>

        {/* Center Display: Final Kwid State + Scoreboard + Grade */}
        <div className="relative z-10 flex-1 grid grid-cols-12 gap-5 items-center max-w-[980px] w-full mx-auto my-3">
          <div className="col-span-6 flex flex-col items-center justify-center bg-slate-950/75 border-2 border-slate-700 p-4">
            <img
              src={kwidImg}
              alt="Estado Final do Kwid"
              referrerPolicy="no-referrer"
              className="w-full max-w-[340px] h-auto object-contain pixelated -scale-x-100"
            />
            <div className="font-arcade text-xs text-slate-200 mt-3 tabular-nums">
              TEMPO RESTANTE: {result.timeRemaining}s
            </div>
          </div>

          <div className="col-span-6 flex flex-col gap-3">
            {/* Grade Box */}
            <div className="flex items-center justify-between bg-slate-950/85 border-2 border-slate-600 px-5 py-3">
              <div>
                <div className="font-arcade text-xs text-slate-300">NOTA FINAL</div>
                <div className="font-ui text-sm text-slate-400 mt-0.5">
                  {result.kwidDestroyed
                    ? 'Destruição total concluída!'
                    : `Dano causado: ${100 - result.kwidRemainingHpPct}%`}
                </div>
              </div>
              <div
                className={`w-16 h-16 border-4 flex items-center justify-center font-arcade text-3xl arcade-text-shadow ${gradeColor}`}
              >
                {result.grade}
              </div>
            </div>

            {/* Scores */}
            <div className="bg-slate-950/85 border-2 border-sky-500/80 px-4 py-3 flex items-center justify-between">
              <div>
                <div className="font-arcade text-[10px] text-sky-400">
                  1P · {p1Config.name}
                  {result.mode === 'BONUS_2P' && result.winnerSlot === 1
                    ? ' ★ VENCEDOR'
                    : ''}
                </div>
                <div className="font-arcade text-lg text-white tabular-nums mt-1">
                  {result.p1Score.toLocaleString('pt-BR')} PTS
                </div>
              </div>
              <img
                src={assets.fighters[result.p1FighterId].portraitUrl}
                alt={p1Config.name}
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain pixelated border border-sky-400 bg-slate-900"
              />
            </div>

            {result.mode === 'BONUS_2P' && p2Config && result.p2FighterId && (
              <div className="bg-slate-950/85 border-2 border-amber-500/80 px-4 py-3 flex items-center justify-between">
                <div>
                  <div className="font-arcade text-[10px] text-amber-300">
                    2P · {p2Config.name}
                    {result.winnerSlot === 2 ? ' ★ VENCEDOR' : ''}
                  </div>
                  <div className="font-arcade text-lg text-white tabular-nums mt-1">
                    {result.p2Score.toLocaleString('pt-BR')} PTS
                  </div>
                </div>
                <img
                  src={assets.fighters[result.p2FighterId].portraitUrl}
                  alt={p2Config.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 object-contain pixelated border border-amber-400 bg-slate-900"
                />
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="relative z-10 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              sound.menuSelect();
              onRematch();
            }}
            className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-arcade text-xs border-2 border-yellow-100 cursor-pointer whitespace-nowrap"
          >
            JOGAR NOVAMENTE
          </button>
          <button
            type="button"
            onClick={() => {
              sound.menuSelect();
              onChangeFighters();
            }}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-arcade text-xs border-2 border-slate-500 cursor-pointer whitespace-nowrap"
          >
            TROCAR LUTADORES
          </button>
          <button
            type="button"
            onClick={() => {
              sound.menuBack();
              onMainMenu();
            }}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-slate-200 font-arcade text-xs border-2 border-slate-600 cursor-pointer whitespace-nowrap"
          >
            MENU PRINCIPAL
          </button>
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
    <div className="relative w-full h-full overflow-hidden flex flex-col justify-between p-6">
      <img
        src={arenaUrls.escritorio}
        alt="Escritório Mesa Única"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-45"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#070d20]/90 via-[#0a1024]/80 to-[#050812]/95" />

      {/* Top Winner Banner */}
      <div className="relative z-10 text-center">
        <div className="font-arcade text-xs text-cyan-300 tracking-widest">
          FIM DE LUTA · ROUNDS {result.roundsP1} × {result.roundsP2}
        </div>
        <h1 className="font-arcade text-2xl sm:text-3xl text-yellow-300 arcade-text-shadow mt-1.5">
          {winnerConfig.name} — {winnerTag}
        </h1>
      </div>

      {/* Center Showcase: Victory Pose + Portrait + Iconic Quote */}
      <div className="relative z-10 flex-1 flex flex-row items-center justify-center gap-8 max-w-[980px] w-full mx-auto my-2">
        {/* Victory Pose Sprite (slot 13) */}
        <div className="flex items-end justify-center h-[310px] w-[250px] shrink-0">
          <img
            src={victoryPoseUrl}
            alt={`${winnerConfig.name} Vitória`}
            referrerPolicy="no-referrer"
            className="h-full w-auto object-contain pixelated drop-shadow-[0_10px_0_rgba(0,0,0,0.65)]"
          />
        </div>

        {/* Portrait + Giant Victory Quote */}
        <div className="flex-1 bg-slate-950/90 border-4 border-amber-400 shadow-[0_8px_0_#000] p-6 flex flex-col gap-5">
          <div className="flex items-center gap-4 border-b-2 border-slate-700 pb-4">
            <img
              src={portraitUrl}
              alt={winnerConfig.name}
              referrerPolicy="no-referrer"
              className="w-24 h-24 object-contain pixelated bg-slate-900 border-2 border-amber-300 shrink-0"
            />
            <div>
              <div className="font-arcade text-xl text-white arcade-text-shadow-sm">
                {winnerConfig.name}
              </div>
              <div className="font-ui text-base text-amber-300 font-bold mt-1">
                Arquétipo: {winnerConfig.archetype}
              </div>
              <div className="font-ui text-sm text-slate-300 mt-1">
                O Controle do Ar-Condicionado agora pertence ao vencedor!
              </div>
            </div>
          </div>

          <blockquote className="font-arcade text-2xl text-yellow-300 arcade-text-shadow leading-relaxed">
            {winnerConfig.victoryQuote}
          </blockquote>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => {
            sound.menuSelect();
            onRematch();
          }}
          className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-arcade text-xs border-2 border-yellow-100 cursor-pointer whitespace-nowrap"
        >
          REVANCHE
        </button>
        <button
          type="button"
          onClick={() => {
            sound.menuSelect();
            onPlayBonus();
          }}
          className="px-5 py-2.5 bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-arcade text-xs border-2 border-cyan-100 cursor-pointer whitespace-nowrap"
        >
          JOGAR FASE BÔNUS (KWID)
        </button>
        <button
          type="button"
          onClick={() => {
            sound.menuSelect();
            onChangeFighters();
          }}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-arcade text-xs border-2 border-slate-500 cursor-pointer whitespace-nowrap"
        >
          TROCAR LUTADORES
        </button>
        <button
          type="button"
          onClick={() => {
            sound.menuBack();
            onMainMenu();
          }}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-slate-200 font-arcade text-xs border-2 border-slate-600 cursor-pointer whitespace-nowrap"
        >
          MENU PRINCIPAL
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import { Gamepad2, Maximize2, Minimize2, Volume2, VolumeX } from 'lucide-react';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  GameAssets,
  MatchHudState,
  OnlineRole,
} from '../game/types';
import { PixelText } from './PixelText';

interface CombatHudProps {
  hud: MatchHudState;
  assets: GameAssets;
  cpuDifficulty: CpuDifficulty;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  onTriggerPause: () => void;
  onTriggerCommandList: () => void;
  onlineRole?: OnlineRole | null;
  onlinePingMs?: number | null;
}

const KWID_STAGE_LABELS = [
  'INTACTO',
  'DANO LEVE',
  'DANO PESADO',
  'SUCATA TOTAL!',
] as const;

const SpecialMeterBar: React.FC<{
  label: string;
  meter: number;
  align: 'left' | 'right';
}> = ({ label, meter, align }) => {
  const isSuper = meter >= 100;
  const isSp1 = meter >= 50 && meter < 100;
  const statusText = isSuper
    ? 'SUPER PRONTO!'
    : isSp1
      ? 'ESP 1 PRONTO'
      : `${meter}%`;

  const fillClass = isSuper
    ? 'pixel-bar-super'
    : isSp1
      ? 'pixel-bar-sp1'
      : 'pixel-bar-sp-charge';

  return (
    <div
      className={`w-[420px] flex flex-col ${
        align === 'right' ? 'items-end' : 'items-start'
      }`}
    >
      <div
        className={`w-full flex items-center justify-between text-[10px] font-arcade mb-1 arcade-text-shadow-sm ${
          align === 'right' ? 'flex-row-reverse' : ''
        }`}
      >
        <span className="text-white">{label}</span>
        <span
          className={
            isSuper
              ? 'text-yellow-300 animate-arcade-blink'
              : isSp1
                ? 'text-cyan-300'
                : 'text-slate-200 tabular-nums'
          }
        >
          {statusText}
        </span>
      </div>

      <div
        className={`relative w-full h-[18px] bg-[#070b18] overflow-hidden pixel-bevel-bar ${
          isSuper
            ? '!border-yellow-300 animate-super-meter'
            : isSp1
              ? '!border-cyan-300 animate-cyan-meter'
              : ''
        }`}
      >
        {/* 50% divider tick */}
        <div className="absolute left-1/2 top-0 bottom-0 w-[3px] bg-white z-10" />
        <div
          className={`h-full transition-[width] duration-75 ${
            align === 'right' ? 'ml-auto' : ''
          } ${fillClass}`}
          style={{ width: `${Math.max(0, Math.min(100, meter))}%` }}
        />
      </div>
    </div>
  );
};

export const CombatHud: React.FC<CombatHudProps> = ({
  hud,
  assets,
  cpuDifficulty,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  onTriggerPause,
  onTriggerCommandList,
  onlineRole,
  onlinePingMs,
}) => {
  const cpuDiffLabel = CPU_DIFFICULTY_LABELS[cpuDifficulty];
  const isOnline = Boolean(onlineRole);
  const pingBadgeClass =
    onlinePingMs === null || onlinePingMs === undefined
      ? 'text-slate-300 border-slate-500'
      : onlinePingMs < 45
        ? 'text-emerald-300 border-emerald-400'
        : onlinePingMs < 100
          ? 'text-yellow-300 border-yellow-400'
          : 'text-red-400 border-red-500';

  const p1Portrait = hud.p1.isAltPalette
    ? assets.fighters[hud.p1.fighterId].portraitAltUrl
    : assets.fighters[hud.p1.fighterId].portraitUrl;

  const p2Portrait = hud.p2
    ? hud.p2.isAltPalette
      ? assets.fighters[hud.p2.fighterId].portraitAltUrl
      : assets.fighters[hud.p2.fighterId].portraitUrl
    : '';

  const isBonus = hud.kwid.active;
  const ffa = hud.ffa;
  const isFfa = Boolean(ffa);
  const kwidPct = Math.max(
    0,
    Math.min(100, (hud.kwid.hp / Math.max(1, hud.kwid.maxHp)) * 100)
  );
  const kwidDisplayPct = Math.max(
    0,
    Math.min(100, (hud.kwid.displayHp / Math.max(1, hud.kwid.maxHp)) * 100)
  );

  const p1HpFill =
    hud.p1.hp <= Math.max(18, hud.p1.maxHp * 0.25)
      ? 'pixel-bar-hp-low'
      : 'pixel-bar-hp';
  const p2HpFill =
    hud.p2 && hud.p2.hp <= 25 ? 'pixel-bar-hp-low' : 'pixel-bar-hp';
  const hpFrameClass = 'pixel-bevel-bar';

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between px-5 pt-3 pb-1.5 select-none">

      {/* TOP HUD CLUSTER */}
      <div className="relative z-10 w-full">
        {/* Touch-friendly 32-BIT Gamepad + Mute icons top-right corner */}
        <div className="pointer-events-auto absolute top-0 right-0 z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTouchControls}
            title={
              touchControlsEnabled
                ? 'Ocultar Controles Virtuais'
                : 'Mostrar Controles Virtuais'
            }
            className={`pixel-arcade-btn flex items-center justify-center w-[44px] h-[42px] cursor-pointer ${
              touchControlsEnabled
                ? 'bg-[#0b2b52] border-sky-400 text-sky-300'
                : 'bg-[#090d1c] border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={20} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="pixel-arcade-btn flex items-center justify-center w-[44px] h-[42px] bg-[#090d1c] border-slate-400 text-slate-100 hover:border-amber-400 hover:text-amber-300 cursor-pointer"
          >
            {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
        </div>

        {isFfa && ffa ? (
          /* ================= FREE-FOR-ALL HUD (1P + LEADER ONLY) ================= */
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-4 pr-[106px]">
            {/* Top-Left: ONLY 1P Portrait + HP + K.O.s */}
            <div className="flex items-start gap-2.5 max-w-[430px]">
              <div className="w-[62px] h-[62px] shrink-0 bg-[#090d1c] border-[3px] border-sky-400 overflow-hidden shadow-[4px_4px_0_#000]">
                <img
                  src={p1Portrait}
                  alt={hud.p1.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain pixelated"
                />
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-arcade text-[13px] text-white arcade-text-shadow-sm truncate">
                    {hud.p1.name}{' '}
                    <span className="text-[10px] text-sky-300">
                      ({ffa.localLabel && ffa.localLabel !== 'VOCE' ? `${ffa.localLabel} · VOCE` : 'VOCE'})
                    </span>
                  </span>
                  <span className="px-2 py-0.5 bg-[#090d1c] border-2 border-amber-400 font-arcade text-[12px] text-amber-300 tabular-nums shrink-0 shadow-[2px_2px_0_#000]">
                    K.O.s: {ffa.humanKos}/{ffa.koTarget}
                  </span>
                </div>

                {/* 1P HP Bar */}
                <div
                  className={`relative w-full h-[24px] bg-[#5c0b0b] overflow-hidden ${hpFrameClass}`}
                >
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-[#dc2626]"
                    style={{
                      width: `${Math.max(0, (hud.p1.displayHp / Math.max(1, hud.p1.maxHp)) * 100)}%`,
                    }}
                  />
                  <div
                    className={`absolute right-0 top-0 bottom-0 ${p1HpFill}`}
                    style={{
                      width: `${Math.max(0, (hud.p1.hp / Math.max(1, hud.p1.maxHp)) * 100)}%`,
                    }}
                  />
                </div>

                {hud.p1.combo >= 2 && (
                  <div className="mt-1.5 font-arcade text-sm text-yellow-300 arcade-text-shadow">
                    COMBO {hud.p1.combo} HITS!
                  </div>
                )}
              </div>
            </div>

            {/* Top-Center: FULL button + Compact Leader Counter */}
            <div className="flex flex-col items-center -mt-1">
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                className="pixel-arcade-btn pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 h-[34px] bg-[#090d1c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[9px] cursor-pointer whitespace-nowrap"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{isFullscreen ? 'SAIR' : 'FULL'}</span>
              </button>

              <div
                className={`px-3.5 py-1.5 bg-[#090d1c] border-[3px] font-arcade text-[12px] tabular-nums arcade-text-shadow-sm shadow-[4px_4px_0_#000] whitespace-nowrap ${
                  ffa.isHumanLeader
                    ? 'border-yellow-300 text-yellow-300'
                    : 'border-amber-400 text-amber-200'
                }`}
              >
                LIDER: {ffa.leaderName} ({ffa.leaderKos}/{ffa.koTarget})
              </div>
              <div className="mt-1 font-arcade text-[9px] text-slate-200 arcade-text-shadow-sm whitespace-nowrap">
                FREE-FOR-ALL · {ffa.playerCount}P
              </div>
              {isOnline && (
                <div
                  className={`mt-1 px-2 py-0.5 bg-[#050814] border-2 font-arcade text-[8px] tabular-nums shadow-[2px_2px_0_#000] whitespace-nowrap ${pingBadgeClass}`}
                >
                  PING: {onlinePingMs !== null && onlinePingMs !== undefined ? `${onlinePingMs}ms` : '--'}
                </div>
              )}
              {hud.superFlashBanner && (
                <div className="mt-1.5 px-3 py-1 bg-[#090d1c] border-[3px] border-yellow-300 font-arcade text-[10px] text-yellow-300 arcade-text-shadow-sm shadow-[3px_3px_0_#000] whitespace-nowrap animate-ffa-super-slide">
                  {hud.superFlashBanner}
                </div>
              )}
            </div>

            <div aria-hidden="true" />
          </div>
        ) : !isBonus && hud.p2 ? (
          /* ================= NORMAL FIGHT HUD ================= */
          <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-5 pr-[106px]">
            {/* P1 Side */}
            <div className="flex items-start gap-2.5">
              <div className="w-[60px] h-[60px] shrink-0 bg-[#090d1c] border-[3px] border-sky-400 overflow-hidden shadow-[4px_4px_0_#000]">
                <img
                  src={p1Portrait}
                  alt={hud.p1.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain pixelated"
                />
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-arcade text-xs text-white arcade-text-shadow-sm truncate">
                    {hud.p1.name}
                    {onlineRole === 'host' ? ' (VOCE)' : ''}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {[0, 1].map((idx) => (
                      <span
                        key={idx}
                        className={`w-4 h-4 inline-block border-2 border-black shadow-[2px_2px_0_#000] ${
                          hud.p1.roundsWon > idx
                            ? 'bg-[#facc15]'
                            : 'bg-[#1e293b]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* P1 Stepped Pixel HP Bar */}
                <div
                  className={`relative w-full h-[26px] bg-[#5c0b0b] overflow-hidden ${hpFrameClass}`}
                >
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-[#dc2626]"
                    style={{
                      width: `${Math.max(0, (hud.p1.displayHp / hud.p1.maxHp) * 100)}%`,
                    }}
                  />
                  <div
                    className={`absolute right-0 top-0 bottom-0 ${p1HpFill}`}
                    style={{
                      width: `${Math.max(0, (hud.p1.hp / hud.p1.maxHp) * 100)}%`,
                    }}
                  />
                </div>

                {hud.p1.combo >= 2 && (
                  <div className="mt-1.5 font-arcade text-sm text-yellow-300 arcade-text-shadow">
                    COMBO {hud.p1.combo} HITS!
                  </div>
                )}
              </div>
            </div>

            {/* TOP CENTER: TOUCH-FRIENDLY FULLSCREEN BUTTON ABOVE TIMER */}
            <div className="flex flex-col items-center -mt-1">
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                className="pixel-arcade-btn pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 h-[34px] bg-[#090d1c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[9px] cursor-pointer whitespace-nowrap"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{isFullscreen ? 'SAIR' : 'FULL'}</span>
              </button>

              <div
                className={`px-3 py-1 bg-[#090d1c] border-[3px] border-amber-400 font-arcade text-2xl tabular-nums arcade-text-shadow shadow-[4px_4px_0_#000] min-w-[78px] text-center ${
                  hud.timer <= 10 ? 'text-red-400 animate-arcade-blink' : 'text-amber-300'
                }`}
              >
                {String(hud.timer).padStart(2, '0')}
              </div>

              {isOnline && (
                <div
                  className={`mt-1 px-2 py-0.5 bg-[#050814] border-2 font-arcade text-[8px] tabular-nums shadow-[2px_2px_0_#000] whitespace-nowrap ${pingBadgeClass}`}
                >
                  PING: {onlinePingMs !== null && onlinePingMs !== undefined ? `${onlinePingMs}ms` : '--'}
                </div>
              )}
            </div>

            {/* P2 Side */}
            <div className="flex items-start gap-2.5 flex-row-reverse">
              <div className="w-[60px] h-[60px] shrink-0 bg-[#090d1c] border-[3px] border-red-500 overflow-hidden shadow-[4px_4px_0_#000]">
                <img
                  src={p2Portrait}
                  alt={hud.p2.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain pixelated -scale-x-100"
                />
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <div className="flex items-center justify-between gap-2 mb-1 flex-row-reverse">
                  <span className="font-arcade text-xs text-white arcade-text-shadow-sm truncate">
                    {hud.p2.name}{' '}
                    {hud.p2.isCpu ? (
                      <span className="text-[9px] text-amber-300">
                        (CPU • {cpuDiffLabel})
                      </span>
                    ) : onlineRole === 'guest' ? (
                      '(VOCE)'
                    ) : (
                      ''
                    )}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {[0, 1].map((idx) => (
                      <span
                        key={idx}
                        className={`w-4 h-4 inline-block border-2 border-black shadow-[2px_2px_0_#000] ${
                          hud.p2 && hud.p2.roundsWon > idx
                            ? 'bg-[#facc15]'
                            : 'bg-[#1e293b]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* P2 Stepped Pixel HP Bar */}
                <div
                  className={`relative w-full h-[26px] bg-[#5c0b0b] overflow-hidden ${hpFrameClass}`}
                >
                  <div
                    className="absolute left-0 top-0 bottom-0 bg-[#dc2626]"
                    style={{
                      width: `${Math.max(0, (hud.p2.displayHp / hud.p2.maxHp) * 100)}%`,
                    }}
                  />
                  <div
                    className={`absolute left-0 top-0 bottom-0 ${p2HpFill}`}
                    style={{
                      width: `${Math.max(0, (hud.p2.hp / hud.p2.maxHp) * 100)}%`,
                    }}
                  />
                </div>

                {hud.p2.combo >= 2 && (
                  <div className="mt-1.5 text-right font-arcade text-sm text-yellow-300 arcade-text-shadow">
                    COMBO {hud.p2.combo} HITS!
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ================= BONUS STAGE KWID HUD ================= */
          <div className="flex flex-col gap-2 pr-[106px]">
            <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-3">
              {/* P1 Score Card */}
              <div className="flex items-center gap-2.5">
                <div className="w-[54px] h-[54px] shrink-0 bg-[#090d1c] border-[3px] border-sky-400 overflow-hidden shadow-[4px_4px_0_#000]">
                  <img
                    src={p1Portrait}
                    alt={hud.p1.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain pixelated"
                  />
                </div>
                <div>
                  <div className="font-arcade text-[10px] text-sky-300 arcade-text-shadow-sm">
                    1P · {hud.p1.name}
                  </div>
                  <div className="font-arcade text-base text-white tabular-nums arcade-text-shadow mt-0.5">
                    {hud.p1.score.toLocaleString('pt-BR')} PTS
                  </div>
                  {hud.p1.combo >= 2 && (
                    <div className="font-arcade text-[10px] text-yellow-300 arcade-text-shadow-sm">
                      COMBO {hud.p1.combo} HITS!
                    </div>
                  )}
                </div>
              </div>

              {/* TOP CENTER: TOUCH-FRIENDLY FULLSCREEN BUTTON ABOVE TIMER */}
              <div className="flex flex-col items-center -mt-1">
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                  className="pixel-arcade-btn pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 h-[34px] bg-[#090d1c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[9px] cursor-pointer whitespace-nowrap"
                >
                  {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  <span>{isFullscreen ? 'SAIR' : 'FULL'}</span>
                </button>
                <div
                  className={`px-3 py-1 bg-[#090d1c] border-[3px] border-amber-400 font-arcade text-2xl tabular-nums arcade-text-shadow shadow-[4px_4px_0_#000] min-w-[78px] text-center ${
                    hud.timer <= 10 ? 'text-red-400 animate-arcade-blink' : 'text-amber-300'
                  }`}
                >
                  {String(hud.timer).padStart(2, '0')}
                </div>
                {isOnline && (
                  <div
                    className={`mt-1 px-2 py-0.5 bg-[#050814] border-2 font-arcade text-[8px] tabular-nums shadow-[2px_2px_0_#000] whitespace-nowrap ${pingBadgeClass}`}
                  >
                    PING: {onlinePingMs !== null && onlinePingMs !== undefined ? `${onlinePingMs}ms` : '--'}
                  </div>
                )}
              </div>

              {/* P2 Score Card (if 2P vs KWID) */}
              <div className="flex items-center justify-end gap-2.5">
                {hud.p2 ? (
                  <>
                    <div className="text-right">
                      <div className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm">
                        2P · {hud.p2.name}
                      </div>
                      <div className="font-arcade text-base text-white tabular-nums arcade-text-shadow mt-0.5">
                        {hud.p2.score.toLocaleString('pt-BR')} PTS
                      </div>
                      {hud.p2.combo >= 2 && (
                        <div className="font-arcade text-[10px] text-yellow-300 arcade-text-shadow-sm">
                          COMBO {hud.p2.combo} HITS!
                        </div>
                      )}
                    </div>
                    <div className="w-[54px] h-[54px] shrink-0 bg-[#090d1c] border-[3px] border-amber-400 overflow-hidden shadow-[4px_4px_0_#000]">
                      <img
                        src={p2Portrait}
                        alt={hud.p2.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain pixelated -scale-x-100"
                      />
                    </div>
                  </>
                ) : (
                  <div className="text-right font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm">
                    FASE BONUS
                  </div>
                )}
              </div>
            </div>

            {/* KWID HP BAR */}
            <div className="w-full max-w-[620px] mx-auto">
              <div className="flex items-center justify-between font-arcade text-[10px] mb-1 arcade-text-shadow-sm">
                <span className="text-white">KWID DA DIRETORIA</span>
                <span className="text-amber-300 tabular-nums">
                  {KWID_STAGE_LABELS[hud.kwid.stage]} · {hud.kwid.hp}/{hud.kwid.maxHp} HP
                </span>
              </div>
              <div
                className={`relative w-full h-[22px] bg-[#5c0b0b] overflow-hidden ${hpFrameClass}`}
              >
                <div
                  className="absolute left-0 top-0 bottom-0 bg-[#dc2626]"
                  style={{ width: `${kwidDisplayPct}%` }}
                />
                <div
                  className={`absolute left-0 top-0 bottom-0 ${
                    kwidPct <= 35 ? 'pixel-bar-hp-low' : 'pixel-bar-kwid'
                  }`}
                  style={{ width: `${kwidPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* CENTER ARCADE ANNOUNCEMENTS */}
      <div className="relative z-10 flex flex-col items-center justify-center flex-1">
        {!isFfa && hud.superFlashBanner && (
          <div className="px-6 py-2.5 bg-[#090d1c] border-y-4 border-yellow-300 font-arcade text-2xl text-yellow-300 arcade-text-shadow tracking-wider mb-3 shadow-[0_6px_0_#000]">
            {hud.superFlashBanner}
          </div>
        )}

        {hud.announcement && (
          <div className="flex flex-col items-center text-center">
            {isFfa ? (
              <PixelText
                text={hud.announcement}
                nativeSize={18}
                scale={4}
                italic={true}
                slantStep={2}
                colors={['#FFFFFF', '#FFE838', '#FF7700']}
                outlineColor="#080C18"
                shadowColor="#080C18"
                shadowOffset={2}
                align="center"
              />
            ) : (
              <div className="font-arcade text-5xl text-yellow-300 arcade-text-shadow tracking-wide">
                {hud.announcement}
              </div>
            )}
            {hud.announcementSub && (
              <div className="mt-2.5 font-arcade text-xs text-white bg-[#090d1c] border-[3px] border-amber-400 px-4 py-1.5 arcade-text-shadow-sm shadow-[4px_4px_0_#000]">
                {hud.announcementSub}
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM SPECIAL METERS + RETRO BITMAP FOOTER HINT */}
      <div className="relative z-10 flex flex-col gap-1.5">
        <div className="flex items-end justify-between gap-4">
          <SpecialMeterBar
            label={
              isFfa
                ? `ESPECIAL / CAFEINA (${ffa?.localLabel ?? 'VOCE'})`
                : 'ESPECIAL / CAFEINA (1P)'
            }
            meter={hud.p1.meter}
            align="left"
          />
          {hud.p2 && (
            <SpecialMeterBar
              label={`ESPECIAL / CAFEINA (${hud.p2.isCpu ? `CPU • ${cpuDiffLabel}` : '2P'})`}
              meter={hud.p2.meter}
              align="right"
            />
          )}
        </div>

        <div className="flex items-center justify-center gap-4 text-[9px] font-arcade text-slate-100 arcade-text-shadow-sm">
          <button
            type="button"
            onClick={onTriggerPause}
            className="pointer-events-auto hover:text-amber-300 cursor-pointer"
          >
            [ENTER] PAUSA
          </button>
          <span aria-hidden="true">|</span>
          <button
            type="button"
            onClick={onTriggerCommandList}
            className="pointer-events-auto hover:text-amber-300 cursor-pointer"
          >
            [SHIFT] ESPECIAIS
          </button>
        </div>
      </div>
    </div>
  );
};

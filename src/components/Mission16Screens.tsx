import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  RefreshCw,
  Snowflake,
  Trophy,
  Users,
  Wifi,
} from 'lucide-react';
import {
  M16NetworkStatus,
  Mission16NetworkManager,
  sanitizeRoomCode,
} from '../game/networkManager';
import { sound } from '../game/sound';
import {
  GameAssets,
  Mission16HudState,
  Mission16Result,
  VirtualUiInputHandler,
} from '../game/types';
import { ArcadeCodeKeypad } from './ArcadeCodeKeypad';
import { PixelText } from './PixelText';
import { BackCornerButton, TopCornerControls } from './TopCornerControls';

/* ============================================================================
 * 1. MISSION 16°C — DROP-IN JOIN SCREEN (4-DIGIT ARCADE KEYPAD, ZERO <input>)
 * ========================================================================== */

interface Mission16JoinScreenProps {
  assets: GameAssets;
  m16Net: Mission16NetworkManager;
  initialJoinCode?: string | null;
  afkKickMessage?: string | null;
  onClearAfkMessage?: () => void;
  onJoined: (assignedSlotId: number, roomCode: string) => void;
  onBack: () => void;
  isOverlayOpen: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const Mission16JoinScreen: React.FC<Mission16JoinScreenProps> = ({
  assets,
  m16Net,
  initialJoinCode,
  afkKickMessage,
  onClearAfkMessage,
  onJoined,
  onBack,
  isOverlayOpen,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
}) => {
  const initialCleanCode = initialJoinCode
    ? sanitizeRoomCode(initialJoinCode)
    : '';
  const hasAutoInvite = initialCleanCode.length === 4;

  const [joinCode, setJoinCode] = useState<string>(initialCleanCode);
  const [status, setStatus] = useState<M16NetworkStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const joinedRef = useRef(false);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  const startJoinRoom = useCallback(
    (raw: string) => {
      const clean = sanitizeRoomCode(raw);
      setJoinCode(clean);
      if (clean.length !== 4) {
        sound.selectLocked();
        setErrorMsg('DIGITE OS 4 DIGITOS DA SALA DA MISSAO!');
        setStatus('error');
        return;
      }
      joinedRef.current = false;
      onClearAfkMessage?.();
      setErrorMsg(null);
      m16Net.joinRoom(clean);
    },
    [m16Net, onClearAfkMessage]
  );

  // Subscribe to PeerJS Mission16NetworkManager events
  useEffect(() => {
    const offStatus = m16Net.onStatus((nextStatus, err) => {
      setStatus(nextStatus);
      setErrorMsg(err);
    });

    const offPacket = m16Net.onPacket((pkt) => {
      if (pkt.type === 'm16_welcome' && !joinedRef.current) {
        joinedRef.current = true;
        sound.selectConfirm();
        onJoined(pkt.assignedSlotId, pkt.roomCode);
      }
    });

    return () => {
      offStatus();
      offPacket();
    };
  }, [m16Net, onJoined]);

  // Auto-join when opened via ?m16=XXXX invite URL
  useEffect(() => {
    if (hasAutoInvite) {
      startJoinRoom(initialCleanCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBack = useCallback(() => {
    sound.unlock();
    sound.menuBack();
    m16Net.disconnect();
    onBack();
  }, [m16Net, onBack]);

  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBack, isOverlayOpen]);

  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'kick') {
        handleBack();
      } else if (action === 'punch' || action === 'start') {
        if (status === 'error') {
          startJoinRoom(joinCode);
        } else if (status !== 'connecting' && joinCode.length === 4) {
          startJoinRoom(joinCode);
        }
      }
    };

    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  }, [handleBack, isOverlayOpen, joinCode, startJoinRoom, status, virtualInputRef]);

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#040914] select-none">
      {/* Frozen Corridor Backdrop (Pure Pixel) */}
      <img
        src={assets.mission16.bgCorredorUrl}
        alt="Corredor Congelado 16°C"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-30"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(3,10,24,0.86) 0%, rgba(4,14,32,0.78) 50%, rgba(2,6,16,0.95) 100%)',
        }}
      />

      <BackCornerButton onClick={handleBack} />
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* Top Strip */}
      <div className="relative z-30 h-[40px] shrink-0 bg-[#061022] border-b-2 border-cyan-500/70 px-[116px] flex items-center justify-center gap-3">
        <Snowflake size={14} className="text-cyan-300" />
        <div className="font-arcade text-[10px] tracking-wider text-cyan-300 arcade-text-shadow-sm">
          MISSAO 16°C · CO-OP DROP-IN (ATE 6 JOGADORES)
        </div>
        <Snowflake size={14} className="text-cyan-300" />
      </div>

      {/* Center Panel */}
      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-6 py-2">
        <div className="w-[820px] max-w-[94%] pixel-arcade-panel !border-cyan-400 bg-[#071124]/95 px-7 py-5 flex flex-col gap-3.5 shadow-[8px_8px_0_#000]">
          {/* Header */}
          <div className="flex items-center justify-between border-b-4 border-slate-700 pb-2.5">
            <div className="flex items-center gap-3">
              <Wifi size={22} className="text-cyan-300 shrink-0" />
              <PixelText
                text="ENTRAR NA MISSAO"
                nativeSize={16}
                scale={2.2}
                italic={true}
                slantStep={2}
                colors={['#FFFFFF', '#67E8F9', '#0284C7']}
                outlineColor="#040B1A"
                shadowColor="#040B1A"
                shadowOffset={2}
                align="left"
              />
            </div>
            <span className="font-arcade text-[9.5px] text-amber-300 arcade-text-shadow-sm whitespace-nowrap">
              ENTRADA INSTANTANEA A QUALQUER HORA!
            </span>
          </div>

          {/* AFK Kick Warning Banner */}
          {afkKickMessage && status !== 'error' && (
            <div className="bg-[#2c1506] border-[3px] border-amber-400 px-4 py-2.5 flex items-center justify-center gap-3 shadow-[4px_4px_0_#000]">
              <AlertTriangle size={20} className="text-amber-300 shrink-0" />
              <span className="font-arcade text-[11px] text-amber-200 arcade-text-shadow-sm text-center">
                {afkKickMessage}
              </span>
            </div>
          )}

          {/* Error State OR Physical 4-Digit Arcade Keypad */}
          {status === 'error' && errorMsg ? (
            <div className="bg-[#2a080c] border-4 border-red-500 p-6 shadow-[5px_5px_0_#000] flex flex-col items-center text-center gap-5">
              <div className="font-arcade text-[14px] text-red-300 arcade-text-shadow-sm leading-relaxed max-w-[680px]">
                {errorMsg}
              </div>
              <div className="flex items-center justify-center gap-4 flex-wrap">
                <button
                  type="button"
                  onClick={() => startJoinRoom(joinCode)}
                  className="pixel-arcade-btn pixel-btn-active border-white text-black px-6 h-[54px] font-arcade text-[13px] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw size={18} />
                  <span>TENTAR NOVAMENTE</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.unlock();
                    sound.menuMove();
                    m16Net.disconnect();
                    setErrorMsg(null);
                    setStatus('idle');
                  }}
                  className="pixel-arcade-btn bg-[#111c38] border-cyan-400 text-cyan-200 hover:border-white px-6 h-[54px] font-arcade text-[13px] cursor-pointer whitespace-nowrap"
                >
                  ALTERAR CODIGO
                </button>
                <button
                  type="button"
                  onClick={handleBack}
                  className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-white hover:border-amber-300 px-6 h-[54px] font-arcade text-[13px] cursor-pointer whitespace-nowrap"
                >
                  VOLTAR
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center pt-0.5">
              <ArcadeCodeKeypad
                value={joinCode}
                onChange={(next) => {
                  onClearAfkMessage?.();
                  setJoinCode(next);
                }}
                onSubmit={startJoinRoom}
                isConnecting={status === 'connecting'}
                isKeyboardActive={!isOverlayOpen}
                statusNote={
                  status === 'connecting'
                    ? `CONECTANDO NA SALA ${joinCode} PARA ENTRAR DIRETO NA ACAO...`
                    : 'DIGITE O CODIGO DE 4 DIGITOS QUE APARECE NO TOPO DA TELA DO HOST!'
                }
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-20 pb-3 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#061022] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm">
          ESC: VOLTAR &nbsp;|&nbsp; SHIFT: CONTROLES &nbsp;|&nbsp; SEM SALA DE ESPERA!
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. MISSION 16°C — IN-GAME BEAT 'EM UP HUD + CONTINUE OVERLAY
 * ========================================================================== */

interface Mission16HudProps {
  hud: Mission16HudState;
  assets: GameAssets;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  onTriggerPause: () => void;
  onTriggerCommandList: () => void;
  onContinue: () => void;
  onExitToMenu: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const Mission16Hud: React.FC<Mission16HudProps> = ({
  hud,
  assets,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  onTriggerPause,
  onTriggerCommandList,
  onContinue,
  onExitToMenu,
  virtualInputRef,
}) => {
  const [copied, setCopied] = useState(false);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  const localPlayer =
    hud.players.find((p) => p.isLocal) ??
    hud.players.find((p) => p.slotId === hud.localSlotId) ??
    hud.players[0] ??
    null;

  const teammates = hud.players.filter(
    (p) => !localPlayer || p.slotId !== localPlayer.slotId
  );

  const isContinueScreen = hud.phase === 'CONTINUE' && !hud.paused && !hud.showCommandList;
  const continueReadyAtRef = useRef(0);

  useEffect(() => {
    if (isContinueScreen) {
      continueReadyAtRef.current = performance.now() + 350;
    }
  }, [isContinueScreen]);

  // Allow keyboard & DuckStation to confirm Continue cleanly when the whole squad is downed
  useEffect(() => {
    if (!isContinueScreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (performance.now() < continueReadyAtRef.current) return;
      if (
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'KeyG' ||
        e.code === 'KeyJ'
      ) {
        e.preventDefault();
        sound.unlock();
        onContinue();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        sound.unlock();
        sound.menuBack();
        onExitToMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isContinueScreen, onContinue, onExitToMenu]);

  useEffect(() => {
    if (!isContinueScreen || !virtualInputRef) return;
    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;
      if (performance.now() < continueReadyAtRef.current) return;

      sound.unlock();
      if (
        action === 'punch' ||
        action === 'special' ||
        action === 'start'
      ) {
        onContinue();
      } else if (action === 'kick') {
        sound.menuBack();
        onExitToMenu();
      }
    };
    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  }, [isContinueScreen, onContinue, onExitToMenu, virtualInputRef]);

  const handleCopyRoomLink = async () => {
    if (!hud.roomCode) return;
    sound.unlock();
    sound.menuSelect();
    const url = `${window.location.origin}${window.location.pathname}?m16=${hud.roomCode}`;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const localPortrait = localPlayer
    ? localPlayer.palette === 'p2'
      ? assets.fighters[localPlayer.fighterId].portraitAltUrl
      : assets.fighters[localPlayer.fighterId].portraitUrl
    : '';

  const hpPct = localPlayer
    ? Math.max(0, Math.min(100, (localPlayer.hp / Math.max(1, localPlayer.maxHp)) * 100))
    : 0;
  const displayHpPct = localPlayer
    ? Math.max(
        0,
        Math.min(100, (localPlayer.displayHp / Math.max(1, localPlayer.maxHp)) * 100)
      )
    : 0;
  const hpFillClass =
    localPlayer && localPlayer.hp <= Math.max(20, localPlayer.maxHp * 0.25)
      ? 'pixel-bar-hp-low'
      : 'pixel-bar-hp';

  const meter = localPlayer ? Math.max(0, Math.min(100, localPlayer.meter)) : 0;
  const isSuperReady = meter >= 100;
  const isSp1Ready = meter >= 50 && meter < 100;

  const goArrowUrl = assets.mission16.objetoUrls[14];
  const isRtl = hud.direction === 'rtl';
  const showRightArrow =
    hud.phase === 'PLAYING' &&
    (hud.showGoArrow || hud.showCatchUpArrow || hud.windowReady);

  const pingBadgeClass =
    hud.pingMs === null
      ? 'text-slate-300 border-slate-500'
      : hud.pingMs < 50
        ? 'text-emerald-300 border-emerald-400'
        : hud.pingMs < 110
          ? 'text-yellow-300 border-yellow-400'
          : 'text-red-400 border-red-500';

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between px-4 pt-3 pb-2 select-none">
      {/* TRANSLUCENT TOP-RIGHT UTILITY STACK (Som / Controle / Tela Cheia) */}
      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        translucent={true}
      />

      {/* ================= TOP HUD ROW ================= */}
      <div className="relative z-10 flex items-start justify-between pr-[104px] gap-3">
        {/* TOP-LEFT: LOCAL PLAYER HP + SUPER + COMPACT TEAMMATE STRIP */}
        <div className="flex flex-col gap-2 w-[376px] shrink-0">
          {localPlayer && (
            <div className="h-[78px] flex items-center gap-2.5 bg-[#060d1e]/85 border-[3px] border-sky-400 px-2 py-2 shadow-[4px_4px_0_#000]">
              <div className="relative w-[56px] h-[56px] shrink-0 bg-[#0d1936] border-2 border-white overflow-hidden">
                <img
                  src={localPortrait}
                  alt={localPlayer.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain object-bottom pixelated"
                />
                <span className="absolute top-0 left-0 px-1 bg-[#0099FF] text-black font-arcade text-[7px] leading-tight">
                  P{localPlayer.slotId}
                </span>
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-arcade text-[11px] text-white arcade-text-shadow-sm truncate">
                    {localPlayer.name}
                  </span>
                  {localPlayer.downed ? (
                    <span className="px-1.5 py-0.5 bg-red-600 border border-white font-arcade text-[8px] text-white animate-arcade-blink">
                      CAIDO!
                    </span>
                  ) : localPlayer.combo >= 2 ? (
                    <span className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm tabular-nums">
                      {localPlayer.combo} HITS!
                    </span>
                  ) : (
                    <span className="font-arcade text-[8px] text-cyan-300 tabular-nums">
                      K.O.: {localPlayer.kills}
                    </span>
                  )}
                </div>

                {/* HP Bar */}
                <div className="relative w-full h-[16px] bg-[#16070a] pixel-bevel-bar overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-amber-300 transition-[width] duration-150"
                    style={{ width: `${displayHpPct}%` }}
                  />
                  <div
                    className={`absolute inset-y-0 left-0 ${hpFillClass}`}
                    style={{ width: `${hpPct}%` }}
                  />
                </div>

                {/* Compact Special / Super Bar */}
                <div className="flex items-center gap-2">
                  <div
                    className={`relative flex-1 h-[12px] bg-[#070b18] overflow-hidden pixel-bevel-bar ${
                      isSuperReady
                        ? '!border-yellow-300 animate-super-meter'
                        : isSp1Ready
                          ? '!border-cyan-300 animate-cyan-meter'
                          : ''
                    }`}
                  >
                    <div className="absolute left-1/2 top-0 bottom-0 w-[2px] bg-white z-10" />
                    <div
                      className={`h-full transition-[width] duration-75 ${
                        isSuperReady
                          ? 'pixel-bar-super'
                          : isSp1Ready
                            ? 'pixel-bar-sp1'
                            : 'pixel-bar-sp-charge'
                      }`}
                      style={{ width: `${meter}%` }}
                    />
                  </div>
                  <span
                    className={`font-arcade text-[8px] whitespace-nowrap tabular-nums ${
                      isSuperReady
                        ? 'text-yellow-300 animate-arcade-blink'
                        : isSp1Ready
                          ? 'text-cyan-300'
                          : 'text-slate-300'
                    }`}
                  >
                    {isSuperReady ? 'SUPER!' : isSp1Ready ? 'ESP 1' : `${meter}%`}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* COMPACT TEAMMATES STRIP (P2..P6) */}
          {teammates.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {teammates.map((ally) => {
                const allyPortrait =
                  ally.palette === 'p2'
                    ? assets.fighters[ally.fighterId].portraitAltUrl
                    : assets.fighters[ally.fighterId].portraitUrl;
                const allyHpPct = Math.max(
                  0,
                  Math.min(100, (ally.hp / Math.max(1, ally.maxHp)) * 100)
                );
                return (
                  <div
                    key={ally.slotId}
                    className={`flex items-center gap-1.5 px-1.5 py-1 bg-[#060d1e]/85 border-2 shadow-[2px_2px_0_#000] ${
                      ally.downed ? 'border-red-500' : 'border-emerald-400/80'
                    }`}
                  >
                    <div className="relative w-[28px] h-[28px] bg-[#101c3a] border border-slate-400 overflow-hidden shrink-0">
                      <img
                        src={allyPortrait}
                        alt={ally.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain object-bottom pixelated"
                      />
                    </div>
                    <div className="w-[74px] flex flex-col gap-0.5">
                      <div className="flex items-center justify-between font-arcade text-[7px] leading-none">
                        <span className="text-emerald-200">P{ally.slotId}</span>
                        {ally.downed ? (
                          <span className="text-red-400 animate-arcade-blink">
                            CAIDO!
                          </span>
                        ) : (
                          <span className="text-slate-200 truncate max-w-[46px]">
                            {ally.name}
                          </span>
                        )}
                      </div>
                      <div className="w-full h-[7px] bg-[#1a080c] border border-slate-600 overflow-hidden">
                        <div
                          className={`h-full ${
                            ally.downed
                              ? 'bg-red-500'
                              : allyHpPct < 30
                                ? 'bg-red-500'
                                : 'bg-emerald-400'
                          }`}
                          style={{
                            width: `${ally.downed ? Math.round(ally.reviveProgress * 100) : allyHpPct}%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* TOP-CENTER: TRECHO HEADER + DISCREET SQUAD COUNT + SUPER BANNER + TOASTS */}
        <div className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
          <div className="px-3.5 py-1.5 bg-[#061024]/90 border-[3px] border-cyan-400 shadow-[4px_4px_0_#000] flex items-center gap-2 max-w-full">
            <Snowflake size={14} className="text-cyan-300 shrink-0" />
            <span className="font-arcade text-[10px] text-amber-300 arcade-text-shadow-sm whitespace-nowrap">
              TRECHO {hud.sectionIndex + 1}/{hud.sectionTotal}:
            </span>
            <span className="font-arcade text-[10px] text-white arcade-text-shadow-sm truncate">
              {hud.sectionName}
            </span>
            {hud.waveLabel && (
              <span className="px-2 py-0.5 bg-[#12264a] border border-cyan-300 font-arcade text-[8px] text-cyan-200 whitespace-nowrap">
                {hud.waveLabel}
              </span>
            )}
          </div>

          {/* Discreet squad & stage metadata row below central stage badge */}
          <div className="flex items-center justify-center gap-1.5">
            <span className="px-2 py-0.5 bg-[#050814]/85 border-2 border-cyan-500/70 font-arcade text-[8px] text-cyan-200 tabular-nums">
              {hud.playerCount}/{hud.maxPlayers} JOGADORES · 16°C · ATO {hud.actNumber}
            </span>
            {hud.pingMs !== null && !hud.isHost && (
              <span
                className={`px-2 py-0.5 bg-[#050814]/90 border-2 font-arcade text-[8px] tabular-nums ${pingBadgeClass}`}
              >
                PING: {hud.pingMs}ms
              </span>
            )}
          </div>

          {/* COMPACT NON-BLOCKING SUPER BANNER (ZERO SCREEN FREEZE!) */}
          {hud.superBanner && (
            <div className="px-4 py-1 bg-[#2a1504]/95 border-[3px] border-yellow-300 shadow-[4px_4px_0_#000] font-arcade text-[11px] text-yellow-200 arcade-text-shadow-sm tracking-wider animate-pulse">
              {hud.superBanner}
            </div>
          )}

          {/* DROP-IN / EVENT TOAST */}
          {hud.toastText && (
            <div className="px-3.5 py-1 bg-[#08241d]/95 border-2 border-emerald-400 shadow-[3px_3px_0_#000] font-arcade text-[9.5px] text-emerald-200 arcade-text-shadow-sm">
              {hud.toastText}
            </div>
          )}

          {/* SOFT GROUP TETHER WARNING */}
          {hud.showWaitTeam && (
            <div className="px-3.5 py-1 bg-[#2a1504]/95 border-2 border-amber-400 shadow-[3px_3px_0_#000] font-arcade text-[10px] text-amber-200 animate-arcade-blink">
              AGUARDE A EQUIPE!
            </div>
          )}
        </div>

        {/* TOP-RIGHT (ALIGNED WITH LEFT PLAYER HUD, CLEAR OF TOP CORNER CONTROLS): GIANT COD.: 0000 */}
        <div className="flex items-start justify-end shrink-0">
          {hud.roomCode && (
            <button
              type="button"
              onClick={() => void handleCopyRoomLink()}
              title="Toque ou clique para copiar o link direto da sala"
              aria-label={`Código da sala ${hud.roomCode}. Clique para copiar link.`}
              className={`pointer-events-auto pixel-arcade-btn h-[78px] min-w-[292px] px-3.5 border-[3px] flex items-center justify-center cursor-pointer whitespace-nowrap shadow-[4px_4px_0_#000] ${
                copied
                  ? 'bg-[#22c55e] border-white text-black'
                  : 'bg-[#060d1e]/92 border-amber-400 hover:border-white'
              }`}
            >
              {copied ? (
                <div className="flex items-center justify-center gap-2.5">
                  <Check size={24} strokeWidth={3} className="text-black shrink-0" />
                  <PixelText
                    text="COPIADO!"
                    nativeSize={14}
                    scale={2}
                    colors={['#FFFFFF', '#FEF08A']}
                    outlineColor="#052e16"
                    shadowColor="#052e16"
                    shadowOffset={1}
                    align="center"
                  />
                </div>
              ) : (
                <div className="w-full h-full flex items-center justify-between gap-2.5">
                  <span className="self-start pt-1 font-arcade text-[9px] leading-none text-cyan-300 arcade-text-shadow-sm tracking-tight shrink-0">
                    COD.:
                  </span>
                  <div className="flex-1 flex items-center justify-center overflow-hidden">
                    <PixelText
                      text={hud.roomCode}
                      nativeSize={18}
                      scale={3}
                      letterSpacing={2}
                      colors={['#FFFFFF', '#FEF08A', '#FACC15']}
                      outlineColor="#040814"
                      shadowColor="#040814"
                      shadowOffset={2}
                      align="center"
                    />
                  </div>
                </div>
              )}
            </button>
          )}
        </div>
      </div>

      {/* ================= CENTER STAGE BANNERS & RIGHT-EDGE AVANCE ARROW ================= */}
      <div className="relative flex-1 flex items-center justify-center">
        {/* Stage Intro / Section Clear Banner */}
        {hud.bannerText && hud.phase !== 'CONTINUE' && (
          <div className="flex flex-col items-center text-center">
            <PixelText
              text={hud.bannerText}
              nativeSize={18}
              scale={3.6}
              italic={true}
              slantStep={2}
              colors={['#FFFFFF', '#67E8F9', '#FACC15']}
              outlineColor="#050914"
              shadowColor="#050914"
              shadowOffset={2}
              align="center"
            />
            {hud.bannerSub && (
              <div className="mt-2 px-4 py-1.5 bg-[#061022]/92 border-[3px] border-cyan-400 shadow-[4px_4px_0_#000] font-arcade text-[11px] text-amber-200 arcade-text-shadow-sm">
                {hud.bannerSub}
              </div>
            )}
          </div>
        )}

        {/* EDGE BLINKING AVANCE! / QUEBRE A JANELA! ARROW (LTR RIGHT OR RTL LEFT) */}
        {showRightArrow && (
          <div
            className={`absolute ${
              isRtl ? 'left-4' : 'right-4'
            } top-1/2 -translate-y-1/2 flex flex-col items-center gap-1 animate-arcade-blink`}
          >
            {goArrowUrl && (
              <img
                src={goArrowUrl}
                alt="AVANCE!"
                referrerPolicy="no-referrer"
                className={`w-[88px] h-auto object-contain pixelated drop-shadow-[4px_4px_0_#000] ${
                  isRtl ? 'scale-x-[-1]' : ''
                }`}
              />
            )}
            <span className="px-2.5 py-1 bg-[#081228]/95 border-2 border-yellow-300 font-arcade text-[9px] text-yellow-300 arcade-text-shadow-sm shadow-[3px_3px_0_#000] whitespace-nowrap">
              {hud.windowReady
                ? 'QUEBRE A JANELA!'
                : hud.showCatchUpArrow
                  ? isRtl
                    ? '◄ ALCANCE A EQUIPE!'
                    : 'ALCANCE A EQUIPE!'
                  : isRtl
                    ? '◄ AVANCE!'
                    : 'AVANCE!'}
            </span>
          </div>
        )}
      </div>

      {/* ================= SECTION 6 DUAL SUB-BOSS BAR PANEL (MOBILE-SAFE CENTER) ================= */}
      {hud.bossHud && hud.phase !== 'CONTINUE' && (
        <div className="relative z-10 flex justify-center mb-1.5 px-4">
          <div
            className={`w-[456px] max-w-[90%] bg-[#060c1d]/92 border-[3px] px-2.5 py-2 shadow-[4px_4px_0_#000] flex items-center gap-2.5 ${
              hud.bossHud.angolekFury
                ? 'border-red-500 shadow-[0_0_16px_rgba(239,68,68,0.55),4px_4px_0_#000]'
                : 'border-amber-400'
            }`}
          >
            {/* Angolek P2 Portrait */}
            <div
              className={`relative w-[50px] h-[50px] shrink-0 bg-[#140a14] border-2 overflow-hidden ${
                hud.bossHud.angolekFury ? 'border-yellow-300 animate-pulse' : 'border-white'
              }`}
            >
              <img
                src={assets.fighters.angolek.portraitAltUrl}
                alt="Angolek Clandestino"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain object-bottom pixelated"
              />
              {hud.bossHud.angolekFury && (
                <span className="absolute bottom-0 inset-x-0 bg-red-600 text-yellow-200 font-arcade text-[6px] text-center leading-tight">
                  FURIA
                </span>
              )}
            </div>

            {/* Angolek Clandestino + Kwid da Diretoria Bars */}
            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              {/* Sub-Boss Bar */}
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-arcade text-[8.5px] arcade-text-shadow-sm truncate ${
                      hud.bossHud.angolekFury
                        ? 'text-yellow-300 animate-arcade-blink'
                        : 'text-amber-200'
                    }`}
                  >
                    {hud.bossHud.angolekFury
                      ? 'ANGOLEK (MODO FURIA!)'
                      : 'ANGOLEK CLANDESTINO'}
                  </span>
                  <span className="font-arcade text-[7.5px] text-slate-200 tabular-nums shrink-0">
                    {hud.bossHud.angolekAlive
                      ? `${hud.bossHud.angolekHp}/${hud.bossHud.angolekMaxHp}`
                      : 'K.O.!'}
                  </span>
                </div>
                <div className="relative w-full h-[13px] bg-[#1a070b] pixel-bevel-bar overflow-hidden">
                  <div
                    className={`h-full transition-[width] duration-100 ${
                      hud.bossHud.angolekFury
                        ? 'bg-gradient-to-r from-red-600 via-orange-500 to-yellow-300'
                        : 'bg-gradient-to-r from-red-600 to-amber-400'
                    }`}
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          (hud.bossHud.angolekHp / Math.max(1, hud.bossHud.angolekMaxHp)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {/* Kwid Compact Bar */}
              <div className="flex items-center gap-2">
                <span className="font-arcade text-[7.5px] text-cyan-300 whitespace-nowrap shrink-0">
                  KWID DA DIRETORIA
                </span>
                <div className="relative flex-1 h-[9px] bg-[#0c1424] border border-slate-500 overflow-hidden">
                  <div
                    className={`h-full transition-[width] duration-100 ${
                      hud.bossHud.kwidDestroyed
                        ? 'bg-red-700'
                        : hud.bossHud.kwidStage >= 2
                          ? 'bg-orange-400'
                          : 'bg-sky-300'
                    }`}
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(
                          100,
                          (hud.bossHud.kwidHp / Math.max(1, hud.bossHud.kwidMaxHp)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
                <span
                  className={`font-arcade text-[7px] tabular-nums whitespace-nowrap shrink-0 ${
                    hud.bossHud.kwidDestroyed ? 'text-red-400' : 'text-slate-200'
                  }`}
                >
                  {hud.bossHud.kwidDestroyed
                    ? 'DESTRUIDO!'
                    : `${Math.round((hud.bossHud.kwidHp / Math.max(1, hud.bossHud.kwidMaxHp)) * 100)}%`}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SECTIONS 8-9 FINAL BOSS BAR PANEL (TECNICO DE CLIMATIZACAO) ================= */}
      {hud.finalBossHud && hud.phase !== 'CONTINUE' && (
        <div className="relative z-10 flex justify-center mb-1.5 px-4">
          <div
            className={`w-[480px] max-w-[92%] bg-[#050d1e]/94 border-[3px] px-2.5 py-2 shadow-[4px_4px_0_#000] flex items-center gap-2.5 ${
              hud.finalBossHud.bossPhase === 2
                ? 'border-cyan-300 shadow-[0_0_20px_rgba(56,189,248,0.65),4px_4px_0_#000]'
                : 'border-sky-400'
            }`}
          >
            {/* Técnico de Climatização Portrait */}
            <div
              className={`relative w-[50px] h-[50px] shrink-0 bg-[#07182c] border-2 overflow-hidden ${
                hud.finalBossHud.bossPhase === 2
                  ? 'border-cyan-200 animate-pulse'
                  : 'border-white'
              }`}
            >
              {assets.mission16.bossTecnicoPortraitUrl && (
                <img
                  src={assets.mission16.bossTecnicoPortraitUrl}
                  alt={hud.finalBossHud.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain object-bottom pixelated"
                />
              )}
              <span
                className={`absolute bottom-0 inset-x-0 font-arcade text-[6px] text-center leading-tight ${
                  hud.finalBossHud.bossPhase === 2
                    ? 'bg-cyan-400 text-black'
                    : 'bg-sky-700 text-white'
                }`}
              >
                {hud.finalBossHud.bossPhase === 2 ? 'FASE 2' : 'FASE 1'}
              </span>
            </div>

            {/* Final Boss Name & Glacial HP Bar */}
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-arcade text-[8.5px] arcade-text-shadow-sm truncate ${
                    hud.finalBossHud.bossPhase === 2
                      ? 'text-cyan-200 animate-arcade-blink'
                      : 'text-sky-200'
                  }`}
                >
                  {hud.finalBossHud.name}
                </span>
                <span className="font-arcade text-[8px] text-slate-100 tabular-nums shrink-0">
                  {hud.finalBossHud.alive
                    ? `${hud.finalBossHud.hp}/${hud.finalBossHud.maxHp}`
                    : 'K.O.!'}
                </span>
              </div>
              <div className="relative w-full h-[15px] bg-[#071324] pixel-bevel-bar overflow-hidden">
                <div
                  className={`h-full transition-[width] duration-100 ${
                    hud.finalBossHud.bossPhase === 2
                      ? 'bg-gradient-to-r from-blue-600 via-cyan-400 to-white'
                      : 'bg-gradient-to-r from-sky-700 via-sky-400 to-cyan-200'
                  }`}
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(
                        100,
                        (hud.finalBossHud.hp / Math.max(1, hud.finalBossHud.maxHp)) * 100
                      )
                    )}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between font-arcade text-[7px] text-cyan-300/90">
                <span>
                  {hud.finalBossHud.bossPhase === 2
                    ? 'MODO TURBO 16°C · PULE PARA ESCAPAR DO GELO!'
                    : 'CHEFE FINAL · PORTAL JAPONES'}
                </span>
                <span>16°C</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= BOTTOM COMPACT FOOTER HINTS ================= */}
      <div className="relative z-10 flex items-center justify-center gap-4 text-[9px] font-arcade text-slate-100 arcade-text-shadow-sm">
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
        <span aria-hidden="true">|</span>
        <span className="text-cyan-200">↑↑ OU CHUTE+PESADO: PULAR</span>
      </div>

      {/* ================= FULLSCREEN ARCADE CONTINUE? OVERLAY ================= */}
      {hud.phase === 'CONTINUE' && (
        <div className="pointer-events-auto absolute inset-0 z-40 bg-black/82 flex flex-col items-center justify-center gap-5 px-6">
          <PixelText
            text="CONTINUE?"
            nativeSize={18}
            scale={4.2}
            italic={true}
            slantStep={2}
            colors={['#FFFFFF', '#FEF08A', '#F97316', '#DC2626']}
            outlineColor="#050814"
            shadowColor="#050814"
            shadowOffset={3}
            align="center"
          />

          <div className="w-[140px] h-[140px] bg-[#080e20] border-4 border-amber-400 shadow-[8px_8px_0_#000] flex items-center justify-center">
            <PixelText
              text={String(Math.max(0, Math.ceil(hud.continueTimer)))}
              nativeSize={20}
              scale={4.5}
              colors={['#FFFFFF', '#FDE047', '#EF4444']}
              outlineColor="#050814"
              shadowColor="#050814"
              shadowOffset={2}
              align="center"
            />
          </div>

          <div className="font-arcade text-[11px] text-cyan-200 arcade-text-shadow-sm text-center">
            {hud.playerCount <= 1
              ? 'VOCE CAIU! CONTINUE INFINITO SEM PERDER O TRECHO!'
              : 'TODA A EQUIPE CAIU! CONTINUE INFINITO SEM PERDER O TRECHO!'}
          </div>

          <div className="flex items-center justify-center gap-4 flex-wrap">
            <button
              type="button"
              onClick={() => {
                sound.unlock();
                onContinue();
              }}
              className="pixel-arcade-btn bg-[#22c55e] hover:bg-[#4ade80] border-white text-black px-9 py-4 font-arcade text-[18px] cursor-pointer shadow-[6px_6px_0_#000] whitespace-nowrap"
            >
              ▶ CONTINUAR!
            </button>

            <button
              type="button"
              onClick={() => {
                sound.unlock();
                sound.menuBack();
                onExitToMenu();
              }}
              className="pixel-arcade-btn bg-[#240a10] border-red-400 text-red-200 hover:bg-red-500 hover:text-white px-7 py-4 font-arcade text-[14px] cursor-pointer shadow-[6px_6px_0_#000] whitespace-nowrap"
            >
              {hud.isHost ? 'ENCERRAR (PLACAR)' : 'MENU PRINCIPAL'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. MISSION 16°C — ACT 1 VICTORY / MVP & COMIC TITLES SCOREBOARD SCREEN
 * ========================================================================== */

interface Mission16Act1ResultScreenProps {
  result: Mission16Result;
  assets: GameAssets;
  isHost: boolean;
  onPlayAgain: () => void;
  onMainMenu: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const Mission16Act1ResultScreen: React.FC<
  Mission16Act1ResultScreenProps
> = ({
  result,
  assets,
  isHost,
  onPlayAgain,
  onMainMenu,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
  virtualInputRef,
}) => {
  const [cursor, setCursor] = useState(0);
  const virtualPrevRef = useRef<Record<string, boolean>>({});

  const isVictory = result.campaignVictory !== false;

  const mvp =
    result.players.find((p) => p.isMvp) ?? result.players[0] ?? null;

  const actions = isHost
    ? [
        { label: '▶ JOGAR NOVAMENTE', fn: onPlayAgain, primary: true },
        { label: 'MENU PRINCIPAL', fn: onMainMenu, primary: false },
      ]
    : [{ label: 'MENU PRINCIPAL', fn: onMainMenu, primary: true }];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (actions.length > 1) {
          sound.menuMove();
          setCursor((c) => (c - 1 + actions.length) % actions.length);
        }
      } else if (
        e.code === 'ArrowRight' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowDown' ||
        e.code === 'KeyS'
      ) {
        e.preventDefault();
        if (actions.length > 1) {
          sound.menuMove();
          setCursor((c) => (c + 1) % actions.length);
        }
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyG') {
        e.preventDefault();
        sound.unlock();
        sound.menuSelect();
        actions[Math.min(cursor, actions.length - 1)]?.fn();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        sound.unlock();
        sound.menuBack();
        onMainMenu();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (!virtualInputRef) return;
    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;
      sound.unlock();
      if (action === 'left' || action === 'up') {
        if (actions.length > 1) {
          sound.menuMove();
          setCursor((c) => (c - 1 + actions.length) % actions.length);
        }
      } else if (action === 'right' || action === 'down') {
        if (actions.length > 1) {
          sound.menuMove();
          setCursor((c) => (c + 1) % actions.length);
        }
      } else if (action === 'kick') {
        sound.menuBack();
        onMainMenu();
      } else if (action === 'punch' || action === 'special' || action === 'start') {
        sound.menuSelect();
        actions[Math.min(cursor, actions.length - 1)]?.fn();
      }
    };
    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  });

  const backdropUrl = isVictory
    ? assets.arenaUrls32.torii_noite
    : result.actNumber >= 3
      ? assets.arenaUrls32.torii_dia
      : result.actNumber === 2
        ? assets.arenaUrls32.kwid
        : assets.arenaUrls32.quinto;

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#040914] select-none">
      {/* Backdrop: Portal Japonês Noite (Grand Finale Victory) or Stage Reached */}
      <img
        src={backdropUrl}
        alt={isVictory ? 'Portal Japones Noite' : 'Missao 16C'}
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-35"
      />
      <div
        className="absolute inset-0"
        style={{
          background: isVictory
            ? 'linear-gradient(180deg, rgba(4,12,28,0.84) 0%, rgba(6,16,36,0.78) 55%, rgba(2,6,14,0.95) 100%)'
            : 'linear-gradient(180deg, rgba(22,6,10,0.88) 0%, rgba(12,8,20,0.84) 55%, rgba(4,5,12,0.96) 100%)',
        }}
      />

      <TopCornerControls
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />

      {/* TOP TITLE HEADER */}
      <div className="relative z-20 pt-4 px-[116px] flex flex-col items-center gap-1.5">
        <PixelText
          text={isVictory ? 'MISSAO 16°C CUMPRIDA!' : 'FIM DE EXPEDIENTE!'}
          nativeSize={18}
          scale={3.3}
          italic={true}
          slantStep={2}
          colors={
            isVictory
              ? ['#FFFFFF', '#FEF08A', '#38BDF8']
              : ['#FFFFFF', '#FCA5A5', '#EF4444']
          }
          outlineColor="#050914"
          shadowColor="#050914"
          shadowOffset={2}
          align="center"
        />
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <div
            className={`px-4 py-1 bg-[#071226]/90 border-2 font-arcade text-[9.5px] arcade-text-shadow-sm tabular-nums ${
              isVictory
                ? 'border-cyan-400 text-cyan-200'
                : 'border-red-400 text-amber-200'
            }`}
          >
            {isVictory
              ? 'AR-CONDICIONADO EM 22°C! · TECNICO DERROTADO'
              : `PAROU NO TRECHO ${result.reachedSectionNumber ?? 1}/9 (${
                  result.reachedSectionName ?? 'ESCRITORIO'
                })`}{' '}
            · TEMPO {formatSeconds(result.durationSec)} · {result.totalKills} INIMIGOS ·{' '}
            {result.continuesUsed} CONTINUES
          </div>
          {result.furyRouteBonus && (
            <div className="px-3 py-1 bg-[#3b0a0a] border-2 border-yellow-300 font-arcade text-[9px] text-yellow-200 arcade-text-shadow-sm animate-pulse">
              ★ ROTA FURIA! +{result.furyBonusPoints ?? 2000} PTS BONUS! ★
            </div>
          )}
        </div>
      </div>

      {/* MAIN SCOREBOARD CONTENT */}
      <div className="relative z-20 flex-1 px-8 py-3 pr-[116px] flex items-stretch gap-5 min-h-0">
        {/* LEFT: FUNCIONÁRIO DO MÊS (MVP) SHOWCASE */}
        {mvp && (
          <div className="w-[380px] shrink-0 pixel-arcade-panel !border-amber-400 bg-[#081228]/95 p-4 flex flex-col items-center justify-between shadow-[6px_6px_0_#000]">
            <div className="w-full flex items-center justify-center gap-2 border-b-2 border-amber-500/60 pb-2">
              <Trophy size={20} className="text-yellow-300 shrink-0" />
              <span className="font-arcade text-[11px] text-yellow-300 arcade-text-shadow-sm">
                FUNCIONARIO DO MES
              </span>
            </div>

            <div className="relative flex-1 flex items-center justify-center py-2">
              <img
                src={mvp.victoryUrl}
                alt={mvp.name}
                referrerPolicy="no-referrer"
                className="h-[195px] w-auto object-contain pixelated drop-shadow-[6px_6px_0_rgba(0,0,0,0.7)]"
              />
            </div>

            <div className="w-full flex flex-col items-center gap-1.5">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-amber-400 text-black font-arcade text-[9px] border border-white">
                  P{mvp.slotId}
                </span>
                <span className="font-arcade text-[15px] text-white arcade-text-shadow-sm">
                  {mvp.name}
                </span>
              </div>

              <span
                className="px-2.5 py-1 border-2 border-white font-arcade text-[9px] text-black shadow-[2px_2px_0_#000]"
                style={{ backgroundColor: mvp.comicBadgeColor }}
              >
                ★ {mvp.comicTitle} ★
              </span>

              <div className="w-full grid grid-cols-3 gap-1.5 mt-1 pt-2 border-t-2 border-slate-700 text-center">
                <div className="bg-[#050a18] border border-slate-600 py-1.5">
                  <div className="font-arcade text-[7px] text-slate-400">K.O.s</div>
                  <div className="font-arcade text-[12px] text-amber-300 tabular-nums">
                    {mvp.kills}
                  </div>
                </div>
                <div className="bg-[#050a18] border border-slate-600 py-1.5">
                  <div className="font-arcade text-[7px] text-slate-400">DANO</div>
                  <div className="font-arcade text-[12px] text-cyan-300 tabular-nums">
                    {mvp.damageDealt}
                  </div>
                </div>
                <div className="bg-[#050a18] border border-slate-600 py-1.5">
                  <div className="font-arcade text-[7px] text-slate-400">REVIVES</div>
                  <div className="font-arcade text-[12px] text-emerald-300 tabular-nums">
                    {mvp.revivesGiven}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* RIGHT: SQUAD CARDS + ATO 2 TEASER BANNER */}
        <div className="flex-1 flex flex-col justify-between gap-3 min-w-0">
          <div className="pixel-arcade-panel !border-cyan-400 bg-[#071124]/92 p-4 flex-1 flex flex-col gap-2.5 shadow-[6px_6px_0_#000] overflow-hidden">
            <div className="flex items-center justify-between border-b-2 border-slate-700 pb-2">
              <div className="flex items-center gap-2 font-arcade text-[11px] text-cyan-300">
                <Users size={16} />
                <span>PLACAR DA EQUIPE ({result.players.length}/6)</span>
              </div>
              {result.roomCode && (
                <span className="font-arcade text-[9px] text-amber-300">
                  SALA: {result.roomCode}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 flex-1 content-start">
              {result.players.map((p) => (
                <div
                  key={p.slotId}
                  className={`flex items-center gap-2.5 p-2 bg-[#040a18] border-2 shadow-[3px_3px_0_#000] ${
                    p.isMvp ? 'border-amber-400' : 'border-slate-600'
                  }`}
                >
                  <div className="relative w-[48px] h-[48px] shrink-0 bg-[#0d1936] border border-slate-400 overflow-hidden">
                    <img
                      src={p.portraitUrl}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain object-bottom pixelated"
                    />
                    <span className="absolute top-0 left-0 px-1 bg-[#0099FF] text-black font-arcade text-[7px]">
                      P{p.slotId}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-arcade text-[10px] text-white truncate">
                        {p.name}
                      </span>
                      {p.isMvp && (
                        <span className="px-1 bg-amber-400 text-black font-arcade text-[7px] shrink-0">
                          MVP
                        </span>
                      )}
                    </div>

                    <span
                      className="self-start px-1.5 py-0.5 font-arcade text-[7.5px] text-black truncate max-w-full"
                      style={{ backgroundColor: p.comicBadgeColor }}
                    >
                      {p.comicTitle}
                    </span>

                    <div className="font-arcade text-[7.5px] text-slate-300 tabular-nums flex items-center gap-2 flex-wrap">
                      <span>KO:{p.kills}</span>
                      <span>DMG:{p.damageDealt}</span>
                      {(p.kwidDamageDealt ?? 0) > 0 && (
                        <span className="text-orange-300">KWID:{p.kwidDamageDealt}</span>
                      )}
                      <span>REV:{p.revivesGiven}</span>
                      <span>CAF:{p.itemsPicked}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* GRAND FINALE CAMPAIGN RIBBON */}
          <div
            className={`px-5 py-3 border-[3px] shadow-[5px_5px_0_#000] flex items-center justify-center gap-3 text-center ${
              isVictory
                ? 'bg-[#0b2336] border-amber-400'
                : 'bg-[#220a10] border-red-400'
            }`}
          >
            {isVictory ? (
              <Trophy size={18} className="text-yellow-300 shrink-0" />
            ) : (
              <Snowflake size={18} className="text-cyan-300 shrink-0" />
            )}
            <span
              className={`font-arcade text-[11px] arcade-text-shadow-sm tracking-wide ${
                isVictory ? 'text-yellow-300' : 'text-red-200'
              }`}
            >
              {isVictory
                ? '★ CAMPANHA COMPLETA (9/9 TRECHOS) — ESCRITORIO EM 22°C! ★'
                : 'TENTE NOVAMENTE PARA DERROTAR O TECNICO DE CLIMATIZACAO!'}
            </span>
            {isVictory ? (
              <Trophy size={18} className="text-yellow-300 shrink-0" />
            ) : (
              <Snowflake size={18} className="text-cyan-300 shrink-0" />
            )}
          </div>
        </div>
      </div>

      {/* BOTTOM ACTION BUTTONS */}
      <div className="relative z-20 pb-4 px-8 flex items-center justify-center gap-5">
        {!isHost && (
          <div className="px-4 py-2.5 bg-[#071124] border-2 border-cyan-400 font-arcade text-[10px] text-cyan-200 animate-arcade-blink">
            AGUARDANDO HOST REINICIAR OU VOLTAR...
          </div>
        )}

        {actions.map((act, idx) => {
          const active = cursor === idx;
          return (
            <button
              key={act.label}
              type="button"
              onMouseEnter={() => {
                if (cursor !== idx) {
                  setCursor(idx);
                  sound.menuMove();
                }
              }}
              onClick={() => {
                sound.unlock();
                sound.menuSelect();
                act.fn();
              }}
              className={`pixel-arcade-btn px-7 py-3.5 font-arcade text-[14px] cursor-pointer whitespace-nowrap shadow-[5px_5px_0_#000] ${
                active
                  ? 'pixel-btn-active border-white text-black'
                  : 'bg-[#0b1328] border-slate-400 text-white hover:border-amber-300'
              }`}
            >
              {act.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

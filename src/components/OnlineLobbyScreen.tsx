import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Gamepad2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {
  NetworkManager,
  NetworkStatus,
  sanitizeRoomCode,
} from '../game/networkManager';
import { sound } from '../game/sound';
import {
  GameAssets,
  GraphicMode,
  OnlineRole,
  OnlineSubMode,
  VirtualUiInputHandler,
} from '../game/types';

interface OnlineLobbyScreenProps {
  assets: GameAssets;
  graphicMode: GraphicMode;
  net: NetworkManager;
  initialJoinCode?: string | null;
  onConnected: (role: OnlineRole, subMode: OnlineSubMode) => void;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

type LobbyTab = 'CREATE' | 'JOIN';

export const OnlineLobbyScreen: React.FC<OnlineLobbyScreenProps> = ({
  assets,
  graphicMode,
  net,
  initialJoinCode,
  onConnected,
  onBack,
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

  const [tab, setTab] = useState<LobbyTab>(hasAutoInvite ? 'JOIN' : 'CREATE');
  const [subMode, setSubMode] = useState<OnlineSubMode>('PVP');
  const [joinCode, setJoinCode] = useState<string>(initialCleanCode);
  const [status, setStatus] = useState<NetworkStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const inputElRef = useRef<HTMLInputElement | null>(null);
  const connectedForwardedRef = useRef(false);
  const subModeRef = useRef<OnlineSubMode>(subMode);
  const virtualPrevRef = useRef<Record<string, boolean>>({});
  const guestWaitTimerRef = useRef<number | null>(null);

  subModeRef.current = subMode;

  const is16Bit = graphicMode === '16bit';
  const backdropUrl = is16Bit
    ? assets.arenaUrls16.escritorio
    : assets.arenaUrls32.escritorio;

  const startHostRoom = useCallback(
    (targetMode: OnlineSubMode) => {
      connectedForwardedRef.current = false;
      setCopied(false);
      setErrorMsg(null);
      net.createRoom(targetMode);
      setRoomCode(net.roomCode);
    },
    [net]
  );

  const startJoinRoom = useCallback(
    (raw: string) => {
      const clean = sanitizeRoomCode(raw);
      setJoinCode(clean);
      if (clean.length !== 4) {
        sound.selectLocked();
        setErrorMsg('DIGITE OS 4 CARACTERES DO CODIGO DA SALA!');
        setStatus('error');
        return;
      }
      connectedForwardedRef.current = false;
      setErrorMsg(null);
      net.joinRoom(clean);
    },
    [net]
  );

  // Subscribe to NetworkManager events
  useEffect(() => {
    const offStatus = net.onStatus((nextStatus, err) => {
      setStatus(nextStatus);
      setErrorMsg(err);
      setRoomCode(net.roomCode);

      if (nextStatus === 'connected' && !connectedForwardedRef.current) {
        if (net.role === 'host') {
          connectedForwardedRef.current = true;
          sound.selectConfirm();
          onConnected('host', subModeRef.current);
        } else if (net.role === 'guest') {
          // Wait briefly for room_info packet from Host so Guest gets exact sub-mode
          if (guestWaitTimerRef.current !== null) {
            window.clearTimeout(guestWaitTimerRef.current);
          }
          guestWaitTimerRef.current = window.setTimeout(() => {
            if (!connectedForwardedRef.current && net.isConnected()) {
              connectedForwardedRef.current = true;
              sound.selectConfirm();
              onConnected('guest', net.subMode);
            }
          }, 420);
        }
      }
    });

    const offPacket = net.onPacket((pkt) => {
      if (
        pkt.type === 'room_info' &&
        net.role === 'guest' &&
        !connectedForwardedRef.current
      ) {
        if (guestWaitTimerRef.current !== null) {
          window.clearTimeout(guestWaitTimerRef.current);
          guestWaitTimerRef.current = null;
        }
        connectedForwardedRef.current = true;
        sound.selectConfirm();
        onConnected('guest', pkt.mode);
      }
    });

    return () => {
      offStatus();
      offPacket();
      if (guestWaitTimerRef.current !== null) {
        window.clearTimeout(guestWaitTimerRef.current);
        guestWaitTimerRef.current = null;
      }
    };
  }, [net, onConnected]);

  // Auto-create room on CREATE tab or auto-connect when opened via ?sala=XXXX
  useEffect(() => {
    if (hasAutoInvite) {
      startJoinRoom(initialCleanCode);
    } else {
      startHostRoom('PVP');
    }
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchTab = (nextTab: LobbyTab) => {
    if (tab === nextTab) return;
    sound.unlock();
    sound.menuMove();
    setTab(nextTab);
    setErrorMsg(null);
    if (nextTab === 'CREATE') {
      startHostRoom(subMode);
    } else {
      net.disconnect();
      setStatus('idle');
      window.setTimeout(() => inputElRef.current?.focus(), 60);
    }
  };

  const handleSubModeChange = (nextMode: OnlineSubMode) => {
    sound.unlock();
    sound.menuMove();
    setSubMode(nextMode);
    net.setSubMode(nextMode);
  };

  const handleCopyInviteLink = async () => {
    if (!roomCode) return;
    sound.unlock();
    sound.menuSelect();
    const url = `${window.location.origin}/?sala=${roomCode}`;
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

  const handleRetry = () => {
    sound.unlock();
    sound.menuSelect();
    if (tab === 'CREATE') {
      startHostRoom(subMode);
    } else {
      startJoinRoom(joinCode);
    }
  };

  const handleBack = useCallback(() => {
    sound.unlock();
    sound.menuBack();
    net.disconnect();
    onBack();
  }, [net, onBack]);

  // Keyboard Escape back (unless typing inside input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBack]);

  // Portrait DuckStation controller support on Online Lobby
  useEffect(() => {
    if (!virtualInputRef) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'left') {
        if (tab === 'JOIN') handleSwitchTab('CREATE');
        else if (subMode !== 'PVP') handleSubModeChange('PVP');
      } else if (action === 'right') {
        if (tab === 'CREATE' && subMode === 'PVP') handleSubModeChange('BONUS_2P');
        else if (tab === 'CREATE') handleSwitchTab('JOIN');
      } else if (action === 'kick' || action === 'select') {
        handleBack();
      } else if (action === 'punch' || action === 'start') {
        if (status === 'error') {
          handleRetry();
        } else if (tab === 'CREATE' && roomCode) {
          void handleCopyInviteLink();
        } else if (tab === 'JOIN' && joinCode.length === 4) {
          startJoinRoom(joinCode);
        }
      }
    };

    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  });

  const invitePreview = roomCode
    ? `${window.location.origin}/?sala=${roomCode}`
    : '';

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col bg-[#04060d] select-none">
      {/* Equalized Office Arena Backdrop */}
      <img
        src={backdropUrl}
        alt="Lobby Online Escritório"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(3,6,16,0.82) 0%, rgba(4,8,20,0.78) 50%, rgba(2,4,12,0.92) 100%)',
        }}
      />
      {/* Subtle CRT Scanlines */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 ${
          is16Bit ? 'crt-scanlines-16bit' : 'crt-scanlines-32bit'
        }`}
      />

      {/* TOP UTILITY BAR (52px) — Large touch-friendly 32-bit arcade buttons */}
      <div className="relative z-40 h-[52px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-3 flex items-center justify-between">
        <button
          type="button"
          onClick={handleBack}
          className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-white hover:border-amber-300 hover:text-amber-300 font-arcade text-[11px] cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft size={18} />
          <span>VOLTAR</span>
        </button>

        <div className="flex items-center gap-2.5 font-arcade text-[11px] tracking-wider text-sky-300 arcade-text-shadow-sm">
          <Wifi size={16} className="text-emerald-400" />
          <span>LOBBY ONLINE · P2P DIRETO</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
            className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black font-arcade text-[10px] cursor-pointer whitespace-nowrap"
          >
            {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            <span>{isFullscreen ? 'SAIR' : 'TELA CHEIA'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuMove();
              onToggleTouchControls();
            }}
            title={
              touchControlsEnabled
                ? 'Ocultar Controles Virtuais'
                : 'Mostrar Controles Virtuais'
            }
            className={`flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn cursor-pointer ${
              touchControlsEnabled
                ? 'bg-[#0b2748] border-sky-400 text-sky-300'
                : 'bg-[#0d162c] border-[#64748b] text-slate-200 hover:border-amber-300 hover:text-amber-300'
            }`}
          >
            <Gamepad2 size={20} />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Ativar Som' : 'Silenciar'}
            className="flex items-center justify-center w-[44px] h-[42px] pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-slate-100 hover:border-amber-300 hover:text-amber-300 cursor-pointer"
          >
            {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
        </div>
      </div>

      {/* MAIN LOBBY CONTENT */}
      <div className="relative z-30 flex-1 flex flex-col items-center justify-center px-6 py-4">
        <div className="w-[840px] pixel-arcade-panel p-6 flex flex-col gap-5">
          {/* Header Title */}
          <div className="text-center border-b-4 border-slate-700 pb-3.5">
            <h1 className="font-arcade text-2xl text-amber-300 arcade-text-shadow tracking-wider">
              PVP ONLINE (2 TELAS)
            </h1>
            <p className="font-arcade text-[9px] text-sky-300 arcade-text-shadow-sm mt-2">
              CELULAR VS CELULAR · PC VS CELULAR · ZERO CADASTRO
            </p>
          </div>

          {/* TWO BIG ROLE TABS */}
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => handleSwitchTab('CREATE')}
              className={`pixel-arcade-btn py-4 px-4 font-arcade text-[13px] cursor-pointer whitespace-nowrap ${
                tab === 'CREATE'
                  ? 'pixel-bar-sp1 border-white text-black'
                  : 'bg-[#0d1428] border-slate-500 text-slate-200 hover:border-sky-300'
              }`}
            >
              {tab === 'CREATE' ? '▶ ' : ''}CRIAR SALA (1P HOST)
            </button>

            <button
              type="button"
              onClick={() => handleSwitchTab('JOIN')}
              className={`pixel-arcade-btn py-4 px-4 font-arcade text-[13px] cursor-pointer whitespace-nowrap ${
                tab === 'JOIN'
                  ? 'pixel-btn-active border-white text-black'
                  : 'bg-[#0d1428] border-slate-500 text-slate-200 hover:border-amber-300'
              }`}
            >
              {tab === 'JOIN' ? '▶ ' : ''}ENTRAR NA SALA (2P)
            </button>
          </div>

          {/* ERROR / TIMEOUT PANEL */}
          {status === 'error' && errorMsg ? (
            <div className="bg-[#2a080c] border-4 border-red-500 p-5 shadow-[5px_5px_0_#000] flex flex-col items-center text-center gap-4">
              <div className="font-arcade text-[13px] text-red-300 arcade-text-shadow-sm leading-relaxed max-w-[700px]">
                {errorMsg}
              </div>
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="pixel-arcade-btn pixel-btn-active border-white text-black px-6 h-[48px] font-arcade text-[12px] flex items-center gap-2.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw size={16} />
                  <span>TENTAR NOVAMENTE</span>
                </button>
                <button
                  type="button"
                  onClick={handleBack}
                  className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-white hover:border-amber-300 px-6 h-[48px] font-arcade text-[12px] cursor-pointer whitespace-nowrap"
                >
                  VOLTAR
                </button>
              </div>
            </div>
          ) : tab === 'CREATE' ? (
            /* ================= TAB 1: CRIAR SALA (1P HOST) ================= */
            <div className="flex flex-col items-center gap-4">
              {/* Sub-mode Toggle: [ LUTA PVP ] vs [ CO-OP KWID ] */}
              <div className="flex items-center gap-3">
                <span className="font-arcade text-[10px] text-slate-300 arcade-text-shadow-sm">
                  MODO DA SALA:
                </span>
                <button
                  type="button"
                  onClick={() => handleSubModeChange('PVP')}
                  className={`pixel-arcade-btn px-4 h-[40px] font-arcade text-[11px] cursor-pointer whitespace-nowrap ${
                    subMode === 'PVP'
                      ? 'pixel-btn-active border-white text-black'
                      : 'bg-[#0d162c] border-slate-500 text-slate-300 hover:border-amber-300'
                  }`}
                >
                  [ LUTA PVP ]
                </button>
                <button
                  type="button"
                  onClick={() => handleSubModeChange('BONUS_2P')}
                  className={`pixel-arcade-btn px-4 h-[40px] font-arcade text-[11px] cursor-pointer whitespace-nowrap ${
                    subMode === 'BONUS_2P'
                      ? 'pixel-btn-active border-white text-black'
                      : 'bg-[#0d162c] border-slate-500 text-slate-300 hover:border-amber-300'
                  }`}
                >
                  [ CO-OP KWID ]
                </button>
              </div>

              {/* GIANT 4-CHARACTER ROOM CODE BOX */}
              <div className="w-full bg-[#050814] border-4 border-sky-400 py-5 px-6 shadow-[6px_6px_0_#000] flex flex-col items-center gap-3">
                <span className="font-arcade text-[10px] text-sky-300 tracking-widest arcade-text-shadow-sm">
                  CODIGO DA SALA
                </span>

                <div
                  className="font-arcade text-[58px] leading-none text-amber-300 tracking-[0.28em] pl-[0.28em] select-text"
                  style={{
                    textShadow:
                      '5px 5px 0 #7f1d1d, 9px 9px 0 #000, -2px -2px 0 #000',
                  }}
                >
                  {roomCode || '....'}
                </div>

                {/* Big COPY LINK button */}
                <div className="mt-1 flex items-center gap-3">
                  <button
                    type="button"
                    disabled={!roomCode || status === 'creating'}
                    onClick={() => void handleCopyInviteLink()}
                    className={`pixel-arcade-btn px-6 h-[48px] font-arcade text-[12px] flex items-center gap-2.5 cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      copied
                        ? 'bg-[#22c55e] border-white text-black'
                        : 'pixel-btn-active border-white text-black'
                    }`}
                  >
                    {copied ? <Check size={18} /> : <Copy size={18} />}
                    <span>{copied ? 'LINK COPIADO!' : 'COPIAR LINK'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => startHostRoom(subMode)}
                    title="Gerar Novo Código"
                    className="pixel-arcade-btn bg-[#0d162c] border-slate-500 text-slate-200 hover:border-sky-300 px-4 h-[48px] font-arcade text-[10px] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw size={15} />
                    <span>NOVO CODIGO</span>
                  </button>
                </div>

                {invitePreview && (
                  <div className="font-arcade text-[8px] text-slate-400 truncate max-w-full mt-1">
                    {invitePreview}
                  </div>
                )}
              </div>

              {/* Animated Waiting Status + Hotspot Tip */}
              <div className="flex flex-col items-center gap-2 text-center">
                <div className="font-arcade text-[12px] text-yellow-300 arcade-text-shadow-sm animate-arcade-blink">
                  {status === 'creating'
                    ? 'ABRINDO SALA P2P...'
                    : 'AGUARDANDO DESAFIANTE (2P)...'}
                </div>
                <div className="font-arcade text-[8px] text-cyan-300 arcade-text-shadow-sm">
                  DICA: USE O HOTSPOT DO CELULAR PARA LATENCIA ZERO
                </div>
              </div>
            </div>
          ) : (
            /* ================= TAB 2: ENTRAR NA SALA (2P GUEST) ================= */
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sound.unlock();
                sound.menuSelect();
                startJoinRoom(joinCode);
              }}
              className="flex flex-col items-center gap-5 py-3"
            >
              <div className="font-arcade text-[11px] text-amber-200 arcade-text-shadow-sm text-center">
                DIGITE O CODIGO DE 4 LETRAS/NUMEROS DO HOST (1P)
              </div>

              <input
                ref={inputElRef}
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(sanitizeRoomCode(e.target.value))}
                placeholder="K7P2"
                maxLength={4}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                disabled={status === 'connecting'}
                aria-label="Código da Sala"
                style={{ fontSize: '54px', touchAction: 'manipulation' }}
                className="w-[360px] h-[88px] bg-[#050814] border-4 border-amber-400 text-center font-arcade text-white tracking-[0.26em] pl-[0.26em] uppercase shadow-[6px_6px_0_#000] outline-none focus:border-sky-300 placeholder:text-slate-700 select-text"
              />

              <button
                type="submit"
                disabled={status === 'connecting' || joinCode.length < 4}
                className="pixel-arcade-btn pixel-btn-active border-white text-black px-10 h-[56px] font-arcade text-[15px] cursor-pointer whitespace-nowrap disabled:opacity-45"
              >
                {status === 'connecting'
                  ? `CONECTANDO (${joinCode})...`
                  : 'CONECTAR'}
              </button>

              {status === 'connecting' ? (
                <div className="font-arcade text-[11px] text-sky-300 animate-arcade-blink arcade-text-shadow-sm">
                  ESTABELECENDO TUNEL WEBRTC P2P...
                </div>
              ) : (
                <div className="font-arcade text-[8px] text-slate-300 arcade-text-shadow-sm">
                  DICA: SE RECEBEU O LINK NO WHATSAPP, ELE CONECTA SOZINHO!
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

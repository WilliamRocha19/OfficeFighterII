import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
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
  FfaNetworkManager,
  FfaNetworkStatus,
  sanitizeRoomCode,
} from '../game/networkManager';
import { sound } from '../game/sound';
import {
  CPU_DIFFICULTY_LABELS,
  CpuDifficulty,
  FFA_KO_TARGET,
  GameAssets,
  OnlineRole,
  VirtualUiInputHandler,
} from '../game/types';
import { PixelText } from './PixelText';

interface FfaScreenChromeProps {
  assets: GameAssets;
  onBack: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
}

const FfaTopBar: React.FC<FfaScreenChromeProps> = ({
  onBack,
  isFullscreen,
  onToggleFullscreen,
  isMuted,
  onToggleMute,
  touchControlsEnabled,
  onToggleTouchControls,
}) => (
  <div className="relative z-30 h-[52px] shrink-0 bg-[#070b18] border-b-2 border-slate-700 px-3 flex items-center justify-between">
    <button
      type="button"
      onClick={() => {
        sound.unlock();
        sound.menuBack();
        onBack();
      }}
      className="flex items-center gap-2 h-[42px] px-4 pixel-arcade-btn bg-[#0d162c] border-[#64748b] text-white hover:border-amber-300 hover:text-amber-300 font-arcade text-[11px] cursor-pointer whitespace-nowrap"
    >
      <ArrowLeft size={18} />
      <span>VOLTAR</span>
    </button>

    <div className="font-arcade text-[10px] tracking-wider text-amber-300 arcade-text-shadow-sm">
      MODO ARENA 2.5D
    </div>

    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          sound.unlock();
          onToggleFullscreen();
        }}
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
);

interface FfaSetupScreenProps extends FfaScreenChromeProps {
  playerCount: number;
  cpuDifficulty: CpuDifficulty;
  onChangePlayerCount: (count: number) => void;
  onConfirm: () => void;
  isOverlayOpen: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

export const FfaSetupScreen: React.FC<FfaSetupScreenProps> = ({
  assets,
  playerCount,
  cpuDifficulty,
  onChangePlayerCount,
  onConfirm,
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
  const virtualPrevRef = useRef<Record<string, boolean>>({});
  const cpuDiffLabel = CPU_DIFFICULTY_LABELS[cpuDifficulty];

  const stepCount = (delta: -1 | 1) => {
    const next = Math.max(3, Math.min(8, playerCount + delta));
    if (next !== playerCount) {
      sound.unlock();
      sound.menuMove();
      onChangePlayerCount(next);
    }
  };

  useEffect(() => {
    if (!virtualInputRef || isOverlayOpen) return;

    virtualInputRef.current = (action, pressed) => {
      const prev = Boolean(virtualPrevRef.current[action]);
      virtualPrevRef.current[action] = pressed;
      if (!pressed || prev) return;

      sound.unlock();
      if (action === 'up' || action === 'right') {
        stepCount(1);
      } else if (action === 'down' || action === 'left') {
        stepCount(-1);
      } else if (action === 'kick') {
        sound.menuBack();
        onBack();
      } else if (
        action === 'punch' ||
        action === 'heavy' ||
        action === 'special' ||
        action === 'start'
      ) {
        sound.menuSelect();
        onConfirm();
      }
    };

    return () => {
      virtualInputRef.current = null;
    };
  });

  useEffect(() => {
    if (isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (e.code === 'Escape' || e.code === 'KeyH') {
        sound.unlock();
        sound.menuBack();
        onBack();
      } else if (
        e.code === 'ArrowUp' ||
        e.code === 'KeyW' ||
        e.code === 'ArrowRight' ||
        e.code === 'KeyD'
      ) {
        stepCount(1);
      } else if (
        e.code === 'ArrowDown' ||
        e.code === 'KeyS' ||
        e.code === 'ArrowLeft' ||
        e.code === 'KeyA'
      ) {
        stepCount(-1);
      } else if (
        e.code === 'Enter' ||
        e.code === 'Space' ||
        e.code === 'KeyG'
      ) {
        sound.unlock();
        sound.menuSelect();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#050814] select-none">
      <img
        src={assets.arenaUrls32.escritorio}
        alt="Arena"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-30"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(4,7,18,0.8) 0%, rgba(5,9,22,0.72) 50%, rgba(2,4,12,0.92) 100%)',
        }}
      />

      <FfaTopBar
        assets={assets}
        onBack={onBack}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
      />

      {/* CENTER SETUP WORKSPACE — Large portrait-friendly touch targets */}
      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-8 gap-6">
        <PixelText
          text="FREE-FOR-ALL"
          nativeSize={18}
          scale={4}
          italic={true}
          slantStep={2}
          colors={['#FFFFFF', '#FFE838', '#FF7700', '#CC1100']}
          outlineColor="#080C18"
          shadowColor="#080C18"
          shadowOffset={2}
          align="center"
        />

        <div className="pixel-arcade-panel !border-amber-400 bg-[#090d1c]/95 w-[680px] max-w-[94%] px-8 py-6 flex flex-col items-center gap-5 shadow-[8px_8px_0_#000]">
          <div className="font-arcade text-[18px] text-sky-300 arcade-text-shadow-sm tracking-wider">
            JOGADORES
          </div>

          <div className="flex items-center justify-center gap-7">
            <button
              type="button"
              onClick={() => stepCount(-1)}
              disabled={playerCount <= 3}
              aria-label="Diminuir Jogadores"
              className="pixel-arcade-btn w-[92px] h-[88px] flex flex-col items-center justify-center gap-1 bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
            >
              <ChevronDown size={36} strokeWidth={3} />
              <span className="font-arcade text-[10px]">MENOS</span>
            </button>

            <div className="w-[152px] h-[112px] bg-[#040712] border-4 border-white shadow-[6px_6px_0_#000] flex items-center justify-center">
              <PixelText
                text={String(playerCount)}
                nativeSize={18}
                scale={4}
                colors={['#FFFFFF', '#FEF08A', '#F59E0B']}
                outlineColor="#080C18"
                shadowColor="#080C18"
                shadowOffset={2}
                align="center"
              />
            </div>

            <button
              type="button"
              onClick={() => stepCount(1)}
              disabled={playerCount >= 8}
              aria-label="Aumentar Jogadores"
              className="pixel-arcade-btn w-[92px] h-[88px] flex flex-col items-center justify-center gap-1 bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp size={36} strokeWidth={3} />
              <span className="font-arcade text-[10px]">MAIS</span>
            </button>
          </div>

          <div className="font-arcade text-[12px] text-slate-200 arcade-text-shadow-sm text-center tabular-nums">
            1 HUMANO + {playerCount - 1} CPUs ({cpuDiffLabel}) · META:{' '}
            {FFA_KO_TARGET} K.O.s
          </div>
        </div>

        <div className="flex items-center justify-center gap-5">
          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuSelect();
              onConfirm();
            }}
            className="pixel-arcade-btn pixel-btn-active border-white text-black px-9 py-4 font-arcade text-[17px] cursor-pointer whitespace-nowrap"
          >
            ▶ ESCOLHER LUTADOR
          </button>

          <button
            type="button"
            onClick={() => {
              sound.unlock();
              sound.menuBack();
              onBack();
            }}
            className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-white hover:border-amber-300 hover:text-amber-300 px-7 py-4 font-arcade text-[15px] cursor-pointer whitespace-nowrap"
          >
            VOLTAR
          </button>
        </div>
      </div>

      {/* FOOTER HINT */}
      <div className="relative z-20 pb-3.5 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#090d1c] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm flex items-center justify-center gap-4">
          <span>SETAS / ▲▼: QTD (3 A 8)</span>
          <span className="text-slate-500">|</span>
          <span>ENTER / G: AVANCAR</span>
          <span className="text-slate-500">|</span>
          <span>SHIFT: CONTROLES</span>
        </div>
      </div>
    </div>
  );
};

interface FfaOnlineLobbyScreenProps extends FfaScreenChromeProps {
  ffaNet: FfaNetworkManager;
  cpuDifficulty: CpuDifficulty;
  initialJoinCode?: string | null;
  onEnterSelect: (
    role: OnlineRole,
    totalPlayers: number,
    humanSlots: number[],
    mySlotId: number
  ) => void;
  isOverlayOpen: boolean;
  virtualInputRef?: React.MutableRefObject<VirtualUiInputHandler | null>;
}

type FfaLobbyTab = 'CRIAR' | 'INGRESSAR';

export const FfaOnlineLobbyScreen: React.FC<FfaOnlineLobbyScreenProps> = ({
  assets,
  ffaNet,
  cpuDifficulty,
  initialJoinCode,
  onEnterSelect,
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

  const [tab, setTab] = useState<FfaLobbyTab>(hasAutoInvite ? 'INGRESSAR' : 'CRIAR');
  const [totalPlayers, setTotalPlayers] = useState<number>(6);
  const [joinCode, setJoinCode] = useState<string>(initialCleanCode);
  const [status, setStatus] = useState<FfaNetworkStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [humanSlots, setHumanSlots] = useState<number[]>([1]);
  const [mySlotId, setMySlotId] = useState<number>(1);
  const [hostCpuDiff, setHostCpuDiff] = useState<CpuDifficulty>(cpuDifficulty);
  const [copied, setCopied] = useState(false);

  const inputElRef = useRef<HTMLInputElement | null>(null);
  const enteredSelectRef = useRef(false);
  const virtualPrevRef = useRef<Record<string, boolean>>({});
  const totalPlayersRef = useRef(totalPlayers);
  totalPlayersRef.current = totalPlayers;

  const startHostRoom = useCallback(
    (slotsCount: number) => {
      enteredSelectRef.current = false;
      setCopied(false);
      setErrorMsg(null);
      setHumanSlots([1]);
      setMySlotId(1);
      ffaNet.createRoom(slotsCount, cpuDifficulty);
      setRoomCode(ffaNet.roomCode);
    },
    [cpuDifficulty, ffaNet]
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
      enteredSelectRef.current = false;
      setErrorMsg(null);
      ffaNet.joinRoom(clean);
    },
    [ffaNet]
  );

  // Subscribe to FfaNetworkManager updates
  useEffect(() => {
    const offStatus = ffaNet.onStatus((nextStatus, err) => {
      setStatus(nextStatus);
      setErrorMsg(err);
      setRoomCode(ffaNet.roomCode);
    });

    const offLobby = ffaNet.onLobbyChange((info) => {
      setRoomCode(info.roomCode);
      setMySlotId(info.mySlotId);
      setTotalPlayers(info.totalPlayers);
      setHumanSlots(info.humanSlots);
      setHostCpuDiff(info.cpuDifficulty);
    });

    const offPacket = ffaNet.onPacket((pkt) => {
      if (
        pkt.type === 'ffa_go_select' &&
        ffaNet.role === 'guest' &&
        !enteredSelectRef.current
      ) {
        enteredSelectRef.current = true;
        sound.selectConfirm();
        onEnterSelect(
          'guest',
          pkt.totalPlayers,
          pkt.humanSlots,
          ffaNet.mySlotId
        );
      }
    });

    return () => {
      offStatus();
      offLobby();
      offPacket();
    };
  }, [ffaNet, onEnterSelect]);

  // Auto-open Host room or auto-connect via ?ffa=XXXX
  useEffect(() => {
    if (hasAutoInvite) {
      startJoinRoom(initialCleanCode);
    } else {
      startHostRoom(6);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSwitchTab = (nextTab: FfaLobbyTab) => {
    if (tab === nextTab) return;
    sound.unlock();
    sound.menuMove();
    setTab(nextTab);
    setErrorMsg(null);
    if (nextTab === 'CRIAR') {
      startHostRoom(totalPlayersRef.current);
    } else {
      ffaNet.disconnect();
      setStatus('idle');
      setHumanSlots([1]);
      window.setTimeout(() => inputElRef.current?.focus(), 60);
    }
  };

  const stepSlots = (delta: -1 | 1) => {
    const minAllowed = Math.max(3, humanSlots.length);
    const next = Math.max(minAllowed, Math.min(8, totalPlayers + delta));
    if (next !== totalPlayers) {
      sound.unlock();
      sound.menuMove();
      setTotalPlayers(next);
      if (ffaNet.role === 'host') {
        ffaNet.setHostConfig(next, cpuDifficulty);
      }
    }
  };

  const handleCopyInviteLink = async () => {
    if (!roomCode) return;
    sound.unlock();
    sound.menuSelect();
    const url = `${window.location.origin}/?ffa=${roomCode}`;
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

  const handleHostCloseAndStart = () => {
    if (enteredSelectRef.current) return;
    enteredSelectRef.current = true;
    sound.unlock();
    sound.selectConfirm();
    ffaNet.lockRoomAndGoSelect();
    onEnterSelect('host', ffaNet.totalPlayers, ffaNet.humanSlots, 1);
  };

  const handleBack = useCallback(() => {
    sound.unlock();
    sound.menuBack();
    ffaNet.disconnect();
    onBack();
  }, [ffaNet, onBack]);

  const handleRetry = () => {
    sound.unlock();
    sound.menuSelect();
    if (tab === 'CRIAR') {
      startHostRoom(totalPlayers);
    } else {
      startJoinRoom(joinCode);
    }
  };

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
      } else if (action === 'up' && tab === 'CRIAR') {
        stepSlots(1);
      } else if (action === 'down' && tab === 'CRIAR') {
        stepSlots(-1);
      } else if (action === 'left' && tab === 'INGRESSAR' && status === 'idle') {
        handleSwitchTab('CRIAR');
      } else if (action === 'right' && tab === 'CRIAR') {
        handleSwitchTab('INGRESSAR');
      } else if (action === 'punch' || action === 'start') {
        if (status === 'error') {
          handleRetry();
        } else if (tab === 'CRIAR' && status === 'open') {
          handleHostCloseAndStart();
        } else if (tab === 'INGRESSAR' && status !== 'connected' && joinCode.length === 4) {
          startJoinRoom(joinCode);
        }
      }
    };

    return () => {
      if (virtualInputRef) virtualInputRef.current = null;
    };
  });

  const cpuCount = Math.max(0, totalPlayers - humanSlots.length);
  const diffLabel = CPU_DIFFICULTY_LABELS[tab === 'CRIAR' ? cpuDifficulty : hostCpuDiff];

  return (
    <div className="relative w-[1280px] h-[720px] overflow-hidden flex flex-col justify-between bg-[#050814] select-none">
      <img
        src={assets.arenaUrls32.escritorio}
        alt="Arena Free-For-All Online"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover pixelated opacity-25"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(4,7,18,0.84) 0%, rgba(5,9,22,0.78) 50%, rgba(2,4,12,0.94) 100%)',
        }}
      />

      <FfaTopBar
        assets={assets}
        onBack={handleBack}
        isFullscreen={isFullscreen}
        onToggleFullscreen={onToggleFullscreen}
        isMuted={isMuted}
        onToggleMute={onToggleMute}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={onToggleTouchControls}
      />

      <div className="relative z-20 flex-1 flex flex-col items-center justify-center px-6 py-2">
        <div className="w-[960px] max-w-[96%] pixel-arcade-panel !border-amber-400 bg-[#090d1c]/95 px-7 py-5 flex flex-col gap-4 shadow-[8px_8px_0_#000]">
          {/* Title Header */}
          <div className="flex items-center justify-between border-b-4 border-slate-700 pb-3">
            <div className="flex items-center gap-3">
              <Wifi size={22} className="text-emerald-400 shrink-0" />
              <PixelText
                text="FREE-FOR-ALL ONLINE"
                nativeSize={16}
                scale={2.4}
                italic={true}
                slantStep={2}
                colors={['#FFFFFF', '#FFE838', '#FF7700']}
                outlineColor="#080C18"
                shadowColor="#080C18"
                shadowOffset={2}
                align="left"
              />
            </div>
            <span className="font-arcade text-[10px] text-sky-300 arcade-text-shadow-sm whitespace-nowrap">
              ATE 8 JOGADORES · META {FFA_KO_TARGET} K.O.s
            </span>
          </div>

          {/* 2 LARGE TOP TABS: CRIAR & INGRESSAR */}
          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => handleSwitchTab('CRIAR')}
              className={`pixel-arcade-btn py-4 px-5 font-arcade text-[17px] cursor-pointer whitespace-nowrap ${
                tab === 'CRIAR'
                  ? 'pixel-bar-sp1 border-white text-black'
                  : 'bg-[#0d1428] border-slate-500 text-slate-200 hover:border-sky-300'
              }`}
            >
              {tab === 'CRIAR' ? '▶ ' : ''}CRIAR
            </button>

            <button
              type="button"
              onClick={() => handleSwitchTab('INGRESSAR')}
              className={`pixel-arcade-btn py-4 px-5 font-arcade text-[17px] cursor-pointer whitespace-nowrap ${
                tab === 'INGRESSAR'
                  ? 'pixel-btn-active border-white text-black'
                  : 'bg-[#0d1428] border-slate-500 text-slate-200 hover:border-amber-300'
              }`}
            >
              {tab === 'INGRESSAR' ? '▶ ' : ''}INGRESSAR
            </button>
          </div>

          {/* ERROR / REJECT / TIMEOUT STATE */}
          {status === 'error' && errorMsg ? (
            <div className="bg-[#2a080c] border-4 border-red-500 p-6 shadow-[5px_5px_0_#000] flex flex-col items-center text-center gap-5">
              <div className="font-arcade text-[15px] text-red-300 arcade-text-shadow-sm leading-relaxed max-w-[780px]">
                {errorMsg}
              </div>
              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="pixel-arcade-btn pixel-btn-active border-white text-black px-7 h-[56px] font-arcade text-[14px] flex items-center gap-2.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw size={18} />
                  <span>TENTAR NOVAMENTE</span>
                </button>
                <button
                  type="button"
                  onClick={handleBack}
                  className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-white hover:border-amber-300 px-7 h-[56px] font-arcade text-[14px] cursor-pointer whitespace-nowrap"
                >
                  VOLTAR
                </button>
              </div>
            </div>
          ) : tab === 'CRIAR' ? (
            /* ================= ABA CRIAR (HOST — P1) ================= */
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-12 gap-4 items-stretch">
                {/* Left: Total Slots Selector (3..8, default 6) */}
                <div className="col-span-5 bg-[#050814] border-4 border-slate-500 p-4 flex flex-col items-center justify-between gap-3 shadow-[5px_5px_0_#000]">
                  <div className="font-arcade text-[13px] text-sky-300 arcade-text-shadow-sm">
                    VAGAS TOTAIS (3-8)
                  </div>

                  <div className="flex items-center justify-center gap-4">
                    <button
                      type="button"
                      onClick={() => stepSlots(-1)}
                      disabled={totalPlayers <= Math.max(3, humanSlots.length)}
                      aria-label="Diminuir Vagas"
                      className="pixel-arcade-btn w-[68px] h-[68px] flex items-center justify-center bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronDown size={34} strokeWidth={3} />
                    </button>

                    <div className="w-[98px] h-[84px] bg-[#090d1c] border-4 border-white shadow-[4px_4px_0_#000] flex items-center justify-center">
                      <PixelText
                        text={String(totalPlayers)}
                        nativeSize={18}
                        scale={3.4}
                        colors={['#FFFFFF', '#FEF08A', '#F59E0B']}
                        outlineColor="#080C18"
                        shadowColor="#080C18"
                        shadowOffset={2}
                        align="center"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => stepSlots(1)}
                      disabled={totalPlayers >= 8}
                      aria-label="Aumentar Vagas"
                      className="pixel-arcade-btn w-[68px] h-[68px] flex items-center justify-center bg-[#111936] border-amber-400 text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-35 cursor-pointer"
                    >
                      <ChevronUp size={34} strokeWidth={3} />
                    </button>
                  </div>

                  <div className="font-arcade text-[10px] text-amber-300 text-center tabular-nums leading-relaxed">
                    + {cpuCount} {cpuCount === 1 ? 'CPU' : 'CPUs'} • {diffLabel}
                  </div>
                </div>

                {/* Right: Giant Room Code + Copy Link + Connected Players */}
                <div className="col-span-7 bg-[#050814] border-4 border-sky-400 p-4 flex flex-col items-center justify-between gap-3 shadow-[5px_5px_0_#000]">
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className="font-arcade text-[11px] text-sky-300">
                      CODIGO DA SALA
                    </span>
                    <span className="font-arcade text-[12px] text-amber-300 tabular-nums">
                      JOGADORES: {humanSlots.length} / {totalPlayers}
                    </span>
                  </div>

                  <div
                    className="font-arcade text-[54px] leading-none text-amber-300 tracking-[0.26em] pl-[0.26em] select-text my-1"
                    style={{
                      textShadow:
                        '5px 5px 0 #7f1d1d, 8px 8px 0 #000, -2px -2px 0 #000',
                    }}
                  >
                    {roomCode || '....'}
                  </div>

                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <button
                      type="button"
                      disabled={!roomCode || status === 'creating'}
                      onClick={() => void handleCopyInviteLink()}
                      className={`pixel-arcade-btn px-5 h-[48px] font-arcade text-[12px] flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50 ${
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
                      onClick={() => startHostRoom(totalPlayers)}
                      className="pixel-arcade-btn bg-[#0d162c] border-slate-400 text-slate-100 hover:border-sky-300 px-4 h-[48px] font-arcade text-[11px] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw size={16} />
                      <span>{status === 'open' ? 'NOVO CODIGO' : 'ABRIR SALA'}</span>
                    </button>
                  </div>

                  {/* Compact list of connected players */}
                  <div className="w-full flex items-center justify-center gap-2 flex-wrap pt-1 border-t-2 border-slate-800">
                    {humanSlots.map((slot) => (
                      <span
                        key={slot}
                        className={`px-2.5 py-1 border-2 font-arcade text-[10px] ${
                          slot === 1
                            ? 'bg-[#0b2a52] border-sky-400 text-sky-200'
                            : 'bg-[#10261b] border-emerald-400 text-emerald-200'
                        }`}
                      >
                        {slot === 1 ? 'P1 (HOST)' : `P${slot}`}
                      </span>
                    ))}
                    {cpuCount > 0 && (
                      <span className="px-2.5 py-1 border-2 border-slate-600 bg-[#101526] font-arcade text-[10px] text-slate-300">
                        +{cpuCount} CPU
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* GIANT CLOSE & START CTA */}
              <button
                type="button"
                disabled={status !== 'open'}
                onClick={handleHostCloseAndStart}
                className="pixel-arcade-btn w-full h-[64px] bg-[#22c55e] hover:bg-[#4ade80] border-white text-black font-arcade text-[20px] tracking-wider cursor-pointer disabled:opacity-45 shadow-[6px_6px_0_#000]"
              >
                {status === 'creating'
                  ? 'ABRINDO SALA P2P...'
                  : `▶ FECHAR E INICIAR (${humanSlots.length}P + ${cpuCount} CPU)`}
              </button>
            </div>
          ) : status === 'connected' ? (
            /* ================= ABA INGRESSAR — CONECTADO AGUARDANDO HOST ================= */
            <div className="bg-[#050814] border-4 border-emerald-400 p-7 flex flex-col items-center text-center gap-6 shadow-[6px_6px_0_#000]">
              <div className="font-arcade text-[20px] text-yellow-300 arcade-text-shadow leading-relaxed tabular-nums">
                SALA {roomCode} · VOCE E P{mySlotId} · JOGADORES:{' '}
                {humanSlots.length}/{totalPlayers}
              </div>

              <div className="font-arcade text-[15px] text-sky-300 animate-arcade-blink arcade-text-shadow-sm">
                AGUARDANDO HOST...
              </div>

              <div className="flex items-center justify-center gap-2 flex-wrap">
                {humanSlots.map((slot) => (
                  <span
                    key={slot}
                    className={`px-3 py-1.5 border-2 font-arcade text-[11px] ${
                      slot === mySlotId
                        ? 'bg-[#0099FF] border-white text-black'
                        : 'bg-[#0f172a] border-slate-500 text-slate-200'
                    }`}
                  >
                    {slot === 1
                      ? 'P1 (HOST)'
                      : slot === mySlotId
                        ? `P${slot} (VOCE)`
                        : `P${slot}`}
                  </span>
                ))}
              </div>

              <button
                type="button"
                onClick={handleBack}
                className="pixel-arcade-btn bg-[#2a0b12] border-red-400 text-red-200 hover:bg-red-500 hover:text-white px-9 h-[56px] font-arcade text-[15px] cursor-pointer whitespace-nowrap"
              >
                SAIR
              </button>
            </div>
          ) : (
            /* ================= ABA INGRESSAR — DIGITAR CODIGO (P2..P8) ================= */
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sound.unlock();
                sound.menuSelect();
                startJoinRoom(joinCode);
              }}
              className="flex flex-col items-center gap-5 py-3"
            >
              <div className="font-arcade text-[13px] text-amber-200 arcade-text-shadow-sm text-center">
                DIGITE O CODIGO DE 4 CARACTERES DA SALA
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
                aria-label="Código da Sala Free-For-All"
                style={{ fontSize: '54px', touchAction: 'manipulation' }}
                className="w-[380px] h-[94px] bg-[#050814] border-4 border-amber-400 text-center font-arcade text-white tracking-[0.26em] pl-[0.26em] uppercase shadow-[6px_6px_0_#000] outline-none focus:border-sky-300 placeholder:text-slate-700 select-text"
              />

              <button
                type="submit"
                disabled={status === 'connecting' || joinCode.length < 4}
                className="pixel-arcade-btn pixel-btn-active border-white text-black px-12 h-[62px] font-arcade text-[18px] cursor-pointer whitespace-nowrap disabled:opacity-45"
              >
                {status === 'connecting'
                  ? `CONECTANDO (${joinCode})...`
                  : '▶ ENTRAR'}
              </button>

              <div className="font-arcade text-[10px] text-cyan-300 arcade-text-shadow-sm">
                {status === 'connecting'
                  ? 'CONECTANDO AO HOST VIA WEBRTC P2P...'
                  : 'DICA: USE O HOTSPOT DE UM CELULAR SE ESTIVER NO WI-FI DA EMPRESA'}
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="relative z-20 pb-3 px-5 flex items-center justify-center">
        <div className="px-4 py-2 bg-[#090d1c] border-[3px] border-slate-500 shadow-[4px_4px_0_#000] font-arcade text-[9px] text-slate-100 arcade-text-shadow-sm">
          ESC: VOLTAR &nbsp;|&nbsp; SHIFT: CONTROLES
        </div>
      </div>
    </div>
  );
};

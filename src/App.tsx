import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CombatHud } from './components/CombatHud';
import { DuckStationControls } from './components/DuckStationControls';
import { FfaOnlineSoonScreen, FfaSetupScreen } from './components/FfaScreens';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import {
  ControlsOverlay,
  OpponentDisconnectedOverlay,
  PauseOverlay,
  SpecialsOverlay,
} from './components/Overlays';
import { SelectScreen } from './components/SelectScreen';
import { StageSelectScreen } from './components/StageSelectScreen';
import { TitleScreen } from './components/TitleScreen';
import { VictoryScreen } from './components/VictoryScreen';
import { OfficeFighterEngine } from './game/engine';
import { FreeForAllEngine } from './game/ffaEngine';
import { InputManager, PlayerActionKey } from './game/input';
import { NetworkManager, sanitizeRoomCode } from './game/networkManager';
import { sound } from './game/sound';
import { loadAndProcessAssets } from './game/spriteProcessor';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CpuDifficulty,
  FighterId,
  GameAssets,
  GameMode,
  MatchHudState,
  MatchResult,
  OnlineRole,
  OnlineSubMode,
  ScreenState,
  StageId,
  VirtualUiInputHandler,
} from './game/types';

const CPU_DIFFICULTY_STORAGE_KEY = 'office_fighter_cpu_difficulty';

function readSavedCpuDifficulty(): CpuDifficulty {
  try {
    const saved = window.localStorage.getItem(CPU_DIFFICULTY_STORAGE_KEY);
    if (saved === 'facil' || saved === 'medio' || saved === 'dificil') {
      return saved;
    }
    return 'medio';
  } catch {
    return 'medio';
  }
}

function saveCpuDifficulty(difficulty: CpuDifficulty): void {
  try {
    window.localStorage.setItem(CPU_DIFFICULTY_STORAGE_KEY, difficulty);
  } catch {
    // ignore storage errors
  }
}

function detectMobileTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0 ||
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  );
}

function readInviteCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('sala');
    if (!raw) return null;
    const clean = sanitizeRoomCode(raw);
    return clean.length === 4 ? clean : null;
  } catch {
    return null;
  }
}

function clearInviteCodeFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('sala')) {
      url.searchParams.delete('sala');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore history errors
  }
}

export default function App() {
  const [screen, setScreen] = useState<ScreenState>('LOADING');
  const [loadPct, setLoadPct] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Iniciando fliperama...');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [assets, setAssets] = useState<GameAssets | null>(null);

  const [mode, setMode] = useState<GameMode>('ARCADE_CPU');
  const [ffaPlayerCount, setFfaPlayerCount] = useState<number>(4);
  const [p1Fighter, setP1Fighter] = useState<FighterId>('will');
  const [p2Fighter, setP2Fighter] = useState<FighterId | null>('paulo');
  const [selectedStage, setSelectedStage] = useState<StageId>('escritorio');
  const [matchSessionId, setMatchSessionId] = useState(0);

  const [hudState, setHudState] = useState<MatchHudState | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null);
  const [outsideControlsOpen, setOutsideControlsOpen] = useState(false);
  const [pausedControlsOpen, setPausedControlsOpen] = useState(false);

  // Online P2P WebRTC state (PeerJS)
  const net = useMemo(() => new NetworkManager(), []);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    () => readInviteCodeFromUrl()
  );
  const [onlineRole, setOnlineRole] = useState<OnlineRole | null>(null);
  const [onlinePingMs, setOnlinePingMs] = useState<number | null>(null);
  const [opponentDisconnected, setOpponentDisconnected] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [cpuDifficulty, setCpuDifficulty] = useState<CpuDifficulty>(() =>
    readSavedCpuDifficulty()
  );
  const [touchControlsEnabled, setTouchControlsEnabled] = useState<boolean>(
    () => detectMobileTouchDevice()
  );

  const [viewportSize, setViewportSize] = useState(() => {
    if (typeof window === 'undefined') return { w: CANVAS_WIDTH, h: CANVAS_HEIGHT };
    const vv = window.visualViewport;
    return {
      w: Math.max(1, vv ? vv.width : window.innerWidth),
      h: Math.max(1, vv ? vv.height : window.innerHeight),
    };
  });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OfficeFighterEngine | FreeForAllEngine | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const uiVirtualInputRef = useRef<VirtualUiInputHandler | null>(null);

  // Keep refs to latest online session fields for network packet callbacks
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const onlineRoleRef = useRef(onlineRole);
  onlineRoleRef.current = onlineRole;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const p1FighterRef = useRef(p1Fighter);
  p1FighterRef.current = p1Fighter;
  const p2FighterRef = useRef(p2Fighter);
  p2FighterRef.current = p2Fighter;
  const selectedStageRef = useRef(selectedStage);
  selectedStageRef.current = selectedStage;
  const pausedControlsOpenRef = useRef(pausedControlsOpen);
  pausedControlsOpenRef.current = pausedControlsOpen;
  const outsideControlsOpenRef = useRef(outsideControlsOpen);
  outsideControlsOpenRef.current = outsideControlsOpen;

  // Cleanly destroy PeerJS on full app unmount
  useEffect(() => {
    return () => {
      net.destroy();
    };
  }, [net]);

  // Global iOS Safari anti-zoom shield (gesture*, multi-touch pinch, double-tap, dblclick)
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        target.isContentEditable
      );
    };

    const preventGesture = (e: Event) => {
      e.preventDefault();
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };

    let lastTouchEnd = 0;
    const handleTouchEnd = (e: TouchEvent) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 350 && !isEditableTarget(e.target)) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    };

    const handleDblClick = (e: MouseEvent) => {
      if (!isEditableTarget(e.target)) {
        e.preventDefault();
      }
    };

    const nonPassive: AddEventListenerOptions = { passive: false };
    document.addEventListener('gesturestart', preventGesture, nonPassive);
    document.addEventListener('gesturechange', preventGesture, nonPassive);
    document.addEventListener('gestureend', preventGesture, nonPassive);
    document.addEventListener('touchstart', handleTouchStart, nonPassive);
    document.addEventListener('touchmove', handleTouchMove, nonPassive);
    document.addEventListener('touchend', handleTouchEnd, nonPassive);
    document.addEventListener('dblclick', handleDblClick, nonPassive);

    return () => {
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      document.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('dblclick', handleDblClick);
    };
  }, []);

  // Context-sensitive SHIFT outside combat: opens/closes CONTROLES on Title, FFA Setup, Lobby, Select, and Stage Select
  useEffect(() => {
    const isPreMatchScreen =
      screen === 'TITLE' ||
      screen === 'FFA_SETUP' ||
      screen === 'FFA_ONLINE_SOON' ||
      screen === 'ONLINE_LOBBY' ||
      screen === 'SELECT' ||
      screen === 'STAGE_SELECT';
    if (!isPreMatchScreen || opponentDisconnected) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code !== 'ShiftLeft' && e.code !== 'ShiftRight') return;
      const target = e.target;
      if (
        !outsideControlsOpenRef.current &&
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      sound.unlock();
      setOutsideControlsOpen((prev) => {
        const next = !prev;
        if (next) sound.menuSelect();
        else sound.menuBack();
        return next;
      });
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opponentDisconnected, screen]);

  // Subscribe to Ping updates, Disconnect events, and Post-Match Sync packets
  useEffect(() => {
    const offPing = net.onPing((ms) => {
      setOnlinePingMs(ms);
    });

    const offDisconnect = net.onOpponentDisconnect(() => {
      const curScreen = screenRef.current;
      if (
        curScreen === 'SELECT' ||
        curScreen === 'STAGE_SELECT' ||
        curScreen === 'PLAYING' ||
        curScreen === 'VICTORY'
      ) {
        setOpponentDisconnected(true);
      }
    });

    const offPacket = net.onPacket((pkt) => {
      const role = onlineRoleRef.current;
      if (!role) return;

      // Host receives post-match action requested by Guest on Victory screen
      if (role === 'host' && pkt.type === 'post_match_action') {
        const curMode: OnlineSubMode =
          modeRef.current === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
        const curP1 = p1FighterRef.current;
        const curP2 = p2FighterRef.current ?? 'paulo';
        const curStage = selectedStageRef.current;

        if (pkt.action === 'rematch') {
          net.send({
            type: 'start_match',
            mode: curMode,
            p1FighterId: curP1,
            p2FighterId: curP2,
            stageId: curStage,
          });
          setMode(curMode);
          setMatchResult(null);
          setHudState(null);
          setMatchSessionId((id) => id + 1);
          setScreen('PLAYING');
        } else if (pkt.action === 'bonus') {
          net.send({
            type: 'start_match',
            mode: 'BONUS_2P',
            p1FighterId: curP1,
            p2FighterId: curP2,
            stageId: 'escritorio',
          });
          setMode('BONUS_2P');
          setMatchResult(null);
          setHudState(null);
          setMatchSessionId((id) => id + 1);
          setScreen('PLAYING');
        } else if (pkt.action === 'change_fighters') {
          net.send({ type: 'go_select', mode: curMode });
          setMode(curMode);
          setMatchResult(null);
          setHudState(null);
          setScreen('SELECT');
        }
        return;
      }

      // Guest receives authoritative screen transitions from Host (Victory Rematch / Bonus / Select)
      if (role === 'guest') {
        if (
          pkt.type === 'start_match' &&
          screenRef.current !== 'SELECT' &&
          screenRef.current !== 'STAGE_SELECT'
        ) {
          setMode(pkt.mode);
          setP1Fighter(pkt.p1FighterId);
          setP2Fighter(pkt.p2FighterId);
          if (pkt.stageId) {
            setSelectedStage(pkt.stageId);
          }
          setMatchResult(null);
          setHudState(null);
          setMatchSessionId((id) => id + 1);
          setScreen('PLAYING');
        } else if (pkt.type === 'go_select') {
          setMode(pkt.mode);
          setMatchResult(null);
          setHudState(null);
          setScreen('SELECT');
        }
      }
    });

    return () => {
      offPing();
      offDisconnect();
      offPacket();
    };
  }, [net]);

  // Measure actual visible mobile/desktop viewport (including visualViewport & safe-area)
  useEffect(() => {
    let orientTimeout: number | null = null;

    const updateViewport = () => {
      const el = viewportRef.current;
      const rect = el?.getBoundingClientRect();
      const vv = window.visualViewport;
      const vw = Math.min(
        rect && rect.width > 0 ? rect.width : window.innerWidth,
        vv ? vv.width : window.innerWidth
      );
      const vh = Math.min(
        rect && rect.height > 0 ? rect.height : window.innerHeight,
        vv ? vv.height : window.innerHeight
      );
      if (vw > 0 && vh > 0) {
        setViewportSize({ w: vw, h: vh });
      }
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const handleOrientation = () => {
      updateViewport();
      if (orientTimeout !== null) window.clearTimeout(orientTimeout);
      orientTimeout = window.setTimeout(updateViewport, 180);
    };

    updateViewport();
    const ro = new ResizeObserver(updateViewport);
    if (viewportRef.current) ro.observe(viewportRef.current);
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', handleOrientation);
    window.visualViewport?.addEventListener('resize', updateViewport);
    window.visualViewport?.addEventListener('scroll', updateViewport);
    document.addEventListener('fullscreenchange', handleOrientation);

    return () => {
      if (orientTimeout !== null) window.clearTimeout(orientTimeout);
      ro.disconnect();
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', handleOrientation);
      window.visualViewport?.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('scroll', updateViewport);
      document.removeEventListener('fullscreenchange', handleOrientation);
    };
  }, []);

  // Preload & process all assets with Chroma Key + Auto-Slicing
  useEffect(() => {
    let mounted = true;
    loadAndProcessAssets((pct, label) => {
      if (!mounted) return;
      setLoadPct(pct);
      setLoadLabel(label);
    })
      .then((loaded) => {
        if (!mounted) return;
        setAssets(loaded);
        // If opened via invite link (?sala=XXXX), go straight to Online Lobby!
        if (readInviteCodeFromUrl()) {
          setScreen('ONLINE_LOBBY');
        } else {
          setScreen('TITLE');
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(
          err instanceof Error ? err.message : 'Erro ao processar sprites.'
        );
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Track native browser fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const toggleMute = useCallback(() => {
    const next = sound.toggleMute();
    setIsMuted(next);
  }, []);

  const toggleTouchControls = useCallback(() => {
    setTouchControlsEnabled((prev) => !prev);
  }, []);

  const handleChangeCpuDifficulty = useCallback((next: CpuDifficulty) => {
    setCpuDifficulty(next);
    saveCpuDifficulty(next);
  }, []);

  const exitOnlineToTitle = useCallback(() => {
    net.disconnect();
    setOnlineRole(null);
    setOnlinePingMs(null);
    setOpponentDisconnected(false);
    setPendingInviteCode(null);
    clearInviteCodeFromUrl();
    setMatchResult(null);
    setHudState(null);
    setOutsideControlsOpen(false);
    setPausedControlsOpen(false);
    setScreen('TITLE');
  }, [net]);

  // Mount & run isolated 60fps Canvas combat engine when PLAYING
  useEffect(() => {
    if (screen !== 'PLAYING' || !assets || !canvasRef.current) return;
    setOutsideControlsOpen(false);
    setPausedControlsOpen(false);

    const routingMode =
      onlineRole === 'host'
        ? 'online_host'
        : onlineRole === 'guest'
          ? 'online_guest'
          : 'offline';
    const input = new InputManager(routingMode);
    inputRef.current = input;

    const engine =
      mode === 'FFA_OFFLINE'
        ? new FreeForAllEngine({
            canvas: canvasRef.current,
            assets,
            stageId: selectedStage,
            cpuDifficulty,
            p1Fighter,
            playerCount: ffaPlayerCount,
            input,
            onHudUpdate: (snapshot) => {
              setHudState(snapshot);
            },
            onMatchFinish: (result) => {
              setMatchResult(result);
              setScreen('VICTORY');
            },
          })
        : new OfficeFighterEngine({
            canvas: canvasRef.current,
            assets,
            mode,
            stageId: selectedStage,
            cpuDifficulty,
            p1Fighter,
            p2Fighter,
            input,
            online: onlineRole ? { role: onlineRole, net } : null,
            onHudUpdate: (snapshot) => {
              setHudState(snapshot);
            },
            onMatchFinish: (result) => {
              setMatchResult(result);
              setScreen('VICTORY');
            },
          });
    engineRef.current = engine;

    input.attach({
      onPause: () => {
        sound.unlock();
        if (pausedControlsOpenRef.current) {
          setPausedControlsOpen(false);
          sound.menuBack();
          return;
        }
        if (engine.isShowingCommandList()) {
          engine.setShowCommandList(false);
          sound.menuBack();
          return;
        }
        if (!engine.isPaused()) {
          engine.setPaused(true);
          sound.menuSelect();
        } else {
          engine.setPaused(false);
          sound.menuBack();
        }
      },
      onCommandList: () => {
        sound.unlock();
        if (pausedControlsOpenRef.current) {
          setPausedControlsOpen(false);
          sound.menuBack();
          return;
        }
        const nextShow = !engine.isShowingCommandList();
        engine.setShowCommandList(nextShow);
        if (nextShow) sound.menuSelect();
        else sound.menuBack();
      },
      onGuestInputChange:
        onlineRole === 'guest'
          ? (pkt) => {
              net.send(pkt);
            }
          : undefined,
    });

    engine.start();

    return () => {
      input.detach();
      engine.destroy();
      engineRef.current = null;
      inputRef.current = null;
    };
  }, [
    assets,
    cpuDifficulty,
    ffaPlayerCount,
    matchSessionId,
    mode,
    net,
    onlineRole,
    p1Fighter,
    p2Fighter,
    screen,
    selectedStage,
  ]);

  const handleSelectMode = useCallback(
    (selected: GameMode) => {
      net.disconnect();
      setOnlineRole(null);
      setOnlinePingMs(null);
      setOpponentDisconnected(false);
      setMode(selected);
      setOutsideControlsOpen(false);
      setScreen('SELECT');
    },
    [net]
  );

  const handleOpenOnlineLobby = useCallback(() => {
    setOutsideControlsOpen(false);
    setOpponentDisconnected(false);
    setOnlineRole(null);
    setOnlinePingMs(null);
    setScreen('ONLINE_LOBBY');
  }, []);

  const handleOnlineConnected = useCallback(
    (role: OnlineRole, subMode: OnlineSubMode) => {
      setOnlineRole(role);
      setMode(subMode);
      setOpponentDisconnected(false);
      setPendingInviteCode(null);
      clearInviteCodeFromUrl();
      setScreen('SELECT');
    },
    []
  );

  const handleConfirmFighters = useCallback(
    (p1: FighterId, p2: FighterId | null) => {
      setP1Fighter(p1);
      setP2Fighter(p2);
      setMatchResult(null);
      setHudState(null);
      // Bonus Kwid modes skip Stage Select and go straight to arena_kwid.jpg
      if (mode === 'BONUS_1P' || mode === 'BONUS_2P') {
        setMatchSessionId((id) => id + 1);
        setScreen('PLAYING');
      } else {
        setScreen('STAGE_SELECT');
      }
    },
    [mode]
  );

  const handleConfirmStage = useCallback((stageId: StageId) => {
    setSelectedStage(stageId);
    setMatchResult(null);
    setHudState(null);
    setMatchSessionId((id) => id + 1);
    setScreen('PLAYING');
  }, []);

  const handleRematch = useCallback(() => {
    if (onlineRole === 'host') {
      const subMode: OnlineSubMode = mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
      net.send({
        type: 'start_match',
        mode: subMode,
        p1FighterId: p1Fighter,
        p2FighterId: p2Fighter ?? 'paulo',
        stageId: selectedStage,
      });
      setMatchResult(null);
      setHudState(null);
      setMatchSessionId((id) => id + 1);
      setScreen('PLAYING');
      return;
    }
    if (onlineRole === 'guest') {
      net.send({ type: 'post_match_action', action: 'rematch' });
      return;
    }
    setMatchResult(null);
    setHudState(null);
    setMatchSessionId((id) => id + 1);
    setScreen('PLAYING');
  }, [mode, net, onlineRole, p1Fighter, p2Fighter, selectedStage]);

  const handlePlayBonusFromVictory = useCallback(() => {
    if (onlineRole === 'host') {
      net.send({
        type: 'start_match',
        mode: 'BONUS_2P',
        p1FighterId: p1Fighter,
        p2FighterId: p2Fighter ?? 'paulo',
        stageId: 'escritorio',
      });
      setMode('BONUS_2P');
      setMatchResult(null);
      setHudState(null);
      setMatchSessionId((id) => id + 1);
      setScreen('PLAYING');
      return;
    }
    if (onlineRole === 'guest') {
      net.send({ type: 'post_match_action', action: 'bonus' });
      return;
    }
    const nextBonusMode: GameMode = mode === 'PVP' ? 'BONUS_2P' : 'BONUS_1P';
    setMode(nextBonusMode);
    setMatchResult(null);
    setHudState(null);
    setMatchSessionId((id) => id + 1);
    setScreen('PLAYING');
  }, [mode, net, onlineRole, p1Fighter, p2Fighter]);

  const handleChangeFightersFromVictory = useCallback(() => {
    if (onlineRole === 'host') {
      const subMode: OnlineSubMode = mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
      net.send({ type: 'go_select', mode: subMode });
      setMatchResult(null);
      setHudState(null);
      setScreen('SELECT');
      return;
    }
    if (onlineRole === 'guest') {
      net.send({ type: 'post_match_action', action: 'change_fighters' });
      return;
    }
    setMatchResult(null);
    setHudState(null);
    setScreen('SELECT');
  }, [mode, net, onlineRole]);

  const isActiveCombat =
    screen === 'PLAYING' &&
    !hudState?.paused &&
    !hudState?.showCommandList &&
    !opponentDisconnected;

  // Release any held virtual combat keys whenever entering a menu/pause overlay
  useEffect(() => {
    if (!isActiveCombat) {
      inputRef.current?.setLocalInputBlocked(true);
    } else {
      inputRef.current?.setLocalInputBlocked(false);
    }
  }, [isActiveCombat]);

  // Direct Combat HUD buttons (always control engine pause / ESPECIAIS)
  const handleHudSelect = useCallback(() => {
    sound.unlock();
    if (pausedControlsOpenRef.current) {
      setPausedControlsOpen(false);
      sound.menuBack();
      return;
    }
    const eng = engineRef.current;
    if (!eng) return;
    const next = !eng.isShowingCommandList();
    eng.setShowCommandList(next);
    if (next) sound.menuSelect();
    else sound.menuBack();
  }, []);

  const handleHudPause = useCallback(() => {
    sound.unlock();
    if (pausedControlsOpenRef.current) {
      setPausedControlsOpen(false);
      sound.menuBack();
      return;
    }
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.isShowingCommandList()) {
      eng.setShowCommandList(false);
      sound.menuBack();
      return;
    }
    const next = !eng.isPaused();
    eng.setPaused(next);
    if (next) sound.menuSelect();
    else sound.menuBack();
  }, []);

  // Unified DuckStation controller routing:
  // - During active unpaused combat -> drives fighter physics & combat inputs (1P local / 2P on Online Guest!)
  // - On Title, Lobby, Select, Pause, Especiais, Controles, Victory -> drives UI navigation/confirm/cancel
  const handleVirtualAction = useCallback(
    (action: PlayerActionKey, pressed: boolean) => {
      if (pressed) sound.unlock();
      if (isActiveCombat) {
        inputRef.current?.setVirtualAction(1, action, pressed);
      } else {
        uiVirtualInputRef.current?.(action, pressed);
      }
    },
    [isActiveCombat]
  );

  const handleVirtualSelect = useCallback(() => {
    sound.unlock();
    if (screen === 'PLAYING' && !opponentDisconnected) {
      handleHudSelect();
      return;
    }
    if (
      (screen === 'TITLE' ||
        screen === 'FFA_SETUP' ||
        screen === 'FFA_ONLINE_SOON' ||
        screen === 'ONLINE_LOBBY' ||
        screen === 'SELECT' ||
        screen === 'STAGE_SELECT') &&
      !opponentDisconnected
    ) {
      setOutsideControlsOpen((prev) => {
        const next = !prev;
        if (next) sound.menuSelect();
        else sound.menuBack();
        return next;
      });
      return;
    }
    uiVirtualInputRef.current?.('select', true);
    uiVirtualInputRef.current?.('select', false);
  }, [handleHudSelect, opponentDisconnected, screen]);

  const handleVirtualPause = useCallback(() => {
    sound.unlock();
    if (isActiveCombat) {
      handleHudPause();
    } else {
      uiVirtualInputRef.current?.('start', true);
      uiVirtualInputRef.current?.('start', false);
    }
  }, [handleHudPause, isActiveCombat]);

  // Mobile Portrait: DuckStation virtual deck stays ALWAYS visible below the 16:9 game screen
  // Mobile Landscape: Translucent DuckStation overlay appears automatically ONLY during active combat
  const isPortrait = viewportSize.h > viewportSize.w;
  const showPortraitDock =
    screen !== 'LOADING' && touchControlsEnabled && isPortrait;
  const showLandscapeOverlay =
    screen === 'PLAYING' &&
    touchControlsEnabled &&
    !isPortrait &&
    !hudState?.paused &&
    !hudState?.showCommandList &&
    !opponentDisconnected;

  // Compute exact stage scale:
  // - In Portrait + Touch Controls: fit 16:9 canvas cleanly at top (up to 50% height) so bottom half is solid black DuckStation dock
  // - Everywhere else: fill viewport maintaining exact 16:9 ratio
  const safeW = Math.max(1, viewportSize.w - 2);
  const safeH = Math.max(
    1,
    showPortraitDock ? viewportSize.h * 0.5 : viewportSize.h - 2
  );
  const stageScale = Math.min(safeW / CANVAS_WIDTH, safeH / CANVAS_HEIGHT);
  const scaledW = Math.max(1, Math.floor(CANVAS_WIDTH * stageScale));
  const scaledH = Math.max(1, Math.floor(CANVAS_HEIGHT * stageScale));

  const onlineSelectSession = useMemo(
    () =>
      onlineRole
        ? {
            role: onlineRole,
            net,
            pingMs: onlinePingMs,
          }
        : null,
    [net, onlinePingMs, onlineRole]
  );

  return (
    <main
      className="fixed inset-0 w-full h-[100dvh] bg-black overflow-hidden"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
      }}
    >
      {/* Safe inner measuring box */}
      <div
        ref={viewportRef}
        className={`w-full h-full flex overflow-hidden ${
          showPortraitDock
            ? 'flex-col items-center justify-start bg-black'
            : 'items-center justify-center bg-[#05070d]'
        }`}
      >
        {/* Clipped visual footprint container with CSS containment so 1280px child never expands mobile layout */}
        <div
          className="relative shrink-0 overflow-hidden shadow-[0_0_50px_rgba(0,0,0,0.95)]"
          style={{
            width: `${scaledW}px`,
            height: `${scaledH}px`,
            contain: 'layout size style',
          }}
        >
          {/* Exact 1280x720 Logical Arcade Stage anchored at (0,0) and scaled uniformly */}
          <div
            className="absolute top-0 left-0 bg-black overflow-hidden origin-top-left"
            style={{
              width: `${CANVAS_WIDTH}px`,
              height: `${CANVAS_HEIGHT}px`,
              transform: `scale(${stageScale})`,
            }}
          >
            {/* LOADING SCREEN */}
            {screen === 'LOADING' && (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[#070b18] p-12 text-center">
                <h1 className="font-arcade text-3xl text-amber-300 arcade-text-shadow mb-4">
                  OFFICE FIGHTER II
                </h1>
                <p className="font-arcade text-[13px] text-sky-300 arcade-text-shadow-sm mb-8 tracking-wider">
                  A BATALHA DA MESA UNICA
                </p>

                {loadError ? (
                  <div className="max-w-lg pixel-arcade-panel bg-[#2b0909] border-red-500 p-5 font-arcade text-[11px] leading-relaxed text-red-200">
                    {loadError}
                  </div>
                ) : (
                  <div className="w-[520px]">
                    <div className="w-full h-7 pixel-bevel-bar p-[3px] mb-3">
                      <div
                        className="h-full pixel-bar-hp transition-[width] duration-150"
                        style={{ width: `${loadPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-arcade text-[10px] text-slate-200 arcade-text-shadow-sm tabular-nums">
                      <span className="truncate pr-4">{loadLabel}</span>
                      <span className="text-amber-300">{loadPct}%</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TITLE SCREEN */}
            {screen === 'TITLE' && assets && (
              <TitleScreen
                assets={assets}
                cpuDifficulty={cpuDifficulty}
                onChangeCpuDifficulty={handleChangeCpuDifficulty}
                onSelectMode={handleSelectMode}
                onOpenOnlineLobby={handleOpenOnlineLobby}
                onOpenFfaSetup={() => {
                  setOutsideControlsOpen(false);
                  setScreen('FFA_SETUP');
                }}
                onOpenFfaOnlineSoon={() => {
                  setOutsideControlsOpen(false);
                  setScreen('FFA_ONLINE_SOON');
                }}
                onOpenControls={() => setOutsideControlsOpen(true)}
                isOverlayOpen={outsideControlsOpen}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* FREE-FOR-ALL OFFLINE PLAYER COUNT SETUP */}
            {screen === 'FFA_SETUP' && assets && (
              <FfaSetupScreen
                assets={assets}
                playerCount={ffaPlayerCount}
                cpuDifficulty={cpuDifficulty}
                onChangePlayerCount={setFfaPlayerCount}
                onConfirm={() => {
                  net.disconnect();
                  setOnlineRole(null);
                  setOnlinePingMs(null);
                  setOpponentDisconnected(false);
                  setMode('FFA_OFFLINE');
                  setOutsideControlsOpen(false);
                  setScreen('SELECT');
                }}
                onBack={() => setScreen('TITLE')}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                isOverlayOpen={outsideControlsOpen}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* FREE-FOR-ALL ONLINE COMING SOON */}
            {screen === 'FFA_ONLINE_SOON' && assets && (
              <FfaOnlineSoonScreen
                assets={assets}
                onBack={() => setScreen('TITLE')}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                isOverlayOpen={outsideControlsOpen}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* ONLINE P2P LOBBY SCREEN */}
            {screen === 'ONLINE_LOBBY' && assets && (
              <OnlineLobbyScreen
                assets={assets}
                net={net}
                initialJoinCode={pendingInviteCode}
                onConnected={handleOnlineConnected}
                onBack={exitOnlineToTitle}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                isOverlayOpen={outsideControlsOpen}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* CHARACTER SELECT SCREEN (Offline & Online Synced) */}
            {screen === 'SELECT' && assets && (
              <SelectScreen
                mode={mode}
                assets={assets}
                cpuDifficulty={cpuDifficulty}
                ffaPlayerCount={ffaPlayerCount}
                onConfirm={handleConfirmFighters}
                onBack={
                  onlineRole
                    ? exitOnlineToTitle
                    : mode === 'FFA_OFFLINE'
                      ? () => setScreen('FFA_SETUP')
                      : () => setScreen('TITLE')
                }
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                virtualInputRef={uiVirtualInputRef}
                onlineSession={onlineSelectSession}
                isOverlayOpen={outsideControlsOpen}
              />
            )}

            {/* STAGE SELECT SCREEN (1P vs CPU, PVP Local, PVP Online & Free-For-All) */}
            {screen === 'STAGE_SELECT' && assets && (
              <StageSelectScreen
                mode={mode}
                p1Fighter={p1Fighter}
                p2Fighter={p2Fighter}
                assets={assets}
                cpuDifficulty={cpuDifficulty}
                ffaPlayerCount={ffaPlayerCount}
                onConfirmStage={handleConfirmStage}
                onBack={
                  onlineRole === 'guest'
                    ? exitOnlineToTitle
                    : () => setScreen('SELECT')
                }
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                virtualInputRef={uiVirtualInputRef}
                onlineSession={onlineSelectSession}
                isOverlayOpen={outsideControlsOpen}
              />
            )}

            {/* DEDICATED CONTROLES SCREEN OUTSIDE COMBAT */}
            {(screen === 'TITLE' ||
              screen === 'FFA_SETUP' ||
              screen === 'FFA_ONLINE_SOON' ||
              screen === 'ONLINE_LOBBY' ||
              screen === 'SELECT' ||
              screen === 'STAGE_SELECT') &&
              outsideControlsOpen &&
              !opponentDisconnected && (
                <ControlsOverlay
                  isTouchMode={touchControlsEnabled}
                  closeLabel="FECHAR"
                  onClose={() => setOutsideControlsOpen(false)}
                  virtualInputRef={uiVirtualInputRef}
                />
              )}

            {/* ACTIVE COMBAT STAGE */}
            {screen === 'PLAYING' && assets && (
              <div className="relative w-full h-full">
                <canvas
                  ref={canvasRef}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  style={{ touchAction: 'none' }}
                  className="w-full h-full block pixelated touch-none"
                />

                {hudState && (
                  <CombatHud
                    hud={hudState}
                    assets={assets}
                    cpuDifficulty={cpuDifficulty}
                    isFullscreen={isFullscreen}
                    onToggleFullscreen={toggleFullscreen}
                    isMuted={isMuted}
                    onToggleMute={toggleMute}
                    touchControlsEnabled={touchControlsEnabled}
                    onToggleTouchControls={toggleTouchControls}
                    onTriggerPause={handleHudPause}
                    onTriggerCommandList={handleHudSelect}
                    onlineRole={onlineRole}
                    onlinePingMs={onlinePingMs}
                  />
                )}

                {hudState?.paused && !opponentDisconnected && (
                  <PauseOverlay
                    isOnline={Boolean(onlineRole)}
                    isOverlayOpen={pausedControlsOpen}
                    onResume={() => {
                      setPausedControlsOpen(false);
                      engineRef.current?.setPaused(false);
                    }}
                    onRestart={() => {
                      setPausedControlsOpen(false);
                      engineRef.current?.restartMatch();
                    }}
                    onOpenControls={() => setPausedControlsOpen(true)}
                    onChangeFighters={() => {
                      setPausedControlsOpen(false);
                      setScreen('SELECT');
                    }}
                    onMainMenu={() => {
                      setPausedControlsOpen(false);
                      if (onlineRole) exitOnlineToTitle();
                      else setScreen('TITLE');
                    }}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}

                {hudState?.paused && pausedControlsOpen && !opponentDisconnected && (
                  <ControlsOverlay
                    isTouchMode={touchControlsEnabled}
                    closeLabel="VOLTAR"
                    onClose={() => setPausedControlsOpen(false)}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}

                {hudState?.showCommandList && !opponentDisconnected && (
                  <SpecialsOverlay
                    assets={assets}
                    isFfaMode={mode === 'FFA_OFFLINE'}
                    activeFighters={
                      mode === 'FFA_OFFLINE'
                        ? [p1Fighter]
                        : p2Fighter
                          ? [p1Fighter, p2Fighter]
                          : [p1Fighter]
                    }
                    onClose={() => engineRef.current?.setShowCommandList(false)}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}
              </div>
            )}

            {/* VICTORY / BONUS RESULT SCREEN */}
            {screen === 'VICTORY' && matchResult && assets && (
              <VictoryScreen
                result={matchResult}
                assets={assets}
                isOnline={Boolean(onlineRole)}
                onRematch={handleRematch}
                onPlayBonus={handlePlayBonusFromVictory}
                onChangeFighters={handleChangeFightersFromVictory}
                onMainMenu={onlineRole ? exitOnlineToTitle : () => setScreen('TITLE')}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* OPPONENT DISCONNECTED OVERLAY (Online Select / Combat / Victory) */}
            {opponentDisconnected && (
              <OpponentDisconnectedOverlay
                onReturnToMenu={exitOnlineToTitle}
                virtualInputRef={uiVirtualInputRef}
              />
            )}
          </div>
        </div>

        {/* PORTRAIT MODE: Solid black lower half with spacious DuckStation controller */}
        {showPortraitDock && (
          <DuckStationControls
            layout="portrait"
            onActionChange={handleVirtualAction}
            onSelectPress={handleVirtualSelect}
            onPausePress={handleVirtualPause}
          />
        )}
      </div>

      {/* LANDSCAPE MODE: Translucent DuckStation overlay over fullscreen stage */}
      {showLandscapeOverlay && (
        <DuckStationControls
          layout="landscape"
          onActionChange={handleVirtualAction}
          onSelectPress={handleVirtualSelect}
          onPausePress={handleVirtualPause}
        />
      )}
    </main>
  );
}

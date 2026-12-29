import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CombatHud } from './components/CombatHud';
import { DuckStationControls } from './components/DuckStationControls';
import { FfaOnlineLobbyScreen, FfaSetupScreen } from './components/FfaScreens';
import {
  Mission16Act1ResultScreen,
  Mission16Hud,
  Mission16JoinScreen,
} from './components/Mission16Screens';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import {
  ControlsOverlay,
  OpponentDisconnectedOverlay,
  PauseOverlay,
  SpecialsOverlay,
} from './components/Overlays';
import { FfaOnlineSelectSession, SelectScreen } from './components/SelectScreen';
import {
  FfaOnlineStageSession,
  StageSelectScreen,
} from './components/StageSelectScreen';
import { IOSInstallModal } from './components/IOSInstallModal';
import { TitleScreen } from './components/TitleScreen';
import { VictoryScreen } from './components/VictoryScreen';
import {
  canUseNativeFullscreen,
  exitAppFullscreen,
  getActiveFullscreenElement,
  isInstalledPwaMode,
  isIOSDevice,
  requestAppFullscreen,
} from './game/device';
import { OfficeFighterEngine } from './game/engine';
import { FreeForAllEngine } from './game/ffaEngine';
import { InputManager, PlayerActionKey } from './game/input';
import { Mission16Engine } from './game/mission16Engine';
import {
  FfaNetworkManager,
  Mission16NetworkManager,
  NetworkManager,
  sanitizeRoomCode,
} from './game/networkManager';
import { hasNativeAltPalette } from './game/roster';
import { sound } from './game/sound';
import { loadAndProcessAssets } from './game/spriteProcessor';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  CpuDifficulty,
  FfaRosterSlot,
  FighterId,
  FighterPalette,
  GameAssets,
  GameMode,
  MatchHudState,
  MatchResult,
  Mission16HudState,
  Mission16Result,
  OnlineRole,
  OnlineSubMode,
  ScreenState,
  StageId,
  VirtualUiInputHandler,
} from './game/types';

const CPU_DIFFICULTY_STORAGE_KEY = 'office_fighter_cpu_difficulty';
const FFA_REMATCH_CPU_POOL: FighterId[] = [
  'will',
  'gabriel',
  'caio',
  'paulo',
  'edgar',
  'vini',
  'miguel',
];

function buildFfaOnlineRematchRoster(
  totalPlayers: number,
  humanSlots: number[],
  humanPicks: Record<number, FighterId>,
  humanPalettes: Record<number, FighterPalette>
): FfaRosterSlot[] {
  const humanSet = new Set(humanSlots);
  const usedVariants = new Map<FighterId, Set<number>>();
  const claimVariant = (id: FighterId, preferred?: number): number => {
    let taken = usedVariants.get(id);
    if (!taken) {
      taken = new Set<number>();
      usedVariants.set(id, taken);
    }
    if (preferred !== undefined) {
      if (!taken.has(preferred)) {
        taken.add(preferred);
        return preferred;
      }
      const alt = preferred === 1 ? 0 : 1;
      if (!taken.has(alt)) {
        taken.add(alt);
        return alt;
      }
    }
    let v = 0;
    while (taken.has(v)) v++;
    taken.add(v);
    return v;
  };

  const assignedIds: FighterId[] = [];
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    const isHuman = humanSet.has(slotId);
    const fighterId: FighterId = isHuman
      ? (humanPicks[slotId] ?? 'will')
      : (FFA_REMATCH_CPU_POOL[
          Math.floor(Math.random() * FFA_REMATCH_CPU_POOL.length)
        ] ?? 'will');
    assignedIds.push(fighterId);
  }

  const slotVariants = new Map<number, number>();
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    if (!humanSet.has(slotId)) continue;
    const fighterId = assignedIds[slotId - 1];
    const preferred = hasNativeAltPalette(fighterId)
      ? (humanPalettes[slotId] ?? 'p1') === 'p2'
        ? 1
        : 0
      : undefined;
    slotVariants.set(slotId, claimVariant(fighterId, preferred));
  }
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    if (humanSet.has(slotId)) continue;
    const fighterId = assignedIds[slotId - 1];
    slotVariants.set(slotId, claimVariant(fighterId));
  }

  const roster: FfaRosterSlot[] = [];
  for (let slotId = 1; slotId <= totalPlayers; slotId++) {
    const isHuman = humanSet.has(slotId);
    const fighterId = assignedIds[slotId - 1];
    const colorVariant = slotVariants.get(slotId) ?? 0;
    roster.push({
      slotId,
      fighterId,
      colorVariant,
      palette: colorVariant === 1 ? 'p2' : 'p1',
      isHuman,
      label: isHuman ? `P${slotId}` : 'CPU',
    });
  }
  return roster;
}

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

function readFfaInviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('ffa');
    if (!raw) return null;
    const clean = sanitizeRoomCode(raw);
    return clean.length === 4 ? clean : null;
  } catch {
    return null;
  }
}

function readM16InviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('m16');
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
    let changed = false;
    if (url.searchParams.has('sala')) {
      url.searchParams.delete('sala');
      changed = true;
    }
    if (url.searchParams.has('ffa')) {
      url.searchParams.delete('ffa');
      changed = true;
    }
    if (url.searchParams.has('m16')) {
      url.searchParams.delete('m16');
      changed = true;
    }
    if (changed) {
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
  const [p1Palette, setP1Palette] = useState<FighterPalette>('p1');
  const [p2Palette, setP2Palette] = useState<FighterPalette>('p1');
  const [selectedStage, setSelectedStage] = useState<StageId>('escritorio');
  const [matchSessionId, setMatchSessionId] = useState(0);

  const [hudState, setHudState] = useState<MatchHudState | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null);
  const [outsideControlsOpen, setOutsideControlsOpen] = useState(false);
  const [pausedControlsOpen, setPausedControlsOpen] = useState(false);
  const [isEditingControls, setIsEditingControls] = useState(false);

  // Online P2P WebRTC state (PeerJS)
  const net = useMemo(() => new NetworkManager(), []);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(
    () => readInviteCodeFromUrl()
  );
  const [onlineRole, setOnlineRole] = useState<OnlineRole | null>(null);
  const [onlinePingMs, setOnlinePingMs] = useState<number | null>(null);
  const [opponentDisconnected, setOpponentDisconnected] = useState(false);

  // Free-For-All Online P2P WebRTC state (PeerJS, up to 8 players)
  const ffaNet = useMemo(() => new FfaNetworkManager(), []);
  const [pendingFfaInviteCode, setPendingFfaInviteCode] = useState<string | null>(
    () => readFfaInviteFromUrl()
  );
  const [ffaOnlineRole, setFfaOnlineRole] = useState<OnlineRole | null>(null);
  const [ffaMySlotId, setFfaMySlotId] = useState<number>(1);
  const [ffaTotalPlayers, setFfaTotalPlayers] = useState<number>(6);
  const [ffaHumanSlots, setFfaHumanSlots] = useState<number[]>([1]);
  const [ffaHumanPicks, setFfaHumanPicks] = useState<Record<number, FighterId>>({});
  const [ffaHumanPalettes, setFfaHumanPalettes] = useState<
    Record<number, FighterPalette>
  >({});
  const [ffaOnlineRoster, setFfaOnlineRoster] = useState<FfaRosterSlot[] | null>(null);
  const [ffaOnlinePingMs, setFfaOnlinePingMs] = useState<number | null>(null);
  const [ffaHostDisconnected, setFfaHostDisconnected] = useState(false);

  // Mission 16°C Drop-In Co-op P2P WebRTC state (PeerJS, 1–6 players)
  const m16Net = useMemo(() => new Mission16NetworkManager(), []);
  const [pendingM16InviteCode, setPendingM16InviteCode] = useState<string | null>(
    () => readM16InviteFromUrl()
  );
  const [m16Role, setM16Role] = useState<OnlineRole | null>(null);
  const [m16SlotId, setM16SlotId] = useState<number>(1);
  const [m16RoomCode, setM16RoomCode] = useState<string>('');
  const [m16HudState, setM16HudState] = useState<Mission16HudState | null>(null);
  const [m16Result, setM16Result] = useState<Mission16Result | null>(null);
  const [m16HostDisconnected, setM16HostDisconnected] = useState(false);
  const [m16AfkMessage, setM16AfkMessage] = useState<string | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(
    () => Boolean(getActiveFullscreenElement())
  );
  const [showIosFullscreenGuide, setShowIosFullscreenGuide] = useState(false);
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
  const engineRef = useRef<
    OfficeFighterEngine | FreeForAllEngine | Mission16Engine | null
  >(null);
  const inputRef = useRef<InputManager | null>(null);
  const uiVirtualInputRef = useRef<VirtualUiInputHandler | null>(null);

  // Keep refs to latest online session fields for network packet callbacks
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const onlineRoleRef = useRef(onlineRole);
  onlineRoleRef.current = onlineRole;
  const ffaOnlineRoleRef = useRef(ffaOnlineRole);
  ffaOnlineRoleRef.current = ffaOnlineRole;
  const m16RoleRef = useRef(m16Role);
  m16RoleRef.current = m16Role;
  const ffaMySlotIdRef = useRef(ffaMySlotId);
  ffaMySlotIdRef.current = ffaMySlotId;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const p1FighterRef = useRef(p1Fighter);
  p1FighterRef.current = p1Fighter;
  const p2FighterRef = useRef(p2Fighter);
  p2FighterRef.current = p2Fighter;
  const p1PaletteRef = useRef(p1Palette);
  p1PaletteRef.current = p1Palette;
  const p2PaletteRef = useRef(p2Palette);
  p2PaletteRef.current = p2Palette;
  const selectedStageRef = useRef(selectedStage);
  selectedStageRef.current = selectedStage;
  const pausedControlsOpenRef = useRef(pausedControlsOpen);
  pausedControlsOpenRef.current = pausedControlsOpen;
  const isEditingControlsRef = useRef(isEditingControls);
  isEditingControlsRef.current = isEditingControls;
  const outsideControlsOpenRef = useRef(outsideControlsOpen);
  outsideControlsOpenRef.current = outsideControlsOpen;

  // Cleanly destroy PeerJS instances on full app unmount
  useEffect(() => {
    return () => {
      net.destroy();
      ffaNet.destroy();
      m16Net.destroy();
    };
  }, [ffaNet, m16Net, net]);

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

  // Context-sensitive SHIFT outside combat: opens/closes CONTROLES on Title, FFA Setup, Lobby, M16 Join, Select, and Stage Select
  useEffect(() => {
    const isPreMatchScreen =
      screen === 'TITLE' ||
      screen === 'FFA_SETUP' ||
      screen === 'FFA_ONLINE_LOBBY' ||
      screen === 'ONLINE_LOBBY' ||
      screen === 'M16_JOIN' ||
      screen === 'SELECT' ||
      screen === 'STAGE_SELECT';
    if (
      !isPreMatchScreen ||
      opponentDisconnected ||
      ffaHostDisconnected ||
      m16HostDisconnected
    ) {
      return;
    }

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
  }, [ffaHostDisconnected, m16HostDisconnected, opponentDisconnected, screen]);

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
        const curP1Pal = p1PaletteRef.current;
        const curP2Pal = p2PaletteRef.current;
        const curStage = selectedStageRef.current;

        if (pkt.action === 'rematch') {
          net.send({
            type: 'start_match',
            mode: curMode,
            p1FighterId: curP1,
            p2FighterId: curP2,
            p1Palette: curP1Pal,
            p2Palette: curP2Pal,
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
            p1Palette: curP1Pal,
            p2Palette: curP2Pal,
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
          setP1Palette(pkt.p1Palette ?? 'p1');
          setP2Palette(pkt.p2Palette ?? 'p1');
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

  // Subscribe to Free-For-All Online events (Ping, Host disconnect, Guest drops, Post-Victory sync)
  useEffect(() => {
    const offPing = ffaNet.onPing((ms) => {
      setFfaOnlinePingMs(ms);
    });

    const offHostDrop = ffaNet.onHostDisconnect(() => {
      const cur = screenRef.current;
      if (
        cur === 'SELECT' ||
        cur === 'STAGE_SELECT' ||
        cur === 'PLAYING' ||
        cur === 'VICTORY'
      ) {
        setFfaHostDisconnected(true);
      }
    });

    const offLobby = ffaNet.onLobbyChange((info) => {
      if (modeRef.current === 'FFA_ONLINE') {
        setFfaHumanSlots(info.humanSlots);
        setFfaTotalPlayers(info.totalPlayers);
      }
    });

    const offPacket = ffaNet.onPacket((pkt) => {
      if (ffaOnlineRoleRef.current !== 'guest') return;
      if (pkt.type === 'ffa_start' && screenRef.current === 'VICTORY') {
        setFfaTotalPlayers(pkt.totalPlayers);
        setFfaOnlineRoster(pkt.roster);
        setSelectedStage(pkt.stageId);
        const mySlot = pkt.roster.find(
          (r) => r.slotId === ffaMySlotIdRef.current
        );
        if (mySlot) {
          setP1Fighter(mySlot.fighterId);
          setP1Palette(mySlot.palette ?? (mySlot.colorVariant === 1 ? 'p2' : 'p1'));
        }
        setMatchResult(null);
        setHudState(null);
        setMatchSessionId((id) => id + 1);
        setScreen('PLAYING');
      } else if (
        pkt.type === 'ffa_go_select' &&
        screenRef.current === 'VICTORY'
      ) {
        setFfaTotalPlayers(pkt.totalPlayers);
        setFfaHumanSlots(pkt.humanSlots);
        setFfaHumanPicks({});
        setFfaHumanPalettes({});
        setFfaOnlineRoster(null);
        setMatchResult(null);
        setHudState(null);
        setScreen('SELECT');
      }
    });

    return () => {
      offPing();
      offHostDrop();
      offLobby();
      offPacket();
    };
  }, [ffaNet]);

  // Subscribe to Mission 16°C Drop-In Co-op events (Host disconnect, Guest 30s AFK kick, Post-Act restart)
  useEffect(() => {
    const offHostDrop = m16Net.onHostDisconnect(() => {
      const cur = screenRef.current;
      if (
        modeRef.current === 'MISSION_16C' &&
        (cur === 'SELECT' || cur === 'PLAYING' || cur === 'M16_RESULT')
      ) {
        setM16HostDisconnected(true);
      }
    });

    const offAfkKick = m16Net.onAfkKick((reason) => {
      setM16Role(null);
      setM16HudState(null);
      setM16Result(null);
      setM16HostDisconnected(false);
      setM16AfkMessage(reason || 'REMOVIDO POR INATIVIDADE (30s)');
      setPendingM16InviteCode(null);
      setScreen('M16_JOIN');
    });

    const offPacket = m16Net.onPacket((pkt) => {
      if (
        m16RoleRef.current === 'guest' &&
        pkt.type === 'm16_restart_act' &&
        screenRef.current === 'M16_RESULT'
      ) {
        setM16Result(null);
        setM16HudState(null);
        setMatchSessionId((id) => id + 1);
        setScreen('PLAYING');
      }
    });

    return () => {
      offHostDrop();
      offAfkKick();
      offPacket();
    };
  }, [m16Net]);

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
    document.addEventListener('webkitfullscreenchange', handleOrientation);

    return () => {
      if (orientTimeout !== null) window.clearTimeout(orientTimeout);
      ro.disconnect();
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', handleOrientation);
      window.visualViewport?.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('scroll', updateViewport);
      document.removeEventListener('fullscreenchange', handleOrientation);
      document.removeEventListener('webkitfullscreenchange', handleOrientation);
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
        // If opened via invite link (?sala=XXXX, ?ffa=XXXX or ?m16=XXXX), go straight to the matching screen!
        if (readInviteCodeFromUrl()) {
          setScreen('ONLINE_LOBBY');
        } else if (readFfaInviteFromUrl()) {
          setScreen('FFA_ONLINE_LOBBY');
        } else if (readM16InviteFromUrl()) {
          setScreen('M16_JOIN');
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

  // Track native browser fullscreen state (standard + WebKit for iPadOS + error recovery)
  useEffect(() => {
    const syncFsState = () => {
      setIsFullscreen(Boolean(getActiveFullscreenElement()));
    };
    document.addEventListener('fullscreenchange', syncFsState);
    document.addEventListener('webkitfullscreenchange', syncFsState);
    document.addEventListener('fullscreenerror', syncFsState);
    document.addEventListener('webkitfullscreenerror', syncFsState);
    return () => {
      document.removeEventListener('fullscreenchange', syncFsState);
      document.removeEventListener('webkitfullscreenchange', syncFsState);
      document.removeEventListener('fullscreenerror', syncFsState);
      document.removeEventListener('webkitfullscreenerror', syncFsState);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    // 1. ALWAYS allow exiting active fullscreen first — never trap the user!
    if (getActiveFullscreenElement()) {
      void exitAppFullscreen().finally(() => {
        setIsFullscreen(Boolean(getActiveFullscreenElement()));
      });
      return;
    }

    // 2. If genuinely running as an installed PWA (launched fullscreen/standalone), no-op
    if (isInstalledPwaMode()) {
      return;
    }

    // 3. Otherwise request native fullscreen (desktop, Android, iPad) or show iOS guide on iPhone
    if (canUseNativeFullscreen()) {
      void requestAppFullscreen().then((ok) => {
        setIsFullscreen(Boolean(getActiveFullscreenElement()));
        if (!ok && isIOSDevice()) {
          setShowIosFullscreenGuide(true);
        }
      });
    } else if (isIOSDevice()) {
      setShowIosFullscreenGuide(true);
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

  const exitFfaOnlineToTitle = useCallback(() => {
    ffaNet.disconnect();
    setFfaOnlineRole(null);
    setFfaMySlotId(1);
    setFfaHumanSlots([1]);
    setFfaHumanPicks({});
    setFfaHumanPalettes({});
    setFfaOnlineRoster(null);
    setFfaOnlinePingMs(null);
    setFfaHostDisconnected(false);
    setPendingFfaInviteCode(null);
    clearInviteCodeFromUrl();
    setMatchResult(null);
    setHudState(null);
    setOutsideControlsOpen(false);
    setPausedControlsOpen(false);
    setScreen('TITLE');
  }, [ffaNet]);

  const exitM16ToTitle = useCallback(() => {
    m16Net.disconnect();
    setM16Role(null);
    setM16SlotId(1);
    setM16RoomCode('');
    setM16HudState(null);
    setM16Result(null);
    setM16HostDisconnected(false);
    setM16AfkMessage(null);
    setPendingM16InviteCode(null);
    clearInviteCodeFromUrl();
    setMatchResult(null);
    setHudState(null);
    setOutsideControlsOpen(false);
    setPausedControlsOpen(false);
    setScreen('TITLE');
  }, [m16Net]);

  // Mount & run isolated 60fps Canvas combat engine when PLAYING
  useEffect(() => {
    if (screen !== 'PLAYING' || !assets || !canvasRef.current) return;
    setOutsideControlsOpen(false);
    setPausedControlsOpen(false);

    const isMission16Mode = mode === 'MISSION_16C';
    const isFfaOnlineMatch = mode === 'FFA_ONLINE' && Boolean(ffaOnlineRole);
    const isFfaMode = mode === 'FFA_OFFLINE' || isFfaOnlineMatch;

    const routingMode = isMission16Mode
      ? m16Role === 'guest'
        ? 'm16_online_guest'
        : 'online_host'
      : isFfaOnlineMatch
        ? ffaOnlineRole === 'host'
          ? 'online_host'
          : 'ffa_online_guest'
        : onlineRole === 'host'
          ? 'online_host'
          : onlineRole === 'guest'
            ? 'online_guest'
            : 'offline';
    const input = new InputManager(routingMode);
    inputRef.current = input;

    const engine = isMission16Mode
      ? new Mission16Engine({
          canvas: canvasRef.current,
          assets,
          role: m16Role ?? 'host',
          net: m16Net,
          localSlotId: m16SlotId,
          localFighterId: p1Fighter,
          localPalette: p1Palette,
          cpuDifficulty,
          input,
          onHudUpdate: (snapshot) => {
            setM16HudState(snapshot);
          },
          onActComplete: (result) => {
            setM16Result(result);
            setScreen('M16_RESULT');
          },
          onGameOverExit: () => {
            exitM16ToTitle();
          },
        })
      : isFfaMode
        ? new FreeForAllEngine({
            canvas: canvasRef.current,
            assets,
            stageId: selectedStage,
            cpuDifficulty,
            p1Fighter,
            p1Palette,
            playerCount: isFfaOnlineMatch ? ffaTotalPlayers : ffaPlayerCount,
            input,
            online:
              isFfaOnlineMatch && ffaOnlineRole
                ? {
                    role: ffaOnlineRole,
                    net: ffaNet,
                    mySlotId: ffaMySlotId,
                    initialRoster: ffaOnlineRoster ?? undefined,
                  }
                : null,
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
            p1Palette,
            p2Palette,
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
        if (isEditingControlsRef.current) {
          return;
        }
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
        if (isEditingControlsRef.current) {
          return;
        }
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
        !isMission16Mode && !isFfaOnlineMatch && onlineRole === 'guest'
          ? (pkt) => {
              net.send(pkt);
            }
          : undefined,
      onFfaGuestInputChange:
        !isMission16Mode && isFfaOnlineMatch && ffaOnlineRole === 'guest'
          ? (pkt) => {
              ffaNet.sendToHost(pkt);
            }
          : undefined,
      onM16GuestInputChange:
        isMission16Mode && m16Role === 'guest'
          ? (pkt) => {
              m16Net.sendToHost(pkt);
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
    exitM16ToTitle,
    ffaMySlotId,
    ffaNet,
    ffaOnlineRole,
    ffaOnlineRoster,
    ffaPlayerCount,
    ffaTotalPlayers,
    m16Net,
    m16Role,
    m16SlotId,
    matchSessionId,
    mode,
    net,
    onlineRole,
    p1Fighter,
    p1Palette,
    p2Fighter,
    p2Palette,
    screen,
    selectedStage,
  ]);

  const handleSelectMode = useCallback(
    (selected: GameMode) => {
      net.disconnect();
      ffaNet.disconnect();
      m16Net.disconnect();
      setOnlineRole(null);
      setOnlinePingMs(null);
      setOpponentDisconnected(false);
      setFfaOnlineRole(null);
      setFfaOnlinePingMs(null);
      setFfaHostDisconnected(false);
      setFfaOnlineRoster(null);
      setM16Role(null);
      setM16SlotId(1);
      setM16RoomCode('');
      setM16HostDisconnected(false);
      setMode(selected);
      setOutsideControlsOpen(false);
      setScreen('SELECT');
    },
    [ffaNet, m16Net, net]
  );

  const handleStartMission16Host = useCallback(() => {
    net.disconnect();
    ffaNet.disconnect();
    m16Net.disconnect();
    setOnlineRole(null);
    setOnlinePingMs(null);
    setOpponentDisconnected(false);
    setFfaOnlineRole(null);
    setFfaOnlinePingMs(null);
    setFfaHostDisconnected(false);
    setFfaOnlineRoster(null);
    setM16HostDisconnected(false);
    setM16AfkMessage(null);
    setM16Role('host');
    setM16SlotId(1);
    setM16RoomCode('');
    setM16HudState(null);
    setM16Result(null);
    setMode('MISSION_16C');
    setOutsideControlsOpen(false);
    setScreen('SELECT');
  }, [ffaNet, m16Net, net]);

  const handleOpenMission16Join = useCallback(() => {
    net.disconnect();
    ffaNet.disconnect();
    m16Net.disconnect();
    setOnlineRole(null);
    setOnlinePingMs(null);
    setOpponentDisconnected(false);
    setFfaOnlineRole(null);
    setFfaOnlinePingMs(null);
    setFfaHostDisconnected(false);
    setFfaOnlineRoster(null);
    setM16Role(null);
    setM16SlotId(2);
    setM16RoomCode('');
    setM16HostDisconnected(false);
    setM16AfkMessage(null);
    setOutsideControlsOpen(false);
    setMode('MISSION_16C');
    setScreen('M16_JOIN');
  }, [ffaNet, m16Net, net]);

  const handleM16GuestJoined = useCallback(
    (assignedSlotId: number, roomCode: string) => {
      setM16Role('guest');
      setM16SlotId(assignedSlotId);
      setM16RoomCode(roomCode);
      setM16HostDisconnected(false);
      setM16AfkMessage(null);
      setPendingM16InviteCode(null);
      clearInviteCodeFromUrl();
      setMode('MISSION_16C');
      setScreen('SELECT');
    },
    []
  );

  const handleOpenOnlineLobby = useCallback(() => {
    ffaNet.disconnect();
    setFfaOnlineRole(null);
    setFfaOnlinePingMs(null);
    setFfaHostDisconnected(false);
    setOutsideControlsOpen(false);
    setOpponentDisconnected(false);
    setOnlineRole(null);
    setOnlinePingMs(null);
    setScreen('ONLINE_LOBBY');
  }, [ffaNet]);

  const handleOpenFfaOnlineLobby = useCallback(() => {
    net.disconnect();
    setOnlineRole(null);
    setOnlinePingMs(null);
    setOpponentDisconnected(false);
    setOutsideControlsOpen(false);
    setFfaHostDisconnected(false);
    setFfaOnlineRole(null);
    setFfaOnlinePingMs(null);
    setFfaOnlineRoster(null);
    setFfaHumanPicks({});
    setFfaHumanPalettes({});
    setScreen('FFA_ONLINE_LOBBY');
  }, [net]);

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

  const handleFfaOnlineEnterSelect = useCallback(
    (
      role: OnlineRole,
      totalPlayers: number,
      humanSlots: number[],
      mySlotId: number
    ) => {
      setFfaOnlineRole(role);
      setFfaTotalPlayers(totalPlayers);
      setFfaHumanSlots(humanSlots);
      setFfaMySlotId(mySlotId);
      setFfaHumanPicks({});
      setFfaHumanPalettes({});
      setFfaOnlineRoster(null);
      setFfaHostDisconnected(false);
      setPendingFfaInviteCode(null);
      clearInviteCodeFromUrl();
      setMode('FFA_ONLINE');
      setScreen('SELECT');
    },
    []
  );

  const handleConfirmFighters = useCallback(
    (
      p1: FighterId,
      p2: FighterId | null,
      nextP1Palette: FighterPalette,
      nextP2Palette: FighterPalette
    ) => {
      setP1Fighter(p1);
      setP2Fighter(p2);
      setP1Palette(nextP1Palette);
      setP2Palette(nextP2Palette);
      setMatchResult(null);
      setHudState(null);
      setM16Result(null);
      setM16HudState(null);

      // Mission 16°C: Host creates Drop-In room immediately (zero waiting room!); Guest drops straight in!
      if (mode === 'MISSION_16C') {
        if (m16Role !== 'guest') {
          const code = m16Net.createRoom();
          setM16Role('host');
          setM16SlotId(1);
          setM16RoomCode(code);
        }
        setMatchSessionId((id) => id + 1);
        setScreen('PLAYING');
        return;
      }

      // Bonus Kwid modes skip Stage Select and go straight to arena_kwid.jpg
      if (mode === 'BONUS_1P' || mode === 'BONUS_2P') {
        setMatchSessionId((id) => id + 1);
        setScreen('PLAYING');
      } else {
        setScreen('STAGE_SELECT');
      }
    },
    [m16Net, m16Role, mode]
  );

  const handleConfirmStage = useCallback(
    (
      stageId: StageId,
      syncP1Palette?: FighterPalette,
      syncP2Palette?: FighterPalette
    ) => {
      setSelectedStage(stageId);
      if (syncP1Palette) setP1Palette(syncP1Palette);
      if (syncP2Palette) setP2Palette(syncP2Palette);
      setMatchResult(null);
      setHudState(null);
      setMatchSessionId((id) => id + 1);
      setScreen('PLAYING');
    },
    []
  );

  const handleRematch = useCallback(() => {
    if (mode === 'FFA_ONLINE' && ffaOnlineRole === 'host') {
      const activeHumans = [...ffaNet.humanSlots];
      const nextRoster = buildFfaOnlineRematchRoster(
        ffaTotalPlayers,
        activeHumans,
        ffaHumanPicks,
        ffaHumanPalettes
      );
      ffaNet.broadcast({
        type: 'ffa_start',
        stageId: selectedStage,
        roster: nextRoster,
        cpuDifficulty,
        totalPlayers: ffaTotalPlayers,
      });
      setFfaHumanSlots(activeHumans);
      setFfaOnlineRoster(nextRoster);
      setMatchResult(null);
      setHudState(null);
      setMatchSessionId((id) => id + 1);
      setScreen('PLAYING');
      return;
    }
    if (onlineRole === 'host') {
      const subMode: OnlineSubMode = mode === 'BONUS_2P' ? 'BONUS_2P' : 'PVP';
      net.send({
        type: 'start_match',
        mode: subMode,
        p1FighterId: p1Fighter,
        p2FighterId: p2Fighter ?? 'paulo',
        p1Palette,
        p2Palette,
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
  }, [
    cpuDifficulty,
    ffaHumanPalettes,
    ffaHumanPicks,
    ffaNet,
    ffaOnlineRole,
    ffaTotalPlayers,
    mode,
    net,
    onlineRole,
    p1Fighter,
    p1Palette,
    p2Fighter,
    p2Palette,
    selectedStage,
  ]);

  const handlePlayBonusFromVictory = useCallback(() => {
    if (onlineRole === 'host') {
      net.send({
        type: 'start_match',
        mode: 'BONUS_2P',
        p1FighterId: p1Fighter,
        p2FighterId: p2Fighter ?? 'paulo',
        p1Palette,
        p2Palette,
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
  }, [mode, net, onlineRole, p1Fighter, p1Palette, p2Fighter, p2Palette]);

  const handleChangeFightersFromVictory = useCallback(() => {
    if (mode === 'FFA_ONLINE' && ffaOnlineRole === 'host') {
      const activeHumans = [...ffaNet.humanSlots];
      ffaNet.broadcast({
        type: 'ffa_go_select',
        totalPlayers: ffaTotalPlayers,
        humanSlots: activeHumans,
        cpuDifficulty,
      });
      setFfaHumanSlots(activeHumans);
      setFfaHumanPicks({});
      setFfaHumanPalettes({});
      setFfaOnlineRoster(null);
      setMatchResult(null);
      setHudState(null);
      setScreen('SELECT');
      return;
    }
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
  }, [cpuDifficulty, ffaNet, ffaOnlineRole, ffaTotalPlayers, mode, net, onlineRole]);

  const activePaused =
    mode === 'MISSION_16C'
      ? Boolean(m16HudState?.paused)
      : Boolean(hudState?.paused);
  const activeShowCommandList =
    mode === 'MISSION_16C'
      ? Boolean(m16HudState?.showCommandList)
      : Boolean(hudState?.showCommandList);
  const isM16Continue =
    mode === 'MISSION_16C' && m16HudState?.phase === 'CONTINUE';
  const anyDisconnect =
    opponentDisconnected || ffaHostDisconnected || m16HostDisconnected;

  const isActiveCombat =
    screen === 'PLAYING' &&
    !activePaused &&
    !activeShowCommandList &&
    !isM16Continue &&
    !anyDisconnect;

  // Release any held virtual combat keys whenever entering a menu/pause overlay
  useEffect(() => {
    if (!isActiveCombat) {
      inputRef.current?.setLocalInputBlocked(true);
    } else {
      inputRef.current?.setLocalInputBlocked(false);
    }
  }, [isActiveCombat]);

  // Automatically close the controls layout editor if match unpauses, exits, or disconnects
  useEffect(() => {
    if (!activePaused || screen !== 'PLAYING' || anyDisconnect) {
      setIsEditingControls(false);
    }
  }, [activePaused, anyDisconnect, screen]);

  // Direct Combat HUD buttons (always control engine pause / ESPECIAIS)
  const handleHudSelect = useCallback(() => {
    sound.unlock();
    if (isEditingControlsRef.current) return;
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
    if (isEditingControlsRef.current) return;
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
    if (screen === 'PLAYING' && !anyDisconnect) {
      handleHudSelect();
      return;
    }
    if (
      (screen === 'TITLE' ||
        screen === 'FFA_SETUP' ||
        screen === 'FFA_ONLINE_LOBBY' ||
        screen === 'ONLINE_LOBBY' ||
        screen === 'M16_JOIN' ||
        screen === 'SELECT' ||
        screen === 'STAGE_SELECT') &&
      !anyDisconnect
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
  }, [anyDisconnect, handleHudSelect, screen]);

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
  // Edit Mode ("EDITAR CONTROLES"): Immediately reveals virtual controls over the paused screen even on PC!
  const isPortrait = viewportSize.h > viewportSize.w;
  const editingControlsActive =
    screen === 'PLAYING' && activePaused && isEditingControls && !anyDisconnect;
  const showPortraitDock =
    (screen !== 'LOADING' && touchControlsEnabled && isPortrait) ||
    (editingControlsActive && isPortrait);
  const showLandscapeOverlay =
    (screen === 'PLAYING' &&
      touchControlsEnabled &&
      !isPortrait &&
      !activePaused &&
      !activeShowCommandList &&
      !isM16Continue &&
      !anyDisconnect) ||
    (editingControlsActive && !isPortrait);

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

  const ffaOnlineSelectSession = useMemo<FfaOnlineSelectSession | null>(
    () =>
      mode === 'FFA_ONLINE' && ffaOnlineRole
        ? {
            role: ffaOnlineRole,
            net: ffaNet,
            mySlotId: ffaMySlotId,
            totalPlayers: ffaTotalPlayers,
            humanSlots: ffaHumanSlots,
            pingMs: ffaOnlinePingMs,
            onHostAllConfirmed: (picks, activeHumans, palettes) => {
              setFfaHumanPicks(picks);
              setFfaHumanPalettes(palettes);
              setFfaHumanSlots(activeHumans);
              if (picks[1]) setP1Fighter(picks[1]);
              if (palettes[1]) setP1Palette(palettes[1]);
              setScreen('STAGE_SELECT');
            },
            onGuestProceedStageSelect: (myFighterId, activeHumans, myPalette) => {
              setP1Fighter(myFighterId);
              setP1Palette(myPalette);
              setFfaHumanSlots(activeHumans);
              setScreen('STAGE_SELECT');
            },
          }
        : null,
    [
      ffaHumanSlots,
      ffaMySlotId,
      ffaNet,
      ffaOnlinePingMs,
      ffaOnlineRole,
      ffaTotalPlayers,
      mode,
    ]
  );

  const ffaOnlineStageSession = useMemo<FfaOnlineStageSession | null>(
    () =>
      mode === 'FFA_ONLINE' && ffaOnlineRole
        ? {
            role: ffaOnlineRole,
            net: ffaNet,
            mySlotId: ffaMySlotId,
            totalPlayers: ffaTotalPlayers,
            humanSlots: ffaHumanSlots,
            humanPicks: ffaHumanPicks,
            humanPalettes: ffaHumanPalettes,
            pingMs: ffaOnlinePingMs,
            onResolvedStart: (stageId, roster, total) => {
              setSelectedStage(stageId);
              setFfaOnlineRoster(roster);
              setFfaTotalPlayers(total);
              const mySlot = roster.find((r) => r.slotId === ffaMySlotId);
              if (mySlot) {
                setP1Fighter(mySlot.fighterId);
                setP1Palette(
                  mySlot.palette ?? (mySlot.colorVariant === 1 ? 'p2' : 'p1')
                );
              }
              if (ffaOnlineRole === 'guest') {
                setMatchResult(null);
                setHudState(null);
                setMatchSessionId((id) => id + 1);
                setScreen('PLAYING');
              }
            },
            onHostBackToSelect: () => {
              setScreen('SELECT');
            },
            onGuestBackToSelect: () => {
              setScreen('SELECT');
            },
          }
        : null,
    [
      ffaHumanPalettes,
      ffaHumanPicks,
      ffaHumanSlots,
      ffaMySlotId,
      ffaNet,
      ffaOnlinePingMs,
      ffaOnlineRole,
      ffaTotalPlayers,
      mode,
    ]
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
                onOpenFfaOnlineSoon={handleOpenFfaOnlineLobby}
                onStartMission16Host={handleStartMission16Host}
                onOpenMission16Join={handleOpenMission16Join}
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
                  ffaNet.disconnect();
                  setOnlineRole(null);
                  setOnlinePingMs(null);
                  setOpponentDisconnected(false);
                  setFfaOnlineRole(null);
                  setFfaOnlinePingMs(null);
                  setFfaHostDisconnected(false);
                  setFfaOnlineRoster(null);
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

            {/* FREE-FOR-ALL ONLINE P2P LOBBY (CRIAR / INGRESSAR, up to 8 players) */}
            {screen === 'FFA_ONLINE_LOBBY' && assets && (
              <FfaOnlineLobbyScreen
                assets={assets}
                ffaNet={ffaNet}
                cpuDifficulty={cpuDifficulty}
                initialJoinCode={pendingFfaInviteCode}
                onEnterSelect={handleFfaOnlineEnterSelect}
                onBack={exitFfaOnlineToTitle}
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

            {/* MISSION 16°C DROP-IN JOIN SCREEN */}
            {screen === 'M16_JOIN' && assets && (
              <Mission16JoinScreen
                assets={assets}
                m16Net={m16Net}
                initialJoinCode={pendingM16InviteCode}
                afkKickMessage={m16AfkMessage}
                onClearAfkMessage={() => setM16AfkMessage(null)}
                onJoined={handleM16GuestJoined}
                onBack={exitM16ToTitle}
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

            {/* CHARACTER SELECT SCREEN (Offline, 1v1 Online, FFA Online & Mission 16°C) */}
            {screen === 'SELECT' && assets && (
              <SelectScreen
                mode={mode}
                assets={assets}
                cpuDifficulty={cpuDifficulty}
                ffaPlayerCount={
                  mode === 'FFA_ONLINE' ? ffaTotalPlayers : ffaPlayerCount
                }
                onConfirm={handleConfirmFighters}
                onBack={
                  mode === 'MISSION_16C'
                    ? exitM16ToTitle
                    : mode === 'FFA_ONLINE' && ffaOnlineRole
                      ? exitFfaOnlineToTitle
                      : onlineRole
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
                ffaOnlineSession={ffaOnlineSelectSession}
                mission16Info={
                  mode === 'MISSION_16C'
                    ? {
                        role: m16Role ?? 'host',
                        slotId: m16SlotId,
                        roomCode: m16RoomCode || undefined,
                      }
                    : null
                }
                isOverlayOpen={outsideControlsOpen}
              />
            )}

            {/* STAGE SELECT SCREEN (1P vs CPU, PVP Local, PVP Online, FFA Offline & FFA Online) */}
            {screen === 'STAGE_SELECT' && assets && (
              <StageSelectScreen
                mode={mode}
                p1Fighter={p1Fighter}
                p2Fighter={p2Fighter}
                p1Palette={p1Palette}
                p2Palette={p2Palette}
                assets={assets}
                cpuDifficulty={cpuDifficulty}
                ffaPlayerCount={
                  mode === 'FFA_ONLINE' ? ffaTotalPlayers : ffaPlayerCount
                }
                onConfirmStage={handleConfirmStage}
                onBack={
                  mode === 'FFA_ONLINE'
                    ? ffaOnlineRole === 'guest'
                      ? exitFfaOnlineToTitle
                      : () => setScreen('SELECT')
                    : onlineRole === 'guest'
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
                ffaOnlineSession={ffaOnlineStageSession}
                isOverlayOpen={outsideControlsOpen}
              />
            )}

            {/* DEDICATED CONTROLES SCREEN OUTSIDE COMBAT */}
            {(screen === 'TITLE' ||
              screen === 'FFA_SETUP' ||
              screen === 'FFA_ONLINE_LOBBY' ||
              screen === 'ONLINE_LOBBY' ||
              screen === 'M16_JOIN' ||
              screen === 'SELECT' ||
              screen === 'STAGE_SELECT') &&
              outsideControlsOpen &&
              !anyDisconnect && (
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

                {mode === 'MISSION_16C' && m16HudState ? (
                  <Mission16Hud
                    hud={m16HudState}
                    assets={assets}
                    isFullscreen={isFullscreen}
                    onToggleFullscreen={toggleFullscreen}
                    isMuted={isMuted}
                    onToggleMute={toggleMute}
                    touchControlsEnabled={touchControlsEnabled}
                    onToggleTouchControls={toggleTouchControls}
                    onTriggerPause={handleHudPause}
                    onTriggerCommandList={handleHudSelect}
                    onContinue={() => {
                      const eng = engineRef.current;
                      if (eng instanceof Mission16Engine) {
                        eng.requestContinue();
                      }
                    }}
                    onExitToMenu={() => {
                      const eng = engineRef.current;
                      if (
                        m16HudState.phase === 'CONTINUE' &&
                        m16HudState.isHost &&
                        eng instanceof Mission16Engine
                      ) {
                        eng.giveUpToSummary();
                      } else {
                        exitM16ToTitle();
                      }
                    }}
                    virtualInputRef={uiVirtualInputRef}
                  />
                ) : (
                  hudState && (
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
                      onlineRole={
                        mode === 'FFA_ONLINE' ? ffaOnlineRole : onlineRole
                      }
                      onlinePingMs={
                        mode === 'FFA_ONLINE' ? ffaOnlinePingMs : onlinePingMs
                      }
                    />
                  )
                )}

                {activePaused && !anyDisconnect && !isEditingControls && (
                  <PauseOverlay
                    isOnline={Boolean(
                      onlineRole ||
                        (mode === 'FFA_ONLINE' && ffaOnlineRole) ||
                        mode === 'MISSION_16C'
                    )}
                    isOverlayOpen={pausedControlsOpen || isEditingControls}
                    onResume={() => {
                      setPausedControlsOpen(false);
                      setIsEditingControls(false);
                      engineRef.current?.setPaused(false);
                    }}
                    onRestart={() => {
                      setPausedControlsOpen(false);
                      setIsEditingControls(false);
                      engineRef.current?.restartMatch();
                    }}
                    onOpenControls={() => setPausedControlsOpen(true)}
                    onOpenEditControls={() => {
                      setPausedControlsOpen(false);
                      setIsEditingControls(true);
                    }}
                    onChangeFighters={() => {
                      setPausedControlsOpen(false);
                      setIsEditingControls(false);
                      setScreen('SELECT');
                    }}
                    onMainMenu={() => {
                      setPausedControlsOpen(false);
                      setIsEditingControls(false);
                      if (mode === 'MISSION_16C') {
                        exitM16ToTitle();
                      } else if (mode === 'FFA_ONLINE' && ffaOnlineRole) {
                        exitFfaOnlineToTitle();
                      } else if (onlineRole) {
                        exitOnlineToTitle();
                      } else {
                        setScreen('TITLE');
                      }
                    }}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}

                {activePaused &&
                  pausedControlsOpen &&
                  !isEditingControls &&
                  !anyDisconnect && (
                    <ControlsOverlay
                      isTouchMode={touchControlsEnabled}
                      closeLabel="VOLTAR"
                      onClose={() => setPausedControlsOpen(false)}
                      virtualInputRef={uiVirtualInputRef}
                    />
                  )}

                {activeShowCommandList && !anyDisconnect && (
                  <SpecialsOverlay
                    assets={assets}
                    isFfaMode={
                      mode === 'FFA_OFFLINE' ||
                      mode === 'FFA_ONLINE' ||
                      mode === 'MISSION_16C'
                    }
                    activeFighters={
                      mode === 'FFA_OFFLINE' ||
                      mode === 'FFA_ONLINE' ||
                      mode === 'MISSION_16C'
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
                isOnline={Boolean(
                  onlineRole || (mode === 'FFA_ONLINE' && ffaOnlineRole)
                )}
                isOnlineHost={
                  mode === 'FFA_ONLINE' ? ffaOnlineRole === 'host' : true
                }
                onRematch={handleRematch}
                onPlayBonus={handlePlayBonusFromVictory}
                onChangeFighters={handleChangeFightersFromVictory}
                onMainMenu={
                  mode === 'FFA_ONLINE' && ffaOnlineRole
                    ? exitFfaOnlineToTitle
                    : onlineRole
                      ? exitOnlineToTitle
                      : () => setScreen('TITLE')
                }
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* MISSION 16°C — ACT 1 RESULT / MVP SCOREBOARD */}
            {screen === 'M16_RESULT' && m16Result && assets && (
              <Mission16Act1ResultScreen
                result={m16Result}
                assets={assets}
                isHost={m16Role !== 'guest'}
                onPlayAgain={() => {
                  if (m16Role !== 'guest') {
                    m16Net.broadcast({ type: 'm16_restart_act' });
                    setM16Result(null);
                    setM16HudState(null);
                    setMatchSessionId((id) => id + 1);
                    setScreen('PLAYING');
                  }
                }}
                onMainMenu={exitM16ToTitle}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
                virtualInputRef={uiVirtualInputRef}
              />
            )}

            {/* DISCONNECTED OVERLAY (1v1 Opponent, FFA Online Host OR Mission 16°C Host disconnected) */}
            {anyDisconnect && (
              <OpponentDisconnectedOverlay
                title={
                  m16HostDisconnected || ffaHostDisconnected
                    ? 'HOST DESCONECTADO'
                    : 'OPONENTE DESCONECTADO'
                }
                message={
                  m16HostDisconnected
                    ? 'A CONEXAO P2P COM O HOST DA MISSAO 16°C FOI ENCERRADA.'
                    : ffaHostDisconnected
                      ? 'A CONEXAO P2P COM O HOST DA SALA FOI ENCERRADA.'
                      : 'A CONEXAO P2P COM O OUTRO JOGADOR FOI ENCERRADA.'
                }
                onReturnToMenu={
                  m16HostDisconnected
                    ? exitM16ToTitle
                    : ffaHostDisconnected
                      ? exitFfaOnlineToTitle
                      : exitOnlineToTitle
                }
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
            isEditing={editingControlsActive}
            onFinishEditing={() => setIsEditingControls(false)}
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
          isEditing={editingControlsActive}
          onFinishEditing={() => setIsEditingControls(false)}
        />
      )}

      {/* iOS Fullscreen Guide Modal (rendered at document.body via portal for true mobile fullscreen) */}
      <IOSInstallModal
        open={showIosFullscreenGuide}
        reason="fullscreen"
        onClose={() => setShowIosFullscreenGuide(false)}
      />
    </main>
  );
}

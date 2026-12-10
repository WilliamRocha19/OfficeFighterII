import { useCallback, useEffect, useRef, useState } from 'react';
import { CombatHud } from './components/CombatHud';
import { DuckStationControls } from './components/DuckStationControls';
import { CommandListOverlay, PauseOverlay } from './components/Overlays';
import { SelectScreen } from './components/SelectScreen';
import { TitleScreen } from './components/TitleScreen';
import { VictoryScreen } from './components/VictoryScreen';
import { OfficeFighterEngine } from './game/engine';
import { InputManager, PlayerActionKey } from './game/input';
import { sound } from './game/sound';
import { loadAndProcessAssets } from './game/spriteProcessor';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FighterId,
  GameAssets,
  GameMode,
  GraphicMode,
  MatchHudState,
  MatchResult,
  ScreenState,
  VirtualUiInputHandler,
} from './game/types';

const GRAPHIC_MODE_STORAGE_KEY = 'office_fighter_graphic_mode';

function readSavedGraphicMode(): GraphicMode {
  try {
    const saved = window.localStorage.getItem(GRAPHIC_MODE_STORAGE_KEY);
    return saved === '16bit' ? '16bit' : '32bit';
  } catch {
    return '32bit';
  }
}

function saveGraphicMode(mode: GraphicMode): void {
  try {
    window.localStorage.setItem(GRAPHIC_MODE_STORAGE_KEY, mode);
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

export default function App() {
  const [screen, setScreen] = useState<ScreenState>('LOADING');
  const [loadPct, setLoadPct] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Iniciando fliperama...');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [assets, setAssets] = useState<GameAssets | null>(null);

  const [mode, setMode] = useState<GameMode>('ARCADE_CPU');
  const [p1Fighter, setP1Fighter] = useState<FighterId>('will');
  const [p2Fighter, setP2Fighter] = useState<FighterId | null>('paulo');

  const [hudState, setHudState] = useState<MatchHudState | null>(null);
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null);
  const [titleCommandListOpen, setTitleCommandListOpen] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [graphicMode, setGraphicMode] = useState<GraphicMode>(() =>
    readSavedGraphicMode()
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
  const engineRef = useRef<OfficeFighterEngine | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const uiVirtualInputRef = useRef<VirtualUiInputHandler | null>(null);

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

  // Preload & process all 6 assets with Chroma Key + Auto-Slicing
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
        setScreen('TITLE');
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

  const handleChangeGraphicMode = useCallback((next: GraphicMode) => {
    setGraphicMode(next);
    saveGraphicMode(next);
    engineRef.current?.setGraphicMode(next);
  }, []);

  // Mount & run isolated 60fps Canvas combat engine when PLAYING
  useEffect(() => {
    if (screen !== 'PLAYING' || !assets || !canvasRef.current) return;

    const input = new InputManager();
    inputRef.current = input;

    const engine = new OfficeFighterEngine({
      canvas: canvasRef.current,
      assets,
      mode,
      graphicMode,
      p1Fighter,
      p2Fighter,
      input,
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
        if (engine.isShowingCommandList()) {
          engine.setShowCommandList(false);
          sound.menuBack();
          return;
        }
        if (!engine.isPaused()) {
          engine.setPaused(true);
          sound.menuSelect();
        }
      },
      onCommandList: () => {
        sound.unlock();
        const nextShow = !engine.isShowingCommandList();
        engine.setShowCommandList(nextShow);
        if (nextShow) sound.menuSelect();
        else sound.menuBack();
      },
    });

    engine.start();

    return () => {
      input.detach();
      engine.destroy();
      engineRef.current = null;
      inputRef.current = null;
    };
  }, [assets, graphicMode, mode, p1Fighter, p2Fighter, screen]);

  const handleSelectMode = useCallback((selected: GameMode) => {
    setMode(selected);
    setTitleCommandListOpen(false);
    setScreen('SELECT');
  }, []);

  const handleConfirmFighters = useCallback(
    (p1: FighterId, p2: FighterId | null) => {
      setP1Fighter(p1);
      setP2Fighter(p2);
      setMatchResult(null);
      setHudState(null);
      setScreen('PLAYING');
    },
    []
  );

  const handleRematch = useCallback(() => {
    setMatchResult(null);
    setHudState(null);
    setScreen('PLAYING');
  }, []);

  const handlePlayBonusFromVictory = useCallback(() => {
    const nextBonusMode: GameMode = mode === 'PVP' ? 'BONUS_2P' : 'BONUS_1P';
    setMode(nextBonusMode);
    setMatchResult(null);
    setHudState(null);
    setScreen('PLAYING');
  }, [mode]);

  const isActiveCombat =
    screen === 'PLAYING' && !hudState?.paused && !hudState?.showCommandList;

  // Release any held virtual combat keys whenever entering a menu/pause overlay
  useEffect(() => {
    if (!isActiveCombat) {
      inputRef.current?.clearAll();
    }
  }, [isActiveCombat]);

  // Direct Combat HUD buttons (always control engine pause/command list)
  const handleHudSelect = useCallback(() => {
    sound.unlock();
    const eng = engineRef.current;
    if (!eng) return;
    const next = !eng.isShowingCommandList();
    eng.setShowCommandList(next);
    if (next) sound.menuSelect();
    else sound.menuBack();
  }, []);

  const handleHudPause = useCallback(() => {
    sound.unlock();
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
  // - During active unpaused combat -> drives fighter physics & combat inputs
  // - On Title, Select, Pause, Command List, Victory -> drives UI navigation/confirm/cancel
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
    if (isActiveCombat) {
      handleHudSelect();
    } else {
      uiVirtualInputRef.current?.('select', true);
      uiVirtualInputRef.current?.('select', false);
    }
  }, [handleHudSelect, isActiveCombat]);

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
    !hudState?.showCommandList;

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
              <>
                <TitleScreen
                  assets={assets}
                  graphicMode={graphicMode}
                  onChangeGraphicMode={handleChangeGraphicMode}
                  onSelectMode={handleSelectMode}
                  onOpenCommandList={() => setTitleCommandListOpen(true)}
                  isOverlayOpen={titleCommandListOpen}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                  isMuted={isMuted}
                  onToggleMute={toggleMute}
                  touchControlsEnabled={touchControlsEnabled}
                  onToggleTouchControls={toggleTouchControls}
                  virtualInputRef={uiVirtualInputRef}
                />
                {titleCommandListOpen && (
                  <CommandListOverlay
                    closeOnShift
                    onClose={() => setTitleCommandListOpen(false)}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}
              </>
            )}

            {/* CHARACTER SELECT SCREEN */}
            {screen === 'SELECT' && assets && (
              <SelectScreen
                mode={mode}
                assets={assets}
                graphicMode={graphicMode}
                onConfirm={handleConfirmFighters}
                onBack={() => setScreen('TITLE')}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
                touchControlsEnabled={touchControlsEnabled}
                onToggleTouchControls={toggleTouchControls}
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
                  className="w-full h-full block pixelated"
                />

                {hudState && (
                  <CombatHud
                    hud={hudState}
                    assets={assets}
                    graphicMode={graphicMode}
                    isFullscreen={isFullscreen}
                    onToggleFullscreen={toggleFullscreen}
                    isMuted={isMuted}
                    onToggleMute={toggleMute}
                    touchControlsEnabled={touchControlsEnabled}
                    onToggleTouchControls={toggleTouchControls}
                    onTriggerPause={handleHudPause}
                    onTriggerCommandList={handleHudSelect}
                  />
                )}

                {hudState?.paused && (
                  <PauseOverlay
                    onResume={() => engineRef.current?.setPaused(false)}
                    onRestart={() => engineRef.current?.restartMatch()}
                    onChangeFighters={() => setScreen('SELECT')}
                    onMainMenu={() => setScreen('TITLE')}
                    virtualInputRef={uiVirtualInputRef}
                  />
                )}

                {hudState?.showCommandList && (
                  <CommandListOverlay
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
                graphicMode={graphicMode}
                onRematch={handleRematch}
                onPlayBonus={handlePlayBonusFromVictory}
                onChangeFighters={() => setScreen('SELECT')}
                onMainMenu={() => setScreen('TITLE')}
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

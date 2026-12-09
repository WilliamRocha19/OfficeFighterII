import { useCallback, useEffect, useRef, useState } from 'react';
import { CombatHud } from './components/CombatHud';
import { CommandListOverlay, PauseOverlay } from './components/Overlays';
import { SelectScreen } from './components/SelectScreen';
import { TitleScreen } from './components/TitleScreen';
import { VictoryScreen } from './components/VictoryScreen';
import { OfficeFighterEngine } from './game/engine';
import { InputManager } from './game/input';
import { sound } from './game/sound';
import { loadAndProcessAssets } from './game/spriteProcessor';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FighterId,
  GameAssets,
  GameMode,
  MatchHudState,
  MatchResult,
  ScreenState,
} from './game/types';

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
  const [stageScale, setStageScale] = useState(() => {
    if (typeof window === 'undefined') return 1;
    const vv = window.visualViewport;
    const vw = Math.max(1, (vv ? vv.width : window.innerWidth) - 2);
    const vh = Math.max(1, (vv ? vv.height : window.innerHeight) - 2);
    return Math.min(vw / CANVAS_WIDTH, vh / CANVAS_HEIGHT);
  });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OfficeFighterEngine | null>(null);
  const inputRef = useRef<InputManager | null>(null);

  // Measure actual visible mobile/desktop viewport (including visualViewport & safe-area)
  // and uniformly scale the exact 1280x720 arcade stage
  useEffect(() => {
    let orientTimeout: number | null = null;

    const updateScale = () => {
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
        // Subtract 2px safety margin so borders never clip on sub-pixel mobile DPR
        const safeW = Math.max(1, vw - 2);
        const safeH = Math.max(1, vh - 2);
        setStageScale(Math.min(safeW / CANVAS_WIDTH, safeH / CANVAS_HEIGHT));
      }
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    const handleOrientation = () => {
      updateScale();
      if (orientTimeout !== null) window.clearTimeout(orientTimeout);
      orientTimeout = window.setTimeout(updateScale, 180);
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    if (viewportRef.current) ro.observe(viewportRef.current);
    window.addEventListener('resize', updateScale);
    window.addEventListener('orientationchange', handleOrientation);
    window.visualViewport?.addEventListener('resize', updateScale);
    window.visualViewport?.addEventListener('scroll', updateScale);
    document.addEventListener('fullscreenchange', handleOrientation);

    return () => {
      if (orientTimeout !== null) window.clearTimeout(orientTimeout);
      ro.disconnect();
      window.removeEventListener('resize', updateScale);
      window.removeEventListener('orientationchange', handleOrientation);
      window.visualViewport?.removeEventListener('resize', updateScale);
      window.visualViewport?.removeEventListener('scroll', updateScale);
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

  // Mount & run isolated 60fps Canvas combat engine when PLAYING
  useEffect(() => {
    if (screen !== 'PLAYING' || !assets || !canvasRef.current) return;

    const input = new InputManager();
    inputRef.current = input;

    const engine = new OfficeFighterEngine({
      canvas: canvasRef.current,
      assets,
      mode,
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
        // Only open pause here; PauseOverlay handles Enter when already paused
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
  }, [assets, mode, p1Fighter, p2Fighter, screen]);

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

  const scaledW = Math.max(1, Math.floor(CANVAS_WIDTH * stageScale));
  const scaledH = Math.max(1, Math.floor(CANVAS_HEIGHT * stageScale));

  return (
    <main
      className="fixed inset-0 w-full h-[100dvh] bg-[#05070d] overflow-hidden"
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
        className="w-full h-full flex items-center justify-center overflow-hidden"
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
              <h1 className="font-arcade text-3xl text-amber-300 arcade-text-shadow mb-3">
                OFFICE FIGHTER II
              </h1>
              <p className="font-ui text-lg text-sky-300 font-bold mb-8">
                A BATALHA DA MESA ÚNICA
              </p>

              {loadError ? (
                <div className="max-w-lg bg-red-950/90 border-2 border-red-500 p-5 font-ui text-base text-red-200">
                  {loadError}
                </div>
              ) : (
                <div className="w-[480px]">
                  <div className="w-full h-6 bg-slate-900 border-2 border-amber-400 p-0.5 mb-2.5">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-orange-500 transition-[width] duration-150"
                      style={{ width: `${loadPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-ui text-sm text-slate-300 tabular-nums">
                    <span>{loadLabel}</span>
                    <span>{loadPct}%</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TITLE SCREEN */}
          {screen === 'TITLE' && (
            <>
              <TitleScreen
                onSelectMode={handleSelectMode}
                onOpenCommandList={() => setTitleCommandListOpen(true)}
                isOverlayOpen={titleCommandListOpen}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                isMuted={isMuted}
                onToggleMute={toggleMute}
              />
              {titleCommandListOpen && (
                <CommandListOverlay
                  closeOnShift
                  onClose={() => setTitleCommandListOpen(false)}
                />
              )}
            </>
          )}

          {/* CHARACTER SELECT SCREEN */}
          {screen === 'SELECT' && assets && (
            <SelectScreen
              mode={mode}
              assets={assets}
              onConfirm={handleConfirmFighters}
              onBack={() => setScreen('TITLE')}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
              isMuted={isMuted}
              onToggleMute={toggleMute}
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
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                  isMuted={isMuted}
                  onToggleMute={toggleMute}
                  onTriggerPause={() => {
                    sound.unlock();
                    engineRef.current?.setPaused(!engineRef.current.isPaused());
                  }}
                  onTriggerCommandList={() => {
                    sound.unlock();
                    engineRef.current?.setShowCommandList(
                      !engineRef.current.isShowingCommandList()
                    );
                  }}
                />
              )}

              {hudState?.paused && (
                <PauseOverlay
                  onResume={() => engineRef.current?.setPaused(false)}
                  onRestart={() => engineRef.current?.restartMatch()}
                  onChangeFighters={() => setScreen('SELECT')}
                  onMainMenu={() => setScreen('TITLE')}
                />
              )}

              {hudState?.showCommandList && (
                <CommandListOverlay
                  onClose={() => engineRef.current?.setShowCommandList(false)}
                />
              )}
            </div>
          )}

          {/* VICTORY / BONUS RESULT SCREEN */}
          {screen === 'VICTORY' && matchResult && assets && (
            <VictoryScreen
              result={matchResult}
              assets={assets}
              onRematch={handleRematch}
              onPlayBonus={handlePlayBonusFromVictory}
              onChangeFighters={() => setScreen('SELECT')}
              onMainMenu={() => setScreen('TITLE')}
            />
          )}
          </div>
        </div>
      </div>
    </main>
  );
}

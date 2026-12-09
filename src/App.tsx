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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<OfficeFighterEngine | null>(null);
  const inputRef = useRef<InputManager | null>(null);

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

  return (
    <main className="w-screen h-screen bg-[#05070d] flex items-center justify-center overflow-hidden">
      {/* Responsive 16:9 Arcade Viewport Container (1280x720 logical aspect ratio) */}
      <div
        className="relative bg-black shadow-[0_0_50px_rgba(0,0,0,0.95)] border border-slate-800 overflow-hidden"
        style={{
          width: 'min(100vw, calc(100vh * 16 / 9))',
          height: 'min(100vh, calc(100vw * 9 / 16))',
        }}
      >
        {/* LOADING SCREEN */}
        {screen === 'LOADING' && (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#070b18] p-8 text-center">
            <h1 className="font-arcade text-xl sm:text-2xl text-amber-300 arcade-text-shadow mb-2">
              OFFICE FIGHTER II
            </h1>
            <p className="font-ui text-sm text-sky-300 font-bold mb-6">
              A BATALHA DA MESA ÚNICA
            </p>

            {loadError ? (
              <div className="max-w-md bg-red-950/90 border-2 border-red-500 p-4 font-ui text-sm text-red-200">
                {loadError}
              </div>
            ) : (
              <div className="w-full max-w-[420px]">
                <div className="w-full h-5 bg-slate-900 border-2 border-amber-400 p-0.5 mb-2">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-orange-500 transition-[width] duration-150"
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between font-ui text-xs text-slate-300 tabular-nums">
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
    </main>
  );
}

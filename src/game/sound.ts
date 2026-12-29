// Pure Web Audio API 90s Arcade Sound Synthesizer (no external audio files)
import type { SfxEventName } from './types';

class RetroSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.noiseBuffer && this.ctx) {
      const length = this.ctx.sampleRate * 1.5;
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }

    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.ensureContext();
      this.menuMove();
    }
    return this.muted;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, freqEnd),
        now + duration
      );
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private playNoise(
    duration: number,
    volume: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    delay = 0,
    q = 1
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, freqEnd),
        now + duration
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public menuMove(): void {
    this.playTone(520, 740, 0.055, 'square', 0.09);
  }

  public menuSelect(): void {
    this.playTone(440, 660, 0.07, 'square', 0.11, 0);
    this.playTone(660, 1040, 0.12, 'square', 0.11, 0.06);
  }

  public menuBack(): void {
    this.playTone(420, 220, 0.09, 'square', 0.09);
  }

  public paletteSwap(): void {
    // Crisp 90s arcade CPS-2 costume/color swap blip
    this.playTone(620, 930, 0.055, 'square', 0.1, 0);
    this.playTone(930, 1320, 0.065, 'triangle', 0.11, 0.035);
  }

  public keypadDigit(digit: number): void {
    // Crisp tactile arcade numeric keypad blip with subtle pitch per digit (0-9)
    const baseFreq = 520 + (digit % 10) * 34;
    this.playTone(baseFreq, baseFreq * 1.18, 0.048, 'square', 0.095, 0);
  }

  public keypadBackspace(): void {
    // Distinct quick descending click for backspace (⌫)
    this.playTone(360, 190, 0.075, 'square', 0.1, 0);
  }

  public keypadConfirm(): void {
    // Distinct arcade rising 2-tone confirm chime for OK
    this.playTone(587.33, 587.33, 0.065, 'square', 0.12, 0);
    this.playTone(880, 1174.66, 0.13, 'square', 0.13, 0.055);
  }

  public selectLocked(): void {
    // Classic arcade denied buzzer when attempting to lock a '?' slot
    this.playTone(160, 120, 0.09, 'sawtooth', 0.16, 0);
    this.playTone(125, 95, 0.11, 'sawtooth', 0.15, 0.07);
  }

  public selectConfirm(): void {
    // Epic Street Fighter Alpha 3 style lock-in chime + sub impact
    this.playTone(165, 65, 0.24, 'sawtooth', 0.2, 0);
    this.playTone(523.25, 523.25, 0.09, 'square', 0.14, 0);
    this.playTone(659.25, 659.25, 0.09, 'square', 0.14, 0.055);
    this.playTone(783.99, 1046.5, 0.22, 'square', 0.16, 0.11);
    this.playTone(1046.5, 1318.5, 0.24, 'triangle', 0.14, 0.16);
  }

  public secretUnlock(): void {
    // Iconic 90s arcade secret code chime (golden ascending arpeggio + sparkle)
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    notes.forEach((freq, i) => {
      const t = i * 0.055;
      this.playTone(freq, freq * 1.01, 0.14, 'square', 0.13, t);
      this.playTone(freq * 0.5, freq * 0.5, 0.16, 'triangle', 0.1, t);
    });
    this.playTone(1046.5, 2093.0, 0.32, 'triangle', 0.12, 0.36);
  }

  public whiff(): void {
    this.playNoise(0.08, 0.1, 'bandpass', 1800, 500, 0, 1.5);
  }

  public jump(): void {
    this.playTone(170, 460, 0.13, 'triangle', 0.12);
  }

  public land(): void {
    this.playTone(110, 48, 0.07, 'triangle', 0.1);
  }

  public punchHit(): void {
    this.playTone(220, 65, 0.1, 'sawtooth', 0.22);
    this.playNoise(0.085, 0.24, 'lowpass', 2400, 420);
  }

  public kickHit(): void {
    this.playTone(280, 55, 0.13, 'square', 0.2);
    this.playNoise(0.11, 0.28, 'bandpass', 1800, 320, 0, 0.9);
  }

  public heavyHit(): void {
    this.playTone(170, 34, 0.24, 'sawtooth', 0.3);
    this.playTone(420, 90, 0.16, 'square', 0.18);
    this.playNoise(0.22, 0.36, 'lowpass', 3200, 220);
  }

  public block(): void {
    this.playTone(680, 320, 0.08, 'square', 0.16);
    this.playTone(960, 600, 0.05, 'triangle', 0.12);
    this.playNoise(0.05, 0.14, 'highpass', 2200, 1800);
  }

  public broomSweep(): void {
    // Rapid sweeping brush bursts + turbo whoosh
    for (let i = 0; i < 4; i++) {
      this.playNoise(0.11, 0.2, 'bandpass', 2600, 650, i * 0.095, 1.6);
      this.playTone(280 + i * 60, 140, 0.09, 'sawtooth', 0.08, i * 0.095);
    }
  }

  public superFlash(): void {
    // Classic 90s Capcom super freeze dramatic chime
    this.playTone(140, 45, 0.35, 'sawtooth', 0.22, 0);
    this.playTone(523.25, 1046.5, 0.22, 'square', 0.16, 0.02);
    this.playTone(783.99, 1567.98, 0.28, 'triangle', 0.18, 0.08);
    this.playNoise(0.28, 0.18, 'highpass', 1500, 4800, 0.04);
  }

  public pigeonFlock(): void {
    // Chaotic chirping coos + flapping wing noise bursts
    const notes = [920, 1240, 860, 1380, 1020, 1480];
    notes.forEach((f, idx) => {
      const t = idx * 0.11;
      this.playTone(f, f * 0.68, 0.09, 'triangle', 0.13, t);
      this.playTone(f * 0.72, f * 1.15, 0.07, 'sine', 0.09, t + 0.05);
      this.playNoise(0.09, 0.16, 'bandpass', 1400, 420, t, 2.2);
    });
  }

  public pptSlide(): void {
    // Projector click + rapid laser slide whoosh
    this.playTone(1350, 920, 0.04, 'square', 0.11, 0);
    this.playTone(460, 1180, 0.1, 'sawtooth', 0.12, 0.02);
    this.playNoise(0.11, 0.14, 'highpass', 2400, 900, 0.02);
  }

  public churrasFire(): void {
    // Roaring BBQ flame pillars + fiery crackle
    for (let i = 0; i < 3; i++) {
      const t = i * 0.16;
      this.playNoise(0.42, 0.3, 'lowpass', 1400, 180, t);
      this.playNoise(0.28, 0.16, 'bandpass', 3200, 1100, t + 0.05, 1.8);
      this.playTone(130, 38, 0.34, 'sawtooth', 0.22, t);
    }
  }

  public kwidHit(heavy = false): void {
    // Metallic body dent + shattering car glass tinkle
    this.playTone(heavy ? 185 : 260, 52, heavy ? 0.19 : 0.12, 'sawtooth', heavy ? 0.28 : 0.2);
    this.playTone(840, 410, 0.08, 'square', 0.12);
    this.playNoise(heavy ? 0.18 : 0.1, heavy ? 0.3 : 0.2, 'bandpass', 2800, 620, 0, 1.4);
    // Glass shards
    this.playTone(2600 + Math.random() * 900, 1800, 0.05, 'triangle', 0.09, 0.03);
    this.playTone(3400 + Math.random() * 900, 2100, 0.06, 'sine', 0.07, 0.065);
  }

  public kwidExplode(): void {
    this.playNoise(0.75, 0.38, 'lowpass', 1800, 90, 0);
    this.playTone(140, 24, 0.65, 'sawtooth', 0.34, 0);
    this.playTone(320, 55, 0.45, 'square', 0.22, 0.08);
    for (let i = 0; i < 5; i++) {
      this.playTone(2200 + i * 340, 1100, 0.08, 'triangle', 0.08, 0.08 + i * 0.06);
    }
  }

  public roundAnnounce(): void {
    this.playTone(330, 330, 0.12, 'square', 0.12, 0);
    this.playTone(440, 440, 0.18, 'square', 0.13, 0.13);
  }

  public fightAnnounce(): void {
    this.playTone(523.25, 523.25, 0.08, 'square', 0.15, 0);
    this.playTone(659.25, 659.25, 0.08, 'square', 0.15, 0.08);
    this.playTone(783.99, 1046.5, 0.24, 'sawtooth', 0.18, 0.16);
  }

  public koFanfare(): void {
    // Dramatic arcade K.O. boom + descending echo
    this.playTone(180, 32, 0.55, 'sawtooth', 0.34, 0);
    this.playNoise(0.45, 0.35, 'lowpass', 2200, 160, 0);
    this.playTone(523.25, 392, 0.18, 'square', 0.14, 0.25);
    this.playTone(392, 261.63, 0.35, 'square', 0.14, 0.44);
  }

  public victoryFanfare(): void {
    const melody = [
      { f: 523.25, d: 0.12, t: 0 },
      { f: 659.25, d: 0.12, t: 0.12 },
      { f: 783.99, d: 0.12, t: 0.24 },
      { f: 1046.5, d: 0.32, t: 0.36 },
      { f: 783.99, d: 0.12, t: 0.68 },
      { f: 1046.5, d: 0.42, t: 0.8 },
    ];
    for (const n of melody) {
      this.playTone(n.f, n.f, n.d, 'square', 0.13, n.t);
      this.playTone(n.f * 0.5, n.f * 0.5, n.d, 'triangle', 0.1, n.t);
    }
  }

  public fluteMelody(): void {
    // Pied-piper rapid retro flute arpeggio (Gabriel Especial 1)
    const notes = [880, 1046.5, 1174.66, 1318.5, 1567.98, 1318.5, 1760];
    notes.forEach((f, idx) => {
      const t = idx * 0.06;
      this.playTone(f, f * 1.015, 0.075, 'sine', 0.14, t);
      this.playTone(f * 2, f * 2, 0.05, 'triangle', 0.04, t);
    });
  }

  public ratSqueak(): void {
    // Quick sharp rat squeak + scurry
    const base = 1750 + Math.random() * 450;
    this.playTone(base, base * 1.38, 0.055, 'triangle', 0.11, 0);
    this.playTone(base * 1.25, base * 0.85, 0.05, 'sine', 0.08, 0.045);
  }

  public miguelBarkDash(): void {
    // Energetic high-tempo small dog double bark + turbo dash whoosh (Gabriel Super)
    this.playTone(540, 820, 0.06, 'sawtooth', 0.17, 0);
    this.playTone(790, 420, 0.065, 'square', 0.13, 0.045);
    this.playTone(620, 960, 0.07, 'sawtooth', 0.18, 0.14);
    this.playTone(900, 460, 0.075, 'square', 0.14, 0.19);
    this.playNoise(0.28, 0.2, 'bandpass', 2400, 620, 0.06, 1.5);
  }

  public stampSlam(): void {
    // Heavy dry desk/rubber stamp THUNK + sharp impact snap (Caio Especial 1)
    this.playTone(150, 32, 0.22, 'sawtooth', 0.34, 0);
    this.playTone(95, 28, 0.25, 'triangle', 0.32, 0);
    this.playNoise(0.16, 0.34, 'lowpass', 1600, 180, 0);
    this.playTone(460, 140, 0.06, 'square', 0.16, 0);
  }

  public whirlpoolWash(): void {
    // Industrial washer spin + rushing water vortex + soap bubble pops (Caio Super)
    this.playNoise(0.95, 0.24, 'bandpass', 520, 1950, 0, 1.4);
    this.playNoise(0.75, 0.2, 'bandpass', 1800, 420, 0.55, 1.2);
    this.playTone(85, 165, 0.65, 'sawtooth', 0.15, 0);
    const bubbles = [520, 740, 960, 680, 1120, 880, 1280];
    bubbles.forEach((f, idx) => {
      this.playTone(f, f * 1.65, 0.065, 'sine', 0.11, 0.1 + idx * 0.14);
    });
  }

  public cctvLockBeep(): void {
    // Smartphone tap + triple high-pitched electronic CCTV target lock-on beeps (Edgar Especial 1)
    this.playTone(980, 1220, 0.04, 'square', 0.12, 0);
    this.playTone(1560, 1560, 0.055, 'square', 0.14, 0.08);
    this.playTone(1760, 1760, 0.055, 'square', 0.14, 0.18);
    this.playTone(2240, 2240, 0.085, 'square', 0.16, 0.28);
  }

  public laserBlast(): void {
    // Crisp arcade red CCTV laser shot
    this.playTone(2150, 260, 0.15, 'sawtooth', 0.2, 0);
    this.playTone(1480, 190, 0.12, 'square', 0.14, 0.01);
    this.playNoise(0.08, 0.15, 'highpass', 2400, 900, 0);
  }

  public carameloCharge(): void {
    // Fierce Caramelo dog bark + belt snap + unstoppable dash whoosh (Edgar Super)
    this.playTone(340, 560, 0.075, 'sawtooth', 0.22, 0);
    this.playTone(520, 220, 0.085, 'sawtooth', 0.2, 0.06);
    this.playTone(390, 640, 0.08, 'sawtooth', 0.22, 0.18);
    this.playTone(600, 250, 0.09, 'square', 0.16, 0.24);
    this.playNoise(0.35, 0.24, 'bandpass', 1900, 420, 0.1, 1.3);
  }

  public toFracoScream(): void {
    // Iconic 2-tone shrill guinea-fowl "tô-fraco!" cry + sonic wave resonance (Angolek Especial 1)
    this.playTone(1380, 1860, 0.085, 'square', 0.17, 0);
    this.playTone(1720, 2180, 0.06, 'sawtooth', 0.11, 0.01);
    this.playTone(2180, 1420, 0.11, 'square', 0.19, 0.1);
    this.playTone(1460, 2320, 0.14, 'sawtooth', 0.16, 0.19);
    // Sonic ring pulse sweep
    this.playTone(980, 420, 0.24, 'triangle', 0.16, 0.08);
    this.playNoise(0.2, 0.16, 'bandpass', 3200, 1100, 0.08, 2.2);
  }

  public vooRasanteDive(): void {
    // High-speed aerodynamic turbine wind rush + sharp wing burst (Angolek Super)
    this.playNoise(0.32, 0.26, 'bandpass', 620, 2900, 0, 1.4);
    this.playNoise(0.45, 0.28, 'bandpass', 2700, 780, 0.24, 1.3);
    this.playTone(420, 1180, 0.22, 'sawtooth', 0.16, 0.02);
    this.playTone(1120, 520, 0.34, 'triangle', 0.15, 0.22);
    this.playTone(1650, 2150, 0.07, 'square', 0.12, 0.04);
  }

  public evictionWave(): void {
    // Crisp heavy stamp/notice slap + sweeping paper shockwave (Vini Especial 1)
    this.playTone(175, 42, 0.16, 'sawtooth', 0.28, 0);
    this.playNoise(0.09, 0.3, 'highpass', 1600, 3400, 0);
    this.playTone(540, 180, 0.26, 'sawtooth', 0.18, 0.04);
    this.playNoise(0.28, 0.24, 'bandpass', 2600, 520, 0.04, 1.4);
    this.playTone(320, 95, 0.24, 'triangle', 0.16, 0.08);
  }

  public habiteseBuild(): void {
    // 4 rapid dry brick-laying / construction thuds (Vini Super — Phase 2)
    const times = [0, 0.115, 0.23, 0.345];
    times.forEach((t, idx) => {
      const pitch = 210 + idx * 38;
      this.playTone(pitch, 72, 0.085, 'square', 0.2, t);
      this.playTone(pitch * 0.65, 48, 0.09, 'triangle', 0.22, t);
      this.playNoise(0.065, 0.22, 'bandpass', 1500 + idx * 240, 420, t, 1.5);
    });
  }

  public habiteseExplode(): void {
    // Deep demolition blast + crumbling brick & tile rubble scatter (Vini Super — Phase 3)
    this.playTone(155, 26, 0.56, 'sawtooth', 0.34, 0);
    this.playTone(92, 24, 0.5, 'triangle', 0.3, 0);
    this.playNoise(0.62, 0.36, 'lowpass', 2100, 110, 0);
    this.playNoise(0.38, 0.22, 'bandpass', 2600, 580, 0.08, 1.2);
    for (let i = 0; i < 4; i++) {
      this.playTone(480 - i * 65, 110, 0.07, 'square', 0.11, 0.07 + i * 0.065);
    }
  }

  public tenthHourSiren(): void {
    // Dramatic retro corporate emergency siren + low structural rumble (10ª HORA! activation)
    this.playTone(110, 48, 0.55, 'sawtooth', 0.26, 0);
    this.playNoise(0.45, 0.2, 'lowpass', 900, 140, 0);
    // Triple alternating urgent arcade alarm klaxon sweeps
    const cycles = [0, 0.34, 0.68];
    cycles.forEach((t) => {
      this.playTone(620, 980, 0.17, 'square', 0.18, t);
      this.playTone(625, 985, 0.17, 'sawtooth', 0.12, t);
      this.playTone(980, 540, 0.16, 'square', 0.16, t + 0.17);
    });
    // Final tense accent sting
    this.playTone(880, 1175, 0.2, 'square', 0.17, 1.02);
    this.playTone(130, 52, 0.28, 'triangle', 0.22, 1.02);
  }

  public tenthHourPulse(): void {
    // Discreet crisp retro warning heartbeat/pulse on each 1-HP/sec drain tick
    this.playTone(540, 380, 0.065, 'square', 0.09, 0);
    this.playTone(145, 78, 0.085, 'triangle', 0.11, 0);
  }

  public miguelCodeSolo(): void {
    // Rapid mechanical keyboard clicks + catchy 16-bit synth riff (Miguel Especial 1 — Solo de Código)
    for (let i = 0; i < 6; i++) {
      const t = i * 0.032;
      this.playNoise(0.022, 0.18, 'highpass', 3200 + (i % 3) * 600, 1800, t);
      this.playTone(1450 + (i % 4) * 180, 920, 0.025, 'square', 0.08, t);
    }
    const riff = [523.25, 659.25, 783.99, 1046.5, 987.77, 1318.51];
    riff.forEach((freq, idx) => {
      const t = 0.07 + idx * 0.06;
      this.playTone(freq, freq * 1.01, 0.075, 'square', 0.15, t);
      this.playTone(freq * 0.5, freq * 0.5, 0.08, 'sawtooth', 0.09, t);
    });
  }

  public miguelCaffeineCap(): void {
    // Metallic flask cap POP + energetic hot coffee splash (Miguel Super — Phase 1)
    this.playTone(280, 920, 0.07, 'triangle', 0.22, 0);
    this.playTone(1120, 480, 0.065, 'square', 0.14, 0.025);
    this.playNoise(0.14, 0.22, 'bandpass', 2400, 780, 0.03, 1.3);
  }

  public miguelCaffeineAura(): void {
    // Rising Super-Saiyan golden energy aura swell + electric crackle (Miguel Super — Power-Up)
    this.playTone(130, 560, 0.42, 'sawtooth', 0.22, 0);
    this.playTone(260, 1120, 0.44, 'triangle', 0.18, 0.04);
    this.playNoise(0.46, 0.26, 'bandpass', 680, 3200, 0, 1.2);
    this.playTone(780, 1560, 0.22, 'square', 0.12, 0.18);
  }

  public miguelCaffeinePunch(): void {
    // Heavy electrified golden dash punch impact (Miguel Super — 4-hit barrage)
    this.playTone(210, 42, 0.16, 'sawtooth', 0.28, 0);
    this.playTone(760, 220, 0.11, 'square', 0.17, 0);
    this.playNoise(0.14, 0.28, 'bandpass', 2600, 380, 0, 1.1);
  }

  public superArmorHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Dry metallic clang (inharmonic square + triangle ring)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    const gain2 = ctx.createGain();
    osc1.type = 'square';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(920, t);
    osc1.frequency.exponentialRampToValueAtTime(340, t + 0.085);
    osc2.frequency.setValueAtTime(1420, t);
    osc2.frequency.exponentialRampToValueAtTime(590, t + 0.095);

    gain1.gain.setValueAtTime(0.18, t);
    gain1.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    gain2.gain.setValueAtTime(0.14, t);
    gain2.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

    osc1.connect(gain1).connect(ctx.destination);
    osc2.connect(gain2).connect(ctx.destination);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + 0.1);
    osc2.stop(t + 0.115);

    // Heavy dull armor thud beneath the clang
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(165, t);
    thud.frequency.exponentialRampToValueAtTime(58, t + 0.08);
    thudGain.gain.setValueAtTime(0.24, t);
    thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    thud.connect(thudGain).connect(ctx.destination);
    thud.start(t);
    thud.stop(t + 0.09);
  }

  public elevatorDing(): void {
    // Classic bright metallic elevator bell "DING!" (2 harmonics + subtle chime tail)
    this.playTone(1318.51, 1318.51, 0.55, 'sine', 0.22, 0);
    this.playTone(2637.02, 2637.02, 0.36, 'triangle', 0.11, 0);
    this.playTone(1975.53, 1975.53, 0.2, 'sine', 0.06, 0.015);
  }

  public dasherAlert(): void {
    // Urgent arcade "!" warning double-chirp before Dasher squeegee charge
    this.playTone(980, 1480, 0.07, 'square', 0.16, 0);
    this.playTone(1480, 1960, 0.1, 'square', 0.18, 0.085);
  }

  public glassShatter(): void {
    // Dramatic 5th-floor window shatter burst + high crystalline shards
    this.playNoise(0.45, 0.34, 'highpass', 2400, 900, 0);
    this.playNoise(0.28, 0.24, 'bandpass', 4200, 1600, 0.04, 1.3);
    this.playTone(180, 42, 0.26, 'sawtooth', 0.24, 0);
    const shardFreqs = [3600, 2900, 4100, 2450, 3300, 4500, 2750];
    shardFreqs.forEach((f, i) => {
      this.playTone(f, f * 0.62, 0.065, 'triangle', 0.1, 0.02 + i * 0.04);
    });
  }

  public reviveChime(): void {
    // Warm heroic rising 4-note revive fanfare
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, f, 0.11, 'square', 0.13, i * 0.055);
      this.playTone(f * 0.5, f * 0.5, 0.12, 'triangle', 0.1, i * 0.055);
    });
  }

  public pickupItem(): void {
    // Crisp arcade HP pickup chime (coffee/marmita)
    this.playTone(587.33, 880, 0.075, 'square', 0.13, 0);
    this.playTone(880, 1318.51, 0.12, 'triangle', 0.14, 0.065);
  }

  public propBreak(): void {
    // Cardboard / bin / cart smash crunch
    this.playTone(190, 48, 0.16, 'sawtooth', 0.24, 0);
    this.playNoise(0.18, 0.28, 'bandpass', 1700, 340, 0, 1.1);
  }

  public throwItem(): void {
    // Fast spinning projectile whoosh (Mouse/Keyboard/Toner/Monitor)
    this.playNoise(0.11, 0.16, 'bandpass', 2200, 620, 0, 1.6);
    this.playTone(520, 240, 0.09, 'triangle', 0.11, 0);
  }

  public continueTick(): void {
    // Classic arcade CONTINUE countdown beep
    this.playTone(440, 330, 0.11, 'square', 0.15, 0);
    this.playTone(220, 165, 0.12, 'triangle', 0.12, 0);
  }

  public playByName(name: SfxEventName): void {
    switch (name) {
      case 'whiff':
        this.whiff();
        break;
      case 'jump':
        this.jump();
        break;
      case 'land':
        this.land();
        break;
      case 'punch':
        this.punchHit();
        break;
      case 'kick':
        this.kickHit();
        break;
      case 'heavy':
        this.heavyHit();
        break;
      case 'block':
        this.block();
        break;
      case 'broom':
        this.broomSweep();
        break;
      case 'super':
        this.superFlash();
        break;
      case 'pigeon':
        this.pigeonFlock();
        break;
      case 'ppt':
        this.pptSlide();
        break;
      case 'churras':
        this.churrasFire();
        break;
      case 'kwidHit':
        this.kwidHit(false);
        break;
      case 'kwidHeavy':
        this.kwidHit(true);
        break;
      case 'kwidExplode':
        this.kwidExplode();
        break;
      case 'round':
        this.roundAnnounce();
        break;
      case 'fight':
        this.fightAnnounce();
        break;
      case 'ko':
        this.koFanfare();
        break;
      case 'victory':
        this.victoryFanfare();
        break;
      case 'flute':
        this.fluteMelody();
        break;
      case 'rat':
        this.ratSqueak();
        break;
      case 'miguel':
        this.miguelBarkDash();
        break;
      case 'stamp':
        this.stampSlam();
        break;
      case 'whirlpool':
        this.whirlpoolWash();
        break;
      case 'cctvBeep':
        this.cctvLockBeep();
        break;
      case 'laser':
        this.laserBlast();
        break;
      case 'caramelo':
        this.carameloCharge();
        break;
      case 'toFraco':
        this.toFracoScream();
        break;
      case 'vooRasante':
        this.vooRasanteDive();
        break;
      case 'evictionWave':
        this.evictionWave();
        break;
      case 'habiteseBuild':
        this.habiteseBuild();
        break;
      case 'habiteseExplode':
        this.habiteseExplode();
        break;
      case 'tenthHourSiren':
        this.tenthHourSiren();
        break;
      case 'tenthHourPulse':
        this.tenthHourPulse();
        break;
      case 'miguelCodeSolo':
        this.miguelCodeSolo();
        break;
      case 'miguelCaffeineCap':
        this.miguelCaffeineCap();
        break;
      case 'miguelCaffeineAura':
        this.miguelCaffeineAura();
        break;
      case 'miguelCaffeinePunch':
        this.miguelCaffeinePunch();
        break;
      case 'superArmor':
        this.superArmorHit();
        break;
      case 'elevatorDing':
        this.elevatorDing();
        break;
      case 'dasherAlert':
        this.dasherAlert();
        break;
      case 'glassShatter':
        this.glassShatter();
        break;
      case 'reviveChime':
        this.reviveChime();
        break;
      case 'pickupItem':
        this.pickupItem();
        break;
      case 'propBreak':
        this.propBreak();
        break;
      case 'throwItem':
        this.throwItem();
        break;
      case 'continueTick':
        this.continueTick();
        break;
      case 'iceBlast':
        this.iceBlast();
        break;
      case 'icePool':
        this.icePool();
        break;
      case 'bossTurboLaugh':
        this.bossTurboLaugh();
        break;
      case 'campaignVictory':
        this.campaignVictory();
        break;
    }
  }

  public iceBlast(): void {
    // Crisp crystalline freezing jet sweep + icy shimmer
    this.playNoise(0.28, 0.22, 'bandpass', 4200, 1100, 0, 2.2);
    this.playTone(1760, 620, 0.22, 'triangle', 0.16, 0);
    this.playTone(2349, 1318, 0.16, 'square', 0.09, 0.03);
    this.playTone(3136, 1568, 0.14, 'sine', 0.09, 0.07);
  }

  public icePool(): void {
    // Freezing floor crackle + glistening crystal arpeggio
    this.playNoise(0.22, 0.16, 'highpass', 3200, 1400, 0, 1.8);
    const notes = [1568, 2093, 2637, 1975];
    notes.forEach((f, idx) => {
      this.playTone(f, f * 0.92, 0.11, 'triangle', 0.12, idx * 0.045);
    });
    this.playTone(240, 95, 0.18, 'sawtooth', 0.11, 0.05);
  }

  public bossTurboLaugh(): void {
    // Menacing 4-pulse arcade boss laugh + 16°C Turbo power-up roar
    const laughs = [340, 310, 285, 255];
    laughs.forEach((f, i) => {
      const t = i * 0.16;
      this.playTone(f, f * 0.72, 0.12, 'sawtooth', 0.19, t);
      this.playTone(f * 1.5, f * 1.1, 0.1, 'square', 0.1, t + 0.02);
    });
    this.playNoise(0.65, 0.24, 'bandpass', 600, 3600, 0.55, 1.6);
    this.playTone(120, 880, 0.55, 'sawtooth', 0.17, 0.55);
    this.playTone(523.25, 1568, 0.45, 'triangle', 0.15, 0.72);
  }

  public campaignVictory(): void {
    // Grand Finale 90s arcade beat 'em up campaign cleared fanfare!
    const melody: Array<[number, number, number]> = [
      [523.25, 0.0, 0.12],
      [659.25, 0.11, 0.12],
      [783.99, 0.22, 0.14],
      [1046.5, 0.36, 0.22],
      [880.0, 0.58, 0.14],
      [987.77, 0.72, 0.14],
      [1046.5, 0.86, 0.42],
      [1318.51, 0.86, 0.42],
      [1567.98, 0.96, 0.48],
    ];
    for (const [freq, delay, dur] of melody) {
      this.playTone(freq, freq * 1.005, dur, 'square', 0.14, delay);
      this.playTone(freq * 0.5, freq * 0.5, dur + 0.04, 'triangle', 0.12, delay);
    }
    this.playNoise(0.18, 0.12, 'highpass', 3000, 5200, 0.86, 1.2);
  }
}

export const sound = new RetroSoundEngine();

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
    }
  }
}

export const sound = new RetroSoundEngine();

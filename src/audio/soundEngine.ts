import { AudioEvent, Vec2 } from '../core/types';
import { clamp, dist } from '../core/math';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientGain: GainNode | null = null;
  private ambientStarted = false;
  muted = false;

  unlock(): void {
    if (!this.ctx && typeof window !== 'undefined' && 'AudioContext' in window) {
      this.ctx = new AudioContext();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.ambientStarted && !this.muted) {
      this.startAmbientBed();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.setTargetAtTime(muted ? 0 : 0.025, this.ctx.currentTime, 0.12);
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private startAmbientBed(): void {
    if (!this.ctx || !this.noiseBuffer || this.ambientStarted) return;
    this.ambientStarted = true;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 320;
      filter.Q.value = 0.8;

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = this.muted ? 0 : 0.025;

      src.connect(filter);
      filter.connect(this.ambientGain);
      this.ambientGain.connect(this.ctx.destination);
      src.start();
    } catch {
      // Ignore audio policy edge cases
    }
  }

  playBatch(events: AudioEvent[], listenerPos: Vec2): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      let vol = ev.volume ?? 0.55;
      let pan = 0;
      if (ev.pos) {
        const d = dist(ev.pos, listenerPos);
        if (d > 48) continue;
        vol *= Math.max(0.14, 1 - d / 48);
        pan = clamp((ev.pos.x - listenerPos.x) / 22, -0.85, 0.85);
      }
      this.trigger(ev.type, vol * 0.26, pan);
      if (ev.announceText) {
        this.speakAnnouncer(ev.announceText);
      }
    }
  }

  private speakAnnouncer(text: string): void {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.92;
      u.pitch = 0.82;
      u.volume = 0.72;
      window.speechSynthesis.speak(u);
    } catch {
      // Speech synthesis unavailable in headless mode
    }
  }

  private trigger(type: AudioEvent['type'], gainVal: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const createPanBus = () => {
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, now);
        panner.connect(ctx.destination);
        return panner;
      }
      return ctx.destination;
    };
    const dest = createPanBus();

    const tone = (
      freqStart: number,
      freqEnd: number,
      dur: number,
      wave: OscillatorType = 'triangle',
      delay = 0,
      vol = gainVal,
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freqStart, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + delay + dur);
      g.gain.setValueAtTime(vol, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    const noiseBurst = (filterType: BiquadFilterType, freqStart: number, freqEnd: number, dur: number, vol = gainVal, delay = 0) => {
      if (!this.noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = ctx.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.setValueAtTime(freqStart, now + delay);
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + delay + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(dest);
      src.start(now + delay);
      src.stop(now + delay + dur + 0.02);
    };

    switch (type) {
      case 'auto_melee':
        tone(220, 72, 0.09, 'sawtooth', 0, gainVal * 0.75);
        noiseBurst('bandpass', 1800, 520, 0.08, gainVal * 0.65);
        break;
      case 'auto_ranged':
        tone(740, 310, 0.09, 'triangle', 0, gainVal * 0.7);
        noiseBurst('highpass', 2600, 1400, 0.05, gainVal * 0.35);
        break;
      case 'wind_slash':
        noiseBurst('bandpass', 2400, 420, 0.24, gainVal * 1.1);
        tone(520, 190, 0.16, 'sine', 0, gainVal * 0.55);
        break;
      case 'explosion':
        tone(110, 32, 0.42, 'sawtooth', 0, gainVal * 1.2);
        noiseBurst('lowpass', 950, 110, 0.48, gainVal * 1.3);
        break;
      case 'ability_cast':
        tone(340, 820, 0.16, 'sine', 0, gainVal * 0.8);
        tone(510, 1080, 0.14, 'triangle', 0.03, gainVal * 0.45);
        break;
      case 'ultimate':
        tone(160, 520, 0.4, 'sawtooth', 0, gainVal * 1.1);
        tone(420, 960, 0.45, 'triangle', 0.05, gainVal * 0.85);
        noiseBurst('bandpass', 1200, 280, 0.36, gainVal * 0.85);
        break;
      case 'turret_shot':
        tone(640, 130, 0.2, 'square', 0, gainVal * 0.65);
        noiseBurst('lowpass', 720, 160, 0.14, gainVal * 0.5);
        break;
      case 'turret_alert':
        tone(920, 920, 0.11, 'sawtooth', 0, gainVal * 1.1);
        tone(680, 680, 0.14, 'sawtooth', 0.12, gainVal * 1.1);
        break;
      case 'gold':
      case 'shop_buy':
        tone(1320, 1760, 0.08, 'sine', 0, gainVal * 0.85);
        tone(1760, 2349, 0.11, 'sine', 0.06, gainVal * 0.75);
        break;
      case 'level_up':
        tone(440, 440, 0.16, 'triangle', 0, gainVal * 0.85);
        tone(554, 554, 0.16, 'triangle', 0.09, gainVal * 0.85);
        tone(659, 880, 0.34, 'triangle', 0.18, gainVal * 0.95);
        break;
      case 'kill':
        tone(330, 660, 0.22, 'sawtooth', 0, gainVal * 0.9);
        tone(495, 990, 0.32, 'triangle', 0.11, gainVal * 0.95);
        noiseBurst('bandpass', 1600, 320, 0.25, gainVal * 0.6);
        break;
      case 'turret_destroyed':
        tone(125, 34, 0.55, 'sawtooth', 0, gainVal * 1.25);
        noiseBurst('lowpass', 850, 90, 0.6, gainVal * 1.35);
        break;
      case 'flash':
        tone(1040, 340, 0.15, 'sine', 0, gainVal * 0.95);
        noiseBurst('highpass', 3000, 900, 0.12, gainVal * 0.65);
        break;
      case 'recall':
        tone(280, 580, 0.38, 'sine', 0, gainVal * 0.65);
        tone(420, 840, 0.35, 'triangle', 0.08, gainVal * 0.45);
        break;
      case 'victory':
        tone(523, 523, 0.24, 'triangle', 0, gainVal);
        tone(659, 659, 0.24, 'triangle', 0.16, gainVal);
        tone(784, 1046, 0.6, 'triangle', 0.32, gainVal * 1.1);
        break;
      case 'defeat':
        tone(392, 349, 0.28, 'sawtooth', 0, gainVal);
        tone(330, 210, 0.6, 'sawtooth', 0.24, gainVal);
        break;
      default:
        tone(300, 150, 0.08, 'triangle', 0, gainVal * 0.6);
    }
  }
}

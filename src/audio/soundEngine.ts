import { AudioEvent, Vec2 } from '../core/types';
import { dist } from '../core/math';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  muted = false;

  unlock(): void {
    if (!this.ctx && typeof window !== 'undefined' && 'AudioContext' in window) {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playBatch(events: AudioEvent[], listenerPos: Vec2): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      let vol = ev.volume ?? 0.5;
      if (ev.pos) {
        const d = dist(ev.pos, listenerPos);
        if (d > 42) continue;
        vol *= Math.max(0.12, 1 - d / 42);
      }
      this.trigger(ev.type, vol * 0.22);
    }
  }

  private trigger(type: AudioEvent['type'], gainVal: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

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
      g.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    switch (type) {
      case 'auto_melee':
        tone(190, 75, 0.09, 'sawtooth');
        break;
      case 'auto_ranged':
        tone(640, 290, 0.08, 'triangle');
        break;
      case 'ability_cast':
        tone(340, 760, 0.16, 'sine');
        break;
      case 'ultimate':
        tone(180, 520, 0.35, 'sawtooth');
        tone(420, 880, 0.4, 'triangle', 0.06);
        break;
      case 'turret_shot':
        tone(520, 140, 0.18, 'square', 0, gainVal * 0.7);
        break;
      case 'turret_alert':
        tone(880, 880, 0.12, 'sawtooth', 0, gainVal * 1.1);
        tone(660, 660, 0.14, 'sawtooth', 0.13, gainVal * 1.1);
        break;
      case 'gold':
        tone(1180, 1560, 0.08, 'sine');
        tone(1560, 1980, 0.1, 'sine', 0.06);
        break;
      case 'level_up':
        tone(440, 440, 0.14, 'triangle', 0);
        tone(554, 554, 0.14, 'triangle', 0.1);
        tone(659, 880, 0.28, 'triangle', 0.2);
        break;
      case 'kill':
        tone(330, 660, 0.22, 'sawtooth');
        tone(495, 990, 0.3, 'triangle', 0.12);
        break;
      case 'turret_destroyed':
        tone(140, 45, 0.48, 'sawtooth');
        break;
      case 'flash':
        tone(920, 320, 0.14, 'sine');
        break;
      case 'recall':
        tone(280, 560, 0.35, 'sine');
        break;
      case 'victory':
        tone(523, 523, 0.2, 'triangle', 0);
        tone(659, 659, 0.2, 'triangle', 0.16);
        tone(784, 1046, 0.5, 'triangle', 0.32);
        break;
      case 'defeat':
        tone(392, 349, 0.25, 'sawtooth', 0);
        tone(330, 220, 0.5, 'sawtooth', 0.22);
        break;
      default:
        tone(300, 150, 0.08, 'triangle');
    }
  }
}

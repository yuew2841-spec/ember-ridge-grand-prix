// audio.js — every sound is synthesised with WebAudio; no audio files.
// One job: engine hum that follows speed, drift noise, countdown beeps
// and a finish jingle, all guarded so a missing AudioContext never breaks
// the game.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.driftGain = null;
    this.driftSource = null;
    this.muted = false;
    this.started = false;
  }

  /** Call from a user gesture (click / keypress): browsers demand one. */
  init() {
    if (this.started) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      // Engine: two detuned sawtooths through a low-pass filter.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineOsc2.frequency.value = 30;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filter);
      this.engineOsc2.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();
      this.engineOsc2.start();
      // Drift: looped white noise through a band-pass filter.
      const len = this.ctx.sampleRate;
      const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.driftSource = this.ctx.createBufferSource();
      this.driftSource.buffer = buffer;
      this.driftSource.loop = true;
      const driftFilter = this.ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1400;
      driftFilter.Q.value = 0.8;
      this.driftGain = this.ctx.createGain();
      this.driftGain.gain.value = 0;
      this.driftSource.connect(driftFilter);
      driftFilter.connect(this.driftGain);
      this.driftGain.connect(this.ctx.destination);
      this.driftSource.start();
      this.started = true;
    } catch {
      // No audio on this machine: the game plays silent, never crashes.
      this.ctx = null;
    }
  }

  /** Call every frame while racing: pitch follows speed, noise follows drift. */
  update(speed01, drifting, scraping, racing) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const target = racing ? 0.05 + speed01 * 0.075 : 0;
    this.engineGain.gain.setTargetAtTime(target, t, 0.08);
    const rpm = 55 + speed01 * 165;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 3, t, 0.06);
    this.driftGain.gain.setTargetAtTime(drifting || scraping ? 0.09 : 0, t, 0.05);
  }

  /** Short beep: countdown ticks and the GO note. */
  beep(freq, duration = 0.12, when = 0) {
    if (!this.ctx || this.muted) return;
    try {
      const t = this.ctx.currentTime + when;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    } catch { /* silent */ }
  }

  countdownTick(final) {
    this.beep(final ? 880 : 440, final ? 0.35 : 0.12);
  }

  /** Finish jingle: a rising four-note phrase. */
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => this.beep(f, 0.22, i * 0.14));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) {
      this.engineGain.gain.value = 0;
      this.driftGain.gain.value = 0;
    }
    return this.muted;
  }
}

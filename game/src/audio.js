// Synthesised sound: a piston engine that follows the throttle, ring chimes,
// stall horn, touchdown thumps and a little homecoming melody. WebAudio only,
// no audio files. Everything is created lazily on the first user gesture.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineNodes = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
      return true;
    } catch {
      return false;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }

  // Continuous engine: two detuned saws through a low-pass, plus prop wash noise.
  startEngine() {
    if (!this.ensure() || this.engineNodes) return;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 58;
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 29;
    const gainB = ctx.createGain();
    gainB.gain.value = 0.55;
    const noise = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noise.buffer = buffer;
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 900;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.16;
    oscA.connect(filter);
    oscB.connect(gainB).connect(filter);
    noise.connect(noiseFilter).connect(noiseGain).connect(filter);
    filter.connect(gain).connect(this.master);
    oscA.start(); oscB.start(); noise.start();
    this.engineNodes = { gain, filter, oscA, oscB, noiseFilter };
  }

  setEngine(throttle, speed, running) {
    if (!this.engineNodes) return;
    const t = this.ctx.currentTime;
    const load = running ? 0.25 + throttle * 0.75 : 0;
    this.engineNodes.gain.gain.setTargetAtTime(running ? 0.055 + throttle * 0.1 : 0, t, 0.12);
    this.engineNodes.oscA.frequency.setTargetAtTime(46 + load * 88 + speed * 0.24, t, 0.09);
    this.engineNodes.oscB.frequency.setTargetAtTime(23 + load * 44 + speed * 0.12, t, 0.09);
    this.engineNodes.filter.frequency.setTargetAtTime(340 + load * 980, t, 0.1);
    this.engineNodes.noiseFilter.frequency.setTargetAtTime(620 + speed * 13, t, 0.15);
  }

  tone(freq, seconds, { type = 'sine', gain = 0.16, delay = 0, slideTo = null } = {}) {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(env).connect(this.master);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  noiseBurst(seconds, gain = 0.3, freq = 300) {
    if (!this.ensure()) return;
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.value = gain;
    source.connect(filter).connect(env).connect(this.master);
    source.start();
  }

  click() { this.tone(880, 0.07, { type: 'triangle', gain: 0.08 }); }
  gate(centre) {
    this.tone(centre ? 1318 : 1046, 0.34, { type: 'sine', gain: 0.17 });
    this.tone(centre ? 1760 : 1318, 0.42, { type: 'sine', gain: 0.14, delay: 0.09 });
    if (centre) this.tone(2349, 0.5, { type: 'sine', gain: 0.1, delay: 0.18 });
  }
  nearMiss() { this.tone(392, 0.22, { type: 'triangle', gain: 0.12, slideTo: 330 }); }
  stallHorn() { this.tone(740, 0.16, { type: 'square', gain: 0.045 }); }
  warning() { this.tone(988, 0.12, { type: 'square', gain: 0.05 }); }
  touchdown(hard) {
    this.noiseBurst(hard ? 0.5 : 0.28, hard ? 0.42 : 0.2, hard ? 220 : 340);
    this.tone(hard ? 72 : 96, 0.3, { type: 'sine', gain: 0.24, slideTo: 48 });
    if (hard) this.tone(210, 0.4, { type: 'sawtooth', gain: 0.07, slideTo: 90 });
  }
  crash() {
    this.noiseBurst(1.1, 0.55, 180);
    this.tone(58, 0.9, { type: 'sine', gain: 0.34, slideTo: 34 });
  }
  splash() {
    this.noiseBurst(0.9, 0.4, 900);
    this.tone(180, 0.6, { type: 'sine', gain: 0.12, slideTo: 70 });
  }
  liftoff() { this.tone(523, 0.24, { type: 'triangle', gain: 0.09, slideTo: 784 }); }
  win() {
    [523, 659, 784, 1046, 784, 1046].forEach((freq, i) =>
      this.tone(freq, 0.44, { type: 'triangle', gain: 0.15, delay: i * 0.17 }));
  }
  lose() {
    [392, 370, 349, 311].forEach((freq, i) =>
      this.tone(freq, 0.5, { type: 'triangle', gain: 0.13, delay: i * 0.22 }));
  }
}

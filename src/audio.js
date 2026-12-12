/**
 * A small procedural soundscape: sub drone, filtered noise, convolution air.
 * Everything is generated locally; no samples, no network.
 */
export class CosmicAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.droneGain = null;
    this.filter = null;
    this.noiseGain = null;
    this.shimmerGain = null;
    this.started = false;
    this.muted = false;
    this.proximity = 0;
    this.slow = false;
  }

  async start() {
    if (this.started) {
      if (this.ctx && this.ctx.state === "suspended") {
        try { await this.ctx.resume(); } catch { /* ignored */ }
      }
      return;
    }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;

    try {
      this.ctx = new Ctx();
      this.started = true;
      this._build();
      if (this.ctx.state === "suspended") await this.ctx.resume();
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0.0001, now);
      this.master.gain.exponentialRampToValueAtTime(0.5, now + 2.8);
    } catch (error) {
      console.warn("Audio could not start:", error);
    }
  }

  _build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -20;
    compressor.knee.value = 22;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.35;

    this.master.connect(compressor);
    compressor.connect(ctx.destination);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 210;
    this.filter.Q.value = 0.75;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.32;
    this.filter.connect(this.droneGain);
    this.droneGain.connect(this.master);

    // A long, soft room made from noise.
    const convolver = ctx.createConvolver();
    convolver.buffer = this._impulse(2.9, 2.7);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    this.droneGain.connect(convolver);
    convolver.connect(wet);
    wet.connect(this.master);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 31.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.15;
    sub.connect(subGain);
    subGain.connect(this.filter);
    sub.start();

    const low = ctx.createOscillator();
    low.type = "sine";
    low.frequency.value = 47.3;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.085;
    low.connect(lowGain);
    lowGain.connect(this.filter);
    low.start();

    const fifth = ctx.createOscillator();
    fifth.type = "triangle";
    fifth.frequency.value = 71.1;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.028;
    fifth.connect(fifthGain);
    fifthGain.connect(this.filter);
    fifth.start();

    const shimmer = ctx.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.value = 220;
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0.006;
    shimmer.connect(this.shimmerGain);
    this.shimmerGain.connect(this.master);
    shimmer.start();

    // Slow breathing of the low-pass filter.
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 58;
    lfo.connect(lfoGain);
    lfoGain.connect(this.filter.frequency);
    lfo.start();

    // Air / dust bed.
    const noise = ctx.createBufferSource();
    noise.buffer = this._noise(4.0);
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 520;
    noiseFilter.Q.value = 0.65;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0.012;
    noise.connect(noiseFilter);
    noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.master);
    noise.start();

    const noiseLfo = ctx.createOscillator();
    noiseLfo.type = "sine";
    noiseLfo.frequency.value = 0.031;
    const noiseLfoGain = ctx.createGain();
    noiseLfoGain.gain.value = 0.006;
    noiseLfo.connect(noiseLfoGain);
    noiseLfoGain.connect(this.noiseGain.gain);
    noiseLfo.start();

    // Keep references alive.
    this._nodes = { sub, low, fifth, shimmer, lfo, noise, noiseLfo };
  }

  _noise(seconds) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.965 + white * 0.035;
      data[i] = last * 1.7;
    }
    return buffer;
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return buffer;
  }

  setProximity(value) {
    if (!this.started || !this.ctx) return;
    const t = Math.max(0, Math.min(1, value));
    this.proximity = t;
    const now = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(190 + 760 * t, now, 0.25);
    this.droneGain.gain.setTargetAtTime(0.30 + 0.18 * t, now, 0.4);
    this.noiseGain.gain.setTargetAtTime(0.011 + 0.014 * t, now, 0.5);
    if (this.shimmerGain) this.shimmerGain.gain.setTargetAtTime(0.004 + 0.006 * t, now, 0.6);
    if (this._nodes) {
      this._nodes.sub.frequency.setTargetAtTime(31.5 - 6.5 * t, now, 0.5);
      this._nodes.low.frequency.setTargetAtTime(47.3 - 9.5 * t, now, 0.6);
    }
  }

  setSlow(on) {
    if (!this.started || !this.ctx) return;
    this.slow = on;
    const now = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(on ? 95 : 210, now, 0.35);
    this.noiseGain.gain.setTargetAtTime(on ? 0.006 : 0.012, now, 0.4);
  }

  async toggleMute() {
    if (!this.started || !this.ctx) {
      this.muted = !this.muted;
      return this.muted;
    }
    this.muted = !this.muted;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.5, now, 0.25);
    return this.muted;
  }

  dive() {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(74, now);
    osc.frequency.exponentialRampToValueAtTime(17, now + 5.8);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(48, now + 5.8);
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.085, now + 1.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 6.4);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 6.6);

    const noise = ctx.createBufferSource();
    noise.buffer = this._noise(3.2);
    const nf = ctx.createBiquadFilter();
    nf.type = "bandpass";
    nf.frequency.setValueAtTime(1200, now);
    nf.frequency.exponentialRampToValueAtTime(120, now + 5.2);
    nf.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(0.05, now + 2.2);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 6.1);
    noise.connect(nf);
    nf.connect(ng);
    ng.connect(this.master);
    noise.start(now);
    noise.stop(now + 6.2);
  }

  horizon() {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const boom = ctx.createOscillator();
    boom.type = "sine";
    boom.frequency.setValueAtTime(58, now);
    boom.frequency.exponentialRampToValueAtTime(23, now + 4.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.5);
    boom.connect(gain);
    gain.connect(this.master);
    boom.start(now);
    boom.stop(now + 5.6);

    const air = ctx.createBufferSource();
    air.buffer = this._noise(2.6);
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 900;
    const ag = ctx.createGain();
    ag.gain.setValueAtTime(0.0001, now);
    ag.gain.exponentialRampToValueAtTime(0.035, now + 0.05);
    ag.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
    air.connect(filter);
    filter.connect(ag);
    ag.connect(this.master);
    air.start(now);
    air.stop(now + 1.9);
  }

  async setSuspended(suspended) {
    if (!this.started || !this.ctx) return;
    try {
      if (suspended && this.ctx.state === "running") await this.ctx.suspend();
      else if (!suspended && this.ctx.state === "suspended") await this.ctx.resume();
    } catch { /* ignored */ }
  }

  dispose() {
    if (!this.ctx) return;
    try { this.ctx.close(); } catch { /* ignored */ }
    this.ctx = null;
    this.started = false;
  }
}

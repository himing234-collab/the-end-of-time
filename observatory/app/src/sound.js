const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function createNoise(context) {
  const frameCount = context.sampleRate * 5;
  const buffer = context.createBuffer(1, frameCount, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 1943;
  let brown = 0;
  for (let index = 0; index < frameCount; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    brown = (brown + 0.018 * white) / 1.018;
    const loop = Math.min(1, index / 192, (frameCount - 1 - index) / 192);
    samples[index] = (white * 0.25 + brown * 2.55) * loop;
  }
  return buffer;
}

function createImpulse(context) {
  const frameCount = Math.round(context.sampleRate * 3.3);
  const buffer = context.createBuffer(2, frameCount, context.sampleRate);
  let seed = 27717;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let index = 0; index < frameCount; index++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const position = index / frameCount;
      const envelope = Math.min(1, position * 84) * Math.pow(1 - position, 4.2);
      samples[index] = (seed / 2147483648 - 1) * envelope;
    }
  }
  return buffer;
}

function gain(context, value) {
  const node = context.createGain();
  node.gain.value = value;
  return node;
}

function filter(context, type, frequency, resonance = 0.4) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.Q.value = resonance;
  return node;
}

function connectInStereo(context, input, destination, pan) {
  if (context.createStereoPanner) {
    const node = context.createStereoPanner();
    node.pan.value = pan;
    input.connect(node);
    node.connect(destination);
    return;
  }
  input.connect(destination);
}

function setupGraph(context) {
  const master = gain(context, 0);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -17;
  limiter.knee.value = 12;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.025;
  limiter.release.value = 0.45;
  master.connect(limiter);
  limiter.connect(context.destination);

  const mix = gain(context, 0.73);
  const tone = filter(context, 'lowpass', 640);
  mix.connect(tone);
  tone.connect(master);

  const reflections = context.createConvolver();
  reflections.buffer = createImpulse(context);
  const reflectionLevel = gain(context, 0.23);
  tone.connect(reflections);
  reflections.connect(reflectionLevel);
  reflectionLevel.connect(master);

  // Interlocking almost-pure partials leave the higher air layer room to breathe.
  const partials = context.createPeriodicWave(
    new Float32Array([0, 0, 0, 0, 0]),
    new Float32Array([0, 1, 0.18, 0.092, 0.02]),
  );
  const voices = [
    { hz: 36.71, level: 0.143, pan: 0, cents: 0 },
    { hz: 73.42, level: 0.075, pan: -0.20, cents: -2 },
    { hz: 110, level: 0.048, pan: 0.29, cents: 3 },
    { hz: 146.83, level: 0.027, pan: -0.58, cents: 4 },
    { hz: 220, level: 0.009, pan: 0.53, cents: -3 },
  ].map((voice, index) => {
    const oscillator = context.createOscillator();
    if (index === 0) {
      oscillator.type = 'sine';
    } else {
      oscillator.setPeriodicWave(partials);
    }
    oscillator.frequency.value = voice.hz;
    oscillator.detune.value = voice.cents;
    const level = gain(context, voice.level);
    oscillator.connect(level);
    connectInStereo(context, level, mix, voice.pan);
    oscillator.start();
    return { ...voice, oscillator, volume: level.gain };
  });

  const noise = context.createBufferSource();
  noise.buffer = createNoise(context);
  noise.loop = true;
  noise.start();
  const pressure = filter(context, 'lowpass', 112, 0.67);
  const pressureLevel = gain(context, 0.037);
  noise.connect(pressure);
  pressure.connect(pressureLevel);
  pressureLevel.connect(mix);

  const air = filter(context, 'bandpass', 380, 0.72);
  const airLevel = gain(context, 0.077);
  noise.connect(air);
  air.connect(airLevel);
  connectInStereo(context, airLevel, mix, -0.24);

  const dust = filter(context, 'bandpass', 1235, 0.8);
  const dustLevel = gain(context, 0.02);
  noise.connect(dust);
  dust.connect(dustLevel);
  connectInStereo(context, dustLevel, mix, 0.33);

  return {
    master: master.gain,
    tone: tone.frequency,
    voices,
    pressure: pressure.frequency,
    pressureLevel: pressureLevel.gain,
    air: air.frequency,
    airLevel: airLevel.gain,
    dust: dust.frequency,
    dustLevel: dustLevel.gain,
  };
}

export function createSound() {
  let context;
  let graph;
  let enabled = false;
  let requested = false;
  let disposed = false;
  let revision = 0;
  let suspendTimer;
  let lastUpdate = -Infinity;
  let previousTime = 0;
  let latest = { time: 0, phase: 0, dive: 0, pulse: 0 };

  function update(state) {
    latest = state;
    if (!enabled || !graph || context.state !== 'running') return;

    const now = context.currentTime;
    if (now - lastUpdate < 0.07) return;
    lastUpdate = now;
    const time = state.time ?? 0;
    const phase = clamp(state.phase ?? 0, 0, 2) / 2;
    const dive = clamp(state.dive ?? 0, 0, 1);
    const pulse = clamp(state.pulse ?? 0, 0, 1);
    const reverse = time < previousTime - 0.001 ? 1 : 0;
    previousTime = time;

    const swell = 0.5 + 0.5 * Math.sin(time * 0.39);
    const shimmer = 0.5 + 0.5 * Math.cos(time * 0.73 + phase * 2.4);
    graph.tone.setTargetAtTime(510 + phase * 410 - dive * 185 - reverse * 130, now, 0.4);
    graph.pressure.setTargetAtTime(91 + dive * 104 + pulse * 19, now, 0.22);
    graph.pressureLevel.setTargetAtTime(0.031 + dive * 0.111 + pulse * 0.032, now, 0.22);
    graph.air.setTargetAtTime(320 + phase * 180 + dive * 430 + swell * 115, now, 0.34);
    graph.airLevel.setTargetAtTime(0.059 + swell * 0.023 + dive * 0.036, now, 0.31);
    graph.dust.setTargetAtTime(1140 + phase * 466 + dive * 640, now, 0.39);
    graph.dustLevel.setTargetAtTime(0.009 + shimmer * 0.024 + dive * 0.025, now, 0.26);

    graph.voices.forEach((voice, index) => {
      const beat = 0.85 + 0.15 * Math.sin(time * (0.26 + index * 0.086) + index * 1.7);
      const tonalShift = index >= 3 ? phase * (index === 3 ? 2 : -1) : 0;
      const cents = voice.cents + tonalShift * 100 - dive * (25 + index * 5);
      const presence = index <= 1 ? 1 + dive * 0.21 : 1 + phase * 0.23 - dive * 0.35;
      voice.oscillator.detune.setTargetAtTime(cents, now, 0.55);
      voice.volume.setTargetAtTime(voice.level * beat * presence, now, 0.34);
    });
  }

  function fade(value, timeConstant) {
    const now = context.currentTime;
    graph.master.cancelScheduledValues(now);
    graph.master.setTargetAtTime(value, now, timeConstant);
  }

  async function toggle() {
    if (disposed) return false;
    const change = ++revision;
    requested = !requested;
    clearTimeout(suspendTimer);

    if (!requested) {
      enabled = false;
      if (graph && context.state !== 'closed') {
        fade(0, 0.085);
        suspendTimer = setTimeout(() => {
          if (!requested && context?.state === 'running') context.suspend().catch(() => {});
        }, 650);
      }
      return false;
    }

    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) {
      requested = false;
      return false;
    }

    try {
      if (!context || context.state === 'closed') {
        graph = undefined;
        context = new AudioContextClass({ latencyHint: 'playback' });
        graph = setupGraph(context);
      }
      if (context.state !== 'running') await context.resume();
      if (change !== revision || disposed) return enabled;
      enabled = context.state === 'running';
      requested = enabled;
      if (enabled) {
        lastUpdate = -Infinity;
        previousTime = latest.time ?? 0;
        update(latest);
        fade(0.64, 0.31);
      }
      return enabled;
    } catch {
      if (change === revision) {
        requested = false;
        enabled = false;
        if (context && !graph) {
          context.close().catch(() => {});
          context = undefined;
        }
      }
      return enabled;
    }
  }

  function dispose() {
    disposed = true;
    requested = false;
    enabled = false;
    revision++;
    clearTimeout(suspendTimer);
    if (context && context.state !== 'closed') context.close().catch(() => {});
    context = undefined;
    graph = undefined;
  }

  return {
    toggle,
    update,
    dispose,
    get active() { return enabled; },
  };
}

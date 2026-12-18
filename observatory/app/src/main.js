import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSingularity } from './singularity.js';
import { createDrift } from './drift.js';
import { createSky } from './sky.js';
import { createSound } from './sound.js';
import './style.css';

const chapterData = [
  { name: '余晖', copy: ['最后一束光正在弯折。', '沿着它的轨迹，靠近事件视界。'], yaw: 0, pitch: .228, distance: 14.3 },
  { name: '视界', copy: ['吸积盘背侧的光翻过暗影。', '引力把它送到了你眼前。'], yaw: .46, pitch: .111, distance: 11.9 },
  { name: '静寂', copy: ['吸积盘沉入幽紫色。', '把时间倒过来，看看还有什么会回来。'], yaw: -.66, pitch: .425, distance: 16.1 },
];

const get = (id) => document.getElementById(id);
const sceneHost = get('scene');
const crossButton = get('cross');
const returnButton = get('return');
const soundButton = get('sound');
const fullscreenButton = get('fullscreen');
const pauseButton = get('pause');
const reverseButton = get('reverse');
const radiusLabel = get('radius');
const announcement = get('announcement');
const help = get('instructions');
const holdCue = get('hold-cue');
const chapters = [...document.querySelectorAll('.chapter')];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const sound = createSound();
const pointerMemo = new Map();
const parallax = new THREE.Vector2();
const smoothedParallax = new THREE.Vector2();
const camera = new THREE.PerspectiveCamera(39, 1, .038, 135);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = THREE.MathUtils.damp;

const state = {
  ready: false, chapter: 0, phase: 0, crossing: 'orbit', time: 2, rate: 1, dive: 0, pulse: 0,
  yaw: 0, pitch: chapterData[0].pitch, distance: chapterData[0].distance, quality: 1,
  frames: 0, camera,
};
const orbit = { ...chapterData[0] };
let renderer;
let composer;
let world;
let singularity;
let drift;
let sky;
let width = 1;
let height = 1;
let compact;
let baseRatio = 1;
let resolution = 1;
let noticeTimer;
let hold;
let pinchDistance = 0;
let speed = 1;
let direction = 1;
let paused = false;
let flight = null;
let lastReadout = 0;
let lastFrame = 0;
let sampleFrames = 0;
let sampleTime = 0;
let initialPaint = false;
let contextLost = false;

const smooth = (t) => t * t * (3 - 2 * t);

function icon(button, name) {
  button.querySelector('use').setAttribute('href', '#' + name);
}

function announce(label) {
  announcement.textContent = label;
}

function notice(message, persistent = false) {
  const node = get('notice');
  clearTimeout(noticeTimer);
  node.textContent = message;
  node.hidden = false;
  if (!persistent) noticeTimer = setTimeout(() => { node.hidden = true; }, 3600);
}

function updateTransport() {
  state.rate = paused ? 0 : direction;
  const rate = state.rate;
  get('rate').textContent = rate < 0 ? '−1.00×' : rate > 0 ? '+1.00×' : '0.00×';
  pauseButton.setAttribute('aria-pressed', String(paused));
  pauseButton.setAttribute('aria-label', paused ? '继续时间' : '暂停时间');
  pauseButton.title = (paused ? '继续时间' : '暂停时间') + '（空格）';
  reverseButton.setAttribute('aria-pressed', String(direction < 0));
  icon(pauseButton, paused ? 'i-play' : 'i-pause');
}

function chooseChapter(index) {
  if (state.crossing !== 'orbit' || index === state.chapter) return;
  state.chapter = index;
  document.body.dataset.chapter = index;
  const chapter = chapterData[index];
  const description = get('description');
  description.replaceChildren(chapter.copy[0], document.createElement('br'), chapter.copy[1]);
  description.classList.remove('copy-animate');
  requestAnimationFrame(() => description.classList.add('copy-animate'));
  chapters.forEach((button, buttonIndex) => {
    if (index === buttonIndex) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  resetOrbit();
  announce('第' + (index + 1) + '章，' + chapter.name);
}

function framingDistance(distance) {
  const aspect = width / height;
  return distance * (compact ? clamp(.68 / aspect, 1, 1.58) : 1);
}

function resetOrbit() {
  const chapter = chapterData[state.chapter];
  orbit.yaw = state.yaw + Math.atan2(Math.sin(chapter.yaw - state.yaw), Math.cos(chapter.yaw - state.yaw));
  orbit.pitch = chapter.pitch;
  orbit.distance = framingDistance(chapter.distance);
  parallax.set(0, 0);
}

function togglePause() {
  if (!state.ready) return;
  paused = !paused;
  updateTransport();
  announce(paused ? '时间暂停' : '时间继续');
}

function toggleReverse() {
  if (!state.ready) return;
  direction *= -1;
  updateTransport();
  announce(direction < 0 ? '时间倒流' : '时间正向流动');
}

async function toggleSound() {
  const enabled = await sound.toggle();
  soundButton.setAttribute('aria-pressed', String(enabled));
  soundButton.setAttribute('aria-label', enabled ? '关闭声场' : '开启声场');
  soundButton.title = (enabled ? '关闭声场' : '开启声场') + '（M）';
  icon(soundButton, enabled ? 'i-sound' : 'i-muted');
  announce(enabled ? '声场已开启' : '声场已关闭');
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else notice('当前浏览器未提供网页全屏。');
  } catch {
    notice('当前窗口无法切换全屏。');
  }
}

document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement);
  fullscreenButton.setAttribute('aria-pressed', String(active));
  icon(fullscreenButton, active ? 'i-contract' : 'i-expand');
});

function changeCrossing(next) {
  state.crossing = next;
  document.body.dataset.crossing = next;
  get('story').inert = next !== 'orbit';
  get('deck').inert = next !== 'orbit';
  get('terminal').hidden = next !== 'beyond';
}

function startDive() {
  if (state.crossing !== 'orbit' || !state.ready) return;
  cancelHold();
  flight = { start: performance.now(), duration: reducedMotion.matches ? 1450 : 2920,
    distance: state.distance, yaw: state.yaw, pitch: state.pitch, from: 0, to: 1 };
  changeCrossing('diving');
  announce('正在穿越事件视界');
}

function returnToOrbit() {
  if (state.crossing === 'orbit' || state.crossing === 'returning') return;
  flight = { ...flight, start: performance.now(), duration: reducedMotion.matches ? 530 : 1400,
    from: state.dive, to: 0 };
  changeCrossing('returning');
  announce('正在返回观测轨道');
}

function updateFlight(timestamp) {
  if (!flight) return;
  const t = clamp((timestamp - flight.start) / flight.duration, 0, 1);
  state.dive = lerp(flight.from, flight.to, smooth(t));
  if (state.crossing === 'diving') get('flight').style.setProperty('--progress', t.toFixed(3));
  if (t < 1) return;
  if (state.crossing === 'diving') {
    changeCrossing('beyond');
    announce('已抵达事件视界另一侧');
    returnButton.focus({ preventScroll: true });
  } else if (state.crossing === 'returning') {
    flight = null;
    changeCrossing('orbit');
    crossButton.focus({ preventScroll: true });
  }
}

function cancelHold() {
  hold = null;
  holdCue.classList.remove('active');
  holdCue.style.setProperty('--hold', '0%');
}

function updateHold(timestamp) {
  if (!hold) return;
  const progress = (timestamp - hold.start) / 850;
  if (progress > .12) holdCue.classList.add('active');
  holdCue.style.setProperty('--hold', Math.round(clamp(progress, 0, 1) * 100) + '%');
  if (progress >= 1) startDive();
}

function measurePinch() {
  const [a, b] = pointerMemo.values();
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
}

function installOrbitControls(canvas) {
  canvas.addEventListener('pointerdown', (event) => {
    if (state.crossing !== 'orbit' || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointerMemo.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointerMemo.size === 1) {
      hold = { x: event.clientX, y: event.clientY, start: performance.now() };
      holdCue.style.left = event.clientX + 'px';
      holdCue.style.top = event.clientY + 'px';
    } else {
      cancelHold();
      pinchDistance = measurePinch();
    }
  });
  canvas.addEventListener('pointermove', (event) => {
    if (state.crossing !== 'orbit') return;
    const pointer = pointerMemo.get(event.pointerId);
    if (!pointer) {
      if (!reducedMotion.matches && event.pointerType === 'mouse') {
        parallax.set(event.clientX / width - .5, event.clientY / height - .5);
      }
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (pointerMemo.size > 1) {
      const separation = measurePinch();
      if (pinchDistance > 0 && separation > 0) orbit.distance = clamp(orbit.distance * pinchDistance / separation, 5.2, 37);
      pinchDistance = separation;
      return;
    }
    if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) cancelHold();
    const turn = event.pointerType === 'touch' ? .0072 : .0054;
    orbit.yaw -= dx * turn;
    orbit.pitch = clamp(orbit.pitch + dy * turn, -1.34, 1.34);
  });
  function release(event) {
    pointerMemo.delete(event.pointerId);
    pinchDistance = measurePinch();
    cancelHold();
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('wheel', (event) => {
    if (state.crossing !== 'orbit') return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
    orbit.distance = clamp(orbit.distance * Math.exp(clamp(event.deltaY * scale * .00115, -.6, .6)), 5.2, 37);
  }, { passive: false });
}

function resize() {
  const rect = sceneHost.getBoundingClientRect();
  const wasCompact = compact;
  width = Math.max(1, rect.width);
  height = Math.max(1, rect.height);
  compact = width <= 760;
  baseRatio = Math.min(devicePixelRatio || 1, compact ? 1.48 : 1.65, Math.sqrt(2_700_000 / (width * height)));
  renderer.setPixelRatio(baseRatio * resolution);
  renderer.setSize(width, height, false);
  if (composer) {
    composer.setPixelRatio(baseRatio * resolution);
    composer.setSize(width, height);
  }
  camera.aspect = width / height;
  if (wasCompact !== compact) resetOrbit();
}

function updateCamera(dt) {
  const inertial = reducedMotion.matches ? 15 : 8;
  const dive = state.dive;
  const frame = flight ?? orbit;
  state.yaw = damp(state.yaw, orbit.yaw, inertial, dt);
  state.pitch = damp(state.pitch, orbit.pitch, inertial, dt);
  state.distance = damp(state.distance, orbit.distance, inertial, dt);
  smoothedParallax.lerp(parallax, 1 - Math.exp(-3 * dt));
  const idle = reducedMotion.matches ? 0 : 1;
  const yaw = lerp(state.yaw, frame.yaw + (idle ? .34 : .045) * dive, dive)
    + Math.sin(state.time * .24) * .021 * idle * (1 - dive)
    + smoothedParallax.x * .105 * (1 - dive) * idle;
  const pitch = lerp(state.pitch, frame.pitch * .45, dive)
    + smoothedParallax.y * .105 * (1 - dive) * idle;
  const distance = lerp(state.distance, 1.72, Math.pow(dive, .66));
  const plane = Math.cos(pitch) * distance;
  camera.position.set(Math.sin(yaw) * plane, Math.sin(pitch) * distance, Math.cos(yaw) * plane);
  camera.lookAt(0, 0, 0);
  const baseX = compact ? .035 : .187;
  const baseY = compact ? -.164 : -.033;
  const offsetX = baseX * (1 - dive) + smoothedParallax.x * .012 * (1 - dive) * idle;
  const offsetY = baseY * (1 - dive) + smoothedParallax.y * .015 * (1 - dive) * idle;
  camera.setViewOffset(width, height, -offsetX * width, -offsetY * height, width, height);
  sky.update(state, width, height, offsetX, offsetY);
  return distance;
}

function adaptResolution(dt) {
  if (document.hidden || state.frames < 12 || state.crossing !== 'orbit') return;
  sampleFrames++;
  sampleTime += dt;
  if (sampleTime < 2.4) return;
  const fps = sampleFrames / sampleTime;
  const next = fps < 26 ? Math.max(.57, resolution * .83) : resolution;
  if (next !== resolution) {
    resolution = next;
    state.quality = resolution;
    renderer.setPixelRatio(baseRatio * resolution);
    renderer.setSize(width, height, false);
    composer?.setPixelRatio(baseRatio * resolution);
  }
  sampleTime = 0;
  sampleFrames = 0;
}

function frame(timestamp) {
  if (contextLost) return;
  const elapsed = lastFrame ? (timestamp - lastFrame) / 1000 : .016;
  const dt = clamp(elapsed, .001, .05);
  lastFrame = timestamp;
  state.frames++;
  updateHold(timestamp);
  updateFlight(timestamp);
  state.phase = damp(state.phase, state.chapter, reducedMotion.matches ? 16 : 3.1, dt);
  speed = paused ? 0 : damp(speed, direction, 6, dt);
  state.time += speed * dt;
  state.pulse = reducedMotion.matches ? 0 : Math.sin(state.dive * Math.PI) ** 2;
  state.reducedMotion = reducedMotion.matches;
  const distance = updateCamera(dt);
  if (timestamp - lastReadout > 100) {
    const radius = singularity.horizonRadius ?? 1.55;
    radiusLabel.textContent = (distance / radius).toFixed(2).padStart(5, '0');
    lastReadout = timestamp;
  }
  if (state.crossing === 'beyond') {
    singularity.group.visible = false;
  } else {
    singularity.group.visible = true;
    singularity.update(state);
  }
  drift.update(state);
  sound.update(state);
  if (composer) composer.render(dt);
  else renderer.render(world, camera);
  adaptResolution(Math.min(elapsed, .17));
  if (!initialPaint) {
    initialPaint = true;
    state.ready = true;
    document.body.dataset.ready = 'true';
  }
}

crossButton.addEventListener('click', startDive);
returnButton.addEventListener('click', returnToOrbit);
soundButton.addEventListener('click', toggleSound);
fullscreenButton.addEventListener('click', toggleFullscreen);
pauseButton.addEventListener('click', togglePause);
reverseButton.addEventListener('click', toggleReverse);
get('reset').addEventListener('click', () => {
  if (state.crossing !== 'orbit') returnToOrbit();
  else resetOrbit();
});
chapters.forEach((button, index) => button.addEventListener('click', () => chooseChapter(index)));
get('help').addEventListener('click', () => help.showModal());
get('close-help').addEventListener('click', () => help.close());
help.addEventListener('click', (event) => { if (event.target === help) help.close(); });
get('downloads').hidden = !import.meta.env.PROD || !/^https?:$/.test(location.protocol);

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey || help.open) return;
  const key = event.key.toLowerCase();
  if (key === 'escape') returnToOrbit();
  if (key === 'm') toggleSound();
  if (key === 'f') toggleFullscreen();
  if (state.crossing !== 'orbit') return;
  const buttonFocused = event.target instanceof HTMLButtonElement;
  if (key === 'r') resetOrbit();
  if (key === 'v') toggleReverse();
  if (key === ' ' && !buttonFocused) { event.preventDefault(); togglePause(); }
  if (key === 'enter' && !buttonFocused) startDive();
  if (key === '1' || key === '2' || key === '3') chooseChapter(Number(key) - 1);
});

if (new URLSearchParams(location.search).has('test')) {
  window.__timeDiagnostics = () => ({
    ready: state.ready, chapter: state.chapter, phase: state.phase, crossing: state.crossing,
    time: state.time, rate: state.rate, dive: state.dive, yaw: state.yaw, pitch: state.pitch,
    distance: state.distance, sound: sound.active, frames: state.frames,
  });
}

try {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance',
  });
  if (!context) throw new Error('WebGL 2 unavailable');
  renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x08070b, 1);
  const hdr = Boolean(context.getExtension('EXT_color_buffer_float'));
  renderer.toneMapping = hdr ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.06;
  world = new THREE.Scene();
  singularity = createSingularity({ hdr });
  drift = createDrift();
  sky = createSky();
  world.add(sky.mesh, singularity.group, drift.group);
  sceneHost.append(canvas);
  installOrbitControls(canvas);
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    contextLost = true;
    state.ready = false;
    renderer.setAnimationLoop(null);
    crossButton.disabled = true;
    notice('实时画面已中断，正在等待图形设备恢复。', true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false;
    initialPaint = false;
    lastFrame = 0;
    crossButton.disabled = false;
    get('notice').hidden = true;
    renderer.setAnimationLoop(frame);
  });
  resize();
  if (hdr) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(world, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), .24, .39, .81));
    composer.addPass(new OutputPass());
  }
  state.distance = orbit.distance;
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { lastFrame = 0; sampleTime = 0; sampleFrames = 0; cancelHold(); });
  window.addEventListener('pagehide', (event) => { if (!event.persisted) sound.dispose(); });
  renderer.setAnimationLoop(frame);
} catch {
  document.body.dataset.fallback = 'true';
  crossButton.disabled = true;
  pauseButton.disabled = true;
  reverseButton.disabled = true;
  notice('当前浏览器无法启动 WebGL 2。你仍可查看观测画面、切换章节和开启声场。', true);
}

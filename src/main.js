import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { blackholeVert } from "./shaders/blackhole.vert.js";
import { blackholeFrag } from "./shaders/blackhole.frag.js";
import { finalFrag } from "./shaders/final.frag.js";
import { CosmicAudio } from "./audio.js";
import "./style.css";

const $ = (selector) => document.querySelector(selector);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const stage = $("#stage");
const hud = $("#hud");
const canvas = $("#universe");
const intro = $("#intro");
const endcard = $("#endcard");
const loader = $("#loader");
const flash = $("#flash");
const reticle = $("#reticle");
const shadowEl = $("#shadow");
const cursor = $("#cursor");
const distanceEl = $("#distance");
const dilationEl = $("#dilation");
const redshiftEl = $("#redshift");
const clockEl = $("#clock");
const scaleMarker = $("#scaleMarker");
const enterBtn = $("#enter");
const returnBtn = $("#return");
const diveBtn = $("#dive");
const soundBtn = $("#sound");
const fullscreenBtn = $("#fullscreen");
const shardsRoot = $("#shards");
const consoleEl = $("#console");
const memoryEl = $("#memory");
const memoryIndexEl = $("#memoryIndex");
const memoryTextEl = $("#memoryText");
const memoryMetaEl = $("#memoryMeta");
const collectBtn = $("#collect");
const closeMemoryBtn = $("#closeMemory");
const memoryHintEl = $("#memoryHint");
const memTimeButtons = Array.from(document.querySelectorAll("[data-mem-time]"));
const archiveEl = $("#archivePanel");
const archiveBtn = $("#archive");
const archiveListEl = $("#archiveList");
const closeArchiveBtn = $("#closeArchive");
const echoEl = $("#echo");
const echoContinueBtn = $("#echoContinue");
const toastEl = $("#toast");
const massSlider = $("#mass");
const massValueEl = $("#massValue");
const shardCountEl = $("#shardCount");
const timeStateEl = $("#timeState");
const timePulseEl = $("#timePulse");
const timeButtons = Array.from(document.querySelectorAll("[data-time]"));

const params = new URLSearchParams(window.location.search);
const quality = params.get("quality");
const forceHighQuality = quality === "high";
const forceLowQuality = quality === "low";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;

const DEFAULT_VIEW = Object.freeze({
  theta: 0.32,
  phi: 1.28,
  radius: 23.0,
  fov: 38,
});

const view = {
  theta: DEFAULT_VIEW.theta,
  phi: DEFAULT_VIEW.phi,
  radius: DEFAULT_VIEW.radius,
  fov: DEFAULT_VIEW.fov,
  targetTheta: DEFAULT_VIEW.theta,
  targetPhi: DEFAULT_VIEW.phi,
  targetRadius: DEFAULT_VIEW.radius,
  targetFov: DEFAULT_VIEW.fov,
  pointerX: 0,
  pointerY: 0,
  mode: "intro",
  dragging: false,
  dragDistance: 0,
  lastInteraction: 0,
  slow: false,
  reverse: false,
  timeMode: "forward",
  mass: 1,
  targetMass: 1,
  clockTime: 0,
  visualTime: 0,
  startTime: 0,
  diveStartedAt: 0,
  diveFrom: null,
  returnStartedAt: 0,
  returnFrom: null,
  captioned: false,
  flashed: false,
  tooClose: false,
  lastShadowSize: 0,
  lastReticleSize: 0,
  lastHud: {},
};

const audio = new CosmicAudio();

const SHARDS = [
  { angle: -0.55, radius: 1.55, speed: 0.10, mode: "forward", text: "你记得的第一场雪，落在时间里。", meta: "残片 01 · 未被记录的时刻" },
  { angle: 0.55, radius: 1.70, speed: -0.075, mode: "reverse", text: "有人在很久以前，替你看过这颗星。", meta: "残片 02 · 一段借来的目光" },
  { angle: 1.65, radius: 1.45, speed: 0.09, mode: "pause", text: "所有告别，都只是光还没有走到。", meta: "残片 03 · 延迟的回信" },
  { angle: 2.70, radius: 1.65, speed: -0.08, mode: "forward", text: "你听见自己的心跳，像遥远的脉冲星。", meta: "残片 04 · 一颗仍在跳动的星" },
  { angle: 3.75, radius: 1.50, speed: 0.07, mode: "reverse", text: "在尽头，时间终于肯停下来看你。", meta: "残片 05 · 最后的注视" },
];

const timeModeLabel = (mode) => (mode === "forward" ? "顺流" : mode === "pause" ? "静止" : "逆流");
const collectedShards = new Set();
let activeShard = -1;
let echoUnlocked = false;
let toastTimer = 0;

const shardEls = SHARDS.map((shard, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "shard";
  button.dataset.index = String(index);
  button.dataset.mode = shard.mode;
  button.setAttribute("aria-label", `时间残片 ${String(index + 1).padStart(2, "0")}`);
  button.innerHTML = `
    <span class="shard__gem"></span>
    <span class="shard__id">${String(index + 1).padStart(2, "0")}</span>
    <span class="shard__label">时间残片 ${String(index + 1).padStart(2, "0")}</span>
  `;
  button.addEventListener("click", () => openMemory(index));
  shardsRoot.appendChild(button);
  return button;
});

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: "high-performance",
  });
} catch (error) {
  console.error(error);
  showFallback();
  throw error;
}

function showFallback(message = "无法启动 WebGL 2。") {
  const fallback = $("#fallback");
  fallback.hidden = false;
  fallback.querySelector("p").textContent = message;
  loader.classList.add("is-done");
}

if (!renderer.capabilities.isWebGL2) {
  showFallback();
  throw new Error("WebGL 2 is required");
}

renderer.setClearColor(0x010102, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.debug.checkShaderErrors = true;

const maxPixelRatio = forceHighQuality
  ? Math.min(window.devicePixelRatio || 1, 2)
  : forceLowQuality
    ? 1
    : isCoarsePointer
      ? 1
      : Math.min(window.devicePixelRatio || 1, 1.5);

renderer.setPixelRatio(maxPixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
const renderCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
renderCamera.position.z = 1;
const camera = new THREE.PerspectiveCamera(view.fov, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0, view.radius);

const drawingBufferSize = new THREE.Vector2();
renderer.getDrawingBufferSize(drawingBufferSize);

const uniforms = {
  uResolution: { value: drawingBufferSize.clone() },
  uTime: { value: 0 },
  uTimeScale: { value: 1 },
  uCamPos: { value: new THREE.Vector3() },
  uCamRight: { value: new THREE.Vector3(1, 0, 0) },
  uCamUp: { value: new THREE.Vector3(0, 1, 0) },
  uCamForward: { value: new THREE.Vector3(0, 0, -1) },
  uTanFov: { value: Math.tan(THREE.MathUtils.degToRad(view.fov * 0.5)) },
  uAspect: { value: window.innerWidth / window.innerHeight },
  uSteps: { value: forceHighQuality ? 236 : forceLowQuality ? 100 : isCoarsePointer ? 128 : 188 },
  uDive: { value: 0 },
  uDiskGain: { value: 1 },
  uShowDisk: { value: 1 },
  uMass: { value: 1 },
  uReverse: { value: 0 },
  uFreeze: { value: 0 },
  uExposure: { value: 1.04 },
  uShadowRadius: { value: 0.36 },
};

const material = new THREE.ShaderMaterial({
  vertexShader: blackholeVert,
  fragmentShader: blackholeFrag,
  uniforms,
  depthTest: false,
  depthWrite: false,
  transparent: false,
  toneMapped: false,
});

const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
quad.frustumCulled = false;
scene.add(quad);

const renderTarget = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: false,
  stencilBuffer: false,
});

const composer = new EffectComposer(renderer, renderTarget);
composer.setPixelRatio(maxPixelRatio);
composer.setSize(window.innerWidth, window.innerHeight);

const renderPass = new RenderPass(scene, renderCamera);
composer.addPass(renderPass);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  1.12,
  0.72,
  0.78
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

const finalPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: drawingBufferSize.clone() },
    uTime: { value: 0 },
    uDive: { value: 0 },
    uAberration: { value: 0.0011 },
    uVignette: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: finalFrag,
});
finalPass.material.toneMapped = false;
composer.addPass(finalPass);

renderer.debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
  console.error("Shader error:", gl.getProgramInfoLog(program));
  console.error("Vertex:", gl.getShaderInfoLog(vertexShader));
  console.error("Fragment:", gl.getShaderInfoLog(fragmentShader));
  showFallback("着色器编译失败，请尝试更新浏览器或开启硬件加速。");
};

const projectedOrigin = new THREE.Vector3();

function updateCamera(dt) {
  const damping = 1 - Math.exp(-dt * 4.6);
  view.theta += (view.targetTheta - view.theta) * damping;
  view.phi += (view.targetPhi - view.phi) * damping;
  view.radius += (view.targetRadius - view.radius) * damping;
  view.fov += (view.targetFov - view.fov) * damping;

  const parallax = view.mode === "observe" ? 1 : 0.35;
  const theta = view.theta + view.pointerX * 0.022 * parallax;
  const phi = clamp(view.phi + view.pointerY * 0.015 * parallax, 0.38, 2.72);
  const radius = Math.max(1.06, view.radius);

  const sinPhi = Math.sin(phi);
  camera.position.set(
    radius * sinPhi * Math.sin(theta),
    radius * Math.cos(phi),
    radius * sinPhi * Math.cos(theta)
  );

  const roll = view.pointerX * 0.012 + Math.sin(view.visualTime * 0.11) * 0.006;
  camera.up.set(Math.sin(roll), Math.cos(roll), 0);
  camera.lookAt(0, 0, 0);
  camera.fov = view.fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  const e = camera.matrixWorld.elements;
  uniforms.uCamRight.value.set(e[0], e[1], e[2]).normalize();
  uniforms.uCamUp.value.set(e[4], e[5], e[6]).normalize();
  uniforms.uCamForward.value.set(-e[8], -e[9], -e[10]).normalize();
  uniforms.uCamPos.value.copy(camera.position);
  uniforms.uTanFov.value = Math.tan(THREE.MathUtils.degToRad(view.fov * 0.5));
  uniforms.uAspect.value = window.innerWidth / window.innerHeight;
  uniforms.uShadowRadius.value = (2.62 * view.mass / Math.max(1.2, view.radius)) / uniforms.uTanFov.value;
  uniforms.uMass.value = view.mass;
}

function getShadowRadius() {
  const height = window.innerHeight;
  const angular = 2.62 * view.mass / Math.max(1.2, view.radius);
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(view.fov * 0.5));
  return (angular / tanHalf) * (height * 0.5);
}

function updateHud(now) {
  if (now - view.lastHudUpdate < 90) return;
  view.lastHudUpdate = now;

  const r = view.radius;
  const mass = view.mass;
  const dilation = r > mass * 1.0005 ? 1 / Math.sqrt(1 - mass / r) : Infinity;
  const redshift = Number.isFinite(dilation) ? dilation - 1 : Infinity;
  const cache = view.lastHud;

  const distanceHtml = `${r.toFixed(2)} <small>rs</small>`;
  if (cache.distance !== distanceHtml) { distanceEl.innerHTML = distanceHtml; cache.distance = distanceHtml; }

  const dilationHtml = Number.isFinite(dilation)
    ? `${dilation.toFixed(3)} <small>×</small>`
    : `∞ <small>×</small>`;
  if (cache.dilation !== dilationHtml) { dilationEl.innerHTML = dilationHtml; cache.dilation = dilationHtml; }

  const redshiftHtml = Number.isFinite(redshift)
    ? `${redshift.toFixed(3)} <small>z</small>`
    : `∞ <small>z</small>`;
  if (cache.redshift !== redshiftHtml) { redshiftEl.innerHTML = redshiftHtml; cache.redshift = redshiftHtml; }

  const elapsed = Math.abs(view.clockTime);
  const clockSign = view.clockTime < -0.05 ? "−" : "+";
  const hours = String(Math.floor(elapsed / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((elapsed % 3600) / 60)).padStart(2, "0");
  const seconds = String(Math.floor(elapsed % 60)).padStart(2, "0");
  const clockText = `T${clockSign} ${hours}:${minutes}:${seconds}`;
  if (cache.clock !== clockText) { clockEl.textContent = clockText; cache.clock = clockText; }

  const massText = `${(4.2 * mass).toFixed(1)}×10⁶ M☉`;
  if (cache.mass !== massText) { massValueEl.textContent = massText; cache.mass = massText; }

  const progress = clamp((r - 7.2) / (32 - 7.2), 0, 1);
  const markerTop = `${(15 + 70 * (1 - progress)).toFixed(1)}%`;
  if (cache.marker !== markerTop) { scaleMarker.style.top = markerTop; cache.marker = markerTop; }

  if (view.mode === "observe" && audio.started) {
    const proximity = clamp((18.2 - r) / 16.2, 0, 1);
    audio.setProximity(proximity);
  }
}

function updateHover(clientX, clientY) {
  if (view.mode !== "observe") {
    stage.classList.remove("is-hovering");
    return;
  }
  const dx = clientX - window.innerWidth * 0.5;
  const dy = clientY - window.innerHeight * 0.5;
  const hovering = Math.hypot(dx, dy) < getShadowRadius() * 1.12;
  if (hovering !== stage.classList.contains("is-hovering")) {
    stage.classList.toggle("is-hovering", hovering);
  }
}

function startDive() {
  if (view.mode !== "observe") return;
  view.mode = "diving";
  view.diveStartedAt = performance.now();
  view.diveFrom = {
    radius: view.radius,
    theta: view.theta,
    phi: view.phi,
    fov: view.fov,
  };
  view.captioned = false;
  view.flashed = false;
  view.dragging = false;
  stage.classList.add("is-diving");
  hud.setAttribute("aria-hidden", "true");
  stage.classList.remove("is-hovering");
  stage.classList.remove("is-slow", "is-reversed", "is-paused");
  view.slow = false;
  view.reverse = false;
  view.timeMode = "forward";
  timeButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.time === "forward"));
  shardsRoot.setAttribute("aria-hidden", "true");
  consoleEl.setAttribute("aria-hidden", "true");
  audio.setSlow(false);
  updateTimeState();
  audio.dive();
}

function endDive() {
  view.mode = "ended";
  view.radius = Math.min(view.radius, 2.05);
  view.targetRadius = view.radius;
  view.phi = 1.485;
  view.targetPhi = 1.485;
  view.fov = 64;
  view.targetFov = 64;
  uniforms.uDive.value = 1;
  uniforms.uExposure.value = 0.34;
  bloomPass.strength = 1.8;
  finalPass.uniforms.uDive.value = 1;
  finalPass.uniforms.uAberration.value = 0.0065;
  finalPass.uniforms.uVignette.value = 0.62;
  stage.classList.remove("is-captioned", "is-diving");
  stage.classList.add("is-ended");
  hud.setAttribute("aria-hidden", "true");
  endcard.classList.add("is-active");
  endcard.setAttribute("aria-hidden", "false");
  audio.setProximity(1);
  audio.horizon();
}

function returnToOutside() {
  if (view.mode !== "ended") return;
  view.mode = "returning";
  view.returnStartedAt = performance.now();
  view.returnFrom = {
    radius: view.radius,
    theta: view.theta,
    phi: view.phi,
    fov: view.fov,
  };
  view.flashed = false;
  stage.classList.remove("is-ended");
  hud.setAttribute("aria-hidden", "false");
  shardsRoot.setAttribute("aria-hidden", "false");
  consoleEl.setAttribute("aria-hidden", "false");
  endcard.classList.remove("is-active");
  endcard.setAttribute("aria-hidden", "true");
  flash.classList.remove("is-on");
  void flash.offsetWidth;
  flash.classList.add("is-on");
  audio.setProximity(0);
}

function resetView() {
  if (view.mode === "intro" || view.mode === "returning" || view.mode === "diving" || view.mode === "ended") return;
  view.mode = "observe";
  view.targetTheta = DEFAULT_VIEW.theta;
  view.targetPhi = DEFAULT_VIEW.phi;
  view.targetRadius = DEFAULT_VIEW.radius;
  view.targetFov = DEFAULT_VIEW.fov;
  view.slow = false;
  view.reverse = false;
  view.timeMode = "forward";
  view.targetMass = 1;
  massSlider.value = "1";
  massValueEl.textContent = "4.2×10⁶ M☉";
  stage.classList.remove("is-slow", "is-reversed", "is-paused");
  audio.setSlow(false);
  timeButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.time === "forward"));
  updateTimeState();
  uniforms.uDive.value = 0;
  finalPass.uniforms.uDive.value = 0;
  bloomPass.strength = 0.78;
  finalPass.uniforms.uAberration.value = 0.0011;
  finalPass.uniforms.uVignette.value = 0.34;
  uniforms.uExposure.value = 1.04;
  view.lastInteraction = performance.now();
}

function pulseTime(mode) {
  const pulseSize = Math.round(Math.min(getShadowRadius() * 2.3, Math.min(window.innerWidth, window.innerHeight) * 0.92));
  timePulseEl.style.setProperty("--pulse-size", `${pulseSize}px`);
  stage.classList.remove("is-pulse-forward", "is-pulse-pause", "is-pulse-reverse");
  void stage.offsetWidth;
  stage.classList.add(`is-pulse-${mode}`);
  window.setTimeout(() => stage.classList.remove(`is-pulse-${mode}`), 1500);
}

function updateTimeState() {
  const paused = view.slow;
  const reversed = view.reverse;
  timeStateEl.classList.toggle("is-on", paused || reversed);
  timeStateEl.classList.toggle("is-reverse", reversed);
  timeStateEl.querySelector("span").textContent = paused ? "时间静止" : reversed ? "时间逆流" : "时间顺流";
  timeStateEl.querySelector("small").textContent = paused ? "TIME PAUSED" : reversed ? "TIME REVERSED" : "TIME FORWARD";
}

function setTimeMode(mode) {
  if (view.mode !== "observe") return;
  view.timeMode = mode;
  view.slow = mode === "pause";
  view.reverse = mode === "reverse";
  stage.classList.toggle("is-reversed", view.reverse);
  stage.classList.toggle("is-paused", view.slow);
  timeButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.time === mode));
  audio.setSlow(view.slow || view.reverse);
  toastEl.classList.remove("is-on");
  window.clearTimeout(toastTimer);
  pulseTime(mode);
  updateTimeState();
  view.lastInteraction = performance.now();
  if (memoryEl.classList.contains("is-active")) updateMemoryResonance();
}

function cycleTimeMode() {
  if (view.mode !== "observe") return;
  const modes = ["forward", "pause", "reverse"];
  const next = modes[(modes.indexOf(view.timeMode) + 1) % modes.length];
  setTimeMode(next);
}

function openMemory(index) {
  if (view.mode !== "observe") return;
  activeShard = index;
  const shard = SHARDS[index];
  const collected = collectedShards.has(index);
  memoryIndexEl.textContent = `${String(index + 1).padStart(2, "0")} / 05`;
  memoryTextEl.textContent = shard.text;
  memoryMetaEl.textContent = `${shard.meta} · 共振 ${timeModeLabel(shard.mode)}`;
  updateMemoryResonance();
  stage.classList.add("is-modal");
  memoryEl.classList.add("is-active");
  memoryEl.setAttribute("aria-hidden", "false");
  view.lastInteraction = performance.now();
}

function updateMemoryResonance() {
  if (activeShard < 0) return;
  const shard = SHARDS[activeShard];
  const collected = collectedShards.has(activeShard);
  const resonant = view.timeMode === shard.mode;
  memTimeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.memTime === view.timeMode);
  });
  collectBtn.disabled = collected || !resonant;
  collectBtn.textContent = collected ? "已收录" : resonant ? "收下残片" : "尚未同频";
  memoryHintEl.textContent = collected
    ? "这片时间，已经属于你。"
    : resonant
      ? "时间与残片同频 · 现在可以收下它。"
      : `残片在「${timeModeLabel(shard.mode)}」中沉睡 · 将时间调至同频。`;
  memoryHintEl.classList.toggle("is-ready", resonant && !collected);
}

function closeMemory() {
  memoryEl.classList.remove("is-active");
  memoryEl.setAttribute("aria-hidden", "true");
  if (!archiveEl.classList.contains("is-active")) stage.classList.remove("is-modal");
  activeShard = -1;
}

function showToast(message, duration = 2600) {
  toastEl.textContent = message;
  toastEl.classList.add("is-on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("is-on"), duration);
}

function collectShard() {
  if (activeShard < 0 || collectedShards.has(activeShard)) {
    closeMemory();
    return;
  }
  if (view.timeMode !== SHARDS[activeShard].mode) {
    showToast(`残片尚未同频 · 需要「${timeModeLabel(SHARDS[activeShard].mode)}」`);
    return;
  }
  const index = activeShard;
  collectedShards.add(index);
  shardEls[index].classList.add("is-collected");
  shardEls[index].setAttribute("aria-label", `时间残片 ${String(index + 1).padStart(2, "0")} · 已收录`);
  shardCountEl.textContent = `${collectedShards.size} / 5`;
  closeMemory();
  showToast(`残片已收录 · ${collectedShards.size} / 5`);
  if (collectedShards.size === SHARDS.length) {
    window.setTimeout(unlockEcho, 1400);
  }
}

function openArchive() {
  if (view.mode !== "observe") return;
  archiveListEl.innerHTML = "";
  SHARDS.forEach((shard, index) => {
    const collected = collectedShards.has(index);
    const item = document.createElement("button");
    item.type = "button";
    item.className = `archive__item${collected ? "" : " is-locked"}`;
    item.innerHTML = `
      <span class="archive__num">残片 ${String(index + 1).padStart(2, "0")}</span>
      <span class="archive__text">${collected ? shard.text : "仍在时空中漂流。"}</span>
      <span class="archive__status">${collected ? "已收录" : `需 ${timeModeLabel(shard.mode)}`}</span>
    `;
    item.addEventListener("click", () => {
      if (!collected) return;
      closeArchive();
      openMemory(index);
    });
    archiveListEl.appendChild(item);
  });
  stage.classList.add("is-modal");
  archiveEl.classList.add("is-active");
  archiveEl.setAttribute("aria-hidden", "false");
}

function closeArchive() {
  archiveEl.classList.remove("is-active");
  archiveEl.setAttribute("aria-hidden", "true");
  if (!memoryEl.classList.contains("is-active")) stage.classList.remove("is-modal");
}

function unlockEcho() {
  if (echoUnlocked) return;
  echoUnlocked = true;
  setTimeMode("reverse");
  stage.classList.add("is-echo");
  echoEl.classList.add("is-active");
  echoEl.setAttribute("aria-hidden", "false");
  audio.horizon();
}

function continueAfterEcho() {
  echoEl.classList.remove("is-active");
  echoEl.setAttribute("aria-hidden", "true");
  stage.classList.remove("is-echo");
  showToast("时间正在逆流");
}

function updateShards() {
  const shadowRadius = getShadowRadius();
  const halfMin = Math.min(window.innerWidth, window.innerHeight) * 0.5;
  const tooClose = shadowRadius * 1.18 > halfMin * 0.92;
  if (tooClose !== view.tooClose) {
    view.tooClose = tooClose;
    stage.classList.toggle("is-too-close", tooClose);
    if (tooClose && view.mode === "observe") {
      showToast("残片在视界潮汐中失稳 · 拉远以重新捕获");
    }
  }
  shardEls.forEach((element, index) => {
    const shard = SHARDS[index];
    const angle = shard.angle + view.visualTime * shard.speed;
    const orbit = Math.max(shadowRadius * 1.18, Math.min(shadowRadius * 1.55, halfMin * 0.9));
    const x = Math.cos(angle) * orbit;
    const y = Math.sin(angle) * orbit * 0.82;
    element.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
  });
}

function updateDive(now) {
  const p = clamp((now - view.diveStartedAt) / 7600, 0, 1);
  const eased = p * p * p;
  view.targetRadius = lerp(view.diveFrom.radius, 2.06, eased);
  view.targetTheta = view.diveFrom.theta + p * 1.2;
  view.targetPhi = lerp(view.diveFrom.phi, 1.485, smoothstep(0, 0.36, p));
  view.targetFov = lerp(view.diveFrom.fov, 64, smoothstep(0.08, 0.78, p));

  uniforms.uDive.value = smoothstep(0.04, 0.94, p);
  bloomPass.strength = 0.78 + p * 1.0;
  finalPass.uniforms.uDive.value = uniforms.uDive.value;
  finalPass.uniforms.uAberration.value = 0.0011 + p * 0.0054;
  finalPass.uniforms.uVignette.value = 0.34 + p * 0.28;
  uniforms.uExposure.value = 1.04 + p * 0.16;

  if (p > 0.4 && !view.captioned) {
    view.captioned = true;
    stage.classList.add("is-captioned");
  }
  if (p > 0.8 && !view.flashed) {
    view.flashed = true;
    flash.classList.remove("is-on");
    void flash.offsetWidth;
    flash.classList.add("is-on");
    audio.horizon();
  }
  if (p >= 1) endDive();
}

function updateReturn(now) {
  const p = clamp((now - view.returnStartedAt) / 3800, 0, 1);
  const eased = 1 - Math.pow(1 - p, 3);
  view.targetRadius = lerp(view.returnFrom.radius, DEFAULT_VIEW.radius, eased);
  view.targetTheta = lerp(view.returnFrom.theta, DEFAULT_VIEW.theta + 0.55, eased);
  view.targetPhi = lerp(view.returnFrom.phi, DEFAULT_VIEW.phi, eased);
  view.targetFov = lerp(view.returnFrom.fov, DEFAULT_VIEW.fov, eased);

  uniforms.uDive.value = 1 - p;
  bloomPass.strength = lerp(1.8, 0.78, eased);
  finalPass.uniforms.uDive.value = uniforms.uDive.value;
  finalPass.uniforms.uAberration.value = lerp(0.0065, 0.0011, eased);
  finalPass.uniforms.uVignette.value = lerp(0.62, 0.34, eased);
  uniforms.uExposure.value = lerp(0.34, 1.04, eased);

  if (p >= 1) {
    view.mode = "observe";
    view.lastInteraction = now;
    uniforms.uDive.value = 0;
    finalPass.uniforms.uDive.value = 0;
    uniforms.uExposure.value = 1.04;
  }
}

function enterObservation() {
  if (view.mode !== "intro") return;
  view.mode = "observe";
  view.startTime = performance.now();
  view.lastInteraction = view.startTime;
  stage.classList.add("is-observing");
  intro.classList.add("is-leaving");
  intro.setAttribute("aria-hidden", "true");
  hud.setAttribute("aria-hidden", "false");
  shardsRoot.setAttribute("aria-hidden", "false");
  consoleEl.setAttribute("aria-hidden", "false");
  view.clockTime = 0;
  audio.start();
  window.setTimeout(() => {
    if (view.mode === "observe" && collectedShards.size === 0) {
      showToast("点击闪光的「时间残片」· 收集 5 段记忆", 4600);
    }
  }, 1500);
}

function toggleMute() {
  audio.toggleMute().then((muted) => {
    stage.classList.toggle("is-muted", muted);
    soundBtn.setAttribute("aria-label", muted ? "打开声音" : "关闭声音");
  });
}

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch {
    // Fullscreen can be denied; the experience still works.
  }
}

function onPointerDown(event) {
  if (event.button !== 0 && event.pointerType === "mouse") return;
  if (view.mode !== "observe") return;
  view.dragging = true;
  view.dragDistance = 0;
  view.lastPointerX = event.clientX;
  view.lastPointerY = event.clientY;
  view.lastInteraction = performance.now();
  stage.classList.add("is-dragging");
  canvas.setPointerCapture?.(event.pointerId);
}

function onPointerMove(event) {
  const x = event.clientX;
  const y = event.clientY;
  cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  if (!stage.classList.contains("has-cursor")) stage.classList.add("has-cursor");

  const overScene = view.dragging || event.target === canvas;
  if (!overScene) {
    if (stage.classList.contains("is-hovering")) stage.classList.remove("is-hovering");
    return;
  }

  view.pointerX = (x / window.innerWidth) * 2 - 1;
  view.pointerY = -((y / window.innerHeight) * 2 - 1);

  if (view.dragging) {
    const dx = x - view.lastPointerX;
    const dy = y - view.lastPointerY;
    view.dragDistance += Math.abs(dx) + Math.abs(dy);
    view.targetTheta -= dx * 0.0048;
    view.targetPhi = clamp(view.targetPhi + dy * 0.0036, 0.58, 2.54);
    view.lastPointerX = x;
    view.lastPointerY = y;
    view.lastInteraction = performance.now();
  }
  updateHover(x, y);
}

function onPointerUp(event) {
  if (!view.dragging) return;
  view.dragging = false;
  stage.classList.remove("is-dragging");
  canvas.releasePointerCapture?.(event.pointerId);
  view.lastInteraction = performance.now();
  const wasClick = view.dragDistance < 7;
  if (wasClick && view.mode === "observe") {
    updateHover(event.clientX, event.clientY);
    if (stage.classList.contains("is-hovering")) startDive();
  }
}

function onWheel(event) {
  if (view.mode !== "observe") return;
  event.preventDefault();
  view.targetRadius = clamp(view.targetRadius * Math.exp(event.deltaY * 0.00115), 7.2, 32);
  view.lastInteraction = performance.now();
}

function onPointerLeave() {
  stage.classList.remove("is-hovering", "has-cursor");
  view.pointerX = 0;
  view.pointerY = 0;
}

function onKeyDown(event) {
  if (event.code === "Space") {
    event.preventDefault();
    cycleTimeMode();
  } else if (event.code === "KeyR") {
    resetView();
  } else if (event.code === "KeyF") {
    toggleFullscreen();
  } else if (event.code === "KeyM") {
    toggleMute();
  } else if (event.code === "Escape") {
    if (memoryEl.classList.contains("is-active")) {
      closeMemory();
    } else if (archiveEl.classList.contains("is-active")) {
      closeArchive();
    } else if (echoEl.classList.contains("is-active")) {
      continueAfterEcho();
    } else if (view.mode === "ended") {
      returnToOutside();
    }
  }
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  composer.setSize(width, height);
  renderer.getDrawingBufferSize(drawingBufferSize);
  uniforms.uResolution.value.copy(drawingBufferSize);
  finalPass.uniforms.uResolution.value.copy(drawingBufferSize);
  uniforms.uAspect.value = width / height;
  view.lastInteraction = performance.now();
}

function updateReticle() {
  const shadowRadius = getShadowRadius();
  const shadowSize = Math.round(clamp(shadowRadius * 2, 120, Math.min(window.innerWidth, window.innerHeight) * 1.55));
  if (shadowSize !== view.lastShadowSize) {
    shadowEl.style.width = `${shadowSize}px`;
    shadowEl.style.height = `${shadowSize}px`;
    view.lastShadowSize = shadowSize;
  }
  if (view.mode === "observe" || view.mode === "intro") {
    const reticleSize = Math.round(clamp(shadowRadius * 2.28, 160, Math.min(window.innerWidth, window.innerHeight) * 0.84));
    if (reticleSize !== view.lastReticleSize) {
      reticle.style.width = `${reticleSize}px`;
      reticle.style.height = `${reticleSize}px`;
      view.lastReticleSize = reticleSize;
    }
  }
}

enterBtn.addEventListener("click", enterObservation);
returnBtn.addEventListener("click", returnToOutside);
diveBtn.addEventListener("click", startDive);
soundBtn.addEventListener("click", toggleMute);
fullscreenBtn.addEventListener("click", toggleFullscreen);
timeButtons.forEach((button) => button.addEventListener("click", () => setTimeMode(button.dataset.time)));
memTimeButtons.forEach((button) => button.addEventListener("click", () => setTimeMode(button.dataset.memTime)));
massSlider.addEventListener("input", () => {
  view.targetMass = parseFloat(massSlider.value);
  massValueEl.textContent = `${(4.2 * view.targetMass).toFixed(1)}×10⁶ M☉`;
  view.lastInteraction = performance.now();
});
archiveBtn.addEventListener("click", openArchive);
closeArchiveBtn.addEventListener("click", closeArchive);
archiveEl.addEventListener("click", (event) => {
  if (event.target === archiveEl) closeArchive();
});
collectBtn.addEventListener("click", collectShard);
closeMemoryBtn.addEventListener("click", closeMemory);
memoryEl.addEventListener("click", (event) => {
  if (event.target === memoryEl) closeMemory();
});
echoContinueBtn.addEventListener("click", continueAfterEcho);
echoEl.addEventListener("click", (event) => {
  if (event.target === echoEl) continueAfterEcho();
});
canvas.addEventListener("pointerdown", onPointerDown);
window.addEventListener("pointermove", onPointerMove);
window.addEventListener("pointerup", onPointerUp);
stage.addEventListener("pointerleave", onPointerLeave);
canvas.addEventListener("wheel", onWheel, { passive: false });
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
canvas.addEventListener("dblclick", resetView);
window.addEventListener("keydown", onKeyDown);
window.addEventListener("resize", onResize);
document.addEventListener("visibilitychange", () => audio.setSuspended(document.hidden));

// A gentle, always-on drift keeps the observatory alive even before input.
let previousTime = performance.now();
let firstFrame = true;
let frameCount = 0;
let fpsTime = 0;

function animate(time) {
  const dt = Math.min((time - previousTime) / 1000, 0.05);
  previousTime = time;

  const timeScale = view.slow ? 0 : view.reverse ? -1 : 1;
  view.visualTime += dt * timeScale * (reducedMotion ? 0.22 : 1);
  view.clockTime += dt * timeScale * (reducedMotion ? 0.22 : 1);
  view.mass += (view.targetMass - view.mass) * (1 - Math.exp(-dt * 3.5));
  uniforms.uReverse.value += ((view.reverse ? 1 : 0) - uniforms.uReverse.value) * (1 - Math.exp(-dt * 2.5));
  uniforms.uFreeze.value += ((view.slow ? 1 : 0) - uniforms.uFreeze.value) * (1 - Math.exp(-dt * 4.2));
  uniforms.uTime.value = view.visualTime;
  uniforms.uTimeScale.value = 1;
  finalPass.uniforms.uTime.value = view.visualTime;

  if (view.mode === "observe" || view.mode === "intro") {
    const idle = time - view.lastInteraction > 2600;
    const drift = view.slow ? 0.0015 : reducedMotion ? 0.0015 : 0.0075;
    if (idle) view.targetTheta += dt * drift;
  }

  if (view.mode === "diving") updateDive(time);
  if (view.mode === "returning") updateReturn(time);

  updateCamera(dt);
  updateHud(time);
  updateReticle();
  updateShards();

  composer.render();

  if (firstFrame) {
    firstFrame = false;
    window.setTimeout(() => loader.classList.add("is-done"), 780);
  }

  frameCount += 1;
  fpsTime += dt;
  if (fpsTime > 2.5) {
    const fps = frameCount / fpsTime;
    window.__universeFps = fps;
    frameCount = 0;
    fpsTime = 0;
  }
}

renderer.setAnimationLoop(animate);

// A small debug handle makes the piece easier to inspect and test.
window.__universe = {
  view,
  uniforms,
  camera,
  composer,
  startDive,
  returnToOutside,
  resetView,
  renderer,
  getFps: () => window.__universeFps || 0,
  setQuality: (scale = 1, steps = 188) => {
    renderer.setPixelRatio(scale);
    composer.setPixelRatio(scale);
    composer.setSize(window.innerWidth, window.innerHeight);
    renderer.getDrawingBufferSize(drawingBufferSize);
    uniforms.uResolution.value.copy(drawingBufferSize);
    finalPass.uniforms.uResolution.value.copy(drawingBufferSize);
    uniforms.uSteps.value = steps;
  },
};

// Hide the loader if something went wrong before the first frame.
window.setTimeout(() => {
  if (loader && !loader.classList.contains("is-done")) loader.classList.add("is-done");
}, 7000);



































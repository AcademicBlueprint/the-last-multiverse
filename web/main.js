// Main bootstrapper for The Last Multiverse: A First and Third Person Shooter.
// Strictly multi-file modular architecture: Rust WASM (60 Hz zero-copy Float32Array) + Three.js r187.

import * as THREE from 'three';
import initWasm, { GameSim } from './pkg/multiverse_sim.js';
import { createAudioSystem } from './audio.js';
import {
  loadCharacterModel,
  loadLevelMap,
  unloadLevelMap,
  loadEnemyAndWeaponModels,
} from './assets.js';
import { createProceduralHumanoid } from './proceduralRig.js';
import { createEnemyPool } from './enemies.js';
import { createWeaponAnimator, WEAPON_META } from './weaponAnim.js';
import { createCameraRig } from './cameraRig.js';
import { createInputController } from './input.js';

const QUALITY_PRESETS = {
  low: { label: 'LOW', dpr: 1.0, shadows: false, shadowSize: 512 },
  medium: { label: 'MED', dpr: 1.25, shadows: true, shadowSize: 512 },
  high: { label: 'HIGH', dpr: 1.5, shadows: true, shadowSize: 1024 },
};
const QUALITY_ORDER = ['low', 'medium', 'high'];

// DOM elements
const canvas = document.getElementById('game-canvas');
const charOverlay = document.getElementById('char-select-overlay');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingBarFill = document.getElementById('loading-bar-fill');
const loadingText = document.getElementById('loading-text');
const hudEl = document.getElementById('hud');
const endOverlay = document.getElementById('end-overlay');
const endTitle = document.getElementById('end-title');
const endSubtitle = document.getElementById('end-subtitle');

const hpFill = document.getElementById('hp-fill');
const hpText = document.getElementById('hp-text');
const waveText = document.getElementById('wave-text');
const camBadge = document.getElementById('cam-mode-badge');
const muteBtn = document.getElementById('mute-btn');
const qualityCycleBtn = document.getElementById('quality-cycle-btn');
const bossHud = document.getElementById('boss-hud');
const bossHpFill = document.getElementById('boss-hp-fill');
const weaponNameEl = document.getElementById('weapon-name');
const ammoTextEl = document.getElementById('ammo-text');
const hitmarkerEl = document.getElementById('hitmarker');
const sniperScopeEl = document.getElementById('sniper-scope');
const damageVignetteEl = document.getElementById('damage-vignette');

const levelSelect = document.getElementById('level-select');
const qualitySelect = document.getElementById('quality-select');
const startBtn = document.getElementById('start-btn');
const retryBtn = document.getElementById('retry-btn');
const menuBtn = document.getElementById('menu-btn');

// Three.js r187 Renderer, Scene, Camera, Lights, Timer
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2234);
scene.fog = new THREE.FogExp2(0x1a2234, 0.011);

const camera = new THREE.PerspectiveCamera(
  65,
  window.innerWidth / window.innerHeight,
  0.08,
  240
);
scene.add(camera);

const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.45);
sunLight.position.set(18, 32, 14);
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 95;
sunLight.shadow.camera.left = -30;
sunLight.shadow.camera.right = 30;
sunLight.shadow.camera.top = 30;
sunLight.shadow.camera.bottom = -30;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

// Lightweight blob shadow for Low quality preset
const blobShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.55, 16),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42 })
);
blobShadow.rotation.x = -Math.PI / 2;
blobShadow.position.y = 0.02;
scene.add(blobShadow);

// Expose for smoke checks & debugging (per threejs-scene-setup)
Object.assign(window, { renderer, scene });

// Core subsystems
const audio = createAudioSystem('./assets/audio');
const cameraRig = createCameraRig(camera);

let selectedChar = 'goku';
let selectedLevel = 1;
let qualityKey = 'medium';

let wasmExports = null;
let sim = null;
let playerView = null;
let enemyView = null;
let cachedEnemyPtr = 0;
let cachedEnemyLen = 0;
let enemyStride = 11;

let activeMapRoot = null;
let sharedAssets = null;
let playerRig = null;
let enemyPool = null;
let weaponAnim = null;

let isPlaying = false;
let gameEnded = false;
let accumulator = 0;
const FIXED_DT = 1 / 60;

let lastShotEvent = 0;
let lastFootstepEvent = 0;
let lastHitEvent = 0;
let lastHp = 100;
let hitmarkerTimer = 0;
let damageFlashTimer = 0;

// Pre-allocated state objects (zero per-frame allocations)
const _camState = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  recoilPitch: 0,
  cameraDist: 3.4,
  isAds: false,
  weaponSlot: 1,
};

const _rigState = {
  walkPhase: 0,
  speed: 0,
  grounded: true,
  aimPitch: 0,
  recoilKick: 0,
  isDead: false,
};

const _weaponState = {
  isAds: false,
  walkPhase: 0,
  speed: 0,
};

const input = createInputController(canvas, {
  onUserGesture: () => {
    audio.unlock();
  },
  onToggleCamera: () => {
    const fps = cameraRig.toggleMode();
    camBadge.textContent = fps ? 'FPS' : 'TPS';
  },
  onWeaponChange: (slot) => {
    updateWeaponSlotUI(slot);
    if (weaponAnim) weaponAnim.setSlot(slot);
  },
});

function applyQuality(key) {
  qualityKey = QUALITY_PRESETS[key] ? key : 'medium';
  const preset = QUALITY_PRESETS[qualityKey];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dpr));
  renderer.shadowMap.enabled = preset.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sunLight.castShadow = preset.shadows;
  if (sunLight.shadow.mapSize.width !== preset.shadowSize) {
    sunLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
    if (sunLight.shadow.map) {
      sunLight.shadow.map.dispose();
      sunLight.shadow.map = null;
    }
  }
  blobShadow.visible = !preset.shadows;
  qualityCycleBtn.textContent = preset.label;
  if (qualitySelect) qualitySelect.value = qualityKey;
}

function updateWeaponSlotUI(slot) {
  const meta = WEAPON_META[slot] || WEAPON_META[1];
  weaponNameEl.textContent = meta.name;
  document.querySelectorAll('.slot-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.slot) === slot);
  });
}

function setLoading(pct, message) {
  loadingBarFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  loadingText.textContent = message;
}

function refreshZeroCopyViews() {
  if (!wasmExports || !sim) return;
  const memBuf = wasmExports.memory.buffer;
  const pPtr = sim.player_ptr();
  const pLen = sim.player_len();
  if (!playerView || playerView.buffer !== memBuf || playerView.byteOffset !== pPtr) {
    playerView = new Float32Array(memBuf, pPtr, pLen);
  }
  const ePtr = sim.enemies_ptr();
  const eLen = sim.enemies_len();
  if (
    !enemyView ||
    enemyView.buffer !== memBuf ||
    cachedEnemyPtr !== ePtr ||
    cachedEnemyLen !== eLen
  ) {
    cachedEnemyPtr = ePtr;
    cachedEnemyLen = eLen;
    enemyView = new Float32Array(memBuf, ePtr, eLen);
  }
}

async function deploySession() {
  audio.unlock();
  charOverlay.classList.add('hidden');
  endOverlay.classList.add('hidden');
  loadingOverlay.classList.remove('hidden');
  setLoading(8, 'Initializing Rust WASM simulation...');

  try {
    if (!wasmExports) {
      wasmExports = await initWasm();
      sim = new GameSim();
      enemyStride = sim.enemy_stride();
    }

    setLoading(24, `Loading ${selectedChar.toUpperCase()} rig...`);
    if (playerRig) {
      scene.remove(playerRig.root);
      playerRig = null;
    }
    const charData = await loadCharacterModel(selectedChar);
    playerRig = createProceduralHumanoid(charData, charData.profileId);
    scene.add(playerRig.root);

    setLoading(46, 'Loading enemies & 4 weapons...');
    if (!sharedAssets) {
      sharedAssets = await loadEnemyAndWeaponModels((p) => {
        setLoading(46 + p * 22, 'Loading Warrior Plague Boss & weapons...');
      });
      enemyPool = createEnemyPool(scene, sharedAssets.enemies);
      weaponAnim = createWeaponAnimator(sharedAssets.weapons, camera, playerRig.handSocket);
    } else {
      enemyPool.clear();
      weaponAnim.setHandSocket(playerRig.handSocket);
    }

    setLoading(72, `Loading Level ${selectedLevel} map...`);
    if (activeMapRoot) {
      unloadLevelMap(scene, activeMapRoot);
      activeMapRoot = null;
    }
    const mapResult = await loadLevelMap(scene, selectedLevel, (p) => {
      setLoading(72 + p * 24, `Streaming Level ${selectedLevel} geometry...`);
    });
    activeMapRoot = mapResult.mapRoot;
    scene.background.setHex(mapResult.config.skyColor);
    scene.fog.color.setHex(mapResult.config.fogColor);
    scene.fog.density = mapResult.config.fogDensity;

    // Load AABBs into Rust WASM and reset simulation state
    sim.load_level(selectedLevel, mapResult.aabbs);
    refreshZeroCopyViews();

    lastShotEvent = playerView[16];
    lastFootstepEvent = playerView[15];
    lastHitEvent = playerView[17];
    lastHp = playerView[8];
    accumulator = 0;
    gameEnded = false;
    isPlaying = true;

    input.resetLook();
    input.setWeaponSlot(1);
    cameraRig.setFirstPerson(false);
    camBadge.textContent = 'TPS';
    updateWeaponSlotUI(1);
    weaponAnim.setSlot(1);
    weaponAnim.setMode(false);

    setLoading(100, 'Ready!');
    loadingOverlay.classList.add('hidden');
    hudEl.classList.remove('hidden');
    input.setEnabled(true);
  } catch (err) {
    setLoading(100, `Load failed: ${err.message}`);
  }
}

// UI Event Listeners
document.querySelectorAll('.char-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.char-card').forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
    selectedChar = card.dataset.char || 'goku';
  });
});

levelSelect.addEventListener('change', () => {
  selectedLevel = Number(levelSelect.value) || 1;
  startBtn.textContent =
    selectedLevel === 1
      ? 'DEPLOY TO LEVEL 1'
      : `PREVIEW LEVEL ${selectedLevel} (STUB)`;
});

qualitySelect.addEventListener('change', () => {
  applyQuality(qualitySelect.value);
});

startBtn.addEventListener('click', () => {
  selectedLevel = Number(levelSelect.value) || 1;
  applyQuality(qualitySelect.value);
  deploySession();
});

retryBtn.addEventListener('click', () => {
  deploySession();
});

menuBtn.addEventListener('click', () => {
  isPlaying = false;
  input.setEnabled(false);
  if (document.pointerLockElement && document.exitPointerLock) {
    document.exitPointerLock();
  }
  hudEl.classList.add('hidden');
  endOverlay.classList.add('hidden');
  charOverlay.classList.remove('hidden');
});

muteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const next = !audio.isMuted();
  audio.setMuted(next);
  muteBtn.textContent = next ? 'SFX OFF' : 'SFX ON';
});

qualityCycleBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const idx = (QUALITY_ORDER.indexOf(qualityKey) + 1) % QUALITY_ORDER.length;
  applyQuality(QUALITY_ORDER[idx]);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Initialize default mobile-friendly Medium graphics preset
applyQuality('medium');

// Main Three.js r187 loop using THREE.Timer (connected to document for hidden-tab safety)
const timer = new THREE.Timer();
timer.connect(document);

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);

  if (isPlaying && sim && playerRig && enemyPool && weaponAnim) {
    const sample = input.sample();

    // Fixed 60 Hz WASM simulation accumulator (max 4 substeps to prevent spiral of death)
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 4) {
      sim.step(FIXED_DT, sample.bits, sample.yaw, sample.pitch, sample.weaponSlot);
      accumulator -= FIXED_DT;
      steps += 1;
    }

    refreshZeroCopyViews();

    // Read zero-copy PlayerState Float32Array
    const px = playerView[0];
    const py = playerView[1];
    const pz = playerView[2];
    const vx = playerView[3];
    const vz = playerView[5];
    const yaw = playerView[6];
    const pitch = playerView[7];
    const hp = playerView[8];
    const weaponSlot = Math.round(playerView[10]);
    const recoilPitch = playerView[11];
    const recoilKick = playerView[12];
    const walkPhase = playerView[13];
    const grounded = playerView[14] > 0.5;
    const footstepEvent = playerView[15];
    const shotEvent = playerView[16];
    const hitEvent = playerView[17];
    const ammo = Math.round(playerView[18]);
    const magSize = Math.round(playerView[19]);
    const cameraDist = playerView[20];
    const waveIndex = Math.round(playerView[21]);
    const bossActiveFlag = playerView[22] > 0.5;
    const levelCleared = playerView[23] > 0.5;

    const horizSpeed = Math.hypot(vx, vz);

    // Trigger minimal WAV audio & weapon recoil visuals on Rust events
    if (shotEvent > lastShotEvent) {
      lastShotEvent = shotEvent;
      const meta = WEAPON_META[weaponSlot] || WEAPON_META[1];
      audio.playGunshot(meta.pitchScale);
      weaponAnim.triggerShot();
    }
    if (footstepEvent > lastFootstepEvent) {
      lastFootstepEvent = footstepEvent;
      audio.playFootstep(footstepEvent);
    }
    if (hitEvent > lastHitEvent) {
      lastHitEvent = hitEvent;
      hitmarkerTimer = 0.14;
      hitmarkerEl.classList.remove('hidden');
    }
    if (hp < lastHp) {
      damageFlashTimer = 0.25;
      damageVignetteEl.style.opacity = '1';
    }
    lastHp = hp;

    if (hitmarkerTimer > 0) {
      hitmarkerTimer = Math.max(0, hitmarkerTimer - dt);
      if (hitmarkerTimer === 0) hitmarkerEl.classList.add('hidden');
    }
    if (damageFlashTimer > 0) {
      damageFlashTimer = Math.max(0, damageFlashTimer - dt);
      if (damageFlashTimer === 0) damageVignetteEl.style.opacity = '0';
    }

    // Update Camera Rig (TPS spring-arm / FPS eye-height + ADS FOV)
    _camState.x = px;
    _camState.y = py;
    _camState.z = pz;
    _camState.yaw = yaw;
    _camState.pitch = pitch;
    _camState.recoilPitch = recoilPitch;
    _camState.cameraDist = cameraDist;
    _camState.isAds = sample.isAds;
    _camState.weaponSlot = weaponSlot;

    const hidePlayerBody = cameraRig.update(dt, _camState);

    // Update Player Position & Universal Procedural Rig
    playerRig.root.position.set(px, py, pz);
    playerRig.root.rotation.y = yaw + Math.PI;
    blobShadow.position.set(px, 0.02, pz);

    _rigState.walkPhase = walkPhase;
    _rigState.speed = horizSpeed;
    _rigState.grounded = grounded;
    _rigState.aimPitch = pitch;
    _rigState.recoilKick = recoilKick;
    _rigState.isDead = hp <= 0;
    playerRig.update(dt, _rigState, hidePlayerBody);

    // Update Code-Animated Weapons (FPS & TPS)
    weaponAnim.setSlot(weaponSlot);
    weaponAnim.setMode(hidePlayerBody);
    _weaponState.isAds = sample.isAds;
    _weaponState.walkPhase = walkPhase;
    _weaponState.speed = horizSpeed;
    weaponAnim.update(dt, _weaponState, sample.lookDeltaX, sample.lookDeltaY);

    // Sniper scope overlay when ADS in FPS with Sniper Rifle (slot 3)
    const showScope = hidePlayerBody && weaponSlot === 3 && sample.isAds;
    sniperScopeEl.classList.toggle('hidden', !showScope);

    // Sync Enemies & Warrior Plague Boss from zero-copy enemy Float32Array
    const enemyInfo = enemyPool.sync(dt, enemyView, enemyStride);

    // Update HUD
    hpFill.style.width = `${Math.max(0, Math.min(100, hp))}%`;
    hpText.textContent = `${Math.ceil(hp)}`;
    ammoTextEl.textContent = `${ammo} / ${magSize}`;
    waveText.textContent =
      selectedLevel === 1 ? `WAVE ${waveIndex} / 3` : `LEVEL ${selectedLevel} STUB`;

    const showBoss = bossActiveFlag || enemyInfo.bossActive;
    bossHud.classList.toggle('hidden', !showBoss);
    if (showBoss) {
      bossHpFill.style.width = `${Math.round(enemyInfo.bossHpRatio * 100)}%`;
    }

    // Check Victory / Defeat transitions
    if (!gameEnded && (levelCleared || hp <= 0)) {
      gameEnded = true;
      input.setEnabled(false);
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
      if (levelCleared) {
        endTitle.textContent = 'LEVEL 1 CLEARED!';
        endSubtitle.textContent = 'Warrior Plague defeated. Multiverse secured.';
      } else {
        endTitle.textContent = 'YOU WERE DEFEATED';
        endSubtitle.textContent = 'Try switching weapons or kiting the horde!';
      }
      endOverlay.classList.remove('hidden');
    }
  }

  renderer.render(scene, camera);
});

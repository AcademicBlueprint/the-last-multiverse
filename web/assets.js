// Async GLB/DRACO asset loader, 4-map manifest, Miku stage stripper, AABB extractor,
// strict GPU .dispose(), and stylized procedural fallbacks for any unuploaded GLBs.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const DRACO_PATH = 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/';

export const CHARACTER_MANIFEST = {
  goku: {
    id: 'goku',
    name: 'Goku',
    url: './assets/models/player/goku.glb',
    targetHeight: 1.65,
    stripNonSkinned: false,
  },
  miku: {
    id: 'miku',
    name: 'Hatsune Miku',
    url: './assets/models/player/miku.glb',
    targetHeight: 1.65,
    stripNonSkinned: true, // Hides non-skinned stage prop (Object_174 / mesh_2)
  },
  big_doom: {
    id: 'big_doom',
    name: 'Big Doom',
    url: './assets/models/player/big_doom.glb',
    targetHeight: 1.85,
    stripNonSkinned: false,
  },
};

// All 4 Sketchfab world map slots wired cleanly; Level 1 is active full gameplay,
// Levels 2-4 are wired stub slots with strict GPU .dispose() switching.
export const LEVEL_MAPS = {
  1: {
    name: 'Level 1: Abandoned City Street',
    urls: [
      './assets/models/maps/abandoned_city_street_for_games.glb',
      './assets/models/maps/level_1.glb',
    ],
    targetSpan: 68,
    skyColor: 0x1a2234,
    fogColor: 0x1a2234,
    fogDensity: 0.011,
  },
  2: {
    name: 'Level 2: Firing Industry (Stub)',
    urls: [
      './assets/models/maps/coverfire_firing_industry_lowpoly.glb',
      './assets/models/maps/level_2.glb',
    ],
    targetSpan: 68,
    skyColor: 0x242830,
    fogColor: 0x242830,
    fogDensity: 0.01,
  },
  3: {
    name: 'Level 3: Snow Arena (Stub)',
    urls: [
      './assets/models/maps/snow_arena_tdm_shooting_map.glb',
      './assets/models/maps/level_3.glb',
    ],
    targetSpan: 68,
    skyColor: 0x9fb8cc,
    fogColor: 0x9fb8cc,
    fogDensity: 0.008,
  },
  4: {
    name: 'Level 4: Multiverse Nexus (Stub)',
    urls: ['./assets/models/maps/level_4.glb'],
    targetSpan: 68,
    skyColor: 0x141026,
    fogColor: 0x141026,
    fogDensity: 0.012,
  },
};

const ENEMY_URLS = {
  zombie_basic: './assets/models/enemies/zombie_basic.glb',
  zombie_runner: './assets/models/enemies/zombie_runner.glb',
  boss_warrior_plague: './assets/models/enemies/boss_warrior_plague.glb',
};

const WEAPON_URLS = {
  pistol: './assets/models/weapons/pistol.glb',
  rifle: './assets/models/weapons/rifle.glb',
  shotgun: './assets/models/weapons/shotgun.glb',
  sniper: './assets/models/weapons/sniper.glb',
};

function createLoader() {
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(DRACO_PATH);
  gltfLoader.setDRACOLoader(dracoLoader);
  return gltfLoader;
}

const sharedLoader = createLoader();

function loadGLTFOptional(url, onProgress) {
  return new Promise((resolve) => {
    sharedLoader.load(
      url,
      (gltf) => resolve(gltf),
      (evt) => {
        if (onProgress && evt.total > 0) {
          onProgress(evt.loaded / evt.total);
        }
      },
      () => resolve(null)
    );
  });
}

function normalizeCharacter(root, targetHeight, stripNonSkinned) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      if (stripNonSkinned && !obj.isSkinnedMesh) {
        obj.visible = false;
        return;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
    }
  });

  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  root.traverse((obj) => {
    if (obj.isMesh && obj.visible) {
      box.expandByObject(obj);
    }
  });

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = size.y > 0.01 ? size.y : 1.7;
  const scale = targetHeight / height;
  root.scale.multiplyScalar(scale);
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3();
  root.traverse((obj) => {
    if (obj.isMesh && obj.visible) {
      scaledBox.expandByObject(obj);
    }
  });
  scaledBox.getCenter(center);

  const wrapper = new THREE.Group();
  root.position.set(-center.x, -scaledBox.min.y, -center.z);
  wrapper.add(root);
  return wrapper;
}

/**
 * Loads one of the 3 playable characters ('goku', 'miku', 'big_doom').
 */
export async function loadCharacterModel(charId, onProgress) {
  const cfg = CHARACTER_MANIFEST[charId] || CHARACTER_MANIFEST.goku;
  const gltf = await loadGLTFOptional(cfg.url, onProgress);
  if (gltf) {
    const wrapped = normalizeCharacter(gltf.scene, cfg.targetHeight, cfg.stripNonSkinned);
    return {
      scene: wrapped,
      rawScene: gltf.scene,
      animations: gltf.animations || [],
      profileId: cfg.id,
      isFallback: false,
    };
  }
  return {
    scene: buildFallbackHumanoid(0x38bdf8, cfg.targetHeight),
    rawScene: null,
    animations: [],
    profileId: 'fallback',
    isFallback: true,
  };
}

/**
 * Strictly disposes every geometry, material, and texture inside a map subtree.
 */
export function unloadLevelMap(scene, mapRoot) {
  if (!mapRoot) return;
  scene.remove(mapRoot);
  mapRoot.traverse((obj) => {
    if (obj.isMesh) {
      if (obj.geometry) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const key of [
          'map',
          'normalMap',
          'roughnessMap',
          'metalnessMap',
          'emissiveMap',
          'aoMap',
          'alphaMap',
        ]) {
          if (mat[key] && typeof mat[key].dispose === 'function') {
            mat[key].dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

/**
 * Loads a world map GLB (or procedural fallback arena) and extracts flat Box3 AABBs for Rust.
 */
export async function loadLevelMap(scene, levelIndex, onProgress) {
  const idx = Math.max(1, Math.min(4, Number(levelIndex) || 1));
  const cfg = LEVEL_MAPS[idx];

  let gltf = null;
  for (const url of cfg.urls) {
    gltf = await loadGLTFOptional(url, onProgress);
    if (gltf) break;
  }

  let mapRoot;
  if (gltf) {
    mapRoot = new THREE.Group();
    const raw = gltf.scene;
    raw.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxHoriz = Math.max(size.x, size.z, 1);
    const scale = maxHoriz > 110 || maxHoriz < 25 ? cfg.targetSpan / maxHoriz : 1.0;
    raw.scale.multiplyScalar(scale);
    raw.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(raw);
    scaledBox.getCenter(center);
    raw.position.set(-center.x, -scaledBox.min.y, -center.z);

    raw.traverse((obj) => {
      if (obj.isMesh) {
        obj.receiveShadow = true;
        obj.castShadow = false;
      }
    });
    mapRoot.add(raw);
  } else {
    mapRoot = buildFallbackArena(idx);
  }

  // Always add an invisible safety ground plane shadow-catcher at y = 0.
  const floorGeo = new THREE.PlaneGeometry(160, 160);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x1d2330,
    roughness: 0.95,
    metalness: 0.05,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  mapRoot.add(floor);

  scene.add(mapRoot);
  mapRoot.updateMatrixWorld(true);

  // Extract reasonable obstacle AABBs for Rust collision while keeping spawn (0, 0, 0) clear.
  const aabbList = [];
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();

  mapRoot.traverse((obj) => {
    if (!obj.isMesh || obj === floor) return;
    tmpBox.setFromObject(obj);
    tmpBox.getSize(tmpSize);
    // Keep solid mid-sized obstacles/walls; skip tiny props or whole-map envelopes.
    if (
      tmpSize.y < 0.6 ||
      tmpSize.x < 0.4 ||
      tmpSize.z < 0.4 ||
      tmpSize.x > 40 ||
      tmpSize.z > 40
    ) {
      return;
    }
    // Never trap the player spawn point (0, 0, 0).
    if (
      tmpBox.min.x < 2.2 &&
      tmpBox.max.x > -2.2 &&
      tmpBox.min.z < 2.2 &&
      tmpBox.max.z > -2.2
    ) {
      return;
    }
    aabbList.push(
      tmpBox.min.x,
      tmpBox.min.y,
      tmpBox.min.z,
      tmpBox.max.x,
      tmpBox.max.y,
      tmpBox.max.z
    );
  });

  return {
    mapRoot,
    aabbs: new Float32Array(aabbList),
    config: cfg,
  };
}

/**
 * Loads enemy & weapon GLBs with crisp stylized fallbacks for any asset not yet uploaded.
 */
export async function loadEnemyAndWeaponModels(onProgress) {
  const keys = [
    ['boss', ENEMY_URLS.boss_warrior_plague],
    ['zombie_basic', ENEMY_URLS.zombie_basic],
    ['zombie_runner', ENEMY_URLS.zombie_runner],
    ['pistol', WEAPON_URLS.pistol],
    ['rifle', WEAPON_URLS.rifle],
    ['shotgun', WEAPON_URLS.shotgun],
    ['sniper', WEAPON_URLS.sniper],
  ];

  let done = 0;
  const loaded = {};
  await Promise.all(
    keys.map(async ([key, url]) => {
      loaded[key] = await loadGLTFOptional(url);
      done += 1;
      if (onProgress) onProgress(done / keys.length);
    })
  );

  const bossModel = loaded.boss
    ? {
        scene: normalizeCharacter(loaded.boss.scene, 2.6, false),
        rawScene: loaded.boss.scene,
        animations: loaded.boss.animations || [],
        isFallback: false,
      }
    : {
        scene: buildFallbackHumanoid(0x9333ea, 2.6),
        rawScene: null,
        animations: [],
        isFallback: true,
      };

  const zombieBasic = loaded.zombie_basic
    ? {
        scene: normalizeCharacter(loaded.zombie_basic.scene, 1.72, false),
        animations: loaded.zombie_basic.animations || [],
        isFallback: false,
      }
    : {
        scene: buildFallbackZombie(0x4d7c0f, 1.72),
        animations: [],
        isFallback: true,
      };

  const zombieRunner = loaded.zombie_runner
    ? {
        scene: normalizeCharacter(loaded.zombie_runner.scene, 1.64, false),
        animations: loaded.zombie_runner.animations || [],
        isFallback: false,
      }
    : {
        scene: buildFallbackZombie(0xb91c1c, 1.64),
        animations: [],
        isFallback: true,
      };

  const weapons = {
    0: loaded.pistol ? loaded.pistol.scene : buildFallbackWeapon(0),
    1: loaded.rifle ? loaded.rifle.scene : buildFallbackWeapon(1),
    2: loaded.shotgun ? loaded.shotgun.scene : buildFallbackWeapon(2),
    3: loaded.sniper ? loaded.sniper.scene : buildFallbackWeapon(3),
  };

  return {
    enemies: {
      boss: bossModel,
      zombieBasic,
      zombieRunner,
      stubTrooper: {
        scene: buildFallbackHumanoid(0x64748b, 1.75),
        animations: [],
        isFallback: true,
      },
    },
    weapons,
  };
}

function buildFallbackArena(levelIndex) {
  const group = new THREE.Group();
  const palette = [0x334155, 0x475569, 0x64748b, 0x312e81];
  const color = palette[(levelIndex - 1) % palette.length];
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.1 });

  const coverSpots = [
    [-8, 1.1, -8, 3.2, 2.2, 1.2],
    [8, 1.1, -8, 3.2, 2.2, 1.2],
    [0, 1.4, -14, 4.5, 2.8, 1.4],
    [-14, 1.5, -18, 2.6, 3.0, 4.0],
    [14, 1.5, -18, 2.6, 3.0, 4.0],
    [-10, 1.0, 8, 3.6, 2.0, 1.2],
    [10, 1.0, 8, 3.6, 2.0, 1.2],
  ];

  for (const [x, y, z, w, h, d] of coverSpots) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function buildFallbackHumanoid(color, height) {
  const root = new THREE.Group();
  const s = height / 1.75;
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48 * s, 0.62 * s, 0.26 * s), bodyMat);
  torso.position.y = 1.08 * s;
  root.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.3 * s, 0.3 * s, 0.3 * s), bodyMat);
  head.position.y = 1.56 * s;
  root.add(head);

  const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.72 * s, 0.16 * s), darkMat);
  lLeg.position.set(-0.13 * s, 0.38 * s, 0);
  lLeg.name = 'fallback_lLeg';
  root.add(lLeg);

  const rLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16 * s, 0.72 * s, 0.16 * s), darkMat);
  rLeg.position.set(0.13 * s, 0.38 * s, 0);
  rLeg.name = 'fallback_rLeg';
  root.add(rLeg);

  const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.56 * s, 0.14 * s), bodyMat);
  lArm.position.set(-0.34 * s, 1.08 * s, 0);
  lArm.name = 'fallback_lArm';
  root.add(lArm);

  const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.56 * s, 0.14 * s), bodyMat);
  rArm.position.set(0.34 * s, 1.08 * s, 0);
  rArm.name = 'fallback_rArm';
  root.add(rArm);

  return root;
}

function buildFallbackZombie(skinColor, height) {
  const root = buildFallbackHumanoid(skinColor, height);
  // Zombie outstretched arms pose
  const lArm = root.getObjectByName('fallback_lArm');
  const rArm = root.getObjectByName('fallback_rArm');
  if (lArm) lArm.rotation.x = -Math.PI * 0.42;
  if (rArm) rArm.rotation.x = -Math.PI * 0.42;
  return root;
}

/**
 * Stylized low-poly 3D weapon fallbacks oriented pointing along -Z.
 */
function buildFallbackWeapon(slot) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x262b36, metalness: 0.75, roughness: 0.32 });
  const accent = new THREE.MeshStandardMaterial({
    color: [0x38bdf8, 0x94a3b8, 0xd97706, 0x10b981][slot],
    metalness: 0.5,
    roughness: 0.4,
  });

  if (slot === 0) {
    // Tactical Pistol
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.07, 0.28), metal);
    slide.position.set(0, 0.04, -0.08);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.13, 0.07), accent);
    grip.position.set(0, -0.04, 0.02);
    grip.rotation.x = 0.22;
    g.add(slide, grip);
  } else if (slot === 1) {
    // Assault Rifle
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.095, 0.56), metal);
    body.position.set(0, 0.02, -0.14);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.26, 8), accent);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.035, -0.52);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.16, 0.075), accent);
    mag.position.set(0, -0.09, -0.12);
    mag.rotation.x = -0.18;
    g.add(body, barrel, mag);
  } else if (slot === 2) {
    // Tactical Shotgun
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.09, 0.64), metal);
    body.position.set(0, 0.02, -0.16);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.075, 0.22), accent);
    pump.position.set(0, -0.015, -0.32);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 8), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.045, -0.54);
    g.add(body, pump, barrel);
  } else {
    // Marksman / Sniper Rifle
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.78), metal);
    body.position.set(0, 0.02, -0.22);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.44, 8), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.035, -0.78);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.24, 10), accent);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.105, -0.18);
    g.add(body, barrel, scope);
  }

  return g;
}

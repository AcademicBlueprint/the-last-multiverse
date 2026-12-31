// Enemy visual pool using SkeletonUtils.clone(), proceduralRig.js for Warrior Plague Boss,
// and pooled ground shockwave rings for boss slam attacks.

import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { createProceduralHumanoid } from './proceduralRig.js';

const KIND_SHAMBLER = 0;
const KIND_RUNNER = 1;
const KIND_BOSS = 2;

/**
 * Syncs Three.js enemy meshes & animations from the zero-copy Rust Float32Array enemy buffer.
 */
export function createEnemyPool(scene, enemyModels) {
  const instances = new Map();
  const shockwaves = [];

  const ringGeo = new THREE.RingGeometry(0.4, 0.85, 24);
  ringGeo.rotateX(-Math.PI / 2);

  function spawnShockwave(x, z) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.position.set(x, 0.08, z);
    scene.add(mesh);
    shockwaves.push({ mesh, age: 0, maxAge: 0.55 });
  }

  function createEntry(id, kind) {
    let source;
    let profileId = 'fallback';
    if (kind === KIND_BOSS) {
      source = enemyModels.boss;
      profileId = source.isFallback ? 'fallback' : 'boss_warrior_plague';
    } else if (kind === KIND_RUNNER) {
      source = enemyModels.zombieRunner;
    } else if (kind === KIND_SHAMBLER) {
      source = enemyModels.zombieBasic;
    } else {
      source = enemyModels.stubTrooper;
    }

    const clonedScene = SkeletonUtils.clone(source.scene);
    scene.add(clonedScene);

    let rig = null;
    let mixer = null;
    if (kind === KIND_BOSS) {
      rig = createProceduralHumanoid({ scene: clonedScene }, profileId);
    } else if (source.animations && source.animations.length > 0) {
      mixer = new THREE.AnimationMixer(clonedScene);
      const action = mixer.clipAction(source.animations[0]);
      action.play();
    } else {
      rig = createProceduralHumanoid({ scene: clonedScene }, 'fallback');
    }

    return {
      id,
      kind,
      root: clonedScene,
      rig,
      mixer,
      walkPhase: Math.random() * Math.PI * 2,
      lastHp: Infinity,
      lastAttackEvent: 0,
      prevX: 0,
      prevZ: 0,
    };
  }

  function sync(dt, enemyView, stride = 11) {
    const seen = new Set();
    let bossHpRatio = 0;
    let bossActive = false;

    const count = Math.floor(enemyView.length / stride);
    for (let i = 0; i < count; i++) {
      const base = i * stride;
      const id = Math.round(enemyView[base + 0]);
      const kind = Math.round(enemyView[base + 1]);
      const x = enemyView[base + 2];
      const y = enemyView[base + 3];
      const z = enemyView[base + 4];
      const yaw = enemyView[base + 5];
      const hp = enemyView[base + 6];
      const maxHp = Math.max(1, enemyView[base + 7]);
      const animState = Math.round(enemyView[base + 8]);
      const attackPhase = enemyView[base + 9];
      const attackEvent = enemyView[base + 10];

      seen.add(id);

      let entry = instances.get(id);
      if (!entry) {
        entry = createEntry(id, kind);
        entry.prevX = x;
        entry.prevZ = z;
        entry.lastHp = hp;
        entry.lastAttackEvent = attackEvent;
        instances.set(id, entry);
      }

      if (kind === KIND_BOSS && hp > 0) {
        bossActive = true;
        bossHpRatio = Math.max(0, Math.min(1, hp / maxHp));
      }

      // Detect hit flinch
      if (hp < entry.lastHp && entry.rig) {
        entry.rig.triggerFlinch();
      }
      entry.lastHp = hp;

      // Detect Warrior Plague Boss slam impact shockwave
      if (kind === KIND_BOSS && attackEvent > entry.lastAttackEvent) {
        spawnShockwave(x, z);
      }
      entry.lastAttackEvent = attackEvent;

      const dx = x - entry.prevX;
      const dz = z - entry.prevZ;
      const speed = dt > 1e-4 ? Math.hypot(dx, dz) / dt : 0;
      entry.prevX = x;
      entry.prevZ = z;
      entry.walkPhase += speed * dt * (kind === KIND_BOSS ? 1.15 : 1.75);

      entry.root.position.set(x, y, z);
      entry.root.rotation.y = yaw;

      const isDead = hp <= 0 || animState === 6;
      if (entry.mixer) {
        entry.mixer.update(dt);
        if (isDead) {
          entry.root.rotation.x = THREE.MathUtils.lerp(entry.root.rotation.x, -Math.PI * 0.48, Math.min(1, dt * 6));
        }
      } else if (entry.rig) {
        entry.rig.update(
          dt,
          {
            walkPhase: entry.walkPhase,
            speed,
            grounded: true,
            attackPhase,
            isBoss: kind === KIND_BOSS,
            isDead,
          },
          false
        );
      }
    }

    // Remove stale enemy meshes from previous waves
    for (const [id, entry] of instances.entries()) {
      if (!seen.has(id)) {
        scene.remove(entry.root);
        instances.delete(id);
      }
    }

    // Update active boss slam shockwave rings
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.age += dt;
      const t = sw.age / sw.maxAge;
      if (t >= 1) {
        scene.remove(sw.mesh);
        sw.mesh.material.dispose();
        shockwaves.splice(i, 1);
      } else {
        const scale = 1 + t * 5.2;
        sw.mesh.scale.set(scale, 1, scale);
        sw.mesh.material.opacity = (1 - t) * 0.85;
      }
    }

    return { bossActive, bossHpRatio };
  }

  function clear() {
    for (const entry of instances.values()) {
      scene.remove(entry.root);
    }
    instances.clear();
    for (const sw of shockwaves) {
      scene.remove(sw.mesh);
      sw.mesh.material.dispose();
    }
    shockwaves.length = 0;
  }

  return {
    sync,
    clear,
  };
}

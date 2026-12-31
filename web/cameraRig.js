// TPS over-the-shoulder spring-arm camera + instant FPS toggle + per-weapon ADS FOV zoom.
// Zero per-frame Vector3/Quaternion allocations.

import * as THREE from 'three';
import { WEAPON_META } from './weaponAnim.js';

const _pivot = new THREE.Vector3();
const _tpsPos = new THREE.Vector3();
const _fpsPos = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();

const BASE_FOV = 65;

export function createCameraRig(camera) {
  let targetFps = false;
  let modeBlend = 0; // 0 = TPS, 1 = FPS
  let currentDist = 3.4;

  function setFirstPerson(enabled) {
    targetFps = Boolean(enabled);
  }

  function toggleMode() {
    targetFps = !targetFps;
    return targetFps;
  }

  function isFirstPerson() {
    return targetFps;
  }

  /**
   * Updates camera position, look orientation, and FOV.
   * Returns true when the player body should be hidden (FPS eye view).
   */
  function update(dt, state) {
    const px = state.x;
    const py = state.y;
    const pz = state.z;
    const yaw = state.yaw;
    const pitch = THREE.MathUtils.clamp(state.pitch + (state.recoilPitch || 0), -1.35, 1.35);
    const desiredDist = state.cameraDist || 3.4;
    const isAds = Boolean(state.isAds);
    const weaponSlot = Math.max(0, Math.min(3, Math.round(state.weaponSlot || 0)));

    // Smooth 0.18s transition between TPS and FPS
    const blendStep = dt / 0.18;
    if (targetFps) {
      modeBlend = Math.min(1, modeBlend + blendStep);
    } else {
      modeBlend = Math.max(0, modeBlend - blendStep);
    }

    // Smoothly track Rust wall-clamped spring-arm distance (snap inward fast to avoid wall clip)
    const distRate = desiredDist < currentDist ? 24 : 10;
    currentDist += (desiredDist - currentDist) * Math.min(1, dt * distRate);

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    _forward.set(-sinY * cosP, sinP, -cosY * cosP);
    _right.set(cosY, 0, -sinY);

    // FPS eye position
    _fpsPos.set(px, py + 1.54, pz);

    // TPS over-the-shoulder position using Rust wall-clamped camera_dist
    const shoulderOffset = isAds ? 0.42 : 0.56;
    _pivot.set(px, py + 1.48, pz).addScaledVector(_right, shoulderOffset);
    _tpsPos.copy(_pivot).addScaledVector(_forward, -currentDist);

    // Blend between TPS and FPS
    camera.position.lerpVectors(_tpsPos, _fpsPos, modeBlend);

    // Look point far along aim ray so TPS & FPS share the exact same crosshair aim vector
    _lookTarget.copy(_fpsPos).addScaledVector(_forward, 60);
    camera.lookAt(_lookTarget);

    // Smooth per-weapon ADS FOV zoom
    const meta = WEAPON_META[weaponSlot];
    const targetFov = isAds ? meta.adsFov : BASE_FOV;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 14);
      camera.updateProjectionMatrix();
    }

    return modeBlend > 0.72;
  }

  return {
    setFirstPerson,
    toggleMode,
    isFirstPerson,
    update,
  };
}

// Code-driven 4-weapon animator (Pistol, Assault Rifle, Shotgun, Sniper).
// Supports both FPS camera-local rig and TPS right-hand socket, with recoil kick,
// walk bob, look sway, ADS alignment, muzzle flash, and zero per-frame allocations.

import * as THREE from 'three';

export const WEAPON_META = [
  { name: 'TACTICAL PISTOL', pitchScale: 1.15, adsFov: 58, kickZ: 0.06, climbX: 0.14 },
  { name: 'ASSAULT RIFLE', pitchScale: 1.0, adsFov: 52, kickZ: 0.045, climbX: 0.08 },
  { name: 'TACTICAL SHOTGUN', pitchScale: 0.78, adsFov: 56, kickZ: 0.12, climbX: 0.24 },
  { name: 'SNIPER RIFLE', pitchScale: 0.7, adsFov: 25, kickZ: 0.14, climbX: 0.22 },
];

/**
 * Creates a code-animated 4-weapon controller for FPS and TPS modes.
 */
export function createWeaponAnimator(weaponModels, camera, handSocket) {
  const fpsAnchor = new THREE.Group();
  fpsAnchor.name = 'FPSWeaponAnchor';
  camera.add(fpsAnchor);

  const tpsAnchor = new THREE.Group();
  tpsAnchor.name = 'TPSWeaponAnchor';
  if (handSocket) {
    handSocket.add(tpsAnchor);
  }

  const fpsSlots = [];
  const tpsSlots = [];

  for (let i = 0; i < 4; i++) {
    const base = weaponModels[i] || new THREE.Group();
    const fpsClone = base.clone(true);
    const tpsClone = base.clone(true);
    fpsClone.visible = i === 1;
    tpsClone.visible = i === 1;
    fpsAnchor.add(fpsClone);
    tpsAnchor.add(tpsClone);
    fpsSlots.push(fpsClone);
    tpsSlots.push(tpsClone);
  }

  // Muzzle flash sphere + point light attached to FPS anchor
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.9,
  });
  const flashMesh = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), flashMat);
  flashMesh.position.set(0, 0.04, -0.68);
  flashMesh.visible = false;
  fpsAnchor.add(flashMesh);

  let activeSlot = 1;
  let isFps = false;
  let flashTimer = 0;
  let recoilZ = 0;
  let recoilPitch = 0;
  let swayX = 0;
  let swayY = 0;
  let adsBlend = 0;

  function setHandSocket(nextSocket) {
    if (tpsAnchor.parent) tpsAnchor.parent.remove(tpsAnchor);
    if (nextSocket) {
      nextSocket.add(tpsAnchor);
      tpsAnchor.position.set(0, 0, 0);
      tpsAnchor.rotation.set(0, 0, 0);
    }
  }

  function setSlot(slot) {
    const next = Math.max(0, Math.min(3, Math.round(slot)));
    if (next === activeSlot) return;
    activeSlot = next;
    for (let i = 0; i < 4; i++) {
      fpsSlots[i].visible = i === activeSlot;
      tpsSlots[i].visible = i === activeSlot;
    }
  }

  function setMode(firstPerson) {
    isFps = Boolean(firstPerson);
    fpsAnchor.visible = isFps;
    tpsAnchor.visible = !isFps;
  }

  function triggerShot() {
    const meta = WEAPON_META[activeSlot];
    recoilZ = Math.min(0.2, recoilZ + meta.kickZ);
    recoilPitch = Math.min(0.4, recoilPitch + meta.climbX);
    flashTimer = 0.055;
    flashMesh.visible = true;
    flashMesh.scale.setScalar(0.8 + Math.random() * 0.55);
  }

  function update(dt, state, lookDeltaX = 0, lookDeltaY = 0) {
    const isAds = Boolean(state.isAds);
    const walkPhase = state.walkPhase || 0;
    const speed = state.speed || 0;
    const moveFactor = Math.min(1, speed / 6.0);

    // Smooth ADS blend
    const adsTarget = isAds ? 1 : 0;
    adsBlend += (adsTarget - adsBlend) * Math.min(1, dt * 14);

    // Recoil spring decay
    const decay = Math.exp(-15 * dt);
    recoilZ *= decay;
    recoilPitch *= decay;

    // Look sway
    const targetSwayX = THREE.MathUtils.clamp(-lookDeltaX * 0.35, -0.05, 0.05);
    const targetSwayY = THREE.MathUtils.clamp(-lookDeltaY * 0.35, -0.04, 0.04);
    swayX += (targetSwayX - swayX) * Math.min(1, dt * 10);
    swayY += (targetSwayY - swayY) * Math.min(1, dt * 10);

    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - dt);
      if (flashTimer === 0) flashMesh.visible = false;
    }

    // Hide FPS weapon mesh when zoomed into Sniper Scope
    const hideForScope = isFps && activeSlot === 3 && adsBlend > 0.72;
    fpsAnchor.visible = isFps && !hideForScope;
    tpsAnchor.visible = !isFps;

    if (isFps) {
      const bobScale = 1 - adsBlend * 0.78;
      const bobX = Math.cos(walkPhase) * 0.012 * moveFactor * bobScale;
      const bobY = Math.abs(Math.sin(walkPhase)) * 0.014 * moveFactor * bobScale;

      const hipX = 0.24;
      const hipY = -0.22;
      const hipZ = -0.46;
      const adsX = 0.0;
      const adsY = -0.135;
      const adsZ = -0.34;

      fpsAnchor.position.set(
        THREE.MathUtils.lerp(hipX, adsX, adsBlend) + bobX + swayX,
        THREE.MathUtils.lerp(hipY, adsY, adsBlend) - bobY + swayY,
        THREE.MathUtils.lerp(hipZ, adsZ, adsBlend) + recoilZ
      );
      fpsAnchor.rotation.set(recoilPitch, swayX * 1.4, -swayX * 0.8);
    }
  }

  setMode(false);

  return {
    setHandSocket,
    setSlot,
    setMode,
    triggerShot,
    update,
  };
}

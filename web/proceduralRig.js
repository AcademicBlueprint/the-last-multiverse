// Universal 14-bone procedural humanoid rig animator for The Last Multiverse.
// Drives Goku (Mixamo), Hatsune Miku (2-skin custom), Big Doom (ValveBiped),
// and Warrior Plague Boss (3ds Max Biped) with zero per-frame allocations.

import * as THREE from 'three';

const RIG_PROFILES = {
  goku: {
    hips: ['mixamorig:Hips_01', 'Hips'],
    spine: ['mixamorig:Spine_02', 'Spine'],
    chest: ['mixamorig:Spine2_04', 'Spine2'],
    head: ['mixamorig:Head_06', 'Head'],
    lUpperArm: ['mixamorig:LeftArm_09', 'LeftArm'],
    lForeArm: ['mixamorig:LeftForeArm_010', 'LeftForeArm'],
    lHand: ['mixamorig:LeftHand_011', 'LeftHand'],
    rUpperArm: ['mixamorig:RightArm_033', 'RightArm'],
    rForeArm: ['mixamorig:RightForeArm_034', 'RightForeArm'],
    rHand: ['mixamorig:RightHand_035', 'RightHand'],
    lThigh: ['mixamorig:LeftUpLeg_056', 'LeftUpLeg'],
    lCalf: ['mixamorig:LeftLeg_00', 'LeftLeg'],
    rThigh: ['mixamorig:RightUpLeg_060', 'RightUpLeg'],
    rCalf: ['mixamorig:RightLeg_061', 'RightLeg'],
  },
  miku: {
    hips: ['Hip_162', 'Hip'],
    spine: ['Spine_160', 'Spine'],
    chest: ['Chest_159', 'Chest'],
    head: ['Head_424', 'Head'],
    lUpperArm: ['Left_Arm_110', 'Left_Arm'],
    lForeArm: ['Left_Elbow_109', 'Left_Elbow'],
    lHand: ['Left_Hand_Attach_82', 'Left_Wrist_108'],
    rUpperArm: ['Right_Arm_157', 'Right_Arm'],
    rForeArm: ['Right_Elbow_156', 'Right_Elbow'],
    rHand: ['Right_Hand_Attach_129', 'Right_Wrist_155'],
    lThigh: ['Left_Thigh_52', 'Left_Thigh'],
    lCalf: ['Left_Knee_51', 'Left_Knee'],
    rThigh: ['Right_Thigh_63', 'Right_Thigh'],
    rCalf: ['Right_Knee_62', 'Right_Knee'],
  },
  big_doom: {
    hips: ['ValveBiped.Bip01_Pelvis_198_16', 'Pelvis'],
    spine: ['ValveBiped.Bip01_Spine_193_47', 'Bip01_Spine'],
    chest: ['ValveBiped.Bip01_Spine2_187_49', 'Bip01_Spine2'],
    head: ['ValveBiped.Bip01_Head_78_52', 'Bip01_Head'],
    lUpperArm: ['ValveBiped.Bip01_L_UpperArm_121_104', 'L_UpperArm'],
    lForeArm: ['ValveBiped.Bip01_L_Forearm_112_105', 'L_Forearm'],
    lHand: ['ValveBiped.Bip01_L_Hand_105_106', 'L_Hand'],
    rUpperArm: ['ValveBiped.Bip01_R_UpperArm_162_145', 'R_UpperArm'],
    rForeArm: ['ValveBiped.Bip01_R_Forearm_153_146', 'R_Forearm'],
    rHand: ['ValveBiped.Bip01_R_Hand_146_147', 'R_Hand'],
    lThigh: ['ValveBiped.Bip01_L_Thigh_14_17', 'L_Thigh'],
    lCalf: ['ValveBiped.Bip01_L_Calf_10_18', 'L_Calf'],
    rThigh: ['ValveBiped.Bip01_R_Thigh_29_32', 'R_Thigh'],
    rCalf: ['ValveBiped.Bip01_R_Calf_25_33', 'R_Calf'],
  },
  boss_warrior_plague: {
    hips: ['Bip001-Pelvis_010', 'Pelvis'],
    spine: ['Bip001-Spine_050', 'Bip001-Spine'],
    chest: ['Bip001-Spine2_052', 'Bip001-Spine2'],
    head: ['Bip001-Head_0116', 'Bip001-Head'],
    lUpperArm: ['Bip001-L-UpperArm_055', 'L-UpperArm'],
    lForeArm: ['Bip001-L-Forearm_056', 'L-Forearm'],
    lHand: ['Bip001-L-Hand_057', 'L-Hand'],
    rUpperArm: ['Bip001-R-UpperArm_086', 'R-UpperArm'],
    rForeArm: ['Bip001-R-Forearm_087', 'R-Forearm'],
    rHand: ['Bip001-R-Hand_088', 'R-Hand'],
    lThigh: ['Bip001-L-Thigh_011', 'L-Thigh'],
    lCalf: ['Bip001-L-Calf_012', 'L-Calf'],
    rThigh: ['Bip001-R-Thigh_018', 'R-Thigh'],
    rCalf: ['Bip001-R-Calf_019', 'R-Calf'],
  },
};

// Module-level scratch objects (zero per-frame heap allocations).
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _deltaQuat = new THREE.Quaternion();

function findBone(root, candidates) {
  let exact = null;
  let partial = null;
  root.traverse((obj) => {
    if (exact || !obj.name) return;
    for (const name of candidates) {
      if (obj.name === name) {
        exact = obj;
        return;
      }
      if (!partial && obj.name.toLowerCase().includes(name.toLowerCase())) {
        partial = obj;
      }
    }
  });
  return exact || partial;
}

function applyDelta(bone, restQuat, rx, ry, rz) {
  if (!bone || !restQuat) return;
  _euler.set(rx, ry, rz, 'XYZ');
  _deltaQuat.setFromEuler(_euler);
  bone.quaternion.copy(restQuat).multiply(_deltaQuat);
}

/**
 * Wraps a loaded character or boss GLTF in a universal procedural humanoid bone animator.
 * @param {{ scene: THREE.Object3D }} modelData
 * @param {'goku'|'miku'|'big_doom'|'boss_warrior_plague'|'fallback'} profileId
 */
export function createProceduralHumanoid(modelData, profileId = 'goku') {
  const root = modelData.scene;
  const profile = RIG_PROFILES[profileId] || null;
  const bones = {};
  const restQuats = {};
  let restHipsY = 0;

  if (profile) {
    for (const [slot, names] of Object.entries(profile)) {
      const bone = findBone(root, names);
      if (bone) {
        bones[slot] = bone;
        restQuats[slot] = bone.quaternion.clone();
      }
    }
    if (bones.hips) {
      restHipsY = bones.hips.position.y;
    }
  }

  // Fallback simple limbs if using procedural box humanoid.
  const fbLLeg = root.getObjectByName('fallback_lLeg');
  const fbRLeg = root.getObjectByName('fallback_rLeg');
  const fbLArm = root.getObjectByName('fallback_lArm');
  const fbRArm = root.getObjectByName('fallback_rArm');

  // Attach right-hand weapon socket cleanly to the character's right hand bone (or root fallback).
  const handSocket = new THREE.Group();
  handSocket.name = 'WeaponHandSocket';
  if (bones.rHand) {
    bones.rHand.add(handSocket);
    handSocket.position.set(0, 0, 0);
  } else {
    handSocket.position.set(0.32, 1.12, -0.34);
    root.add(handSocket);
  }

  let idleClock = 0;
  let flinchTimer = 0;

  function triggerFlinch() {
    flinchTimer = 0.16;
  }

  /**
   * Updates all mapped humanoid bones every frame with zero allocations.
   * @param {number} dt
   * @param {{
   *   walkPhase?: number,
   *   speed?: number,
   *   grounded?: boolean,
   *   aimPitch?: number,
   *   recoilKick?: number,
   *   attackPhase?: number,
   *   isBoss?: boolean,
   *   isDead?: boolean
   * }} state
   * @param {boolean} isFirstPerson
   */
  function update(dt, state, isFirstPerson = false) {
    // Hide third-person character mesh in FPS mode so camera never clips inside head.
    root.visible = !isFirstPerson;
    if (isFirstPerson) return;

    idleClock += dt;
    if (flinchTimer > 0) flinchTimer = Math.max(0, flinchTimer - dt);

    const speed = state.speed || 0;
    const walkPhase = state.walkPhase || 0;
    const grounded = state.grounded !== false;
    const aimPitch = state.aimPitch || 0;
    const recoilKick = state.recoilKick || 0;
    const attackPhase = state.attackPhase || 0;
    const isBoss = Boolean(state.isBoss || profileId === 'boss_warrior_plague');
    const isDead = Boolean(state.isDead);

    const breath = Math.sin(idleClock * 2.4) * 0.035;
    const moveFactor = Math.min(1, speed / 5.5);
    const flinch = flinchTimer > 0 ? Math.sin((flinchTimer / 0.16) * Math.PI) * 0.25 : 0;

    if (isDead) {
      root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, -Math.PI * 0.48, Math.min(1, dt * 7));
      return;
    }
    root.rotation.x = 0;

    // Fallback simple humanoid animation path
    if (!bones.hips) {
      const swing = Math.sin(walkPhase) * 0.65 * moveFactor;
      if (fbLLeg) fbLLeg.rotation.x = swing;
      if (fbRLeg) fbRLeg.rotation.x = -swing;
      if (fbLArm) fbLArm.rotation.x = isBoss ? -0.4 - attackPhase * 1.4 : -0.45 - swing * 0.4;
      if (fbRArm) fbRArm.rotation.x = isBoss ? -0.4 - attackPhase * 1.4 : -0.9 + recoilKick * 0.35;
      return;
    }

    // Leg stride + knee bend + hip bounce
    const strideAmp = isBoss ? 0.52 : 0.68;
    const legSwing = grounded ? Math.sin(walkPhase) * strideAmp * moveFactor : 0.35;
    const lKnee = grounded ? Math.max(0, -Math.cos(walkPhase)) * 0.65 * moveFactor : 0.72;
    const rKnee = grounded ? Math.max(0, Math.cos(walkPhase)) * 0.65 * moveFactor : 0.72;

    if (bones.hips) {
      const bob = grounded ? Math.abs(Math.sin(walkPhase)) * (isBoss ? 0.06 : 0.04) * moveFactor : 0.08;
      bones.hips.position.y = restHipsY + bob;
      applyDelta(bones.hips, restQuats.hips, 0, Math.sin(walkPhase) * 0.06 * moveFactor, 0);
    }

    applyDelta(bones.lThigh, restQuats.lThigh, legSwing, 0, 0);
    applyDelta(bones.lCalf, restQuats.lCalf, lKnee, 0, 0);
    applyDelta(bones.rThigh, restQuats.rThigh, -legSwing, 0, 0);
    applyDelta(bones.rCalf, restQuats.rCalf, rKnee, 0, 0);

    if (isBoss) {
      // Warrior Plague Boss: menacing sway + telegraphed overhead two-arm slam!
      let slamArmPitch = 0;
      let slamSpinePitch = 0;
      if (attackPhase > 0) {
        if (attackPhase < 0.65) {
          // Wind-up: raise both arms high overhead
          const t = attackPhase / 0.65;
          slamArmPitch = -2.1 * t;
          slamSpinePitch = -0.28 * t;
        } else if (attackPhase < 0.85) {
          // Slam impact down
          const t = (attackPhase - 0.65) / 0.2;
          slamArmPitch = THREE.MathUtils.lerp(-2.1, 0.85, t);
          slamSpinePitch = THREE.MathUtils.lerp(-0.28, 0.48, t);
        } else {
          // Recover
          const t = (attackPhase - 0.85) / 0.15;
          slamArmPitch = THREE.MathUtils.lerp(0.85, 0, t);
          slamSpinePitch = THREE.MathUtils.lerp(0.48, 0, t);
        }
      }

      const sway = Math.sin(idleClock * 1.9) * 0.08;
      applyDelta(bones.spine, restQuats.spine, breath + slamSpinePitch - flinch, sway, 0);
      applyDelta(bones.chest, restQuats.chest, breath * 0.8 + slamSpinePitch * 0.5, -sway * 0.5, 0);
      applyDelta(bones.head, restQuats.head, -flinch * 0.8, Math.sin(idleClock * 1.3) * 0.07, 0);

      applyDelta(bones.lUpperArm, restQuats.lUpperArm, slamArmPitch - legSwing * 0.35, 0, 0.15);
      applyDelta(bones.lForeArm, restQuats.lForeArm, -0.35, 0, 0);
      applyDelta(bones.rUpperArm, restQuats.rUpperArm, slamArmPitch + legSwing * 0.35, 0, -0.15);
      applyDelta(bones.rForeArm, restQuats.rForeArm, -0.35, 0, 0);
    } else {
      // Playable fighters (Goku / Miku / Big Doom): upper-spine aim pitch, two-hand weapon hold & recoil kick
      const clampedPitch = THREE.MathUtils.clamp(aimPitch, -0.75, 0.75);
      applyDelta(bones.spine, restQuats.spine, breath + clampedPitch * 0.25, 0, 0);
      applyDelta(bones.chest, restQuats.chest, breath * 0.7 + clampedPitch * 0.35, -0.12, 0);
      applyDelta(bones.head, restQuats.head, clampedPitch * 0.4, 0.1, 0);

      // Right arm aims forward and kicks back on gunfire
      applyDelta(
        bones.rUpperArm,
        restQuats.rUpperArm,
        -0.95 + clampedPitch * 0.55 - recoilKick * 0.32,
        0.18,
        -0.12
      );
      applyDelta(bones.rForeArm, restQuats.rForeArm, -0.45 - recoilKick * 0.25, 0, 0);

      // Left arm supports weapon grip
      applyDelta(
        bones.lUpperArm,
        restQuats.lUpperArm,
        -0.85 + clampedPitch * 0.45 - recoilKick * 0.18,
        -0.38,
        0.18
      );
      applyDelta(bones.lForeArm, restQuats.lForeArm, -0.65, 0.25, 0);
    }
  }

  return {
    root,
    handSocket,
    bones,
    triggerFlinch,
    update,
  };
}

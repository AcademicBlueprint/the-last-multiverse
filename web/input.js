// Desktop (Pointer Lock + WASD + 1-4 + Wheel) and Android Phone/Tablet Multi-Touch Input.
// Tracks independent Touch.identifier values with full touchcancel cleanup.

export const INPUT_BITS = {
  FORWARD: 1 << 0,
  BACKWARD: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  JUMP: 1 << 4,
  SPRINT: 1 << 5,
  FIRE: 1 << 6,
  ADS: 1 << 7,
  RELOAD: 1 << 8,
};

export function createInputController(domElement, callbacks = {}) {
  const keys = new Set();
  let mouseFire = false;
  let mouseAds = false;
  let touchFire = false;
  let touchAds = false;
  let touchJump = false;
  let touchReload = false;

  let yaw = 0;
  let pitch = 0;
  let lookDeltaX = 0;
  let lookDeltaY = 0;
  let weaponSlot = 1;
  let enabled = false;

  // Touch joystick state
  let joyTouchId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let joyX = 0;
  let joyY = 0;

  // Touch look state
  let lookTouchId = null;
  let lookLastX = 0;
  let lookLastY = 0;

  const isTouchDevice =
    'ontouchstart' in window || navigator.maxTouchPoints > 0;

  const touchControlsEl = document.getElementById('touch-controls');
  const joyZone = document.getElementById('joy-zone');
  const joyKnob = document.getElementById('joy-knob');
  const lookZone = document.getElementById('look-zone');

  const btnFire = document.getElementById('btn-fire');
  const btnAds = document.getElementById('btn-ads');
  const btnJump = document.getElementById('btn-jump');
  const btnReload = document.getElementById('btn-reload');
  const btnCam = document.getElementById('btn-cam');
  const btnWeapon = document.getElementById('btn-weapon');

  function setEnabled(next) {
    enabled = Boolean(next);
    if (touchControlsEl) {
      touchControlsEl.classList.toggle('hidden', !enabled || !isTouchDevice);
    }
    if (!enabled) {
      resetAll();
    }
  }

  function resetAll() {
    keys.clear();
    mouseFire = false;
    mouseAds = false;
    touchFire = false;
    touchAds = false;
    touchJump = false;
    touchReload = false;
    joyTouchId = null;
    lookTouchId = null;
    joyX = 0;
    joyY = 0;
    if (joyKnob) joyKnob.style.transform = 'translate(-50%, -50%)';
    if (btnAds) btnAds.classList.remove('active');
  }

  function setWeaponSlot(slot) {
    weaponSlot = ((slot % 4) + 4) % 4;
    if (callbacks.onWeaponChange) callbacks.onWeaponChange(weaponSlot);
  }

  // Desktop keyboard
  window.addEventListener('keydown', (e) => {
    if (!enabled) return;
    keys.add(e.code);
    if (e.code === 'Digit1') setWeaponSlot(0);
    else if (e.code === 'Digit2') setWeaponSlot(1);
    else if (e.code === 'Digit3') setWeaponSlot(2);
    else if (e.code === 'Digit4') setWeaponSlot(3);
    else if (e.code === 'KeyV' && !e.repeat) {
      if (callbacks.onToggleCamera) callbacks.onToggleCamera();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', resetAll);

  // Desktop mouse & pointer lock
  domElement.addEventListener('click', () => {
    if (!enabled || isTouchDevice) return;
    if (document.pointerLockElement !== domElement && domElement.requestPointerLock) {
      domElement.requestPointerLock();
    }
    if (callbacks.onUserGesture) callbacks.onUserGesture();
  });

  window.addEventListener('mousemove', (e) => {
    if (!enabled || document.pointerLockElement !== domElement) return;
    const sens = mouseAds ? 0.0014 : 0.0022;
    const dx = e.movementX * sens;
    const dy = e.movementY * sens;
    yaw -= dx;
    pitch = Math.max(-1.3, Math.min(1.3, pitch - dy));
    lookDeltaX += dx;
    lookDeltaY += dy;
  });

  window.addEventListener('mousedown', (e) => {
    if (!enabled || isTouchDevice) return;
    if (e.button === 0) mouseFire = true;
    if (e.button === 2) mouseAds = true;
    if (callbacks.onUserGesture) callbacks.onUserGesture();
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouseFire = false;
    if (e.button === 2) mouseAds = false;
  });

  window.addEventListener('contextmenu', (e) => {
    if (enabled) e.preventDefault();
  });

  window.addEventListener(
    'wheel',
    (e) => {
      if (!enabled) return;
      if (e.deltaY > 0) setWeaponSlot(weaponSlot + 1);
      else if (e.deltaY < 0) setWeaponSlot(weaponSlot - 1);
    },
    { passive: true }
  );

  // Touch: Left virtual joystick
  if (joyZone) {
    joyZone.addEventListener(
      'touchstart',
      (e) => {
        if (!enabled || joyTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        joyTouchId = t.identifier;
        const rect = joyZone.getBoundingClientRect();
        joyOriginX = rect.left + rect.width * 0.5;
        joyOriginY = rect.top + rect.height * 0.5;
        updateJoystick(t.clientX, t.clientY);
        if (callbacks.onUserGesture) callbacks.onUserGesture();
        e.preventDefault();
      },
      { passive: false }
    );

    joyZone.addEventListener(
      'touchmove',
      (e) => {
        if (joyTouchId === null) return;
        for (const t of e.changedTouches) {
          if (t.identifier === joyTouchId) {
            updateJoystick(t.clientX, t.clientY);
            e.preventDefault();
            break;
          }
        }
      },
      { passive: false }
    );

    const endJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          joyTouchId = null;
          joyX = 0;
          joyY = 0;
          if (joyKnob) joyKnob.style.transform = 'translate(-50%, -50%)';
          break;
        }
      }
    };
    joyZone.addEventListener('touchend', endJoy);
    joyZone.addEventListener('touchcancel', endJoy);
  }

  function updateJoystick(clientX, clientY) {
    const maxR = 46;
    let dx = clientX - joyOriginX;
    let dy = clientY - joyOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyX = dx / maxR;
    joyY = dy / maxR;
    if (joyKnob) {
      joyKnob.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    }
  }

  // Touch: Right look drag zone
  if (lookZone) {
    lookZone.addEventListener(
      'touchstart',
      (e) => {
        if (!enabled || lookTouchId !== null) return;
        const t = e.changedTouches[0];
        if (!t) return;
        lookTouchId = t.identifier;
        lookLastX = t.clientX;
        lookLastY = t.clientY;
        if (callbacks.onUserGesture) callbacks.onUserGesture();
        e.preventDefault();
      },
      { passive: false }
    );

    lookZone.addEventListener(
      'touchmove',
      (e) => {
        if (lookTouchId === null) return;
        for (const t of e.changedTouches) {
          if (t.identifier === lookTouchId) {
            const sens = touchAds ? 0.0032 : 0.0052;
            const dx = (t.clientX - lookLastX) * sens;
            const dy = (t.clientY - lookLastY) * sens;
            lookLastX = t.clientX;
            lookLastY = t.clientY;
            yaw -= dx;
            pitch = Math.max(-1.3, Math.min(1.3, pitch - dy));
            lookDeltaX += dx;
            lookDeltaY += dy;
            e.preventDefault();
            break;
          }
        }
      },
      { passive: false }
    );

    const endLook = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === lookTouchId) {
          lookTouchId = null;
          break;
        }
      }
    };
    lookZone.addEventListener('touchend', endLook);
    lookZone.addEventListener('touchcancel', endLook);
  }

  // Touch action buttons
  function bindHoldButton(el, setter) {
    if (!el) return;
    el.addEventListener(
      'touchstart',
      (e) => {
        setter(true);
        if (callbacks.onUserGesture) callbacks.onUserGesture();
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false }
    );
    const release = (e) => {
      setter(false);
      e.stopPropagation();
    };
    el.addEventListener('touchend', release);
    el.addEventListener('touchcancel', release);
  }

  bindHoldButton(btnFire, (v) => { touchFire = v; });
  bindHoldButton(btnJump, (v) => { touchJump = v; });
  bindHoldButton(btnReload, (v) => { touchReload = v; });

  if (btnAds) {
    btnAds.addEventListener(
      'touchstart',
      (e) => {
        touchAds = !touchAds;
        btnAds.classList.toggle('active', touchAds);
        if (callbacks.onUserGesture) callbacks.onUserGesture();
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false }
    );
  }

  if (btnCam) {
    btnCam.addEventListener(
      'touchstart',
      (e) => {
        if (callbacks.onToggleCamera) callbacks.onToggleCamera();
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false }
    );
  }

  if (btnWeapon) {
    btnWeapon.addEventListener(
      'touchstart',
      (e) => {
        setWeaponSlot(weaponSlot + 1);
        e.preventDefault();
        e.stopPropagation();
      },
      { passive: false }
    );
  }

  // HUD weapon slot buttons (clickable on desktop or tablet)
  document.querySelectorAll('.slot-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setWeaponSlot(Number(btn.dataset.slot) || 0);
    });
  });

  function sample() {
    let bits = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp') || joyY < -0.25) bits |= INPUT_BITS.FORWARD;
    if (keys.has('KeyS') || keys.has('ArrowDown') || joyY > 0.25) bits |= INPUT_BITS.BACKWARD;
    if (keys.has('KeyA') || keys.has('ArrowLeft') || joyX < -0.25) bits |= INPUT_BITS.LEFT;
    if (keys.has('KeyD') || keys.has('ArrowRight') || joyX > 0.25) bits |= INPUT_BITS.RIGHT;
    if (keys.has('Space') || touchJump) bits |= INPUT_BITS.JUMP;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || joyY < -0.82) bits |= INPUT_BITS.SPRINT;
    if (mouseFire || touchFire) bits |= INPUT_BITS.FIRE;
    if (mouseAds || touchAds) bits |= INPUT_BITS.ADS;
    if (keys.has('KeyR') || touchReload) bits |= INPUT_BITS.RELOAD;

    const dx = lookDeltaX;
    const dy = lookDeltaY;
    lookDeltaX = 0;
    lookDeltaY = 0;

    return {
      bits,
      yaw,
      pitch,
      weaponSlot,
      isAds: (bits & INPUT_BITS.ADS) !== 0,
      lookDeltaX: dx,
      lookDeltaY: dy,
    };
  }

  function resetLook() {
    yaw = 0;
    pitch = 0;
  }

  return {
    setEnabled,
    setWeaponSlot,
    resetLook,
    sample,
  };
}

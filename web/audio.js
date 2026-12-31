// Minimal Web Audio API sound system for The Last Multiverse.
// Uses only 3 CC0-1.0 WAV files: gunshot.wav, footstep_01.wav, footstep_02.wav.

const AUDIO_FILES = {
  gunshot: 'gunshot.wav',
  footstep0: 'footstep_01.wav',
  footstep1: 'footstep_02.wav',
};

/**
 * Create a lazy-decoded Web Audio player with pitch jitter and per-weapon pitch scaling.
 * @param {string} basePath - Directory containing the WAV files (default: './assets/audio').
 */
export function createAudioSystem(basePath = './assets/audio') {
  let ctx = null;
  let masterGain = null;
  let muted = false;
  let loadPromise = null;
  const buffers = {
    gunshot: null,
    footstep0: null,
    footstep1: null,
  };

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 0.7;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  async function decodeFile(audioCtx, key, filename) {
    try {
      const url = `${basePath.replace(/\/$/, '')}/${filename}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      buffers[key] = await audioCtx.decodeAudioData(arr);
    } catch {
      // Non-fatal: game remains playable even if audio decode fails offline.
    }
  }

  function unlock() {
    const audioCtx = ensureContext();
    if (!audioCtx) return Promise.resolve();
    if (!loadPromise) {
      loadPromise = Promise.all([
        decodeFile(audioCtx, 'gunshot', AUDIO_FILES.gunshot),
        decodeFile(audioCtx, 'footstep0', AUDIO_FILES.footstep0),
        decodeFile(audioCtx, 'footstep1', AUDIO_FILES.footstep1),
      ]);
    }
    return loadPromise;
  }

  function playBuffer(buffer, pitchScale = 1.0, volume = 1.0) {
    if (muted || !ctx || !masterGain || !buffer) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    // Apply +/- 5% pitch jitter to prevent ear fatigue on repeated shots/steps.
    const jitter = 0.95 + Math.random() * 0.1;
    source.playbackRate.value = Math.max(0.4, Math.min(2.0, pitchScale * jitter));

    const gainNode = ctx.createGain();
    gainNode.gain.value = volume;
    source.connect(gainNode);
    gainNode.connect(masterGain);
    source.start(0);
  }

  function playGunshot(pitchScale = 1.0) {
    if (!ctx) unlock();
    playBuffer(buffers.gunshot, pitchScale, 0.65);
  }

  function playFootstep(stepIndex = 0) {
    if (!ctx) unlock();
    const key = (Math.abs(Math.floor(stepIndex)) % 2 === 0) ? 'footstep0' : 'footstep1';
    playBuffer(buffers[key], 1.0, 0.35);
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (masterGain && ctx) {
      masterGain.gain.setValueAtTime(muted ? 0 : 0.7, ctx.currentTime);
    }
  }

  function isMuted() {
    return muted;
  }

  return {
    unlock,
    playGunshot,
    playFootstep,
    setMuted,
    isMuted,
  };
}

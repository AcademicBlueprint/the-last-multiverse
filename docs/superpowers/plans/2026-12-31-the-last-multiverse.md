# The Last Multiverse: A First and Third Person Shooter — Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `writing-plans` / task-by-task execution with `threejs-scene-setup`, `wasm-rust`, and `rust-skills` loaded. Steps use checkbox (`- [ ]`) syntax for tracking.

**Repository:** `https://github.com/AcademicBlueprint/the-last-multiverse`  
**Live Pages URL:** `https://academicblueprint.github.io/the-last-multiverse/`

**Goal:** Build a 60 FPS multi-file browser and offline-APK Third-Person Shooter with an instant First-Person toggle where the player chooses between **Goku**, **Hatsune Miku**, and **Big Doom**, focusing first on perfecting **Level 1** (Zombie waves + **Warrior Plague** Boss) with all 4 Sketchfab world map slots wired cleanly for future expansion—powered by a Rust/WebAssembly simulation core, Three.js r187 renderer, universal procedural bone animation, 4 code-animated weapons, and minimal CC0 `.wav` gunfire/footstep audio.

**Architecture:** Strictly multi-file modular repo (never a single monolithic HTML file). Rust (`crate/`, compiled to `wasm32-unknown-unknown` via GitHub Actions `wasm-pack --target web --release`) runs the fixed 60 Hz simulation in WASM linear memory and exports zero-copy `Float32Array` views. Three.js r187 (`web/`) loads optimized `.glb` models and `.wav` sounds asynchronously, drives all rigged skeletons via `web/proceduralRig.js`, and renders TPS/FPS cameras with responsive Android phone, 4:3 tablet, and desktop controls.

## Vertical Slice Strategy (Level 1 First, 4 Maps Wired)

- **Active Focus — Level 1 Complete & Polished:** Full combat, physics, TPS/FPS camera toggle, 4 code-animated guns, Zombie waves, and the **Warrior Plague** final boss on `level_1.glb`.
- **Levels 2–4 — Wired Slots, Zero Over-Engineered AI:** Register `assets/models/maps/level_1.glb` through `level_4.glb` in the asset manifest with strict GPU `.dispose()` switching, keeping Levels 2–4 as clean stubs until Level 1 is tested and bug-free.

## Verified Optimized Character & Boss Assets

| Role | Repo Asset Path | Optimized Size / Tris | Embedded Clips | Verified Key Bone Rig |
| :--- | :--- | :--- | :--- | :--- |
| **Playable 1: Goku** | `assets/models/player/goku.glb` | **0.30 MB** / 2,432 tris | `1` (`Idle`) | Mixamo (`mixamorig:Hips_01`, `Spine2_04`, `RightHand_035`, `LeftUpLeg_056`, `LeftLeg_00`, `RightUpLeg_060`, `RightLeg_061`) |
| **Playable 2: Hatsune Miku** | `assets/models/player/miku.glb` | **0.81 MB** (down from 1.99 MB) / 12,455 tris | `0` | Custom 2-skin (`Hip_162`, `Spine_160`, `Chest_159`, `Right_Hand_Attach_129`, `Left_Thigh_52`, `Right_Thigh_63`, `Head_424`); hide non-skinned `mesh_2` stage prop on load |
| **Playable 3: Big Doom** | `assets/models/player/big_doom.glb` | **3.75 MB** (down from 17.43 MB) / 42,699 tris | `0` | ValveBiped (`ValveBiped.Bip01_Pelvis_198_16`, `Spine2_187_49`, `R_Hand_146_147`, `L_Thigh_14_17`, `L_Calf_10_18`, `R_Thigh_29_32`, `R_Calf_25_33`) |
| **Level 1 Boss: Warrior Plague** | `assets/models/enemies/boss_warrior_plague.glb` | **2.27 MB** (down from 11.51 MB) / 27,424 tris | `0` | 3ds Max Biped (`Bip001-Pelvis_010`, `Spine2_052`, `R-Hand_088`, `L-Thigh_011`, `L-Calf_012`, `R-Thigh_018`, `R-Calf_019`, `Head_0116`) |

## Global Constraints

- **Strictly Multi-File:** Never bundle into a single `.html` file.
- **No Anime Girl Enemies:** Level 1 uses Zombies + Warrior Plague Boss; later levels escalate to human military soldiers.
- **Three.js r187 + Zero-GC Loop:** Use `THREE.WebGLRenderer` + `THREE.Timer` (never `THREE.Clock`); zero per-frame vector/quaternion allocations.
- **Android Phone + 4:3 Tablet Optimization:** Low/Med/High presets (`DPR` `1.0` / `1.25` / `1.5`), `env(safe-area-inset-*)` notch clearance, independent `Touch.identifier` controls, `< 80` draw calls, and strict `.dispose()` between maps.
- **WASM Boundary Rule:** 1 `step()` call per fixed 60 Hz tick; zero-copy `Float32Array` state views over `wasm.memory.buffer`.
- **Minimal Audio:** Only `assets/audio/gunshot.wav`, `footstep_01.wav`, `footstep_02.wav` (CC0-1.0, pitch-jittered via Web Audio API).

## Remaining Implementation Tasks (Task 0 Done!)

- [x] **Task 0:** Repo `AcademicBlueprint/the-last-multiverse` created, `rust-toolchain.toml`, `crate/Cargo.toml`, `crate/src/lib.rs`, `docs/workflows/build-deploy.yml`, `tools/optimize_glb.py`, and CC0 audio credits committed; 4 character/boss GLBs optimized (`31.2 MB -> 7.1 MB`).
- [ ] **Task 1:** Implement `web/audio.js` (lazy Web Audio `.wav` decoder with `±5%` pitch jitter + per-weapon pitch scale).
- [ ] **Task 2:** Implement Rust `crate/src/state.rs` and `crate/src/physics.rs` (capsule-AABB movement, wall slide, TPS spring-arm raycast, anti-tunneling substeps, zero-copy `PlayerState` buffer) + `cargo test`.
- [ ] **Task 3:** Implement Rust `crate/src/weapons.rs` (Pistol, Assault Rifle, 8-pellet Shotgun, Sniper + recoil springs) and `crate/src/ai.rs` (Level 1 Zombie Shamblers/Runners + Warrior Plague Boss slam AI + Level 2–4 clean stubs) + `cargo test`.
- [ ] **Task 4:** Implement `web/index.html`, `web/manifest.json`, `web/styles.css`, `web/assets.js` (Character Select for Goku/Miku/Big Doom, 4-map manifest with `.dispose()`, Miku stage stripper, fallback geometry for missing GLBs).
- [ ] **Task 5:** Implement `web/proceduralRig.js` (14-bone procedural humanoid animator for Goku, Miku, Big Doom, Warrior Plague), `web/enemies.js` (`SkeletonUtils.clone()` pool), and `web/weaponAnim.js` (code-driven recoil, sway, bob, ADS, muzzle flash/tracers).
- [ ] **Task 6:** Implement `web/cameraRig.js` (TPS spring-arm + FPS eye-height toggle + ADS FOV zoom) and `web/input.js` (Desktop Pointer Lock + Android phone/tablet multi-touch).
- [ ] **Task 7:** Wire full Level 1 loop in `web/main.js`, playtest, hunt bugs, and polish until rock-solid on Android & desktop.
- [ ] **Task 8:** Add `.github/workflows/build-android-apk.yml` + Capacitor wrapper to build a downloadable offline `.apk` in GitHub Actions (zero Termux required).

## Next-Task Handoff Prompt (Copy-Paste into a Fresh Gemini Task)

> Load my `wasm-rust`, `rust-skills`, and `threejs-scene-setup` skills. Read `docs/superpowers/plans/2026-12-31-the-last-multiverse.md` in my GitHub repo `AcademicBlueprint/the-last-multiverse` and execute Tasks 1 through 8 strictly in order using GitHub MCP and GitHub Actions (never collapse into a single HTML file). Focus full combat, procedural bone animation (`web/proceduralRig.js`), and bug-fix polish on **Level 1** (Playable character select: Goku, Hatsune Miku, Big Doom; Enemies: Zombies + Warrior Plague Boss) while keeping all 4 Sketchfab world map slots wired cleanly with lightweight stubs for Levels 2–4. Keep the WASM boundary to zero-copy `Float32Array` views, optimize for Android phones and 4:3 tablets, keep audio minimal (`gunshot.wav` + `footstep_01/02.wav`), and verify each task before moving to the next.

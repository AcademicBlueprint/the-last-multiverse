//! Rust/WASM simulation core for The Last Multiverse: A First and Third Person Shooter.

pub mod ai;
pub mod physics;
pub mod state;
pub mod weapons;

use wasm_bindgen::prelude::*;

use crate::ai::AiSystem;
use crate::physics::{Aabb, parse_aabbs, step_player_physics};
use crate::state::{ENEMY_STRIDE, PLAYER_STRIDE, PlayerState};
use crate::weapons::WeaponSystem;

#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

/// Smoke-test export verifying the Rust -> WASM pipeline is live.
#[wasm_bindgen]
pub fn ping() -> u32 {
    42
}

/// Fixed-timestep simulation state owned in WASM linear memory.
#[wasm_bindgen]
pub struct GameSim {
    player: PlayerState,
    aabbs: Vec<Aabb>,
    weapons: WeaponSystem,
    ai: AiSystem,
    level_index: u8,
}

impl Default for GameSim {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
impl GameSim {
    /// Creates a new simulation instance ready for `load_level`.
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        let mut sim = Self {
            player: PlayerState::default(),
            aabbs: Vec::new(),
            weapons: WeaponSystem::new(),
            ai: AiSystem::new(),
            level_index: 1,
        };
        sim.ai.load_level(1, &mut sim.player);
        sim
    }

    /// Loads a level (1..=4) and replaces active collision AABBs.
    pub fn load_level(&mut self, level_index: u8, flat_aabbs: &[f32]) {
        self.level_index = level_index.clamp(1, 4);
        self.aabbs = parse_aabbs(flat_aabbs);
        self.player = PlayerState::default();
        self.weapons.reset();
        self.ai.load_level(self.level_index, &mut self.player);
    }

    /// Advances the simulation by `dt` seconds (1 call per fixed 60 Hz tick).
    pub fn step(&mut self, dt: f32, input_bits: u32, yaw: f32, pitch: f32, weapon_slot: u8) {
        step_player_physics(&mut self.player, dt, input_bits, yaw, pitch, &self.aabbs);
        self.weapons.step(
            dt,
            input_bits,
            weapon_slot,
            &mut self.player,
            self.ai.enemies_mut(),
            &self.aabbs,
        );
        self.ai.step(dt, &mut self.player, &self.aabbs);
    }

    /// Zero-copy pointer to `PlayerState` (`PLAYER_STRIDE` `f32` values).
    pub fn player_ptr(&self) -> *const f32 {
        self.player.as_ptr()
    }

    /// Length (in `f32` elements) of the `PlayerState` buffer.
    pub fn player_len(&self) -> usize {
        PLAYER_STRIDE
    }

    /// Zero-copy pointer to contiguous `EnemyState` buffer (`ENEMY_STRIDE` `f32`s per enemy).
    pub fn enemies_ptr(&self) -> *const f32 {
        self.ai.enemies_ptr()
    }

    /// Length (in `f32` elements) of the `EnemyState` buffer.
    pub fn enemies_len(&self) -> usize {
        self.ai.enemies_len()
    }

    /// Number of `f32` elements per enemy row.
    pub fn enemy_stride(&self) -> usize {
        ENEMY_STRIDE
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ping_returns_42() {
        assert_eq!(ping(), 42);
    }

    #[test]
    fn test_game_sim_buffers_are_valid() {
        let mut sim = GameSim::new();
        sim.load_level(1, &[]);
        assert_eq!(sim.player_len(), PLAYER_STRIDE);
        assert!(!sim.player_ptr().is_null());
        assert_eq!(sim.enemies_len(), 5 * ENEMY_STRIDE);
        assert!(!sim.enemies_ptr().is_null());
    }
}

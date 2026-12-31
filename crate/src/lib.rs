//! Rust/WASM simulation core for The Last Multiverse: A First and Third Person Shooter.

pub mod physics;
pub mod state;

use wasm_bindgen::prelude::*;

use crate::physics::{Aabb, parse_aabbs, step_player_physics};
use crate::state::{PLAYER_STRIDE, PlayerState};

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
        Self {
            player: PlayerState::default(),
            aabbs: Vec::new(),
            level_index: 1,
        }
    }

    /// Loads a level (1..=4) and replaces active collision AABBs.
    pub fn load_level(&mut self, level_index: u8, flat_aabbs: &[f32]) {
        self.level_index = level_index.clamp(1, 4);
        self.aabbs = parse_aabbs(flat_aabbs);
        self.player = PlayerState::default();
    }

    /// Advances the simulation by `dt` seconds (1 call per fixed 60 Hz tick).
    pub fn step(&mut self, dt: f32, input_bits: u32, yaw: f32, pitch: f32, weapon_slot: u8) {
        self.player.weapon_slot = (weapon_slot.min(3)) as f32;
        step_player_physics(&mut self.player, dt, input_bits, yaw, pitch, &self.aabbs);
    }

    /// Zero-copy pointer to `PlayerState` (`PLAYER_STRIDE` `f32` values).
    pub fn player_ptr(&self) -> *const f32 {
        self.player.as_ptr()
    }

    /// Length (in `f32` elements) of the `PlayerState` buffer.
    pub fn player_len(&self) -> usize {
        PLAYER_STRIDE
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
    fn test_game_sim_player_buffer_stride() {
        let sim = GameSim::new();
        assert_eq!(sim.player_len(), PLAYER_STRIDE);
        assert!(!sim.player_ptr().is_null());
    }
}

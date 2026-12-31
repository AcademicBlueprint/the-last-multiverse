//! Flat zero-copy state buffers shared with JavaScript over WASM linear memory.

/// Number of `f32` elements in [`PlayerState`].
pub const PLAYER_STRIDE: usize = 24;

/// Number of `f32` elements per enemy in the flat enemy buffer.
pub const ENEMY_STRIDE: usize = 11;

/// Input bitmask flags passed into `GameSim::step`.
pub mod input_bits {
    pub const FORWARD: u32 = 1 << 0;
    pub const BACKWARD: u32 = 1 << 1;
    pub const LEFT: u32 = 1 << 2;
    pub const RIGHT: u32 = 1 << 3;
    pub const JUMP: u32 = 1 << 4;
    pub const SPRINT: u32 = 1 << 5;
    pub const FIRE: u32 = 1 << 6;
    pub const ADS: u32 = 1 << 7;
    pub const RELOAD: u32 = 1 << 8;
}

/// High-level character animation state encoded into `PlayerState.anim_state` and `EnemyState.anim_state`.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnimState {
    Idle = 0,
    Walk = 1,
    Run = 2,
    Jump = 3,
    Attack = 4,
    Hit = 5,
    Dead = 6,
}

impl AnimState {
    #[inline]
    pub const fn as_f32(self) -> f32 {
        self as u8 as f32
    }
}

/// Enemy archetypes. Level 1 uses Zombies + WarriorPlagueBoss; Levels 2-4 are reserved stubs.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnemyKind {
    ZombieShambler = 0,
    ZombieRunner = 1,
    WarriorPlagueBoss = 2,
    StubTrooper = 3,
}

impl EnemyKind {
    #[inline]
    pub const fn as_f32(self) -> f32 {
        self as u8 as f32
    }
}

/// Flat `#[repr(C)]` player state read directly as a `Float32Array` from JS.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct PlayerState {
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub hp: f32,
    pub anim_state: f32,
    pub weapon_slot: f32,
    pub recoil_pitch: f32,
    pub recoil_kick: f32,
    pub walk_phase: f32,
    pub grounded: f32,
    pub footstep_event: f32,
    pub shot_event: f32,
    pub hit_event: f32,
    pub ammo: f32,
    pub mag_size: f32,
    pub camera_dist: f32,
    pub wave_index: f32,
    pub boss_active: f32,
    pub level_cleared: f32,
}

const _: () = assert!(
    std::mem::size_of::<PlayerState>() == PLAYER_STRIDE * std::mem::size_of::<f32>()
);

impl Default for PlayerState {
    fn default() -> Self {
        Self {
            pos: [0.0, 0.0, 0.0],
            vel: [0.0, 0.0, 0.0],
            yaw: 0.0,
            pitch: 0.0,
            hp: 100.0,
            anim_state: AnimState::Idle.as_f32(),
            weapon_slot: 1.0, // Default to Assault Rifle (slot 1)
            recoil_pitch: 0.0,
            recoil_kick: 0.0,
            walk_phase: 0.0,
            grounded: 1.0,
            footstep_event: 0.0,
            shot_event: 0.0,
            hit_event: 0.0,
            ammo: 30.0,
            mag_size: 30.0,
            camera_dist: 3.4,
            wave_index: 1.0,
            boss_active: 0.0,
            level_cleared: 0.0,
        }
    }
}

impl PlayerState {
    /// Returns a raw pointer to the contiguous `f32` buffer for zero-copy JS views.
    #[inline]
    pub const fn as_ptr(&self) -> *const f32 {
        self as *const Self as *const f32
    }
}

/// Flat `#[repr(C)]` enemy state packed into a contiguous `Vec<EnemyState>` for zero-copy JS views.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct EnemyState {
    pub id: f32,
    pub kind: f32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub hp: f32,
    pub max_hp: f32,
    pub anim_state: f32,
    pub attack_phase: f32,
    pub attack_event: f32,
}

const _: () = assert!(
    std::mem::size_of::<EnemyState>() == ENEMY_STRIDE * std::mem::size_of::<f32>()
);

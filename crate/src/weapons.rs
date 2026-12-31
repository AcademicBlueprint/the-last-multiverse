//! 4-weapon combat system (Pistol, Assault Rifle, 8-pellet Shotgun, Sniper) with recoil springs
//! and wall-occluded hitscan raycasting.

use glam::Vec3;

use crate::physics::{Aabb, raycast_world};
use crate::state::{EnemyKind, EnemyState, PlayerState, input_bits};

/// Static tuning profile for each of the 4 weapons.
#[derive(Debug, Clone, Copy)]
pub struct WeaponProfile {
    pub fire_interval: f32,
    pub damage: f32,
    pub pellets: u8,
    pub spread: f32,
    pub mag_size: u16,
    pub reload_time: f32,
    pub recoil_pitch: f32,
    pub recoil_kick: f32,
    pub range: f32,
    pub automatic: bool,
}

pub const WEAPONS: [WeaponProfile; 4] = [
    // 0: Tactical Pistol
    WeaponProfile {
        fire_interval: 0.22,
        damage: 34.0,
        pellets: 1,
        spread: 0.012,
        mag_size: 12,
        reload_time: 1.15,
        recoil_pitch: 0.032,
        recoil_kick: 0.28,
        range: 75.0,
        automatic: false,
    },
    // 1: Assault Rifle
    WeaponProfile {
        fire_interval: 0.105,
        damage: 24.0,
        pellets: 1,
        spread: 0.020,
        mag_size: 30,
        reload_time: 1.65,
        recoil_pitch: 0.022,
        recoil_kick: 0.22,
        range: 100.0,
        automatic: true,
    },
    // 2: Tactical Shotgun (8 pellets)
    WeaponProfile {
        fire_interval: 0.72,
        damage: 17.0,
        pellets: 8,
        spread: 0.078,
        mag_size: 8,
        reload_time: 2.0,
        recoil_pitch: 0.078,
        recoil_kick: 0.65,
        range: 36.0,
        automatic: false,
    },
    // 3: Marksman / Sniper Rifle
    WeaponProfile {
        fire_interval: 1.05,
        damage: 130.0,
        pellets: 1,
        spread: 0.002,
        mag_size: 5,
        reload_time: 2.2,
        recoil_pitch: 0.105,
        recoil_kick: 0.78,
        range: 165.0,
        automatic: false,
    },
];

/// Stateful weapon controller owning per-slot magazines, cooldowns, and deterministic PRNG.
#[derive(Debug, Clone)]
pub struct WeaponSystem {
    ammo: [u16; 4],
    cooldown: f32,
    reload_timer: f32,
    prev_fire_down: bool,
    rng_state: u32,
    last_shot_pellets: u8,
}

impl Default for WeaponSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl WeaponSystem {
    pub fn new() -> Self {
        Self {
            ammo: [
                WEAPONS[0].mag_size,
                WEAPONS[1].mag_size,
                WEAPONS[2].mag_size,
                WEAPONS[3].mag_size,
            ],
            cooldown: 0.0,
            reload_timer: 0.0,
            prev_fire_down: false,
            rng_state: 0x9E37_79B9,
            last_shot_pellets: 0,
        }
    }

    /// Resets magazines and timers when loading or restarting a level.
    pub fn reset(&mut self) {
        for (i, w) in WEAPONS.iter().enumerate() {
            self.ammo[i] = w.mag_size;
        }
        self.cooldown = 0.0;
        self.reload_timer = 0.0;
        self.prev_fire_down = false;
        self.last_shot_pellets = 0;
    }

    #[inline]
    pub const fn last_shot_pellets(&self) -> u8 {
        self.last_shot_pellets
    }

    /// Fast deterministic xorshift32 returning a float in `[-1.0, 1.0]`.
    fn next_signed(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        let unit = (x as f32) / (u32::MAX as f32);
        unit * 2.0 - 1.0
    }

    /// Steps weapon cooldowns, reload, recoil spring decay, and hitscan firing.
    /// Returns the number of pellet hits landed on enemies this tick.
    pub fn step(
        &mut self,
        dt: f32,
        bits: u32,
        slot_u8: u8,
        player: &mut PlayerState,
        enemies: &mut [EnemyState],
        aabbs: &[Aabb],
    ) -> u32 {
        let clamped_dt = dt.clamp(0.0, 0.1);
        let slot = (slot_u8.min(3)) as usize;
        let profile = WEAPONS[slot];
        player.weapon_slot = slot as f32;
        player.mag_size = profile.mag_size as f32;

        // Smooth recoil spring recovery.
        let decay = (-11.0 * clamped_dt).exp();
        player.recoil_pitch *= decay;
        player.recoil_kick *= (-14.0 * clamped_dt).exp();
        if player.recoil_pitch.abs() < 1e-4 {
            player.recoil_pitch = 0.0;
        }
        if player.recoil_kick.abs() < 1e-4 {
            player.recoil_kick = 0.0;
        }

        self.cooldown = (self.cooldown - clamped_dt).max(0.0);

        if self.reload_timer > 0.0 {
            self.reload_timer = (self.reload_timer - clamped_dt).max(0.0);
            if self.reload_timer == 0.0 {
                self.ammo[slot] = profile.mag_size;
            }
        }

        let want_reload = (bits & input_bits::RELOAD) != 0;
        if want_reload && self.reload_timer == 0.0 && self.ammo[slot] < profile.mag_size {
            self.reload_timer = profile.reload_time;
        }

        player.ammo = self.ammo[slot] as f32;

        if player.hp <= 0.0 {
            self.prev_fire_down = false;
            return 0;
        }

        let fire_down = (bits & input_bits::FIRE) != 0;
        let trigger_ok = if profile.automatic {
            fire_down
        } else {
            fire_down && !self.prev_fire_down
        };
        self.prev_fire_down = fire_down;

        if !trigger_ok || self.cooldown > 0.0 || self.reload_timer > 0.0 {
            return 0;
        }

        if self.ammo[slot] == 0 {
            self.reload_timer = profile.reload_time;
            return 0;
        }

        // Fire weapon!
        self.ammo[slot] = self.ammo[slot].saturating_sub(1);
        player.ammo = self.ammo[slot] as f32;
        self.cooldown = profile.fire_interval;
        player.shot_event += 1.0;
        player.recoil_pitch = (player.recoil_pitch + profile.recoil_pitch).min(0.28);
        player.recoil_kick = (player.recoil_kick + profile.recoil_kick).min(1.0);

        let is_ads = (bits & input_bits::ADS) != 0;
        let spread_scale = if is_ads { 0.42 } else { 1.0 };

        let origin = Vec3::new(player.pos[0], player.pos[1] + 1.52, player.pos[2]);
        let cos_p = player.pitch.cos();
        let forward = Vec3::new(
            -player.yaw.sin() * cos_p,
            player.pitch.sin(),
            -player.yaw.cos() * cos_p,
        )
        .normalize_or_zero();
        let right = Vec3::new(player.yaw.cos(), 0.0, -player.yaw.sin());
        let up = right.cross(forward).normalize_or_zero();

        let mut total_hits = 0_u32;
        self.last_shot_pellets = profile.pellets;

        for _ in 0..profile.pellets {
            let sx = self.next_signed() * profile.spread * spread_scale;
            let sy = self.next_signed() * profile.spread * spread_scale;
            let dir = (forward + right * sx + up * sy).normalize_or_zero();

            // Check world AABB occlusion first so shots never pass through walls.
            let wall_dist = raycast_world(origin, dir, profile.range, aabbs);

            if let Some((idx, is_headshot)) =
                raycast_enemies(origin, dir, wall_dist, enemies)
            {
                let dmg = if is_headshot {
                    profile.damage * 1.75
                } else {
                    profile.damage
                };
                enemies[idx].hp = (enemies[idx].hp - dmg).max(0.0);
                total_hits += 1;
            }
        }

        if total_hits > 0 {
            player.hit_event += 1.0;
        }

        total_hits
    }
}

/// Tests a ray against alive enemies up to `max_dist` (already clamped by wall occlusion).
/// Returns `(enemy_index, is_headshot)` for the closest hit enemy.
fn raycast_enemies(
    origin: Vec3,
    dir: Vec3,
    max_dist: f32,
    enemies: &[EnemyState],
) -> Option<(usize, bool)> {
    let mut best_t = max_dist;
    let mut best_hit: Option<(usize, bool)> = None;

    for (i, enemy) in enemies.iter().enumerate() {
        if enemy.hp <= 0.0 {
            continue;
        }
        let is_boss = (enemy.kind - EnemyKind::WarriorPlagueBoss.as_f32()).abs() < 0.1;
        let radius = if is_boss { 1.05 } else { 0.55 };
        let height = if is_boss { 2.6 } else { 1.75 };

        // Ray-cylinder / capsule vertical intersection test.
        let ex = enemy.x;
        let ez = enemy.z;
        let oc_x = origin.x - ex;
        let oc_z = origin.z - ez;

        let a = dir.x * dir.x + dir.z * dir.z;
        let b = 2.0 * (oc_x * dir.x + oc_z * dir.z);
        let c = oc_x * oc_x + oc_z * oc_z - radius * radius;

        let t_hit = if a > 1e-6 {
            let disc = b * b - 4.0 * a * c;
            if disc < 0.0 {
                continue;
            }
            let sqrt_d = disc.sqrt();
            let t0 = (-b - sqrt_d) / (2.0 * a);
            let t1 = (-b + sqrt_d) / (2.0 * a);
            if t0 >= 0.0 {
                t0
            } else if t1 >= 0.0 {
                t1
            } else {
                continue;
            }
        } else if c <= 0.0 {
            0.0
        } else {
            continue;
        };

        if t_hit > best_t {
            continue;
        }

        let hit_y = origin.y + dir.y * t_hit;
        if hit_y >= enemy.y && hit_y <= enemy.y + height {
            let is_headshot = hit_y >= enemy.y + height * 0.72;
            best_t = t_hit;
            best_hit = Some((i, is_headshot));
        }
    }

    best_hit
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::AnimState;

    fn make_dummy_enemy(x: f32, z: f32, hp: f32) -> EnemyState {
        EnemyState {
            id: 1.0,
            kind: EnemyKind::ZombieShambler.as_f32(),
            x,
            y: 0.0,
            z,
            yaw: 0.0,
            hp,
            max_hp: hp,
            anim_state: AnimState::Idle.as_f32(),
            attack_phase: 0.0,
            attack_event: 0.0,
        }
    }

    #[test]
    fn test_shotgun_fires_8_pellets_with_spread() {
        let mut ws = WeaponSystem::new();
        let mut player = PlayerState {
            pos: [0.0, 0.0, 0.0],
            yaw: 0.0,
            pitch: 0.0,
            ..Default::default()
        };
        // Place a close target right in front (-Z) so all 8 pellets connect.
        let mut enemies = [make_dummy_enemy(0.0, -3.5, 500.0)];
        let hits = ws.step(1.0 / 60.0, input_bits::FIRE, 2, &mut player, &mut enemies, &[]);
        assert_eq!(ws.last_shot_pellets(), 8);
        assert!(hits >= 6, "expected most of 8 close shotgun pellets to hit, got {hits}");
        assert!(enemies[0].hp < 500.0);
        assert_eq!(player.shot_event, 1.0);
    }

    #[test]
    fn test_wall_occludes_hitscan() {
        let mut ws = WeaponSystem::new();
        let mut player = PlayerState {
            pos: [0.0, 0.0, 0.0],
            yaw: 0.0,
            pitch: 0.0,
            ..Default::default()
        };
        let wall = Aabb::new(Vec3::new(-4.0, 0.0, -5.0), Vec3::new(4.0, 4.0, -4.0));
        let mut enemies = [make_dummy_enemy(0.0, -10.0, 100.0)];
        let hits = ws.step(
            1.0 / 60.0,
            input_bits::FIRE,
            3, // Sniper rifle
            &mut player,
            &mut enemies,
            &[wall],
        );
        assert_eq!(hits, 0, "wall must occlude hitscan ray");
        assert_eq!(enemies[0].hp, 100.0);
    }
}

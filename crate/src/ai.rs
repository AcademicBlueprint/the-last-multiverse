//! Level 1 Zombie wave + Warrior Plague Boss AI, plus clean stubs for Levels 2-4.

use glam::Vec3;

use crate::physics::{ARENA_HALF_EXTENT, Aabb};
use crate::state::{AnimState, ENEMY_STRIDE, EnemyKind, EnemyState, PlayerState};

const BOSS_MAX_HP: f32 = 900.0;
const BOSS_SLAM_RANGE: f32 = 4.3;
const BOSS_SLAM_AOE: f32 = 4.8;
const BOSS_SLAM_DAMAGE: f32 = 26.0;
const BOSS_SLAM_DURATION: f32 = 1.1;
const BOSS_SLAM_COOLDOWN: f32 = 2.1;

/// Per-enemy internal AI timers kept separate from the zero-copy `EnemyState` buffer.
#[derive(Debug, Clone, Copy)]
struct EnemyBrain {
    attack_cooldown: f32,
    slam_hit_applied: bool,
    death_timer: f32,
}

impl Default for EnemyBrain {
    fn default() -> Self {
        Self {
            attack_cooldown: 0.6,
            slam_hit_applied: false,
            death_timer: 0.0,
        }
    }
}

/// Manages active level enemies, waves, and boss transitions.
#[derive(Debug, Clone)]
pub struct AiSystem {
    level_index: u8,
    wave_index: u8,
    next_enemy_id: u32,
    enemies: Vec<EnemyState>,
    brains: Vec<EnemyBrain>,
    wave_clear_delay: f32,
}

impl Default for AiSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl AiSystem {
    pub fn new() -> Self {
        Self {
            level_index: 1,
            wave_index: 1,
            next_enemy_id: 1,
            enemies: Vec::with_capacity(16),
            brains: Vec::with_capacity(16),
            wave_clear_delay: 0.0,
        }
    }

    /// Initializes enemy state for `level_index` (1 = full Zombies + Boss, 2..=4 = clean stub).
    pub fn load_level(&mut self, level_index: u8, player: &mut PlayerState) {
        self.level_index = level_index.clamp(1, 4);
        self.wave_index = 1;
        self.next_enemy_id = 1;
        self.enemies.clear();
        self.brains.clear();
        self.wave_clear_delay = 0.0;

        player.wave_index = 1.0;
        player.boss_active = 0.0;
        player.level_cleared = 0.0;

        if self.level_index == 1 {
            self.spawn_level1_wave(1);
        } else {
            // Levels 2-4 lightweight stub: spawn 2 stationary preview targets so the map can be tested cleanly.
            self.spawn_enemy(EnemyKind::StubTrooper, -6.0, -14.0, 100.0);
            self.spawn_enemy(EnemyKind::StubTrooper, 6.0, -14.0, 100.0);
        }
    }

    #[inline]
    pub fn enemies(&self) -> &[EnemyState] {
        &self.enemies
    }

    #[inline]
    pub fn enemies_mut(&mut self) -> &mut [EnemyState] {
        &mut self.enemies
    }

    #[inline]
    pub fn enemies_ptr(&self) -> *const f32 {
        self.enemies.as_ptr() as *const f32
    }

    #[inline]
    pub fn enemies_len(&self) -> usize {
        self.enemies.len() * ENEMY_STRIDE
    }

    fn spawn_enemy(&mut self, kind: EnemyKind, x: f32, z: f32, max_hp: f32) {
        let id = self.next_enemy_id as f32;
        self.next_enemy_id += 1;
        self.enemies.push(EnemyState {
            id,
            kind: kind.as_f32(),
            x,
            y: 0.0,
            z,
            yaw: 0.0,
            hp: max_hp,
            max_hp,
            anim_state: AnimState::Walk.as_f32(),
            attack_phase: 0.0,
            attack_event: 0.0,
        });
        self.brains.push(EnemyBrain::default());
    }

    fn spawn_level1_wave(&mut self, wave: u8) {
        match wave {
            1 => {
                // Wave 1: 3 Shamblers + 2 Runners in an arc in front/around the street.
                let spawns = [
                    (EnemyKind::ZombieShambler, -8.0, -16.0, 95.0),
                    (EnemyKind::ZombieShambler, 0.0, -20.0, 95.0),
                    (EnemyKind::ZombieShambler, 8.0, -16.0, 95.0),
                    (EnemyKind::ZombieRunner, -12.0, -10.0, 65.0),
                    (EnemyKind::ZombieRunner, 12.0, -10.0, 65.0),
                ];
                for (kind, x, z, hp) in spawns {
                    self.spawn_enemy(kind, x, z, hp);
                }
            }
            2 => {
                // Wave 2: 4 Shamblers + 3 Runners.
                let spawns = [
                    (EnemyKind::ZombieShambler, -11.0, -18.0, 110.0),
                    (EnemyKind::ZombieShambler, -4.0, -22.0, 110.0),
                    (EnemyKind::ZombieShambler, 4.0, -22.0, 110.0),
                    (EnemyKind::ZombieShambler, 11.0, -18.0, 110.0),
                    (EnemyKind::ZombieRunner, -15.0, -8.0, 75.0),
                    (EnemyKind::ZombieRunner, 15.0, -8.0, 75.0),
                    (EnemyKind::ZombieRunner, 0.0, 16.0, 75.0),
                ];
                for (kind, x, z, hp) in spawns {
                    self.spawn_enemy(kind, x, z, hp);
                }
            }
            3 => {
                // Wave 3 (Boss Wave): Warrior Plague Boss + 2 Runner escorts.
                self.spawn_enemy(EnemyKind::WarriorPlagueBoss, 0.0, -20.0, BOSS_MAX_HP);
                self.spawn_enemy(EnemyKind::ZombieRunner, -9.0, -17.0, 70.0);
                self.spawn_enemy(EnemyKind::ZombieRunner, 9.0, -17.0, 70.0);
            }
            _ => {}
        }
    }

    /// Advances all enemy AI, attacks, wave progression, and boss victory state.
    pub fn step(&mut self, dt: f32, player: &mut PlayerState, aabbs: &[Aabb]) {
        let clamped_dt = dt.clamp(0.0, 0.1);
        let player_pos = Vec3::from_array(player.pos);
        let mut alive_count = 0_usize;
        let mut boss_alive = false;

        for i in 0..self.enemies.len() {
            let enemy = &mut self.enemies[i];
            let brain = &mut self.brains[i];

            if enemy.hp <= 0.0 {
                enemy.anim_state = AnimState::Dead.as_f32();
                enemy.attack_phase = 0.0;
                brain.death_timer += clamped_dt;
                continue;
            }

            alive_count += 1;
            let is_boss = (enemy.kind - EnemyKind::WarriorPlagueBoss.as_f32()).abs() < 0.1;
            let is_runner = (enemy.kind - EnemyKind::ZombieRunner.as_f32()).abs() < 0.1;
            let is_stub = (enemy.kind - EnemyKind::StubTrooper.as_f32()).abs() < 0.1;

            if is_boss {
                boss_alive = true;
            }

            if is_stub {
                // Lightweight Levels 2-4 stub: face player idly without complex AI.
                let dx = player_pos.x - enemy.x;
                let dz = player_pos.z - enemy.z;
                enemy.yaw = dx.atan2(dz);
                enemy.anim_state = AnimState::Idle.as_f32();
                continue;
            }

            let dx = player_pos.x - enemy.x;
            let dz = player_pos.z - enemy.z;
            let dist = (dx * dx + dz * dz).sqrt();
            enemy.yaw = dx.atan2(dz);

            brain.attack_cooldown = (brain.attack_cooldown - clamped_dt).max(0.0);

            if is_boss {
                // Warrior Plague Boss: heavy stomp chase + telegraphed overhead AoE slam.
                if enemy.attack_phase > 0.0 {
                    enemy.anim_state = AnimState::Attack.as_f32();
                    enemy.attack_phase += clamped_dt / BOSS_SLAM_DURATION;
                    if enemy.attack_phase >= 0.72 && !brain.slam_hit_applied {
                        brain.slam_hit_applied = true;
                        enemy.attack_event += 1.0;
                        if dist <= BOSS_SLAM_AOE && player.hp > 0.0 {
                            player.hp = (player.hp - BOSS_SLAM_DAMAGE).max(0.0);
                        }
                    }
                    if enemy.attack_phase >= 1.0 {
                        enemy.attack_phase = 0.0;
                        brain.slam_hit_applied = false;
                        brain.attack_cooldown = BOSS_SLAM_COOLDOWN;
                    }
                } else if dist <= BOSS_SLAM_RANGE && brain.attack_cooldown <= 0.0 && player.hp > 0.0
                {
                    enemy.attack_phase = 0.01;
                    brain.slam_hit_applied = false;
                    enemy.anim_state = AnimState::Attack.as_f32();
                } else if dist > 2.4 {
                    let speed = 3.25;
                    let nx = dx / dist.max(1e-4);
                    let nz = dz / dist.max(1e-4);
                    move_enemy_with_aabbs(enemy, nx * speed * clamped_dt, nz * speed * clamped_dt, 0.95, aabbs);
                    enemy.anim_state = AnimState::Walk.as_f32();
                } else {
                    enemy.anim_state = AnimState::Idle.as_f32();
                }
            } else {
                // Zombie Shambler / Zombie Runner chase & melee lunge.
                let speed = if is_runner { 4.85 } else { 2.65 };
                let melee_range = if is_runner { 1.7 } else { 1.85 };
                let melee_damage = if is_runner { 11.0 } else { 14.0 };

                if enemy.attack_phase > 0.0 {
                    enemy.anim_state = AnimState::Attack.as_f32();
                    enemy.attack_phase += clamped_dt / 0.65;
                    if enemy.attack_phase >= 0.5 && !brain.slam_hit_applied {
                        brain.slam_hit_applied = true;
                        enemy.attack_event += 1.0;
                        if dist <= melee_range + 0.65 && player.hp > 0.0 {
                            player.hp = (player.hp - melee_damage).max(0.0);
                        }
                    }
                    if enemy.attack_phase >= 1.0 {
                        enemy.attack_phase = 0.0;
                        brain.slam_hit_applied = false;
                        brain.attack_cooldown = if is_runner { 0.95 } else { 1.25 };
                    }
                } else if dist <= melee_range && brain.attack_cooldown <= 0.0 && player.hp > 0.0 {
                    enemy.attack_phase = 0.01;
                    brain.slam_hit_applied = false;
                    enemy.anim_state = AnimState::Attack.as_f32();
                } else if dist > 1.2 {
                    let nx = dx / dist.max(1e-4);
                    let nz = dz / dist.max(1e-4);
                    move_enemy_with_aabbs(enemy, nx * speed * clamped_dt, nz * speed * clamped_dt, 0.45, aabbs);
                    enemy.anim_state = if is_runner {
                        AnimState::Run.as_f32()
                    } else {
                        AnimState::Walk.as_f32()
                    };
                } else {
                    enemy.anim_state = AnimState::Idle.as_f32();
                }
            }
        }

        // Light separation between alive enemies so zombies don't stack into one mesh.
        for i in 0..self.enemies.len() {
            if self.enemies[i].hp <= 0.0 {
                continue;
            }
            for j in (i + 1)..self.enemies.len() {
                if self.enemies[j].hp <= 0.0 {
                    continue;
                }
                let dx = self.enemies[j].x - self.enemies[i].x;
                let dz = self.enemies[j].z - self.enemies[i].z;
                let d2 = dx * dx + dz * dz;
                let min_sep = 1.15;
                if d2 > 1e-5 && d2 < min_sep * min_sep {
                    let d = d2.sqrt();
                    let push = (min_sep - d) * 0.5;
                    let nx = dx / d;
                    let nz = dz / d;
                    self.enemies[i].x -= nx * push;
                    self.enemies[i].z -= nz * push;
                    self.enemies[j].x += nx * push;
                    self.enemies[j].z += nz * push;
                }
            }
        }

        player.boss_active = if boss_alive { 1.0 } else { 0.0 };
        player.wave_index = self.wave_index as f32;

        // Level 1 wave progression: Wave 1 -> Wave 2 -> Wave 3 (Warrior Plague Boss) -> Victory.
        if self.level_index == 1 && alive_count == 0 && player.level_cleared < 0.5 {
            self.wave_clear_delay += clamped_dt;
            if self.wave_clear_delay >= 1.25 {
                self.wave_clear_delay = 0.0;
                if self.wave_index < 3 {
                    self.wave_index += 1;
                    self.enemies.clear();
                    self.brains.clear();
                    self.spawn_level1_wave(self.wave_index);
                    player.wave_index = self.wave_index as f32;
                    if self.wave_index == 3 {
                        player.boss_active = 1.0;
                    }
                } else {
                    player.boss_active = 0.0;
                    player.level_cleared = 1.0;
                }
            }
        }
    }
}

fn move_enemy_with_aabbs(enemy: &mut EnemyState, dx: f32, dz: f32, radius: f32, aabbs: &[Aabb]) {
    let mut x = (enemy.x + dx).clamp(-ARENA_HALF_EXTENT, ARENA_HALF_EXTENT);
    let mut z = (enemy.z + dz).clamp(-ARENA_HALF_EXTENT, ARENA_HALF_EXTENT);

    for aabb in aabbs {
        if aabb.max.y <= enemy.y + 0.45 || aabb.min.y >= enemy.y + 2.0 {
            continue;
        }
        let cx = x.clamp(aabb.min.x, aabb.max.x);
        let cz = z.clamp(aabb.min.z, aabb.max.z);
        let ex = x - cx;
        let ez = z - cz;
        let d2 = ex * ex + ez * ez;
        if d2 < radius * radius && d2 > 1e-8 {
            let d = d2.sqrt();
            let push = radius - d;
            x += (ex / d) * push;
            z += (ez / d) * push;
        }
    }

    enemy.x = x;
    enemy.z = z;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_level_1_spawns_zombie_waves_then_warrior_plague_boss() {
        let mut ai = AiSystem::new();
        let mut player = PlayerState::default();
        ai.load_level(1, &mut player);

        // Wave 1: zombies only, no boss yet.
        assert_eq!(player.wave_index, 1.0);
        assert_eq!(player.boss_active, 0.0);
        assert_eq!(ai.enemies().len(), 5);

        // Kill Wave 1 -> advance delay -> Wave 2 spawns.
        for e in ai.enemies_mut() {
            e.hp = 0.0;
        }
        for _ in 0..90 {
            ai.step(1.0 / 60.0, &mut player, &[]);
        }
        assert_eq!(player.wave_index, 2.0);
        assert_eq!(ai.enemies().len(), 7);

        // Kill Wave 2 -> advance delay -> Wave 3 spawns Warrior Plague Boss!
        for e in ai.enemies_mut() {
            e.hp = 0.0;
        }
        for _ in 0..90 {
            ai.step(1.0 / 60.0, &mut player, &[]);
        }
        assert_eq!(player.wave_index, 3.0);
        assert_eq!(player.boss_active, 1.0);
        assert!(
            ai.enemies()
                .iter()
                .any(|e| (e.kind - EnemyKind::WarriorPlagueBoss.as_f32()).abs() < 0.1),
            "expected WarriorPlagueBoss in Wave 3"
        );

        // Kill Boss + escorts -> level_cleared becomes 1.0.
        for e in ai.enemies_mut() {
            e.hp = 0.0;
        }
        for _ in 0..90 {
            ai.step(1.0 / 60.0, &mut player, &[]);
        }
        assert_eq!(player.boss_active, 0.0);
        assert_eq!(player.level_cleared, 1.0);
    }

    #[test]
    fn test_levels_2_to_4_load_clean_stub() {
        let mut ai = AiSystem::new();
        let mut player = PlayerState::default();
        for lvl in 2..=4 {
            ai.load_level(lvl, &mut player);
            ai.step(1.0 / 60.0, &mut player, &[]);
            assert_eq!(player.boss_active, 0.0);
            assert_eq!(player.level_cleared, 0.0);
            assert!(
                ai.enemies()
                    .iter()
                    .all(|e| (e.kind - EnemyKind::StubTrooper.as_f32()).abs() < 0.1)
            );
        }
    }
}

//! Capsule-AABB physics, wall sliding, anti-tunneling substeps, and raycasting.

use glam::Vec3;

use crate::state::{AnimState, PlayerState, input_bits};

pub const PLAYER_RADIUS: f32 = 0.42;
pub const PLAYER_HEIGHT: f32 = 1.75;
pub const PLAYER_STEP_HEIGHT: f32 = 0.45;
pub const GRAVITY: f32 = -22.0;
pub const JUMP_SPEED: f32 = 8.4;
pub const WALK_SPEED: f32 = 5.4;
pub const SPRINT_SPEED: f32 = 8.2;
pub const ADS_SPEED_SCALE: f32 = 0.62;
pub const TPS_MAX_DIST: f32 = 3.4;
pub const TPS_ADS_DIST: f32 = 2.0;
pub const TPS_MIN_DIST: f32 = 0.65;
pub const ARENA_HALF_EXTENT: f32 = 65.0;

/// Axis-aligned bounding box extracted from level map geometry.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aabb {
    pub min: Vec3,
    pub max: Vec3,
}

impl Aabb {
    #[inline]
    pub const fn new(min: Vec3, max: Vec3) -> Self {
        Self { min, max }
    }

    /// Slab ray-AABB intersection returning nearest positive hit distance `t <= max_dist`.
    pub fn ray_intersect(&self, origin: Vec3, dir: Vec3, max_dist: f32) -> Option<f32> {
        let mut tmin = 0.0_f32;
        let mut tmax = max_dist;

        for axis in 0..3 {
            let o = origin[axis];
            let d = dir[axis];
            let bmin = self.min[axis];
            let bmax = self.max[axis];

            if d.abs() < 1e-6 {
                if o < bmin || o > bmax {
                    return None;
                }
            } else {
                let inv_d = 1.0 / d;
                let mut t1 = (bmin - o) * inv_d;
                let mut t2 = (bmax - o) * inv_d;
                if t1 > t2 {
                    std::mem::swap(&mut t1, &mut t2);
                }
                tmin = tmin.max(t1);
                tmax = tmax.min(t2);
                if tmin > tmax {
                    return None;
                }
            }
        }

        if tmin >= 0.0 && tmin <= max_dist {
            Some(tmin)
        } else {
            None
        }
    }
}

/// Parses a flat `[min_x, min_y, min_z, max_x, max_y, max_z, ...]` slice into validated AABBs.
pub fn parse_aabbs(flat: &[f32]) -> Vec<Aabb> {
    let count = flat.len() / 6;
    let mut out = Vec::with_capacity(count);
    for chunk in flat.chunks_exact(6) {
        let min = Vec3::new(
            chunk[0].min(chunk[3]),
            chunk[1].min(chunk[4]),
            chunk[2].min(chunk[5]),
        );
        let max = Vec3::new(
            chunk[0].max(chunk[3]),
            chunk[1].max(chunk[4]),
            chunk[2].max(chunk[5]),
        );
        // Ignore degenerate slivers or gigantic world-enclosing boxes that trap the player.
        let size = max - min;
        if size.x > 0.05 && size.y > 0.05 && size.z > 0.05 && size.x < 120.0 && size.z < 120.0 {
            out.push(Aabb::new(min, max));
        }
    }
    out
}

/// Casts a ray against all world AABBs and returns the closest hit distance (or `max_dist`).
pub fn raycast_world(origin: Vec3, dir: Vec3, max_dist: f32, aabbs: &[Aabb]) -> f32 {
    let norm_dir = dir.normalize_or_zero();
    if norm_dir.length_squared() < 1e-6 {
        return max_dist;
    }
    let mut closest = max_dist;
    for aabb in aabbs {
        if let Some(t) = aabb.ray_intersect(origin, norm_dir, closest) {
            if t < closest {
                closest = t;
            }
        }
    }
    closest
}

/// Computes the wall-clamped TPS spring-arm camera distance.
pub fn compute_tps_camera_dist(
    player_pos: Vec3,
    yaw: f32,
    pitch: f32,
    is_ads: bool,
    aabbs: &[Aabb],
) -> f32 {
    let target_dist = if is_ads { TPS_ADS_DIST } else { TPS_MAX_DIST };
    let pivot = Vec3::new(player_pos.x, player_pos.y + 1.48, player_pos.z);

    // Camera sits behind the player's look direction, slightly offset to the right shoulder.
    let cos_p = pitch.cos();
    let back_dir = Vec3::new(yaw.sin() * cos_p, -pitch.sin(), yaw.cos() * cos_p).normalize_or_zero();
    let hit = raycast_world(pivot, back_dir, target_dist, aabbs);
    (hit - 0.25).clamp(TPS_MIN_DIST, target_dist)
}

/// Steps player capsule physics with anti-tunneling substeps, floor landing, and AABB wall sliding.
pub fn step_player_physics(
    player: &mut PlayerState,
    dt: f32,
    bits: u32,
    yaw: f32,
    pitch: f32,
    aabbs: &[Aabb],
) {
    let clamped_dt = dt.clamp(0.0, 0.1);
    player.yaw = yaw;
    player.pitch = pitch.clamp(-1.35, 1.35);

    if player.hp <= 0.0 {
        player.vel = [0.0, 0.0, 0.0];
        player.anim_state = AnimState::Dead.as_f32();
        return;
    }

    // Build horizontal wish direction in Three.js coordinates (-Z forward when yaw = 0).
    let mut move_z = 0.0_f32;
    let mut move_x = 0.0_f32;
    if (bits & input_bits::FORWARD) != 0 {
        move_z -= 1.0;
    }
    if (bits & input_bits::BACKWARD) != 0 {
        move_z += 1.0;
    }
    if (bits & input_bits::LEFT) != 0 {
        move_x -= 1.0;
    }
    if (bits & input_bits::RIGHT) != 0 {
        move_x += 1.0;
    }

    let sin_y = yaw.sin();
    let cos_y = yaw.cos();
    let forward = Vec3::new(-sin_y, 0.0, -cos_y);
    let right = Vec3::new(cos_y, 0.0, -sin_y);
    let mut wish = forward * (-move_z) + right * move_x;
    if wish.length_squared() > 1e-6 {
        wish = wish.normalize();
    }

    let is_ads = (bits & input_bits::ADS) != 0;
    let is_sprint = (bits & input_bits::SPRINT) != 0 && !is_ads && move_z < 0.0;
    let base_speed = if is_sprint { SPRINT_SPEED } else { WALK_SPEED };
    let target_speed = if is_ads {
        base_speed * ADS_SPEED_SCALE
    } else {
        base_speed
    };

    let target_vx = wish.x * target_speed;
    let target_vz = wish.z * target_speed;

    let accel = if player.grounded > 0.5 { 18.0 } else { 6.0 };
    let blend = (accel * clamped_dt).min(1.0);
    player.vel[0] += (target_vx - player.vel[0]) * blend;
    player.vel[2] += (target_vz - player.vel[2]) * blend;

    if (bits & input_bits::JUMP) != 0 && player.grounded > 0.5 {
        player.vel[1] = JUMP_SPEED;
        player.grounded = 0.0;
    }

    // Anti-tunneling: subdivide large steps or fast displacements into <= 4 substeps.
    let speed = Vec3::from_array(player.vel).length();
    let dist_est = speed * clamped_dt;
    let needed = ((dist_est / (PLAYER_RADIUS * 0.45)).ceil() as usize)
        .max((clamped_dt / (1.0 / 60.0)).ceil() as usize)
        .clamp(1, 4);
    let sub_dt = clamped_dt / (needed as f32);

    let mut pos = Vec3::from_array(player.pos);
    let mut vel = Vec3::from_array(player.vel);
    let mut grounded = false;

    for _ in 0..needed {
        vel.y += GRAVITY * sub_dt;
        pos += vel * sub_dt;

        // Resolve horizontal AABB collisions with smooth wall sliding.
        for aabb in aabbs {
            // Skip floor/ceiling boxes below step height or above player head.
            if aabb.max.y <= pos.y + PLAYER_STEP_HEIGHT || aabb.min.y >= pos.y + PLAYER_HEIGHT {
                continue;
            }
            let closest_x = pos.x.clamp(aabb.min.x, aabb.max.x);
            let closest_z = pos.z.clamp(aabb.min.z, aabb.max.z);
            let dx = pos.x - closest_x;
            let dz = pos.z - closest_z;
            let dist_sq = dx * dx + dz * dz;

            if dist_sq < PLAYER_RADIUS * PLAYER_RADIUS {
                if dist_sq > 1e-8 {
                    let dist = dist_sq.sqrt();
                    let push = PLAYER_RADIUS - dist;
                    let nx = dx / dist;
                    let nz = dz / dist;
                    pos.x += nx * push;
                    pos.z += nz * push;
                    let vn = vel.x * nx + vel.z * nz;
                    if vn < 0.0 {
                        vel.x -= vn * nx;
                        vel.z -= vn * nz;
                    }
                } else {
                    // Center is inside box footprint: eject along shallowest axis.
                    let pen_left = (pos.x - aabb.min.x).abs();
                    let pen_right = (aabb.max.x - pos.x).abs();
                    let pen_back = (pos.z - aabb.min.z).abs();
                    let pen_front = (aabb.max.z - pos.z).abs();
                    let min_pen = pen_left.min(pen_right).min(pen_back).min(pen_front);
                    if (min_pen - pen_left).abs() < 1e-5 {
                        pos.x = aabb.min.x - PLAYER_RADIUS;
                        vel.x = vel.x.min(0.0);
                    } else if (min_pen - pen_right).abs() < 1e-5 {
                        pos.x = aabb.max.x + PLAYER_RADIUS;
                        vel.x = vel.x.max(0.0);
                    } else if (min_pen - pen_back).abs() < 1e-5 {
                        pos.z = aabb.min.z - PLAYER_RADIUS;
                        vel.z = vel.z.min(0.0);
                    } else {
                        pos.z = aabb.max.z + PLAYER_RADIUS;
                        vel.z = vel.z.max(0.0);
                    }
                }
            }
        }

        // Resolve vertical floor / platform support (baseline floor at y = 0.0).
        let mut floor_y = 0.0_f32;
        for aabb in aabbs {
            let within_xz = pos.x + PLAYER_RADIUS > aabb.min.x
                && pos.x - PLAYER_RADIUS < aabb.max.x
                && pos.z + PLAYER_RADIUS > aabb.min.z
                && pos.z - PLAYER_RADIUS < aabb.max.z;
            if within_xz && aabb.max.y <= pos.y + PLAYER_STEP_HEIGHT && aabb.max.y > floor_y {
                floor_y = aabb.max.y;
            }
        }

        if pos.y <= floor_y {
            pos.y = floor_y;
            if vel.y < 0.0 {
                vel.y = 0.0;
            }
            grounded = true;
        }

        // Keep player within arena perimeter so they can never wander off the map.
        pos.x = pos.x.clamp(-ARENA_HALF_EXTENT, ARENA_HALF_EXTENT);
        pos.z = pos.z.clamp(-ARENA_HALF_EXTENT, ARENA_HALF_EXTENT);
    }

    player.pos = pos.to_array();
    player.vel = vel.to_array();
    player.grounded = if grounded { 1.0 } else { 0.0 };

    // Update animation state & walk_phase / footstep events.
    let horiz_speed = (vel.x * vel.x + vel.z * vel.z).sqrt();
    if !grounded {
        player.anim_state = AnimState::Jump.as_f32();
    } else if horiz_speed > 0.35 {
        let prev_cycle = (player.walk_phase / std::f32::consts::PI).floor();
        player.walk_phase += horiz_speed * clamped_dt * 1.45;
        let next_cycle = (player.walk_phase / std::f32::consts::PI).floor();
        if next_cycle > prev_cycle {
            player.footstep_event += 1.0;
        }
        player.anim_state = if horiz_speed > WALK_SPEED + 1.0 {
            AnimState::Run.as_f32()
        } else {
            AnimState::Walk.as_f32()
        };
    } else {
        player.anim_state = AnimState::Idle.as_f32();
    }

    // Update wall-clamped TPS spring-arm camera distance.
    player.camera_dist = compute_tps_camera_dist(pos, player.yaw, player.pitch, is_ads, aabbs);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_floor_landing_stops_at_zero() {
        let mut player = PlayerState {
            pos: [0.0, 3.0, 0.0],
            grounded: 0.0,
            ..Default::default()
        };
        for _ in 0..120 {
            step_player_physics(&mut player, 1.0 / 60.0, 0, 0.0, 0.0, &[]);
        }
        assert!((player.pos[1]).abs() < 1e-4, "expected y=0, got {}", player.pos[1]);
        assert_eq!(player.grounded, 1.0);
        assert_eq!(player.vel[1], 0.0);
    }

    #[test]
    fn test_wall_slide_prevents_penetration() {
        let wall = Aabb::new(Vec3::new(-5.0, 0.0, -3.0), Vec3::new(5.0, 4.0, -2.0));
        let mut player = PlayerState {
            pos: [0.0, 0.0, -1.0],
            ..Default::default()
        };
        // Move forward (-Z) and slightly right (+X) into the wall for 1 second.
        let bits = input_bits::FORWARD | input_bits::RIGHT;
        for _ in 0..60 {
            step_player_physics(&mut player, 1.0 / 60.0, bits, 0.0, 0.0, &[wall]);
        }
        assert!(
            player.pos[2] >= wall.max.z + PLAYER_RADIUS - 0.02,
            "player penetrated wall: z={}",
            player.pos[2]
        );
        assert!(
            player.pos[0] > 0.5,
            "player should slide along +X while pressing against wall: x={}",
            player.pos[0]
        );
    }

    #[test]
    fn test_tps_spring_arm_clamps_on_wall() {
        // Wall right behind the player at z = +1.5 (when yaw = 0, camera looks from +Z toward -Z).
        let back_wall = Aabb::new(Vec3::new(-4.0, 0.0, 1.5), Vec3::new(4.0, 4.0, 2.5));
        let dist = compute_tps_camera_dist(Vec3::ZERO, 0.0, 0.0, false, &[back_wall]);
        assert!(
            dist < 1.5 && dist >= TPS_MIN_DIST,
            "expected clamped camera_dist < 1.5, got {dist}"
        );
    }

    #[test]
    fn test_large_dt_anti_tunneling() {
        let thin_wall = Aabb::new(Vec3::new(-5.0, 0.0, -1.4), Vec3::new(5.0, 4.0, -1.0));
        let mut player = PlayerState {
            pos: [0.0, 0.0, -0.4],
            vel: [0.0, 0.0, -8.0],
            ..Default::default()
        };
        // Simulate a massive lag spike (dt = 0.5s, clamped to 0.1s and subdivided).
        step_player_physics(&mut player, 0.5, input_bits::FORWARD | input_bits::SPRINT, 0.0, 0.0, &[thin_wall]);
        assert!(
            player.pos[2] >= thin_wall.max.z + PLAYER_RADIUS - 0.05,
            "player tunneled through thin wall on large dt: z={}",
            player.pos[2]
        );
    }
}

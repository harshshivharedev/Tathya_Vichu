/**
 * Central tunable constants for Aatma Swap (v2.0).
 * Shared by both client and server so physics, timings, and visuals stay in sync.
 */

export const GAME_CONFIG = {
  // Server tick rate
  TICK_RATE: 20,
  TICK_MS: 1000 / 20,

  // Room rules
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 6,
  ROOM_CODE_LENGTH: 4,
  COUNTDOWN_SECONDS: 3,
  RECONNECT_GRACE_MS: 20_000,

  // Logical map dimensions (Purani Haveli)
  MAP_WIDTH: 1400,
  MAP_HEIGHT: 900,

  // Player movement & hitboxes
  SURVIVOR_SPEED: 180, // px/s
  TATYA_SPEED: 208, // px/s (+15.5% faster)
  SURVIVOR_RADIUS: 18, // px
  TATYA_RADIUS: 13, // px

  // Vision & Torch
  SURVIVOR_VISION_RADIUS: 75,
  TATYA_VISION_RADIUS: 145,
  TORCH_RANGE: 240,
  TORCH_ANGLE_DEG: 52,
  TORCH_DRAIN_SECONDS: 4.0,
  TORCH_FORGIVENESS_DEG: 6,
  TORCH_FORGIVENESS_PX: 8,
  DUMMY_FLASH_PENALTY: 0.2, // 20% battery waste on hitting a dummy doll

  // Stun & Anti-chain-stun
  STUN_DURATION_SEC: 1.4,
  STUN_DURATION_PHASE3_SEC: 1.0,
  STUN_IMMUNITY_SEC: 4.5,

  // Doll Mode
  DOLL_MODE_IDLE_SEC: 1.0,

  // Keys & Sandook
  KEY_PICKUP_HOLD_SEC: 1.6,
  KEY_INTERACT_RANGE: 52,
  KEY_SPARKLE_INTERVAL_SEC: 2.5,
  SANDOOK_SEAL_HOLD_SEC: 2.2,
  SANDOOK_INTERACT_RANGE: 64,
  KEY_PICKUP_POINTS: 200,
  KAVACH_KNOCKBACK_STUN_SEC: 1.5,

  // Tethered Chant & Aatma Swap
  CHANT_HOLD_SEC: 1.2,
  CHANT_RANGE: 64,
  CHANT_TARGET_SLOW_MULT: 0.7, // 30% slow while tethered
  CHANT_DECAY_RATE: 0.6, // decays instead of instant 0 reset
  SWAP_IMMUNITY_SEC: 3.0,
  SWAP_SPEED_BOOST_MULT: 1.2,
  NEW_TATYA_ROAR_SEC: 1.0,

  // Cursed Escalation thresholds (seconds elapsed)
  ESCALATION_PHASE2_AT_SEC: 45,
  ESCALATION_PHASE3_LAST_SEC: 30,
  PHASE2_SPEED_MULT: 1.06,
  PHASE2_VISION_MULT: 1.2,
  PHASE2_PULSE_INTERVAL_SEC: 12,
  PHASE3_SPEED_MULT: 1.12,
} as const;

export interface ScalingRules {
  matchDurationSec: number;
  keysNeeded: number;
  torchRechargeSec: number;
  dummyDolls: number;
}

/**
 * Dynamic player-count scaling so 2-player duels feel fast
 * and 3-6 player matches feel chaotic and balanced.
 */
export function getScalingForPlayers(playerCount: number): ScalingRules {
  if (playerCount <= 2) {
    return {
      matchDurationSec: 105,
      keysNeeded: 2,
      torchRechargeSec: 6.0,
      dummyDolls: 5,
    };
  }
  if (playerCount <= 4) {
    return {
      matchDurationSec: 150,
      keysNeeded: 3,
      torchRechargeSec: 5.0,
      dummyDolls: 7,
    };
  }
  return {
    matchDurationSec: 165,
    keysNeeded: 3,
    torchRechargeSec: 4.5,
    dummyDolls: 9,
  };
}

export const PLAYER_COLORS = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fbbf24', // amber
  '#f472b6', // pink
  '#fb923c', // orange
] as const;

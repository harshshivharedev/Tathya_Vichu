import { GAME_CONFIG } from './constants.js';
import type { Rect, Vec2 } from './types.js';

export interface RoomLabel {
  name: string;
  x: number;
  y: number;
  rect: Rect;
}

export interface KeySpawnSpot {
  id: string;
  room: string;
  x: number;
  y: number;
}

const W = GAME_CONFIG.MAP_WIDTH; // 1400
const H = GAME_CONFIG.MAP_HEIGHT; // 900
const T = 20; // wall thickness

/**
 * Outer perimeter + interior room walls.
 * These BLOCK movement AND BLOCK flashlight/line-of-sight.
 * All doorways are >= 110px wide so chasing & looping feels smooth.
 */
export const HAVELI_WALLS: Rect[] = [
  // Outer perimeter
  { x: 0, y: 0, w: W, h: T },
  { x: 0, y: H - T, w: W, h: T },
  { x: 0, y: 0, w: T, h: H },
  { x: W - T, y: 0, w: T, h: H },

  // Bedroom (Top-Left: 20..440, 20..360)
  // Right wall with doorway y: 150..265
  { x: 440, y: T, w: T, h: 130 },
  { x: 440, y: 265, w: T, h: 115 },
  // Bottom wall with doorway x: 185..300
  { x: T, y: 360, w: 165, h: T },
  { x: 300, y: 360, w: 140, h: T },

  // Study (Top-Right: 940..1380, 20..360)
  // Left wall with doorway y: 150..265
  { x: 940, y: T, w: T, h: 130 },
  { x: 940, y: 265, w: T, h: 115 },
  // Bottom wall with doorway x: 1100..1215
  { x: 960, y: 360, w: 140, h: T },
  { x: 1215, y: 360, w: 165, h: T },

  // Kitchen (Bottom-Left: 20..440, 520..880)
  // Top wall with doorway x: 185..300
  { x: T, y: 520, w: 165, h: T },
  { x: 300, y: 520, w: 140, h: T },
  // Right wall with doorway y: 635..750
  { x: 440, y: 520, w: T, h: 115 },
  { x: 440, y: 750, w: T, h: 130 },

  // Store Room (Bottom-Right: 940..1380, 520..880)
  // Top wall with doorway x: 1100..1215
  { x: 960, y: 520, w: 140, h: T },
  { x: 1215, y: 520, w: 165, h: T },
  // Left wall with doorway y: 635..750
  { x: 940, y: 520, w: T, h: 115 },
  { x: 940, y: 750, w: T, h: 130 },

  // Hall decorative pillars (breaks long flashlight sightlines for suspense)
  { x: 560, y: 260, w: 36, h: 36 },
  { x: 804, y: 260, w: 36, h: 36 },
  { x: 560, y: 604, w: 36, h: 36 },
  { x: 804, y: 604, w: 36, h: 36 },
];

/**
 * Low furniture obstacles.
 * These BLOCK movement (used for chasing/looping), while light shines over them.
 */
export const HAVELI_FURNITURE: Rect[] = [
  // Main Hall sofa islands around Sandook
  { x: 560, y: 420, w: 42, h: 80 },
  { x: 798, y: 420, w: 42, h: 80 },
  { x: 645, y: 315, w: 110, h: 32 },
  { x: 645, y: 553, w: 110, h: 32 },

  // Bedroom: bed + almari
  { x: 80, y: 80, w: 120, h: 80 },
  { x: 340, y: 40, w: 80, h: 38 },

  // Study: table + bookshelf
  { x: 1100, y: 125, w: 135, h: 72 },
  { x: 1310, y: 60, w: 42, h: 140 },

  // Kitchen: counter island
  { x: 150, y: 650, w: 150, h: 66 },
  { x: 40, y: 785, w: 120, h: 46 },

  // Store room: wooden crates
  { x: 1110, y: 640, w: 84, h: 70 },
  { x: 1245, y: 735, w: 85, h: 85 },
];

export const SANDOOK_POS: Vec2 = { x: W / 2, y: H / 2 };
export const SANDOOK_RECT: Rect = { x: W / 2 - 34, y: H / 2 - 24, w: 68, h: 48 };

/**
 * All movement colliders combined.
 */
export const HAVELI_COLLIDERS: Rect[] = [
  ...HAVELI_WALLS,
  ...HAVELI_FURNITURE,
  SANDOOK_RECT,
];

export const HAVELI_ROOMS: RoomLabel[] = [
  { name: 'BEDROOM', x: 230, y: 270, rect: { x: T, y: T, w: 420, h: 340 } },
  { name: 'STUDY', x: 1170, y: 270, rect: { x: 960, y: T, w: 420, h: 340 } },
  { name: 'KITCHEN', x: 230, y: 790, rect: { x: T, y: 540, w: 420, h: 340 } },
  { name: 'STORE', x: 1170, y: 790, rect: { x: 960, y: 540, w: 420, h: 340 } },
  { name: 'HALL', x: 700, y: 145, rect: { x: 460, y: T, w: 480, h: H - T * 2 } },
];

/**
 * 16 key spawn locations spread across rooms (Phase 4 picks 2 or 3 from distinct rooms).
 */
export const KEY_SPAWN_SPOTS: KeySpawnSpot[] = [
  { id: 'bed-1', room: 'bedroom', x: 95, y: 215 },
  { id: 'bed-2', room: 'bedroom', x: 275, y: 95 },
  { id: 'bed-3', room: 'bedroom', x: 385, y: 315 },

  { id: 'study-1', room: 'study', x: 1020, y: 95 },
  { id: 'study-2', room: 'study', x: 1265, y: 280 },
  { id: 'study-3', room: 'study', x: 1030, y: 310 },

  { id: 'kit-1', room: 'kitchen', x: 85, y: 605 },
  { id: 'kit-2', room: 'kitchen', x: 365, y: 610 },
  { id: 'kit-3', room: 'kitchen', x: 360, y: 810 },

  { id: 'store-1', room: 'store', x: 1035, y: 600 },
  { id: 'store-2', room: 'store', x: 1300, y: 595 },
  { id: 'store-3', room: 'store', x: 1040, y: 815 },

  { id: 'hall-1', room: 'hall', x: 525, y: 110 },
  { id: 'hall-2', room: 'hall', x: 875, y: 110 },
  { id: 'hall-3', room: 'hall', x: 525, y: 790 },
  { id: 'hall-4', room: 'hall', x: 875, y: 790 },
];

/**
 * 9 static dummy doll spots (used in Phase 4 to make Tatya's Doll Mode deadly).
 */
export const DUMMY_DOLL_SPOTS: Vec2[] = [
  { x: 65, y: 315 },
  { x: 395, y: 115 },
  { x: 1005, y: 225 },
  { x: 1290, y: 315 },
  { x: 80, y: 735 },
  { x: 395, y: 830 },
  { x: 1320, y: 675 },
  { x: 700, y: 85 },
  { x: 700, y: 815 },
];

export const HAVELI_SURVIVOR_SPAWNS: Vec2[] = [
  { x: 245, y: 250 }, // Bedroom
  { x: 1155, y: 280 }, // Study
  { x: 225, y: 595 }, // Kitchen
  { x: 1155, y: 575 }, // Store
  { x: 700, y: 185 }, // North Hall
];

export const HAVELI_TATYA_SPAWN: Vec2 = { x: 700, y: 730 }; // South Hall (far from most spawns)

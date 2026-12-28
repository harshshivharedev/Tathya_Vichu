import { GAME_CONFIG } from '../../shared/constants.js';
import type { PlayerInput } from '../../shared/types.js';

const ROOM_CODE_REGEX = new RegExp(`^[A-Z0-9]{${GAME_CONFIG.ROOM_CODE_LENGTH}}$`);

/**
 * Strip control characters and angle brackets, collapse whitespace, and cap length.
 */
export function sanitizePlayerName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;

  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);

  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Normalize and validate a 4-character alphanumeric room code.
 */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(code) ? code : null;
}

/**
 * Validate and sanitize raw client movement/action input.
 * Rejects NaN/Infinity and clamps vector magnitude to 1 to prevent diagonal speed hacks.
 */
export function sanitizePlayerInput(raw: unknown): PlayerInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawDx = Number(obj.dx);
  const rawDy = Number(obj.dy);
  const rawAim = Number(obj.aimAngle);

  if (!Number.isFinite(rawDx) || !Number.isFinite(rawDy) || !Number.isFinite(rawAim)) {
    return null;
  }

  let dx = Math.max(-1, Math.min(1, rawDx));
  let dy = Math.max(-1, Math.min(1, rawDy));

  const mag = Math.hypot(dx, dy);
  if (mag > 1) {
    dx /= mag;
    dy /= mag;
  }

  // Wrap aim angle cleanly into [-PI, PI]
  const aimAngle = Math.atan2(Math.sin(rawAim), Math.cos(rawAim));

  return {
    dx,
    dy,
    aimAngle,
    torchOn: Boolean(obj.torchOn),
    actionHeld: Boolean(obj.actionHeld),
  };
}

/**
 * Simple sliding-window rate limiter per socket to stop event spam.
 */
export class SocketRateLimiter {
  private timestamps = new Map<string, number[]>();

  allow(socketId: string, maxEvents: number, windowMs: number): boolean {
    const now = Date.now();
    const cutoff = now - windowMs;
    const history = this.timestamps.get(socketId) ?? [];
    const recent = history.filter((t) => t > cutoff);

    if (recent.length >= maxEvents) {
      this.timestamps.set(socketId, recent);
      return false;
    }

    recent.push(now);
    this.timestamps.set(socketId, recent);
    return true;
  }

  clear(socketId: string): void {
    this.timestamps.delete(socketId);
  }
}

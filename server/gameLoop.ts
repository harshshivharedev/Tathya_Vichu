import crypto from 'node:crypto';
import { GAME_CONFIG, type ScalingRules } from '../shared/constants.js';
import {
  hasLineOfSight,
  rectsToSegments,
  resolvePlayerCollisions,
} from '../shared/geometry.js';
import {
  DUMMY_DOLL_SPOTS,
  HAVELI_COLLIDERS,
  HAVELI_WALLS,
  KEY_SPAWN_SPOTS,
  SANDOOK_POS,
} from '../shared/map.js';
import type {
  EscalationPhase,
  GameEventPayload,
  GameSnapshot,
  MatchEndPayload,
  PlayerInput,
  PlayerMatchStats,
  PlayerSnapshot,
  Role,
  Vec2,
} from '../shared/types.js';

const WALL_SEGMENTS = rectsToSegments(HAVELI_WALLS);

export interface ActivePlayerState {
  id: string;
  name: string;
  color: string;
  role: Role;
  x: number;
  y: number;
  aimAngle: number;
  torchOn: boolean;
  battery: number;
  isDollMode: boolean;
  idleTimer: number;
  stunTimer: number;
  stunImmunityTimer: number;
  swapImmunityTimer: number;
  hasKavach: boolean;
  connected: boolean;
  isBot?: boolean;
  botLastX?: number;
  botLastY?: number;
  botStuckTimer?: number;
  botStrafeDir?: number;
  botStrafeTimer?: number;
  botPatrolTarget?: Vec2;
  botPatrolTimer?: number;
  input: PlayerInput;
  // Match stats
  keysPicked: number;
  kavachBlocks: number;
  stunsLanded: number;
  swapsPerformed: number;
  timeAsSurvivorSec: number;
  score: number;
}

interface ActiveKeyState {
  id: string;
  x: number;
  y: number;
  picked: boolean;
  progress: number;
}

interface DummyDollState {
  x: number;
  y: number;
  hitCooldown: number;
}

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Authoritative 20 Hz simulation loop implementing Aatma Swap v2.0 mechanics:
 * - Dynamic scaling, distinct-room keys, Raksha Kavach
 * - Sandook sealing escape win
 * - Static Dummy Dolls + Tatya Doll Mode
 * - Wall-checked Torch stun, battery drain/recharge, anti-chain-stun immunity
 * - Tethered 1.3s Chant with target slow + slow decay + Aatma Swap safety
 * - 3-phase Cursed Escalation (with periodic Phase 2 direction pulse)
 */
export class RoomGameLoop {
  private interval: ReturnType<typeof setInterval> | null = null;
  private tickCount = 0;
  private lastTimeMs = 0;
  private elapsedSec = 0;
  private timeRemainingSec: number;
  private escalationPhase: EscalationPhase = 1;
  private phase2PulseCooldown = GAME_CONFIG.PHASE2_PULSE_INTERVAL_SEC;

  private players: Map<string, ActivePlayerState>;
  private keys: ActiveKeyState[] = [];
  private dummyDolls: DummyDollState[] = [];
  private keysFound = 0;
  private sandookProgress = 0;
  private chantProgress = 0;
  private chantTargetId: string | null = null;
  private ended = false;

  constructor(
    public readonly roomCode: string,
    private scaling: ScalingRules,
    initialPlayers: ActivePlayerState[],
    private onSnapshot: (snapshot: GameSnapshot) => void,
    private onEvent: (event: GameEventPayload, targetSocketPlayerId?: string) => void,
    private onMatchEnd: (result: MatchEndPayload) => void
  ) {
    this.timeRemainingSec = scaling.matchDurationSec;
    this.players = new Map(initialPlayers.map((p) => [p.id, p]));
    this.spawnKeys();
    this.spawnDummyDolls();
  }

  private spawnKeys(): void {
    const byRoom = new Map<string, typeof KEY_SPAWN_SPOTS>();
    for (const spot of KEY_SPAWN_SPOTS) {
      const list = byRoom.get(spot.room) ?? [];
      list.push(spot);
      byRoom.set(spot.room, list);
    }

    const pickedRooms = shuffle(Array.from(byRoom.keys())).slice(0, this.scaling.keysNeeded);
    this.keys = pickedRooms.map((room) => {
      const spots = byRoom.get(room)!;
      const chosen = spots[crypto.randomInt(spots.length)];
      return {
        id: chosen.id,
        x: chosen.x,
        y: chosen.y,
        picked: false,
        progress: 0,
      };
    });
  }

  private spawnDummyDolls(): void {
    const chosen = shuffle(DUMMY_DOLL_SPOTS).slice(0, this.scaling.dummyDolls);
    this.dummyDolls = chosen.map((pos) => ({
      x: pos.x,
      y: pos.y,
      hitCooldown: 0,
    }));
  }

  start(): void {
    if (this.interval || this.ended) return;
    this.lastTimeMs = Date.now();
    this.emitSnapshot();

    this.interval = setInterval(() => {
      this.step();
    }, GAME_CONFIG.TICK_MS);
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  setPlayerInput(playerId: string, input: PlayerInput): void {
    const player = this.players.get(playerId);
    if (!player) return;
    player.input = input;
  }

  setPlayerConnected(playerId: string, connected: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;
    player.connected = connected;
    if (!connected) {
      player.input = { dx: 0, dy: 0, aimAngle: player.aimAngle, torchOn: false, actionHeld: false };
    }
  }

  /**
   * Handle permanent removal after grace period expires.
   * Ensures a disconnected Tatya hands the curse to an active Survivor,
   * and aborts safely if fewer than 2 players remain.
   */
  removePlayer(playerId: string): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    const wasTatya = player.role === 'tatya';
    this.players.delete(playerId);

    const remaining = Array.from(this.players.values()).filter((p) => p.connected);
    if (remaining.length < GAME_CONFIG.MIN_PLAYERS) {
      this.stop();
      this.ended = true;
      return true; // caller should abort to lobby
    }

    if (wasTatya) {
      const nextTatya = remaining[crypto.randomInt(remaining.length)];
      nextTatya.role = 'tatya';
      nextTatya.torchOn = false;
      nextTatya.isDollMode = false;
      nextTatya.idleTimer = 0;
      nextTatya.stunTimer = GAME_CONFIG.NEW_TATYA_ROAR_SEC;
      this.chantProgress = 0;
      this.chantTargetId = null;
      this.onEvent({
        type: 'toast',
        message: `${nextTatya.name} is now the new Tatya!`,
      });
    }

    return false;
  }

  private getTatya(): ActivePlayerState | undefined {
    for (const p of this.players.values()) {
      if (p.role === 'tatya') return p;
    }
    return undefined;
  }

  private step(): void {
    if (this.ended) return;

    const now = Date.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.tickCount += 1;
    this.elapsedSec += dt;
    this.timeRemainingSec = Math.max(0, this.timeRemainingSec - dt);

    // 1. Update Cursed Escalation Phase
    this.updateEscalation(dt);

    // 2. Tick timers & dummy cooldowns
    for (const d of this.dummyDolls) {
      if (d.hitCooldown > 0) d.hitCooldown = Math.max(0, d.hitCooldown - dt);
    }

    for (const p of this.players.values()) {
      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
      if (p.stunImmunityTimer > 0) p.stunImmunityTimer = Math.max(0, p.stunImmunityTimer - dt);
      if (p.swapImmunityTimer > 0) p.swapImmunityTimer = Math.max(0, p.swapImmunityTimer - dt);
      if (p.role === 'survivor') {
        p.timeAsSurvivorSec += dt;
      }
    }

    // 3. AI Bot steering + Movement + Doll Mode + Battery
    this.updateBots(dt);
    this.updateMovementAndBattery(dt);

    // 4. Torch Stun & Dummy Doll Hits
    this.updateTorchHits();

    // 5. Tethered Chant & Aatma Swap
    this.updateChantAndSwap(dt);

    // 6. Keys & Sandook Escape Win
    this.updateKeys(dt);
    this.updateSandook(dt);

    if (this.ended) return;

    this.emitSnapshot();

    // 7. Timeout (Hot-Potato end)
    if (this.timeRemainingSec <= 0) {
      this.finishMatch('timeout');
    }
  }

  private updateEscalation(dt: number): void {
    const prev = this.escalationPhase;
    if (this.timeRemainingSec <= GAME_CONFIG.ESCALATION_PHASE3_LAST_SEC) {
      this.escalationPhase = 3;
    } else if (this.elapsedSec >= GAME_CONFIG.ESCALATION_PHASE2_AT_SEC) {
      this.escalationPhase = 2;
    } else {
      this.escalationPhase = 1;
    }

    if (this.escalationPhase !== prev) {
      this.onEvent({ type: 'escalation', phase: this.escalationPhase });
    }

    // Periodic direction pulse for Tatya in Phase 2+
    if (this.escalationPhase >= 2) {
      this.phase2PulseCooldown -= dt;
      if (this.phase2PulseCooldown <= 0) {
        this.phase2PulseCooldown = GAME_CONFIG.PHASE2_PULSE_INTERVAL_SEC;
        const tatya = this.getTatya();
        if (tatya) {
          let nearest: ActivePlayerState | null = null;
          let nearestDist = Infinity;
          for (const p of this.players.values()) {
            if (p.role === 'survivor' && p.connected) {
              const dist = Math.hypot(p.x - tatya.x, p.y - tatya.y);
              if (dist < nearestDist) {
                nearestDist = dist;
                nearest = p;
              }
            }
          }
          if (nearest) {
            const angle = Math.atan2(nearest.y - tatya.y, nearest.x - tatya.x);
            this.onEvent({ type: 'phase2_pulse', angle }, tatya.id);
          }
        }
      }
    }
  }

  private updateBots(dt: number): void {
    for (const bot of this.players.values()) {
      if (!bot.isBot || !bot.connected) continue;

      // Track stuck state so bot smoothly slides around walls/furniture
      const moved = Math.hypot(bot.x - (bot.botLastX ?? bot.x), bot.y - (bot.botLastY ?? bot.y));
      bot.botLastX = bot.x;
      bot.botLastY = bot.y;

      if ((bot.botStrafeTimer ?? 0) > 0) {
        bot.botStrafeTimer = Math.max(0, (bot.botStrafeTimer ?? 0) - dt);
      }

      if (bot.stunTimer <= 0 && moved < 20 * dt) {
        bot.botStuckTimer = (bot.botStuckTimer ?? 0) + dt;
        if (bot.botStuckTimer > 0.35) {
          bot.botStrafeDir = Math.random() < 0.5 ? 1 : -1;
          bot.botStrafeTimer = 0.7;
          bot.botStuckTimer = 0;
        }
      } else {
        bot.botStuckTimer = 0;
      }

      let targetX = SANDOOK_POS.x;
      let targetY = SANDOOK_POS.y;
      let aimAngle = bot.aimAngle;
      let torchOn = false;
      let actionHeld = false;
      let speedMult = 1;

      if (bot.role === 'tatya') {
        // Only chase when the human is reasonably close (no omniscient wallhack!)
        let prey: ActivePlayerState | null = null;
        let bestDist = Infinity;
        for (const p of this.players.values()) {
          if (p.role === 'survivor' && p.connected && p.swapImmunityTimer <= 0) {
            const d = Math.hypot(p.x - bot.x, p.y - bot.y);
            if (d < bestDist) {
              bestDist = d;
              prey = p;
            }
          }
        }

        if (prey && bestDist <= 340) {
          targetX = prey.x;
          targetY = prey.y;
          aimAngle = Math.atan2(prey.y - bot.y, prey.x - bot.x);
          if (bestDist <= GAME_CONFIG.CHANT_RANGE - 4) {
            actionHeld = true;
          }
          // Fair pace so human can juke, loop, and flash torch
          speedMult = bestDist > 160 ? 0.72 : 0.65;
        } else {
          // Patrol random rooms when far away so player can explore safely
          bot.botPatrolTimer = (bot.botPatrolTimer ?? 0) - dt;
          let pt = bot.botPatrolTarget;
          if (!pt || bot.botPatrolTimer <= 0 || Math.hypot(bot.x - pt.x, bot.y - pt.y) < 48) {
            const spot = KEY_SPAWN_SPOTS[crypto.randomInt(KEY_SPAWN_SPOTS.length)];
            pt = { x: spot.x, y: spot.y };
            bot.botPatrolTarget = pt;
            bot.botPatrolTimer = 6;
          }
          targetX = pt.x;
          targetY = pt.y;
          aimAngle = Math.atan2(targetY - bot.y, targetX - bot.x);
          speedMult = 0.6;
        }
      } else {
        // Survivor bot: flee at fair catchable speed (no aimbot torch spam!)
        const tatya = this.getTatya();
        const distToTatya = tatya ? Math.hypot(bot.x - tatya.x, bot.y - tatya.y) : Infinity;

        if (tatya && distToTatya < 220) {
          const fleeAngle = Math.atan2(bot.y - tatya.y, bot.x - tatya.x);
          targetX = bot.x + Math.cos(fleeAngle) * 180;
          targetY = bot.y + Math.sin(fleeAngle) * 180;
          // Only flash occasionally with slight wobble, not instant aimbot
          const wobble = Math.sin(this.elapsedSec * 4) * 0.4;
          aimAngle = Math.atan2(tatya.y - bot.y, tatya.x - bot.x) + wobble;
          torchOn =
            bot.battery > 0.35 &&
            distToTatya < 165 &&
            Math.floor(this.elapsedSec) % 4 === 0;
          // Catchable speed so human Tatya can reliably complete the chant!
          speedMult = this.chantTargetId === bot.id ? 0.5 : 0.65;
        } else {
          const unpicked = this.keys.find((k) => !k.picked);
          if (unpicked) {
            targetX = unpicked.x;
            targetY = unpicked.y;
            if (Math.hypot(bot.x - unpicked.x, bot.y - unpicked.y) <= GAME_CONFIG.KEY_INTERACT_RANGE - 6) {
              actionHeld = true;
            }
          } else {
            targetX = SANDOOK_POS.x;
            targetY = SANDOOK_POS.y;
            if (Math.hypot(bot.x - SANDOOK_POS.x, bot.y - SANDOOK_POS.y) <= GAME_CONFIG.SANDOOK_INTERACT_RANGE - 6) {
              actionHeld = true;
            }
          }
          aimAngle = Math.atan2(targetY - bot.y, targetX - bot.x);
          speedMult = 0.6;
        }
      }

      let dx = targetX - bot.x;
      let dy = targetY - bot.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 6 && !(actionHeld && bot.role === 'survivor')) {
        dx = (dx / dist) * speedMult;
        dy = (dy / dist) * speedMult;
        if ((bot.botStrafeTimer ?? 0) > 0) {
          const s = bot.botStrafeDir ?? 1;
          const px = -dy * s;
          const py = dx * s;
          dx = (dx * 0.35 + px * 0.85) * speedMult;
          dy = (dy * 0.35 + py * 0.85) * speedMult;
        }
      } else {
        dx = 0;
        dy = 0;
      }

      bot.input = { dx, dy, aimAngle, torchOn, actionHeld };
    }
  }

  private updateMovementAndBattery(dt: number): void {
    for (const p of this.players.values()) {
      const isTatya = p.role === 'tatya';
      let speed = isTatya ? GAME_CONFIG.TATYA_SPEED : GAME_CONFIG.SURVIVOR_SPEED;

      if (isTatya) {
        if (this.escalationPhase === 2) speed *= GAME_CONFIG.PHASE2_SPEED_MULT;
        else if (this.escalationPhase === 3) speed *= GAME_CONFIG.PHASE3_SPEED_MULT;
      } else {
        // Post-swap getaway boost
        if (p.swapImmunityTimer > 0) speed *= GAME_CONFIG.SWAP_SPEED_BOOST_MULT;
        // Tethered chant slow (25% slower)
        if (this.chantTargetId === p.id && this.chantProgress > 0) {
          speed *= GAME_CONFIG.CHANT_TARGET_SLOW_MULT;
        }
      }

      const radius = isTatya ? GAME_CONFIG.TATYA_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS;
      const moving = Math.hypot(p.input.dx, p.input.dy) > 0.05;

      if (p.connected && p.stunTimer <= 0) {
        const nextX = p.x + p.input.dx * speed * dt;
        const nextY = p.y + p.input.dy * speed * dt;
        const resolved = resolvePlayerCollisions(nextX, nextY, radius, HAVELI_COLLIDERS);
        p.x = resolved.x;
        p.y = resolved.y;
        p.aimAngle = p.input.aimAngle;
      }

      // Doll Mode auto-trigger for Tatya when standing completely still for 1.0s
      if (isTatya) {
        p.torchOn = false;
        if (!moving && !p.input.actionHeld && p.stunTimer <= 0 && p.connected) {
          p.idleTimer += dt;
          if (p.idleTimer >= GAME_CONFIG.DOLL_MODE_IDLE_SEC) {
            p.isDollMode = true;
          }
        } else {
          p.idleTimer = 0;
          p.isDollMode = false;
        }
      } else {
        p.isDollMode = false;
        // Torch battery drain / recharge
        const wantsTorch = p.connected && p.stunTimer <= 0 && p.input.torchOn && p.battery > 0;
        if (wantsTorch) {
          p.torchOn = true;
          p.battery = Math.max(0, p.battery - dt / GAME_CONFIG.TORCH_DRAIN_SECONDS);
          if (p.battery === 0) p.torchOn = false;
        } else {
          p.torchOn = false;
          p.battery = Math.min(1, p.battery + dt / this.scaling.torchRechargeSec);
        }
      }
    }
  }

  private updateTorchHits(): void {
    const tatya = this.getTatya();
    const maxDist = GAME_CONFIG.TORCH_RANGE + GAME_CONFIG.TORCH_FORGIVENESS_PX;
    const halfConeRad =
      ((GAME_CONFIG.TORCH_ANGLE_DEG / 2 + GAME_CONFIG.TORCH_FORGIVENESS_DEG) * Math.PI) / 180;

    for (const s of this.players.values()) {
      if (s.role !== 'survivor' || !s.torchOn || !s.connected) continue;

      // Check Tatya stun (balanced duration + generous post-stun immunity)
      if (tatya && tatya.stunTimer <= 0 && tatya.stunImmunityTimer <= 0) {
        const dist = Math.hypot(tatya.x - s.x, tatya.y - s.y);
        if (dist <= maxDist) {
          const angleToTarget = Math.atan2(tatya.y - s.y, tatya.x - s.x);
          if (angleDiff(s.aimAngle, angleToTarget) <= halfConeRad) {
            if (hasLineOfSight(s, tatya, WALL_SEGMENTS)) {
              const stunDur =
                this.escalationPhase === 3
                  ? GAME_CONFIG.STUN_DURATION_PHASE3_SEC
                  : GAME_CONFIG.STUN_DURATION_SEC;
              tatya.stunTimer = stunDur;
              tatya.stunImmunityTimer = stunDur + GAME_CONFIG.STUN_IMMUNITY_SEC;
              tatya.isDollMode = false;
              tatya.idleTimer = 0;

              // Interrupt active chant
              this.chantTargetId = null;

              s.stunsLanded += 1;
              s.score += 100;
              this.onEvent({ type: 'stun', byId: s.id, targetId: tatya.id });
            }
          }
        }
      }

      // Check Dummy Dolls (battery waste mind-game)
      for (const doll of this.dummyDolls) {
        if (doll.hitCooldown > 0) continue;
        const dist = Math.hypot(doll.x - s.x, doll.y - s.y);
        if (dist <= maxDist) {
          const angleToDoll = Math.atan2(doll.y - s.y, doll.x - s.x);
          if (angleDiff(s.aimAngle, angleToDoll) <= halfConeRad) {
            if (hasLineOfSight(s, doll, WALL_SEGMENTS)) {
              doll.hitCooldown = 1.6;
              s.battery = Math.max(0, s.battery - GAME_CONFIG.DUMMY_FLASH_PENALTY);
              if (s.battery === 0) s.torchOn = false;
              this.onEvent({ type: 'dummy_hit', byId: s.id, x: doll.x, y: doll.y });
            }
          }
        }
      }
    }
  }

  private updateChantAndSwap(dt: number): void {
    const tatya = this.getTatya();
    if (!tatya || !tatya.connected || tatya.stunTimer > 0 || !tatya.input.actionHeld) {
      this.chantProgress = Math.max(0, this.chantProgress - GAME_CONFIG.CHANT_DECAY_RATE * dt);
      if (this.chantProgress === 0) this.chantTargetId = null;
      return;
    }

    // Find eligible survivor inside chant range
    let target: ActivePlayerState | null = null;
    let bestDist: number = GAME_CONFIG.CHANT_RANGE;
    for (const p of this.players.values()) {
      if (p.role !== 'survivor' || !p.connected || p.swapImmunityTimer > 0) continue;
      const d = Math.hypot(p.x - tatya.x, p.y - tatya.y);
      if (d <= bestDist && hasLineOfSight(tatya, p, WALL_SEGMENTS)) {
        bestDist = d;
        target = p;
      }
    }

    if (!target) {
      this.chantProgress = Math.max(0, this.chantProgress - GAME_CONFIG.CHANT_DECAY_RATE * dt);
      if (this.chantProgress === 0) this.chantTargetId = null;
      return;
    }

    // Switching targets resets progress cleanly
    if (this.chantTargetId && this.chantTargetId !== target.id) {
      this.chantProgress = 0;
    }
    this.chantTargetId = target.id;
    tatya.isDollMode = false;
    tatya.idleTimer = 0;
    this.chantProgress = Math.min(1, this.chantProgress + dt / GAME_CONFIG.CHANT_HOLD_SEC);

    if (this.chantProgress >= 1) {
      this.chantProgress = 0;
      this.chantTargetId = null;

      // Raksha Kavach block!
      if (target.hasKavach) {
        target.hasKavach = false;
        target.kavachBlocks += 1;
        target.score += 150;
        tatya.stunTimer = GAME_CONFIG.KAVACH_KNOCKBACK_STUN_SEC;
        tatya.stunImmunityTimer = GAME_CONFIG.KAVACH_KNOCKBACK_STUN_SEC + 1.0;
        this.onEvent({ type: 'kavach_break', targetId: target.id, tatyaId: tatya.id });
        return;
      }

      // Perform Aatma Swap!
      const oldTatya = tatya;
      oldTatya.role = 'survivor';
      oldTatya.swapImmunityTimer = GAME_CONFIG.SWAP_IMMUNITY_SEC;
      oldTatya.swapsPerformed += 1;
      oldTatya.score += 150;
      oldTatya.isDollMode = false;
      oldTatya.idleTimer = 0;

      target.role = 'tatya';
      target.torchOn = false;
      target.stunTimer = GAME_CONFIG.NEW_TATYA_ROAR_SEC;
      target.stunImmunityTimer = GAME_CONFIG.NEW_TATYA_ROAR_SEC + 1.5;
      target.idleTimer = 0;
      target.isDollMode = false;

      this.onEvent({
        type: 'swap',
        oldTatyaId: oldTatya.id,
        newTatyaId: target.id,
        newTatyaName: target.name,
      });
    }
  }

  private updateKeys(dt: number): void {
    for (const key of this.keys) {
      if (key.picked) continue;

      let picker: ActivePlayerState | null = null;
      for (const p of this.players.values()) {
        if (p.role !== 'survivor' || !p.connected || !p.input.actionHeld || p.stunTimer > 0) continue;
        if (Math.hypot(p.x - key.x, p.y - key.y) <= GAME_CONFIG.KEY_INTERACT_RANGE) {
          picker = p;
          break;
        }
      }

      if (picker) {
        key.progress = Math.min(1, key.progress + dt / GAME_CONFIG.KEY_PICKUP_HOLD_SEC);
        if (key.progress >= 1) {
          key.picked = true;
          this.keysFound += 1;
          picker.keysPicked += 1;
          picker.hasKavach = true; // Personal reward: 1x Swap Shield!
          picker.score += GAME_CONFIG.KEY_PICKUP_POINTS;
          this.onEvent({
            type: 'key_picked',
            playerId: picker.id,
            playerName: picker.name,
            keysFound: this.keysFound,
            keysNeeded: this.scaling.keysNeeded,
          });
        }
      } else {
        key.progress = Math.max(0, key.progress - dt * 0.45);
      }
    }
  }

  private updateSandook(dt: number): void {
    if (this.keysFound < this.scaling.keysNeeded) {
      this.sandookProgress = 0;
      return;
    }

    let sealer: ActivePlayerState | null = null;
    for (const p of this.players.values()) {
      if (p.role !== 'survivor' || !p.connected || !p.input.actionHeld || p.stunTimer > 0) continue;
      if (Math.hypot(p.x - SANDOOK_POS.x, p.y - SANDOOK_POS.y) <= GAME_CONFIG.SANDOOK_INTERACT_RANGE) {
        sealer = p;
        break;
      }
    }

    if (sealer) {
      this.sandookProgress = Math.min(1, this.sandookProgress + dt / GAME_CONFIG.SANDOOK_SEAL_HOLD_SEC);
      if (this.sandookProgress >= 1) {
        sealer.score += 250;
        this.finishMatch('sandook_sealed');
      }
    } else {
      this.sandookProgress = Math.max(0, this.sandookProgress - dt * 0.35);
    }
  }

  private finishMatch(reason: MatchEndPayload['reason']): void {
    if (this.ended) return;
    this.ended = true;
    this.stop();

    const tatya = this.getTatya();
    const loserId = tatya?.id ?? null;
    const loserName = tatya?.name ?? null;

    const stats: PlayerMatchStats[] = Array.from(this.players.values())
      .map((p) => {
        const won = p.role !== 'tatya';
        const finalScore = p.score + Math.round(p.timeAsSurvivorSec * 2) + (won ? 100 : 0);
        return {
          playerId: p.id,
          name: p.name,
          color: p.color,
          finalRole: p.role,
          won,
          keysPicked: p.keysPicked,
          kavachBlocks: p.kavachBlocks,
          stunsLanded: p.stunsLanded,
          swapsPerformed: p.swapsPerformed,
          timeAsSurvivorSec: Math.round(p.timeAsSurvivorSec),
          score: finalScore,
        };
      })
      .sort((a, b) => b.score - a.score);

    this.onMatchEnd({
      reason,
      loserId,
      loserName,
      stats,
    });
  }

  private emitSnapshot(): void {
    const players: PlayerSnapshot[] = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      role: p.role,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      aimAngle: Math.round(p.aimAngle * 1000) / 1000,
      torchOn: p.torchOn,
      battery: Math.round(p.battery * 100) / 100,
      isDollMode: p.isDollMode,
      stunTimer: Math.round(p.stunTimer * 100) / 100,
      stunImmunityTimer: Math.round(p.stunImmunityTimer * 100) / 100,
      swapImmunityTimer: Math.round(p.swapImmunityTimer * 100) / 100,
      hasKavach: p.hasKavach,
      connected: p.connected,
    }));

    const dummyDolls: Vec2[] = this.dummyDolls.map((d) => ({ x: d.x, y: d.y }));

    this.onSnapshot({
      tick: this.tickCount,
      timeRemainingSec: Math.ceil(this.timeRemainingSec),
      escalationPhase: this.escalationPhase,
      keysFound: this.keysFound,
      keysNeeded: this.scaling.keysNeeded,
      sandookProgress: Math.round(this.sandookProgress * 100) / 100,
      sandookUnlocked: this.keysFound >= this.scaling.keysNeeded,
      chantProgress: Math.round(this.chantProgress * 100) / 100,
      chantTargetId: this.chantTargetId,
      players,
      keys: this.keys.map((k) => ({
        id: k.id,
        x: k.x,
        y: k.y,
        picked: k.picked,
        progress: Math.round(k.progress * 100) / 100,
      })),
      dummyDolls,
    });
  }
}

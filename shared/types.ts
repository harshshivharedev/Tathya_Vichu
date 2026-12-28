/**
 * Shared TypeScript contracts for Socket.io events and game state.
 */

export type Role = 'survivor' | 'tatya';
export type RoomPhase = 'lobby' | 'countdown' | 'playing' | 'ended';
export type EscalationPhase = 1 | 2 | 3;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlayerInput {
  dx: number; // -1..1
  dy: number; // -1..1
  aimAngle: number; // radians
  torchOn: boolean;
  actionHeld: boolean;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  connected: boolean;
}

export interface RoomStatePayload {
  code: string;
  phase: RoomPhase;
  hostId: string;
  players: LobbyPlayer[];
  countdownSec?: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: string;
  role: Role;
  x: number;
  y: number;
  aimAngle: number;
  torchOn: boolean;
  battery: number; // 0..1
  isDollMode: boolean;
  stunTimer: number; // >0 means stunned
  stunImmunityTimer: number; // >0 means immune to stun
  swapImmunityTimer: number; // >0 means immune to swap
  hasKavach: boolean;
  connected: boolean;
}

export interface KeySnapshot {
  id: string;
  x: number;
  y: number;
  picked: boolean;
  progress: number; // 0..1 while being picked up
}

export interface GameSnapshot {
  tick: number;
  timeRemainingSec: number;
  escalationPhase: EscalationPhase;
  keysFound: number;
  keysNeeded: number;
  sandookProgress: number; // 0..1
  sandookUnlocked: boolean;
  chantProgress: number; // 0..1
  chantTargetId: string | null;
  players: PlayerSnapshot[];
  keys: KeySnapshot[];
  dummyDolls: Vec2[];
}

export type GameEventPayload =
  | { type: 'key_picked'; playerId: string; playerName: string; keysFound: number; keysNeeded: number }
  | { type: 'stun'; byId: string; targetId: string }
  | { type: 'dummy_hit'; byId: string; x: number; y: number }
  | { type: 'kavach_break'; targetId: string; tatyaId: string }
  | { type: 'swap'; oldTatyaId: string; newTatyaId: string; newTatyaName: string }
  | { type: 'escalation'; phase: EscalationPhase }
  | { type: 'phase2_pulse'; angle: number }
  | { type: 'toast'; message: string };

export interface PlayerMatchStats {
  playerId: string;
  name: string;
  color: string;
  finalRole: Role;
  won: boolean;
  keysPicked: number;
  kavachBlocks: number;
  stunsLanded: number;
  swapsPerformed: number;
  timeAsSurvivorSec: number;
  score: number;
}

export interface MatchEndPayload {
  reason: 'sandook_sealed' | 'timeout' | 'aborted';
  loserId: string | null;
  loserName: string | null;
  stats: PlayerMatchStats[];
}

// Socket.io event maps
export interface ClientToServerEvents {
  'room:create': (
    payload: { name: string },
    ack: (res: { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string }) => void
  ) => void;
  'room:createBot': (
    payload: { name: string },
    ack: (res: { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string }) => void
  ) => void;
  'room:join': (
    payload: { name: string; code: string },
    ack: (res: { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string }) => void
  ) => void;
  'room:rejoin': (
    payload: { code: string; rejoinToken: string },
    ack: (res: { ok: true; code: string; playerId: string } | { ok: false; error: string }) => void
  ) => void;
  'game:start': (ack?: (res: { ok: boolean; error?: string }) => void) => void;
  'game:playAgain': () => void;
  'player:input': (input: PlayerInput) => void;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomStatePayload) => void;
  'game:countdown': (secondsLeft: number) => void;
  'game:snapshot': (snapshot: GameSnapshot) => void;
  'game:event': (event: GameEventPayload) => void;
  'game:end': (result: MatchEndPayload) => void;
}

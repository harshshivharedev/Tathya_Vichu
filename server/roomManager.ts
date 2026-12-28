import crypto from 'node:crypto';
import type { Server } from 'socket.io';
import { GAME_CONFIG, PLAYER_COLORS, getScalingForPlayers } from '../shared/constants.js';
import { HAVELI_SURVIVOR_SPAWNS, HAVELI_TATYA_SPAWN } from '../shared/map.js';
import { SERVER_CONFIG } from './config.js';
import type {
  ClientToServerEvents,
  LobbyPlayer,
  PlayerInput,
  Role,
  RoomPhase,
  RoomStatePayload,
  ServerToClientEvents,
} from '../shared/types.js';
import { RoomGameLoop, type ActivePlayerState } from './gameLoop.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I ambiguity

interface RoomPlayerRecord {
  id: string;
  name: string;
  color: string;
  socketId: string;
  rejoinToken: string;
  connected: boolean;
  isBot?: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface RoomRecord {
  code: string;
  phase: RoomPhase;
  hostId: string;
  players: Map<string, RoomPlayerRecord>;
  countdownTimer: ReturnType<typeof setInterval> | null;
  countdownSec: number;
  gameLoop: RoomGameLoop | null;
}

const DEFAULT_INPUT: PlayerInput = {
  dx: 0,
  dy: 0,
  aimAngle: 0,
  torchOn: false,
  actionHeld: false,
};

export class RoomManager {
  private rooms = new Map<string, RoomRecord>();
  private socketToRoom = new Map<string, { code: string; playerId: string }>();

  constructor(private io: Server<ClientToServerEvents, ServerToClientEvents>) {}

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const bytes = crypto.randomBytes(GAME_CONFIG.ROOM_CODE_LENGTH);
      let code = '';
      for (let i = 0; i < GAME_CONFIG.ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not allocate unique room code');
  }

  private generateToken(): string {
    return crypto.randomBytes(24).toString('hex');
  }

  private pickAvailableColor(room: RoomRecord): string {
    const used = new Set(Array.from(room.players.values()).map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[room.players.size % PLAYER_COLORS.length];
  }

  private toLobbyPayload(room: RoomRecord): RoomStatePayload {
    const players: LobbyPlayer[] = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isHost: p.id === room.hostId,
      connected: p.connected,
    }));

    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      players,
      countdownSec: room.phase === 'countdown' ? room.countdownSec : undefined,
    };
  }

  private broadcastRoomState(room: RoomRecord): void {
    this.io.to(room.code).emit('room:state', this.toLobbyPayload(room));
  }

  getMetrics(): { rooms: number; activeMatches: number } {
    let activeMatches = 0;
    for (const room of this.rooms.values()) {
      if (room.phase === 'playing') activeMatches += 1;
    }
    return { rooms: this.rooms.size, activeMatches };
  }

  createRoom(
    socketId: string,
    name: string
  ): { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string } {
    if (this.rooms.size >= SERVER_CONFIG.limits.maxRooms) {
      return { ok: false, error: 'Server is full. Please try again later.' };
    }
    this.leaveCurrentRoom(socketId);

    const code = this.generateRoomCode();
    const playerId = crypto.randomUUID();
    const rejoinToken = this.generateToken();

    const player: RoomPlayerRecord = {
      id: playerId,
      name,
      color: PLAYER_COLORS[0],
      socketId,
      rejoinToken,
      connected: true,
      disconnectTimer: null,
    };

    const room: RoomRecord = {
      code,
      phase: 'lobby',
      hostId: playerId,
      players: new Map([[playerId, player]]),
      countdownTimer: null,
      countdownSec: 0,
      gameLoop: null,
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, { code, playerId });

    const socket = this.io.sockets.sockets.get(socketId);
    socket?.join(code);
    this.broadcastRoomState(room);

    return { ok: true, code, playerId, rejoinToken };
  }

  createBotRoom(
    socketId: string,
    name: string
  ): { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string } {
    const created = this.createRoom(socketId, name);
    if (!created.ok) return created;

    const room = this.rooms.get(created.code);
    if (!room) return { ok: false, error: 'Could not create practice room.' };

    const botId = `bot-${crypto.randomUUID()}`;
    room.players.set(botId, {
      id: botId,
      name: 'Vichu Bot',
      color: '#f59e0b',
      socketId: '',
      rejoinToken: '',
      connected: true,
      isBot: true,
      disconnectTimer: null,
    });

    this.broadcastRoomState(room);
    this.startGame(socketId);
    return created;
  }

  joinRoom(
    socketId: string,
    name: string,
    code: string
  ): { ok: true; code: string; playerId: string; rejoinToken: string } | { ok: false; error: string } {
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the code.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Match is already in progress.' };
    }
    if (room.players.size >= GAME_CONFIG.MAX_PLAYERS) {
      return { ok: false, error: `Room is full (max ${GAME_CONFIG.MAX_PLAYERS} players).` };
    }

    this.leaveCurrentRoom(socketId);

    const playerId = crypto.randomUUID();
    const rejoinToken = this.generateToken();
    const player: RoomPlayerRecord = {
      id: playerId,
      name,
      color: this.pickAvailableColor(room),
      socketId,
      rejoinToken,
      connected: true,
      disconnectTimer: null,
    };

    room.players.set(playerId, player);
    this.socketToRoom.set(socketId, { code, playerId });

    const socket = this.io.sockets.sockets.get(socketId);
    socket?.join(code);
    this.broadcastRoomState(room);

    return { ok: true, code, playerId, rejoinToken };
  }

  rejoinRoom(
    socketId: string,
    code: string,
    rejoinToken: string
  ): { ok: true; code: string; playerId: string } | { ok: false; error: string } {
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room has expired.' };
    }

    const player = Array.from(room.players.values()).find((p) => p.rejoinToken === rejoinToken);
    if (!player) {
      return { ok: false, error: 'Invalid rejoin session.' };
    }

    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }

    this.socketToRoom.delete(player.socketId);
    player.socketId = socketId;
    player.connected = true;
    this.socketToRoom.set(socketId, { code, playerId: player.id });

    room.gameLoop?.setPlayerConnected(player.id, true);

    const socket = this.io.sockets.sockets.get(socketId);
    socket?.join(code);
    this.broadcastRoomState(room);

    return { ok: true, code, playerId: player.id };
  }

  startGame(socketId: string): { ok: boolean; error?: string } {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return { ok: false, error: 'Not in a room.' };

    const room = this.rooms.get(mapping.code);
    if (!room) return { ok: false, error: 'Room not found.' };

    if (room.hostId !== mapping.playerId) {
      return { ok: false, error: 'Only the room host can start the match.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Match has already started.' };
    }

    const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length < GAME_CONFIG.MIN_PLAYERS) {
      return { ok: false, error: `At least ${GAME_CONFIG.MIN_PLAYERS} players are required.` };
    }

    room.phase = 'countdown';
    room.countdownSec = GAME_CONFIG.COUNTDOWN_SECONDS;
    this.broadcastRoomState(room);
    this.io.to(room.code).emit('game:countdown', room.countdownSec);

    room.countdownTimer = setInterval(() => {
      room.countdownSec -= 1;
      if (room.countdownSec > 0) {
        this.io.to(room.code).emit('game:countdown', room.countdownSec);
        return;
      }

      if (room.countdownTimer) {
        clearInterval(room.countdownTimer);
        room.countdownTimer = null;
      }

      this.beginPlaying(room);
    }, 1000);

    return { ok: true };
  }

  private beginPlaying(room: RoomRecord): void {
    const activeRecords = Array.from(room.players.values()).filter((p) => p.connected);
    if (activeRecords.length < GAME_CONFIG.MIN_PLAYERS) {
      this.returnRoomToLobby(room);
      return;
    }

    // Pick 1 random Tatya (in practice bot room, bot starts as Tatya for immediate action)
    const botIndex = activeRecords.findIndex((p) => p.isBot);
    const tatyaIndex = botIndex >= 0 ? botIndex : crypto.randomInt(activeRecords.length);
    const scaling = getScalingForPlayers(activeRecords.length);

    let survivorIdx = 0;
    const initialPlayers: ActivePlayerState[] = activeRecords.map((p, idx) => {
      const role: Role = idx === tatyaIndex ? 'tatya' : 'survivor';
      const spawn = role === 'tatya'
        ? HAVELI_TATYA_SPAWN
        : HAVELI_SURVIVOR_SPAWNS[survivorIdx++ % HAVELI_SURVIVOR_SPAWNS.length];

      return {
        id: p.id,
        name: p.name,
        color: p.color,
        role,
        x: spawn.x,
        y: spawn.y,
        aimAngle: role === 'tatya' ? -Math.PI / 2 : Math.PI / 2,
        torchOn: false,
        battery: 1,
        isDollMode: false,
        idleTimer: 0,
        stunTimer: 0,
        stunImmunityTimer: 0,
        swapImmunityTimer: 0,
        hasKavach: false,
        connected: p.connected,
        isBot: p.isBot,
        input: { ...DEFAULT_INPUT },
        keysPicked: 0,
        kavachBlocks: 0,
        stunsLanded: 0,
        swapsPerformed: 0,
        timeAsSurvivorSec: 0,
        score: 0,
      };
    });

    room.phase = 'playing';
    this.broadcastRoomState(room);

    room.gameLoop = new RoomGameLoop(
      room.code,
      scaling,
      initialPlayers,
      (snapshot) => {
        this.io.to(room.code).emit('game:snapshot', snapshot);
      },
      (event, targetPlayerId) => {
        if (targetPlayerId) {
          const target = room.players.get(targetPlayerId);
          if (target) {
            this.io.to(target.socketId).emit('game:event', event);
          }
        } else {
          this.io.to(room.code).emit('game:event', event);
        }
      },
      (result) => {
        if (room.gameLoop) {
          room.gameLoop.stop();
          room.gameLoop = null;
        }
        room.phase = 'ended';
        this.broadcastRoomState(room);
        this.io.to(room.code).emit('game:end', result);
      }
    );
    room.gameLoop.start();
  }

  handlePlayerInput(socketId: string, input: PlayerInput): void {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return;

    const room = this.rooms.get(mapping.code);
    if (!room || room.phase !== 'playing' || !room.gameLoop) return;

    room.gameLoop.setPlayerInput(mapping.playerId, input);
  }

  playAgain(socketId: string): void {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return;

    const room = this.rooms.get(mapping.code);
    if (!room) return;
    if (room.hostId !== mapping.playerId) return;

    this.returnRoomToLobby(room);
  }

  private returnRoomToLobby(room: RoomRecord): void {
    if (room.countdownTimer) {
      clearInterval(room.countdownTimer);
      room.countdownTimer = null;
    }
    if (room.gameLoop) {
      room.gameLoop.stop();
      room.gameLoop = null;
    }
    room.phase = 'lobby';
    room.countdownSec = 0;

    // Prune disconnected players when returning to lobby
    for (const [id, p] of room.players.entries()) {
      if (!p.connected) {
        if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
        room.players.delete(id);
      }
    }

    if (room.players.size === 0) {
      this.rooms.delete(room.code);
      return;
    }

    this.ensureValidHost(room);
    this.broadcastRoomState(room);
  }

  private ensureValidHost(room: RoomRecord): void {
    const currentHost = room.players.get(room.hostId);
    if (currentHost && currentHost.connected) return;

    const nextHost = Array.from(room.players.values()).find((p) => p.connected);
    if (nextHost) {
      room.hostId = nextHost.id;
    }
  }

  private leaveCurrentRoom(socketId: string): void {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return;
    this.handleDisconnect(socketId, true);
  }

  handleDisconnect(socketId: string, immediate = false): void {
    const mapping = this.socketToRoom.get(socketId);
    if (!mapping) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(mapping.code);
    if (!room) return;

    const player = room.players.get(mapping.playerId);
    if (!player) return;

    const socket = this.io.sockets.sockets.get(socketId);
    socket?.leave(room.code);

    if (immediate || room.phase === 'lobby') {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
      room.players.delete(player.id);

      if (room.players.size === 0) {
        this.destroyRoom(room);
        return;
      }
      this.ensureValidHost(room);
      this.broadcastRoomState(room);
      return;
    }

    // Active match grace period (Phase 6 will add Tatya handoff / abort)
    player.connected = false;
    room.gameLoop?.setPlayerConnected(player.id, false);
    this.broadcastRoomState(room);

    player.disconnectTimer = setTimeout(() => {
      player.disconnectTimer = null;
      if (!player.connected) {
        room.players.delete(player.id);
        if (room.players.size === 0) {
          this.destroyRoom(room);
          return;
        }

        // Handle Tatya handoff or abort if fewer than MIN_PLAYERS remain in match
        if (room.phase === 'playing' && room.gameLoop) {
          const shouldAbort = room.gameLoop.removePlayer(player.id);
          if (shouldAbort) {
            this.io.to(room.code).emit('game:event', {
              type: 'toast',
              message: 'Not enough players — returning to lobby.',
            });
            this.returnRoomToLobby(room);
            return;
          }
        }

        this.ensureValidHost(room);
        this.broadcastRoomState(room);
      }
    }, GAME_CONFIG.RECONNECT_GRACE_MS);
  }

  private destroyRoom(room: RoomRecord): void {
    if (room.countdownTimer) clearInterval(room.countdownTimer);
    if (room.gameLoop) room.gameLoop.stop();
    this.rooms.delete(room.code);
  }
}

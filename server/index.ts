import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../shared/types.js';
import { GAME_CONFIG } from '../shared/constants.js';
import { SERVER_CONFIG } from './config.js';
import { RoomManager } from './roomManager.js';
import { securityHeaders } from './security/headers.js';
import {
  SocketRateLimiter,
  normalizeRoomCode,
  sanitizePlayerInput,
  sanitizePlayerName,
} from './security/validation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);
app.use(express.json({ limit: '16kb' }));

const httpServer = http.createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  maxHttpBufferSize: SERVER_CONFIG.socket.maxHttpBufferSize,
  pingInterval: SERVER_CONFIG.socket.pingInterval,
  pingTimeout: SERVER_CONFIG.socket.pingTimeout,
  cors: SERVER_CONFIG.isProduction
    ? undefined
    : {
        origin: [...SERVER_CONFIG.allowedOrigins],
        methods: ['GET', 'POST'],
      },
});

const rooms = new RoomManager(io);
const eventLimiter = new SocketRateLimiter();
const inputLimiter = new SocketRateLimiter();
const ipCounts = new Map<string, number>();

function getClientIp(socket: { handshake: { address: string; headers: Record<string, string | string[] | undefined> } }): string {
  const fwd = socket.handshake.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return socket.handshake.address || 'unknown';
}

// Per-IP connection cap to prevent simple single-IP socket floods
io.use((socket, next) => {
  const ip = getClientIp(socket);
  const current = ipCounts.get(ip) ?? 0;
  if (current >= SERVER_CONFIG.socket.maxConnectionsPerIp) {
    next(new Error('Too many connections from this IP'));
    return;
  }
  ipCounts.set(ip, current + 1);
  next();
});

app.get('/api/health', (_req, res) => {
  const metrics = rooms.getMetrics();
  res.json({
    ok: true,
    name: 'Tathya Vichu Server',
    tickRate: GAME_CONFIG.TICK_RATE,
    connectedSockets: io.engine.clientsCount,
    rooms: metrics.rooms,
    activeMatches: metrics.activeMatches,
  });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'Not found' });
});

const clientDistPath = path.resolve(__dirname, '../../dist/client');
app.use(express.static(clientDistPath, { index: false }));

app.use((req, res, next) => {
  if (req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
    if (err) {
      res.status(200).send('Tathya Vichu server is running. Start the Vite dev client on :5173.');
    }
  });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[server] unhandled error:', err instanceof Error ? err.message : err);
  res.status(500).json({ ok: false, error: 'Internal server error' });
});

io.on('connection', (socket) => {
  console.log(`[socket] connected: ${socket.id}`);

  socket.on('room:create', (payload, ack) => {
    if (typeof ack !== 'function') return;
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      ack({ ok: false, error: 'Too many requests. Please wait a moment.' });
      return;
    }

    const name = sanitizePlayerName(payload?.name);
    if (!name) {
      ack({ ok: false, error: 'Enter a valid name (1–16 characters).' });
      return;
    }

    const result = rooms.createRoom(socket.id, name);
    ack(result);
  });

  socket.on('room:createBot', (payload, ack) => {
    if (typeof ack !== 'function') return;
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      ack({ ok: false, error: 'Too many requests. Please wait a moment.' });
      return;
    }

    const name = sanitizePlayerName(payload?.name);
    if (!name) {
      ack({ ok: false, error: 'Enter a valid name (1–16 characters).' });
      return;
    }

    const result = rooms.createBotRoom(socket.id, name);
    ack(result);
  });

  socket.on('room:join', (payload, ack) => {
    if (typeof ack !== 'function') return;
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      ack({ ok: false, error: 'Too many requests. Please wait a moment.' });
      return;
    }

    const name = sanitizePlayerName(payload?.name);
    if (!name) {
      ack({ ok: false, error: 'Enter a valid name (1–16 characters).' });
      return;
    }

    const code = normalizeRoomCode(payload?.code);
    if (!code) {
      ack({ ok: false, error: 'Enter a valid 4-letter room code.' });
      return;
    }

    const result = rooms.joinRoom(socket.id, name, code);
    ack(result);
  });

  socket.on('room:rejoin', (payload, ack) => {
    if (typeof ack !== 'function') return;
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      ack({ ok: false, error: 'Too many requests.' });
      return;
    }

    const code = normalizeRoomCode(payload?.code);
    const token = typeof payload?.rejoinToken === 'string' ? payload.rejoinToken.trim() : '';
    if (!code || token.length < 16) {
      ack({ ok: false, error: 'Invalid session.' });
      return;
    }

    const result = rooms.rejoinRoom(socket.id, code, token);
    ack(result);
  });

  socket.on('game:start', (ack) => {
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      ack?.({ ok: false, error: 'Too many requests.' });
      return;
    }

    const result = rooms.startGame(socket.id);
    ack?.(result);
  });

  socket.on('game:playAgain', () => {
    if (!eventLimiter.allow(socket.id, SERVER_CONFIG.socket.maxEventsPerWindow, SERVER_CONFIG.socket.eventWindowMs)) {
      return;
    }
    rooms.playAgain(socket.id);
  });

  socket.on('player:input', (rawInput) => {
    if (!inputLimiter.allow(socket.id, SERVER_CONFIG.socket.maxInputsPerSecond, 1_000)) {
      return;
    }
    const clean = sanitizePlayerInput(rawInput);
    if (!clean) return;
    rooms.handlePlayerInput(socket.id, clean);
  });

  socket.on('disconnect', (reason) => {
    const ip = getClientIp(socket);
    const remaining = (ipCounts.get(ip) ?? 1) - 1;
    if (remaining <= 0) ipCounts.delete(ip);
    else ipCounts.set(ip, remaining);

    eventLimiter.clear(socket.id);
    inputLimiter.clear(socket.id);
    rooms.handleDisconnect(socket.id);
    console.log(`[socket] disconnected: ${socket.id} (${reason})`);
  });
});

httpServer.listen(SERVER_CONFIG.port, () => {
  console.log(`[server] Tathya Vichu (${SERVER_CONFIG.nodeEnv}) listening on http://localhost:${SERVER_CONFIG.port}`);
});

function shutdown(signal: string): void {
  console.log(`[server] received ${signal}, shutting down...`);
  io.close(() => {
    httpServer.close(() => {
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(1), 5_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException:', err);
  shutdown('uncaughtException');
});

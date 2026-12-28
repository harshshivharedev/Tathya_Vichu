import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@shared/types';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Create a typed Socket.io client bound to the same origin.
 * In dev mode, Vite proxies /socket.io to the Express backend (:3000).
 */
export function createGameSocket(): AppSocket {
  return io({
    transports: ['websocket', 'polling'],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 4000,
  });
}

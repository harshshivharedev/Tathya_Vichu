const rawOrigins = process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173';

export const SERVER_CONFIG = {
  port: Number.isInteger(Number(process.env.PORT)) && Number(process.env.PORT) > 0
    ? Number(process.env.PORT)
    : 3000,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',
  allowedOrigins: rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  socket: {
    // Prevent oversized packet abuse (game inputs are tiny JSON payloads)
    maxHttpBufferSize: 16 * 1024, // 16 KB
    pingInterval: 10_000,
    pingTimeout: 15_000,
    maxInputsPerSecond: 45,
    maxEventsPerWindow: 20,
    eventWindowMs: 5_000,
    maxConnectionsPerIp: 12,
  },
  limits: {
    maxRooms: 500,
  },
} as const;

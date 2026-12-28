import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GameEventPayload,
  GameSnapshot,
  MatchEndPayload,
  PlayerInput,
  RoomStatePayload,
} from '@shared/types';
import { createGameSocket, type AppSocket } from './services/socket';
import { soundEngine } from './services/audio';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { GameCanvas } from './components/GameCanvas';
import { ResultScreen } from './components/ResultScreen';

const SESSION_KEY = 'aatma_swap_session';

interface SavedSession {
  code: string;
  rejoinToken: string;
}

export default function App() {
  const socketRef = useRef<AppSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomStatePayload | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [matchResult, setMatchResult] = useState<MatchEndPayload | null>(null);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [phase2PulseAngle, setPhase2PulseAngle] = useState<number | null>(null);
  const [fxPulse, setFxPulse] = useState<{ id: number; kind: 'swap' | 'stun' | 'kavach' } | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Unlock Web Audio on first user interaction
  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string, ms = 2400) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  useEffect(() => {
    const socket = createGameSocket();
    socketRef.current = socket;

    const handleConnect = () => {
      setConnected(true);
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as SavedSession;
          if (saved.code && saved.rejoinToken) {
            socket.emit('room:rejoin', saved, (res) => {
              if (res.ok) {
                setMyPlayerId(res.playerId);
              } else {
                sessionStorage.removeItem(SESSION_KEY);
              }
            });
          }
        }
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
      }
    };

    const handleDisconnect = () => setConnected(false);

    const handleRoomState = (nextRoom: RoomStatePayload) => {
      setRoom(nextRoom);
      setError(null);
      if (nextRoom.phase === 'lobby') {
        setCountdownSec(null);
        setSnapshot(null);
        setMatchResult(null);
        setToast(null);
        setPhase2PulseAngle(null);
      }
    };

    const handleCountdown = (sec: number) => {
      setMatchResult(null);
      setCountdownSec(sec);
    };

    const handleSnapshot = (snap: GameSnapshot) => {
      setCountdownSec(null);
      setSnapshot(snap);
    };

    const handleEvent = (ev: GameEventPayload) => {
      switch (ev.type) {
        case 'key_picked':
          soundEngine.playKeyPickup();
          showToast(
            ev.keysFound >= ev.keysNeeded
              ? `All keys found! Seal the box!`
              : `${ev.playerName} found a key (${ev.keysFound}/${ev.keysNeeded})`
          );
          break;
        case 'stun':
          soundEngine.playStun();
          setFxPulse({ id: Date.now(), kind: 'stun' });
          showToast('STUNNED!', 1100);
          break;
        case 'dummy_hit':
          soundEngine.playDummyHit();
          showToast('FAKE DOLL!', 900);
          break;
        case 'swap':
          soundEngine.playSwap();
          setFxPulse({ id: Date.now(), kind: 'swap' });
          showToast(`SOUL SWAP! ${ev.newTatyaName} is now Tathya Vichu!`, 2600);
          break;
        case 'kavach_break':
          soundEngine.playKavachBreak();
          setFxPulse({ id: Date.now(), kind: 'kavach' });
          showToast('SHIELD BLOCKED THE SWAP!', 1800);
          break;
        case 'escalation':
          if (ev.phase === 2) showToast('Tatya is getting faster...');
          if (ev.phase === 3) showToast('Last 30 seconds!', 2600);
          break;
        case 'phase2_pulse':
          setPhase2PulseAngle(ev.angle);
          if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
          pulseTimerRef.current = window.setTimeout(() => setPhase2PulseAngle(null), 2200);
          break;
        case 'toast':
          showToast(ev.message);
          break;
      }
    };

    const handleMatchEnd = (result: MatchEndPayload) => {
      setMatchResult(result);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('room:state', handleRoomState);
    socket.on('game:countdown', handleCountdown);
    socket.on('game:snapshot', handleSnapshot);
    socket.on('game:event', handleEvent);
    socket.on('game:end', handleMatchEnd);

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('room:state', handleRoomState);
      socket.off('game:countdown', handleCountdown);
      socket.off('game:snapshot', handleSnapshot);
      socket.off('game:event', handleEvent);
      socket.off('game:end', handleMatchEnd);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [showToast]);

  const handleCreateRoom = useCallback((name: string) => {
    const socket = socketRef.current;
    if (!socket) return;
    setBusy(true);
    setError(null);
    socket.emit('room:create', { name }, (res) => {
      setBusy(false);
      if (res.ok) {
        setMyPlayerId(res.playerId);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: res.code, rejoinToken: res.rejoinToken }));
      } else {
        setError(res.error);
      }
    });
  }, []);

  const handlePlayBot = useCallback((name: string) => {
    const socket = socketRef.current;
    if (!socket) return;
    setBusy(true);
    setError(null);
    socket.emit('room:createBot', { name }, (res) => {
      setBusy(false);
      if (res.ok) {
        setMyPlayerId(res.playerId);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: res.code, rejoinToken: res.rejoinToken }));
      } else {
        setError(res.error);
      }
    });
  }, []);

  const handleJoinRoom = useCallback((name: string, code: string) => {
    const socket = socketRef.current;
    if (!socket) return;
    setBusy(true);
    setError(null);
    socket.emit('room:join', { name, code }, (res) => {
      setBusy(false);
      if (res.ok) {
        setMyPlayerId(res.playerId);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: res.code, rejoinToken: res.rejoinToken }));
      } else {
        setError(res.error);
      }
    });
  }, []);

  const handleStartGame = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    setError(null);
    socket.emit('game:start', (res) => {
      if (!res.ok && res.error) setError(res.error);
    });
  }, []);

  const handleSendInput = useCallback((input: PlayerInput) => {
    socketRef.current?.emit('player:input', input);
  }, []);

  const handlePlayAgain = useCallback(() => {
    socketRef.current?.emit('game:playAgain');
  }, []);

  const handleLeave = useCallback(() => {
    sessionStorage.removeItem(SESSION_KEY);
    setRoom(null);
    setMyPlayerId(null);
    setSnapshot(null);
    setMatchResult(null);
    setCountdownSec(null);
    setToast(null);
    setError(null);
    socketRef.current?.disconnect();
    socketRef.current?.connect();
  }, []);

  if (!room || !myPlayerId) {
    return (
      <HomeScreen
        connected={connected}
        error={error}
        busy={busy}
        onCreateRoom={handleCreateRoom}
        onPlayBot={handlePlayBot}
        onJoinRoom={handleJoinRoom}
      />
    );
  }

  if (room.phase === 'lobby') {
    return (
      <LobbyScreen
        room={room}
        myPlayerId={myPlayerId}
        error={error}
        onStartGame={handleStartGame}
        onLeave={handleLeave}
      />
    );
  }

  if (room.phase === 'ended' && matchResult) {
    return (
      <ResultScreen
        result={matchResult}
        myPlayerId={myPlayerId}
        isHost={room.hostId === myPlayerId}
        onPlayAgain={handlePlayAgain}
        onLeave={handleLeave}
      />
    );
  }

  return (
    <GameCanvas
      snapshot={snapshot}
      myPlayerId={myPlayerId}
      isHost={room.hostId === myPlayerId}
      countdownSec={countdownSec}
      toast={toast}
      phase2PulseAngle={phase2PulseAngle}
      fxPulse={fxPulse}
      muted={muted}
      onToggleMute={handleToggleMute}
      onSendInput={handleSendInput}
      onBackToLobby={handlePlayAgain}
    />
  );
}

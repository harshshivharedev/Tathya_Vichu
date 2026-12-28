import { useState } from 'react';
import { GAME_CONFIG } from '@shared/constants';
import type { RoomStatePayload } from '@shared/types';
import { HowToPlayModal } from './HowToPlayModal';

interface LobbyScreenProps {
  room: RoomStatePayload;
  myPlayerId: string;
  error: string | null;
  onStartGame: () => void;
  onLeave: () => void;
}

export function LobbyScreen({
  room,
  myPlayerId,
  error,
  onStartGame,
  onLeave,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);

  const isHost = room.hostId === myPlayerId;
  const connectedCount = room.players.filter((p) => p.connected).length;
  const canStart = isHost && connectedCount >= GAME_CONFIG.MIN_PLAYERS;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="app-shell">
      <div className="card">
        <div className="room-code-box">
          <div>
            <span className="room-code-label">ROOM CODE</span>
            <div className="room-code-value">{room.code}</div>
          </div>
          <button type="button" className="btn btn-small" onClick={handleCopy}>
            {copied ? 'Copied!' : 'Copy'}
          </button>
        </div>

        <ul className="player-list">
          {room.players.map((p) => (
            <li key={p.id} className={`player-row ${p.connected ? '' : 'disconnected'}`}>
              <span className="player-dot" style={{ background: p.color }} />
              <span className="player-name">
                {p.name}
                {p.id === myPlayerId ? ' (You)' : ''}
              </span>
              {p.isHost && <span className="badge badge-host">HOST</span>}
            </li>
          ))}
        </ul>

        <p className="controls-hint">
          WASD move · Mouse aim · F / Click torch · E / Space action
        </p>

        {isHost ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canStart}
            onClick={onStartGame}
          >
            {canStart ? 'Start Game' : `Need ${GAME_CONFIG.MIN_PLAYERS - connectedCount} more player`}
          </button>
        ) : (
          <div className="waiting-note">Waiting for host...</div>
        )}

        <button type="button" className="btn btn-ghost" onClick={() => setShowRules(true)}>
          How to Play
        </button>
        <button type="button" className="btn btn-ghost" onClick={onLeave}>
          Leave
        </button>

        {error && <p className="error-banner" role="alert">{error}</p>}
      </div>

      {showRules && <HowToPlayModal onClose={() => setShowRules(false)} />}
    </main>
  );
}

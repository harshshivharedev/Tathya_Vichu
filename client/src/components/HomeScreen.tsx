import { useState, type FormEvent } from 'react';
import { GAME_CONFIG } from '@shared/constants';
import { HowToPlayModal } from './HowToPlayModal';

interface HomeScreenProps {
  connected: boolean;
  error: string | null;
  busy: boolean;
  onCreateRoom: (name: string) => void;
  onPlayBot: (name: string) => void;
  onJoinRoom: (name: string, code: string) => void;
}

export function HomeScreen({
  connected,
  error,
  busy,
  onCreateRoom,
  onPlayBot,
  onJoinRoom,
}: HomeScreenProps) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [showRules, setShowRules] = useState(false);

  const handleCreate = () => {
    if (!name.trim()) return;
    onCreateRoom(name.trim());
  };

  const handleBot = () => {
    onPlayBot(name.trim() || 'Player');
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || code.trim().length !== GAME_CONFIG.ROOM_CODE_LENGTH) return;
    onJoinRoom(name.trim(), code.trim().toUpperCase());
  };

  return (
    <main className="app-shell">
      <div className="card">
        <h1 className="title">Tathya Vichu</h1>

        <div className="field-group">
          <input
            type="text"
            maxLength={16}
            placeholder="Your name"
            aria-label="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!connected || busy || !name.trim()}
          onClick={handleCreate}
        >
          {busy ? 'Creating...' : 'Create Room'}
        </button>

        <button
          type="button"
          className="btn btn-secondary btn-full"
          disabled={!connected || busy}
          onClick={handleBot}
        >
          Play vs Bot (Solo Test)
        </button>

        <div className="divider">
          <span>or</span>
        </div>

        <form className="join-row" onSubmit={handleJoin}>
          <input
            type="text"
            maxLength={GAME_CONFIG.ROOM_CODE_LENGTH}
            placeholder="CODE"
            aria-label="Room code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            className="code-input"
            autoComplete="off"
          />
          <button
            type="submit"
            className="btn btn-secondary"
            disabled={!connected || busy || !name.trim() || code.length !== GAME_CONFIG.ROOM_CODE_LENGTH}
          >
            Join
          </button>
        </form>

        {!connected && <p className="hint-text">Connecting...</p>}
        {error && <p className="error-banner" role="alert">{error}</p>}

        <button type="button" className="btn btn-ghost rules-link" onClick={() => setShowRules(true)}>
          How to Play
        </button>
      </div>

      {showRules && <HowToPlayModal onClose={() => setShowRules(false)} />}
    </main>
  );
}

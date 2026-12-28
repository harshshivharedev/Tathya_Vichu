import type { MatchEndPayload, PlayerMatchStats } from '@shared/types';

interface ResultScreenProps {
  result: MatchEndPayload;
  myPlayerId: string;
  isHost: boolean;
  onPlayAgain: () => void;
  onLeave: () => void;
}

function getBadges(stats: PlayerMatchStats[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const add = (id: string, label: string) => {
    const list = map.get(id) ?? [];
    list.push(label);
    map.set(id, list);
  };

  const topBy = (fn: (s: PlayerMatchStats) => number, label: string) => {
    let best: PlayerMatchStats | null = null;
    for (const s of stats) {
      if (fn(s) > 0 && (!best || fn(s) > fn(best))) best = s;
    }
    if (best) add(best.playerId, label);
  };

  topBy((s) => s.keysPicked + s.kavachBlocks, 'Shield Master');
  topBy((s) => s.stunsLanded, 'Flashlight Hero');
  topBy((s) => s.swapsPerformed, 'Soul Swapper');
  topBy((s) => s.timeAsSurvivorSec, 'Top Runner');

  return map;
}

export function ResultScreen({
  result,
  myPlayerId,
  isHost,
  onPlayAgain,
  onLeave,
}: ResultScreenProps) {
  const badges = getBadges(result.stats);
  const title =
    result.reason === 'sandook_sealed'
      ? 'You Escaped!'
      : result.loserName
        ? `${result.loserName} Was Trapped!`
        : 'Match Over';

  return (
    <main className="app-shell">
      <div className="card result-card">
        <h1 className="title result-title">{title}</h1>

        <ul className="player-list">
          {result.stats.map((s) => {
            const pBadges = badges.get(s.playerId) ?? [];
            return (
              <li key={s.playerId} className={`player-row ${s.won ? 'row-win' : 'row-lose'}`}>
                <span className="player-dot" style={{ background: s.color }} />
                <div className="result-info">
                  <div className="player-name">
                    {s.name}
                    {s.playerId === myPlayerId ? ' (You)' : ''}
                  </div>
                  <div className="result-meta">
                    {s.score} pts · Keys {s.keysPicked} · Stuns {s.stunsLanded} · Swaps {s.swapsPerformed}
                  </div>
                  {pBadges.length > 0 && (
                    <div className="badge-row">
                      {pBadges.map((b) => (
                        <span key={b} className="badge badge-host">{b}</span>
                      ))}
                    </div>
                  )}
                </div>
                <span className={`badge ${s.won ? 'badge-win' : 'badge-lose'}`}>
                  {s.won ? 'WIN' : 'TATYA'}
                </span>
              </li>
            );
          })}
        </ul>

        {isHost ? (
          <button type="button" className="btn btn-primary" onClick={onPlayAgain}>
            Play Again
          </button>
        ) : (
          <div className="waiting-note">Waiting for host...</div>
        )}

        <button type="button" className="btn btn-ghost" onClick={onLeave}>
          Leave
        </button>
      </div>
    </main>
  );
}

interface HowToPlayModalProps {
  onClose: () => void;
}

export function HowToPlayModal({ onClose }: HowToPlayModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="How to Play">
      <div className="card modal-card" onClick={(e) => e.stopPropagation()}>
        <h2 className="modal-title">How to Play</h2>
        <ul className="rules-list">
          <li>
            <strong>Survivors:</strong> Follow the golden <em>arrow</em> to pick up <strong>Keys</strong> (hold <code>Space</code>), then seal the center <strong>Box</strong>.
          </li>
          <li>
            <strong>Torch Stun:</strong> Shine your beam directly on <strong>Tathya Vichu</strong> to stun it briefly. Flashing a fake doll wastes 20% battery.
          </li>
          <li>
            <strong>Tathya Vichu:</strong> Hold <code>Space / SWAP</code> near a Survivor to swap souls. Stand still for 1s to enter <strong>Doll Mode</strong>!
          </li>
          <li>
            <strong>Controls:</strong> <code>WASD</code> move · Mouse aim · <code>F</code> / Click torch · <code>Space / E</code> hold.
          </li>
        </ul>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}

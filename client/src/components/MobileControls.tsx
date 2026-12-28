import { useRef, useState, type TouchEvent } from 'react';

interface MobileControlsProps {
  isTatya: boolean;
  onMove: (dx: number, dy: number) => void;
  onAim: (angle: number | null) => void;
  onActionChange: (held: boolean) => void;
}

const MAX_RADIUS = 34;

export function MobileControls({
  isTatya,
  onMove,
  onAim,
  onActionChange,
}: MobileControlsProps) {
  const moveOriginRef = useRef<{ x: number; y: number } | null>(null);
  const aimOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [moveThumb, setMoveThumb] = useState({ x: 0, y: 0 });
  const [aimThumb, setAimThumb] = useState({ x: 0, y: 0 });

  const handleMoveStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    moveOriginRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateMove(t.clientX, t.clientY);
  };

  const handleMoveTouch = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    updateMove(t.clientX, t.clientY);
  };

  const updateMove = (cx: number, cy: number) => {
    const origin = moveOriginRef.current;
    if (!origin) return;
    let dx = cx - origin.x;
    let dy = cy - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    setMoveThumb({ x: dx, y: dy });
    onMove(dx / MAX_RADIUS, dy / MAX_RADIUS);
  };

  const handleMoveEnd = () => {
    moveOriginRef.current = null;
    setMoveThumb({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handleAimStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    aimOriginRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateAim(t.clientX, t.clientY);
  };

  const handleAimTouch = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.changedTouches[0];
    updateAim(t.clientX, t.clientY);
  };

  const updateAim = (cx: number, cy: number) => {
    const origin = aimOriginRef.current;
    if (!origin) return;
    let dx = cx - origin.x;
    let dy = cy - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      dx = (dx / dist) * MAX_RADIUS;
      dy = (dy / dist) * MAX_RADIUS;
    }
    setAimThumb({ x: dx, y: dy });
    if (dist > 6) {
      onAim(Math.atan2(dy, dx));
    }
  };

  const handleAimEnd = () => {
    aimOriginRef.current = null;
    setAimThumb({ x: 0, y: 0 });
    onAim(null);
  };

  return (
    <div className="mobile-controls">
      <div
        className="joystick-pad"
        onTouchStart={handleMoveStart}
        onTouchMove={handleMoveTouch}
        onTouchEnd={handleMoveEnd}
        onTouchCancel={handleMoveEnd}
      >
        <div
          className="joystick-thumb"
          style={{ transform: `translate(${moveThumb.x}px, ${moveThumb.y}px)` }}
        />
      </div>

      <div className="mobile-right">
        {!isTatya && (
          <div
            className="joystick-pad aim-pad"
            onTouchStart={handleAimStart}
            onTouchMove={handleAimTouch}
            onTouchEnd={handleAimEnd}
            onTouchCancel={handleAimEnd}
          >
            <div
              className="joystick-thumb thumb-gold"
              style={{ transform: `translate(${aimThumb.x}px, ${aimThumb.y}px)` }}
            />
          </div>
        )}

        <button
          type="button"
          className={`mobile-action-btn ${isTatya ? 'btn-tatya' : ''}`}
          onTouchStart={() => onActionChange(true)}
          onTouchEnd={() => onActionChange(false)}
          onTouchCancel={() => onActionChange(false)}
        >
          {isTatya ? 'SWAP' : 'HOLD'}
        </button>
      </div>
    </div>
  );
}

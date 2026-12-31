import { useRef, useState, type PointerEvent, type SyntheticEvent } from 'react';

interface MobileControlsProps {
  isTatya: boolean;
  onMove: (dx: number, dy: number) => void;
  onAim: (angle: number | null) => void;
  onActionChange: (held: boolean) => void;
}

const MAX_RADIUS = 36;
const MOVE_DEADZONE = 5;
const AIM_DEADZONE = 6;

function preventBrowserUi(e: SyntheticEvent): void {
  e.preventDefault();
}

export function MobileControls({
  isTatya,
  onMove,
  onAim,
  onActionChange,
}: MobileControlsProps) {
  const movePointerIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef<{ x: number; y: number } | null>(null);
  const aimPointerIdRef = useRef<number | null>(null);
  const aimOriginRef = useRef<{ x: number; y: number } | null>(null);
  const actionPointerIdRef = useRef<number | null>(null);

  const [moveThumb, setMoveThumb] = useState({ x: 0, y: 0 });
  const [aimThumb, setAimThumb] = useState({ x: 0, y: 0 });
  const [actionHeld, setActionHeld] = useState(false);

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

    if (dist < MOVE_DEADZONE) {
      onMove(0, 0);
      return;
    }
    onMove(dx / MAX_RADIUS, dy / MAX_RADIUS);
  };

  const handleMoveDown = (e: PointerEvent<HTMLDivElement>) => {
    if (movePointerIdRef.current !== null) return;
    e.preventDefault();
    movePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    moveOriginRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateMove(e.clientX, e.clientY);
  };

  const handleMoveMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== movePointerIdRef.current) return;
    e.preventDefault();
    updateMove(e.clientX, e.clientY);
  };

  const handleMoveUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== movePointerIdRef.current) return;
    movePointerIdRef.current = null;
    moveOriginRef.current = null;
    setMoveThumb({ x: 0, y: 0 });
    onMove(0, 0);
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
    if (dist > AIM_DEADZONE) {
      onAim(Math.atan2(dy, dx));
    }
  };

  const handleAimDown = (e: PointerEvent<HTMLDivElement>) => {
    if (aimPointerIdRef.current !== null) return;
    e.preventDefault();
    aimPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    aimOriginRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateAim(e.clientX, e.clientY);
  };

  const handleAimMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== aimPointerIdRef.current) return;
    e.preventDefault();
    updateAim(e.clientX, e.clientY);
  };

  const handleAimUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== aimPointerIdRef.current) return;
    aimPointerIdRef.current = null;
    aimOriginRef.current = null;
    setAimThumb({ x: 0, y: 0 });
    onAim(null);
  };

  const handleActionDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (actionPointerIdRef.current !== null) return;
    e.preventDefault();
    actionPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setActionHeld(true);
    onActionChange(true);
  };

  const handleActionUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== actionPointerIdRef.current) return;
    actionPointerIdRef.current = null;
    setActionHeld(false);
    onActionChange(false);
  };

  return (
    <div className="mobile-controls" onContextMenu={preventBrowserUi}>
      <div
        className="joystick-pad"
        role="application"
        aria-label="Move joystick"
        onContextMenu={preventBrowserUi}
        onTouchStart={preventBrowserUi}
        onPointerDown={handleMoveDown}
        onPointerMove={handleMoveMove}
        onPointerUp={handleMoveUp}
        onPointerCancel={handleMoveUp}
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
            role="application"
            aria-label="Aim torch"
            onContextMenu={preventBrowserUi}
            onTouchStart={preventBrowserUi}
            onPointerDown={handleAimDown}
            onPointerMove={handleAimMove}
            onPointerUp={handleAimUp}
            onPointerCancel={handleAimUp}
          >
            <div
              className="joystick-thumb thumb-gold"
              style={{ transform: `translate(${aimThumb.x}px, ${aimThumb.y}px)` }}
            />
          </div>
        )}

        <button
          type="button"
          className={`mobile-action-btn ${isTatya ? 'btn-tatya' : ''} ${actionHeld ? 'is-held' : ''}`}
          onContextMenu={preventBrowserUi}
          onTouchStart={preventBrowserUi}
          onPointerDown={handleActionDown}
          onPointerUp={handleActionUp}
          onPointerCancel={handleActionUp}
        >
          {isTatya ? 'SWAP' : 'HOLD'}
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { GAME_CONFIG } from '@shared/constants';
import { buildLightPolygon, rectsToSegments } from '@shared/geometry';
import {
  HAVELI_FURNITURE,
  HAVELI_ROOMS,
  HAVELI_WALLS,
  SANDOOK_POS,
  SANDOOK_RECT,
} from '@shared/map';
import type { GameSnapshot, PlayerInput, PlayerSnapshot } from '@shared/types';
import { soundEngine } from '../services/audio';
import { MobileControls } from './MobileControls';

interface GameCanvasProps {
  snapshot: GameSnapshot | null;
  myPlayerId: string;
  isHost: boolean;
  countdownSec: number | null;
  toast: string | null;
  phase2PulseAngle: number | null;
  fxPulse: { id: number; kind: 'swap' | 'stun' | 'kavach' } | null;
  muted: boolean;
  onToggleMute: () => void;
  onSendInput: (input: PlayerInput) => void;
  onBackToLobby: () => void;
}

interface RenderPos {
  x: number;
  y: number;
  aimAngle: number;
}

const WALL_SEGMENTS = rectsToSegments(HAVELI_WALLS);
const DEBUG_MODE = new URLSearchParams(window.location.search).get('debug') === '1';

function formatTimer(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function drawDollSprite(ctx: CanvasRenderingContext2D, x: number, y: number, awake = false): void {
  ctx.save();
  ctx.translate(x, y);
  // Messy dark hair tufts
  ctx.fillStyle = '#1b0f0e';
  ctx.beginPath();
  ctx.arc(-7, -9, 6, 0, Math.PI * 2);
  ctx.arc(0, -11, 6.5, 0, Math.PI * 2);
  ctx.arc(7, -9, 6, 0, Math.PI * 2);
  ctx.fill();

  // Porcelain/wooden doll head
  ctx.fillStyle = awake ? '#e5c1a3' : '#b88c72';
  ctx.beginPath();
  ctx.arc(0, 0, GAME_CONFIG.TATYA_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = awake ? '#991b1b' : '#4a2e22';
  ctx.stroke();

  // Iconic red tilak
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(0, -6.5, 2, 0, Math.PI * 2);
  ctx.fill();

  // Eyes (glowing crimson when awake, dark button eyes when dummy/doll mode)
  ctx.fillStyle = awake ? '#ff2a2a' : '#261714';
  ctx.beginPath();
  ctx.arc(-4.5, -1.5, awake ? 2.8 : 2.1, 0, Math.PI * 2);
  ctx.arc(4.5, -1.5, awake ? 2.8 : 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Stitched creepy grin
  ctx.strokeStyle = awake ? '#7f1d1d' : '#3a221c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 2.5, 5.5, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();
}

function drawProgressRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  progress: number,
  color: string
): void {
  if (progress <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

export function GameCanvas({
  snapshot,
  myPlayerId,
  isHost,
  countdownSec,
  toast,
  phase2PulseAngle,
  fxPulse,
  muted,
  onToggleMute,
  onSendInput,
  onBackToLobby,
}: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotRef = useRef<GameSnapshot | null>(snapshot);
  const pulseAngleRef = useRef<number | null>(phase2PulseAngle);
  const renderPositionsRef = useRef<Map<string, RenderPos>>(new Map());
  const keysRef = useRef<Set<string>>(new Set());
  const touchMoveRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const touchAimRef = useRef<number | null>(null);
  const mouseWorldRef = useRef<{ x: number; y: number }>({
    x: GAME_CONFIG.MAP_WIDTH / 2,
    y: GAME_CONFIG.MAP_HEIGHT / 2,
  });
  const torchOnRef = useRef<boolean>(true);
  const actionHeldRef = useRef<boolean>(false);
  const shakeRef = useRef<{ strength: number; flash: number; color: string }>({
    strength: 0,
    flash: 0,
    color: 'rgba(225, 29, 72, 0.35)',
  });

  useEffect(() => {
    if (!fxPulse) return;
    if (fxPulse.kind === 'swap') {
      shakeRef.current = { strength: 8, flash: 0.4, color: 'rgba(225, 29, 72, 0.55)' };
    } else if (fxPulse.kind === 'stun') {
      shakeRef.current = { strength: 5, flash: 0.22, color: 'rgba(254, 240, 138, 0.45)' };
    } else {
      shakeRef.current = { strength: 6, flash: 0.3, color: 'rgba(251, 191, 36, 0.5)' };
    }
  }, [fxPulse]);

  // Subtle proximity heartbeat for Survivors when Tatya gets close
  useEffect(() => {
    if (countdownSec !== null) return;
    const id = window.setInterval(() => {
      const snap = snapshotRef.current;
      if (!snap) return;
      const me = snap.players.find((p) => p.id === myPlayerId);
      const tatya = snap.players.find((p) => p.role === 'tatya');
      if (!me || !tatya || me.role === 'tatya') return;
      const dist = Math.hypot(me.x - tatya.x, me.y - tatya.y);
      if (dist < 260 || snap.escalationPhase === 3) {
        const intensity = dist < 260 ? Math.max(0.03, (1 - dist / 260) * 0.12) : 0.04;
        soundEngine.playHeartbeat(intensity);
      }
    }, 950);
    return () => window.clearInterval(id);
  }, [countdownSec, myPlayerId]);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    pulseAngleRef.current = phase2PulseAngle;
  }, [phase2PulseAngle]);

  useEffect(() => {
    const off = document.createElement('canvas');
    off.width = GAME_CONFIG.MAP_WIDTH;
    off.height = GAME_CONFIG.MAP_HEIGHT;
    lightCanvasRef.current = off;
  }, []);

  // Keep canvas fitted cleanly to 100% of available viewport without clipping or distortion
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const aspect = GAME_CONFIG.MAP_WIDTH / GAME_CONFIG.MAP_HEIGHT;
    const fit = () => {
      const pad = 12;
      const availW = Math.max(100, wrap.clientWidth - pad);
      const availH = Math.max(100, wrap.clientHeight - pad);

      let targetW = availW;
      let targetH = targetW / aspect;
      if (targetH > availH) {
        targetH = availH;
        targetW = targetH * aspect;
      }

      canvas.style.width = `${Math.floor(targetW)}px`;
      canvas.style.height = `${Math.floor(targetH)}px`;
    };

    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      if (k === 'f' && !e.repeat) {
        torchOnRef.current = !torchOnRef.current;
      }
      if (k === ' ' || k === 'e') {
        actionHeldRef.current = true;
      }
      keysRef.current.add(k);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'e') {
        actionHeldRef.current = false;
      }
      keysRef.current.delete(k);
    };

    const onMouseMove = (e: MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const scaleX = GAME_CONFIG.MAP_WIDTH / rect.width;
      const scaleY = GAME_CONFIG.MAP_HEIGHT / rect.height;
      mouseWorldRef.current = {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 0 && e.target === canvasRef.current) {
        torchOnRef.current = !torchOnRef.current;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  useEffect(() => {
    if (countdownSec !== null) return;

    const timer = window.setInterval(() => {
      const keys = keysRef.current;
      let dx = 0;
      let dy = 0;

      if (keys.has('w') || keys.has('arrowup')) dy -= 1;
      if (keys.has('s') || keys.has('arrowdown')) dy += 1;
      if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
      if (keys.has('d') || keys.has('arrowright')) dx += 1;

      if (Math.hypot(touchMoveRef.current.dx, touchMoveRef.current.dy) > 0.08) {
        dx = touchMoveRef.current.dx;
        dy = touchMoveRef.current.dy;
      }

      const me = snapshotRef.current?.players.find((p) => p.id === myPlayerId);
      const aimAngle =
        touchAimRef.current !== null
          ? touchAimRef.current
          : me
            ? Math.atan2(mouseWorldRef.current.y - me.y, mouseWorldRef.current.x - me.x)
            : 0;

      onSendInput({
        dx,
        dy,
        aimAngle,
        torchOn: touchAimRef.current !== null ? true : torchOnRef.current,
        actionHeld: actionHeldRef.current,
      });
    }, GAME_CONFIG.TICK_MS);

    return () => window.clearInterval(timer);
  }, [countdownSec, myPlayerId, onSendInput]);

  useEffect(() => {
    let rafId = 0;

    const draw = (nowMs: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const lightCanvas = lightCanvasRef.current;
      const lctx = lightCanvas?.getContext('2d');

      if (canvas && ctx) {
        const w = GAME_CONFIG.MAP_WIDTH;
        const h = GAME_CONFIG.MAP_HEIGHT;
        const snap = snapshotRef.current;
        const timeSec = nowMs / 1000;

        // Always reset transform matrix & clear frame so shake can NEVER drift/accumulate
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);

        // Screen shake transform
        const fx = shakeRef.current;
        ctx.save();
        if (fx.strength > 0.2) {
          const sx = (Math.random() - 0.5) * fx.strength * 2;
          const sy = (Math.random() - 0.5) * fx.strength * 2;
          ctx.translate(sx, sy);
          fx.strength *= 0.84;
        } else {
          fx.strength = 0;
        }

        // 1. Base Haveli floor (warm aged wada tones)
        ctx.fillStyle = '#1c1410';
        ctx.fillRect(0, 0, w, h);

        for (const room of HAVELI_ROOMS) {
          ctx.fillStyle = room.name === 'HALL' ? '#251a14' : '#19120e';
          ctx.fillRect(room.rect.x, room.rect.y, room.rect.w, room.rect.h);
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = 1;
        for (let x = 0; x <= w; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
          ctx.stroke();
        }
        for (let y = 0; y <= h; y += 48) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.font = '700 18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        for (const room of HAVELI_ROOMS) {
          ctx.fillText(room.name, room.x, room.y);
        }

        // Antique red wada carpet in the center Hall
        ctx.save();
        ctx.fillStyle = 'rgba(127, 29, 29, 0.34)';
        ctx.fillRect(608, 354, 184, 192);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
        ctx.lineWidth = 3;
        ctx.strokeRect(614, 360, 172, 180);
        ctx.restore();

        // 2. Furniture
        for (const f of HAVELI_FURNITURE) {
          ctx.fillStyle = '#332524';
          ctx.fillRect(f.x, f.y, f.w, f.h);
          ctx.strokeStyle = '#533b38';
          ctx.lineWidth = 2;
          ctx.strokeRect(f.x + 1, f.y + 1, f.w - 2, f.h - 2);
        }

        // 3. Central Sandook
        ctx.save();
        ctx.fillStyle = snap?.sandookUnlocked ? '#784915' : '#472d18';
        ctx.fillRect(SANDOOK_RECT.x, SANDOOK_RECT.y, SANDOOK_RECT.w, SANDOOK_RECT.h);
        ctx.strokeStyle = snap?.sandookUnlocked ? '#fbbf24' : '#b45309';
        ctx.lineWidth = snap?.sandookUnlocked ? 3.5 : 2;
        ctx.strokeRect(SANDOOK_RECT.x + 1, SANDOOK_RECT.y + 1, SANDOOK_RECT.w - 2, SANDOOK_RECT.h - 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(SANDOOK_POS.x - 6, SANDOOK_POS.y - 4, 12, 8);
        ctx.restore();

        // 4. Static Dummy Dolls
        if (snap) {
          for (const doll of snap.dummyDolls) {
            drawDollSprite(ctx, doll.x, doll.y);
          }
        }

        // 5. Unpicked Keys
        if (snap) {
          for (const key of snap.keys) {
            if (key.picked) continue;
            ctx.save();
            ctx.translate(key.x, key.y);
            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(-4, 0, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(0, -2, 12, 4);
            ctx.fillRect(8, 2, 3, 4);
            ctx.restore();
            drawProgressRing(ctx, key.x, key.y, 20, key.progress, '#fbbf24');
          }
        }

        // 6. Players (under darkness mask)
        let myPos: RenderPos | null = null;
        let myRole: PlayerSnapshot['role'] = 'survivor';
        let myTorchOn = false;
        let tatyaPos: RenderPos | null = null;
        let chantTargetPos: RenderPos | null = null;

        if (snap) {
          const aliveIds = new Set<string>();
          for (const p of snap.players) {
            aliveIds.add(p.id);
            const pos = lerpPlayer(renderPositionsRef.current, p);
            const isTatya = p.role === 'tatya';
            const radius = isTatya ? GAME_CONFIG.TATYA_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS;

            if (p.id === myPlayerId) {
              myPos = pos;
              myRole = p.role;
              myTorchOn = p.torchOn;
            }
            if (isTatya) tatyaPos = pos;
            if (p.id === snap.chantTargetId) chantTargetPos = pos;

            // Disguised Tatya looks identical to Dummy Dolls (except to themselves!)
            if (isTatya && p.isDollMode && p.id !== myPlayerId) {
              drawDollSprite(ctx, pos.x, pos.y);
              continue;
            }

            ctx.save();
            // Awake Tatya draws the creepy doll character sprite!
            if (isTatya && p.isDollMode && p.id === myPlayerId) {
              drawDollSprite(ctx, pos.x, pos.y, false);
              ctx.strokeStyle = 'rgba(220, 38, 38, 0.75)';
              ctx.setLineDash([4, 4]);
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, radius + 7, 0, Math.PI * 2);
              ctx.stroke();
            } else if (isTatya) {
              ctx.globalAlpha = p.connected ? 1 : 0.4;
              drawDollSprite(ctx, pos.x, pos.y, p.stunTimer <= 0);
              if (p.stunTimer > 0) {
                ctx.beginPath();
                ctx.arc(pos.x, pos.y, radius + 5, 0, Math.PI * 2);
                ctx.strokeStyle = '#fef08a';
                ctx.lineWidth = 2.5;
                ctx.stroke();
              }
              if (p.id === myPlayerId) {
                ctx.beginPath();
                ctx.arc(pos.x, pos.y, radius + 3, 0, Math.PI * 2);
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
            } else {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
              ctx.fillStyle = p.color;
              ctx.globalAlpha = p.connected ? 1 : 0.4;
              ctx.fill();
              ctx.lineWidth = p.id === myPlayerId ? 2.5 : 1.5;
              ctx.strokeStyle = p.id === myPlayerId ? '#ffffff' : 'rgba(0,0,0,0.6)';
              ctx.stroke();
            }

            // Raksha Kavach golden shield ring
            if (p.hasKavach) {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, radius + 6, 0, Math.PI * 2);
              ctx.strokeStyle = '#fbbf24';
              ctx.lineWidth = 2.5;
              ctx.stroke();
            }

            // Post-stun immunity pulsing ring on Tatya
            if (isTatya && p.stunImmunityTimer > 0 && p.stunTimer <= 0) {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, radius + 8, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(244, 63, 94, ${0.4 + 0.4 * Math.sin(timeSec * 12)})`;
              ctx.lineWidth = 2;
              ctx.stroke();
            }

            // Post-swap immunity ring on new Survivor
            if (!isTatya && p.swapImmunityTimer > 0) {
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, radius + 6, 0, Math.PI * 2);
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2;
              ctx.stroke();
            }

            ctx.restore();

            ctx.fillStyle = 'rgba(243, 239, 250, 0.85)';
            ctx.font = '600 12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(p.name, pos.x, pos.y - radius - 9);
          }

          for (const key of renderPositionsRef.current.keys()) {
            if (!aliveIds.has(key)) renderPositionsRef.current.delete(key);
          }
        }

        // Tethered Chant line (drawn in world space)
        if (snap && snap.chantProgress > 0 && tatyaPos && chantTargetPos) {
          ctx.save();
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 3;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(tatyaPos.x, tatyaPos.y);
          ctx.lineTo(chantTargetPos.x, chantTargetPos.y);
          ctx.stroke();
          ctx.restore();
          drawProgressRing(ctx, chantTargetPos.x, chantTargetPos.y, 28, snap.chantProgress, '#f43f5e');
        }

        // 7. 2D Raycast Darkness Mask
        if (!DEBUG_MODE && lightCanvas && lctx && myPos) {
          lctx.globalCompositeOperation = 'source-over';
          lctx.clearRect(0, 0, w, h);
          lctx.fillStyle = myRole === 'tatya' ? 'rgba(5, 2, 8, 0.84)' : 'rgba(4, 3, 8, 0.93)';
          lctx.fillRect(0, 0, w, h);

          lctx.globalCompositeOperation = 'destination-out';

          const visionBoost =
            myRole === 'tatya' && (snap?.escalationPhase ?? 1) >= 2
              ? GAME_CONFIG.PHASE2_VISION_MULT
              : 1;
          const visionRadius =
            (myRole === 'tatya'
              ? GAME_CONFIG.TATYA_VISION_RADIUS
              : GAME_CONFIG.SURVIVOR_VISION_RADIUS) * visionBoost;

          const circlePoly = buildLightPolygon(myPos, 0, Math.PI * 2, visionRadius, WALL_SEGMENTS, 72);
          if (circlePoly.length > 0) {
            const g = lctx.createRadialGradient(myPos.x, myPos.y, 12, myPos.x, myPos.y, visionRadius);
            g.addColorStop(0, 'rgba(0,0,0,1)');
            g.addColorStop(0.75, 'rgba(0,0,0,0.92)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            lctx.fillStyle = g;
            lctx.beginPath();
            lctx.moveTo(circlePoly[0].x, circlePoly[0].y);
            for (let i = 1; i < circlePoly.length; i++) {
              lctx.lineTo(circlePoly[i].x, circlePoly[i].y);
            }
            lctx.closePath();
            lctx.fill();
          }

          if (myRole === 'survivor' && myTorchOn) {
            const halfAngle = ((GAME_CONFIG.TORCH_ANGLE_DEG / 2) * Math.PI) / 180;
            const conePoly = buildLightPolygon(
              myPos,
              myPos.aimAngle - halfAngle,
              myPos.aimAngle + halfAngle,
              GAME_CONFIG.TORCH_RANGE,
              WALL_SEGMENTS,
              44
            );
            const g = lctx.createRadialGradient(myPos.x, myPos.y, 10, myPos.x, myPos.y, GAME_CONFIG.TORCH_RANGE);
            g.addColorStop(0, 'rgba(0,0,0,1)');
            g.addColorStop(0.8, 'rgba(0,0,0,0.9)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            lctx.fillStyle = g;
            lctx.beginPath();
            lctx.moveTo(myPos.x, myPos.y);
            for (const pt of conePoly) lctx.lineTo(pt.x, pt.y);
            lctx.closePath();
            lctx.fill();
          }

          ctx.drawImage(lightCanvas, 0, 0);

          if (myRole === 'survivor' && myTorchOn) {
            const halfAngle = ((GAME_CONFIG.TORCH_ANGLE_DEG / 2) * Math.PI) / 180;
            const conePoly = buildLightPolygon(
              myPos,
              myPos.aimAngle - halfAngle,
              myPos.aimAngle + halfAngle,
              GAME_CONFIG.TORCH_RANGE,
              WALL_SEGMENTS,
              44
            );
            ctx.save();
            const g = ctx.createRadialGradient(myPos.x, myPos.y, 10, myPos.x, myPos.y, GAME_CONFIG.TORCH_RANGE);
            g.addColorStop(0, 'rgba(255, 232, 150, 0.16)');
            g.addColorStop(1, 'rgba(255, 232, 150, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(myPos.x, myPos.y);
            for (const pt of conePoly) ctx.lineTo(pt.x, pt.y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        // 8. Emissive cues visible through darkness (keys, Sandook, Hot/Cold compass, Phase 2 blip)
        if (snap) {
          // Soft golden glow & key icon visible through darkness so players never guess blindly
          const pulse = 0.55 + 0.35 * Math.sin(timeSec * 4);
          for (const key of snap.keys) {
            if (key.picked) continue;
            ctx.save();
            // Ambient glow halo
            const kg = ctx.createRadialGradient(key.x, key.y, 4, key.x, key.y, 34);
            kg.addColorStop(0, `rgba(251, 191, 36, ${0.55 * pulse})`);
            kg.addColorStop(1, 'rgba(251, 191, 36, 0)');
            ctx.fillStyle = kg;
            ctx.beginPath();
            ctx.arc(key.x, key.y, 34, 0, Math.PI * 2);
            ctx.fill();

            // Crisp key silhouette on top of darkness
            ctx.translate(key.x, key.y);
            ctx.fillStyle = '#fcd34d';
            ctx.beginPath();
            ctx.arc(-5, 0, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(0, -2.5, 13, 5);
            ctx.fillRect(8, 2.5, 3.5, 5);
            ctx.restore();

            drawProgressRing(ctx, key.x, key.y, 24, key.progress, '#fbbf24');

            // Contextual prompt when Survivor is close to key
            if (myRole === 'survivor' && myPos) {
              const distToKey = Math.hypot(myPos.x - key.x, myPos.y - key.y);
              if (distToKey <= GAME_CONFIG.KEY_INTERACT_RANGE + 20) {
                ctx.save();
                ctx.fillStyle = '#fef3c7';
                ctx.font = '800 12px system-ui, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText('HOLD SPACE', key.x, key.y - 30);
                ctx.restore();
              }
            }
          }

          // Directional compass arrow for Survivors -> nearest key (or Sandook once unlocked!)
          if (myRole === 'survivor' && myPos) {
            let guideTarget: { x: number; y: number } | null = null;
            if (snap.sandookUnlocked) {
              guideTarget = SANDOOK_POS;
            } else {
              let bestD = Infinity;
              for (const key of snap.keys) {
                if (key.picked) continue;
                const d = Math.hypot(key.x - myPos.x, key.y - myPos.y);
                if (d < bestD) {
                  bestD = d;
                  guideTarget = key;
                }
              }
            }
            if (guideTarget) {
              const dist = Math.hypot(guideTarget.x - myPos.x, guideTarget.y - myPos.y);
              if (dist > 70) {
                const a = Math.atan2(guideTarget.y - myPos.y, guideTarget.x - myPos.x);
                ctx.save();
                ctx.translate(myPos.x + Math.cos(a) * 42, myPos.y + Math.sin(a) * 42);
                ctx.rotate(a);
                ctx.fillStyle = snap.sandookUnlocked
                  ? 'rgba(251, 191, 36, 0.95)'
                  : 'rgba(253, 224, 71, 0.78)';
                ctx.beginPath();
                ctx.moveTo(9, 0);
                ctx.lineTo(-5, -5);
                ctx.lineTo(-5, 5);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
              }
            }
          }

          // Sandook glow & seal progress once unlocked
          if (snap.sandookUnlocked) {
            const sp = 0.55 + 0.35 * Math.sin(timeSec * 5);
            ctx.save();
            ctx.strokeStyle = `rgba(251, 191, 36, ${sp})`;
            ctx.lineWidth = 4;
            ctx.strokeRect(SANDOOK_RECT.x - 4, SANDOOK_RECT.y - 4, SANDOOK_RECT.w + 8, SANDOOK_RECT.h + 8);
            ctx.fillStyle = '#fef3c7';
            ctx.font = '800 12px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('SEAL BOX (HOLD SPACE)', SANDOOK_POS.x, SANDOOK_RECT.y - 12);
            ctx.restore();
            drawProgressRing(ctx, SANDOOK_POS.x, SANDOOK_POS.y, 44, snap.sandookProgress, '#fbbf24');
          }

          // Phase 2+ direction pulse arrow for Tatya
          if (myRole === 'tatya' && myPos && pulseAngleRef.current !== null) {
            const a = pulseAngleRef.current;
            ctx.save();
            ctx.translate(myPos.x + Math.cos(a) * 44, myPos.y + Math.sin(a) * 44);
            ctx.rotate(a);
            ctx.fillStyle = 'rgba(244, 63, 94, 0.9)';
            ctx.beginPath();
            ctx.moveTo(10, 0);
            ctx.lineTo(-6, -6);
            ctx.lineTo(-6, 6);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          // Phase 3 Khooni Raat subtle red vignette
          if (snap.escalationPhase === 3) {
            const vig = ctx.createRadialGradient(w / 2, h / 2, 260, w / 2, h / 2, w * 0.62);
            vig.addColorStop(0, 'rgba(225, 29, 72, 0)');
            vig.addColorStop(1, `rgba(180, 12, 48, ${0.18 + 0.08 * Math.sin(timeSec * 6)})`);
            ctx.fillStyle = vig;
            ctx.fillRect(0, 0, w, h);
          }
        }

        // 9. Crisp walls on top for clean readability
        for (const wall of HAVELI_WALLS) {
          ctx.fillStyle = '#0f0a08';
          ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
          ctx.strokeStyle = 'rgba(180, 128, 86, 0.28)';
          ctx.lineWidth = 1;
          ctx.strokeRect(wall.x + 0.5, wall.y + 0.5, wall.w - 1, wall.h - 1);
        }

        // Event flash overlay (swap / stun / kavach)
        if (fx.flash > 0.01) {
          ctx.fillStyle = fx.color;
          ctx.globalAlpha = fx.flash;
          ctx.fillRect(-20, -20, w + 40, h + 40);
          ctx.globalAlpha = 1;
          fx.flash *= 0.86;
        } else {
          fx.flash = 0;
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [myPlayerId]);

  const me = snapshot?.players.find((p) => p.id === myPlayerId);
  const isTatya = me?.role === 'tatya';

  return (
    <div className="game-screen">
      <header className="hud-top">
        <div className={`role-badge ${isTatya ? 'tatya' : 'survivor'}`}>
          {isTatya ? 'VICHU' : 'SURVIVOR'}
        </div>

        <div className="hud-center">
          <span className="hud-timer">{formatTimer(snapshot?.timeRemainingSec ?? 0)}</span>
          <span className="hud-keys">
            Keys: {snapshot?.keysFound ?? 0}/{snapshot?.keysNeeded ?? 3}
          </span>
        </div>

        <div className="hud-right">
          <button type="button" className="btn btn-small" onClick={onToggleMute}>
            {muted ? 'Muted' : 'Sound'}
          </button>
          {isHost && (
            <button type="button" className="btn btn-small" onClick={onBackToLobby}>
              Lobby
            </button>
          )}
        </div>
      </header>

      <div ref={wrapRef} className="canvas-wrap">
        <canvas
          ref={canvasRef}
          width={GAME_CONFIG.MAP_WIDTH}
          height={GAME_CONFIG.MAP_HEIGHT}
          className="game-canvas"
        />

        {toast && <div className="toast-banner">{toast}</div>}

        {countdownSec !== null && (
          <div className="countdown-overlay">
            <div className="countdown-number">{countdownSec}</div>
            <p className="countdown-hint">
              Find the keys and seal the box · Watch out for Vichu!
            </p>
          </div>
        )}
      </div>

      {/* Dedicated bottom status + touch controls dock (outside canvas flow = zero overlap!) */}
      <footer className="game-footer">
        {me && (
          <div className="footer-status">
            {isTatya ? (
              <span className={`status-chip ${me.isDollMode ? 'chip-active' : ''}`}>
                {me.isDollMode ? 'DOLL MODE' : 'Catch a Survivor (Hold Space / SWAP)'}
              </span>
            ) : (
              <div className="battery-wrap">
                <div className="battery-bar">
                  <div
                    className="battery-fill"
                    style={{ width: `${Math.round(me.battery * 100)}%` }}
                  />
                </div>
                <span className="status-chip">
                  {snapshot?.sandookUnlocked
                    ? 'Seal the Box!'
                    : `Keys: ${snapshot?.keysFound ?? 0}/${snapshot?.keysNeeded ?? 2}`}
                </span>
                {me.hasKavach && <span className="status-chip chip-gold">SHIELD</span>}
              </div>
            )}
          </div>
        )}

        <MobileControls
          isTatya={isTatya}
          onMove={(dx, dy) => {
            touchMoveRef.current = { dx, dy };
          }}
          onAim={(angle) => {
            touchAimRef.current = angle;
          }}
          onActionChange={(held) => {
            actionHeldRef.current = held;
          }}
        />
      </footer>
    </div>
  );
}

function lerpPlayer(map: Map<string, RenderPos>, p: PlayerSnapshot): RenderPos {
  const existing = map.get(p.id);
  if (!existing) {
    const initial = { x: p.x, y: p.y, aimAngle: p.aimAngle };
    map.set(p.id, initial);
    return initial;
  }

  const alpha = 0.28;
  existing.x += (p.x - existing.x) * alpha;
  existing.y += (p.y - existing.y) * alpha;

  let diff = p.aimAngle - existing.aimAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  existing.aimAngle += diff * 0.35;

  return existing;
}

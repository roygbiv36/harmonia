import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from 'react';
import type { GameTransient, SoundPulse } from '../../app';
import { HUMMER_CREATURE, isFriend, walkDurationMs, type Point, type WorldState } from '../../game';
import { cx } from '../components';
import { useElementSize } from '../world/hooks';
import { LUMEN_LANTERN, type LumenPose } from './kitAnchors.generated';
import {
  MAP_CENTER,
  MAP_PINCH_FRACTION,
  clampCamera,
  easeCamera,
  easeInOut,
  frameScene,
  skyFrame,
  layerTransform,
  mapZoom,
  playZoom,
  zoomAbout,
  type Camera,
} from './camera';
import type { Interest } from './camera';
import { pointAlong, standPos, walkPolyline } from './geometry';
import { KIT, SCALE, spriteBox } from './WorldArt';

export interface WorldViewHandle {
  /** Pan the camera by screen px (Shift + arrows); the camera stops following Lumen until recentred. */
  pan(dx: number, dy: number): void;
  recenter(): void;
}

export interface WorldViewProps {
  world: WorldState;
  game: GameTransient;
  pulse: SoundPulse | null;
  reducedMotion: boolean;
  mapOpen: boolean;
  onMapChange: (open: boolean) => void;
  /** Static art (WorldArt). */
  art: ReactNode;
  /** Buttons placed in world coordinates (counter-scaled: they keep their screen size). */
  overlay: ReactNode;
  /** Screen-space UI over the viewport (captions, the follow button). */
  hud?: ReactNode;
  handle?: { current: WorldViewHandle | null };
  /** Lumen's accessible description (the viewport's name). */
  label: string;
  /** Places worth keeping in view beside Lumen (the stones in reach): the camera leans toward them. */
  interest?: readonly Interest[];
  /** Screen px the HUD covers at the top and bottom of the view (measured by the scene); framing keeps clear of it. */
  pad?: { top: number; bottom: number };
  /** Listening (ADR 0016): a small ear on Lumen's lantern glows with the input level while the microphone is live. */
  listen?: { live: boolean; level: number; muted: boolean };
}

interface Walk {
  points: Point[];
  start: number;
  dur: number;
  fade: boolean;
  to: Point;
  /** A sky-bridge crossing: the camera pulls back to show both ends. */
  sky?: boolean;
}

const WALK_FRAME_MS = 130;
/** A touched strum's flare follows its sound, but starts at most this long after the touch. */
const FLARE_ACK_MAX_MS = 50;
/** The box (world units, around a sprite's feet) of the small SVGs that hold Lumen and its companion. */
const SPRITE_BOX = { x: 160, y: 260, w: 320, h: 330 };
const SPRITE_VIEWBOX = `${-SPRITE_BOX.x} ${-SPRITE_BOX.y} ${SPRITE_BOX.w} ${SPRITE_BOX.h}`;
const SPRITE_SVG = 'pointer-events-none absolute top-0 left-0 overflow-visible will-change-transform';

const lastStyle = new WeakMap<CSSStyleDeclaration, Record<string, string>>();
function setIfChanged(style: CSSStyleDeclaration | undefined, prop: 'transform' | 'opacity', value: string): void {
  if (!style) return;
  const last = lastStyle.get(style) ?? {};
  if (last[prop] === value) return;
  last[prop] = value;
  lastStyle.set(style, last);
  style[prop] = value;
}

/** The counter-scale of world controls (WorldAnchor, signposts, map markers), written only when it changes. */
function setInv(el: HTMLElement | null, inv: number): void {
  if (!el) return;
  const v = inv.toFixed(4);
  if (el.style.getPropertyValue('--inv') !== v) el.style.setProperty('--inv', v);
}

function setAttrIfChanged(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
/** Controls placed in the world (stones, signposts) are drawn larger on a big screen, so they read from arm's length. */
export function uiScale(vw: number, vh: number): number {
  return vw >= 1024 && vh >= 700 ? 1.3 : 1;
}

/** Framing changes smaller than this fraction of the zoom pan without zooming (see the camera frame). */
const ZOOM_HYSTERESIS = 0.12;
const FLARE_MS = 760;
/** Juice (GAME-DESIGN §6), all composited animations, none under reduced motion. */
const RING_MS = 1100;
const PUSH_IN = 1.05;
const TILT_MS = 1500;
const FADE_MS = 360;

/**
 * The camera leans from Lumen toward the stones it can reach (their centroid), at most a third of the viewport, so the
 * next choices stay on screen while Lumen stays near the centre.
 */
export function lean(lumen: Point, interest: readonly Point[] | undefined, zoom: number, vw: number, vh: number): Point {
  const near = (interest ?? []).filter((p) => Math.hypot(p.x - lumen.x, p.y - lumen.y) < 900);
  if (near.length === 0) return lumen;
  const c = near.reduce((a, p) => ({ x: a.x + p.x / near.length, y: a.y + p.y / near.length }), { x: 0, y: 0 });
  const maxX = (vw * 0.3) / zoom;
  const maxY = (vh * 0.25) / zoom;
  const dx = Math.max(-maxX, Math.min(maxX, (c.x - lumen.x) * 0.5));
  const dy = Math.max(-maxY, Math.min(maxY, (c.y - lumen.y) * 0.5));
  return { x: lumen.x + dx, y: lumen.y + dy };
}

function lumenHref(pose: LumenPose): string {
  return `${KIT}#lumen-${pose}`;
}

/**
 * One continuous, pannable diorama. The world layer is moved by a CSS transform written from requestAnimationFrame
 * (no React render per frame): the camera eases toward Lumen, Lumen walks bridges (500–900 ms, eased, never blocking:
 * a new move redirects from wherever it is), its lantern flares in time with the sound and its head tilts on an
 * uncertain strum. Drag or scroll to look around, pinch or ctrl-scroll to zoom; zooming far out opens the map.
 * Reduced motion: the camera cuts, Lumen fades between stones, highlights are static.
 */
export function WorldView(props: WorldViewProps): ReactElement {
  const { world, game, reducedMotion, mapOpen } = props;
  const [viewRef, size] = useElementSize<HTMLDivElement>({ width: 390, height: 520 });
  const layerRef = useRef<HTMLDivElement>(null);
  const lumenRef = useRef<SVGGElement>(null);
  const lumenSvgRef = useRef<SVGSVGElement>(null);
  const companionSvgRef = useRef<SVGSVGElement>(null);
  const lumenUseRef = useRef<SVGUseElement>(null);
  const glowRef = useRef<SVGCircleElement>(null);
  const companionRef = useRef<SVGGElement>(null);
  const skyRef = useRef<HTMLDivElement>(null);
  const earRef = useRef<SVGGElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const pushRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [free, setFree] = useState(false);

  const live = useRef({
    props,
    size,
    cam: null as Camera | null,
    lumen: standPos(world, world.lumen),
    companion: { x: 0, y: 0 },
    facing: 1,
    walk: null as Walk | null,
    flareStart: -1,
    tiltStart: -1,
    free: false,
    userZoom: 1,
    raf: 0,
    last: 0,
    lastPose: '' as string,
    opacity: 1,
    camSize: '',
    zoomGoal: null as number | null,
    pinDirty: true,
  });
  live.current.props = props;
  live.current.size = size;

  // ------------------------------------------------------------------ juice (composited, synced to the sound's time)
  /** Resonance rings spread from the stone under Lumen when a strum sounds (`delay` ms from now). */
  const rings = (at: Point, delay: number): void => {
    const fx = fxRef.current;
    if (!fx || live.current.props.reducedMotion) return;
    for (let i = 0; i < 2; i += 1) {
      const el = document.createElement('div');
      el.className = 'absolute rounded-[50%] border-2 border-amber-bright/80';
      Object.assign(el.style, { left: `${at.x - 46}px`, top: `${at.y - 14}px`, width: '92px', height: '30px', opacity: '0' });
      fx.appendChild(el);
      if (typeof el.animate !== 'function') {
        el.remove();
        continue;
      }
      const anim = el.animate(
        [
          { transform: 'scale(0.35)', opacity: 0.9 },
          { transform: 'scale(2.1)', opacity: 0 },
        ],
        { duration: RING_MS, delay: Math.max(0, delay) + i * 180, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' },
      );
      anim.onfinish = () => el.remove();
    }
  };

  /** Sparks run along the planks as a bridge forms under Lumen's feet. */
  const sparks = (points: readonly Point[], dur: number): void => {
    const fx = fxRef.current;
    if (!fx || live.current.props.reducedMotion || points.length < 2) return;
    const frames = Array.from({ length: 9 }, (_, k) => pointAlong(points as Point[], k / 8));
    for (let i = 0; i < 6; i += 1) {
      const el = document.createElement('div');
      el.className = 'absolute size-[7px] rounded-full bg-amber-bright shadow-[0_0_8px_2px_rgb(243_213_149/0.8)]';
      Object.assign(el.style, { left: '-3.5px', top: '-3.5px', opacity: '0' });
      fx.appendChild(el);
      if (typeof el.animate !== 'function') {
        el.remove();
        continue;
      }
      const jitter = (i % 3) - 1;
      const anim = el.animate(
        frames.map((f, k) => ({
          transform: `translate(${f.x.toFixed(1)}px, ${(f.y - 4 + jitter * 3).toFixed(1)}px)`,
          opacity: k === 0 ? 0 : k === frames.length - 1 ? 0 : 1,
        })),
        { duration: Math.max(380, dur * 0.7), delay: i * 55, easing: 'ease-out', fill: 'both' },
      );
      anim.onfinish = () => el.remove();
    }
  };

  /** A gentle camera push-in while Lumen crosses (about Lumen's destination on screen). */
  const pushIn = (to: Point, dur: number): void => {
    const el = pushRef.current;
    const L = live.current;
    if (!el || L.props.reducedMotion || !L.cam || typeof el.animate !== 'function') return;
    const sx = L.size.width / 2 + (to.x - L.cam.x) * L.cam.zoom;
    const sy = L.size.height / 2 + (to.y - L.cam.y) * L.cam.zoom;
    el.style.transformOrigin = `${sx.toFixed(0)}px ${sy.toFixed(0)}px`;
    el.animate([{ transform: 'scale(1)' }, { transform: `scale(${PUSH_IN})`, offset: 0.55 }, { transform: 'scale(1)' }], {
      duration: dur + 420,
      easing: 'ease-in-out',
    });
  };

  // ------------------------------------------------------------------ edge pins
  /**
   * Stones in reach that the camera cannot frame are pinned to the nearest screen edge (inside the HUD's margins), with
   * an arrow toward where they really are: the next thing to play is never off screen. A few elements, written only
   * when their pin changes (reads first, then writes).
   */
  /** A control that is no longer pinned (a stone Lumen now stands on) drops its pin at once. */
  const unpinStale = (): void => {
    const ov = overlayRef.current;
    if (!ov) return;
    for (const el of ov.querySelectorAll<HTMLElement>('[data-pdx]:not([data-pin])')) {
      el.style.translate = '';
      delete el.dataset.pdx;
      delete el.dataset.pdy;
      delete el.dataset.pinned;
    }
  };

  const pinEdges = (): void => {
    unpinStale();
    const ov = overlayRef.current;
    const view = viewRef.current;
    const L = live.current;
    const cam = L.cam;
    if (!ov || !view || !cam) return;
    const els = [...ov.querySelectorAll<HTMLElement>('[data-pin]')];
    if (els.length === 0) return;
    const { width: vw, height: vh } = L.size;
    const u = uiScale(vw, vh);
    const pad = L.props.pad ?? { top: 112, bottom: 150 };
    const v = view.getBoundingClientRect();
    const m = 6;
    type Pin = { el: HTMLElement; side: string; x: number; y: number; w: number; h: number; tx: number; ty: number };
    // Reads first: each control's unpinned box on screen (its current pin offset, in world units, taken back out).
    const pins: Pin[] = els.map((el) => {
      // A signpost is measured by its boards and caption (the post below them is decoration and takes no touches).
      let r: { left: number; top: number; width: number; height: number } = el.getBoundingClientRect();
      if (el.hasAttribute('data-signpost') && el.querySelector('button')) {
        let [l, t, rr, b] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const c of el.querySelectorAll('button, [data-testid="sign-caption"]')) {
          const q = c.getBoundingClientRect();
          if (q.width === 0) continue;
          [l, t, rr, b] = [Math.min(l, q.left), Math.min(t, q.top), Math.max(rr, q.right), Math.max(b, q.bottom)];
        }
        r = { left: l, top: t, width: rr - l, height: b - t };
      }
      const ox = Number(el.dataset.pdx ?? 0) * cam.zoom;
      const oy = Number(el.dataset.pdy ?? 0) * cam.zoom;
      const x = r.left - v.left - ox;
      const y = r.top - v.top - oy;
      return { el, side: '', x, y, w: r.width, h: r.height, tx: x, ty: y };
    });
    if (!L.props.mapOpen) {
      const top = Math.min(pad.top, vh * 0.45);
      const bottom = vh - Math.min(pad.bottom, vh * 0.35);
      for (const p of pins) {
        p.tx = Math.max(m, Math.min(vw - m - p.w, p.x));
        if (bottom - top >= p.h) p.ty = Math.max(top, Math.min(bottom - p.h, p.y));
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) p.side = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
        else {
          p.tx = p.x;
          p.ty = p.y;
        }
      }
      // A pin never covers another control or Lumen: it slides along its edge to the nearest free spot. A signpost
      // standing over a stone or Lumen slides too (it is big, and its boards matter less than what they would hide).
      type Box = { x: number; y: number; w: number; h: number };
      const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      const isSign = (p: Pin) => p.el.hasAttribute('data-signpost');
      const placed: Box[] = pins.filter((p) => !p.side && !isSign(p)).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
      const lumen = lumenRef.current?.getBoundingClientRect();
      if (lumen && lumen.width > 0) placed.push({ x: lumen.left - v.left, y: lumen.top - v.top, w: lumen.width, h: lumen.height });
      // ... nor an island's own controls (a hearth, a flower, a star).
      for (const b of ov.querySelectorAll<HTMLElement>('button')) {
        if (b.closest('[data-pin]')) continue;
        const r = b.getBoundingClientRect();
        if (r.width > 0) placed.push({ x: r.left - v.left, y: r.top - v.top, w: r.width, h: r.height });
      }
      // ... nor a notice over the world (Lumen's tip, a moment), which carry their own Dismiss buttons.
      for (const n of (view.closest('[data-testid="game-world"]') ?? document).querySelectorAll<HTMLElement>('[data-pin-avoid]')) {
        const r = n.getBoundingClientRect();
        if (r.width > 0) placed.push({ x: r.left - v.left, y: r.top - v.top, w: r.width, h: r.height });
      }
      // Pinned stones first, then the signposts already on screen (they only slide off a stone or Lumen), then the
      // pinned signposts (a sky-bridge board), which slide along their edge around everything placed before them.
      const order = [
        ...pins.filter((p) => p.side && !isSign(p)),
        ...pins.filter((p) => isSign(p) && !p.side),
        ...pins.filter((p) => isSign(p) && p.side),
      ];
      for (const p of order) {
        const vertical = p.side !== 'top' && p.side !== 'bottom';
        const lo = vertical ? top : m;
        const hi = vertical ? bottom - p.h : vw - m - p.w;
        const at = vertical ? p.ty : p.tx;
        const box = (o: number): Box => (vertical ? { x: p.tx, y: o, w: p.w, h: p.h } : { x: o, y: p.ty, w: p.w, h: p.h });
        // Slide along the edge first; when the whole edge is taken, step inward (across it) instead.
        const slide = (lo: number, hi: number, at: number, box: (o: number) => Box): number | undefined => {
          if (!placed.some((b) => hit(box(at), b))) return at;
          for (let d = 8; d <= Math.max(vw, vh); d += 8) {
            const ok = [at + d, at - d].find((o) => o >= lo && o <= hi && !placed.some((b) => hit(box(o), b)));
            if (ok !== undefined) return ok;
            if (at - d < lo && at + d > hi) break;
          }
          return undefined;
        };
        const along = slide(lo, hi, at, box);
        if (along !== undefined) {
          if (vertical) p.ty = along;
          else p.tx = along;
        } else {
          const across = vertical
            ? slide(m, vw - m - p.w, p.tx, (o) => ({ x: o, y: p.ty, w: p.w, h: p.h }))
            : slide(top, Math.max(top, bottom - p.h), p.ty, (o) => ({ x: p.tx, y: o, w: p.w, h: p.h }));
          if (across !== undefined) {
            if (vertical) p.tx = across;
            else p.ty = across;
          } else if (isSign(p) && p.side && p.side !== 'nudge') {
            // No free spot on a crowded small screen: a signpost stays where it stands rather than cover a control
            // (its paths are still taken by plucking the string carved on it, and the camera shows it as Lumen moves).
            p.side = '';
            p.tx = p.x;
            p.ty = p.y;
            continue;
          }
        }
        if (!p.side && (Math.abs(p.tx - p.x) > 2 || Math.abs(p.ty - p.y) > 2)) p.side = 'nudge';
        placed.push({ x: p.tx, y: p.ty, w: p.w, h: p.h });
      }
    }
    // Then writes, only where a pin changed.
    for (const p of pins) {
      const dx = p.side ? (p.tx - p.x) / cam.zoom : 0;
      const dy = p.side ? (p.ty - p.y) / cam.zoom : 0;
      if (p.el.dataset.pdx !== dx.toFixed(1)) p.el.dataset.pdx = dx.toFixed(1);
      if (p.el.dataset.pdy !== dy.toFixed(1)) p.el.dataset.pdy = dy.toFixed(1);
      const value = p.side ? `${dx.toFixed(1)}px ${dy.toFixed(1)}px` : '';
      if (p.el.style.translate !== value) p.el.style.translate = value;
      const side = p.side === 'nudge' ? '' : p.side;
      if ((p.el.dataset.pinned ?? '') !== side) {
        if (side) p.el.dataset.pinned = side;
        else delete p.el.dataset.pinned;
      }
      if (side) {
        // The arrow points from the pinned control's centre toward where the control really is.
        const angle = (Math.atan2(p.y - p.ty, p.x - p.tx) * 180) / Math.PI;
        const reach = (p.side === 'left' || p.side === 'right' ? p.w : p.h) / 2 / u + 8;
        p.el.style.setProperty('--pin-angle', `${angle.toFixed(0)}deg`);
        p.el.style.setProperty('--pin-reach', `${reach.toFixed(0)}px`);
      }
    }
  };

  // ------------------------------------------------------------------ frame loop
  const frame = useRef<(t: number) => void>(() => undefined);
  frame.current = (t: number) => {
    const L = live.current;
    const p = L.props;
    const { width: vw, height: vh } = L.size;
    const dt = L.last ? Math.min(64, t - L.last) : 16;
    L.last = t;
    let busy = false;

    // Lumen's position (walk / fade)
    const w = L.walk;
    let walking = false;
    if (w) {
      const k = (t - w.start) / w.dur;
      if (w.fade) {
        if (k >= 1) {
          L.lumen = w.to;
          L.opacity = 1;
          L.walk = null;
        } else {
          L.opacity = k < 0.45 ? 1 - k / 0.45 : k > 0.55 ? (k - 0.55) / 0.45 : 0;
          if (k >= 0.5) L.lumen = w.to;
          busy = true;
        }
      } else if (k >= 1) {
        L.lumen = w.to;
        L.walk = null;
      } else {
        const next = pointAlong(w.points, easeInOut(k));
        if (Math.abs(next.x - L.lumen.x) > 0.3) L.facing = next.x > L.lumen.x ? 1 : -1;
        L.lumen = next;
        walking = true;
        busy = true;
      }
    }

    // pose
    const flaring = L.flareStart >= 0 && t >= L.flareStart && t < L.flareStart + FLARE_MS;
    const tilting = L.tiltStart >= 0 && t < L.tiltStart + TILT_MS;
    if (L.flareStart >= 0 && t < L.flareStart + FLARE_MS) busy = true;
    if (tilting) busy = true;
    const pose: LumenPose = walking
      ? Math.floor(t / WALK_FRAME_MS) % 2 === 0
        ? 'walk-a'
        : 'walk-b'
      : flaring
        ? 'flare'
        : tilting
          ? 'tilt'
          : 'idle';
    const s = SCALE.lumen;
    const g = lumenRef.current;
    if (g) {
      // Lumen lives in its own small SVG, moved by a CSS transform (composited), so a walking frame repaints only
      // Lumen rather than the world art around it.
      setIfChanged(lumenSvgRef.current?.style, 'transform', `translate3d(${(L.lumen.x - SPRITE_BOX.x).toFixed(1)}px, ${(L.lumen.y - SPRITE_BOX.y).toFixed(1)}px, 0)`);
      setAttrIfChanged(g, 'transform', `scale(${L.facing} 1)`);
      setIfChanged(g.style, 'opacity', String(L.opacity));
    }
    if (pose !== L.lastPose) {
      L.lastPose = pose;
      lumenUseRef.current?.setAttribute('href', lumenHref(pose));
      if (g) g.dataset.pose = pose;
    }
    const glow = glowRef.current;
    if (glow) {
      const a = LUMEN_LANTERN[pose];
      const fk = flaring ? Math.sin(Math.min(1, (t - L.flareStart) / FLARE_MS) * Math.PI) : 0;
      setAttrIfChanged(glow, 'cx', (a.x * s).toFixed(1));
      setAttrIfChanged(glow, 'cy', (a.y * s).toFixed(1));
      const lv = p.listen?.live && !p.listen.muted ? Math.min(1, p.listen.level * 1.6) : 0;
      setAttrIfChanged(glow, 'r', (18 + 26 * fk + 8 * lv).toFixed(1));
      const ear = earRef.current;
      if (ear) {
        setAttrIfChanged(ear, 'transform', `translate(${(a.x * s + 9).toFixed(1)} ${(a.y * s - 12).toFixed(1)})`);
        setAttrIfChanged(ear, 'opacity', p.listen?.live ? (p.listen.muted ? '0.35' : (0.55 + 0.45 * lv).toFixed(2)) : '0');
      }
    }

    // companion (follows with a little lag)
    const c = companionRef.current;
    if (c) {
      const target = { x: L.lumen.x - 34 * L.facing, y: L.lumen.y - 52 };
      const k = p.reducedMotion ? 1 : 1 - Math.pow(0.5, dt / 120);
      L.companion = { x: L.companion.x + (target.x - L.companion.x) * k, y: L.companion.y + (target.y - L.companion.y) * k };
      if (Math.abs(L.companion.x - target.x) > 0.3 || Math.abs(L.companion.y - target.y) > 0.3) busy = true;
      setIfChanged(companionSvgRef.current?.style, 'transform', `translate3d(${(L.companion.x - SPRITE_BOX.x).toFixed(1)}px, ${(L.companion.y - SPRITE_BOX.y).toFixed(1)}px, 0)`);
      setIfChanged(c.style, 'opacity', String(L.opacity));
    }

    // camera
    const base = playZoom(vw, vh);
    const target: Camera = p.mapOpen
      ? { ...MAP_CENTER, zoom: mapZoom(vw, vh) }
      : L.walk?.sky
        ? skyFrame(L.walk.points[0] ?? L.lumen, L.walk.to, base * L.userZoom, vw, vh, p.pad)
        : L.free && L.cam
          ? { x: L.cam.x, y: L.cam.y, zoom: base * L.userZoom }
          : frameScene(L.walk && !L.walk.fade ? L.walk.to : L.lumen, p.interest, base * L.userZoom, vw, vh, p.pad);
    const from = L.cam ?? target;
    // Zoom hysteresis: re-rastering the world art at a new scale is the costliest thing a frame can do, so small
    // framing changes keep the current zoom and only pan (the map and sky-bridges still zoom).
    // The comparison is with the zoom the camera is heading for (not the one it has reached mid-ease), and a new
    // viewport size always reframes (the first frame may have used the placeholder size).
    const sizeKey = `${vw}x${vh}`;
    const resized = L.camSize !== sizeKey;
    L.camSize = sizeKey;
    const goal = L.zoomGoal;
    if (goal !== null && !resized && !p.mapOpen && !L.walk?.sky && Math.abs(target.zoom - goal) < goal * ZOOM_HYSTERESIS) {
      target.zoom = goal;
    }
    L.zoomGoal = target.zoom;
    const cam = clampCamera(easeCamera(from, target, dt, p.reducedMotion || !L.cam, p.mapOpen ? 220 : 150));
    const moved = !L.cam || cam.x !== L.cam.x || cam.y !== L.cam.y || cam.zoom !== L.cam.zoom;
    L.cam = cam;
    if (moved) {
      busy = true;
      const layer = layerRef.current;
      if (layer) {
        layer.style.transform = layerTransform(cam, vw, vh);
        // --inv restyles every counter-scaled control: write it only when the zoom changed.
        setInv(overlayRef.current, uiScale(vw, vh) / cam.zoom);
      }
      const sky = skyRef.current;
      if (sky) sky.style.transform = `translate3d(${(-cam.x * 0.04).toFixed(1)}px, ${(-cam.y * 0.03).toFixed(1)}px, 0) scale(1.12)`;
    }
    if (moved || L.pinDirty) {
      L.pinDirty = false;
      try {
        pinEdges();
      } catch {
        // Pins are a nicety: never let one stop the camera.
      }
    }
    L.raf = busy ? requestAnimationFrame((tt) => frame.current(tt)) : 0;
  };

  const kick = (): void => {
    const L = live.current;
    if (L.raf) return;
    L.last = 0;
    L.raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame((t) => frame.current(t)) : 0;
  };

  useEffect(() => {
    const L = live.current;
    return () => {
      if (L.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(L.raf);
      L.raf = 0;
    };
  }, []);

  // First paint (and every resize / map change): place the camera without waiting for a frame.
  useLayoutEffect(() => {
    const L = live.current;
    if (!L.cam) {
      const base = playZoom(size.width, size.height);
      L.cam = frameScene(L.lumen, props.interest, base, size.width, size.height, props.pad);
      L.companion = { x: L.lumen.x - 34, y: L.lumen.y - 52 };
      const layer = layerRef.current;
      if (layer) {
        layer.style.transform = layerTransform(L.cam, size.width, size.height);
        setInv(overlayRef.current, uiScale(size.width, size.height) / L.cam.zoom);
      }
    }
    // The overlay may have new stones (or the HUD a new height): re-pin on the next frame.
    unpinStale();
    L.pinDirty = true;
    kick();
  });

  // A notice (Lumen's tip, a moment) or a board appearing anywhere in the game re-pins too: pins step around them.
  useEffect(() => {
    const root = viewRef.current?.closest('[data-testid="game-world"]');
    if (!root || typeof MutationObserver !== 'function') return undefined;
    const L = live.current;
    const mo = new MutationObserver(() => {
      L.pinDirty = true;
      kick();
    });
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------------ world events
  const moveSeq = game.move?.seq ?? 0;
  useEffect(() => {
    const m = live.current.props.game.move;
    const L = live.current;
    if (!m) return;
    const wnow = live.current.props.world;
    const to = standPos(wnow, m.to);
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const walkable = m.via === 'bridge' || m.via === 'back' || m.via === 'sky';
    if (walkable && !live.current.props.reducedMotion) {
      const pts = walkPolyline(wnow, m.from, m.to, Math.min(46, 10 + 3.5 * m.cost), m.via as 'bridge' | 'back' | 'sky');
      pts[0] = { ...L.lumen }; // redirect from wherever Lumen is now
      const dur = walkDurationMs(m.cost, m.via === 'back' ? 'back' : m.via === 'sky' ? 'sky' : 'bridge');
      L.walk = { points: pts, start: now, dur, fade: false, to, sky: m.via === 'sky' };
      if (m.via !== 'back') sparks(pts, dur);
      if (m.via === 'bridge') pushIn(to, dur);
    } else {
      L.walk = { points: [L.lumen, to], start: now, dur: live.current.props.reducedMotion ? 240 : FADE_MS, fade: true, to };
    }
    L.free = false;
    setFree(false);
    kick();
  }, [moveSeq]);

  const flareSeq = game.flare?.seq ?? 0;
  useEffect(() => {
    const f = live.current.props.game.flare;
    if (!f) return;
    const pulse = live.current.props.pulse;
    // In time with the sound: a strum on screen lights when its plan is heard; a heard strum lights at once.
    const due = !f.heard && pulse && Math.abs(pulse.at - f.at) < 1500 ? pulse.at + Math.max(0, pulse.lead) * 1000 : f.at;
    // ... but never later than the acknowledgement budget allows (a strum is acknowledged within 100 ms).
    live.current.flareStart = Math.min(due, f.at + FLARE_ACK_MAX_MS);
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    // The rings ride the sound itself (its planned time), so they spread as the chord rings out.
    rings(live.current.walk && !live.current.walk.fade ? live.current.walk.to : live.current.lumen, due - now);
    kick();
  }, [flareSeq]);

  const tiltSeq = game.tilt;
  useEffect(() => {
    if (tiltSeq === 0) return;
    live.current.tiltStart = typeof performance !== 'undefined' ? performance.now() : 0;
    kick();
  }, [tiltSeq]);

  // A world change without a move (load, replay): snap Lumen to its place.
  const placeKey = `${world.lumen.island}:${world.lumen.stone ?? ''}`;
  useEffect(() => {
    const L = live.current;
    if (!L.walk) {
      L.lumen = standPos(live.current.props.world, live.current.props.world.lumen);
      kick();
    }
  }, [placeKey]);

  useEffect(() => kick(), [mapOpen, size.width, size.height, reducedMotion, props.pad?.top, props.pad?.bottom]);

  // ------------------------------------------------------------------ handle (keyboard pan, recentre)
  useEffect(() => {
    if (!props.handle) return undefined;
    const h = props.handle;
    h.current = {
      pan(dx, dy) {
        const L = live.current;
        if (!L.cam) return;
        L.free = true;
        setFree(true);
        L.cam = clampCamera({ ...L.cam, x: L.cam.x + dx / L.cam.zoom, y: L.cam.y + dy / L.cam.zoom });
        const layer = layerRef.current;
        if (layer) layer.style.transform = layerTransform(L.cam, L.size.width, L.size.height);
        L.pinDirty = true;
        kick();
      },
      recenter() {
        live.current.free = false;
        live.current.userZoom = 1;
        setFree(false);
        kick();
      },
    };
    return () => {
      h.current = null;
    };
  }, [props.handle]);

  // Keyboard focus on a control outside the view (the view clips, it never scrolls): bring it into view, so the focus
  // is never hidden (WCAG 2.4.11).
  const onFocusIn = (e: ReactFocusEvent<HTMLDivElement>): void => {
    const view = viewRef.current;
    const el = e.target as HTMLElement;
    // Only the world's own controls move with the camera (the HUD, the controller and the bubble never do).
    if (!view || el === view || live.current.props.mapOpen || !layerRef.current?.contains(el)) return;
    // Only keyboard focus (a tap focuses the button too, and moving it under the finger would lose the click).
    try {
      if (!el.matches(':focus-visible')) return;
    } catch {
      return;
    }
    const v = view.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // Clear of the HUD's measured top and bottom too: a stone under the controller is hidden as well.
    const m = 12;
    const top = v.top + (live.current.props.pad?.top ?? 0) + m;
    const bottom = v.bottom - (live.current.props.pad?.bottom ?? 0) - m;
    if (r.left >= v.left + m && r.right <= v.right - m && r.top >= top && r.bottom <= bottom) return;
    props.handle?.current?.pan(r.left + r.width / 2 - (v.left + v.width / 2), r.top + r.height / 2 - (top + bottom) / 2);
  };

  // ------------------------------------------------------------------ pointer: drag to look, pinch to zoom
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ startDist: number; startZoom: number; moved: boolean; origin: Point } | null>(null);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if ((e.target as Element).closest('button, a, input, [role="dialog"]')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety
    }
    const pts = [...pointers.current.values()];
    gesture.current = {
      startDist: pts.length >= 2 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : 0,
      startZoom: live.current.userZoom,
      moved: false,
      origin: { x: e.clientX, y: e.clientY },
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !gesture.current) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    const L = live.current;
    if (!L.cam) return;
    const pts = [...pointers.current.values()];
    if (pts.length >= 2 && gesture.current.startDist > 0) {
      const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      const f = d / gesture.current.startDist;
      gesture.current.moved = true;
      if (L.props.mapOpen) {
        if (f > 1.35) L.props.onMapChange(false);
        return;
      }
      const uz = Math.max(MAP_PINCH_FRACTION * 0.9, Math.min(2.2, gesture.current.startZoom * f));
      if (uz < MAP_PINCH_FRACTION) {
        L.userZoom = 1;
        L.props.onMapChange(true);
        return;
      }
      L.userZoom = uz;
      L.free = true;
      setFree(true);
      kick();
      return;
    }
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    if (!gesture.current.moved && Math.hypot(next.x - gesture.current.origin.x, next.y - gesture.current.origin.y) < 6) return;
    gesture.current.moved = true;
    L.free = true;
    setFree(true);
    L.cam = clampCamera({ ...L.cam, x: L.cam.x - dx / L.cam.zoom, y: L.cam.y - dy / L.cam.zoom });
    const layer = layerRef.current;
    if (layer) layer.style.transform = layerTransform(L.cam, L.size.width, L.size.height);
        L.pinDirty = true;
    kick();
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) gesture.current = null;
  };

  // Wheel: scroll pans, ctrl / pinch-trackpad zooms (non-passive so the page itself never zooms).
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent): void => {
      const L = live.current;
      if (!L.cam) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        if (L.props.mapOpen) {
          if (e.deltaY < -4) L.props.onMapChange(false);
          return;
        }
        const uz = L.userZoom * Math.exp(-e.deltaY * 0.01);
        if (uz < MAP_PINCH_FRACTION) {
          L.userZoom = 1;
          L.props.onMapChange(true);
          return;
        }
        const rect = el.getBoundingClientRect();
        const base = playZoom(L.size.width, L.size.height);
        const z = base * Math.min(2.2, uz);
        L.cam = zoomAbout(L.cam, { x: e.clientX - rect.left, y: e.clientY - rect.top }, z, L.size.width, L.size.height);
        L.userZoom = Math.min(2.2, uz);
      } else {
        L.cam = clampCamera({ ...L.cam, x: L.cam.x + e.deltaX / L.cam.zoom, y: L.cam.y + e.deltaY / L.cam.zoom });
      }
      L.free = true;
      setFree(true);
      const layer = layerRef.current;
      if (layer) {
        layer.style.transform = layerTransform(L.cam, L.size.width, L.size.height);
        setInv(overlayRef.current, uiScale(L.size.width, L.size.height) / L.cam.zoom);
      }
      L.pinDirty = true;
      kick();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewRef]);

  const hummerFriend = isFriend(world, HUMMER_CREATURE);
  // G2: the Color Garden's Bloomwing follows Lumen too once befriended (drawn beside the Hummer).
  const bloomFriend = isFriend(world, 'bloomwing');
  const friend = hummerFriend || bloomFriend;
  const lumenBox = spriteBox('lumen-idle', { x: 0, y: 0 }, SCALE.lumen);
  const hummerBox = spriteBox('hummer-awake', { x: 0, y: 0 }, SCALE.hummer * 0.8);

  return (
    <div
      ref={viewRef}
      role="group"
      aria-roledescription="game world"
      aria-label={props.label}
      className="relative h-full min-h-0 w-full touch-none overflow-clip select-none"
      onFocus={onFocusIn}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="world-view"
      data-map={mapOpen}
      data-free={free}
      data-motion={reducedMotion ? 'reduced' : 'full'}
    >
      {/* parallax sky */}
      <div ref={skyRef} aria-hidden="true" className="pointer-events-none absolute -inset-[8%] will-change-transform">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_30%,#1d3a4a_0%,#10233a_45%,#08111f_100%)]" />
        <img src={`${KIT.replace('game-kit.svg', 'sky.svg')}`} alt="" draggable={false} className="absolute inset-0 size-full object-cover opacity-80" />
        <img src={`${KIT.replace('game-kit.svg', 'far-peaks.svg')}`} alt="" draggable={false} className="absolute inset-x-0 bottom-[8%] h-[70%] w-full object-cover object-bottom opacity-40" />
      </div>
      <div ref={pushRef} className="absolute inset-0">
      <div
        ref={layerRef}
        className="absolute top-0 left-0 origin-top-left will-change-transform"
        style={{ width: 0, height: 0 } as CSSProperties}
        data-testid="world-layer"
      >
        {props.art}
        <div ref={fxRef} aria-hidden="true" className="pointer-events-none absolute top-0 left-0" data-testid="world-fx" />
        {/* Lumen and its companion: small SVGs moved from requestAnimationFrame by CSS transforms */}
        {friend ? (
          <svg ref={companionSvgRef} aria-hidden="true" className={SPRITE_SVG} width={SPRITE_BOX.w} height={SPRITE_BOX.h} viewBox={SPRITE_VIEWBOX}>
            <g ref={companionRef} data-testid="companion">
              <g className="lively:animate-bob">
                <circle cx={0} cy={-14} r={20} fill="url(#gk-glow)" opacity={0.55} />
                {hummerFriend ? <use href={`${KIT}#hummer-awake`} {...hummerBox} /> : null}
                {bloomFriend ? (
                  <use href={`${KIT.replace('game-kit.svg', 'isl-garden.svg')}#bloomwing-awake`} {...spriteBox('hummer-awake', { x: hummerFriend ? -30 : 0, y: hummerFriend ? 18 : 0 }, SCALE.hummer * 0.8)} data-companion="bloomwing" />
                ) : null}
              </g>
            </g>
          </svg>
        ) : null}
        <svg ref={lumenSvgRef} aria-hidden="true" className={SPRITE_SVG} width={SPRITE_BOX.w} height={SPRITE_BOX.h} viewBox={SPRITE_VIEWBOX}>
          <g ref={lumenRef} data-testid="lumen" data-pose="idle">
            <ellipse cx={0} cy={4} rx={16} ry={4} fill="#050a14" opacity={0.35} />
            <circle ref={glowRef} cx={LUMEN_LANTERN.idle.x * SCALE.lumen} cy={LUMEN_LANTERN.idle.y * SCALE.lumen} r={18} fill="url(#gk-glow)" />
            <use ref={lumenUseRef} href={lumenHref('idle')} {...lumenBox} />
            {/* The listening ear on the lantern (ADR 0016): glows with the input level while the microphone is live. */}
            <g ref={earRef} opacity={0} data-testid="lumen-ear" fill="none" stroke="#f3d595" strokeWidth={1.6} strokeLinecap="round">
              <path d="M-2.5 -3 a3.2 3.2 0 1 1 4.6 2.9 c-1.4 0.8 -1.4 2.1 -2.6 2.6" />
              <path d="M4.5 -6 a7 7 0 0 1 0 9" opacity={0.8} />
              <path d="M7.5 -8.5 a10.5 10.5 0 0 1 0 14" opacity={0.55} />
            </g>
          </g>
        </svg>
        {/* --inv lives here, not on the layer: a zoom then restyles only the controls, never the world art. */}
        <div ref={overlayRef} className={cx('absolute top-0 left-0', mapOpen ? 'pointer-events-auto' : undefined)} style={{ '--inv': 1 } as CSSProperties} data-testid="world-overlay">
          {props.overlay}
        </div>
      </div>
      </div>
      {props.hud}
    </div>
  );
}

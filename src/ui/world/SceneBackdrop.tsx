import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { cx } from '../components';
import { ART_BASE } from './classes';
import type { RegionPalette } from './model';

/**
 * The far scenery behind the playable scene, full-bleed: a region-coloured sky gradient, stars and astronomical
 * linework, the region's distant silhouettes (crossfaded ≤ 450 ms when the harmonic region changes), a mist tint and
 * the shared midground (cliff, waterfall, arches, bridge). Purely decorative: aria-hidden, no pointer events.
 * Desktop widths reveal more of the same panorama (the art is 1600×1000, cropped by object-cover).
 */
export function SceneBackdrop({ region }: { region: RegionPalette }): ReactElement {
  // Keep the previous region underneath while the new one fades in.
  const [layers, setLayers] = useState<{ prev: RegionPalette | null; curr: RegionPalette }>({ prev: null, curr: region });
  useEffect(() => {
    setLayers((l) => (l.curr.id === region.id ? l : { prev: l.curr, curr: region }));
  }, [region]);

  const sky = (r: RegionPalette) => ({
    backgroundImage: `linear-gradient(180deg, ${r.skyTop} 0%, ${r.skyMid} 46%, ${r.skyLow} 70%, #0b1424 96%)`,
  });

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-night" data-region={region.id}>
      {layers.prev ? <div className="absolute inset-0" style={sky(layers.prev)} /> : null}
      <div key={`sky-${layers.curr.id}`} className="absolute inset-0 lively:animate-scene-fade" style={sky(layers.curr)} />
      <img
        src={`${ART_BASE}sky.svg`}
        alt=""
        className="absolute inset-0 size-full object-cover object-[50%_30%] lively:animate-drift"
        draggable={false}
      />
      {layers.prev ? (
        <img
          src={`${ART_BASE}far-${layers.prev.silhouette}.svg`}
          alt=""
          className="absolute inset-0 size-full object-cover object-[50%_30%]"
          draggable={false}
        />
      ) : null}
      <img
        key={`far-${layers.curr.id}`}
        src={`${ART_BASE}far-${layers.curr.silhouette}.svg`}
        alt=""
        data-silhouette={layers.curr.silhouette}
        className="absolute inset-0 size-full object-cover object-[50%_30%] lively:animate-scene-fade"
        draggable={false}
      />
      <div
        className="absolute inset-0 mix-blend-soft-light"
        style={{
          backgroundImage: `linear-gradient(180deg, transparent 38%, ${region.mist}66 58%, transparent 82%)`,
        }}
      />
      <img
        src={`${ART_BASE}mid-${region.id}.svg`}
        alt=""
        className="absolute inset-0 size-full object-cover object-[50%_30%]"
        draggable={false}
      />
      {/* Edge vignette keeps the eye on the instrument and the constellation. */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,transparent_45%,rgb(7_13_24/0.55)_100%)]" />
    </div>
  );
}

/** Fine paper grain over the whole scene (decorative, very low opacity). */
export function PaperGrain({ className }: { className?: string }): ReactElement {
  return (
    <div
      aria-hidden="true"
      className={cx('pointer-events-none absolute inset-0 z-40 opacity-[0.10] mix-blend-overlay', className)}
      style={{ backgroundImage: `url(${ART_BASE}grain.svg)`, backgroundSize: '256px 256px' }}
    />
  );
}

/** Foreground fronds framing the instrument (behind the wood, in front of the island). */
export function ForegroundFronds(): ReactElement {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] h-[62%]">
      <img
        src={`${ART_BASE}fronds-left.svg`}
        alt=""
        draggable={false}
        className="absolute bottom-0 -left-[4%] h-full max-h-[34rem] w-auto max-w-[52%] object-contain object-left-bottom"
      />
      <img
        src={`${ART_BASE}fronds-right.svg`}
        alt=""
        draggable={false}
        className="absolute -right-[4%] bottom-0 h-full max-h-[34rem] w-auto max-w-[52%] object-contain object-right-bottom"
      />
    </div>
  );
}

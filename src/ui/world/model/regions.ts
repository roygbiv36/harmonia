/**
 * Harmonic regions (docs/CREATIVE-DIRECTION.md "Each harmonic region has a distinct palette and silhouette, not a
 * different UI template"). A region is chosen deterministically from the current chord's intended root pitch class,
 * so every shape of one root family (E, Em, Em7, E7) lives in the same place, and slash chords belong to their root
 * (G/B is a G-region chord). Pure data and functions; no React.
 */
import type { PitchClass, Voicing } from '../../../domain';

/** Distant-silhouette variant: one runtime SVG per variant in public/art/far-<id>.svg. */
export type SilhouetteId = 'peaks' | 'arches' | 'terraces' | 'mesas' | 'domes' | 'spires';

export type RegionId = 'moss' | 'rose' | 'lantern' | 'tide' | 'ivory' | 'violet';

export interface RegionPalette {
  id: RegionId;
  /** Chapter label shown in the top bar (display serif). */
  name: string;
  silhouette: SilhouetteId;
  /** Sky gradient, top → horizon. */
  skyTop: string;
  skyMid: string;
  skyLow: string;
  /** Light of the central chord body and lanterns. Amber family: amber always signals sound. */
  glow: string;
  /** Region accent for paths and rims (never the only cue). */
  accent: string;
  /** Mist tint laid over the distant silhouettes. */
  mist: string;
}

export const REGIONS: Readonly<Record<RegionId, RegionPalette>> = {
  moss: {
    id: 'moss',
    name: 'Moss Hollow',
    silhouette: 'peaks',
    skyTop: '#07111e',
    skyMid: '#113036',
    skyLow: '#2a5a52',
    glow: '#e6b86b',
    accent: '#8fc4a2',
    mist: '#9ec9b4',
  },
  rose: {
    id: 'rose',
    name: 'Rose Dusk',
    silhouette: 'arches',
    skyTop: '#0c0f22',
    skyMid: '#2a2340',
    skyLow: '#6b3f55',
    glow: '#efb67c',
    accent: '#e9a3af',
    mist: '#e3b5be',
  },
  lantern: {
    id: 'lantern',
    name: 'Lantern Terraces',
    silhouette: 'terraces',
    skyTop: '#0a1222',
    skyMid: '#1b2e4b',
    skyLow: '#5a4a3a',
    glow: '#f1cd8e',
    accent: '#f1cd8e',
    mist: '#e8cfa0',
  },
  tide: {
    id: 'tide',
    name: 'Tidewater Reach',
    silhouette: 'mesas',
    skyTop: '#06131f',
    skyMid: '#123a4a',
    skyLow: '#2d6c6b',
    glow: '#e6b86b',
    accent: '#8cc9d0',
    mist: '#a8d4d8',
  },
  ivory: {
    id: 'ivory',
    name: 'Ivory Observatory',
    silhouette: 'domes',
    skyTop: '#0b1424',
    skyMid: '#24324a',
    skyLow: '#5c6670',
    glow: '#f4e9d6',
    accent: '#f4e9d6',
    mist: '#dcd3c2',
  },
  violet: {
    id: 'violet',
    name: 'Violet Spires',
    silhouette: 'spires',
    skyTop: '#0b0f24',
    skyMid: '#272448',
    skyLow: '#4e4470',
    glow: '#e6b86b',
    accent: '#c3b4e6',
    mist: '#c8bee0',
  },
};

/**
 * Pitch class → region, C = 0. The catalog's roots (C, D, E, G, A, B) each get their own region; the other pitch
 * classes join a neighbouring root so any future voicing still lands somewhere deterministic.
 */
export const PITCH_CLASS_REGION: readonly RegionId[] = [
  'ivory', // C
  'violet', // C♯/D♭
  'rose', // D
  'rose', // D♯/E♭
  'moss', // E
  'ivory', // F
  'violet', // F♯/G♭
  'lantern', // G
  'lantern', // G♯/A♭
  'tide', // A
  'tide', // A♯/B♭
  'violet', // B
];

export function regionForPitchClass(pc: PitchClass): RegionPalette {
  const index = ((Math.trunc(pc) % 12) + 12) % 12;
  return REGIONS[PITCH_CLASS_REGION[index] ?? 'moss'];
}

/** The region of a voicing: by its intended root (never by the bass note). */
export function regionForVoicing(v: Pick<Voicing, 'rootPc'>): RegionPalette {
  return regionForPitchClass(v.rootPc);
}

/** CSS custom properties for the scene root (consumed as bg-(--region-sky-top) etc. and by the @theme slots). */
export function regionStyle(region: RegionPalette): Record<string, string> {
  return {
    '--color-region-sky-top': region.skyTop,
    '--color-region-sky-mid': region.skyMid,
    '--color-region-sky-low': region.skyLow,
    '--color-region-glow': region.glow,
    '--color-region-accent': region.accent,
    '--color-region-mist': region.mist,
  };
}

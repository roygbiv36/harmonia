import type { ReactElement } from 'react';
import { useApp } from '../../app';
import type { DiscoveryMarkerId } from '../../catalog';
import { Banner } from '../components';

/** Gentle, hedged wording for each one-time discovery marker (never points or streaks). */
export const MARKER_TEXT: Readonly<Record<DiscoveryMarkerId, string>> = {
  'first-sound': 'First sound — you heard a chord ring out.',
  'first-contrast': 'First contrast — you heard two chords side by side.',
  'first-common-tone-transition': 'First common-tone change — you moved to a chord that keeps notes from the last one.',
  'first-phrase': 'First phrase — you saved a short sequence of chords.',
};

/** Dismissible note for a newly awarded discovery marker (state.newMarker). Renders nothing otherwise. */
export function MarkerNote(): ReactElement | null {
  const { state, actions } = useApp();
  if (state.newMarker === null) return null;
  return (
    <Banner tone="info" onDismiss={actions.dismissMarker}>
      <span className="font-semibold">Discovery: </span>
      {MARKER_TEXT[state.newMarker]}
    </Banner>
  );
}

/** Shared test harness for the practice overlays (tests only). */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect } from 'vitest';
import { AppProvider, useApp } from '../../../app';
import type { AppActions } from '../../../app';
import { createTestServices, type TestServices } from '../../../app/testing';
import { midiToFrequency } from '../../../domain';
import type { PitchEstimate } from '../../../practice';
import { NotePracticeOverlay } from './NotePracticeOverlay';
import { PracticeOverlay } from './PracticeOverlay';

function ActionsProbe({ onActions }: { onActions: (a: AppActions) => void }) {
  onActions(useApp().actions);
  return null;
}

function StatusProbe() {
  const { state } = useApp();
  return <p data-testid="app-status">{state.status}</p>;
}

/** Renders both practice overlays inside a test AppProvider and waits for storage to load. */
export async function renderSheets(services: TestServices = createTestServices()) {
  let actions: AppActions | null = null;
  const user = userEvent.setup();
  render(
    <AppProvider services={services} registerPwa={false}>
      <ActionsProbe onActions={(a) => (actions = a)} />
      <StatusProbe />
      <button type="button">Opener</button>
      <PracticeOverlay />
      <NotePracticeOverlay />
    </AppProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('app-status')).toHaveTextContent('ready'));
  return { services, user, actions: () => actions! };
}

/** A confident pitched estimate `cents` away from `midi`. */
export function pitched(midi: number, cents = 0): PitchEstimate {
  return { frequency: midiToFrequency(midi) * 2 ** (cents / 1200), confidence: 0.97, rms: 0.1, kind: 'pitched' };
}

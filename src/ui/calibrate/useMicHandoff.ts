/**
 * Hand the microphone between the app's listening and calibration: calibration pauses the app's listening while it
 * listens (so the game does not react to calibration strums) and resumes it afterwards if it was on.
 */
import { useMemo, useRef } from 'react';
import { useApp } from '../../app';

export function useMicHandoff(): { onMicStart: () => void; onMicEnd: () => void } {
  const { state, actions } = useApp();
  const live = state.listening.status === 'live' || state.listening.status === 'starting';
  const liveRef = useRef(live);
  liveRef.current = live;
  const wasLive = useRef(false);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  return useMemo(
    () => ({
      onMicStart: () => {
        wasLive.current = liveRef.current;
        if (wasLive.current) actionsRef.current.stopListening();
      },
      onMicEnd: () => {
        if (!wasLive.current) return;
        wasLive.current = false;
        void actionsRef.current.startListening();
      },
    }),
    [],
  );
}

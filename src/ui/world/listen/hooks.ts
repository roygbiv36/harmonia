import { useEffect, useRef } from 'react';
import { useApp } from '../../../app';
import type { ListenFocus } from '../../../app';
import type { ListenEvent } from '../../../audio/listen';

/**
 * Tell the one app listener what this scene expects (ADR 0016). Small candidate sets keep the main thread light.
 * The focus is cleared when the scene unmounts. Pass null to leave the default (the current chord).
 */
export function useListenFocus(focus: ListenFocus | null): void {
  const { actions } = useApp();
  const key = focus ? JSON.stringify(focus) : '';
  useEffect(() => {
    actions.setListenFocus(key ? (JSON.parse(key) as ListenFocus) : null);
  }, [actions, key]);
  useEffect(() => () => actions.setListenFocus(null), [actions]);
}

/** Subscribe to the raw listener events while mounted (the handler may change between renders). */
export function useListenEvents(handler: (e: ListenEvent) => void): void {
  const { actions } = useApp();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => actions.subscribeListen((e) => ref.current(e)), [actions]);
}

/** True while listening is live (the learner's guitar drives the scene). */
export function useListeningLive(): boolean {
  return useApp().state.listening.status === 'live';
}

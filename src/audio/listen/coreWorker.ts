/// <reference lib="webworker" />
/**
 * Dedicated Worker running ListenerCore off the main thread (see coreProtocol.ts). It holds no microphone and
 * stores no audio: blocks arrive, are analysed in the core's ring buffer and dropped, exactly as in-thread.
 */
import { ListenerCore } from './core';
import type { CoreCommand, CoreReply } from './coreProtocol';

declare const self: DedicatedWorkerGlobalScope;

const scope = self;
let core: ListenerCore | null = null;
const post = (m: CoreReply): void => scope.postMessage(m);

scope.onmessage = (e: MessageEvent<CoreCommand>) => {
  const m = e.data;
  if (m.type === 'init') {
    core = new ListenerCore({
      sampleRate: m.sampleRate,
      config: m.config,
      onEvent: (event) => post({ type: 'event', event, tuningCents: core?.tuningCents ?? null }),
    });
    post({ type: 'ready' });
    return;
  }
  if (!core) return;
  switch (m.type) {
    case 'push':
      core.push(m.block, m.t);
      break;
    case 'expectation':
      core.setExpectation(m.voicing);
      break;
    case 'candidates':
      core.setCandidates(m.ids);
      break;
    case 'mute-during':
      core.muteDuring(m.from, m.to);
      break;
    case 'muted':
      core.setMuted(m.muted);
      break;
    case 'tuner':
      core.setTunerMode(m.on);
      break;
    case 'reset':
      core.reset();
      break;
    case 'personal':
      core.setPersonalModel(m.model);
      break;
  }
};

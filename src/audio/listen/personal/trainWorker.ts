/// <reference lib="webworker" />
/**
 * Dedicated Worker that trains the personal chord model off the main thread. It receives feature vectors (never
 * audio), trains, and posts the model back. Nothing is stored or sent anywhere from here.
 */
import { trainPersonalModel } from './train';
import type { TrainCommand, TrainReply } from './trainProtocol';

declare const self: DedicatedWorkerGlobalScope;
const scope = self;
const post = (m: TrainReply): void => scope.postMessage(m);

scope.onmessage = (e: MessageEvent<TrainCommand>) => {
  const m = e.data;
  if (m.type !== 'train') return;
  try {
    const result = trainPersonalModel(m.examples, {
      ...m.options,
      onProgress: (epoch, epochs, loss) => {
        if (epoch % 5 === 0 || epoch === epochs) post({ type: 'progress', epoch, epochs, loss });
      },
    });
    post({ type: 'done', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

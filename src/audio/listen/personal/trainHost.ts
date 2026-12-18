/**
 * Train the personal model in a Web Worker when one is available, otherwise on the main thread (tests, old
 * browsers). Resolves with the trained model and its held-out metrics.
 */
import { trainPersonalModel, type LabeledExample, type TrainOptions, type TrainResult } from './train';
import type { TrainCommand, TrainReply } from './trainProtocol';

export interface TrainHostOptions {
  options?: Partial<Omit<TrainOptions, 'onProgress' | 'now'>>;
  onProgress?: (epoch: number, epochs: number) => void;
  /** Worker factory; false forces the main thread. Default: a module worker when Worker exists. */
  worker?: false | (() => Worker);
}

function defaultWorker(): Worker {
  return new Worker(new URL('./trainWorker.ts', import.meta.url), { type: 'module', name: 'harmonia-personal-train' });
}

export function trainInBackground(examples: readonly LabeledExample[], host: TrainHostOptions = {}): Promise<TrainResult> {
  const plain = examples.map((e) => ({ features: Array.from(e.features), label: e.label }));
  const inThread = (): Promise<TrainResult> =>
    new Promise((resolve, reject) => {
      // Yield once so the UI can paint "training…" first.
      setTimeout(() => {
        try {
          resolve(trainPersonalModel(plain, { ...host.options, onProgress: (e, n) => host.onProgress?.(e, n) }));
        } catch (err) {
          reject(err);
        }
      }, 0);
    });
  const make = host.worker === false ? null : (host.worker ?? (typeof Worker !== 'undefined' ? defaultWorker : null));
  if (!make) return inThread();
  let worker: Worker;
  try {
    worker = make();
  } catch {
    return inThread();
  }
  return new Promise<TrainResult>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      worker.terminate();
      fn();
    };
    worker.onmessage = (e: MessageEvent<TrainReply>) => {
      const m = e.data;
      if (m.type === 'progress') host.onProgress?.(m.epoch, m.epochs);
      else if (m.type === 'done') finish(() => resolve(m.result));
      else finish(() => reject(new Error(m.message)));
    };
    worker.onerror = (ev) => {
      ev.preventDefault?.();
      // The worker could not run (CSP, bundling): train here instead.
      finish(() => void inThread().then(resolve, reject));
    };
    const cmd: TrainCommand = { type: 'train', examples: plain, ...(host.options ? { options: host.options } : {}) };
    worker.postMessage(cmd);
  });
}

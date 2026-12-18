/** Messages between the main thread and the personal-model training worker (trainWorker.ts). */
import type { TrainOptions, TrainResult } from './train';

export interface TrainExampleMessage {
  features: number[];
  label: string;
}

export type TrainCommand = { type: 'train'; examples: TrainExampleMessage[]; options?: Partial<Omit<TrainOptions, 'onProgress' | 'now'>> };

export type TrainReply =
  | { type: 'progress'; epoch: number; epochs: number; loss: number }
  | { type: 'done'; result: TrainResult }
  | { type: 'error'; message: string };

/**
 * Personal chord model (docs/adr/0019-personal-model-and-voice.md): a tiny MLP trained on the device, on the
 * learner's own strums, fused with the DSP verdicts. Accuracy is whatever was MEASURED on that learner's held-out
 * strums (model.metrics), shown with personalModelLabel().
 */
export * from './features';
export * from './model';
export * from './fusion';
export * from './registry';
export { trainPersonalModel, modelLabels, DEFAULT_TRAIN_OPTIONS, type LabeledExample, type TrainOptions, type TrainResult } from './train';
export { trainInBackground, type TrainHostOptions } from './trainHost';
export { stratifiedSplit, fitTemperature, chooseThreshold, NEVER_ACCEPT } from './calibration';
export { augment, DEFAULT_AUGMENT, type AugmentOptions } from './augment';
export * from './collect';

// Minimal Node built-in typings for scripts/audio (the project deliberately has no @types/node).
// Merges with the node:fs declarations in scripts/listen/node-shim.d.ts.
declare module 'node:fs' {
  export function mkdirSync(path: string, opts?: { recursive?: boolean }): void;
  export function statSync(path: string): { size: number };
  export function rmSync(path: string, opts?: { force?: boolean; recursive?: boolean }): void;
}
declare module 'node:child_process' {
  export function execFileSync(file: string, args: string[], opts?: { stdio?: 'pipe' | 'inherit' | 'ignore' }): Uint8Array;
}

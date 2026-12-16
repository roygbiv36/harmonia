/** A class-name part: falsy parts are skipped so conditionals read naturally (`cond && 'class'`). */
export type ClassPart = string | false | null | undefined | 0;

/**
 * Joins Tailwind class strings, skipping falsy parts and collapsing whitespace.
 * Tiny local replacement for the `classnames` package (no external dependency).
 */
export function cx(...parts: ClassPart[]): string {
  return parts
    .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fills in the people you haven't typed a value for.
 *
 * People you edited keep their value. Everyone else shares what's left evenly,
 * in whole units (paise for money, tenths for percent), with any leftover unit
 * going to the first of them, so the total always comes out exact. Only the
 * most recent n-1 edits are kept fixed, so someone is always free to absorb the
 * difference.
 */

export interface AllocationInput {
  /** Everyone in the split, in display order (payer first). */
  ids: string[];
  /** What was typed, per person. */
  typed: Record<string, string>;
  /** People who were edited, oldest first. */
  touched: string[];
  /** Amount to reach, in whole units (paise, or tenths of a percent). */
  totalUnits: number;
  /** Units per displayed 1.0 (100 for money, 10 for percent). */
  unitsPerOne: number;
}

export function pinnedIds(ids: string[], touched: string[]): string[] {
  const present = touched.filter((id) => ids.includes(id));
  // Keep at least one person free when there's more than one person.
  const max = Math.max(0, ids.length - 1);
  return present.slice(Math.max(0, present.length - max));
}

/** Records an edit: the person moves to the newest end of the list. */
export function touch(touched: string[], id: string): string[] {
  return [...touched.filter((t) => t !== id), id];
}

/** Returns each person's value in whole units. */
export function allocate({ ids, typed, touched, totalUnits, unitsPerOne }: AllocationInput): Record<string, number> {
  const pinned = new Set(pinnedIds(ids, touched));
  const out: Record<string, number> = {};
  let used = 0;
  for (const id of ids) {
    if (!pinned.has(id)) continue;
    const v = parseFloat(typed[id] ?? '');
    const units = Number.isFinite(v) && v > 0 ? Math.round(v * unitsPerOne) : 0;
    out[id] = units;
    used += units;
  }
  const free = ids.filter((id) => !pinned.has(id));
  const left = Math.max(0, totalUnits - used);
  if (free.length > 0) {
    const base = Math.floor(left / free.length);
    let extra = left - base * free.length;
    for (const id of free) {
      out[id] = base + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
    }
  }
  return out;
}

/** Shows a unit count the way people type it: 1250 paise -> "12.5". */
export function unitsToText(units: number, unitsPerOne: number): string {
  const v = units / unitsPerOne;
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(unitsPerOne >= 100 ? 2 : 1)));
}

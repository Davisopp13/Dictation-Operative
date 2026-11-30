import type { ItemReference } from './shared-items';

export type PileDropTarget =
  | { type: 'item'; ref: ItemReference }
  | { type: 'pile'; pileId: string };

export type PileDropPlan =
  | { action: 'create'; name: string; members: ItemReference[] }
  | { action: 'add'; pileId: string; members: ItemReference[] };

/** A predictable, collision-free starter name that invites an immediate rename. */
export function nextPileName(names: Iterable<string>) {
  const used = new Set(names);
  for (let number = 1; ; number++) {
    const candidate = `Pile ${number}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Keep gesture interpretation pure: persistence is still handled by the normal
 * pile create/membership commands, with their receipts and revisions. */
export function planPileDrop(
  source: ItemReference,
  target: PileDropTarget,
  pileNames: Iterable<string>,
): PileDropPlan | null {
  if (target.type === 'pile')
    return { action: 'add', pileId: target.pileId, members: [source] };
  if (source.kind === target.ref.kind && source.id === target.ref.id) return null;
  return {
    action: 'create',
    name: nextPileName(pileNames),
    // The item dropped onto remains first: this matches the visual stack.
    members: [target.ref, source],
  };
}

export function planPileSelection(
  refs: ItemReference[],
  target: { pileId: string } | null,
  pileNames: Iterable<string>,
): PileDropPlan | null {
  const members = [...new Map(refs.map((ref) => [`${ref.kind}:${ref.id}`, ref])).values()];
  if (!members.length) return null;
  return target
    ? { action: 'add', pileId: target.pileId, members }
    : { action: 'create', name: nextPileName(pileNames), members };
}

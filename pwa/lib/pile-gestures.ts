import type { ItemReference, SharedItem } from './shared-items';

type PileDropItem = Pick<SharedItem, 'ref' | 'piles'>;

export type PileDropTarget =
  | { type: 'item'; item: PileDropItem }
  | { type: 'pile'; pileId: string };

type CreatePilePlan = { action: 'create'; name: string; members: ItemReference[] };
type AddToPilePlan = { action: 'add'; pileId: string; members: ItemReference[] };

export type PileDropPlan = CreatePilePlan | AddToPilePlan;

export type PileDropChoice = {
  action: 'choose';
  create: CreatePilePlan;
  options: { pile: SharedItem['piles'][number]; add: AddToPilePlan | null }[];
};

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
  source: PileDropItem,
  target: PileDropTarget,
  pileNames: Iterable<string>,
): PileDropPlan | PileDropChoice | null {
  if (target.type === 'pile')
    return { action: 'add', pileId: target.pileId, members: [source.ref] };
  const item = target.item;
  if (source.ref.kind === item.ref.kind && source.ref.id === item.ref.id)
    return null;
  const create: CreatePilePlan = {
    action: 'create',
    name: nextPileName(pileNames),
    // The item dropped onto remains first: this matches the visual stack.
    members: [item.ref, source.ref],
  };
  if (!item.piles.length && !source.piles.length) return create;

  const options = new Map<string, PileDropChoice['options'][number]>();
  for (const pile of item.piles) {
    options.set(pile.id, {
      pile,
      add: { action: 'add', pileId: pile.id, members: [source.ref] },
    });
  }
  for (const pile of source.piles) {
    options.set(pile.id, {
      pile,
      add: options.has(pile.id)
        ? null
        : { action: 'add', pileId: pile.id, members: [item.ref] },
    });
  }
  return { action: 'choose', create, options: [...options.values()] };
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

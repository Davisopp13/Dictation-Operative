import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPileName, planPileDrop, planPileSelection } from '../lib/pile-gestures';

const note = { kind: 'text' as const, id: 'note' };
const receipt = { kind: 'image' as const, id: 'receipt' };
const errands = { id: 'errands', name: 'Errands', color: 'blue' };
const weekend = { id: 'weekend', name: 'Weekend', color: 'mint' };
const shared = { id: 'shared', name: 'Shared', color: 'paper' };
const noteCard = { ref: note, piles: [] };
const receiptCard = { ref: receipt, piles: [] };

void test('dragging one item onto another plans an atomic default-named pile', () => {
  assert.deepEqual(
    planPileDrop(noteCard, { type: 'item', item: receiptCard }, ['Pile 1']),
    { action: 'create', name: 'Pile 2', members: [receipt, note] },
  );
  assert.equal(planPileDrop(noteCard, { type: 'item', item: noteCard }, []), null);
});

void test('dropping cards with piles offers each destination and adds only the missing card', () => {
  assert.deepEqual(
    planPileDrop(
      { ref: note, piles: [weekend, shared] },
      { type: 'item', item: { ref: receipt, piles: [errands, shared] } },
      ['Pile 1'],
    ),
    {
      action: 'choose',
      create: { action: 'create', name: 'Pile 2', members: [receipt, note] },
      options: [
        {
          pile: errands,
          add: { action: 'add', pileId: 'errands', members: [note] },
        },
        { pile: shared, add: null },
        {
          pile: weekend,
          add: { action: 'add', pileId: 'weekend', members: [receipt] },
        },
      ],
    },
  );
});

void test('a pile on either card alone is enough to offer a choice', () => {
  const filedCard = { ref: receipt, piles: [errands] };
  const drops = [[noteCard, filedCard], [filedCard, noteCard]];
  for (const [source, target] of drops) {
    const plan = planPileDrop(source, { type: 'item', item: target }, []);
    assert.equal(plan?.action, 'choose');
    assert.deepEqual(plan.options, [
      {
        pile: errands,
        add: { action: 'add', pileId: 'errands', members: [note] },
      },
    ]);
  }
});

void test('dragging an item onto an existing pile uses its normal membership command', () => {
  assert.deepEqual(
    planPileDrop(noteCard, { type: 'pile', pileId: 'weekend' }, []),
    { action: 'add', pileId: 'weekend', members: [note] },
  );
});

void test('multi-select plans both new and existing pile destinations without duplicate references', () => {
  assert.deepEqual(
    planPileSelection([note, receipt, note], null, ['Pile 1', 'Pile 2']),
    { action: 'create', name: 'Pile 3', members: [note, receipt] },
  );
  assert.deepEqual(
    planPileSelection([note, receipt], { pileId: 'errands' }, []),
    { action: 'add', pileId: 'errands', members: [note, receipt] },
  );
  assert.equal(nextPileName(['Pile 1', 'Pile 3']), 'Pile 2');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPileName, planPileDrop, planPileSelection } from '../lib/pile-gestures';

const note = { kind: 'text' as const, id: 'note' };
const receipt = { kind: 'image' as const, id: 'receipt' };

void test('dragging one item onto another plans an atomic default-named pile', () => {
  assert.deepEqual(
    planPileDrop(note, { type: 'item', ref: receipt }, ['Pile 1']),
    { action: 'create', name: 'Pile 2', members: [receipt, note] },
  );
  assert.equal(planPileDrop(note, { type: 'item', ref: note }, []), null);
});

void test('dragging an item onto an existing pile uses its normal membership command', () => {
  assert.deepEqual(
    planPileDrop(note, { type: 'pile', pileId: 'weekend' }, []),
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

import assert from 'node:assert/strict';
import test from 'node:test';
import { manualOrderContents } from './manual-order-contents';

test('legacy DPD-only orders omit all optional fields, and an explicit zero amount survives', () => {
  assert.deepEqual(manualOrderContents([], '  ', ' '), {});
  assert.deepEqual(manualOrderContents([], '  ', '0,00'), { amountCents: 0 });
});

test('catalog items, free text and amount coexist without deriving a product price', () => {
  const items = [
    { id: 'mug', quantity: '3' },
    { id: 'bowl', quantity: 1 },
  ];
  assert.deepEqual(manualOrderContents(items, '  Ranka tapyta lėkštė  ', '12,30'), {
    items: [
      { id: 'mug', quantity: 3 },
      { id: 'bowl', quantity: 1 },
    ],
    description: 'Ranka tapyta lėkštė',
    amountCents: 1230,
  });
  assert.deepEqual(manualOrderContents([], '', '999999.99'), { amountCents: 99999999 });
});

test('invalid quantities and amounts cannot silently become an order', () => {
  for (const amount of ['-1', '1e2', '1,234', '1000000', 'NaN']) {
    assert.ok('error' in manualOrderContents([], '', amount));
  }
  for (const quantity of [0, -1, 1000, 1.5, '']) {
    assert.ok('error' in manualOrderContents([{ id: 'mug', quantity }], '', ''));
  }
});

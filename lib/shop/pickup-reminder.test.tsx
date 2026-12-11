import assert from 'node:assert/strict';
import test from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrderPickupReminder } from '@/app/admin/shop/OrderPickupReminder';
import type { ShopOrderView } from './commerce-contract';

test('the reminder button is available while a paid studio order awaits collection', () => {
  const ready = {
    status: 'paid',
    delivery: { method: 'studio' },
    fulfillmentStatus: 'ready_for_pickup',
  } as ShopOrderView;
  const render = (order: ShopOrderView) =>
    renderToStaticMarkup(
      <MantineProvider>
        <OrderPickupReminder
          order={order}
          disabled={false}
          reminder={{ send: async () => {}, sendingId: null, lastDelivery: null }}
        />
      </MantineProvider>,
    );
  const button = /Siųsti priminimą atsiimti/;
  assert.match(render(ready), button);
  assert.doesNotMatch(render({ ...ready, fulfillmentStatus: 'preparing' }), button);
  assert.doesNotMatch(render({ ...ready, fulfillmentStatus: 'fulfilled' }), button);
  assert.doesNotMatch(render({ ...ready, status: 'cancelled' }), button);
  assert.doesNotMatch(render({ ...ready, withdrawalRequestedAt: '2026-12-11T12:00:00Z' }), button);
  for (const method of ['parcel', 'courier'] as const) {
    assert.doesNotMatch(render({ ...ready, delivery: { ...ready.delivery, method } }), button);
  }
});

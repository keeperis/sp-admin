'use client';
import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useRef, useState } from 'react';
import { shopRequest } from '@/lib/shop/client';
import type {
  ShopNotificationList,
  ShopNotificationView,
  ShopOrderView,
} from '@/lib/shop/commerce-contract';

const feedback: Record<ShopNotificationView['status'], string> = {
  pending: 'Priminimas laukia siuntimo.',
  sending: 'Priminimas siunčiamas.',
  sent: 'Priminimas išsiųstas pirkėjui.',
  preview: 'Sukurta vietinė priminimo peržiūra.',
  failed: 'Priminimo išsiųsti nepavyko. Siuntimas bus kartojamas automatiškai.',
  dead: 'Priminimo išsiųsti nepavyko. Siuntimą galima pakartoti laiškų istorijoje.',
  suppressed: 'Priminimo siuntimas sustabdytas.',
};

export function usePickupReminder() {
  // Keep the same ID if the response was lost, even when switching between
  // the order card and its detail view before trying again.
  const requestIds = useRef(new Map<string, string>());
  const locked = useRef(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [lastDelivery, setLastDelivery] = useState<{ orderId: string; id: string } | null>(null);

  async function send(order: ShopOrderView) {
    if (locked.current) return;
    locked.current = true;
    setSendingId(order.id);
    try {
      const requestId = requestIds.current.get(order.id) ?? crypto.randomUUID();
      requestIds.current.set(order.id, requestId);
      const result: ShopNotificationList = await shopRequest(
        `orders/${order.id}/notifications/pickup-reminder`,
        'POST',
        { requestId },
      );
      const delivery = result.notifications.find(
        (item) => item.eventKey === `pickup_reminder:${requestId}`,
      );
      if (!delivery) throw new Error('Nepavyko patikrinti priminimo būsenos.');
      requestIds.current.delete(order.id);
      setLastDelivery({ orderId: order.id, id: delivery.id });
      notifications.show({
        title: order.number,
        message: delivery.suppressionReason || feedback[delivery.status],
        color:
          delivery.status === 'sent'
            ? 'teal'
            : ['failed', 'dead', 'suppressed'].includes(delivery.status)
              ? 'orange'
              : 'blue',
      });
    } catch (error) {
      notifications.show({ title: order.number, message: (error as Error).message, color: 'red' });
    } finally {
      locked.current = false;
      setSendingId(null);
    }
  }
  return { send, sendingId, lastDelivery };
}

export function OrderPickupReminder({
  order,
  reminder,
  disabled,
}: {
  order: ShopOrderView;
  reminder: ReturnType<typeof usePickupReminder>;
  disabled: boolean;
}) {
  if (
    order.delivery.method !== 'studio' ||
    order.fulfillmentStatus !== 'ready_for_pickup' ||
    order.status !== 'paid' ||
    order.withdrawalRequestedAt
  )
    return null;
  return (
    <Button
      size="sm"
      variant="light"
      disabled={disabled || reminder.sendingId !== null}
      loading={reminder.sendingId === order.id}
      onClick={() => void reminder.send(order)}
    >
      Siųsti priminimą atsiimti
    </Button>
  );
}

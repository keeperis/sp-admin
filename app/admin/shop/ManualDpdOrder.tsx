'use client';
import { Alert, Button, Group, Loader, Modal, Stack } from '@mantine/core';
import { type FormEvent, useRef, useState } from 'react';
import useSWR from 'swr';
import { shopRequest } from '@/lib/shop/client';
import type { ShopDpdLocker, ShopOrderView } from '@/lib/shop/commerce-contract';
import type { DpdRecipient } from '@/lib/shop/dpd-recipient';
import {
  DpdContactFields,
  DpdCourierAddressFields,
  DpdDeliverySelect,
  DpdLockerSelect,
  DpdWeightInput,
} from './DpdShipmentFields';

const emptyRecipient: DpdRecipient = {
  name: '',
  phone: '',
  email: '',
  street: '',
  city: '',
  postalCode: '',
  country: 'LT',
};

export function ManualDpdOrder({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (order: ShopOrderView) => void;
}) {
  const [deliveryType, setDeliveryType] = useState<'locker' | 'courier'>('locker');
  const [recipient, setRecipient] = useState(emptyRecipient);
  const [lockerId, setLockerId] = useState('');
  const [weightKg, setWeightKg] = useState<number | string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const request = useRef<{ id: string; signature: string } | null>(null);
  const lockers = useSWR<{ lockers: ShopDpdLocker[] }>(
    deliveryType === 'locker' ? 'shipping/dpd/lockers' : null,
    (path: string) => shopRequest(path),
  );
  const selectedLocker = lockers.data?.lockers.find((item) => item.id === lockerId);

  function changeRecipient(key: keyof DpdRecipient, value: string) {
    setRecipient((current) => ({ ...current, [key]: value }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    if (
      typeof weightKg !== 'number' ||
      weightKg < 0.001 ||
      weightKg > (deliveryType === 'locker' ? 20 : 31.5)
    ) {
      setError('Patikrink supakuotos siuntos svorį.');
      return;
    }
    if (deliveryType === 'locker' && !selectedLocker) {
      setError('Pasirink DPD paštomatą.');
      return;
    }
    const input = {
      recipient: {
        ...recipient,
        ...(deliveryType === 'locker' && selectedLocker
          ? {
              street: selectedLocker.street,
              city: selectedLocker.city,
              postalCode: selectedLocker.postalCode,
            }
          : {}),
      },
      deliveryType,
      lockerId: deliveryType === 'locker' ? lockerId : '',
      weightKg,
    };
    const signature = JSON.stringify(input);
    if (request.current?.signature !== signature)
      request.current = { id: crypto.randomUUID(), signature };
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await shopRequest('orders/manual', 'POST', {
        ...input,
        requestId: request.current.id,
      });
      onCreated(result.order);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Nepavyko sukurti užsakymo.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      opened
      title="Naujas užsakymas"
      size="md"
      onClose={() => !busy && onClose()}
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <form onSubmit={submit}>
        <Stack>
          <DpdContactFields
            orderEmail
            recipient={recipient}
            changeRecipient={changeRecipient}
            disabled={busy}
          />
          <DpdDeliverySelect
            deliveryType={deliveryType}
            changeDeliveryType={setDeliveryType}
            disabled={busy}
          />
          {deliveryType === 'courier' ? (
            <DpdCourierAddressFields
              recipient={recipient}
              changeRecipient={changeRecipient}
              disabled={busy}
            />
          ) : lockers.error ? (
            <Alert color="red" title="Nepavyko įkelti DPD paštomatų">
              {lockers.error.message}
              <Button variant="subtle" size="xs" onClick={() => void lockers.mutate()}>
                Bandyti dar kartą
              </Button>
            </Alert>
          ) : lockers.isLoading ? (
            <Loader size="sm" aria-label="Kraunami DPD paštomatai" />
          ) : (
            <DpdLockerSelect
              lockers={lockers.data?.lockers || []}
              lockerId={lockerId}
              selectLocker={(id) => setLockerId(id || '')}
              disabled={busy}
            />
          )}
          <DpdWeightInput
            weightKg={weightKg}
            setWeightKg={setWeightKg}
            deliveryType={deliveryType}
            disabled={busy}
          />
          {error && <Alert color="red">{error}</Alert>}
          <Group justify="flex-end">
            <Button type="button" variant="default" disabled={busy} onClick={onClose}>
              Atšaukti
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={deliveryType === 'locker' && !selectedLocker}
            >
              Sukurti užsakymą
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

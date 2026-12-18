'use client';
import {
  Alert,
  Button,
  Fieldset,
  Group,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  Stack,
  Textarea,
  TextInput,
} from '@mantine/core';
import { type FormEvent, useRef, useState } from 'react';
import useSWR from 'swr';
import { shopRequest } from '@/lib/shop/client';
import type { ShopDpdLocker, ShopOrderView } from '@/lib/shop/commerce-contract';
import type { ShopProduct } from '@/lib/shop/contract';
import type { DpdRecipient } from '@/lib/shop/dpd-recipient';
import { type ManualItemDraft, manualOrderContents } from '@/lib/shop/manual-order-contents';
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
  products,
  onClose,
  onCreated,
}: {
  products: ShopProduct[];
  onClose: () => void;
  onCreated: (order: ShopOrderView) => void;
}) {
  const [items, setItems] = useState<ManualItemDraft[]>([]);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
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

  const productById = new Map(products.map((product) => [product.id, product]));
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
    const contents = manualOrderContents(items, description, amount);
    if ('error' in contents) {
      setError(contents.error);
      return;
    }
    const input = {
      ...contents,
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
          <Fieldset legend="Užsakymo turinys (neprivaloma)">
            <Stack gap="sm">
              <MultiSelect
                label="Katalogo prekės"
                description="Pasirinktas kiekis išskaičiuojamas iš likučio. Jei prekės trūksta, likutis tampa 0."
                placeholder="Ieškoti prekės"
                data={products.map((product) => ({
                  value: product.id,
                  label: [
                    product.name,
                    `likutis ${product.stock} vnt.`,
                    product.status === 'draft'
                      ? 'juodraštis'
                      : product.status === 'archived'
                        ? 'archyvuota'
                        : '',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                }))}
                value={items.map((item) => item.id)}
                onChange={(ids) =>
                  setItems((current) =>
                    ids.map((id) => current.find((item) => item.id === id) || { id, quantity: 1 }),
                  )
                }
                maxValues={40}
                searchable
                hidePickedOptions
                nothingFoundMessage="Prekių nerasta"
                disabled={busy}
              />
              {items.map(({ id, quantity }) => (
                <NumberInput
                  key={id}
                  label={`Kiekis · ${productById.get(id)?.name || id}`}
                  value={quantity}
                  min={1}
                  max={999}
                  allowDecimal={false}
                  allowNegative={false}
                  clampBehavior="none"
                  required
                  disabled={busy}
                  onChange={(value) =>
                    setItems((current) =>
                      current.map((item) => (item.id === id ? { id, quantity: value } : item)),
                    )
                  }
                />
              ))}
              <Textarea
                label="Papildomos prekės ar užsakymo aprašymas"
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
                maxLength={500}
                autosize
                minRows={2}
                disabled={busy}
              />
              <TextInput
                label="Užsakymo suma (EUR)"
                placeholder="0,00"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.currentTarget.value)}
                disabled={busy}
              />
            </Stack>
          </Fieldset>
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

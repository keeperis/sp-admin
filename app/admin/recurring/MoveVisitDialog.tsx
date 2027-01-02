'use client';

import { Alert, Button, Group, Loader, Modal, NativeSelect, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import useSWR from 'swr';
import type { SiteKey } from '@/lib/site';

export type MoveVisitRequest = {
  reservationId: string;
  subscriptionId: string;
  expectedUpdatedAt: string;
  name: string;
  date: string;
  time: string;
};

type Option = {
  occurrenceId: string;
  date: string;
  time: string;
  groupName: string;
};

function slotLabel(option: Option) {
  return `${option.date} · ${option.time} · ${option.groupName}`;
}

async function availableSlots(url: string): Promise<Option[]> {
  const response = await fetch(url, { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Nepavyko gauti laisvų laikų.');
  return result.options;
}

export function MoveVisitDialog({
  site,
  request,
  saving,
  saveError,
  onClose,
  onSave,
}: {
  site: SiteKey;
  request: MoveVisitRequest;
  saving: boolean;
  saveError: string | null;
  onClose: () => void;
  onSave: (write: () => Promise<void>) => Promise<void>;
}) {
  const { reservationId, subscriptionId, expectedUpdatedAt } = request;
  const url = `/api/admin/recurring/reservations/${reservationId}/move?${new URLSearchParams({ site })}`;
  const {
    data: options,
    isLoading,
    error,
    mutate,
  } = useSWR(url, availableSlots, {
    revalidateOnMount: true,
    shouldRetryOnError: false,
    dedupingInterval: 0,
  });
  const [selectedId, setSelectedId] = useState('');
  const selected = options?.find((option) => option.occurrenceId === selectedId);
  const move = async () => {
    if (!selected || error) return;
    await onSave(async () => {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          subscriptionId,
          expectedUpdatedAt,
          occurrenceId: selected.occurrenceId,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko perkelti apsilankymo.');
      notifications.show({
        color: 'green',
        title: 'Apsilankymas perkeltas',
        message: slotLabel(selected),
      });
    });
  };
  return (
    <Modal
      opened
      onClose={() => !saving && onClose()}
      title="Perkelti apsilankymą"
      closeOnClickOutside={!saving}
      closeOnEscape={!saving}
      withCloseButton={!saving}
    >
      <Stack>
        <Text fw={500}>
          {request.name} · {request.date} {request.time}
        </Text>
        {isLoading ? (
          <Loader size="sm" />
        ) : error ? (
          <Alert color="red">
            {error.message}
            <Button variant="subtle" size="xs" onClick={() => void mutate().catch(() => {})}>
              Bandyti dar kartą
            </Button>
          </Alert>
        ) : options?.length ? (
          <>
            <NativeSelect
              label="Naujas laikas"
              description="Galite rinktis laisvą vietą tame pačiame cikle, kol galioja abonementas."
              data={[
                { value: '', label: 'Pasirinkite datą ir grupę' },
                ...options.map((option) => ({
                  value: option.occurrenceId,
                  label: slotLabel(option),
                })),
              ]}
              value={selected?.occurrenceId || ''}
              onChange={(event) => setSelectedId(event.currentTarget.value)}
              disabled={saving}
              data-autofocus
            />
            {selected && (
              <Text size="sm" fw={500}>
                {slotLabel(selected)}
              </Text>
            )}
            <Text size="sm" c="dimmed">
              Ankstesnė vieta atsilaisvins. Abonemento likutis ir apmokėjimas nesikeis.
            </Text>
          </>
        ) : (
          <Text size="sm">Šiam abonementui kitų laisvų laikų nėra.</Text>
        )}
        {saveError && <Alert color="red">{saveError}</Alert>}
        <Group justify="flex-end">
          <Button variant="default" disabled={saving} onClick={onClose}>
            Atšaukti
          </Button>
          <Button
            loading={saving}
            disabled={!selected || Boolean(error)}
            onClick={() => void move()}
          >
            Perkelti
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

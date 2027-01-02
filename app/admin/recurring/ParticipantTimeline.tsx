'use client';

import { Alert, Badge, Box, Group, Loader, Stack, Text, Title } from '@mantine/core';
import useSWR from 'swr';
import {
  participantTimeline,
  type TimelineReservation,
} from '@/lib/recurring/participant-timeline';
import { type ParticipantSubscription, participantStatusColor } from '@/lib/recurring/participants';
import type { SiteKey } from '@/lib/site';

export function ParticipantTimeline({
  reservations = [],
  loading,
  error,
}: {
  reservations?: TimelineReservation[];
  loading: boolean;
  error?: Error;
}) {
  const events = participantTimeline(reservations);
  const title = 'Lankymo istorija ir suplanuoti užsiėmimai';
  return (
    <Stack gap="xs" mb="md">
      <Title order={5}>{title}</Title>
      {error ? (
        <Alert color="red">{error.message}</Alert>
      ) : loading ? (
        <Loader size="sm" />
      ) : events.length ? (
        <>
          <Text size="sm" c="dimmed">
            Dalyvauta: {events.filter((item) => item.status === 'attended').length} · Suplanuota:{' '}
            {events.filter((item) => item.status === 'scheduled').length}
          </Text>
          <Box
            component="ol"
            aria-label={title}
            style={{ maxHeight: '46dvh', overflowY: 'auto', listStyle: 'none' }}
          >
            {events.map((item) => (
              <Group
                component="li"
                key={item.id}
                gap="xs"
                justify="space-between"
                py={7}
                style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
              >
                <Box style={{ minWidth: 0, flex: '1 1 11rem', overflowWrap: 'anywhere' }}>
                  <Text fw={600} size="sm">
                    {item.date || 'Data nenurodyta'} {item.time}
                  </Text>
                  <Text size="sm">{item.group}</Text>
                  {item.note && (
                    <Text size="xs" c="dimmed">
                      {item.note}
                    </Text>
                  )}
                </Box>
                <Badge color={participantStatusColor(item.status)} variant="light">
                  {item.label}
                </Badge>
              </Group>
            ))}
          </Box>
        </>
      ) : (
        <Text size="sm" c="dimmed">
          Rezervacijų kol kas nėra.
        </Text>
      )}
    </Stack>
  );
}

// The picker covers all periods, including history on cancelled passes. Management
// actions stay scoped to the individual pass chosen below this list.
export function ParticipantPeriodTimeline({
  site,
  subscriptions,
}: {
  site: SiteKey;
  subscriptions: ParticipantSubscription[];
}) {
  const ids = [...new Set(subscriptions.map((item) => item.id))].sort();
  const { data, isLoading, error } = useSWR<TimelineReservation[]>(
    `/api/admin/recurring/participant-history/${site}/${ids.join(',')}`,
    async () => {
      const periods = await Promise.all(
        ids.map(async (subscriptionId) => {
          const params = new URLSearchParams({ site, subscriptionId });
          const response = await fetch(`/api/admin/recurring/reservations?${params}`, {
            cache: 'no-store',
          });
          if (!response.ok) throw new Error('Nepavyko įkelti visos dalyvio lankymo istorijos.');
          const result: { reservations: TimelineReservation[] } = await response.json();
          return result.reservations.filter((item) => item.subscriptionId === subscriptionId);
        }),
      );
      return periods.flat();
    },
  );
  return <ParticipantTimeline reservations={data} loading={isLoading} error={error} />;
}

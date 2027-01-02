'use client';

import { Alert, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import useSWR from 'swr';
import { REGISTER_MARKS } from '@/lib/recurring/attendance-register';
import {
  type CalendarEntry,
  calendarTarget,
  participantCalendar,
  type TimelineReservation,
} from '@/lib/recurring/participant-timeline';
import { type ParticipantSubscription, vilniusDate } from '@/lib/recurring/participants';
import type { SiteKey } from '@/lib/site';
import { AttendanceCell } from './AttendanceCell';
import styles from './GroupAttendanceTable.module.css';
import { useAttendanceActions } from './useAttendanceActions';

const weekdays = ['Sk', 'Pr', 'An', 'Tr', 'Kt', 'Pn', 'Št'];

function GroupTime({ name, time }: { name: string; time: string }) {
  // Many group names already contain the entire time range, often with dots.
  const range = name.match(/\b(\d{1,2})[.:](\d{2})(?:\s*[-–]\s*(\d{1,2})[.:](\d{2}))?\b/);
  const embedded = range && `${range[1].padStart(2, '0')}:${range[2]}` === time;
  const title = embedded ? name.replace(range[0], '').trim().replace(/\s+/g, ' ') : name;
  return (
    <>
      {title}
      {time && (
        <span className={styles.slotTime}>
          {time}
          {embedded && range[3] && `–${range[3]}:${range[4]}`}
        </span>
      )}
    </>
  );
}

function visitButton({
  entry,
  active,
  busy,
  onSelect,
}: {
  entry: CalendarEntry;
  active: boolean;
  busy: boolean;
  onSelect: () => void;
}) {
  const { visit, mark, single } = entry;
  const moved =
    visit.movedFromDate ||
    visit.reservationType === 'makeup' ||
    visit.makeup ||
    visit.actualVisitDate;
  return (
    <button
      type="button"
      key={entry.id}
      className={styles.mark}
      data-tone={mark.tone}
      data-uncovered={visit.coverage === 'uncovered' && !single?.paid}
      aria-label={entry.details}
      title={entry.details}
      disabled={busy}
      aria-pressed={active}
      onClick={onSelect}
    >
      {visit.status === 'attended' ? (
        <span className={styles.attendanceCheck} aria-hidden="true">
          {mark.symbol}
        </span>
      ) : (
        mark.symbol
      )}
      {single && <small>{single.paid ? '1' : '€'}</small>}
      {moved && <small>↔</small>}
    </button>
  );
}

function CalendarLegend() {
  return (
    <details className={styles.legendDisclosure}>
      <summary>Žymėjimų paaiškinimai</summary>
      <div className={styles.legend}>
        {Object.entries(REGISTER_MARKS).map(([key, mark]) => (
          <span key={key}>
            <span className={styles.key} data-tone={mark.tone}>
              {mark.symbol}
            </span>
            {mark.label}
          </span>
        ))}
        <span>
          <span className={styles.periodKey} data-period-paid="true" />
          Apmokėta
        </span>
        <span>
          <span className={styles.periodKey} data-period-paid="false" />
          Apmokėjimas nepažymėtas
        </span>
        <span>↔ Perkeltas užsiėmimas</span>
        <span>✓1 Vienkartinis apsilankymas apmokėtas</span>
        <span>✓€ Vienkartinio apsilankymo apmokėjimas nepažymėtas</span>
      </div>
    </details>
  );
}

export function ParticipantTimeline({
  site,
  onRefresh,
  onViewParticipant,
  reservations = [],
  subscriptions,
  loading,
  error,
}: {
  site: SiteKey;
  onRefresh?: () => Promise<void>;
  onViewParticipant?: (id: string) => Promise<void>;
  reservations?: TimelineReservation[];
  subscriptions: ParticipantSubscription[];
  loading: boolean;
  error?: Error;
}) {
  const { cellActions, saving, dialogs, alerts } = useAttendanceActions(site, onRefresh);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { entries, columns, months, rows } = participantCalendar(reservations, subscriptions);
  const selected = entries.find((entry) => entry.id === selectedId);
  const renderVisit = (entry: CalendarEntry) => {
    const target = calendarTarget(entry, reservations, subscriptions);
    const button = visitButton({
      entry,
      active: selectedId === entry.id,
      busy: saving,
      onSelect: () => setSelectedId(selectedId === entry.id ? null : entry.id),
    });
    if (!target) return button;
    return (
      <AttendanceCell
        key={entry.id}
        {...cellActions(target.groupId)}
        row={target.row}
        column={target.column}
        reservation={entry.visit}
        calendar={{
          button,
          visitIndex: entry.visitIndex,
          onDetails: () => setSelectedId(entry.id),
        }}
        onViewParticipant={onViewParticipant}
      />
    );
  };
  const today = vilniusDate();
  const payment =
    subscriptions.length === 1 &&
    entries.find((entry) => entry.visit.coverage !== 'uncovered')?.payment;
  return (
    <Stack className={styles.group} gap="xs" mb="md">
      <Group gap="xs" justify="space-between">
        <Title order={5}>Lankymo kalendorius</Title>
        {!loading && !error && payment && (
          <Text
            size="xs"
            fw={500}
            c={subscriptions[0].paymentStatus === 'paid' ? 'green' : 'dimmed'}
          >
            {payment}
          </Text>
        )}
      </Group>
      {alerts}
      {dialogs}
      {error ? (
        <Alert color="red">{error.message}</Alert>
      ) : loading ? (
        <Loader size="sm" />
      ) : entries.length ? (
        <>
          <Text size="sm" c="dimmed">
            Dalyvauta {entries.filter((item) => item.status === 'attended').length} · Neatvykta{' '}
            {entries.filter((item) => item.status === 'no_show').length} · Suplanuota{' '}
            {entries.filter((item) => item.status === 'scheduled').length}
          </Text>
          <div className={`${styles.scroller} ${styles.calendar}`}>
            <table className={styles.table} aria-label="Dalyvio lankymo kalendorius">
              <thead>
                <tr className={styles.monthRow}>
                  <th scope="col" rowSpan={2} className={styles.participant}>
                    Grupė ir laikas
                  </th>
                  {months.map(({ key, label, count }) => (
                    <th scope="colgroup" key={key} colSpan={count} title={label}>
                      {count < 3 && key !== 'unknown'
                        ? `${label.slice(0, 3)}. ${key.slice(0, 4)}`
                        : label}
                    </th>
                  ))}
                </tr>
                <tr className={styles.dateRow}>
                  {columns.map(({ date }, i) => (
                    <th
                      key={date}
                      scope="col"
                      title={date || 'Data nenurodyta'}
                      data-month-start={!i || date.slice(0, 7) !== columns[i - 1].date.slice(0, 7)}
                      data-today={date === today}
                    >
                      {date ? (
                        <>
                          {Number(date.slice(8))}
                          <small>{weekdays[new Date(`${date}T12:00:00Z`).getUTCDay()]}</small>
                        </>
                      ) : (
                        '–'
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row" className={styles.participant} title={row.name}>
                      <GroupTime name={row.name} time={row.time} />
                    </th>
                    {columns.map(({ date }, i) => {
                      const frame = row.frames[i];
                      return (
                        <td
                          key={date}
                          data-month-start={
                            !i || date.slice(0, 7) !== columns[i - 1].date.slice(0, 7)
                          }
                          data-period={frame?.subscriptionId}
                          data-period-paid={frame?.paid}
                          data-period-start={frame?.start}
                          data-period-end={frame?.end}
                        >
                          {row.cells.get(date)?.map(renderVisit)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div aria-live="polite">
            {selected && (
              <div className={styles.visitDetail}>
                <Text fw={600} size="sm">
                  {selected.date || 'Data nenurodyta'} {selected.time} · {selected.group}
                </Text>
                <Text size="sm">
                  {selected.label}
                  {selected.payment && ` · ${selected.payment}`}
                </Text>
                {selected.note && (
                  <Text size="xs" c="dimmed">
                    {selected.note}
                  </Text>
                )}
              </div>
            )}
            <CalendarLegend />
          </div>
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
  onViewParticipant,
  subscriptions,
}: {
  site: SiteKey;
  onViewParticipant: (id: string) => Promise<void>;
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
  return (
    <ParticipantTimeline
      site={site}
      onViewParticipant={onViewParticipant}
      subscriptions={subscriptions}
      reservations={data}
      loading={isLoading}
      error={error}
    />
  );
}

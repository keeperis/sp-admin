'use client';

import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconChevronDown,
  IconChevronRight,
  IconInfoCircle,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import { useState } from 'react';
import useSWR from 'swr';
import {
  type AttendanceRegister,
  groupMemberRemoval,
  homeGroupLabels,
  REGISTER_MARKS,
  type RegisterGroup,
  type RegisterRow,
  registerColumns,
  registerMonths,
  registerPeriodFrames,
  registerRows,
  reservedMembershipCount,
} from '@/lib/recurring/attendance-register';
import {
  type ParticipantEnrollment,
  participantStatusLabels,
  selectableParticipantSubscriptions,
  vilniusDate,
} from '@/lib/recurring/participants';
import type { SiteKey } from '@/lib/site';
import { AttendanceCell } from './AttendanceCell';
import styles from './GroupAttendanceTable.module.css';
import { GroupMembershipEditor } from './GroupMembershipEditor';
import { ParticipantPeriodTimeline } from './ParticipantTimeline';
import { useAttendanceActions } from './useAttendanceActions';

function removalScope(removal: ReturnType<typeof groupMemberRemoval>) {
  if (removal?.groups?.length === 3) return 'iš visų trijų grupių';
  return removal?.groups ? 'iš abiejų grupių' : 'iš grupės';
}

const fetcher = async (url: string): Promise<AttendanceRegister> => {
  const response = await fetch(url, { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Nepavyko įkelti lankymo lentelės.');
  return data;
};

type GroupAttendanceProps = {
  site: SiteKey;
  group: RegisterGroup & { name: string; durationMin: number };
  canAdd: boolean;
  collapsible: boolean;
  onAddParticipant: () => void;
  onViewParticipant: (id: string) => Promise<void>;
  onEnroll: (enrollment: ParticipantEnrollment) => void;
};

export function GroupAttendanceTable(props: GroupAttendanceProps) {
  const { group, collapsible } = props;
  const [opened, setOpened] = useState(false);
  const Chevron = opened ? IconChevronDown : IconChevronRight;

  return (
    <Paper withBorder radius="md" p={{ base: 8, sm: 'md' }} className={styles.group}>
      {collapsible && (
        <Group justify="space-between" gap="xs" mb={opened ? 'sm' : 0}>
          <Title order={5}>
            <button
              type="button"
              className={styles.groupToggle}
              aria-expanded={opened}
              onClick={() => setOpened((value) => !value)}
            >
              <Chevron size={18} aria-hidden="true" />
              {group.name}
            </button>
          </Title>
          <Text size="xs" c="dimmed">
            {group.effectiveUntil
              ? `${group.effectiveFrom} – ${group.effectiveUntil}`
              : `Nuo ${group.effectiveFrom}`}
          </Text>
        </Group>
      )}
      {(!collapsible || opened) && <GroupAttendanceContent {...props} />}
    </Paper>
  );
}

function GroupAttendanceContent({
  site,
  group,
  canAdd,
  collapsible,
  onAddParticipant,
  onViewParticipant,
  onEnroll,
}: GroupAttendanceProps) {
  const { data, error, isLoading, mutate } = useSWR<AttendanceRegister>(
    `/api/admin/recurring/groups/${group.id}/attendance?${new URLSearchParams({ site })}`,
    fetcher,
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const { cellActions, saving, runSave, saveError, setSaveError, alerts, dialogs } =
    useAttendanceActions(site);
  const actions = cellActions(group.id);
  const [pendingMember, setPendingMember] = useState<ReturnType<typeof groupMemberRemoval>>(null);
  const removeMember = async () => {
    if (!pendingMember) return;
    await runSave(async () => {
      const response = await fetch(
        `/api/admin/recurring/groups/${group.id}/membership?${new URLSearchParams({ site })}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify(pendingMember.request),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko pašalinti dalyvio iš grupės.');
      setPendingMember(null);
      notifications.show({
        color: 'green',
        title: `Dalyvis pašalintas ${removalScope(pendingMember)}`,
        message: `${pendingMember.name} · ${pendingMember.groups?.map((item) => item.name).join(' · ') ?? group.name}`,
      });
    });
  };
  const columns = data ? registerColumns(data.group, data.occurrences) : [];
  const months = registerMonths(columns);
  const today = vilniusDate();
  const rows = data ? registerRows(data, today) : [];
  const selectedParticipant = selectedKey ? rows.find((row) => row.key === selectedKey) : undefined;
  const reservedSeats = Math.max(
    data?.seats?.reservedCount || 0,
    reservedMembershipCount(data?.memberships || [], today, group.effectiveUntil),
  );
  const fullyAllocated = Boolean(
    data?.seats && (data.seats.availableCount === 0 || reservedSeats >= data.seats.capacity),
  );
  const openParticipant = (row: RegisterRow) => {
    const subscriptions = selectableParticipantSubscriptions(row.subscriptions);
    if (row.subscriptions.length === 1 && subscriptions.length === 1) {
      void onViewParticipant(subscriptions[0].id);
    } else {
      setSelectedKey(row.key);
    }
  };

  return (
    <>
      <Stack gap="sm">
        <Group justify={collapsible ? 'flex-end' : 'space-between'} align="flex-start">
          {!collapsible && <Title order={5}>{group.name}</Title>}
          <Group gap="xs">
            {data?.seats && (
              <Badge variant="light" color={fullyAllocated ? 'orange' : 'green'}>
                Rezervuota: {reservedSeats}/{data.seats.capacity}
              </Badge>
            )}
            {data && (
              <Badge variant="light" color="gray">
                Dalyvių: {rows.length}
              </Badge>
            )}
            <Button
              size="xs"
              variant="light"
              leftSection={<IconPlus size={14} />}
              disabled={!canAdd}
              onClick={onAddParticipant}
              aria-label={`Pridėti dalyvį: ${group.name}`}
            >
              Pridėti dalyvį
            </Button>
          </Group>
        </Group>
        {fullyAllocated && canAdd && (
          <Group
            role="note"
            aria-label="Informacija apie grupės vietas"
            gap={8}
            align="flex-start"
            wrap="nowrap"
            className={styles.capacityNotice}
          >
            <IconInfoCircle size={16} aria-hidden="true" />
            <Text size="xs" lh={1.45} c="inherit">
              Grupė pilna. Galite pridėti dalyvį rankiniu būdu, net jei viršysite grupės vietų
              skaičių. Norėdami pratęsti abonementą, pasirinkite tuščią langelį dalyvio eilutėje.
            </Text>
          </Group>
        )}
        {alerts}
        {error ? (
          <Alert color="red" title="Nepavyko įkelti dalyvių">
            {error.message}
            <Button variant="subtle" size="xs" onClick={() => void mutate()}>
              Bandyti dar kartą
            </Button>
          </Alert>
        ) : isLoading || !data ? (
          <Loader size="sm" />
        ) : (
          <>
            <section
              className={styles.scroller}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Allow keyboard scrolling of the wide register.
              tabIndex={0}
              aria-label={`${group.name}: dalyvių ir datų lentelė`}
            >
              <table className={styles.table} aria-label={`${group.name}: lankymas`}>
                <thead>
                  <tr className={styles.monthRow}>
                    <th scope="col" rowSpan={2} className={styles.participant}>
                      Dalyvis
                    </th>
                    {months.map((month) => (
                      <th scope="colgroup" key={month.key} colSpan={month.count}>
                        {month.label}
                      </th>
                    ))}
                    {columns.length === 0 && (
                      <th scope="col" rowSpan={2}>
                        Užsiėmimų datų dar nėra
                      </th>
                    )}
                  </tr>
                  <tr className={styles.dateRow}>
                    {columns.map((column, index) => (
                      <th
                        key={column.date}
                        scope="col"
                        data-month-start={
                          index === 0 ||
                          column.date.slice(0, 7) !== columns[index - 1].date.slice(0, 7)
                        }
                        data-today={column.date === today}
                        data-cancelled={column.occurrence?.status === 'cancelled'}
                        title={`${column.date} ${column.time}${column.occurrence?.status === 'cancelled' ? ' · Užsiėmimas atšauktas' : ''}`}
                      >
                        <span>{Number(column.date.slice(8))}</span>
                        <small>{column.time}</small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const frames = registerPeriodFrames(row, columns);
                    const removal = groupMemberRemoval(row, group.id);
                    const removeLabel = `Pašalinti ${removalScope(removal)}`;
                    const canViewParticipant = row.subscriptions.length > 0;
                    return (
                      <tr key={row.key} data-released={row.released}>
                        <th scope="row" className={styles.participant}>
                          {canViewParticipant ? (
                            <Anchor
                              component="button"
                              type="button"
                              ta="left"
                              className={styles.name}
                              onClick={() => openParticipant(row)}
                            >
                              {index + 1}. {row.name}
                            </Anchor>
                          ) : (
                            <Text size="sm">{row.name}</Text>
                          )}
                          {row.guest && (
                            <Text size="xs" c="dimmed">
                              {homeGroupLabels(row, data).join('; ') ||
                                'Pagrindinė grupė nenurodyta'}
                            </Text>
                          )}
                          <Group gap={2}>
                            {row.memberships.map((membership) => (
                              <GroupMembershipEditor
                                key={membership.key}
                                membership={membership}
                                name={row.name}
                                groupId={group.id}
                                site={site}
                              />
                            ))}
                            {removal && (
                              <ActionIcon
                                variant="subtle"
                                size={28}
                                color="red"
                                disabled={saving}
                                title={removeLabel}
                                aria-label={`${removeLabel}: ${row.name}`}
                                onClick={() => {
                                  setSaveError(null);
                                  setPendingMember(removal);
                                }}
                              >
                                <IconTrash size={16} aria-hidden="true" />
                              </ActionIcon>
                            )}
                          </Group>
                        </th>
                        {columns.map((column, columnIndex) => {
                          const reservations = row.cells.get(column.date) || [];
                          return (
                            <td
                              key={column.date}
                              data-period={frames[columnIndex]?.subscriptionId}
                              data-period-paid={frames[columnIndex]?.paid}
                              data-period-start={frames[columnIndex]?.start}
                              data-period-end={frames[columnIndex]?.end}
                              data-month-start={
                                columnIndex === 0 ||
                                column.date.slice(0, 7) !==
                                  columns[columnIndex - 1].date.slice(0, 7)
                              }
                              data-today={column.date === today}
                              title={
                                reservations.length
                                  ? undefined
                                  : `${row.name} · ${column.date} · Rezervacijos nėra`
                              }
                            >
                              {reservations.length ? (
                                reservations.map((reservation) => (
                                  <AttendanceCell
                                    key={reservation.id}
                                    row={row}
                                    column={column}
                                    reservation={reservation}
                                    {...actions}
                                    onViewParticipant={onViewParticipant}
                                  />
                                ))
                              ) : (
                                <AttendanceCell
                                  row={row}
                                  column={column}
                                  {...actions}
                                  onViewParticipant={onViewParticipant}
                                  onEnroll={canAdd ? onEnroll : undefined}
                                />
                              )}
                            </td>
                          );
                        })}
                        {columns.length === 0 && <td />}
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td className={styles.empty} colSpan={Math.max(columns.length, 1) + 1}>
                        Šioje grupėje dalyvių dar nėra.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>
            <details className={styles.legendDisclosure}>
              <summary>Žymėjimų paaiškinimai</summary>
              <div className={styles.legend}>
                {Object.entries(REGISTER_MARKS)
                  .filter(([key]) => !['scheduled', 'attended'].includes(key))
                  .map(([key, mark]) => (
                    <span key={key}>
                      <span className={styles.key} data-tone={mark.tone}>
                        {mark.symbol}
                      </span>
                      {mark.label}
                    </span>
                  ))}
                <span>
                  <span className={styles.key} data-tone="planned">
                    P
                  </span>
                  Suplanuota · apmokėjimas nepažymėtas
                </span>
                <span>
                  <span className={styles.key} data-tone="attended">
                    P
                  </span>
                  Suplanuota · apmokėta
                </span>
                <span>
                  <span className={styles.key} data-tone="planned">
                    <span className={styles.attendanceCheck} aria-hidden="true">
                      ✓
                    </span>
                  </span>
                  Atvyko · apmokėjimas nepažymėtas
                </span>
                <span>
                  <span className={styles.key} data-tone="attended">
                    <span className={styles.attendanceCheck} aria-hidden="true">
                      ✓
                    </span>
                  </span>
                  Atvyko · apmokėta
                </span>
                <span>↔ Perkeltas užsiėmimas</span>
                <span>
                  <span className={styles.key} data-tone="attended">
                    A↔
                  </span>
                  Atšauktas užsiėmimas atlankytas
                </span>
                <span>€ Be abonemento · apmokėjimas nesuregistruotas</span>
                <span>✓1 Vienkartinis apsilankymas · apmokėta</span>
                <span>
                  <span className={styles.periodKey} data-period-paid="false" />
                  Vienas abonemento periodas · apmokėjimas nepažymėtas
                </span>
                <span>
                  <span className={styles.periodKey} data-period-paid="true" />
                  Vienas abonemento periodas · apmokėta
                </span>
                <span>
                  Tuščia — naujas abonemento periodas, vienas apsilankymas arba lankymo žyma
                </span>
              </div>
            </details>
          </>
        )}
      </Stack>
      {dialogs}
      <Modal
        opened={Boolean(pendingMember)}
        onClose={() => !saving && setPendingMember(null)}
        title={`Pašalinti dalyvį ${removalScope(pendingMember)}?`}
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        {pendingMember && (
          <Stack gap="sm" style={{ overflowWrap: 'anywhere' }}>
            <Stack gap={2}>
              <Text fw={600}>{pendingMember.name}</Text>
              {pendingMember.email && (
                <Text size="sm" c="dimmed">
                  {pendingMember.email}
                </Text>
              )}
              {pendingMember.groups ? (
                pendingMember.groups.map((item) => (
                  <Text key={item.id} size="sm">
                    {item.name} · Rezervacijų: {item.reservationCount}
                  </Text>
                ))
              ) : (
                <Text size="sm">
                  {group.name} · {group.effectiveFrom}
                  {group.effectiveUntil && ` – ${group.effectiveUntil}`}
                </Text>
              )}
            </Stack>
            <Text size="sm">
              {pendingMember.groups
                ? `Dalyvis bus pašalintas ${removalScope(pendingMember)}. Kiekvienoje grupėje atsilaisvins po vieną vietą. Visi šių grupių bendro abonemento periodai bus atšaukti.`
                : 'Dalyvis dings iš šios grupės sąrašo ir vieta atsilaisvins. Registracijos kitose grupėse nesikeis.'}
            </Text>
            <Stack gap={2}>
              <Text size="sm">
                Atšaukiami neapmokėti abonementai · {pendingMember.request.subscriptions.length}
              </Text>
              <Text size="sm">
                Atlaisvinamos rezervacijos · {pendingMember.request.reservationIds.length}
              </Text>
            </Stack>
            {saveError && <Alert color="red">{saveError}</Alert>}
            <Group justify="flex-end">
              <Button variant="default" disabled={saving} onClick={() => setPendingMember(null)}>
                Atšaukti
              </Button>
              <Button color="red" loading={saving} onClick={() => void removeMember()}>
                {`Pašalinti ${removalScope(pendingMember)}`}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <Modal
        opened={Boolean(selectedParticipant)}
        onClose={() => setSelectedKey(null)}
        title={selectedParticipant?.name}
        size="lg"
      >
        <Stack>
          {selectedParticipant && (
            <ParticipantPeriodTimeline
              site={site}
              subscriptions={selectedParticipant.subscriptions}
              onViewParticipant={async (id) => {
                setSelectedKey(null);
                await onViewParticipant(id);
              }}
            />
          )}
          {selectableParticipantSubscriptions(selectedParticipant?.subscriptions ?? []).map(
            (subscription) => (
              <Button
                key={subscription.id}
                variant="light"
                h="auto"
                py="sm"
                styles={{ label: { whiteSpace: 'normal' } }}
                onClick={() => {
                  setSelectedKey(null);
                  void onViewParticipant(subscription.id);
                }}
              >
                {subscription.validFrom} – {subscription.validUntil} ·{' '}
                {participantStatusLabels[subscription.status] || subscription.status} · Liko{' '}
                {subscription.remainingSessions} iš {subscription.totalSessions}
              </Button>
            ),
          )}
        </Stack>
      </Modal>
    </>
  );
}

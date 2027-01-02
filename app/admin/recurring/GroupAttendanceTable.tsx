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
  TextInput,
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
import { useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import {
  type ActualVisitDateChange,
  type AttendanceCorrection,
  attendanceCorrectionMessage,
  type ExtraVisitChange,
} from '@/lib/recurring/attendance-correction';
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
import { automaticMakeupNotification } from '@/lib/recurring/automatic-makeup';
import {
  type ParticipantEnrollment,
  participantStatusLabels,
  selectableParticipantSubscriptions,
  vilniusDate,
} from '@/lib/recurring/participants';
import { revalidateRecurringData } from '@/lib/recurring/revalidate';
import type { SiteKey } from '@/lib/site';
import {
  AttendanceCell,
  type AttendanceChange,
  type SinglePaymentRequest,
  type VisitDateRequest,
} from './AttendanceCell';
import styles from './GroupAttendanceTable.module.css';
import { GroupMembershipEditor } from './GroupMembershipEditor';
import { ParticipantPeriodTimeline } from './ParticipantTimeline';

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
  const [selectedParticipant, setSelectedParticipant] = useState<RegisterRow | null>(null);
  const { mutate: refresh } = useSWRConfig();
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  // Keep the previous success toast from covering the next visit menu on narrow screens.
  const visitNoticeId = `single-visit-${group.id}`;
  const dismissVisitNotice = () => notifications.hide(visitNoticeId);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [makeupWarning, setMakeupWarning] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{
    change: AttendanceCorrection;
    name: string;
  } | null>(null);
  const [pendingMember, setPendingMember] = useState<ReturnType<typeof groupMemberRemoval>>(null);
  const [pendingPayment, setPendingPayment] = useState<SinglePaymentRequest | null>(null);
  const [pendingVisitDate, setPendingVisitDate] = useState<VisitDateRequest | null>(null);
  const [visitDate, setVisitDate] = useState('');
  const requestVisitDate = (request: VisitDateRequest) => {
    setVisitDate(request.initialDate || '');
    setSaveError(null);
    setPendingVisitDate(request);
  };
  const finishSave = async () => {
    try {
      await revalidateRecurringData(refresh);
    } catch {
      setSaveError(
        (previous) => previous || 'Nepavyko atnaujinti lentelės. Įkelkite puslapį iš naujo.',
      );
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };
  const recordAttendance = async (
    change:
      | AttendanceChange
      | AttendanceCorrection
      | ExtraVisitChange
      | ActualVisitDateChange
      | SinglePaymentRequest['change'],
  ) => {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError(null);
    setMakeupWarning(null);
    try {
      const response = await fetch(
        `/api/admin/recurring/groups/${group.id}/attendance?${new URLSearchParams({ site })}`,
        {
          method: 'action' in change ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify(change),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko išsaugoti lankymo.');
      const missingSeat =
        result.action === 'remove_extra' && result.displacedDate && !result.restoredDate;
      notifications.show({
        id: result.coverage === 'uncovered' ? visitNoticeId : undefined,
        color: missingSeat ? 'yellow' : 'green',
        title:
          result.action === 'mark_single_paid'
            ? 'Apmokėjimas pažymėtas'
            : 'action' in change && change.action !== 'add_extra'
              ? 'Apsilankymas pataisytas'
              : 'Lankymas išsaugotas',
        message:
          'action' in change
            ? attendanceCorrectionMessage(result)
            : result.coverage === 'uncovered'
              ? 'Pažymėta be abonemento. Apmokėjimas nesuregistruotas, abonemento likutis nekeistas.'
              : change.result === 'attended'
                ? 'Dalyvis atvyko.'
                : 'Dalyvis neatvyko.',
      });
      setPendingVisitDate(null);
      setPendingPayment(null);
      if ('action' in change) setPendingRemoval(null);
      const makeupNotice = automaticMakeupNotification(result.automaticMakeup);
      if (makeupNotice) {
        notifications.show(makeupNotice);
        if (makeupNotice.color === 'yellow') setMakeupWarning(makeupNotice.message);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Nepavyko išsaugoti lankymo.');
    } finally {
      await finishSave();
    }
  };
  const correctAttendance = (change: AttendanceCorrection, name: string) => {
    if (change.action === 'remove') {
      setSaveError(null);
      setPendingRemoval({ change, name });
    } else void recordAttendance(change);
  };
  const removeMember = async () => {
    if (!pendingMember || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError(null);
    try {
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
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Nepavyko pašalinti dalyvio iš grupės.',
      );
    } finally {
      await finishSave();
    }
  };
  const markPaid = async (subscriptionId: string) => {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await fetch(
        `/api/admin/recurring/subscriptions/${subscriptionId}/mark-paid?${new URLSearchParams({ site })}`,
        {
          method: 'POST',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Nepavyko patvirtinti apmokėjimo.');
      notifications.show({
        color: 'green',
        title: 'Apmokėjimas pažymėtas',
        message:
          result.subscription.totalSessions === 1
            ? 'Apmokėtas vienas apsilankymas.'
            : 'Apmokėtas visas abonemento periodas. Lankymo žymos nepakeistos.',
      });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Nepavyko patvirtinti apmokėjimo.');
    } finally {
      await finishSave();
    }
  };
  const columns = data ? registerColumns(data.group, data.occurrences) : [];
  const months = registerMonths(columns);
  const today = vilniusDate();
  const rows = data ? registerRows(data, today) : [];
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
      setSelectedParticipant(row);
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
        {saveError && (
          <Alert
            color="red"
            title="Veiksmo nepavyko užbaigti"
            withCloseButton
            onClose={() => setSaveError(null)}
          >
            {saveError}
          </Alert>
        )}
        {makeupWarning && (
          <Alert color="yellow" title="Lankymas išsaugotas – pakaitinis vizitas">
            {makeupWarning}
          </Alert>
        )}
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
                                    busy={saving}
                                    onRecord={recordAttendance}
                                    onRequestDate={requestVisitDate}
                                    onCorrect={correctAttendance}
                                    onOpen={dismissVisitNotice}
                                    onMarkPaid={markPaid}
                                    onRequestPayment={(request) => {
                                      setSaveError(null);
                                      setPendingPayment(request);
                                    }}
                                    onViewParticipant={onViewParticipant}
                                  />
                                ))
                              ) : (
                                <AttendanceCell
                                  row={row}
                                  column={column}
                                  busy={saving}
                                  onRecord={recordAttendance}
                                  onRequestDate={requestVisitDate}
                                  onCorrect={correctAttendance}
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
      <Modal
        opened={Boolean(pendingVisitDate)}
        onClose={() => !saving && setPendingVisitDate(null)}
        title={pendingVisitDate?.kind === 'extra' ? 'Papildomas apsilankymas' : 'Atvyko kitu laiku'}
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        {pendingVisitDate && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (visitDate) void pendingVisitDate.onSave(visitDate);
            }}
          >
            <Stack>
              <Text>
                {pendingVisitDate.name} · {pendingVisitDate.cellDate}
              </Text>
              <TextInput
                label="Apsilankymo data"
                description="Pasirinkite dieną, kurią dalyvis atvyko."
                type="date"
                required
                data-autofocus
                min={pendingVisitDate.period?.validFrom}
                max={
                  pendingVisitDate.period && pendingVisitDate.period.validUntil < today
                    ? pendingVisitDate.period.validUntil
                    : today
                }
                value={visitDate}
                onChange={(event) => setVisitDate(event.currentTarget.value)}
                disabled={saving}
              />
              {pendingVisitDate.kind === 'extra' && (
                <Text size="sm" c="dimmed">
                  {pendingVisitDate.period
                    ? 'Abonemento likutis sumažės vienu apsilankymu. Jei liko suplanuotų užsiėmimų, paskutinė rezervacija bus atlaisvinta.'
                    : 'Apsilankymas bus pridėtas be abonemento. Apmokėjimą galėsite pažymėti atskirai.'}
                </Text>
              )}
              {saveError && <Alert color="red">{saveError}</Alert>}
              <Group justify="flex-end">
                <Button
                  variant="default"
                  disabled={saving}
                  onClick={() => setPendingVisitDate(null)}
                >
                  Atšaukti
                </Button>
                <Button type="submit" disabled={!visitDate} loading={saving}>
                  Išsaugoti
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
      <Modal
        opened={Boolean(pendingPayment)}
        onClose={() => !saving && setPendingPayment(null)}
        title="Vienkartinis apsilankymas"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <Stack>
          <Text fw={500}>
            {pendingPayment?.name} · {pendingPayment?.visit}
          </Text>
          <Text size="sm">
            Patvirtinkite, kad už šį apsilankymą jau sumokėta. Pinigai nebus nuskaičiuoti, o
            abonemento likutis nesikeis. Patvirtinus šios žymos pašalinti negalėsite.
          </Text>
          {saveError && <Alert color="red">{saveError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={() => setPendingPayment(null)}>
              Grįžti
            </Button>
            <Button
              color="green"
              loading={saving}
              onClick={() => pendingPayment && void recordAttendance(pendingPayment.change)}
            >
              Patvirtinti apmokėjimą
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={Boolean(pendingRemoval)}
        onClose={() => !saving && setPendingRemoval(null)}
        title="Pašalinti apsilankymą?"
        closeOnClickOutside={!saving}
        closeOnEscape={!saving}
        withCloseButton={!saving}
      >
        <Stack>
          <Text>
            {pendingRemoval?.name} · {pendingRemoval?.change.date}
          </Text>
          <Text size="sm">
            Apsilankymas bus pašalintas iš lankymo lentelės ir vieta atlaisvinta. Abonemento likutis
            nesikeis. Veiksmas bus išsaugotas istorijoje.
          </Text>
          {saveError && <Alert color="red">{saveError}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={() => setPendingRemoval(null)}>
              Grįžti
            </Button>
            <Button
              color="red"
              loading={saving}
              onClick={() => pendingRemoval && void recordAttendance(pendingRemoval.change)}
            >
              Pašalinti apsilankymą
            </Button>
          </Group>
        </Stack>
      </Modal>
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
        onClose={() => setSelectedParticipant(null)}
        title={selectedParticipant?.name}
        size="lg"
      >
        <Stack>
          {selectedParticipant && (
            <ParticipantPeriodTimeline
              site={site}
              subscriptions={selectedParticipant.subscriptions}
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
                  setSelectedParticipant(null);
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

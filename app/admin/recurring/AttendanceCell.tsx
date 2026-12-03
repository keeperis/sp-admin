'use client';

import { Menu, Tooltip } from '@mantine/core';
import {
  IconArrowBackUp,
  IconCalendarPlus,
  IconCash,
  IconCheck,
  IconTicket,
  IconTrash,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import {
  type AttendanceCorrection,
  attendanceCorrectionAction,
  type ExtraVisitChange,
  type ExtraVisitTarget,
} from '@/lib/recurring/attendance-correction';
import {
  makeupProgressLabel,
  makeupSourceLabel,
  manualAttendanceSubscription,
  type RegisterColumn,
  type RegisterReservation,
  type RegisterRow,
  reservationMark,
  reservationPaymentLabel,
} from '@/lib/recurring/attendance-register';
import type { ParticipantEnrollment, ParticipantSubscription } from '@/lib/recurring/participants';
import styles from './GroupAttendanceTable.module.css';

export type AttendanceChange = {
  subscriptionId: string;
  reservationId?: string;
  date: string;
  result: 'attended' | 'no_show';
};

export function AttendanceCell({
  row,
  column,
  reservation,
  busy,
  onRecord,
  onAddExtra,
  onViewParticipant,
  onEnroll,
  onCorrect,
  onMarkPaid,
}: {
  row: RegisterRow;
  column: RegisterColumn;
  reservation?: RegisterReservation;
  busy: boolean;
  onRecord: (change: AttendanceChange | ExtraVisitChange) => Promise<void>;
  onAddExtra?: (target: ExtraVisitTarget, name: string, period: ParticipantSubscription) => void;
  onViewParticipant: (id: string) => Promise<void>;
  onEnroll?: (enrollment: ParticipantEnrollment) => void;
  onCorrect: (change: AttendanceCorrection, name: string) => void;
  onMarkPaid?: (subscriptionId: string) => Promise<void>;
}) {
  const subscription = reservation
    ? row.subscriptions.find((item) => item.id === reservation.subscriptionId)
    : manualAttendanceSubscription(row, column.date);
  const mark = reservation ? reservationMark(reservation, column.occurrence, subscription) : null;
  const moved = reservation?.reservationType === 'makeup';
  const replacement = reservation?.status === 'cancelled_early' ? reservation.makeup : null;
  const source = moved ? reservation.makeupFor : null;
  const uncovered = reservation?.coverage === 'uncovered';
  const extraDates = reservation?.extraVisitDates || [];
  const extraTarget: ExtraVisitTarget | null =
    reservation?.status === 'attended' &&
    reservation.updatedAt &&
    reservation.countsTowardsUsage !== false &&
    column.occurrence?.status !== 'cancelled' &&
    !uncovered
      ? {
          subscriptionId: reservation.subscriptionId,
          reservationId: reservation.id,
          date: column.date,
          expectedStatus: 'attended',
          expectedUpdatedAt: reservation.updatedAt,
        }
      : null;
  const cell = row.cells.get(column.date) || [];
  const attended = cell.filter((item) => item.status === 'attended');
  const extrasInCell = attended.reduce(
    (count, item) => count + (item.extraVisitDates?.length || 0),
    0,
  );
  const visitCount = attended.length + extrasInCell;
  // Keep room for the first check on an overlapping renewal in the same cell.
  const occupiedVisits = visitCount + cell.filter((item) => item.status === 'scheduled').length;
  const canRecord =
    (!reservation || reservation.status === 'scheduled') &&
    column.occurrence?.status !== 'cancelled';
  const correctionAction = attendanceCorrectionAction(reservation, column.occurrence?.status);
  const correct = () => {
    if (reservation?.updatedAt && correctionAction)
      onCorrect(
        {
          action: correctionAction,
          subscriptionId: reservation.subscriptionId,
          reservationId: reservation.id,
          date: column.date,
          expectedStatus: reservation.status as AttendanceCorrection['expectedStatus'],
          expectedUpdatedAt: reservation.updatedAt,
        },
        row.name,
      );
  };
  const paymentLabel = reservation && !uncovered ? reservationPaymentLabel(subscription) : null;
  const periodLabel = subscription
    ? `${subscription.totalSessions === 1 ? 'Vienas apsilankymas' : 'Abonemento periodas'}: ${subscription.validFrom} – ${subscription.validUntil}`
    : '';
  const label = `${row.name} · ${column.date} ${column.time} · ${replacement ? 'Atšaukta laiku' : mark?.label || 'Rezervacijos nėra'}${extraDates.length ? ` · Papildomi apsilankymai: ${extraDates.join(', ')}` : ''}${moved ? ' · Perkeltas užsiėmimas' : ''}${replacement ? ` · ${makeupProgressLabel(replacement)}` : ''}${source ? ` · ${makeupSourceLabel(source)}` : ''}${uncovered ? ' · Be abonemento' : ''}${paymentLabel ? ` · ${paymentLabel} · ${periodLabel}` : ''}`;
  const record = (result: AttendanceChange['result']) => {
    if (subscription)
      void onRecord({
        subscriptionId: subscription.id,
        date: column.date,
        result,
        ...(reservation ? { reservationId: reservation.id } : {}),
      });
  };
  return (
    <Menu withinPortal position="bottom" withArrow width={250}>
      <Menu.Target>
        <button
          type="button"
          className={styles.mark}
          data-tone={mark?.tone || 'empty'}
          data-uncovered={uncovered}
          data-multiple={extraDates.length > 0}
          title={label}
          aria-label={label}
          disabled={busy || !subscription || (!reservation && !canRecord)}
        >
          {reservation?.status === 'attended' ? (
            <span className={styles.attendanceCheck} aria-hidden="true">
              {mark?.symbol}
            </span>
          ) : (
            mark?.symbol
          )}
          {extraDates.map((date, index) => (
            <Tooltip
              key={`${reservation?.id}-extra-${index + 1}`}
              label={date}
              withArrow
              withinPortal
            >
              <span className={styles.attendanceCheck} title="" aria-hidden="true">
                ✓
              </span>
            </Tooltip>
          ))}
          {(moved || replacement) && <small>↔</small>}
          {uncovered && <small>€</small>}
          {!reservation && (
            <span className={styles.emptyHint} aria-hidden="true">
              +
            </span>
          )}
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        {!reservation && canRecord && onEnroll && subscription && (
          <>
            <Menu.Item
              leftSection={<IconCalendarPlus size={16} />}
              onClick={() => onEnroll({ subscription, date: column.date, kind: 'pass' })}
            >
              Naujas abonemento periodas
            </Menu.Item>
            <Menu.Item
              leftSection={<IconTicket size={16} />}
              onClick={() => onEnroll({ subscription, date: column.date, kind: 'single_visit' })}
            >
              Vienas apsilankymas
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {paymentLabel && subscription?.canMarkPaid && onMarkPaid && (
          <>
            <Menu.Item
              color="green"
              leftSection={<IconCash size={16} />}
              onClick={() => void onMarkPaid(subscription.id)}
            >
              {subscription.totalSessions === 1
                ? 'Apmokėjo už apsilankymą'
                : 'Apmokėjo už visą periodą'}
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {canRecord && (
          <>
            {(extrasInCell === 0 || visitCount < 3) && (
              <Menu.Item
                color="green"
                leftSection={<IconCheck size={16} />}
                onClick={() => record('attended')}
              >
                Atvyko
              </Menu.Item>
            )}
            <Menu.Item
              color="red"
              leftSection={<IconX size={16} />}
              onClick={() => record('no_show')}
            >
              Neatvyko
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {correctionAction === 'restore' && (
          <>
            <Menu.Item leftSection={<IconArrowBackUp size={16} />} onClick={correct}>
              {reservation?.status === 'attended'
                ? 'Atšaukti dalyvavimo žymą'
                : 'Atšaukti neatvykimo žymą'}
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {extraTarget &&
          subscription &&
          onAddExtra &&
          occupiedVisits < 3 &&
          subscription.remainingSessions > 0 && (
            <Menu.Item
              color="green"
              leftSection={<IconCalendarPlus size={16} />}
              onClick={() => onAddExtra(extraTarget, row.name, subscription)}
            >
              Pridėti papildomą apsilankymą
            </Menu.Item>
          )}
        {extraTarget && extraDates.length > 0 && (
          <Menu.Item
            leftSection={<IconArrowBackUp size={16} />}
            onClick={() => void onRecord({ ...extraTarget, action: 'remove_extra' })}
          >
            Atšaukti papildomą apsilankymą ({extraDates.at(-1)})
          </Menu.Item>
        )}
        {correctionAction === 'remove' && (
          <>
            <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={correct}>
              Pašalinti apsilankymą
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        <Menu.Item
          leftSection={<IconUser size={16} />}
          onClick={() => subscription && void onViewParticipant(subscription.id)}
        >
          Dalyvio informacija
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

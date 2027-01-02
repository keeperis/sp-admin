'use client';

import { Menu, Tooltip } from '@mantine/core';
import {
  IconArrowBackUp,
  IconCalendar,
  IconCalendarEvent,
  IconCalendarPlus,
  IconCash,
  IconCheck,
  IconTicket,
  IconTrash,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import type { ReactElement } from 'react';
import {
  type ActualVisitDateChange,
  type AttendanceCorrection,
  type AttendedVisitTarget,
  attendanceCorrectionAction,
  type ExtraVisitChange,
  type SingleVisitPayment,
} from '@/lib/recurring/attendance-correction';
import {
  canMoveVisit,
  makeupProgressLabel,
  makeupSourceLabel,
  manualAttendanceSubscription,
  type RegisterColumn,
  type RegisterReservation,
  type RegisterRow,
  reservationMark,
  reservationPaymentLabel,
  singleVisits,
  unchargedNoShow,
} from '@/lib/recurring/attendance-register';
import type { ParticipantEnrollment, ParticipantSubscription } from '@/lib/recurring/participants';
import styles from './GroupAttendanceTable.module.css';
import type { MoveVisitRequest } from './MoveVisitDialog';

export type AttendanceChange = {
  subscriptionId: string;
  reservationId?: string;
  expectedUpdatedAt?: string;
  date: string;
} & ({ result: 'attended'; actualVisitDate?: string } | { result: 'no_show' });

export type SinglePaymentRequest = {
  change: SingleVisitPayment;
  name: string;
  visit: string;
};

export type VisitDateRequest = {
  kind: 'attended' | 'extra';
  name: string;
  cellDate: string;
  initialDate?: string;
  period?: ParticipantSubscription;
  onSave: (date: string) => Promise<void>;
};

export function AttendanceCell({
  row,
  column,
  reservation,
  busy,
  onRecord,
  onRequestDate,
  onViewParticipant,
  onEnroll,
  onCorrect,
  onMarkPaid,
  onRequestPayment,
  onOpen,
  onRequestMove,
  localNow,
  calendar,
}: {
  row: RegisterRow;
  column: RegisterColumn;
  reservation?: RegisterReservation;
  busy: boolean;
  onRecord: (change: AttendanceChange | ExtraVisitChange | ActualVisitDateChange) => Promise<void>;
  onRequestDate: (request: VisitDateRequest) => void;
  onViewParticipant?: (id: string) => Promise<void>;
  onEnroll?: (enrollment: ParticipantEnrollment) => void;
  onCorrect: (change: AttendanceCorrection, name: string) => void;
  onOpen?: () => void;
  onRequestMove: (request: MoveVisitRequest) => void;
  localNow: string;
  calendar?: { button: ReactElement; visitIndex: number; onDetails: () => void };
  onRequestPayment?: (request: SinglePaymentRequest) => void;
  onMarkPaid?: (subscriptionId: string) => Promise<void>;
}) {
  const subscription = reservation
    ? row.subscriptions.find((item) => item.id === reservation.subscriptionId)
    : manualAttendanceSubscription(row, column.date);
  const mark = reservation ? reservationMark(reservation, column.occurrence, subscription) : null;
  const moved = reservation?.reservationType === 'makeup' || reservation?.movedFromDate;
  const replacement = reservation?.makeup;
  const noDebit = reservation && unchargedNoShow(reservation);
  const source = moved ? reservation.makeupFor : null;
  const uncovered = reservation?.coverage === 'uncovered';
  const singles = singleVisits(reservation, column.date);
  const extraDates = reservation?.extraVisitDates || [];
  const attendedTarget: AttendedVisitTarget | null =
    reservation?.status === 'attended' &&
    reservation.updatedAt &&
    column.occurrence?.status !== 'cancelled'
      ? {
          subscriptionId: reservation.subscriptionId,
          reservationId: reservation.id,
          date: column.date,
          expectedStatus: 'attended',
          expectedUpdatedAt: reservation.updatedAt,
        }
      : null;
  const extraTarget =
    uncovered || reservation?.countsTowardsUsage !== false ? attendedTarget : null;
  const canEditDate = attendedTarget && !singles[0]?.paid && !calendar?.visitIndex;
  const canRemoveExtra = !calendar || calendar.visitIndex === extraDates.length;
  const moveVersion = reservation?.updatedAt;
  const canMove =
    reservation && moveVersion && canMoveVisit(reservation, column, subscription, localNow);
  const actualVisitDate = reservation?.status === 'attended' ? reservation.actualVisitDate : null;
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
  const label = `${row.name} · ${column.date} ${column.time} · ${replacement && reservation?.status === 'cancelled_early' ? 'Atšaukta laiku' : mark?.label || 'Rezervacijos nėra'}${noDebit ? ' · Užsiėmimas nenurašytas' : ''}${actualVisitDate ? ` · Atvyko kitu laiku: ${actualVisitDate}` : ''}${!uncovered && extraDates.length ? ` · Papildomi apsilankymai: ${extraDates.join(', ')}` : ''}${reservation?.movedFromDate ? ` · Perkelta iš ${reservation.movedFromDate}` : moved ? ' · Perkeltas užsiėmimas' : ''}${replacement ? ` · ${makeupProgressLabel(replacement)}` : ''}${source ? ` · ${makeupSourceLabel(source)}` : ''}${uncovered ? ' · Be abonemento' : ''}${singles.length ? ` · Vienkartiniai apsilankymai · ${singles.map((visit) => visit.label).join(' · ')}` : ''}${paymentLabel ? ` · ${paymentLabel} · ${periodLabel}` : ''}`;
  const record = async (result: AttendanceChange['result'], date?: string) => {
    if (!subscription) return;
    await onRecord({
      subscriptionId: subscription.id,
      date: column.date,
      ...(reservation
        ? { reservationId: reservation.id, expectedUpdatedAt: reservation.updatedAt }
        : {}),
      ...(result === 'attended' ? { result, actualVisitDate: date } : { result }),
    });
  };
  const openActualDate = () => {
    onRequestDate({
      kind: 'attended',
      name: row.name,
      cellDate: column.date,
      initialDate: actualVisitDate || undefined,
      onSave: (date) =>
        attendedTarget
          ? onRecord({ ...attendedTarget, action: 'set_actual_date', actualVisitDate: date })
          : record('attended', date),
    });
  };
  return (
    <Menu withinPortal position="bottom" withArrow width={250} onOpen={onOpen}>
      <Menu.Target>
        {calendar?.button ?? (
          <button
            type="button"
            className={styles.mark}
            data-tone={mark?.tone || 'empty'}
            data-uncovered={uncovered}
            data-singles={singles.length > 0}
            data-multiple={extraDates.length > 0}
            title={label}
            aria-label={label}
            disabled={busy || !subscription || (!reservation && !canRecord)}
          >
            {singles.map((visit) => (
              <Tooltip key={visit.index} label={visit.label} withArrow withinPortal>
                <span
                  className={styles.singleVisit}
                  data-single-paid={visit.paid}
                  aria-hidden="true"
                  title=""
                >
                  <span className={styles.attendanceCheck}>✓</span>
                  <small>{visit.paid ? '1' : '€'}</small>
                </span>
              </Tooltip>
            ))}
            {!singles.length &&
              (reservation?.status === 'attended' ? (
                <Tooltip label={actualVisitDate} disabled={!actualVisitDate} withArrow withinPortal>
                  <span
                    className={styles.attendanceCheck}
                    title={actualVisitDate ? '' : undefined}
                    aria-hidden="true"
                  >
                    {mark?.symbol}
                  </span>
                </Tooltip>
              ) : (
                mark?.symbol
              ))}
            {!uncovered &&
              extraDates.map((date, index) => (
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
            {uncovered && !singles.length && <small>€</small>}
            {!reservation && (
              <span className={styles.emptyHint} aria-hidden="true">
                +
              </span>
            )}
          </button>
        )}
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
        {attendedTarget &&
          onRequestPayment &&
          singles
            .filter((visit) => !visit.paid && (!calendar || visit.index === calendar.visitIndex))
            .map((visit) => (
              <Menu.Item
                key={visit.index}
                styles={{ itemLabel: { whiteSpace: 'pre-line' } }}
                color="green"
                leftSection={<IconCash size={16} />}
                onClick={() =>
                  onRequestPayment({
                    change: {
                      ...attendedTarget,
                      action: 'mark_single_paid',
                      visitIndex: visit.index,
                    },
                    name: row.name,
                    visit: visit.title,
                  })
                }
              >
                Pažymėti kaip apmokėtą{singles.length > 1 ? `\n(${visit.title})` : ''}
              </Menu.Item>
            ))}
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
              <>
                <Menu.Item
                  color="green"
                  leftSection={<IconCheck size={16} />}
                  onClick={() => void record('attended')}
                >
                  Atvyko
                </Menu.Item>
                <Menu.Item
                  color="green"
                  leftSection={<IconCalendar size={16} />}
                  onClick={openActualDate}
                >
                  Atvyko kitu laiku
                </Menu.Item>
              </>
            )}
            <Menu.Item
              color="red"
              leftSection={<IconX size={16} />}
              onClick={() => void record('no_show')}
            >
              Neatvyko
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {canMove && (
          <Menu.Item
            leftSection={<IconCalendarEvent size={16} />}
            onClick={() =>
              onRequestMove({
                reservationId: reservation.id,
                subscriptionId: reservation.subscriptionId,
                expectedUpdatedAt: moveVersion,
                name: row.name,
                date: column.date,
                time: column.time,
              })
            }
          >
            Perkelti apsilankymą
          </Menu.Item>
        )}
        {canEditDate && (
          <Menu.Item leftSection={<IconCalendar size={16} />} onClick={openActualDate}>
            {actualVisitDate ? `Keisti apsilankymo datą (${actualVisitDate})` : 'Atvyko kitu laiku'}
          </Menu.Item>
        )}
        {canEditDate && actualVisitDate && (
          <Menu.Item
            leftSection={<IconArrowBackUp size={16} />}
            onClick={() =>
              void onRecord({ ...attendedTarget, action: 'set_actual_date', actualVisitDate: null })
            }
          >
            Grąžinti įprastą atvykimo žymą
          </Menu.Item>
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
          occupiedVisits < 3 &&
          (uncovered || subscription.remainingSessions > 0) && (
            <Menu.Item
              color="green"
              leftSection={<IconCalendarPlus size={16} />}
              onClick={() =>
                onRequestDate({
                  kind: 'extra',
                  name: row.name,
                  cellDate: column.date,
                  period: uncovered ? undefined : subscription,
                  onSave: (visitDate) =>
                    onRecord({ ...extraTarget, action: 'add_extra', visitDate }),
                })
              }
            >
              Pridėti papildomą apsilankymą
            </Menu.Item>
          )}
        {extraTarget && canRemoveExtra && extraDates.length > 0 && !singles.at(-1)?.paid && (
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
        {onViewParticipant ? (
          <Menu.Item
            leftSection={<IconUser size={16} />}
            onClick={() => subscription && void onViewParticipant(subscription.id)}
          >
            Dalyvio informacija
          </Menu.Item>
        ) : (
          calendar && (
            <Menu.Item leftSection={<IconCalendar size={16} />} onClick={calendar.onDetails}>
              Apsilankymo informacija
            </Menu.Item>
          )
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

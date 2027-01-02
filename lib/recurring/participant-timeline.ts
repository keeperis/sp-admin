import {
  makeupProgressLabel,
  type RegisterColumn,
  type RegisterReservation,
  type RegisterRow,
  registerMonths,
  registerPeriodFrames,
  reservationMark,
  reservationPaymentLabel,
  singleVisits,
  studioTime,
  unchargedNoShow,
} from './attendance-register';
import { type ParticipantSubscription, participantStatusLabels, vilniusDate } from './participants';

export type TimelineReservation = RegisterReservation & {
  cancelReason?: string | null;
  occurrence: { date: string; startISO: string; status: string } | null;
  groupId?: string;
  group: { id?: string; name: string; startTime: string; weekday?: number } | null;
};

export function participantTimeline(reservations: TimelineReservation[]) {
  return reservations
    .flatMap((visit) => {
      const scheduledDate = visit.occurrence?.date ?? '';
      const slotTime = visit.occurrence?.startISO
        ? studioTime(visit.occurrence.startISO)
        : (visit.group?.startTime ?? '');
      const cancelled = visit.status === 'scheduled' && visit.occurrence?.status === 'cancelled';
      const status = cancelled ? 'cancelled' : visit.status;
      const attended = status === 'attended';
      const dates = attended
        ? [visit.actualVisitDate || scheduledDate, ...(visit.extraVisitDates ?? [])]
        : [scheduledDate];
      const singles = singleVisits(visit, scheduledDate);
      return dates.map((date, index) => {
        const actualDate = date !== scheduledDate || index > 0;
        const notes = [];
        if (visit.movedFromDate) notes.push(`Perkelta iš ${visit.movedFromDate}`);
        if (visit.reservationType === 'makeup') notes.push('Pakaitinis užsiėmimas');
        if (index > 0) notes.push('Papildomas apsilankymas');
        if (visit.coverage === 'uncovered') notes.push('Be abonemento');
        if (unchargedNoShow(visit)) {
          notes.push('Užsiėmimas nenurašytas');
          if (visit.makeup?.date) notes.push(makeupProgressLabel(visit.makeup));
        }
        if (actualDate && scheduledDate) notes.push(`Planuota ${scheduledDate} ${slotTime}`);
        return {
          id: `${visit.id}-${index}`,
          date,
          time: actualDate ? '' : slotTime,
          slotTime,
          visit,
          visitIndex: index,
          single: singles[index],
          group: visit.group?.name || 'Grupė nenurodyta',
          status,
          label: cancelled ? 'Užsiėmimas atšauktas' : participantStatusLabels[status] || status,
          note: notes.join(' · '),
        };
      });
    })
    .sort(
      (a, b) =>
        (a.date || '9999-12-31').localeCompare(b.date || '9999-12-31') ||
        a.time.localeCompare(b.time) ||
        a.id.localeCompare(b.id),
    );
}

function paymentDescription(pass?: ParticipantSubscription) {
  const label = reservationPaymentLabel(pass);
  const stamp = pass?.paymentStatus === 'paid' && pass.paidAt ? new Date(pass.paidAt) : null;
  return stamp && Number.isFinite(stamp.getTime()) ? `${label} ${vilniusDate(stamp)}` : label;
}

function calendarEntry(
  event: ReturnType<typeof participantTimeline>[number],
  pass?: ParticipantSubscription,
) {
  const { visit, single } = event;
  // A single-visit payment belongs only to its recorded position. The general
  // register renders several visits together, this view separates actual days.
  const mark = reservationMark(
    single ? { ...visit, extraVisitDates: [], paidVisitIndexes: single.paid ? [0] : [] } : visit,
    visit.occurrence ? { ...visit.occurrence, id: visit.occurrenceId } : undefined,
    pass,
  );
  const payment =
    visit.coverage === 'uncovered'
      ? single
        ? single.paid
          ? 'Apmokėta'
          : 'Apmokėjimas nepažymėtas'
        : ''
      : paymentDescription(pass);
  const details = [
    event.date || 'Data nenurodyta',
    event.time,
    event.group,
    event.label,
    payment,
    event.note,
  ]
    .filter(Boolean)
    .join(' · ');
  return { ...event, mark, payment, details };
}

export type CalendarEntry = ReturnType<typeof calendarEntry>;

type CalendarRow = {
  key: string;
  name: string;
  time: string;
  cells: Map<string, CalendarEntry[]>;
};

// Group ids distinguish separate classes with the same label. If a group's
// timetable changes, retain the original hour on historical appointments.
export function participantCalendar(
  reservations: TimelineReservation[],
  subscriptions: ParticipantSubscription[],
) {
  const passes = new Map(subscriptions.map((item) => [item.id, item]));
  const entries = participantTimeline(reservations).map((event) =>
    calendarEntry(event, passes.get(event.visit.subscriptionId)),
  );
  const bySlot = new Map<string, CalendarRow>();
  const dates = new Set<string>();
  for (const entry of entries) {
    const { visit, date, slotTime, group } = entry;
    const key = JSON.stringify([visit.groupId || visit.group?.id || group, slotTime]);
    let row = bySlot.get(key);
    if (!row) {
      row = { key, name: group, time: slotTime, cells: new Map() };
      bySlot.set(key, row);
    }
    dates.add(date);
    const cell = row.cells.get(date) ?? [];
    cell.push(entry);
    row.cells.set(date, cell);
  }
  const columns = [...dates].map((date) => ({ date, time: '' }));
  const months = registerMonths(columns.filter((column) => column.date));
  if (dates.has('')) months.push({ key: 'unknown', label: 'Be datos', count: 1 });
  const rows = [...bySlot.values()].map((row) => {
    const cells = new Map(
      [...row.cells].map(([date, items]) => [date, items.map((item) => item.visit)]),
    );
    return { ...row, frames: registerPeriodFrames({ subscriptions, cells }, columns) };
  });
  return { entries, columns, months, rows };
}

// A changed attendance date or an extra checkmark is still edited against the
// original booking. Never fall back to a blank register cell or the home group.
export function calendarTarget(
  entry: CalendarEntry,
  reservations: TimelineReservation[],
  subscriptions: ParticipantSubscription[],
): { groupId: string; row: RegisterRow; column: RegisterColumn } | null {
  const { visit, slotTime } = entry;
  const { occurrence, group, occurrenceId } = visit;
  const groupId = visit.groupId || group?.id;
  const pass = subscriptions.find((item) => item.id === visit.subscriptionId);
  if (
    !visit.id ||
    !visit.updatedAt ||
    !occurrenceId ||
    !occurrence?.date ||
    !groupId ||
    (group?.id && group.id !== groupId) ||
    !pass
  )
    return null;
  const cell = reservations.filter(
    (item) =>
      (item.groupId || item.group?.id) === groupId && item.occurrence?.date === occurrence.date,
  );
  return {
    groupId,
    column: {
      date: occurrence.date,
      time: slotTime,
      occurrence: { ...occurrence, id: occurrenceId },
    },
    row: {
      key: pass.participantId || pass.id,
      name: pass.customerName,
      email: pass.customerEmail,
      guest:
        groupId !== pass.defaultGroupId &&
        groupId !== pass.additionalGroupId &&
        groupId !== pass.thirdGroupId,
      subscriptions,
      cells: new Map([[occurrence.date, cell]]),
    },
  };
}

import { type ParticipantSubscription, subscriptionGroupIds, vilniusDate } from './participants';

export type RegisterGroup = {
  id: string;
  weekday: number;
  startTime: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
};
export type RegisterOccurrence = {
  id: string;
  date: string;
  startISO: string;
  status: string;
};
type MakeupSession = {
  reservationId: string;
  occurrenceId: string;
  groupId: string;
  groupName: string;
  date: string;
  startISO: string;
  fulfilled: boolean;
};
export type RegisterReservation = {
  id: string;
  subscriptionId: string;
  occurrenceId: string;
  status: string;
  reservationType: string;
  coverage?: 'subscription' | 'uncovered';
  countsTowardsUsage?: boolean;
  countedSessionDelta?: number;
  movedFromDate?: string;
  actualVisitDate?: string | null;
  extraVisitDates?: string[];
  paidVisitIndexes?: number[];
  updatedAt?: string;
  makeup?: (MakeupSession & { status: string; actualVisitDate?: string | null }) | null;
  makeupFor?: MakeupSession | null;
};
export type AttendanceRegister = {
  group: RegisterGroup;
  occurrences: RegisterOccurrence[];
  subscriptions: ParticipantSubscription[];
  reservations: RegisterReservation[];
  homeGroups?: Pick<RegisterGroup, 'id' | 'weekday' | 'startTime'>[];
  memberships?: GroupMembership[];
  seats?: { capacity: number; reservedCount: number; availableCount: number };
};
export type GroupMembership = {
  key: string;
  subscriptionIds: string[];
  startsOn: string;
  endsOn: string | null;
};

// The group badge describes seats already promised, including members whose
// first pass starts later. A departing member and their replacement share a
// seat when their membership windows do not overlap.
export function reservedMembershipCount(
  memberships: GroupMembership[],
  today: string,
  effectiveUntil?: string | null,
) {
  const dates = new Set([today, ...memberships.map((member) => member.startsOn)]);
  return Math.max(
    0,
    ...[...dates]
      .filter((date) => date >= today && (!effectiveUntil || date <= effectiveUntil))
      .map(
        (date) =>
          memberships.filter(
            (member) => member.startsOn <= date && (!member.endsOn || date < member.endsOn),
          ).length,
      ),
  );
}
export type RegisterColumn = { date: string; time: string; occurrence?: RegisterOccurrence };
export type RegisterRow = {
  key: string;
  name: string;
  email: string;
  guest: boolean;
  subscriptions: ParticipantSubscription[];
  cells: Map<string, RegisterReservation[]>;
};

const MONTHS = [
  'Sausis',
  'Vasaris',
  'Kovas',
  'Balandis',
  'Gegužė',
  'Birželis',
  'Liepa',
  'Rugpjūtis',
  'Rugsėjis',
  'Spalis',
  'Lapkritis',
  'Gruodis',
];

export const REGISTER_MARKS: Record<string, { symbol: string; label: string; tone: string }> = {
  scheduled: { symbol: 'P', label: 'Suplanuota', tone: 'planned' },
  attended: { symbol: '✓', label: 'Atvyko', tone: 'attended' },
  cancelled_early: { symbol: 'A', label: 'Atšaukta laiku', tone: 'cancelled' },
  cancelled_late: { symbol: 'V', label: 'Atšaukta per vėlai', tone: 'missed' },
  no_show: { symbol: 'N', label: 'Neatvyko', tone: 'missed' },
  released: { symbol: '–', label: 'Vieta atlaisvinta', tone: 'cancelled' },
};

export const REGISTER_WEEKDAYS = [
  'Pirmadienis',
  'Antradienis',
  'Trečiadienis',
  'Ketvirtadienis',
  'Penktadienis',
  'Šeštadienis',
  'Sekmadienis',
];

export function homeGroupLabels(row: RegisterRow, data: AttendanceRegister) {
  const ids = new Set(row.subscriptions.flatMap(subscriptionGroupIds));
  return [
    ...new Set(
      (data.homeGroups || [])
        .filter((group) => ids.has(group.id))
        .map((group) => `${REGISTER_WEEKDAYS[group.weekday - 1]} · ${group.startTime}`),
    ),
  ];
}

// This is only the identity for an uncovered visit, never a pass to debit.
export function manualAttendanceSubscription(row: RegisterRow, date: string) {
  const sorted = [...row.subscriptions].sort(
    (a, b) => a.validFrom.localeCompare(b.validFrom) || a.id.localeCompare(b.id),
  );
  return sorted.filter((subscription) => subscription.validFrom <= date).at(-1) || sorted[0];
}

export function reservationPaymentLabel(subscription?: ParticipantSubscription) {
  return subscription?.paymentStatus === 'paid'
    ? 'Apmokėta'
    : subscription?.paymentStatus === 'refunded'
      ? 'Mokėjimas grąžintas'
      : 'Apmokėjimas nepažymėtas';
}

// Index 0 is the original visit. Extras stay in recording order even when dates repeat.
export function singleVisits(reservation: RegisterReservation | undefined, cellDate: string) {
  if (reservation?.coverage !== 'uncovered' || reservation.status !== 'attended') return [];
  return [reservation.actualVisitDate || cellDate, ...(reservation.extraVisitDates || [])].map(
    (date, index) => {
      const paid = reservation.paidVisitIndexes?.includes(index) ?? false;
      const title = `${index + 1} · ${date}`;
      return {
        index,
        date,
        paid,
        title,
        label: `${title} · ${paid ? 'Apmokėta' : 'Apmokėjimas nepažymėtas'}`,
      };
    },
  );
}

// A covered slot may still be marked as counting towards usage even when a
// no-show rolled over. Only the attendance record establishes the actual debit.
export function unchargedNoShow(visit: RegisterReservation) {
  return (
    visit.status === 'no_show' && visit.coverage !== 'uncovered' && visit.countedSessionDelta === 0
  );
}

export function reservationUsageLabel(visit: RegisterReservation) {
  if (visit.status !== 'no_show') return visit.countsTowardsUsage ? 'Taip' : 'Ne';
  if (visit.coverage === 'uncovered' || unchargedNoShow(visit)) return 'Ne';
  return typeof visit.countedSessionDelta === 'number' && visit.countedSessionDelta < 0
    ? 'Taip'
    : '–';
}

export function reservationMark(
  reservation: RegisterReservation,
  occurrence?: RegisterOccurrence,
  subscription?: ParticipantSubscription,
) {
  if (reservation.status === 'cancelled_early' && reservation.makeup?.fulfilled) {
    return { symbol: 'A', label: 'Atšaukta laiku · Atlankyta', tone: 'attended' };
  }
  if (occurrence?.status === 'cancelled' && reservation.status === 'scheduled') {
    return { symbol: 'A', label: 'Atšauktas visas užsiėmimas', tone: 'cancelled' };
  }
  if (reservation.status === 'scheduled' || reservation.status === 'attended') {
    const paid =
      reservation.coverage === 'uncovered'
        ? reservation.status === 'attended' &&
          Array.from({ length: 1 + (reservation.extraVisitDates?.length ?? 0) }, (_, index) =>
            reservation.paidVisitIndexes?.includes(index),
          ).every(Boolean)
        : subscription?.paymentStatus === 'paid';
    return { ...REGISTER_MARKS[reservation.status], tone: paid ? 'attended' : 'planned' };
  }
  return (
    REGISTER_MARKS[reservation.status] || {
      symbol: '?',
      label: 'Nežinoma būsena',
      tone: 'cancelled',
    }
  );
}

// A period is a subscription identity, not a fixed number of columns. Include
// its makeup visits and interior gaps, but never absorb another pass or an
// uncovered attendance mark. Overlapping imported periods stay unmerged.
export function registerPeriodFrames(
  row: Pick<RegisterRow, 'subscriptions' | 'cells'>,
  columns: RegisterColumn[],
) {
  const paidSubscriptions = new Set(
    row.subscriptions.filter((item) => item.paymentStatus === 'paid').map((item) => item.id),
  );
  const ranges = new Map<string, { start: number; end: number }>();
  columns.forEach((column, index) => {
    for (const reservation of row.cells.get(column.date) || []) {
      if (reservation.coverage === 'uncovered') continue;
      const existing = ranges.get(reservation.subscriptionId);
      ranges.set(reservation.subscriptionId, { start: existing?.start ?? index, end: index });
    }
  });
  const owners = columns.map((column, index) => {
    const reservations = row.cells.get(column.date) || [];
    if (reservations.some((item) => item.coverage === 'uncovered')) return null;
    const ids = reservations.length
      ? [...new Set(reservations.map((item) => item.subscriptionId))]
      : [...ranges]
          .filter(([, range]) => range.start <= index && index <= range.end)
          .map(([id]) => id);
    return ids.length === 1 ? ids[0] : null;
  });
  return owners.map((subscriptionId, index) =>
    subscriptionId
      ? {
          subscriptionId,
          paid: paidSubscriptions.has(subscriptionId),
          start: owners[index - 1] !== subscriptionId,
          end: owners[index + 1] !== subscriptionId,
        }
      : null,
  );
}

const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Vilnius',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// Timestamps without an offset are already Vilnius wall-clock times.
export function studioTime(iso: string) {
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? localTime.format(new Date(iso)) : iso.slice(11, 16);
}

// Only the server can guarantee a seat. Avoid offering a move for a class
// that has already started or for a visit without an active pass.
export function canMoveVisit(
  visit: RegisterReservation,
  column: RegisterColumn,
  subscription: ParticipantSubscription | undefined,
  localNow: string,
) {
  return (
    visit.status === 'scheduled' &&
    (visit.reservationType === 'default' || visit.reservationType === 'makeup') &&
    visit.coverage !== 'uncovered' &&
    visit.countsTowardsUsage !== false &&
    subscription?.status === 'active' &&
    subscription.remainingSessions > 0 &&
    column.occurrence?.status === 'scheduled' &&
    `${column.date}T${column.time}` > localNow
  );
}

function makeupSessionLabel(session: MakeupSession) {
  return `${session.date} ${studioTime(session.startISO)} · ${session.groupName}`;
}

export function makeupSourceLabel(source: NonNullable<RegisterReservation['makeupFor']>) {
  const state = source.fulfilled ? 'Atlankytas užsiėmimas' : 'Vietoje užsiėmimo';
  return `${state}: ${makeupSessionLabel(source)}`;
}

export function makeupProgressLabel(makeup: NonNullable<RegisterReservation['makeup']>) {
  if (makeup.fulfilled && makeup.actualVisitDate) {
    return `Atlankyta: ${makeup.actualVisitDate} · Suplanuota: ${makeupSessionLabel(makeup)}`;
  }
  const state = makeup.fulfilled
    ? 'Atlankyta'
    : makeup.status === 'scheduled'
      ? 'Atlankymas suplanuotas'
      : makeup.status === 'no_show'
        ? 'Į atlankymą neatvyko'
        : makeup.status === 'cancelled_late'
          ? 'Atlankymas atšauktas per vėlai'
          : makeup.status === 'cancelled'
            ? 'Atlankymo užsiėmimas atšauktas'
            : 'Atlankymas nepatvirtintas';
  return `${state}: ${makeupSessionLabel(makeup)}`;
}

export function registerColumns(group: RegisterGroup, occurrences: RegisterOccurrence[]) {
  const columns = new Map<string, RegisterColumn>();
  // Show the whole finite cycle, including future dates not generated in the DB yet.
  // Empty cells are NOT bookings and do not reserve seats or imply attendance.
  const until =
    group.effectiveUntil ||
    occurrences
      .map((item) => item.date)
      .sort()
      .at(-1);
  if (until && group.effectiveFrom <= until) {
    const day = new Date(`${group.effectiveFrom}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + ((group.weekday - (day.getUTCDay() || 7) + 7) % 7));
    while (day.toISOString().slice(0, 10) <= until) {
      const date = day.toISOString().slice(0, 10);
      columns.set(date, { date, time: group.startTime });
      day.setUTCDate(day.getUTCDate() + 7);
    }
  }
  // Persisted exceptions and cancelled dates must remain visible even when the
  // weekly timetable or effective window has since been edited.
  for (const occurrence of occurrences) {
    const time = studioTime(occurrence.startISO);
    columns.set(occurrence.date, { date: occurrence.date, time, occurrence });
  }
  return [...columns.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function registerMonths(columns: RegisterColumn[]) {
  const months: { key: string; label: string; count: number }[] = [];
  for (const column of columns) {
    const key = column.date.slice(0, 7);
    const previous = months.at(-1);
    if (previous?.key === key) previous.count += 1;
    else
      months.push({
        key,
        label: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`,
        count: 1,
      });
  }
  return months;
}

// Take an exact snapshot for the confirmation dialog, including every period in
// this row. The server verifies it again under the seat and schedule locks.
export function groupMemberRemoval(row: RegisterRow, groupId: string) {
  if (row.guest || !row.subscriptions.length) return null;
  const groupIds = subscriptionGroupIds(row.subscriptions[0]);
  const shared = groupIds.length > 1;
  if (!groupIds.includes(groupId)) return null;

  const subscriptions: { id: string; updatedAt: string }[] = [];
  const passIds = new Set(row.subscriptions.map((pass) => pass.id));
  if (passIds.size !== row.subscriptions.length) return null;
  const localVisits = new Map<string, string>();
  const reservationIds = new Set<string>();
  const groups = new Map<string, { id: string; name: string; reservationCount: number }>();
  for (const visits of row.cells.values()) {
    for (const visit of visits) {
      if (
        visit.status !== 'scheduled' ||
        visit.reservationType !== 'default' ||
        visit.coverage === 'uncovered' ||
        !passIds.has(visit.subscriptionId) ||
        !visit.id ||
        localVisits.has(visit.id)
      )
        return null;
      localVisits.set(visit.id, visit.subscriptionId);
    }
  }

  for (const pass of row.subscriptions) {
    // A renewal can start in any of the same groups. Exclude unrelated periods.
    const passGroups = subscriptionGroupIds(pass);
    if (
      !pass.canRemoveFromGroup ||
      !pass.updatedAt ||
      pass.paidAt ||
      (pass.purchaseChannel && pass.purchaseChannel !== 'admin') ||
      (pass.paymentStatus && pass.paymentStatus !== 'pending') ||
      pass.remainingSessions !== pass.totalSessions ||
      !pass.id ||
      !pass.defaultGroupId ||
      (pass.thirdGroupId && !pass.additionalGroupId) ||
      passGroups.length !== groupIds.length ||
      new Set(passGroups).size !== groupIds.length ||
      !groupIds.every((id) => passGroups.includes(id)) ||
      (!shared && pass.removalGroups?.length)
    )
      return null;
    subscriptions.push({ id: pass.id, updatedAt: pass.updatedAt });
    if (!shared) continue;

    if (!Array.isArray(pass.removalGroups) || pass.removalGroups.length !== groupIds.length)
      return null;
    for (const id of groupIds) {
      const snapshot = pass.removalGroups.find((group) => group.id === id);
      if (!snapshot?.name?.trim() || !Array.isArray(snapshot.reservationIds)) return null;
      const previous = groups.get(id);
      if (previous && previous.name !== snapshot.name) return null;
      for (const reservationId of snapshot.reservationIds) {
        if (!reservationId || reservationIds.has(reservationId)) return null;
        if (id === groupId) {
          if (localVisits.get(reservationId) !== pass.id) return null;
          localVisits.delete(reservationId);
        }
        reservationIds.add(reservationId);
      }
      groups.set(id, {
        id,
        name: snapshot.name,
        reservationCount: (previous?.reservationCount ?? 0) + snapshot.reservationIds.length,
      });
    }
  }
  if (shared && localVisits.size > 0) return null;
  return {
    name: row.name,
    email: row.email,
    groups: shared ? [...groups.values()] : null,
    request: {
      action: 'remove' as const,
      subscriptions,
      reservationIds: shared ? [...reservationIds] : [...localVisits.keys()],
      ...(shared ? { groupIds } : {}),
    },
  };
}

export function registerRows(data: AttendanceRegister, today = vilniusDate()) {
  const rows = new Map<string, RegisterRow>();
  const rowBySubscription = new Map<string, RegisterRow>();
  const normalize = (value: string) =>
    value.normalize('NFKC').trim().toLocaleLowerCase('lt').replace(/\s+/g, ' ');
  for (const subscription of data.subscriptions) {
    // Renewals share a row; people using the same family email but different names do not.
    const key = subscription.customerEmail.trim()
      ? JSON.stringify([
          normalize(subscription.customerEmail),
          normalize(subscription.customerName),
        ])
      : subscription.participantId || subscription.id;
    let row = rows.get(key);
    if (!row) {
      row = {
        key,
        name: subscription.customerName,
        email: subscription.customerEmail,
        guest: true,
        subscriptions: [],
        cells: new Map(),
      };
      rows.set(key, row);
    }
    row.subscriptions.push(subscription);
    if (subscriptionGroupIds(subscription).includes(data.group.id)) row.guest = false;
    rowBySubscription.set(subscription.id, row);
  }
  const occurrenceById = new Map(data.occurrences.map((item) => [item.id, item]));
  for (const reservation of data.reservations) {
    const occurrence = occurrenceById.get(reservation.occurrenceId);
    if (!occurrence) continue;
    let row = rowBySubscription.get(reservation.subscriptionId);
    if (!row) {
      // Do not silently hide an existing reservation with a missing subscription.
      const key = `missing:${reservation.subscriptionId}`;
      row = rows.get(key) || {
        key,
        name: 'Dalyvio duomenys nepasiekiami',
        email: '',
        guest: true,
        subscriptions: [],
        cells: new Map(),
      };
      rows.set(key, row);
      rowBySubscription.set(reservation.subscriptionId, row);
    }
    const cell = row.cells.get(occurrence.date) || [];
    cell.push(reservation);
    row.cells.set(occurrence.date, cell);
  }
  return [...rows.values()]
    .map((row) => {
      const ids = new Set(row.subscriptions.map((item) => item.id));
      const memberships = (data.memberships || []).filter((member) =>
        member.subscriptionIds.some((id) => ids.has(id)),
      );
      const released =
        memberships.length > 0 &&
        memberships.every((member) => member.endsOn && member.endsOn <= today);
      return { ...row, memberships, released };
    })
    .sort(
      (a, b) =>
        Number(a.released) - Number(b.released) ||
        Number(a.guest) - Number(b.guest) ||
        a.name.localeCompare(b.name, 'lt'),
    );
}

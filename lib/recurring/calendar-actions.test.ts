import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calendarTarget,
  participantCalendar,
  type TimelineReservation,
} from './participant-timeline';
import type { ParticipantSubscription } from './participants';

const home = '650000000000000000000001';
const groupId = '650000000000000000000002';
const group = { id: groupId, name: 'Antradienio grupė', startTime: '19:30' };
const occurrence = { date: '2027-01-05', startISO: '2027-01-05T15:30:00Z', status: 'scheduled' };
const pass: ParticipantSubscription = {
  id: '650000000000000000000003',
  customerName: 'Testo Dalyvė',
  customerEmail: '',
  defaultGroupId: home,
  additionalGroupId: groupId,
  status: 'active',
  validFrom: '2027-01-01',
  validUntil: '2027-02-04',
  remainingSessions: 6,
  totalSessions: 8,
  paymentStatus: 'pending',
  canMarkPaid: true,
};
const visit: TimelineReservation = {
  id: '650000000000000000000004',
  subscriptionId: pass.id,
  occurrenceId: '650000000000000000000005',
  groupId,
  group,
  occurrence,
  reservationType: 'default',
  status: 'attended',
  updatedAt: '2027-01-10T10:00:00.000Z',
  actualVisitDate: '2027-01-09',
  extraVisitDates: ['2027-01-07', '2027-01-07'],
};

test('one-off payments retain their stored positions after date sorting, even on the same day', () => {
  const single: TimelineReservation = {
    ...visit,
    coverage: 'uncovered',
    countsTowardsUsage: false,
    paidVisitIndexes: [0, 2],
  };
  const { entries } = participantCalendar([single], [pass]);
  assert.deepEqual(
    entries.map(({ date, visitIndex, single }) => [date, visitIndex, single?.index, single?.paid]),
    [
      ['2027-01-07', 1, 1, false],
      ['2027-01-07', 2, 2, true],
      ['2027-01-09', 0, 0, true],
    ],
  );
  for (const entry of entries) {
    const target = calendarTarget(entry, [single], [pass]);
    assert.ok(target);
    assert.equal(target.groupId, groupId);
    assert.equal(target.column.date, occurrence.date);
    assert.equal(target.column.time, '17:30');
    assert.equal(target.column.occurrence?.id, visit.occurrenceId);
    assert.equal(target.column.occurrence?.status, occurrence.status);
    assert.deepEqual(target.row.cells.get(occurrence.date), [single]);
  }
});

test('a covered extra targets the original group and day, counting each overlapping pass once', () => {
  const earlier = {
    ...pass,
    id: '650000000000000000000006',
    customerName: 'Ankstesnis vardas',
    paymentStatus: 'paid',
    canMarkPaid: false,
  };
  const sameSlot = {
    ...visit,
    id: '650000000000000000000007',
    subscriptionId: earlier.id,
    groupId: undefined,
    status: 'scheduled',
    actualVisitDate: null,
    extraVisitDates: [],
  };
  const otherGroup = {
    ...sameSlot,
    id: '650000000000000000000008',
    occurrenceId: '650000000000000000000009',
    groupId: home,
    group: { ...group, id: home },
  };
  const otherDay = {
    ...sameSlot,
    id: '650000000000000000000010',
    occurrenceId: '650000000000000000000011',
    occurrence: { ...occurrence, date: '2027-01-07', startISO: '2027-01-07T15:30:00Z' },
  };
  const reservations = [sameSlot, visit, otherGroup, otherDay];
  const subscriptions = [earlier, pass];
  const { entries } = participantCalendar(reservations, subscriptions);
  const covered = entries.filter((entry) => entry.visit.id === visit.id);
  assert.deepEqual(
    covered.map((entry) => entry.visitIndex),
    [1, 2, 0],
  );
  assert.equal(covered[0].single, undefined);
  const target = calendarTarget(covered[0], reservations, subscriptions);
  assert.ok(target);
  assert.equal(target.groupId, groupId);
  assert.equal(target.row.name, pass.customerName);
  assert.equal(
    target.row.subscriptions.find((item) => item.id === visit.subscriptionId)?.canMarkPaid,
    true,
  );
  assert.deepEqual([...target.row.cells.keys()], [occurrence.date]);
  assert.deepEqual(
    target.row.cells
      .get(occurrence.date)
      ?.map((item) => item.id)
      .sort(),
    [visit.id, sameSlot.id],
  );
  assert.equal(target.column.date, occurrence.date);
  assert.equal(target.column.time, '17:30');
});

test('a scheduled entry accepts either explicit group reference and preserves cancellation status', () => {
  for (const reference of [
    { group: null, groupId },
    { group, groupId: undefined },
  ]) {
    const scheduled = {
      ...visit,
      ...reference,
      occurrence: { ...occurrence, status: 'cancelled' },
      status: 'scheduled',
      actualVisitDate: null,
      extraVisitDates: [],
    };
    const [entry] = participantCalendar([scheduled], [pass]).entries;
    assert.equal(entry.visitIndex, 0);
    const target = calendarTarget(entry, [scheduled], [pass]);
    assert.ok(target);
    assert.equal(target.groupId, groupId);
    assert.equal(target.column.occurrence?.id, scheduled.occurrenceId);
    assert.equal(target.column.occurrence?.status, 'cancelled');
  }
});

test('ambiguous or incomplete visits stay read-only and never default to the home group', () => {
  const invalid: Partial<TimelineReservation>[] = [
    { id: '' },
    { groupId: undefined, group: { ...group, id: undefined } },
    { groupId: home },
    { occurrence: null },
    { occurrence: { ...occurrence, date: '' } },
    { occurrenceId: '' },
    { updatedAt: undefined },
    { subscriptionId: 'unknown' },
  ];
  for (const fields of invalid) {
    const broken = { ...visit, ...fields };
    const [entry] = participantCalendar([broken], [pass]).entries;
    assert.equal(calendarTarget(entry, [broken], [pass]), null, JSON.stringify(fields));
  }
});

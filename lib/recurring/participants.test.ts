import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attendanceGroupState,
  nextGroupDate,
  type ParticipantReservation,
  type ParticipantSubscription,
  rosterCounts,
  selectableParticipantSubscriptions,
  vilniusDate,
} from './participants';

const subscription = (id: string, status: string): ParticipantSubscription => ({
  id,
  status,
  customerName: 'Testo Dalyvis',
  customerEmail: '',
  defaultGroupId: 'group',
  validFrom: '2026-09-21',
  validUntil: '2026-10-25',
  remainingSessions: 2,
  totalSessions: 4,
});

test('participant picker excludes cancelled passes before deciding whether a choice is needed', () => {
  const cancelled = subscription('cancelled-single', 'cancelled');
  const active = subscription('active-pass', 'active');
  const subscriptions = [cancelled, active];
  assert.deepEqual(selectableParticipantSubscriptions(subscriptions), [active]);
  assert.deepEqual(subscriptions, [cancelled, active]);
  assert.deepEqual(selectableParticipantSubscriptions([cancelled]), []);
  assert.deepEqual(selectableParticipantSubscriptions([]), []);
});

test('participant picker retains completed, expired, paused and unpaid periods in their original order', () => {
  const retained = ['completed', 'active', 'expired', 'paused', 'pending_payment'].map((status) =>
    subscription(status, status),
  );
  assert.deepEqual(
    selectableParticipantSubscriptions([
      retained[0],
      subscription('cancelled', 'cancelled'),
      ...retained.slice(1),
    ]),
    retained,
  );
});

test('local today uses Vilnius date, not UTC date', () => {
  assert.equal(vilniusDate(new Date('2026-09-19T22:30:00Z')), '2026-09-20');
});

test('draft or archived groups and cycles start collapsed and do not accept new participants', () => {
  const group = { status: 'active', effectiveUntil: null };
  const program = { status: 'active', visibility: 'public' };
  const today = '2026-12-28';
  const inactive = { canAdd: false, collapsible: true };
  for (const status of ['draft', 'archived']) {
    assert.deepEqual(attendanceGroupState({ ...group, status }, program, today), inactive);
    assert.deepEqual(attendanceGroupState(group, { ...program, status }, today), inactive);
  }
  assert.deepEqual(attendanceGroupState(group, undefined, today), inactive);
});

test('hidden and past groups collapse without changing manual enrollment permissions', () => {
  const program = { status: 'active', visibility: 'public' };
  const today = '2026-12-28';
  const group = { status: 'active', effectiveUntil: null };
  const collapsed = { canAdd: true, collapsible: true };
  assert.deepEqual(
    attendanceGroupState(group, { ...program, visibility: 'hidden' }, today),
    collapsed,
  );
  assert.deepEqual(
    attendanceGroupState({ ...group, effectiveUntil: '2026-12-27' }, program, today),
    collapsed,
  );
  for (const effectiveUntil of [null, today, '2027-06-06']) {
    assert.deepEqual(attendanceGroupState({ ...group, effectiveUntil }, program, today), {
      canAdd: true,
      collapsible: false,
    });
  }
});

test('suggests the next group weekday inside its effective window', () => {
  assert.equal(nextGroupDate(6, '2026-09-01', '2026-09-19'), '2026-09-19');
  assert.equal(nextGroupDate(3, '2026-09-01', '2026-09-19'), '2026-09-23');
  assert.equal(nextGroupDate(7, '2026-10-01', '2026-09-19'), '2026-10-04');
});
test('manual form skips a group session that already started today', () => {
  assert.equal(
    nextGroupDate(6, '2026-09-01', '2026-09-19', '10:30', new Date('2026-09-19T07:31:00Z')),
    '2026-09-26',
  );
});
test('attendance totals include makeup visitors and separate cancellations', () => {
  const rows = [
    { status: 'scheduled', reservationType: 'default' },
    { status: 'scheduled', reservationType: 'makeup' },
    { status: 'attended', reservationType: 'makeup' },
    { status: 'cancelled_early', reservationType: 'default' },
    { status: 'no_show', reservationType: 'default' },
    { status: 'released', reservationType: 'default' },
  ] as ParticipantReservation[];
  assert.deepEqual(rosterCounts(rows), { scheduled: 2, attended: 1, cancelled: 2 });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type AttendanceRegister,
  canMoveVisit,
  groupMemberRemoval,
  homeGroupLabels,
  makeupProgressLabel,
  makeupSourceLabel,
  manualAttendanceSubscription,
  type RegisterOccurrence,
  type RegisterReservation,
  registerColumns,
  registerMonths,
  registerPeriodFrames,
  registerRows,
  reservationMark,
  reservedMembershipCount,
  singleVisits,
} from './attendance-register';
import type { ParticipantSubscription } from './participants';

test('group badge includes future accepted members, not just currently paid visits', () => {
  const memberships = Array.from({ length: 8 }, (_, index) => ({
    key: String(index),
    subscriptionIds: [String(index)],
    startsOn: index < 5 ? '2026-09-01' : '2026-10-07',
    endsOn: null,
  }));
  assert.equal(reservedMembershipCount(memberships, '2026-09-23'), 8);
});

test('departing members and future replacements do not double-count a promised seat', () => {
  const memberships = [
    { key: 'old', subscriptionIds: ['old'], startsOn: '2026-09-01', endsOn: '2026-10-01' },
    { key: 'new', subscriptionIds: ['new'], startsOn: '2026-10-01', endsOn: null },
  ];
  assert.equal(reservedMembershipCount(memberships, '2026-09-23'), 1);
  assert.equal(reservedMembershipCount(memberships, '2026-10-01'), 1);
  assert.equal(reservedMembershipCount(memberships, '2026-10-01', '2026-09-30'), 0);
});

const group = {
  id: 'group',
  weekday: 6,
  startTime: '10:30',
  effectiveFrom: '2026-09-12',
  effectiveUntil: '2026-10-03',
};
const occurrence: RegisterOccurrence = {
  id: 'o1',
  date: '2026-09-19',
  startISO: '2026-09-19T07:30:00Z',
  status: 'scheduled',
};
const member = (
  id: string,
  extra: Partial<ParticipantSubscription> = {},
): ParticipantSubscription => ({
  id,
  customerName: 'Testo Dalyvis',
  customerEmail: 'test@example.invalid',
  status: 'active',
  defaultGroupId: 'group',
  validFrom: '2026-09-12',
  validUntil: '2026-10-16',
  remainingSessions: 4,
  totalSessions: 4,
  ...extra,
});
const reservation = (
  subscriptionId: string,
  extra: Partial<RegisterReservation> = {},
): RegisterReservation => ({
  id: `r-${subscriptionId}`,
  subscriptionId,
  occurrenceId: 'o1',
  status: 'scheduled',
  reservationType: 'default',
  ...extra,
});
const data = (extra: Partial<AttendanceRegister> = {}): AttendanceRegister => ({
  group,
  occurrences: [occurrence],
  subscriptions: [member('s1')],
  reservations: [reservation('s1')],
  ...extra,
});

test('payment determines scheduled/attended color independently of attendance symbol', () => {
  for (const [status, symbol] of [
    ['scheduled', 'P'],
    ['attended', '✓'],
  ]) {
    for (const paymentStatus of [undefined, 'pending', 'paid', 'refunded']) {
      const mark = reservationMark(
        reservation('s1', { status }),
        occurrence,
        member('s1', { paymentStatus }),
      );
      assert.equal(mark.symbol, symbol);
      assert.equal(mark.tone, paymentStatus === 'paid' ? 'attended' : 'planned');
    }
  }
  assert.equal(
    reservationMark(
      reservation('s1', { status: 'no_show' }),
      occurrence,
      member('s1', { paymentStatus: 'paid' }),
    ).tone,
    'missed',
  );
  assert.equal(
    reservationMark(
      reservation('s1', { status: 'attended', coverage: 'uncovered' }),
      occurrence,
      member('s1', { paymentStatus: 'paid' }),
    ).tone,
    'planned',
  );
});

test('period frames include a fifth makeup date, cross months, and separate the renewal', () => {
  const columns = Array.from({ length: 10 }, (_, index) => ({
    date: String(index),
    time: '18:00',
  }));
  const row = registerRows(data())[0];
  row.cells = new Map(
    columns.slice(0, 9).map((column, index) => [
      column.date,
      [
        reservation(index < 5 ? 's1' : 's2', {
          reservationType: index === 4 ? 'makeup' : 'default',
        }),
      ],
    ]),
  );
  const frames = registerPeriodFrames(row, columns);
  assert.deepEqual(frames[0], { subscriptionId: 's1', paid: false, start: true, end: false });
  assert.deepEqual(frames[3], { subscriptionId: 's1', paid: false, start: false, end: false });
  assert.deepEqual(frames[4], { subscriptionId: 's1', paid: false, start: false, end: true });
  assert.deepEqual(frames[5], { subscriptionId: 's2', paid: false, start: true, end: false });
  assert.deepEqual(frames[8], { subscriptionId: 's2', paid: false, start: false, end: true });
  assert.equal(frames[9], null);
});

test('period frames bridge interior gaps without claiming uncovered or overlapping visits', () => {
  const columns = Array.from({ length: 5 }, (_, index) => ({ date: String(index), time: '18:00' }));
  const row = registerRows(data())[0];
  row.cells = new Map([
    ['0', [reservation('s1')]],
    ['4', [reservation('s1')]],
  ]);
  assert.equal(registerPeriodFrames(row, columns)[2]?.subscriptionId, 's1');
  row.cells.set('2', [reservation('s1', { coverage: 'uncovered' })]);
  let frames = registerPeriodFrames(row, columns);
  assert.equal(frames[2], null);
  assert.equal(frames[1]?.end, true);
  assert.equal(frames[3]?.start, true);
  row.cells.set('2', [reservation('s1'), reservation('s2')]);
  assert.equal(registerPeriodFrames(row, columns)[2], null);
  row.cells = new Map([['2', [reservation('single')]]]);
  frames = registerPeriodFrames(row, columns);
  assert.deepEqual(frames[2], { subscriptionId: 'single', paid: false, start: true, end: true });
  assert.equal(frames[1], null);
});

test('period color follows payment across attendance states, gaps and makeup dates', () => {
  const columns = Array.from({ length: 6 }, (_, index) => ({ date: String(index), time: '18:00' }));
  for (const paymentStatus of [undefined, 'pending', 'paid', 'refunded']) {
    const row = registerRows(data())[0];
    row.subscriptions = [member('s1', { paymentStatus }), member('renewal')];
    row.cells = new Map([
      ['0', [reservation('s1', { status: 'attended' })]],
      ['1', [reservation('s1', { status: 'no_show' })]],
      ['3', [reservation('s1', { status: 'cancelled_early' })]],
      ['4', [reservation('s1', { reservationType: 'makeup' })]],
      ['5', [reservation('renewal')]],
    ]);
    const frames = registerPeriodFrames(row, columns);
    assert.deepEqual(
      frames.slice(0, 5).map((frame) => frame?.paid),
      Array(5).fill(paymentStatus === 'paid'),
    );
    assert.equal(frames[5]?.paid, false, 'payment must not carry over to the next period');
  }
});

test('paid single visits get paid frames but uncovered marks stay outside them', () => {
  const columns = [{ date: occurrence.date, time: '10:30' }];
  const row = registerRows(
    data({ subscriptions: [member('s1', { totalSessions: 1, paymentStatus: 'paid' })] }),
  )[0];
  assert.deepEqual(registerPeriodFrames(row, columns), [
    { subscriptionId: 's1', paid: true, start: true, end: true },
  ]);
  row.cells.set(occurrence.date, [reservation('s1', { coverage: 'uncovered' })]);
  assert.deepEqual(registerPeriodFrames(row, columns), [null]);
});

test('explicit renewals and single visits stay in one row without merging unrelated namesakes', () => {
  const rows = registerRows(
    data({
      subscriptions: [
        member('original', { customerEmail: '', status: 'expired' }),
        member('renewal', { customerEmail: '', participantId: 'original' }),
        member('single', { customerEmail: '', participantId: 'original', totalSessions: 1 }),
        member('different-person', { customerEmail: '' }),
      ],
      reservations: [],
    }),
  );
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.key === 'original')?.subscriptions.length, 3);
});

test('date columns cover finite cycle and use Vilnius time for persisted exceptions', () => {
  const columns = registerColumns(group, [occurrence]);
  assert.deepEqual(
    columns.map((column) => column.date),
    ['2026-09-12', '2026-09-19', '2026-09-26', '2026-10-03'],
  );
  assert.equal(columns[1].time, '10:30');
  assert.equal(columns[0].occurrence, undefined);
  assert.deepEqual(registerMonths(columns), [
    { key: '2026-09', label: 'Rugsėjis 2026', count: 3 },
    { key: '2026-10', label: 'Spalis 2026', count: 1 },
  ]);
});
test('open-ended groups stop at last persisted date; saved dates survive timetable edits', () => {
  assert.deepEqual(
    registerColumns({ ...group, effectiveUntil: null }, []).map((c) => c.date),
    [],
  );
  const columns = registerColumns({ ...group, effectiveFrom: '2026-10-01', effectiveUntil: null }, [
    occurrence,
  ]);
  assert.equal(columns[0].date, '2026-09-19');
  assert.equal(columns.length, 1);
});
test('month headings distinguish years', () => {
  const columns = registerColumns(
    { ...group, effectiveFrom: '2026-12-26', effectiveUntil: '2027-01-09' },
    [],
  );
  assert.deepEqual(
    registerMonths(columns).map((month) => month.label),
    ['Gruodis 2026', 'Sausis 2027'],
  );
});
test('empty validity dates never become reservations or automatic attendance', () => {
  const rows = registerRows(data());
  assert.equal(rows[0].cells.size, 1);
  assert.equal(rows[0].cells.has('2026-09-12'), false);
  assert.equal(rows[0].cells.get('2026-09-19')?.[0].status, 'scheduled');
});
test('only members whose release date has arrived sort below active participants and guests', () => {
  const register = data({
    subscriptions: [
      member('s1', { customerName: 'Austėja' }),
      member('s2', { customerName: 'Zita' }),
      member('visitor', { customerName: 'Dalia', defaultGroupId: 'other' }),
    ],
    memberships: [
      { key: 'a', subscriptionIds: ['s1'], startsOn: '2026-09-01', endsOn: '2026-12-03' },
      { key: 'z', subscriptionIds: ['s2'], startsOn: '2026-09-01', endsOn: '2026-12-04' },
    ],
  });
  assert.deepEqual(
    registerRows(register, '2026-12-02').map((row) => row.name),
    ['Austėja', 'Zita', 'Dalia'],
  );
  assert.deepEqual(
    registerRows(register, '2026-12-03').map((row) => [row.name, row.released]),
    [
      ['Zita', false],
      ['Dalia', false],
      ['Austėja', true],
    ],
  );
});
test('renewals share one participant row without overwriting overlapping reservations', () => {
  const rows = registerRows(
    data({
      subscriptions: [
        member('s1'),
        member('s2', { customerName: ' testo  dalyvis ', customerEmail: 'TEST@example.invalid' }),
      ],
      reservations: [reservation('s1'), reservation('s2', { status: 'cancelled_early' })],
    }),
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subscriptions.length, 2);
  assert.equal(rows[0].cells.get('2026-09-19')?.length, 2);
});
test('a shared pass belongs to both rosters and names both groups when visiting another', () => {
  const primary = { ...group, id: 'monday', weekday: 1 };
  const secondary = { ...group, id: 'thursday', weekday: 4 };
  const pass = member('s1', {
    defaultGroupId: primary.id,
    additionalGroupId: secondary.id,
    canRemoveFromGroup: true,
    updatedAt: '2027-01-02T10:00:00Z',
  });
  for (const home of [primary, secondary]) {
    const [row] = registerRows(data({ group: home, subscriptions: [pass] }));
    assert.equal(row.guest, false);
    assert.equal(groupMemberRemoval(row, home.id), null);
  }
  const elsewhere = data({ subscriptions: [pass], homeGroups: [primary, secondary] });
  const [guest] = registerRows(elsewhere);
  assert.equal(guest.guest, true);
  assert.deepEqual(homeGroupLabels(guest, elsewhere), [
    'Pirmadienis · 10:30',
    'Ketvirtadienis · 10:30',
  ]);
});

test('shared family email does not merge different participants', () => {
  assert.equal(
    registerRows(
      data({ subscriptions: [member('s1'), member('s2', { customerName: 'Kitas Dalyvis' })] }),
    ).length,
    2,
  );
});

test('participants with no email keep separate rows, even when their names match', () => {
  const rows = registerRows(
    data({
      subscriptions: [member('s1', { customerEmail: '' }), member('s2', { customerEmail: '' })],
    }),
  );
  assert.equal(rows.length, 2);
});
test('visitors and cancelled or released reservations remain visible in actual group', () => {
  const rows = registerRows(
    data({
      subscriptions: [
        member('s1'),
        member('guest', { customerName: 'Svečias', defaultGroupId: 'other' }),
        member('empty'),
      ],
      reservations: [
        reservation('s1', { status: 'released' }),
        reservation('guest', { reservationType: 'makeup', status: 'cancelled_early' }),
      ],
    }),
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1].guest, true);
  assert.equal(rows[1].cells.get('2026-09-19')?.[0].reservationType, 'makeup');
  assert.equal(rows[0].cells.get('2026-09-19')?.[0].status, 'released');
});
test('missing participant data does not silently hide reservations', () => {
  const rows = registerRows(data({ subscriptions: [] }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subscriptions.length, 0);
  assert.equal(rows[0].cells.size, 1);
});
test('cancelled whole class overrides a scheduled mark, but not recorded attendance', () => {
  assert.equal(
    reservationMark(reservation('s1'), { ...occurrence, status: 'cancelled' }).symbol,
    'A',
  );
  assert.equal(
    reservationMark(reservation('s1', { status: 'attended' }), {
      ...occurrence,
      status: 'cancelled',
    }).symbol,
    '✓',
  );
});

test('visitor label includes the home weekday and time, without contact details', () => {
  const register = data({
    subscriptions: [member('guest', { defaultGroupId: 'home' })],
    reservations: [reservation('guest')],
    homeGroups: [{ id: 'home', weekday: 6, startTime: '10:30' }],
  });
  assert.deepEqual(homeGroupLabels(registerRows(register)[0], register), ['Šeštadienis · 10:30']);
});

test('empty-cell identity stays deterministic across renewals without requiring an active pass', () => {
  const row = registerRows(
    data({
      subscriptions: [
        member('new', { validFrom: '2026-11-01' }),
        member('old', { validFrom: '2026-09-01', status: 'expired', remainingSessions: 0 }),
      ],
    }),
  )[0];
  assert.equal(manualAttendanceSubscription(row, '2026-10-01')?.id, 'old');
  assert.equal(manualAttendanceSubscription(row, '2026-11-01')?.id, 'new');
});

test('uncovered attendance is retained with its explicit coverage flag', () => {
  const row = registerRows(
    data({
      reservations: [
        reservation('s1', { status: 'attended', reservationType: 'manual', coverage: 'uncovered' }),
      ],
    }),
  )[0];
  const mark = row.cells.get('2026-09-19')?.[0];
  assert.equal(mark?.coverage, 'uncovered');
  assert.equal(mark && reservationMark(mark).symbol, '✓');
});

const replacement = {
  reservationId: 'makeup1',
  occurrenceId: 'other-occurrence',
  groupId: 'other-group',
  groupName: 'Trečiadienio grupė',
  date: '2026-09-16',
  startISO: '2026-09-16T15:00:00Z',
  status: 'attended',
  fulfilled: true,
};

test('fulfilled cancellation stays A for history but becomes green', () => {
  const mark = reservationMark(
    reservation('s1', { status: 'cancelled_early', makeup: replacement }),
  );
  assert.equal(mark.symbol, 'A');
  assert.equal(mark.tone, 'attended');
  assert.match(mark.label, /Atlankyta/);
  assert.equal(
    makeupProgressLabel(replacement),
    'Atlankyta: 2026-09-16 18:00 · Trečiadienio grupė',
  );
  assert.equal(
    makeupProgressLabel({ ...replacement, actualVisitDate: '2026-09-17' }),
    'Atlankyta: 2026-09-17 · Suplanuota: 2026-09-16 18:00 · Trečiadienio grupė',
  );
  assert.equal(
    makeupProgressLabel({ ...replacement, startISO: '2026-09-16T18:00' }),
    'Atlankyta: 2026-09-16 18:00 · Trečiadienio grupė',
  );
});

test('scheduled, missed or unlinked replacements never turn A green', () => {
  for (const status of ['scheduled', 'no_show', 'cancelled_late', 'cancelled']) {
    assert.equal(
      reservationMark(
        reservation('s1', {
          status: 'cancelled_early',
          makeup: { ...replacement, status, fulfilled: false },
        }),
      ).tone,
      'cancelled',
    );
  }
  assert.equal(reservationMark(reservation('s1', { status: 'cancelled_early' })).tone, 'cancelled');
  assert.match(
    makeupProgressLabel({ ...replacement, status: 'scheduled', fulfilled: false }),
    /Atlankymas suplanuotas/,
  );
  assert.match(
    makeupProgressLabel({ ...replacement, status: 'no_show', fulfilled: false }),
    /neatvyko/,
  );
});

test('fulfilled makeup metadata does not relabel unrelated reservation statuses', () => {
  assert.equal(
    reservationMark(reservation('s1', { status: 'cancelled_late', makeup: replacement })).symbol,
    'V',
  );
  assert.equal(
    reservationMark(reservation('s1', { status: 'scheduled', makeup: replacement })).tone,
    'planned',
  );
});

test('makeup visit identifies the original date, Vilnius time and group', () => {
  const source = {
    ...replacement,
    reservationId: 'original',
    date: '2026-09-19',
    startISO: '2026-09-19T10:30',
    groupName: 'Šeštadienio grupė',
  };
  assert.equal(
    makeupSourceLabel(source),
    'Atlankytas užsiėmimas: 2026-09-19 10:30 · Šeštadienio grupė',
  );
  assert.equal(
    makeupSourceLabel({ ...source, startISO: '2026-09-19T07:30:00Z' }),
    makeupSourceLabel(source),
  );
  assert.equal(
    makeupSourceLabel({ ...source, fulfilled: false }),
    'Vietoje užsiėmimo: 2026-09-19 10:30 · Šeštadienio grupė',
  );
});

test('single payments identify the original visit and extras by recording order even on the same day', () => {
  const item = reservation('s1', {
    status: 'attended',
    coverage: 'uncovered',
    actualVisitDate: '2026-09-17',
    extraVisitDates: ['2026-09-17', '2026-09-16'],
    paidVisitIndexes: [1],
  });
  assert.deepEqual(
    singleVisits(item, occurrence.date).map((visit) => visit.label),
    [
      '1 · 2026-09-17 · Apmokėjimas nepažymėtas',
      '2 · 2026-09-17 · Apmokėta',
      '3 · 2026-09-16 · Apmokėjimas nepažymėtas',
    ],
  );
  assert.equal(
    reservationMark(item, occurrence, member('s1', { paymentStatus: 'paid' })).tone,
    'planned',
  );
  const settled = { ...item, paidVisitIndexes: [0, 1, 2] };
  assert.equal(
    reservationMark(settled, occurrence, member('s1', { paymentStatus: 'pending' })).tone,
    'attended',
  );
  const [row] = registerRows(data({ reservations: [settled] }));
  assert.deepEqual(registerPeriodFrames(row, [{ date: occurrence.date, time: '10:30' }]), [null]);
  assert.deepEqual(singleVisits({ ...item, coverage: 'subscription' }, occurrence.date), []);
  assert.deepEqual(singleVisits({ ...item, status: 'no_show' }, occurrence.date), []);
  assert.equal(
    singleVisits(
      { ...item, actualVisitDate: null, paidVisitIndexes: undefined },
      occurrence.date,
    )[0].label,
    '1 · 2026-09-19 · Apmokėjimas nepažymėtas',
  );
});

test('removing a mistaken participant snapshots all periods and only their own scheduled visits', () => {
  const version = '2026-12-28T15:00:00.000Z';
  const options = { canRemoveFromGroup: true, updatedAt: version };
  const rows = registerRows(
    data({
      subscriptions: [
        member('s1', options),
        member('s2', options),
        member('s3', { ...options, customerEmail: 'other@example.invalid' }),
      ],
      reservations: [reservation('s1'), reservation('s3')],
    }),
  );
  const target = rows.find((row) => row.email === 'test@example.invalid')!;
  assert.deepEqual(groupMemberRemoval(target, group.id)?.request, {
    action: 'remove',
    subscriptions: [
      { id: 's1', updatedAt: version },
      { id: 's2', updatedAt: version },
    ],
    reservationIds: ['r-s1'],
  });
  assert.equal(groupMemberRemoval(target, 'other'), null);
  const empty = { ...target, cells: new Map() };
  assert.deepEqual(groupMemberRemoval(empty, group.id)?.request.reservationIds, []);
  assert.equal(groupMemberRemoval({ ...empty, guest: true }, group.id), null);
  for (const field of [
    { updatedAt: undefined },
    { canRemoveFromGroup: false },
    { defaultGroupId: 'other' },
  ]) {
    assert.equal(
      groupMemberRemoval(
        {
          ...empty,
          subscriptions: [member('s1', options), member('s2', { ...options, ...field })],
        },
        group.id,
      ),
      null,
    );
  }
  for (const extra of [
    { status: 'attended' },
    { status: 'no_show' },
    { reservationType: 'makeup' },
  ]) {
    target.cells.set(occurrence.date, [reservation('s1', extra)]);
    assert.equal(groupMemberRemoval(target, group.id), null);
  }
});

const removalVersion = '2027-01-02T10:00:00.000Z';
const sharedPeriod = (id: string, reversed = false) => {
  const pair = [
    { id: 'group', name: 'Pirmadienis', reservationIds: [`${id}-a`, `${id}-b`] },
    { id: 'other', name: 'Trečiadienis', reservationIds: [`${id}-c`, `${id}-d`] },
  ];
  if (reversed) pair.reverse();
  return member(id, {
    defaultGroupId: pair[0].id,
    additionalGroupId: pair[1].id,
    canRemoveFromGroup: true,
    paymentStatus: 'pending',
    purchaseChannel: 'admin',
    updatedAt: removalVersion,
    removalGroups: pair,
  });
};

test('removing from either roster covers both groups and reversed renewals for one person', () => {
  const periods = [sharedPeriod('first'), sharedPeriod('renewal', true)];
  const otherPerson = { ...sharedPeriod('unrelated'), customerName: 'Kitas Dalyvis' };
  const subscriptions = [...periods, otherPerson];
  for (const id of ['group', 'other']) {
    const reservations = subscriptions.flatMap((pass) =>
      pass
        .removalGroups!.find((item) => item.id === id)!
        .reservationIds.map((visitId) => reservation(pass.id, { id: visitId })),
    );
    const rows = registerRows(data({ group: { ...group, id }, subscriptions, reservations }));
    const row = rows.find((item) => item.name === periods[0].customerName)!;
    const removal = groupMemberRemoval(row, id);
    assert.deepEqual(removal?.groups, [
      { id: 'group', name: 'Pirmadienis', reservationCount: 4 },
      { id: 'other', name: 'Trečiadienis', reservationCount: 4 },
    ]);
    assert.deepEqual(removal?.request, {
      action: 'remove',
      groupIds: ['group', 'other'],
      subscriptions: periods.map((pass) => ({ id: pass.id, updatedAt: removalVersion })),
      reservationIds: [
        'first-a',
        'first-b',
        'first-c',
        'first-d',
        'renewal-a',
        'renewal-b',
        'renewal-c',
        'renewal-d',
      ],
    });
  }
});

test('shared removal rejects stale, ambiguous, protected and incomplete snapshots', () => {
  const pass = sharedPeriod('first');
  const [local, partner] = pass.removalGroups!;
  const visits = local.reservationIds.map((id) => reservation(pass.id, { id }));
  const [row] = registerRows(data({ subscriptions: [pass], reservations: visits }));
  assert.ok(groupMemberRemoval(row, group.id));
  const invalid: Partial<ParticipantSubscription>[] = [
    { canRemoveFromGroup: false },
    { updatedAt: undefined },
    { paymentStatus: 'paid' },
    { paidAt: removalVersion },
    { purchaseChannel: 'corporate_wallet' },
    { remainingSessions: 3 },
    { additionalGroupId: undefined },
    { additionalGroupId: group.id },
    { removalGroups: undefined },
    { removalGroups: [local] },
    { removalGroups: [local, local] },
    { removalGroups: [local, partner, partner] },
    { removalGroups: [local, { ...partner, id: 'third' }] },
    { removalGroups: [local, { ...partner, name: ' ' }] },
    { removalGroups: [local, { ...partner, reservationIds: local.reservationIds }] },
    { removalGroups: [{ ...local, reservationIds: ['first-a'] }, partner] },
    { removalGroups: [{ ...local, reservationIds: ['first-a', 'stale'] }, partner] },
  ];
  for (const change of invalid) {
    assert.equal(
      groupMemberRemoval({ ...row, subscriptions: [{ ...pass, ...change }] }, group.id),
      null,
    );
  }
  for (const extra of [
    pass,
    member('single', { canRemoveFromGroup: true, updatedAt: removalVersion }),
    { ...sharedPeriod('renewal'), additionalGroupId: 'third' },
  ]) {
    assert.equal(groupMemberRemoval({ ...row, subscriptions: [pass, extra] }, group.id), null);
  }
  for (const change of [
    { status: 'attended' },
    { status: 'no_show' },
    { reservationType: 'makeup' },
    { subscriptionId: 'unrelated' },
    { id: 'first-b' },
  ]) {
    const cells = new Map([[occurrence.date, [{ ...visits[0], ...change }, visits[1]]]]);
    assert.equal(groupMemberRemoval({ ...row, cells }, group.id), null);
  }
});

test('a shared removal cannot swap visible reservations between periods of the same person', () => {
  const subscriptions = [sharedPeriod('first'), sharedPeriod('renewal', true)];
  const reservations = [
    reservation('first', { id: 'renewal-a' }),
    reservation('first', { id: 'first-b' }),
    reservation('renewal', { id: 'first-a' }),
    reservation('renewal', { id: 'renewal-b' }),
  ];
  const [row] = registerRows(data({ subscriptions, reservations }));
  assert.equal(groupMemberRemoval(row, group.id), null);
});

test('three home groups share a removal snapshot across renewals in a different order', () => {
  const periods = ['s1', 's2'].map((id, index) => {
    const groups = [
      { id: 'group', name: 'Pirmadienis', reservationIds: [`${id}-one`] },
      { id: 'other', name: 'Antradienis', reservationIds: [`${id}-two`] },
      { id: 'third', name: 'Trečiadienis', reservationIds: [`${id}-three`] },
    ];
    if (index) groups.reverse();
    return member(id, {
      defaultGroupId: groups[0].id,
      additionalGroupId: groups[1].id,
      thirdGroupId: groups[2].id,
      updatedAt: removalVersion,
      canRemoveFromGroup: true,
      removalGroups: groups,
    });
  });
  const expected = ['group', 'other', 'third'];
  for (const id of expected) {
    const reservations = periods.map((pass) =>
      reservation(pass.id, {
        id: pass.removalGroups!.find((item) => item.id === id)!.reservationIds[0],
      }),
    );
    const [row] = registerRows(
      data({ group: { ...group, id }, subscriptions: periods, reservations }),
    );
    assert.equal(row.guest, false);
    const target = groupMemberRemoval(row, id);
    assert.deepEqual(target?.request.groupIds, expected);
    assert.deepEqual(
      target?.groups?.map((item) => item.reservationCount),
      [2, 2, 2],
    );
    assert.equal(new Set(target?.request.reservationIds).size, 6);
    for (const change of [
      { thirdGroupId: 'different' },
      { thirdGroupId: undefined },
      { thirdGroupId: 'other' },
      { additionalGroupId: undefined },
      { removalGroups: periods[1].removalGroups!.slice(0, 2) },
      { canRemoveFromGroup: false },
    ]) {
      assert.equal(
        groupMemberRemoval(
          { ...row, subscriptions: [periods[0], { ...periods[1], ...change }] },
          id,
        ),
        null,
      );
    }
  }
});

test('moves are available for upcoming bookings only, using Vilnius wall time', () => {
  const local = { ...occurrence, startISO: '2026-09-19T10:30' };
  const column = registerColumns(group, [local]).find((item) => item.occurrence)!;
  assert.equal(column.time, '10:30');
  const before = '2026-09-19T10:29';
  const visit = reservation('s1');
  const pass = member('s1');
  assert.equal(canMoveVisit(visit, column, pass, before), true);
  assert.equal(canMoveVisit({ ...visit, reservationType: 'makeup' }, column, pass, before), true);
  assert.equal(canMoveVisit(visit, column, pass, '2026-09-19T10:30'), false);
  assert.equal(canMoveVisit(visit, column, pass, '2026-09-20T09:00'), false);
  assert.equal(canMoveVisit(visit, column, { ...pass, status: 'paused' }, before), false);
  assert.equal(canMoveVisit(visit, column, { ...pass, remainingSessions: 0 }, before), false);
  assert.equal(
    canMoveVisit(visit, { ...column, occurrence: { ...local, status: 'cancelled' } }, pass, before),
    false,
  );
  assert.equal(canMoveVisit({ ...visit, status: 'attended' }, column, pass, before), false);
  assert.equal(canMoveVisit({ ...visit, coverage: 'uncovered' }, column, pass, before), false);
});

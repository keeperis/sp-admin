import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { reservationUsageLabel } from './attendance-register';
import {
  participantCalendar,
  participantTimeline,
  type TimelineReservation,
} from './participant-timeline';
import type { ParticipantSubscription } from './participants';

// Node runs the component outside Next.js. Limit the CSS stub to this import.
function loadCalendar() {
  const load = createRequire(import.meta.url);
  const css = load.extensions['.css'];
  load.extensions['.css'] = (module) => {
    module.exports = {};
  };
  try {
    return (
      load(
        '../../app/admin/recurring/ParticipantTimeline',
      ) as typeof import('../../app/admin/recurring/ParticipantTimeline')
    ).ParticipantTimeline;
  } finally {
    if (css) load.extensions['.css'] = css;
    else delete load.extensions['.css'];
  }
}

const ParticipantTimeline = loadCalendar();
const pass: ParticipantSubscription = {
  id: 'earlier',
  customerName: 'Testo Dalyvis',
  customerEmail: '',
  status: 'active',
  defaultGroupId: 'first',
  additionalGroupId: 'second',
  thirdGroupId: 'third',
  validFrom: '2027-01-01',
  validUntil: '2027-02-04',
  totalSessions: 8,
  remainingSessions: 7,
  paymentStatus: 'paid',
  paidAt: '2027-01-03T22:15:00Z',
};

function renderCalendar(reservations: TimelineReservation[], subscriptions = [pass]) {
  const html = renderToStaticMarkup(
    <MantineProvider>
      <ParticipantTimeline
        site="yoga"
        reservations={reservations}
        subscriptions={subscriptions}
        loading={false}
      />
    </MantineProvider>,
  );
  assert.match(html, /Lankymo kalendorius/);
  const table = html.match(
    /<table\b[^>]*aria-label="Dalyvio lankymo kalendorius"[^>]*>([\s\S]*?)<\/table>/,
  )?.[1];
  assert.ok(table, 'missing accessible attendance calendar');
  const headers = [...table.matchAll(/<th\b([^>]*)>([\s\S]*?)<\/th>/g)];
  const dates = headers
    .filter(([, attrs]) => attrs.includes('scope="col"'))
    .map(([, attrs]) => attrs.match(/(?:title|aria-label)="(\d{4}-\d{2}-\d{2})"/)?.[1])
    .filter((date): date is string => Boolean(date));
  const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].flatMap(([, row]) => {
    const header = row.match(/<th\b[^>]*scope="row"[^>]*>([\s\S]*?)<\/th>/)?.[1];
    if (!header) return [];
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) =>
      [...cell.matchAll(/<button\b([^>]*)>/g)].map(([, attrs]) => ({
        label: attrs.match(/aria-label="([^"]+)"/)?.[1] ?? '',
        tone: attrs.match(/data-tone="([^"]+)"/)?.[1],
      })),
    );
    assert.equal(cells.length, dates.length, 'each group must line up with the date columns');
    return [{ name: header.replace(/<[^>]+>/g, ' '), cells }];
  });
  return { table, dates, rows };
}

const visit = (
  id: string,
  date: string,
  overrides: Partial<TimelineReservation> = {},
): TimelineReservation => ({
  id,
  subscriptionId: 'earlier',
  occurrenceId: `occurrence-${id}`,
  status: 'scheduled',
  groupId: 'first',
  group: { id: 'first', name: 'Antradienio grupė', startTime: '16:30' },
  occurrence: { date, startISO: `${date}T14:30:00Z`, status: 'scheduled' },
  reservationType: 'default',
  ...overrides,
});

test('the timeline merges groups and periods in Vilnius date and time order', () => {
  const events = [
    visit('next', '2027-02-02', { subscriptionId: 'renewal' }),
    visit('replacement', '2027-01-19', {
      reservationType: 'makeup',
      groupId: 'third',
      group: { id: 'third', name: 'Trečia grupė', startTime: '18:30' },
      occurrence: { date: '2027-01-19', startISO: '2027-01-19T18:30:00', status: 'scheduled' },
    }),
    visit('attended', '2027-01-05', { status: 'attended' }),
    visit('missed', '2027-01-12', {
      status: 'no_show',
      coverage: 'subscription',
      countsTowardsUsage: true,
      countedSessionDelta: 0,
      makeup: {
        date: '2027-01-19',
        startISO: '2027-01-19T18:30:00',
        groupName: 'Trečia grupė',
        status: 'scheduled',
        fulfilled: false,
        reservationId: 'replacement',
        occurrenceId: 'slot',
        groupId: 'third',
      },
    }),
    visit('same-day', '2027-01-19', {
      groupId: 'second',
      group: { id: 'second', name: 'Antra grupė', startTime: '16:30' },
    }),
  ];
  const timeline = participantTimeline(events);
  assert.deepEqual(
    timeline.map((item) => item.id),
    ['attended-0', 'missed-0', 'same-day-0', 'replacement-0', 'next-0'],
  );
  assert.deepEqual(
    timeline.map((item) => item.time),
    ['16:30', '16:30', '16:30', '18:30', '16:30'],
  );
  assert.equal(
    timeline[1].note,
    'Užsiėmimas nenurašytas · Atlankymas suplanuotas: 2027-01-19 18:30 · Trečia grupė',
  );
  assert.equal(reservationUsageLabel(events[3]), 'Ne');
  assert.equal(timeline[3].note, 'Pakaitinis užsiėmimas');
  const renewal = { ...pass, id: 'renewal', paymentStatus: 'pending' };
  const { table, dates, rows } = renderCalendar(events, [pass, renewal]);
  assert.deepEqual(dates, ['2027-01-05', '2027-01-12', '2027-01-19', '2027-02-02']);
  assert.match(table, /Sausis/);
  assert.match(table, /Vasaris/);
  assert.equal(rows.length, 3);
  assert.equal(rows.flatMap((row) => row.cells.flat()).length, 5);
  const first = rows.find((row) => row.name.includes('Antradienio grupė'))!;
  const second = rows.find((row) => row.name.includes('Antra grupė'))!;
  const third = rows.find((row) => row.name.includes('Trečia grupė'))!;
  assert.match(first.name, /16:30/);
  assert.match(second.name, /16:30/);
  assert.match(third.name, /18:30/);
  assert.deepEqual(
    first.cells.map((cell) => cell.length),
    [1, 1, 0, 1],
  );
  assert.deepEqual(
    second.cells.map((cell) => cell.length),
    [0, 0, 1, 0],
  );
  assert.deepEqual(
    third.cells.map((cell) => cell.length),
    [0, 0, 1, 0],
  );
  const attended = first.cells[0][0];
  assert.equal(attended.tone, 'attended');
  for (const detail of ['2027-01-05', 'Antradienio grupė', 'Dalyvavo', 'Apmokėta'])
    assert.ok(attended.label.includes(detail), detail);
  assert.match(attended.label, /Apmokėta 2027-01-04/);
  const missed = first.cells[1][0];
  assert.equal(missed.tone, 'missed');
  for (const detail of ['Neatvyko', 'Užsiėmimas nenurašytas', '2027-01-19 18:30', 'Trečia grupė'])
    assert.ok(missed.label.includes(detail), detail);
  assert.match(third.cells[2][0].label, /Pakaitinis užsiėmimas/);
  const next = first.cells[3][0];
  assert.equal(next.tone, 'planned');
  assert.match(next.label, /Suplanuota/);
  assert.match(next.label, /Apmokėjimas nepažymėtas/);
});

test('actual and extra visits sort by their true dates, retaining the original slot', () => {
  const events = [
    visit('different', '2027-01-12', {
      status: 'attended',
      actualVisitDate: '2027-01-13',
      extraVisitDates: ['2027-01-02'],
      coverage: 'uncovered',
    }),
    visit('cancelled', '2027-01-05', {
      occurrence: {
        date: '2027-01-05',
        startISO: '2027-01-05T16:30:00+02:00',
        status: 'cancelled',
      },
    }),
  ];
  const timeline = participantTimeline(events);
  assert.deepEqual(
    timeline.map((entry) => entry.date),
    ['2027-01-02', '2027-01-05', '2027-01-13'],
  );
  assert.equal(timeline[0].time, '');
  assert.match(timeline[0].note, /Papildomas apsilankymas/);
  assert.equal(timeline[1].label, 'Užsiėmimas atšauktas');
  assert.match(timeline[2].note, /Be abonemento · Planuota 2027-01-12 16:30/);
});

test('extra visits and calendar changes use actual dates and original payment indexes', () => {
  const { dates, rows } = renderCalendar([
    visit('changed', '2027-01-12', {
      status: 'attended',
      coverage: 'uncovered',
      actualVisitDate: '2027-01-13',
      extraVisitDates: ['2027-01-02', '2027-01-13'],
      paidVisitIndexes: [1, 2],
    }),
    visit('cancelled', '2027-01-05', {
      occurrence: {
        date: '2027-01-05',
        startISO: '2027-01-05T16:30:00+02:00',
        status: 'cancelled',
      },
    }),
  ]);
  assert.deepEqual(dates, ['2027-01-02', '2027-01-05', '2027-01-13']);
  assert.equal(rows.length, 1);
  assert.match(rows[0].name, /16:30/);
  const [early, cancelled, sameDay] = rows[0].cells;
  assert.equal(early.length, 1);
  assert.equal(early[0].tone, 'attended');
  assert.match(early[0].label, /Apmokėta/);
  assert.doesNotMatch(early[0].label, /2027-01-04/);
  assert.match(early[0].label, /Papildomas apsilankymas/);
  assert.equal(cancelled[0].tone, 'cancelled');
  assert.match(cancelled[0].label, /Užsiėmimas atšauktas/);
  assert.equal(sameDay.length, 2);
  const extra = sameDay.find((item) => item.label.includes('Papildomas apsilankymas'))!;
  const base = sameDay.find((item) => !item.label.includes('Papildomas apsilankymas'))!;
  assert.equal(extra.tone, 'attended');
  assert.match(extra.label, /Apmokėta/);
  assert.equal(base.tone, 'planned');
  for (const detail of [
    '2027-01-13',
    'Be abonemento',
    'Planuota 2027-01-12 16:30',
    'Apmokėjimas nepažymėtas',
  ])
    assert.ok(base.label.includes(detail), detail);
});

test('two similarly named groups stay separate, as do different times for one group', () => {
  const pair = { ...pass, thirdGroupId: null, paymentStatus: 'refunded' };
  const { rows, dates } = renderCalendar(
    [
      visit('first', '2027-01-05'),
      visit('second', '2027-01-12', {
        groupId: 'second',
        group: { id: 'second', name: 'Antradienio grupė', startTime: '16:30' },
      }),
      visit('late', '2027-01-19', {
        group: { id: 'first', name: 'Antradienio grupė', startTime: '18:30' },
        occurrence: { date: '2027-01-19', startISO: '2027-01-19T18:30:00', status: 'scheduled' },
      }),
    ],
    [pair],
  );
  assert.equal(dates.length, 3);
  assert.equal(rows.length, 3);
  assert.equal(rows.filter((row) => row.name.includes('16:30')).length, 2);
  assert.equal(rows.filter((row) => row.name.includes('18:30')).length, 1);
  for (const row of rows) {
    const buttons = row.cells.flat();
    assert.equal(buttons.length, 1);
    assert.match(buttons[0].label, /Mokėjimas grąžintas/);
  }
});

test('past no-shows rely on the recorded delta and do not infer payment or a replacement', () => {
  const unknown = visit('old', '2026-09-10', { status: 'no_show', countsTowardsUsage: false });
  const charged = { ...unknown, countedSessionDelta: -1 };
  const skipped = { ...unknown, countedSessionDelta: 0 };
  const uncovered = { ...skipped, coverage: 'uncovered' as const };
  assert.equal(reservationUsageLabel(unknown), '–');
  assert.equal(reservationUsageLabel(charged), 'Taip');
  assert.equal(reservationUsageLabel(skipped), 'Ne');
  assert.equal(reservationUsageLabel(uncovered), 'Ne');
  assert.equal(participantTimeline([unknown])[0].note, '');
  assert.equal(participantTimeline([charged])[0].note, '');
  assert.equal(participantTimeline([skipped])[0].note, 'Užsiėmimas nenurašytas');
  assert.equal(participantTimeline([uncovered])[0].note, 'Be abonemento');
});

test('two weekly times share four date columns with separate four-visit rows and period frames', () => {
  const pair = { ...pass, thirdGroupId: null };
  const days = ['2027-01-12', '2027-01-19', '2027-01-26', '2027-02-02'];
  const reservations = days
    .flatMap((date) => [
      visit(`first-${date}`, date),
      visit(`second-${date}`, date, {
        groupId: 'second',
        group: { name: 'Vėlesnė grupė 18.30–20.00', startTime: '18:30' },
        occurrence: { date, startISO: `${date}T16:30:00Z`, status: 'scheduled' },
      }),
    ])
    .reverse();
  const { rows, dates } = renderCalendar(reservations, [pair]);
  assert.deepEqual(dates, days);
  assert.equal(rows.length, 2);
  const later = rows.find((row) => row.name.includes('Vėlesnė grupė'))!;
  assert.match(later.name, /18:30–20:00/);
  assert.equal(later.name.match(/18[.:]30/g)?.length, 1, 'embedded time range appears only once');
  for (const row of rows) {
    assert.deepEqual(
      row.cells.map((cell) => cell.length),
      [1, 1, 1, 1],
    );
    row.cells.forEach(([button], index) => {
      assert.ok(button.label.includes(days[index]));
      assert.match(button.label, /Suplanuota/);
      assert.equal(button.tone, 'attended', 'paid scheduled slots use the paid register colour');
    });
  }
  const calendar = participantCalendar(reservations, [pair]);
  assert.deepEqual(
    calendar.months.map((month) => [month.key, month.count]),
    [
      ['2027-01', 3],
      ['2027-02', 1],
    ],
  );
  for (const row of calendar.rows) {
    assert.deepEqual(
      row.frames.map((frame) => [frame?.start, frame?.end, frame?.paid]),
      [
        [true, false, true],
        [false, false, true],
        [false, false, true],
        [false, true, true],
      ],
    );
  }
});

test('overlapping periods keep both payments and leave ambiguous cells without a pass frame', () => {
  const pending = { ...pass, id: 'renewal', paymentStatus: 'pending', paidAt: null };
  const combined = participantCalendar(
    [
      visit('earlier-visit', '2027-01-19'),
      visit('renewal-visit', '2027-01-19', { subscriptionId: pending.id }),
      visit('undated', '2027-01-20', { occurrence: null, group: null, groupId: undefined }),
    ],
    [pass, pending],
  );
  assert.deepEqual(
    combined.columns.map((item) => item.date),
    ['2027-01-19', ''],
  );
  assert.equal(combined.months.at(-1)?.label, 'Be datos');
  const row = combined.rows.find((item) => item.name === 'Antradienio grupė')!;
  assert.equal(row.frames[0], null);
  const visits = row.cells.get('2027-01-19')!;
  assert.equal(visits.length, 2);
  assert.deepEqual(
    visits.map((entry) => entry.payment).sort(),
    ['Apmokėta 2027-01-04', 'Apmokėjimas nepažymėtas'].sort(),
  );
});

test('empty, loading and failed requests never display a stale calendar', () => {
  const prior = [visit('old', '2027-01-05')];
  for (const props of [
    { loading: true, reservations: prior },
    { loading: false, reservations: [] },
    { loading: false, reservations: prior, error: new Error('Nepavyko įkelti') },
  ]) {
    const html = renderToStaticMarkup(
      <MantineProvider>
        <ParticipantTimeline site="yoga" {...props} subscriptions={[pass]} />
      </MantineProvider>,
    );
    assert.doesNotMatch(html, /<table\b|Antradienio grupė/);
    if (props.error) assert.match(html, /Nepavyko įkelti/);
  }
});

test('a transferred visit opens the shared action menu and identifies the original booking', () => {
  const moved = visit('moved', '2027-01-21', {
    movedFromDate: '2027-01-03',
    updatedAt: '2027-01-02T09:00:00.000Z',
  });
  const { table, rows } = renderCalendar([moved]);
  assert.match(table, /aria-haspopup="menu"/);
  assert.match(table, /↔/);
  assert.match(rows[0].cells[0][0].label, /Perkelta iš 2027-01-03/);
  const readonly = renderCalendar([{ ...moved, updatedAt: undefined }]);
  assert.doesNotMatch(readonly.table, /aria-haspopup="menu"/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { ParticipantTimeline } from '@/app/admin/recurring/ParticipantTimeline';
import { reservationUsageLabel } from './attendance-register';
import { participantTimeline, type TimelineReservation } from './participant-timeline';

const visit = (
  id: string,
  date: string,
  overrides: Partial<TimelineReservation> = {},
): TimelineReservation => ({
  id,
  subscriptionId: 'earlier',
  occurrenceId: `occurrence-${id}`,
  status: 'scheduled',
  group: { name: 'Antradienio grupė', startTime: '16:30' },
  occurrence: { date, startISO: `${date}T14:30:00Z`, status: 'scheduled' },
  reservationType: 'default',
  ...overrides,
});

test('the timeline merges groups and periods in Vilnius date and time order', () => {
  const events = [
    visit('next', '2027-02-02', { subscriptionId: 'renewal' }),
    visit('replacement', '2027-01-19', {
      reservationType: 'makeup',
      group: { name: 'Trečia grupė', startTime: '18:30' },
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
    visit('same-day', '2027-01-19', { group: { name: 'Antra grupė', startTime: '16:30' } }),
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
  const html = renderToStaticMarkup(
    <MantineProvider>
      <ParticipantTimeline reservations={events} loading={false} />
    </MantineProvider>,
  );
  assert.match(html, /Lankymo istorija ir suplanuoti užsiėmimai/);
  assert.equal(html.match(/<li\b/g)?.length, 5);
  for (const text of [
    'Antradienio grupė',
    'Antra grupė',
    'Trečia grupė',
    'Neatvyko',
    'Dalyvavo',
    'Suplanuota',
    'Pakaitinis užsiėmimas',
  ]) {
    assert.ok(html.includes(text));
  }
  assert.ok(html.indexOf('2027-01-12') < html.indexOf('2027-02-02'));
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

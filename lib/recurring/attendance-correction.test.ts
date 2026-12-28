import assert from 'node:assert/strict';
import test from 'node:test';
import { attendanceCorrectionAction, attendanceCorrectionMessage } from './attendance-correction';
import type { RegisterReservation } from './attendance-register';

const reservation: RegisterReservation = {
  id: 'r',
  subscriptionId: 's',
  occurrenceId: 'o',
  status: 'scheduled',
  reservationType: 'default',
  updatedAt: '2026-09-27T07:00:00.000Z',
};
test('scheduled cells offer removal, attended and missed cells offer restoring planned state', () => {
  assert.equal(attendanceCorrectionAction(reservation), 'remove');
  for (const status of ['attended', 'no_show'])
    assert.equal(attendanceCorrectionAction({ ...reservation, status }), 'restore');
  for (const status of ['released', 'cancelled_early', 'cancelled_late'])
    assert.equal(attendanceCorrectionAction({ ...reservation, status }), null);
  assert.equal(attendanceCorrectionAction(undefined), null);
  assert.equal(attendanceCorrectionAction({ ...reservation, updatedAt: undefined }), null);
  assert.equal(
    attendanceCorrectionAction({ ...reservation, status: 'attended' }, 'cancelled'),
    null,
  );
  assert.equal(attendanceCorrectionAction(reservation, 'cancelled'), 'remove');
  assert.equal(
    attendanceCorrectionAction({
      ...reservation,
      status: 'attended',
      extraVisitDates: ['2026-09-26'],
    }),
    null,
  );
});
test('correction notifications distinguish unchanged balance, refunded visit and retracted makeup', () => {
  assert.match(attendanceCorrectionMessage({ action: 'remove' }), /likutis nepakeistas/);
  assert.match(
    attendanceCorrectionMessage({ action: 'restore', creditedSessions: 1 }),
    /grąžintas į abonemento likutį/,
  );
  const uncharged = attendanceCorrectionMessage({
    action: 'restore',
    creditedSessions: 0,
    removedDates: ['2026-10-07'],
  });
  assert.match(uncharged, /vėl suplanuotas/);
  assert.match(uncharged, /2026-10-07/);
  assert.doesNotMatch(uncharged, /grąžintas į abonemento likutį/);
});

test('extra visit feedback identifies the actual visit date and the displaced or restored booking', () => {
  const dates = { visitDate: '2026-09-26', displacedDate: '2026-10-07' };
  const added = attendanceCorrectionMessage({ action: 'add_extra', ...dates });
  assert.match(added, /2026-09-26 apsilankymas įskaitytas/);
  assert.match(added, /Atlaisvinta paskutinė rezervacija \(2026-10-07\)/);
  const undo = { action: 'remove_extra', ...dates };
  assert.match(
    attendanceCorrectionMessage({ ...undo, restoredDate: dates.displacedDate }),
    /Atkurta rezervacija/,
  );
  assert.match(attendanceCorrectionMessage(undo), /2026-10-07 atkurti nepavyko/);
});

test('correcting the primary visit date reports the new date or return to ordinary attendance', () => {
  assert.match(
    attendanceCorrectionMessage({ action: 'set_actual_date', actualVisitDate: '2026-09-27' }),
    /Atvykimo data pakeista į 2026-09-27/,
  );
  assert.equal(
    attendanceCorrectionMessage({ action: 'set_actual_date', actualVisitDate: null }),
    'Atkurta įprasta atvykimo žyma.',
  );
});

test('paid single visits cannot be cleared and standalone actions never imply a debit or a credit', () => {
  const item = { ...reservation, coverage: 'uncovered' as const, status: 'attended' };
  assert.equal(attendanceCorrectionAction(item), 'restore');
  assert.equal(attendanceCorrectionAction({ ...item, paidVisitIndexes: [0] }), null);
  const visit = { coverage: 'uncovered', visitDate: '2026-09-26' };
  for (const action of ['add_extra', 'remove_extra']) {
    const message = attendanceCorrectionMessage({ ...visit, action });
    assert.match(message, /2026-09-26/);
    assert.match(message, /likutis nepakeistas/);
    assert.doesNotMatch(message, /įskaitytas|grąžintas/);
  }
  assert.match(
    attendanceCorrectionMessage({ ...visit, action: 'mark_single_paid' }),
    /2026-09-26 vienkartinis apsilankymas pažymėtas kaip apmokėtas/,
  );
});

import type { RegisterReservation } from './attendance-register';

export type AttendanceCorrection = {
  action: 'restore' | 'remove';
  subscriptionId: string;
  reservationId: string;
  date: string;
  expectedStatus: 'scheduled' | 'attended' | 'no_show';
  expectedUpdatedAt: string;
};

export type AttendedVisitTarget = Omit<AttendanceCorrection, 'action' | 'expectedStatus'> & {
  expectedStatus: 'attended';
};

export type ActualVisitDateChange = AttendedVisitTarget & {
  action: 'set_actual_date';
  actualVisitDate: string | null;
};

export type SingleVisitPayment = AttendedVisitTarget & {
  action: 'mark_single_paid';
  visitIndex: number;
};

export type ExtraVisitChange = AttendedVisitTarget &
  ({ action: 'add_extra'; visitDate: string } | { action: 'remove_extra' });

export function attendanceCorrectionAction(
  reservation?: RegisterReservation,
  occurrenceStatus?: string,
) {
  if (
    !reservation?.updatedAt ||
    reservation.extraVisitDates?.length ||
    reservation.paidVisitIndexes?.length
  )
    return null;
  if (reservation.status === 'scheduled') return 'remove' as const;
  if (occurrenceStatus !== 'cancelled' && ['attended', 'no_show'].includes(reservation.status))
    return 'restore' as const;
  return null;
}

export function attendanceCorrectionMessage(result: {
  action: string;
  coverage?: string;
  actualVisitDate?: string | null;
  creditedSessions?: number;
  removedDates?: string[];
  visitDate?: string;
  displacedDate?: string | null;
  restoredDate?: string | null;
}) {
  if (result.action === 'mark_single_paid')
    return `${result.visitDate} vienkartinis apsilankymas pažymėtas kaip apmokėtas.`;
  if (result.coverage === 'uncovered') {
    if (result.action === 'add_extra')
      return `Pridėtas papildomas apsilankymas (${result.visitDate}). Abonemento likutis nepakeistas.`;
    if (result.action === 'remove_extra')
      return `Papildomas apsilankymas (${result.visitDate}) atšauktas. Abonemento likutis nepakeistas.`;
  }
  if (result.action === 'set_actual_date') {
    return result.actualVisitDate
      ? `Atvykimo data pakeista į ${result.actualVisitDate}.`
      : 'Atkurta įprasta atvykimo žyma.';
  }
  if (result.action === 'add_extra') {
    return [
      `${result.visitDate} apsilankymas įskaitytas į abonementą.`,
      result.displacedDate && `Atlaisvinta paskutinė rezervacija (${result.displacedDate}).`,
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (result.action === 'remove_extra') {
    return [
      `${result.visitDate} žyma atšaukta. Vienas apsilankymas grąžintas į abonemento likutį.`,
      result.restoredDate
        ? `Atkurta rezervacija (${result.restoredDate}).`
        : result.displacedDate && `Rezervacijos ${result.displacedDate} atkurti nepavyko.`,
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (result.action === 'remove')
    return 'Apsilankymas pašalintas, vieta atlaisvinta. Abonemento likutis nepakeistas.';
  return [
    'Lankymo žyma atšaukta. Vizitas vėl suplanuotas.',
    result.creditedSessions ? 'Apsilankymas grąžintas į abonemento likutį.' : '',
    result.removedDates?.length
      ? `Automatinis pakaitinis vizitas pašalintas: ${result.removedDates.join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

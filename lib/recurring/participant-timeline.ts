import {
  makeupProgressLabel,
  type RegisterReservation,
  unchargedNoShow,
} from './attendance-register';
import { participantStatusLabels } from './participants';

export type TimelineReservation = RegisterReservation & {
  cancelReason?: string | null;
  occurrence: { date: string; startISO: string; status: string } | null;
  group: { name: string; startTime: string } | null;
};

// Unzoned occurrence timestamps already represent the studio's local time.
const vilniusTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Vilnius',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function occurrenceTime(visit: TimelineReservation) {
  const iso = visit.occurrence?.startISO;
  if (!iso) return visit.group?.startTime ?? '';
  if (!/([zZ]|[+-]\d{2}:?\d{2})$/.test(iso)) return iso.slice(11, 16);
  return vilniusTime.format(new Date(iso));
}

export function participantTimeline(reservations: TimelineReservation[]) {
  return reservations
    .flatMap((visit) => {
      const scheduledDate = visit.occurrence?.date ?? '';
      const cancelled = visit.status === 'scheduled' && visit.occurrence?.status === 'cancelled';
      const status = cancelled ? 'cancelled' : visit.status;
      const attended = status === 'attended';
      const dates = attended
        ? [visit.actualVisitDate || scheduledDate, ...(visit.extraVisitDates ?? [])]
        : [scheduledDate];
      return dates.map((date, index) => {
        const actualDate = date !== scheduledDate || index > 0;
        const notes = [];
        if (visit.reservationType === 'makeup') notes.push('Pakaitinis užsiėmimas');
        if (index > 0) notes.push('Papildomas apsilankymas');
        if (visit.coverage === 'uncovered') notes.push('Be abonemento');
        if (unchargedNoShow(visit)) {
          notes.push('Užsiėmimas nenurašytas');
          if (visit.makeup?.date) notes.push(makeupProgressLabel(visit.makeup));
        }
        if (actualDate && scheduledDate)
          notes.push(`Planuota ${scheduledDate} ${occurrenceTime(visit)}`);
        return {
          id: `${visit.id}-${index}`,
          date,
          time: actualDate ? '' : occurrenceTime(visit),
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

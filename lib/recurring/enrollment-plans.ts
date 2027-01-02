import {
  nextGroupDate,
  type ParticipantEnrollment,
  type ParticipantSubscription,
} from './participants';

export type EnrollmentPlan = {
  id: string;
  nameLt: string;
  sessionCount: number;
  validityDays: number;
  priceEur: number;
};

export function enrollmentGroupSplit(plan?: { sessionCount: number; validityDays: number } | null) {
  if (!plan || plan.sessionCount <= Math.ceil(plan.validityDays / 7)) return null;
  return {
    primary: Math.ceil(plan.sessionCount / 2),
    additional: Math.floor(plan.sessionCount / 2),
  };
}

type EnrollmentGroup = {
  id: string;
  name: string;
  programId: string;
  status: string;
  weekday: number;
  startTime: string;
  durationMin: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
};

// Renewals can be opened from either group's attendance sheet.
export function previousPartnerGroup(
  primaryId?: string,
  pass?: Pick<ParticipantSubscription, 'additionalGroupId' | 'defaultGroupId'>,
) {
  if (!pass?.additionalGroupId) return null;
  if (primaryId === pass.defaultGroupId) return pass.additionalGroupId;
  return primaryId === pass.additionalGroupId ? pass.defaultGroupId : null;
}

function startMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function additionalGroupSelection(
  plan: EnrollmentPlan | null | undefined,
  groups: EnrollmentGroup[],
  primaryId: string,
  startDate: string,
  selectedId: string | null,
) {
  const split = enrollmentGroupSplit(plan);
  if (!split || !plan) return null;
  const primary = groups.find((group) => group.id === primaryId && group.status === 'active');
  const validUntil = startDate && addDays(startDate, plan.validityDays - 1);
  const options = groups
    .filter((group) => {
      if (
        !primary ||
        group.status !== 'active' ||
        group.programId !== primary.programId ||
        group.id === primary.id
      ) {
        return false;
      }
      if (group.weekday === primary.weekday) {
        const difference = startMinutes(group.startTime) - startMinutes(primary.startTime);
        if (difference < primary.durationMin && difference > -group.durationMin) return false;
      }
      if (!startDate) return true;
      // Nominal dates only. The API also checks individual cancellations and seat availability.
      const first = nextGroupDate(group.weekday, group.effectiveFrom, startDate);
      const last = addDays(first, (split.additional - 1) * 7);
      return last <= validUntil && (!group.effectiveUntil || last <= group.effectiveUntil);
    })
    .map((group) => ({ value: group.id, label: `${group.name} · ${group.startTime}` }));
  return {
    ...split,
    options,
    value: options.some((option) => option.value === selectedId) ? selectedId : null,
  };
}

export function enrollmentPlans(plans: EnrollmentPlan[], kind?: ParticipantEnrollment['kind']) {
  // The group's single-visit setting restricts public checkout, not manual admin enrollment.
  return plans.filter((plan) => {
    if (plan.sessionCount === 1) return kind !== 'pass';
    return kind !== 'single_visit';
  });
}

export function preferredEnrollmentPlan(plans: EnrollmentPlan[], previousPlanId?: string) {
  return (
    plans.find((plan) => plan.id === previousPlanId) ||
    plans.find((plan) => plan.sessionCount > 1) ||
    plans[0]
  );
}

export function enrollmentPrice(plan: EnrollmentPlan, singleVisitPriceEur?: number | null) {
  return plan.sessionCount === 1 ? (singleVisitPriceEur ?? plan.priceEur) : plan.priceEur;
}

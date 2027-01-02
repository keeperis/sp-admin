import {
  nextGroupDate,
  type ParticipantEnrollment,
  type ParticipantSubscription,
  subscriptionGroupIds,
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

// Keep the other groups in their original order when renewing from any roster.
export function previousPartnerGroup(
  primaryId?: string,
  pass?: Pick<ParticipantSubscription, 'additionalGroupId' | 'defaultGroupId' | 'thirdGroupId'>,
  index: 0 | 1 = 0,
) {
  if (!pass || !primaryId) return null;
  const ids = subscriptionGroupIds(pass);
  return ids.includes(primaryId) ? (ids.filter((id) => id !== primaryId)[index] ?? null) : null;
}

export function allowsThirdGroup(plan: { sessionCount: number; validityDays: number }) {
  return plan.sessionCount === 8 && plan.validityDays === 35;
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

function compatibleTimes(a: EnrollmentGroup, b: EnrollmentGroup) {
  if (a.id === b.id) return false;
  if (a.weekday !== b.weekday) return true;
  const difference = startMinutes(b.startTime) - startMinutes(a.startTime);
  return difference >= a.durationMin || difference <= -b.durationMin;
}

// Only estimate weekly slots here. The API checks actual dates, cancellations and seats.
function availableSessions(group: EnrollmentGroup, startDate: string, validUntil: string) {
  if (!startDate) return Number.POSITIVE_INFINITY;
  const first = nextGroupDate(group.weekday, group.effectiveFrom, startDate);
  const last =
    group.effectiveUntil && group.effectiveUntil < validUntil ? group.effectiveUntil : validUntil;
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.floor((Date.parse(last) - Date.parse(first)) / weekMs) + 1);
}

const groupOption = (group: EnrollmentGroup) => ({
  value: group.id,
  label: `${group.name} · ${group.startTime}`,
});

export function additionalGroupSelection(
  plan: EnrollmentPlan | null | undefined,
  groups: EnrollmentGroup[],
  primaryId: string,
  startDate: string,
  selectedId: string | null,
  thirdId: string | null = null,
) {
  const split = enrollmentGroupSplit(plan);
  if (!split || !plan) return null;
  const primary = groups.find((group) => group.id === primaryId && group.status === 'active');
  const validUntil = startDate && addDays(startDate, plan.validityDays - 1);
  const primaryCount = primary ? availableSessions(primary, startDate, validUntil) : 0;
  const allowThird = allowsThirdGroup(plan);
  const candidates = groups
    .filter(
      (group) =>
        primary &&
        group.status === 'active' &&
        group.programId === primary.programId &&
        compatibleTimes(primary, group),
    )
    .map((group) => ({ group, count: availableSessions(group, startDate, validUntil) }))
    .filter((candidate) => candidate.count > 0);
  const fitsPair = (count: number) => primaryCount >= split.primary && count >= split.additional;
  const thirdsFor = (second: (typeof candidates)[number]) =>
    allowThird && primaryCount > 0
      ? candidates.filter(
          ({ group, count }) =>
            compatibleTimes(second.group, group) &&
            primaryCount + second.count + count >= plan.sessionCount,
        )
      : [];
  const seconds = candidates.filter(
    (candidate) => fitsPair(candidate.count) || thirdsFor(candidate).length > 0,
  );
  const second = seconds.find(({ group }) => group.id === selectedId);
  const thirds = second ? thirdsFor(second) : [];
  const third = thirds.find(({ group }) => group.id === thirdId);
  const requiresThird = Boolean(second && !fitsPair(second.count));
  const invalidThird = Boolean(allowThird && thirdId && !third);
  return {
    ...split,
    options: seconds.map(({ group }) => groupOption(group)),
    value: second?.group.id ?? null,
    thirdOptions: thirds.map(({ group }) => groupOption(group)),
    thirdGroupId: third?.group.id ?? null,
    requiresThird,
    invalidThird,
    ready: Boolean(second && !invalidThird && (!requiresThird || third)),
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

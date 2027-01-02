import assert from 'node:assert/strict';
import test from 'node:test';
import {
  additionalGroupSelection,
  enrollmentGroupSplit,
  enrollmentPlans,
  enrollmentPrice,
  preferredEnrollmentPlan,
  previousPartnerGroup,
} from './enrollment-plans';

const plans = [
  { id: 'four', nameLt: '4 kartai', sessionCount: 4, validityDays: 35, priceEur: 100 },
  { id: 'eight', nameLt: '8 kartai', sessionCount: 8, validityDays: 70, priceEur: 190 },
  { id: 'one', nameLt: 'Vienas', sessionCount: 1, validityDays: 1, priceEur: 35 },
];
test('cell action offers only plans of the selected enrollment kind', () => {
  assert.deepEqual(
    enrollmentPlans(plans, 'pass').map((plan) => plan.id),
    ['four', 'eight'],
  );
  assert.deepEqual(
    enrollmentPlans(plans, 'single_visit').map((plan) => plan.id),
    ['one'],
  );
  assert.equal(enrollmentPlans(plans).length, 3);
});
test('manual admin enrollment offers single visits without requiring public group permission', () => {
  assert.deepEqual(enrollmentPlans([plans[2]], 'single_visit'), [plans[2]]);
  assert.deepEqual(enrollmentPlans([plans[2]]), [plans[2]]);
  assert.deepEqual(enrollmentPlans([plans[2]], 'pass'), []);
});
test('new participants default to a pass even when single visits are listed first', () => {
  const [four, eight, one] = plans;
  assert.equal(preferredEnrollmentPlan([one, four, eight]), four);
  assert.equal(preferredEnrollmentPlan([one, eight]), eight);
  assert.equal(preferredEnrollmentPlan([one]), one);
  assert.equal(preferredEnrollmentPlan([]), undefined);
});
test('renewals default to previous active plan, or the first available plan', () => {
  const passes = enrollmentPlans(plans, 'pass');
  assert.equal(preferredEnrollmentPlan(passes, 'eight')?.id, 'eight');
  assert.equal(preferredEnrollmentPlan(passes, 'archived')?.id, 'four');
  assert.equal(preferredEnrollmentPlan([], 'four'), undefined);
});
test('single visit uses group price including zero, subscriptions use plan price', () => {
  assert.equal(enrollmentPrice(plans[2], 30), 30);
  assert.equal(enrollmentPrice(plans[2], 0), 0);
  assert.equal(enrollmentPrice(plans[2], null), 35);
  assert.equal(enrollmentPrice(plans[0], 30), 100);
});

const twiceWeekly = { ...plans[1], validityDays: 35 };
const monday = {
  id: 'monday',
  name: 'Pirmadienis',
  programId: 'ceramics',
  status: 'active',
  weekday: 1,
  startTime: '17:30',
  durationMin: 120,
  effectiveFrom: '2027-01-01',
  effectiveUntil: null,
};
const thursday = { ...monday, id: 'thursday', name: 'Ketvirtadienis', weekday: 4 };

test('only plans exceeding weekly capacity need two groups, with the extra visit in the first', () => {
  for (const plan of [null, ...plans, { sessionCount: 5, validityDays: 29 }]) {
    assert.equal(enrollmentGroupSplit(plan), null);
  }
  assert.deepEqual(enrollmentGroupSplit(twiceWeekly), { primary: 4, additional: 4 });
  assert.deepEqual(enrollmentGroupSplit({ sessionCount: 7, validityDays: 35 }), {
    primary: 4,
    additional: 3,
  });
});

test('two-group plans only offer compatible active groups with enough weekly visits', () => {
  const pairPlan = { ...twiceWeekly, validityDays: 34 };
  const groups = [
    monday,
    { ...monday, id: 'overlapping', startTime: '16:00' },
    { ...monday, id: 'adjacent', startTime: '19:30' },
    { ...thursday, id: 'draft', status: 'draft' },
    { ...thursday, id: 'other', programId: 'other' },
    { ...thursday, id: 'too-early', effectiveUntil: '2027-01-27' },
    { ...thursday, id: 'too-late', effectiveFrom: '2027-01-15' },
    { ...thursday, effectiveUntil: '2027-01-28' },
  ];
  const selection = additionalGroupSelection(
    pairPlan,
    groups,
    monday.id,
    '2027-01-04',
    thursday.id,
  );
  assert.deepEqual(
    selection?.options.map((option) => option.value),
    ['adjacent', 'thursday'],
  );
  assert.equal(selection?.value, thursday.id);
  for (const id of [null, monday.id, 'other', 'overlapping']) {
    assert.equal(
      additionalGroupSelection(pairPlan, groups, monday.id, '2027-01-04', id)?.value,
      null,
    );
  }
  // Changing the date invalidates the previous choice, and switching to a normal pass omits it.
  assert.equal(
    additionalGroupSelection(pairPlan, groups, monday.id, '2027-01-11', thursday.id)?.value,
    null,
  );
  assert.equal(
    additionalGroupSelection(plans[0], groups, monday.id, '2027-01-04', thursday.id),
    null,
  );
});

test('renewal preselects the partner from either home roster, never a guest group', () => {
  const pass = { defaultGroupId: monday.id, additionalGroupId: thursday.id };
  assert.equal(previousPartnerGroup(monday.id, pass), thursday.id);
  assert.equal(previousPartnerGroup(thursday.id, pass), monday.id);
  assert.equal(previousPartnerGroup('makeup', pass), null);
  assert.equal(previousPartnerGroup(monday.id, { defaultGroupId: monday.id }), null);
});

const saturday = { ...monday, id: 'saturday', name: 'Šeštadienis', weekday: 6 };

test('8/35 retains 4+4 by default and offers a distinct optional third irrespective of price', () => {
  const groups = [
    monday,
    thursday,
    saturday,
    { ...thursday, id: 'overlapping', startTime: '16:00' },
    { ...saturday, id: 'expired', effectiveUntil: '2027-01-03' },
    { ...saturday, id: 'other', programId: 'other' },
    { ...saturday, id: 'draft', status: 'draft' },
  ];
  for (const priceEur of [100, 79]) {
    const plan = { ...twiceWeekly, priceEur };
    const choose = (third?: string) =>
      additionalGroupSelection(plan, groups, monday.id, '2027-01-04', thursday.id, third)!;
    const pair = choose();
    assert.equal(pair.ready, true);
    assert.deepEqual([pair.primary, pair.additional, pair.thirdGroupId], [4, 4, null]);
    assert.deepEqual(
      pair.thirdOptions.map((item) => item.value),
      [saturday.id],
    );
    assert.equal(choose(saturday.id).thirdGroupId, saturday.id);
    assert.equal(choose(saturday.id).ready, true);
    for (const invalid of [monday.id, thursday.id, 'overlapping', 'other', 'draft', 'expired']) {
      assert.equal(choose(invalid).ready, false);
      assert.equal(choose(invalid).thirdGroupId, null);
    }
  }
  for (const plan of [
    { ...twiceWeekly, sessionCount: 7 },
    { ...twiceWeekly, validityDays: 34 },
  ]) {
    const pair = additionalGroupSelection(
      plan,
      groups,
      monday.id,
      '2027-01-04',
      thursday.id,
      saturday.id,
    )!;
    assert.deepEqual(pair.thirdOptions, []);
    assert.equal(pair.thirdGroupId, null);
    assert.equal(pair.ready, true);
  }
});

test('three groups can cover 3+3+2 dates near the end of a cycle when 4+4 does not fit', () => {
  const groups = [monday, thursday, saturday].map((item) => ({
    ...item,
    effectiveUntil: '2027-01-21',
  }));
  const choose = (third?: string) =>
    additionalGroupSelection(twiceWeekly, groups, monday.id, '2027-01-04', thursday.id, third)!;
  assert.equal(choose().requiresThird, true);
  assert.equal(choose().ready, false);
  assert.equal(choose(saturday.id).ready, true);
  assert.equal(
    additionalGroupSelection(twiceWeekly, groups, monday.id, '2027-01-11', thursday.id, saturday.id)
      ?.ready,
    false,
  );
});

test('renewal keeps exactly the other two groups when started from any of the three sheets', () => {
  const pass = {
    defaultGroupId: monday.id,
    additionalGroupId: thursday.id,
    thirdGroupId: saturday.id,
  };
  const ids = [monday.id, thursday.id, saturday.id];
  for (const primary of ids) {
    assert.deepEqual(
      [previousPartnerGroup(primary, pass), previousPartnerGroup(primary, pass, 1)],
      ids.filter((id) => id !== primary),
    );
  }
  assert.equal(previousPartnerGroup('guest', pass, 1), null);
});

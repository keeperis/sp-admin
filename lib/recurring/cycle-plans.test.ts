import assert from 'node:assert/strict';
import test from 'node:test';
import { cyclePlanIssue, planGroupDescription } from './cycle-plans';

const four = {
  code: '4KARTAI',
  nameLt: '4 užsiėmimai / 5 savaitės',
  nameEn: '4 classes / 5 weeks',
  priceEur: 60,
  sessionCount: 4,
  validityDays: 35,
  makeupLimit: 4,
};
const eight = {
  ...four,
  code: '8KARTAI',
  nameLt: '8 užsiėmimai / 5 savaitės',
  nameEn: '8 classes / 5 weeks',
  priceEur: 100,
  sessionCount: 8,
  makeupLimit: 2,
};

test('a second 8/35 plan uses two groups while the original pass remains weekly', () => {
  assert.equal(cyclePlanIssue([four, eight], 4), null);
  assert.match(planGroupDescription(eight) ?? '', /4, antroje – 4/);
  assert.equal(planGroupDescription(four), null);
  assert.equal(planGroupDescription({ ...eight, validityDays: 50 }), null);
  assert.equal(cyclePlanIssue([four, eight], 1)?.field, 'validityDays');
  assert.equal(cyclePlanIssue([{ ...eight, sessionCount: 11 }], 2)?.field, 'validityDays');
});

test('the first invalid field belongs to the right plan', () => {
  for (const [key, value] of Object.entries({
    code: '4kartai',
    priceEur: '',
    nameLt: ' ',
    nameEn: '',
    sessionCount: 2.5,
    validityDays: 0,
    makeupLimit: 9,
  })) {
    const issue = cyclePlanIssue([four, { ...eight, [key]: value }], 4);
    assert.equal(issue?.index, 1);
    assert.equal(issue?.field, key);
  }
  assert.equal(cyclePlanIssue([{ ...four, priceEur: 0, makeupLimit: 0 }, eight], 2), null);
});

test('8/35 wizard explains the optional combined schedule only when three groups are available', () => {
  assert.doesNotMatch(planGroupDescription(eight, 2) ?? '', /tris grupes/);
  assert.match(planGroupDescription(eight, 3) ?? '', /8 artimiausi užsiėmimai/);
  assert.match(planGroupDescription(eight, 3) ?? '', /nebus nurašytas/);
});

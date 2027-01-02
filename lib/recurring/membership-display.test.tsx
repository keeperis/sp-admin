import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MantineProvider } from '@mantine/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { GroupMembershipEditor } from '@/app/admin/recurring/GroupMembershipEditor';

for (const endsOn of [null, '2026-10-15']) {
  test(`membership is an icon-only accessible control (${endsOn || 'indefinite'})`, () => {
    const html = renderToStaticMarkup(
      <MantineProvider>
        <GroupMembershipEditor
          membership={{
            key: 'member',
            subscriptionIds: ['subscription'],
            startsOn: '2026-09-01',
            endsOn,
          }}
          name="Testo Dalyvis"
          groupId="group"
          site="ceramics"
        />
      </MantineProvider>,
    );
    const button = html.match(/<button\b[^>]*>([\s\S]*?)<\/button>/);
    assert.ok(button);
    assert.equal(button[1].replace(/<[^>]*>/g, '').trim(), '');
    assert.match(button[1], /<svg/);
    const label = endsOn ? `Nebesilanko nuo ${endsOn}` : 'Vieta rezervuota neribotai';
    assert.ok(button[0].includes(`aria-label="Testo Dalyvis: ${label}"`));
    assert.ok(button[0].includes(`title="${label}"`));
    assert.doesNotMatch(html, /Vieta saugoma/);
  });
}

test('participant rows omit subscription counts but retain the subscription picker', () => {
  const source = readFileSync(
    new URL('../../app/admin/recurring/GroupAttendanceTable.tsx', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(source, /Abonementų:/);
  assert.match(source, /onClick=\{\(\) => openParticipant\(row\)\}/);
  assert.match(
    source,
    /selectableParticipantSubscriptions\(selectedParticipant\?\.subscriptions \?\? \[\]\)\.map/,
  );
});

test('participant names use filtered passes for direct opening and the multi-period picker', () => {
  const source = readFileSync(
    new URL('../../app/admin/recurring/GroupAttendanceTable.tsx', import.meta.url),
    'utf8',
  );
  assert.match(
    source,
    /const subscriptions = selectableParticipantSubscriptions\(row\.subscriptions\)/,
  );
  assert.match(source, /row\.subscriptions\.length === 1 && subscriptions\.length === 1/);
  assert.match(source, /void onViewParticipant\(subscriptions\[0\]\.id\)/);
  assert.match(source, /setSelectedKey\(row\.key\)/);
  assert.match(source, /rows\.find\(\(row\) => row.key === selectedKey\)/);
  assert.match(
    source,
    /<ParticipantPeriodTimeline\s+site=\{site\}\s+subscriptions=\{selectedParticipant\.subscriptions\}/,
  );
  assert.match(source, /\{canViewParticipant \? \(/);
});

test('period outline and its legend use the same thin one-pixel border', () => {
  const css = readFileSync(
    new URL('../../app/admin/recurring/GroupAttendanceTable.module.css', import.meta.url),
    'utf8',
  );
  for (const selector of [
    '.table td[data-period]::after',
    '.table td[data-period-start="true"]::after',
    '.table td[data-period-end="true"]::after',
    '.periodKey',
  ]) {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors.split(',').some((item) => item.trim() === selector))
      .map(([, , declarations]) => declarations)
      .join('\n');
    assert.match(rules, /border(?:-block|-left|-right)?: 1px solid var\(--period-color\)/);
  }
});

test('period frames and legend colors share the paid and unpaid cell text colors', () => {
  const source = readFileSync(
    new URL('../../app/admin/recurring/GroupAttendanceTable.tsx', import.meta.url),
    'utf8',
  );
  const css = readFileSync(
    new URL('../../app/admin/recurring/GroupAttendanceTable.module.css', import.meta.url),
    'utf8',
  );
  assert.match(source, /data-period-paid=\{frames\[columnIndex\]\?\.paid\}/);
  for (const status of ['paid', 'unpaid']) {
    assert.ok(css.includes(`--period-color: var(--register-${status}-color)`));
    assert.ok(css.includes(`--mark-color: var(--register-${status}-color)`));
  }
  assert.match(css, /--register-unpaid-color: #a5d8ff/);
  assert.match(css, /--register-paid-color: #b2f2bb/);
  assert.match(css, /\.table td\[data-period-paid="true"\]/);
  assert.match(source, /className=\{styles.periodKey\} data-period-paid="false"/);
  assert.match(source, /className=\{styles.periodKey\} data-period-paid="true"/);
});

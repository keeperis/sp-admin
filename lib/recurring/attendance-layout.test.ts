import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../../app/admin/recurring/GroupAttendanceTable.tsx', import.meta.url),
  'utf8',
);
const participants = readFileSync(
  new URL('../../app/admin/recurring/GroupParticipants.tsx', import.meta.url),
  'utf8',
);
const cell = readFileSync(
  new URL('../../app/admin/recurring/AttendanceCell.tsx', import.meta.url),
  'utf8',
);
const styles = readFileSync(
  new URL('../../app/admin/recurring/GroupAttendanceTable.module.css', import.meta.url),
  'utf8',
);

test('attended visits get a separate check badge regardless of payment; other symbols stay plain', () => {
  assert.match(
    cell,
    /reservation\?\.status === 'attended' \? \(\s*<Tooltip label=\{actualVisitDate\}/,
  );
  assert.match(
    cell,
    /className=\{styles.attendanceCheck\}[\s\S]*?\{mark\?\.symbol\}\s*<\/span>\s*<\/Tooltip>\s*\) : \(\s*mark\?\.symbol/,
  );
  assert.match(cell, /data-tone=\{mark\?\.tone \|\| 'empty'\}/);
  assert.match(cell, /aria-label=\{label\}/);
  assert.equal((source.match(/className=\{styles.attendanceCheck\}/g) || []).length, 2);
});

test('attendance badge adapts contrast to the theme and fits narrow mobile cells', () => {
  assert.match(
    styles,
    /\.attendanceCheck \{[^}]*border-radius: 50%;[^}]*background: var\(--mantine-color-green-8\);[^}]*color: #fff;/,
  );
  assert.match(
    styles,
    /:global\(\[data-mantine-color-scheme="dark"\]\) \.attendanceCheck \{[^}]*background: var\(--mantine-color-green-3\);[^}]*color: #0b2110;/,
  );
  assert.match(
    styles,
    /@media \(max-width: 48em\)[\s\S]*\.mark \.attendanceCheck \{\s*width: 18px;\s*height: 18px;/,
  );
});

test('attendance headings omit repeated program, weekday/time and introductory copy', () => {
  assert.match(source, /<Title order=\{5\}>\{group.name\}<\/Title>/);
  assert.doesNotMatch(source, /programName|REGISTER_WEEKDAYS|endTime|endMinutes/);
  assert.doesNotMatch(
    participants,
    /Visos grupės ir jų užsiėmimų datos|Paspauskite langelį lankymui/,
  );
  assert.match(participants, /Grupių dalyviai ir lankymas/);
  assert.match(participants, /Atnaujinti/);
});

test('active full groups keep the add-participant action and explain manual enrollment', () => {
  assert.match(source, /disabled=\{!canAdd\}\s+onClick=\{onAddParticipant\}/);
  assert.match(source, /aria-label=\{`Pridėti dalyvį: \$\{group.name\}`\}\s*>\s*Pridėti dalyvį/);
  const note = source.match(/\{fullyAllocated && canAdd && \(([\s\S]*?)\n {8}\)\}/)?.[1];
  assert.ok(note);
  assert.match(note, /role="note"/);
  assert.match(note, /aria-label="Informacija apie grupės vietas"/);
  assert.match(note, /IconInfoCircle/);
  assert.match(note, /<Text size="xs" lh=\{1\.45\} c="inherit">/);
  assert.match(note, /pridėti dalyvį rankiniu būdu/);
  assert.match(note, /pratęsti abonementą/);
  assert.doesNotMatch(note, /<Alert/);
});

test('each group legend is hidden in a native keyboard-accessible disclosure by default', () => {
  const disclosure = source.match(/<details\b([^>]*)>([\s\S]*?)<\/details>/);
  assert.ok(disclosure);
  assert.doesNotMatch(disclosure[1], /\bopen\b/);
  assert.match(disclosure[2], /<summary>Žymėjimų paaiškinimai<\/summary>/);
  assert.match(disclosure[2], /className=\{styles.legend\}/);
  for (const text of [
    'REGISTER_MARKS',
    'Suplanuota · apmokėjimas nepažymėtas',
    'Suplanuota · apmokėta',
    'Atvyko · apmokėjimas nepažymėtas',
    'Atvyko · apmokėta',
    'Perkeltas užsiėmimas',
    'Vienas abonemento periodas',
    'Tuščia — naujas abonemento periodas',
  ])
    assert.ok(disclosure[2].includes(text), `Missing legend item: ${text}`);
});

import { allowsThirdGroup, enrollmentGroupSplit } from './enrollment-plans';

type PlanFields = {
  code: string;
  nameLt: string;
  nameEn: string;
  priceEur: number | '';
  sessionCount: number | '';
  validityDays: number | '';
  makeupLimit: number | '';
};

export type PlanIssue = { index: number; field: keyof PlanFields; message: string };

export function cyclePlanIssue(plans: PlanFields[], groupCount: number): PlanIssue | null {
  const codes = new Set<string>();
  for (const [index, plan] of plans.entries()) {
    const issue = (field: keyof PlanFields, message: string) => ({ index, field, message });
    const code = plan.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,50}$/.test(code))
      return issue(
        'code',
        'Įrašykite plano kodą iš 1–50 raidžių, skaitmenų, brūkšnelių ar pabraukimo ženklų.',
      );
    if (codes.has(code))
      return issue('code', 'Šis kodas jau naudojamas. Įrašykite kitą plano kodą.');
    codes.add(code);
    if (!plan.nameLt.trim() || plan.nameLt.trim().length > 200)
      return issue('nameLt', 'Įrašykite lietuvišką pavadinimą iki 200 ženklų.');
    if (!plan.nameEn.trim() || plan.nameEn.trim().length > 200)
      return issue('nameEn', 'Įrašykite anglišką pavadinimą iki 200 ženklų.');
    if (
      plan.priceEur === '' ||
      !Number.isFinite(plan.priceEur) ||
      plan.priceEur < 0 ||
      plan.priceEur > 100000
    )
      return issue('priceEur', 'Įrašykite kainą nuo 0 iki 100 000 EUR.');
    const { sessionCount, validityDays, makeupLimit } = plan;
    if (
      sessionCount === '' ||
      !Number.isInteger(sessionCount) ||
      sessionCount < 1 ||
      sessionCount > 1000
    )
      return issue('sessionCount', 'Įrašykite sveikąjį užsiėmimų skaičių nuo 1 iki 1 000.');
    if (
      validityDays === '' ||
      !Number.isInteger(validityDays) ||
      validityDays < 1 ||
      validityDays > 3650
    )
      return issue('validityDays', 'Įrašykite galiojimo dienų skaičių nuo 1 iki 3 650.');
    if (
      makeupLimit === '' ||
      !Number.isInteger(makeupLimit) ||
      makeupLimit < 0 ||
      makeupLimit > sessionCount
    )
      return issue('makeupLimit', `Įrašykite perkėlimų limitą nuo 0 iki ${sessionCount}.`);
    const split = enrollmentGroupSplit({ sessionCount, validityDays });
    if (split && groupCount < 2)
      return issue(
        'validityDays',
        `Šiam planui reikia dviejų grupių. Pridėkite grupę arba pailginkite galiojimą bent iki ${(sessionCount - 1) * 7 + 1} d.`,
      );
    if (split && split.primary > Math.ceil(validityDays / 7))
      return issue(
        'validityDays',
        `Dviejose grupėse per šį laikotarpį telpa iki ${2 * Math.ceil(validityDays / 7)} užsiėmimų. Pailginkite galiojimą arba sumažinkite užsiėmimų skaičių.`,
      );
  }
  return null;
}

export function planGroupDescription({ sessionCount, validityDays }: PlanFields, groupCount = 2) {
  if (!sessionCount || !validityDays) return null;
  const split = enrollmentGroupSplit({ sessionCount, validityDays });
  if (!split || split.primary > Math.ceil(validityDays / 7)) return null;
  const pair = `Pasirinkus dvi grupes, apsilankymų skaičius pirmoje grupėje – ${split.primary}, antroje – ${split.additional}.`;
  if (groupCount >= 3 && allowsThirdGroup({ sessionCount, validityDays })) {
    return `${pair} Pasirinkus tris grupes bus rezervuoti 8 artimiausi užsiėmimai pagal bendrą tvarkaraštį. Neatvykus užsiėmimas nebus nurašytas ir bus perkeltas į artimiausią laisvą laiką.`;
  }
  return `${pair} Abiem grupėms galios vienas abonementas.`;
}

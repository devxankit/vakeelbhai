import { evaluateItrEligibility } from '../src/lib/itrEligibility';

const ITR1 = 'Salaried / Pension (ITR-1)';
const ITR2 = 'Capital Gains / Multiple Properties (ITR-2)';
const ITR3 = 'Business / Profession (ITR-3)';
const ITR4 = 'Presumptive Business / Freelancer (ITR-4)';
const OTHER = 'Other / Not sure';

describe('ITR income sources & AY-aware eligibility rules', () => {
  test('requires at least one selected income source', () => {
    const res = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: [],
    });
    expect(res.eligible).toBe(false);
    expect(res.code).toBe('NO_INCOME_SOURCES');
  });

  test('Salary-only on ITR-1 under Rs 25L is eligible with no extra checks', () => {
    const res = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: ['Salary'],
      annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
    });
    expect(res.eligible).toBe(true);
    expect(res.requiresAdditionalChecks).toBe(false);
  });

  test('Salary + House Property on ITR-1 reflects AY 2026-27 two-property rule vs AY 2025-26 one-property rule', () => {
    const ay26 = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: ['Salary', 'House Property'],
      annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
    });
    expect(ay26.eligible).toBe(true);
    expect(ay26.additionalChecks[0]).toMatch(/two house properties/i);

    const ay25 = evaluateItrEligibility({
      assessmentYear: '2025-26',
      filingType: ITR1,
      incomeSources: ['Salary', 'House Property'],
      annualIncomeRange: '₹5 Lakh – ₹10 Lakh',
    });
    expect(ay25.eligible).toBe(true);
    expect(ay25.additionalChecks[0]).toMatch(/one house property/i);
  });

  test('Salary + Capital Gains handles Sec 112A <= 1.25L exception and rejects non-qualifying cases', () => {
    const ltcgAllowed = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: ['Salary', 'Capital Gains'],
      capitalGainsType: 'ltcg_112a_upto_125k',
    });
    expect(ltcgAllowed.eligible).toBe(true);
    expect(ltcgAllowed.needsCapitalGainsDetail).toBe(true);
    expect(ltcgAllowed.requiresAdditionalChecks).toBe(true);

    const stcgBlocked = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: ['Salary', 'Capital Gains'],
      capitalGainsType: 'other_or_above_125k',
    });
    expect(stcgBlocked.eligible).toBe(false);
    expect(stcgBlocked.code).toBe('INCOMPATIBLE_INCOME_SOURCES');
    expect(stcgBlocked.recommendedFilingTypes).toContain(ITR2);

    const ay24Blocked = evaluateItrEligibility({
      assessmentYear: '2024-25',
      filingType: ITR1,
      incomeSources: ['Salary', 'Capital Gains'],
      capitalGainsType: 'ltcg_112a_upto_125k',
    });
    expect(ay24Blocked.eligible).toBe(false);
    expect(ay24Blocked.recommendedFilingTypes).toContain(ITR2);
  });

  test('blocks Business / Profession and Freelance / Consultancy with ITR-1 and ITR-2', () => {
    const biz1 = evaluateItrEligibility({ assessmentYear: '2026-27', filingType: ITR1, incomeSources: ['Business / Profession'] });
    expect(biz1.eligible).toBe(false);
    expect(biz1.recommendedFilingTypes).toContain(ITR4);
    expect(biz1.recommendedFilingTypes).toContain(ITR3);

    const free1 = evaluateItrEligibility({ assessmentYear: '2026-27', filingType: ITR1, incomeSources: ['Salary', 'Freelance / Consultancy'] });
    expect(free1.eligible).toBe(false);

    const free2 = evaluateItrEligibility({ assessmentYear: '2026-27', filingType: ITR2, incomeSources: ['Freelance / Consultancy'] });
    expect(free2.eligible).toBe(false);
    expect(free2.recommendedFilingTypes).toContain(ITR3);
  });

  test('flags Rs 50L ceiling check on Above Rs 25 Lakh band and keeps Other / Not sure flexible', () => {
    const highSal = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: ITR1,
      incomeSources: ['Salary'],
      annualIncomeRange: 'Above ₹25 Lakh',
    });
    expect(highSal.eligible).toBe(true);
    expect(highSal.additionalChecks.some(c => /₹50 lakh/i.test(c))).toBe(true);

    const unsure = evaluateItrEligibility({
      assessmentYear: '2026-27',
      filingType: OTHER,
      incomeSources: ['Salary', 'Business / Profession', 'Capital Gains'],
    });
    expect(unsure.eligible).toBe(true);
    expect(unsure.requiresAdditionalChecks).toBe(true);
  });
});

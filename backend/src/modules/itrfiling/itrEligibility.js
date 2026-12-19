/**
 * Official Income Tax Department (CBDT Rule 12) ITR Form Eligibility Evaluator.
 *
 * Key AY rules reflected here:
 * - ITR-1 (Sahaj): Resident individuals (ROR), total income <= Rs 50 lakh,
 *   Salary/Pension, House Property (up to 2 from AY 2026-27; 1 for earlier AYs),
 *   Other Sources, Agricultural income <= Rs 5,000, and LTCG u/s 112A up to
 *   Rs 1.25 lakh (effective AY 2025-26 onwards per CBDT Notification 40/2025)
 *   with no brought-forward/carried-forward losses. Business/Profession/Freelance
 *   is never allowed in ITR-1.
 * - ITR-2: Individuals/HUFs with NO Business/Profession/Freelance income (all
 *   Capital Gains, >2 house properties, > Rs 50 lakh income, directors, unlisted shares).
 * - ITR-3: Individuals/HUFs WITH Business/Profession/Freelance income (regular books,
 *   F&O/intraday trading, firm partner income, or > Rs 50 lakh / capital gains outside
 *   the 112A Rs 1.25 lakh exception).
 * - ITR-4 (Sugam): Resident Individuals/HUFs/Firms (other than LLPs), total income
 *   <= Rs 50 lakh, with presumptive Business/Profession u/s 44AD/44ADA/44AE, plus
 *   Salary, House Property (up to 2 from AY 2026-27; 1 earlier), Other Sources, and
 *   LTCG u/s 112A up to Rs 1.25 lakh (from AY 2025-26 onwards, no b/f losses).
 * - Other / Not sure: Always permitted for CA-guided selection during review.
 */

export const ITR_CAPITAL_GAINS_TYPES = ['ltcg_112a_upto_125k', 'other_or_above_125k', 'unsure']

const ITR1 = 'Salaried / Pension (ITR-1)'
const ITR2 = 'Capital Gains / Multiple Properties (ITR-2)'
const ITR3 = 'Business / Profession (ITR-3)'
const ITR4 = 'Presumptive Business / Freelancer (ITR-4)'
const OTHER = 'Other / Not sure'

function parseAyStartYear(ay) {
  const n = Number(String(ay || '').split('-')[0])
  return Number.isFinite(n) && n >= 2000 ? n : 2026
}

export function evaluateItrEligibility({ assessmentYear, filingType, incomeSources, annualIncomeRange, capitalGainsType } = {}) {
  const sources = [...new Set(Array.isArray(incomeSources) ? incomeSources.filter(Boolean) : [])]
  if (sources.length === 0) {
    return {
      eligible: false,
      code: 'NO_INCOME_SOURCES',
      error: 'Select at least one source of income before submitting.',
      recommendedFilingTypes: [],
      requiresAdditionalChecks: false,
      additionalChecks: [],
      needsCapitalGainsDetail: false,
    }
  }

  const ay = String(assessmentYear || '2026-27')
  const ayStart = parseAyStartYear(ay)
  const supports112AInSimpleForms = ayStart >= 2025
  const supportsTwoHouseProps = ayStart >= 2026
  const cgType = ITR_CAPITAL_GAINS_TYPES.includes(capitalGainsType) ? capitalGainsType : 'unsure'
  const highIncomeBand = annualIncomeRange === 'Above ₹25 Lakh'

  const hasBusiness = sources.includes('Business / Profession')
  const hasFreelance = sources.includes('Freelance / Consultancy')
  const hasBizOrProf = hasBusiness || hasFreelance
  const hasHouse = sources.includes('House Property')
  const hasCapGains = sources.includes('Capital Gains')
  const hasOther = sources.includes('Other Income')

  const simpleCapGainsAllowed = supports112AInSimpleForms && cgType !== 'other_or_above_125k'
  const checks = []
  let needsCapitalGainsDetail = false

  if (filingType === ITR1) {
    if (hasBizOrProf) {
      const rec = !highIncomeBand && (!hasCapGains || simpleCapGainsAllowed) ? [ITR4, ITR3, OTHER] : [ITR3, OTHER]
      const who =
        hasBusiness && hasFreelance
          ? 'Business / Profession and Freelance / Consultancy'
          : hasBusiness
            ? 'Business / Profession'
            : 'Freelance / Consultancy'
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `${who} income falls under Profits and Gains of Business or Profession and cannot be filed in ITR-1 (Sahaj). Choose ${!highIncomeBand ? 'ITR-4 (presumptive u/s 44AD/44ADA if total income ≤ ₹50 lakh) or ITR-3' : 'ITR-3'}, or select "Other / Not sure" for CA guidance.`,
        recommendedFilingTypes: rec,
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }

    if (hasCapGains && !supports112AInSimpleForms) {
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `For AY ${ay}, Capital Gains cannot be reported in ITR-1 (the Section 112A LTCG up to ₹1.25 lakh exception applies from AY 2025-26 onwards). Please choose ${ITR2} or "${OTHER}".`,
        recommendedFilingTypes: [ITR2, OTHER],
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }

    if (hasCapGains && supports112AInSimpleForms && cgType === 'other_or_above_125k') {
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: 'Short-term capital gains, property/unlisted/crypto gains, brought-forward capital losses, or Section 112A LTCG above ₹1.25 lakh are not eligible for ITR-1 (Sahaj). Please choose ITR-2 or "Other / Not sure".',
        recommendedFilingTypes: [ITR2, OTHER],
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: true,
      }
    }

    if (hasCapGains && supports112AInSimpleForms) {
      needsCapitalGainsDetail = true
      if (cgType === 'ltcg_112a_upto_125k') {
        checks.push(
          `Confirmed Section 112A exception (AY ${ay}): Listed equity / equity mutual fund LTCG up to ₹1.25 lakh with no STCG and no brought-forward/carried-forward capital losses (Rule 12 / CBDT Notification No. 40/2025).`,
        )
      } else {
        checks.push(
          `Additional Capital Gains verification required: ITR-1 allows Capital Gains from AY 2025-26 onwards ONLY if total LTCG u/s 112A is ₹1.25 lakh or less, with no STCG, no property/unlisted gains, and no carried-forward capital losses. Otherwise select ${ITR2}.`,
        )
      }
    }

    if (highIncomeBand) {
      checks.push('Income ceiling check: ITR-1 (Sahaj) applies only if total taxable income is ₹50 lakh or less; if above ₹50 lakh, switch to ITR-2.')
    }

    if (hasHouse) {
      checks.push(
        supportsTwoHouseProps
          ? `House property limit: Up to two house properties (with no brought-forward or carried-forward losses) are allowed in ITR-1 for AY ${ay}. Three or more properties require ITR-2.`
          : `House property limit: Only one house property (with no brought-forward losses) is allowed in ITR-1 for AY ${ay}. Multiple properties require ITR-2.`,
      )
    }

    if (hasOther) {
      checks.push('ITR-1 conditions: Must be Resident & Ordinarily Resident, not a company director, hold no unlisted equity shares or foreign assets, have agricultural income ≤ ₹5,000, and no lottery/racehorse winnings.')
    }

    return {
      eligible: true,
      code: null,
      error: null,
      recommendedFilingTypes: [],
      requiresAdditionalChecks: checks.length > 0,
      additionalChecks: checks,
      needsCapitalGainsDetail,
    }
  }

  if (filingType === ITR2) {
    if (hasBizOrProf) {
      const rec = !highIncomeBand && (!hasCapGains || simpleCapGainsAllowed) ? [ITR3, ITR4, OTHER] : [ITR3, OTHER]
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `ITR-2 is only for taxpayers without Business / Profession or Freelance / Consultancy income. Choose ${!highIncomeBand ? 'ITR-3 or ITR-4 (if presumptive u/s 44AD/44ADA and total income ≤ ₹50 lakh)' : 'ITR-3'}, or select "${OTHER}".`,
        recommendedFilingTypes: rec,
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }

    if (hasCapGains && !highIncomeBand && !hasHouse && supports112AInSimpleForms && cgType === 'ltcg_112a_upto_125k') {
      checks.push('Note: With total income ≤ ₹50 lakh and Section 112A LTCG ≤ ₹1.25 lakh (no carried-forward losses), you may also qualify for simpler ITR-1, though ITR-2 remains fully valid.')
    }

    return {
      eligible: true,
      code: null,
      error: null,
      recommendedFilingTypes: [],
      requiresAdditionalChecks: checks.length > 0,
      additionalChecks: checks,
      needsCapitalGainsDetail: false,
    }
  }

  if (filingType === ITR4) {
    if (!hasBizOrProf) {
      const rec = hasCapGains && (!supports112AInSimpleForms || cgType === 'other_or_above_125k') ? [ITR2, OTHER] : [ITR1, ITR2, OTHER]
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `ITR-4 (Sugam) applies only to taxpayers with presumptive Business / Profession or Freelance / Consultancy income (u/s 44AD, 44ADA, or 44AE). With non-business income sources, select ${rec[0]} or "${OTHER}".`,
        recommendedFilingTypes: rec,
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }

    if (hasCapGains && !supports112AInSimpleForms) {
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `For AY ${ay}, Capital Gains cannot be reported in ITR-4 (the Section 112A ₹1.25 lakh exception applies from AY 2025-26 onwards). With Business / Freelance income, please choose ${ITR3} or "${OTHER}".`,
        recommendedFilingTypes: [ITR3, OTHER],
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }

    if (hasCapGains && supports112AInSimpleForms && cgType === 'other_or_above_125k') {
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: 'Short-term capital gains, property/unlisted/crypto gains, brought-forward capital losses, or Section 112A LTCG above ₹1.25 lakh cannot be filed in ITR-4 (Sugam). Please switch to ITR-3 or "Other / Not sure".',
        recommendedFilingTypes: [ITR3, OTHER],
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: true,
      }
    }

    checks.push('Presumptive eligibility check: Confirm income qualifies under Section 44AD / 44ADA / 44AE (F&O/intraday trading, commission/agency business, regular audited books, company directors, unlisted shares, or foreign assets require ITR-3).')

    if (hasCapGains && supports112AInSimpleForms) {
      needsCapitalGainsDetail = true
      if (cgType === 'ltcg_112a_upto_125k') {
        checks.push(`Confirmed Section 112A exception (AY ${ay}): Listed equity / equity MF LTCG up to ₹1.25 lakh with no STCG and no carried-forward capital losses.`)
      } else {
        checks.push(`Additional Capital Gains verification required: ITR-4 allows Capital Gains from AY 2025-26 onwards ONLY if LTCG u/s 112A is ₹1.25 lakh or less with no STCG or carried-forward losses; otherwise switch to ${ITR3}.`)
      }
    }

    if (highIncomeBand) {
      checks.push('Income ceiling check: ITR-4 (Sugam) is only valid if total taxable income is ₹50 lakh or less; higher income requires ITR-3.')
    }

    if (hasHouse) {
      checks.push(
        supportsTwoHouseProps
          ? `House property limit: Up to two house properties (with no brought-forward losses) are permitted in ITR-4 for AY ${ay}; 3+ properties require ITR-3.`
          : `House property limit: Only one house property (with no brought-forward losses) is permitted in ITR-4 for AY ${ay}; multiple properties require ITR-3.`,
      )
    }

    return {
      eligible: true,
      code: null,
      error: null,
      recommendedFilingTypes: [],
      requiresAdditionalChecks: true,
      additionalChecks: checks,
      needsCapitalGainsDetail,
    }
  }

  if (filingType === ITR3) {
    if (!hasBizOrProf) {
      const rec = hasCapGains && (!supports112AInSimpleForms || cgType === 'other_or_above_125k') ? [ITR2, OTHER] : [ITR1, ITR2, OTHER]
      return {
        eligible: false,
        code: 'INCOMPATIBLE_INCOME_SOURCES',
        error: `ITR-3 is only for taxpayers with Business / Profession or Freelance / Consultancy income (including F&O/intraday trading or partnership firm remuneration). If you have no business/professional income, choose ${rec[0]} or "${OTHER}".`,
        recommendedFilingTypes: rec,
        requiresAdditionalChecks: false,
        additionalChecks: [],
        needsCapitalGainsDetail: false,
      }
    }
    return {
      eligible: true,
      code: null,
      error: null,
      recommendedFilingTypes: [],
      requiresAdditionalChecks: false,
      additionalChecks: [],
      needsCapitalGainsDetail: false,
    }
  }

  // "Other / Not sure": always allowed; show CA guidance summary
  let likely = ITR1
  if (hasBizOrProf) {
    likely = highIncomeBand || (hasCapGains && !simpleCapGainsAllowed) ? ITR3 : `${ITR4} or ${ITR3}`
  } else if (hasCapGains || highIncomeBand) {
    likely = hasCapGains && supports112AInSimpleForms && !highIncomeBand ? `${ITR1} (if 112A LTCG ≤ ₹1.25L & ≤ ₹50L income) or ${ITR2}` : ITR2
  }
  checks.push(`CA review will assign the exact ITR form (likely ${likely}) based on your selected sources (${sources.join(', ')}), income limits, and AIS/Form 26AS.`)

  return {
    eligible: true,
    code: null,
    error: null,
    recommendedFilingTypes: [],
    requiresAdditionalChecks: true,
    additionalChecks: checks,
    needsCapitalGainsDetail: false,
  }
}

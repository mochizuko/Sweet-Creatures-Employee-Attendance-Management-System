const { AppError } = require('../utils/http');

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Default government contribution settings. The live values come from the Maintenance page
// (table payroll_rate_set); these defaults are used to seed that table and as a fallback.
// Reference pages: sss.gov.ph/sss-contribution-table, philhealth.gov.ph/partners/employers,
// pagibigfund.gov.ph/employers.html, and BIR RR 11-2018 semi-monthly withholding.
// Tax brackets: a taxable income above `over` pays `base` plus `rate` of the excess over `over`.
const DEFAULT_RATES = {
  sss: { employeeRate: 0.05, minMonthlyCredit: 5000, maxMonthlyCredit: 35000, creditStep: 500 },
  philhealth: { totalRate: 0.05, minMonthlyBase: 10000, maxMonthlyBase: 100000 },
  pagibig: { lowSalaryCeiling: 1500, lowSalaryRate: 0.01, highSalaryRate: 0.02, maxMonthlyBase: 10000 },
  tax: {
    brackets: [
      { over: 10417, base: 0, rate: 0.15 },
      { over: 16667, base: 937.5, rate: 0.2 },
      { over: 33333, base: 4270.83, rate: 0.25 },
      { over: 83333, base: 16770.83, rate: 0.3 },
      { over: 333333, base: 91770.83, rate: 0.35 }
    ]
  }
};

function semiMonthlyWithholdingTax(taxableIncome, brackets = DEFAULT_RATES.tax.brackets) {
  const income = Math.max(0, Number(taxableIncome) || 0);
  for (let i = brackets.length - 1; i >= 0; i -= 1) {
    const b = brackets[i];
    if (income > b.over) return round2(b.base + (income - b.over) * b.rate);
  }
  return 0;
}

function calculateStatutoryDeductions({ monthlyReferenceSalary, taxableCompensation, hasWork }, rates = DEFAULT_RATES) {
  const { sss: SSS, philhealth: PHILHEALTH, pagibig: PAGIBIG, tax } = rates;
  const monthlySalary = Math.max(0, Number(monthlyReferenceSalary) || 0);
  const sssCredit = hasWork && monthlySalary > 0
    ? Math.min(SSS.maxMonthlyCredit, Math.max(
      SSS.minMonthlyCredit,
      Math.ceil(monthlySalary / SSS.creditStep) * SSS.creditStep
    ))
    : 0;
  const sss = round2(sssCredit * SSS.employeeRate / 2);

  const philHealthBase = hasWork
    ? Math.min(PHILHEALTH.maxMonthlyBase, Math.max(PHILHEALTH.minMonthlyBase, monthlySalary))
    : 0;
  const philHealth = round2(philHealthBase * PHILHEALTH.totalRate / 2 / 2);

  const pagIbigBase = hasWork ? Math.min(PAGIBIG.maxMonthlyBase, monthlySalary) : 0;
  const pagIbigRate = monthlySalary <= PAGIBIG.lowSalaryCeiling
    ? PAGIBIG.lowSalaryRate
    : PAGIBIG.highSalaryRate;
  const pagIbig = round2(pagIbigBase * pagIbigRate / 2);

  const taxableBase = Math.max(0,
    (Number(taxableCompensation) || 0) - sss - philHealth - pagIbig);
  return {
    sss,
    philHealth,
    pagIbig,
    withholdingTax: semiMonthlyWithholdingTax(taxableBase, tax.brackets)
  };
}

// Checks and cleans a rate set typed in on the Maintenance page. Throws AppError (400) when invalid.
function normalizeRates(input) {
  const bad = (msg) => { throw new AppError(msg, 400); };
  const num = (value, label, { min = 0, max = Infinity, pct = false } = {}) => {
    if (value === '' || value === null || value === undefined) bad(`${label} is required.`);
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > max) {
      bad(pct ? `${label} must be between 0% and 100%.` : `${label} must be a number from ${min} to ${max === Infinity ? 'any amount' : max}.`);
    }
    return n;
  };
  if (!input || typeof input !== 'object') bad('Rates are required.');
  const { sss, philhealth, pagibig, tax } = input;
  if (!sss || !philhealth || !pagibig || !tax) bad('SSS, PhilHealth, Pag-IBIG and tax settings are all required.');

  const out = {
    sss: {
      employeeRate: num(sss.employeeRate, 'SSS employee rate', { max: 1, pct: true }),
      minMonthlyCredit: num(sss.minMonthlyCredit, 'SSS minimum credit', { min: 1 }),
      maxMonthlyCredit: num(sss.maxMonthlyCredit, 'SSS maximum credit', { min: 1 }),
      creditStep: num(sss.creditStep, 'SSS credit step', { min: 1 })
    },
    philhealth: {
      totalRate: num(philhealth.totalRate, 'PhilHealth total rate', { max: 1, pct: true }),
      minMonthlyBase: num(philhealth.minMonthlyBase, 'PhilHealth minimum salary', { min: 1 }),
      maxMonthlyBase: num(philhealth.maxMonthlyBase, 'PhilHealth maximum salary', { min: 1 })
    },
    pagibig: {
      lowSalaryCeiling: num(pagibig.lowSalaryCeiling, 'Pag-IBIG low-salary ceiling'),
      lowSalaryRate: num(pagibig.lowSalaryRate, 'Pag-IBIG low-salary rate', { max: 1, pct: true }),
      highSalaryRate: num(pagibig.highSalaryRate, 'Pag-IBIG regular rate', { max: 1, pct: true }),
      maxMonthlyBase: num(pagibig.maxMonthlyBase, 'Pag-IBIG maximum fund salary', { min: 1 })
    },
    tax: { brackets: [] }
  };
  if (out.sss.minMonthlyCredit > out.sss.maxMonthlyCredit) bad('SSS minimum credit cannot be higher than the maximum.');
  if (out.philhealth.minMonthlyBase > out.philhealth.maxMonthlyBase) bad('PhilHealth minimum salary cannot be higher than the maximum.');

  if (!Array.isArray(tax.brackets) || tax.brackets.length < 1 || tax.brackets.length > 10) {
    bad('Add between 1 and 10 tax brackets.');
  }
  let previous = -1;
  tax.brackets.forEach((b, i) => {
    const label = `Tax bracket ${i + 1}`;
    const over = num(b && b.over, `${label} "over" amount`);
    const base = num(b && b.base, `${label} base tax`);
    const rate = num(b && b.rate, `${label} rate`, { max: 1, pct: true });
    if (over <= previous) bad('Tax brackets must go from the lowest "over" amount to the highest, with no repeats.');
    previous = over;
    out.tax.brackets.push({ over, base, rate });
  });
  return out;
}

module.exports = { DEFAULT_RATES, calculateStatutoryDeductions, semiMonthlyWithholdingTax, normalizeRates };

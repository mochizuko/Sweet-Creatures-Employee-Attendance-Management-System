const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Reference pages: sss.gov.ph/sss-contribution-table, philhealth.gov.ph/partners/employers,
// pagibigfund.gov.ph/employers.html, and BIR RR 11-2018 semi-monthly withholding.
const SSS = {
  employeeRate: 0.05,
  minMonthlyCredit: 5000,
  maxMonthlyCredit: 35000,
  creditStep: 500
};
const PHILHEALTH = {
  totalRate: 0.05,
  minMonthlyBase: 10000,
  maxMonthlyBase: 100000
};
const PAGIBIG = {
  lowSalaryCeiling: 1500,
  lowSalaryRate: 0.01,
  highSalaryRate: 0.02,
  maxMonthlyBase: 10000
};

function semiMonthlyWithholdingTax(taxableIncome) {
  const income = Math.max(0, Number(taxableIncome) || 0);
  if (income <= 10417) return 0;
  if (income <= 16667) return round2((income - 10417) * 0.15);
  if (income <= 33333) return round2(937.5 + (income - 16667) * 0.2);
  if (income <= 83333) return round2(4270.83 + (income - 33333) * 0.25);
  if (income <= 333333) return round2(16770.83 + (income - 83333) * 0.3);
  return round2(91770.83 + (income - 333333) * 0.35);
}

function calculateStatutoryDeductions({ monthlyReferenceSalary, taxableCompensation, hasWork }) {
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
    withholdingTax: semiMonthlyWithholdingTax(taxableBase)
  };
}

module.exports = { calculateStatutoryDeductions, semiMonthlyWithholdingTax };

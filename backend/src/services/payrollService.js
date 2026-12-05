const db = require('../config/db');
const policyService = require('./policyService');
const { calculateStatutoryDeductions, semiMonthlyWithholdingTax } = require('./statutoryPayroll');
const rateService = require('./rateService');

class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function computePay({ totalHours, overtimeHours, rate, otMultiplier = 1.25 }) {
  const regularHours = Math.max(0, totalHours - overtimeHours);
  return round2(regularHours * rate + overtimeHours * rate * otMultiplier);
}

/* ------------------------- Pay rate by date --------------------------- */

const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => (d instanceof Date
  ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  : String(d).slice(0, 10));

// Hourly rate changes per employee, oldest first. Empty if no change was ever recorded
// (or the database update has not been run), in which case the current rate applies to every day.
async function loadRateTimeline(conn) {
  const timeline = new Map();
  try {
    const [rows] = await conn.query(
      `SELECT user_id, effective_from, hourly_rate FROM employee_change_history
        WHERE hourly_rate IS NOT NULL ORDER BY user_id, effective_from, history_id`);
    for (const r of rows) {
      if (!timeline.has(r.user_id)) timeline.set(r.user_id, []);
      timeline.get(r.user_id).push({ from: ymd(r.effective_from), rate: Number(r.hourly_rate) });
    }
  } catch (err) {
    if (err.code !== 'ER_NO_SUCH_TABLE') throw err;
  }
  return timeline;
}

// The hourly rate that applied to this employee on a given day.
function rateOn(timeline, userId, date, fallback) {
  const list = timeline.get(userId);
  if (!list) return fallback;
  let rate = null;
  for (const h of list) {
    if (h.from <= date) rate = h.rate; else break;
  }
  return rate == null ? fallback : rate;
}

// Completed shifts to pay. A shift waiting on owner review is not paid yet. A rejected shift is not paid,
// except when only the overtime was rejected: the regular hours are still paid.
async function loadRecords(conn, start, end) {
  const base = `SELECT user_id, attendance_date, status, total_hours_worked, overtime_hours
                  FROM attendance_record
                 WHERE time_out IS NOT NULL AND attendance_date BETWEEN ? AND ?`;
  try {
    const [rows] = await conn.query(
      `${base} AND (review_status IN ('None', 'Approved')
                    OR (review_status = 'Rejected' AND ot_pending_hours > 0 AND flag_reason LIKE 'Overtime pending approval%'))`,
      [start, end]);
    return rows;
  } catch (err) {
    if (err.code !== 'ER_BAD_FIELD_ERROR') throw err;
    const [rows] = await conn.query(`${base} AND review_status IN ('None', 'Approved')`, [start, end]);
    return rows;
  }
}

/* ------------------------------ Cutoffs ------------------------------ */

async function createCutoff({ start_date, end_date }) {
  if (start_date > end_date) throw new AppError('start_date must be on or before end_date');

  const [overlap] = await db.query(
    `SELECT cutoff_id FROM payslip_cutoff
      WHERE start_date <= ? AND end_date >= ?`,
    [end_date, start_date]
  );
  if (overlap.length) throw new AppError('Cutoff overlaps an existing cutoff', 409);

  const [r] = await db.query(
    `INSERT INTO payslip_cutoff (start_date, end_date, status) VALUES (?, ?, 'Open')`,
    [start_date, end_date]
  );
  return { cutoff_id: r.insertId, start_date, end_date, status: 'Open' };
}

// Find the cutoff with exactly these dates, or create it.
async function ensureCutoff({ start_date, end_date }) {
  const [rows] = await db.query('SELECT * FROM payslip_cutoff WHERE start_date = ? AND end_date = ?', [start_date, end_date]);
  if (rows[0]) return rows[0];
  return createCutoff({ start_date, end_date });
}

async function listCutoffs() {
  const [rows] = await db.query(
    `SELECT * FROM payslip_cutoff ORDER BY start_date DESC`
  );
  return rows;
}

async function lineItemTotals(conn, payslipId) {
  const [[totals]] = await conn.query(
    `SELECT
       COALESCE(SUM(CASE WHEN item_type = 'earning' THEN amount ELSE 0 END), 0) AS gross,
       COALESCE(SUM(CASE WHEN item_type = 'deduction' THEN amount ELSE 0 END), 0) AS deductions,
       COALESCE(SUM(CASE WHEN category = 'Basic salary' THEN amount ELSE 0 END), 0) AS basic,
       COALESCE(SUM(CASE WHEN category = 'Overtime' THEN amount ELSE 0 END), 0) AS overtime,
       COALESCE(SUM(CASE WHEN category = 'Late/undertime' THEN amount ELSE 0 END), 0) AS late,
       COALESCE(SUM(CASE WHEN category = 'Cash advance' THEN amount ELSE 0 END), 0) AS cash_advance
       FROM payslip_line_item WHERE payslip_id = ?`,
    [payslipId]
  );
  return {
    gross: round2(Number(totals.gross)),
    deductions: round2(Number(totals.deductions)),
    basic: round2(Number(totals.basic)),
    overtime: round2(Number(totals.overtime)),
    late: round2(Number(totals.late)),
    cashAdvance: round2(Number(totals.cash_advance))
  };
}

async function saveGeneratedLineItems(conn, payslipId, components, advances) {
  await conn.query(
    "DELETE FROM payslip_line_item WHERE payslip_id = ? AND source_type IN ('payroll', 'cash_advance', 'recurring', 'statutory', 'tax')",
    [payslipId]
  );
  const add = async (type, category, description, amount, sourceType, sourceKey, sourceId = null) => {
    if (amount <= 0) return;
    await conn.query(
      `INSERT INTO payslip_line_item
         (payslip_id, item_type, category, description, amount, source_type, source_id, source_key, taxable)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [payslipId, type, category, description, round2(amount), sourceType, sourceId, sourceKey, type === 'earning']
    );
  };
  await add('earning', 'Basic salary', 'Basic salary', components.basic, 'payroll', 'payroll:basic');
  await add('earning', 'Overtime', 'Overtime pay', components.overtime, 'payroll', 'payroll:overtime');
  await add('deduction', 'Late/undertime', 'Late/undertime', components.late, 'payroll', 'payroll:late');
  await add('deduction', 'SSS', 'SSS employee contribution', components.statutory.sss, 'statutory', 'statutory:sss');
  await add('deduction', 'PhilHealth', 'PhilHealth employee contribution', components.statutory.philHealth, 'statutory', 'statutory:philhealth');
  await add('deduction', 'Pag-IBIG', 'Pag-IBIG employee contribution', components.statutory.pagIbig, 'statutory', 'statutory:pagibig');
  await add('deduction', 'Withholding tax', 'BIR withholding tax', components.statutory.withholdingTax, 'tax', 'tax:withholding');

  let remaining = components.cashAdvance;
  for (const advance of advances) {
    const amount = Math.min(remaining, Number(advance.amount) - Number(advance.repaid_amount || 0));
    if (amount > 0) {
      await add('deduction', 'Cash advance', advance.notes || 'Cash advance repayment',
        amount, 'cash_advance', `cash-advance:${advance.cash_advance_id}`, advance.cash_advance_id);
      remaining = round2(remaining - amount);
    }
  }
}

async function copyRecurringLineItems(conn, payslipId, items) {
  for (const item of items) {
    const originId = item.source_id || item.line_item_id;
    await conn.query(
      `INSERT INTO payslip_line_item
         (payslip_id, item_type, category, description, amount, source_type, source_id,
          source_key, is_recurring, taxable, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, 'recurring', ?, ?, 1, ?, ?)`,
      [payslipId, item.item_type, item.category, item.description, item.amount,
       originId, `recurring:${originId}`, item.taxable, item.created_by_user_id]
    );
  }
}
/* --------------------------- Generate drafts -------------------------- */

/**
 * Regenerate unfinalized payslips. Manual line items remain intact.
 */
async function generatePayslips(cutoffId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[cutoff]] = await conn.query(
      `SELECT * FROM payslip_cutoff WHERE cutoff_id = ? FOR UPDATE`,
      [cutoffId]
    );
    if (!cutoff) throw new AppError('Cutoff not found', 404);
    if (cutoff.status === 'Closed') throw new AppError('Cutoff is closed', 409);

    const [employees] = await conn.query(
      `SELECT user_id, hourly_rate FROM \`user\`
        WHERE account_role = 'Staff' AND account_status = 'Active'`
    );
    const records = await loadRecords(conn, cutoff.start_date, cutoff.end_date);
    const recsBy = new Map();
    for (const r of records) {
      if (!recsBy.has(r.user_id)) recsBy.set(r.user_id, []);
      recsBy.get(r.user_id).push(r);
    }

    const [existing] = await conn.query(
      `SELECT payslip_id, user_id, status FROM payslip WHERE cutoff_id = ? FOR UPDATE`,
      [cutoffId]
    );
    const byUser = new Map(existing.map((p) => [p.user_id, p]));

    const policy = await policyService.current(conn);
    // Government contribution settings in force on the cut-off end date (Maintenance page)
    const rateSet = await rateService.forDate(ymd(cutoff.end_date), conn);
    const timeline = await loadRateTimeline(conn);
    // Approved cash advances for this cutoff are deducted automatically (never more than the pay).
    const [advances] = await conn.query(
      `SELECT ca.cash_advance_id, ca.user_id, ca.amount, ca.repaid_amount, ca.notes
         FROM cash_advance ca
         JOIN payslip_cutoff assigned ON assigned.cutoff_id = ca.cutoff_id
        WHERE ca.status = 'Approved' AND ca.amount > ca.repaid_amount
          AND (ca.cutoff_id = ? OR (assigned.status = 'Closed' AND assigned.end_date < ?))
        ORDER BY ca.cash_advance_id`,
      [cutoffId, cutoff.start_date]);
    const advancesByUser = new Map();
    for (const advance of advances) {
      if (!advancesByUser.has(advance.user_id)) advancesByUser.set(advance.user_id, []);
      advancesByUser.get(advance.user_id).push(advance);
    }
    const [priorRecurring] = await conn.query(
      `SELECT li.*, p.user_id, p.cutoff_id
         FROM payslip_line_item li
         JOIN payslip p ON p.payslip_id = li.payslip_id
         JOIN payslip_cutoff pc ON pc.cutoff_id = p.cutoff_id
        WHERE li.is_recurring = 1 AND pc.status = 'Closed' AND pc.end_date < ?
        ORDER BY p.user_id, pc.end_date DESC, li.line_item_id`,
      [cutoff.start_date]
    );
    const recurringByUser = new Map();
    const latestCutoffByUser = new Map();
    for (const item of priorRecurring) {
      if (!latestCutoffByUser.has(item.user_id)) latestCutoffByUser.set(item.user_id, item.cutoff_id);
      if (latestCutoffByUser.get(item.user_id) !== item.cutoff_id) continue;
      if (!recurringByUser.has(item.user_id)) recurringByUser.set(item.user_id, []);
      recurringByUser.get(item.user_id).push(item);
    }

    let created = 0, updated = 0, skipped = 0;
    const missingRate = [];

    for (const e of employees) {
      const prev = byUser.get(e.user_id);
      if (prev && prev.status === 'Finalized') { skipped++; continue; }

      if (e.hourly_rate == null) missingRate.push(e.user_id);
      const rate = Number(e.hourly_rate || 0);
      const recs = recsBy.get(e.user_id) || [];
      const days = recs.length;

      let totalHours = 0, overtime = 0, shortMinutes = 0;
      let basicAcc = 0, otAcc = 0, lateAcc = 0;
      for (const r of recs) {
        const worked = Number(r.total_hours_worked);
        totalHours += worked;
        overtime += Number(r.overtime_hours);
        // Time not worked below the standard shift is unpaid. Arriving within the
        // grace period is not penalised unless the shortfall is bigger than the grace period.
        let shortfall = Math.max(0, Math.round(policy.standardShift * 60 - worked * 60));
        if (r.status === 'OnTime' && shortfall <= policy.graceMinutes) shortfall = 0;
        shortMinutes += shortfall;
        // Each day is paid at the rate that applied on that day.
        const dayRate = rateOn(timeline, e.user_id, ymd(r.attendance_date), rate);
        basicAcc += policy.standardShift * dayRate;
        otAcc += Number(r.overtime_hours) * dayRate * policy.otMultiplier;
        lateAcc += (shortfall / 60) * dayRate;
      }
      totalHours = round2(totalHours);
      overtime = round2(overtime);

      const basic = round2(basicAcc);
      const otPay = round2(otAcc);
      const lateDeduction = round2(lateAcc);
      const rateEnd = rateOn(timeline, e.user_id, ymd(cutoff.end_date), rate);
      const gross = Math.max(0, round2(basic + otPay));
      let manualEarnings = 0;
      if (prev) {
        const [[manual]] = await conn.query(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM payslip_line_item
            WHERE payslip_id = ? AND item_type = 'earning' AND source_type = 'manual' AND taxable = 1`,
          [prev.payslip_id]
        );
        manualEarnings = Number(manual.total);
      }
      const recurringEarnings = (recurringByUser.get(e.user_id) || [])
        .filter((item) => item.item_type === 'earning' && Boolean(item.taxable))
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const statutory = calculateStatutoryDeductions({
        monthlyReferenceSalary: rateEnd * policy.standardShift * 26,
        taxableCompensation: Math.max(0, basic + otPay + manualEarnings + recurringEarnings - lateDeduction),
        hasWork: days > 0
      }, rateSet.rates);
      let manualDeductions = 0;
      if (prev) {
        const [[manual]] = await conn.query(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM payslip_line_item
            WHERE payslip_id = ? AND item_type = 'deduction' AND source_type = 'manual'`,
          [prev.payslip_id]
        );
        manualDeductions = Number(manual.total);
      }
      const recurringDeductions = (recurringByUser.get(e.user_id) || [])
        .filter((item) => item.item_type === 'deduction')
        .reduce((sum, item) => sum + Number(item.amount), 0);
      const approvedAdvances = advancesByUser.get(e.user_id) || [];
      const advanceTotal = approvedAdvances.reduce((sum, item) =>
        sum + Math.max(0, Number(item.amount) - Number(item.repaid_amount || 0)), 0);
      const statutoryTotal = statutory.sss + statutory.philHealth + statutory.pagIbig + statutory.withholdingTax;
      const availableForAdvance = Math.max(0,
        gross - lateDeduction - statutoryTotal - manualDeductions - recurringDeductions);
      const deduction = round2(Math.min(advanceTotal, availableForAdvance));

      let payslipId;
      if (prev) {
        await conn.query(
          `UPDATE payslip
              SET days_worked = ?, total_hours_worked = ?, overtime_hours = ?, undertime_hours = ?,
                  hourly_rate = ?, basic_pay = ?, overtime_pay = ?, late_undertime_minutes = ?,
                  late_undertime_deduction = ?, gross_pay = ?, cash_advance_deduction = ?, net_pay = ?,
                  status = 'Generated'
            WHERE payslip_id = ?`,
          [days, totalHours, overtime, round2(shortMinutes / 60), rateEnd, basic, otPay, shortMinutes,
           lateDeduction, gross, deduction, round2(gross - lateDeduction - deduction), prev.payslip_id]
        );
        payslipId = prev.payslip_id;
        updated++;
      } else {
        const [createdPayslip] = await conn.query(
          `INSERT INTO payslip
             (user_id, cutoff_id, days_worked, total_hours_worked, overtime_hours, undertime_hours,
              hourly_rate, basic_pay, overtime_pay, late_undertime_minutes, late_undertime_deduction,
              gross_pay, cash_advance_deduction, net_pay, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Generated')`,
          [e.user_id, cutoffId, days, totalHours, overtime, round2(shortMinutes / 60), rateEnd, basic, otPay,
           shortMinutes, lateDeduction, gross, deduction, round2(gross - lateDeduction - deduction)]
        );
        payslipId = createdPayslip.insertId;
        created++;
      }

      await saveGeneratedLineItems(conn, payslipId,
        { basic, overtime: otPay, late: lateDeduction, cashAdvance: deduction, statutory },
        approvedAdvances);
      await copyRecurringLineItems(conn, payslipId, recurringByUser.get(e.user_id) || []);
      const totals = await lineItemTotals(conn, payslipId);
      await conn.query(
        `UPDATE payslip SET basic_pay = ?, overtime_pay = ?, late_undertime_deduction = ?,
           gross_pay = ?, cash_advance_deduction = ?, net_pay = ?
         WHERE payslip_id = ?`,
        [totals.basic, totals.overtime, totals.late, totals.gross, totals.cashAdvance,
         round2(totals.gross - totals.deductions), payslipId]
      );
    }

    await conn.commit();
    return { cutoff_id: cutoffId, created, updated, skipped_finalized: skipped, missing_hourly_rate: missingRate };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* ------------------------------ Review/edit --------------------------- */

async function listPayslipsForCutoff(cutoffId) {
  const [rows] = await db.query(
    `SELECT p.*, u.first_name, u.middle_name, u.last_name, u.job_position, u.department
       FROM payslip p JOIN \`user\` u ON u.user_id = p.user_id
      WHERE p.cutoff_id = ?
      ORDER BY u.last_name, u.first_name`,
    [cutoffId]
  );
  const ids = rows.map((row) => row.payslip_id);
  const items = ids.length
    ? (await db.query(
      `SELECT line_item_id, payslip_id, item_type, category, description, amount,
              source_type, is_recurring, taxable
         FROM payslip_line_item WHERE payslip_id IN (?) ORDER BY line_item_id`,
      [ids]
    ))[0]
    : [];
  const itemsByPayslip = new Map();
  for (const item of items) {
    if (!itemsByPayslip.has(item.payslip_id)) itemsByPayslip.set(item.payslip_id, []);
    itemsByPayslip.get(item.payslip_id).push({
      line_item_id: item.line_item_id, item_type: item.item_type, category: item.category,
      description: item.description, amount: Number(item.amount), source_type: item.source_type,
      is_recurring: Boolean(item.is_recurring), taxable: Boolean(item.taxable)
    });
  }
  const policy = await policyService.current();
  const num = (v) => Number(v);
  return rows.map((p) => ({
    payslip_id: p.payslip_id, user_id: p.user_id, cutoff_id: p.cutoff_id, status: p.status,
    name: [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' '),
    department: p.department || '', job_position: p.job_position || '',
    days_worked: p.days_worked, total_hours_worked: num(p.total_hours_worked),
    hourly_rate: num(p.hourly_rate), basic_pay: num(p.basic_pay),
    overtime_hours: num(p.overtime_hours), overtime_pay: num(p.overtime_pay),
    late_undertime_minutes: p.late_undertime_minutes, late_undertime_deduction: num(p.late_undertime_deduction),
    gross_pay: num(p.gross_pay), cash_advance_deduction: num(p.cash_advance_deduction), net_pay: num(p.net_pay),
    line_items: itemsByPayslip.get(p.payslip_id) || [],
    ot_multiplier: policy.otMultiplier, standard_shift: policy.standardShift,
  }));
}

async function updateDraft(payslipId, { cash_advance_deduction }) {
  const deduction = Number(cash_advance_deduction);
  if (!Number.isFinite(deduction) || deduction < 0) {
    throw new AppError('cash_advance_deduction must be a number >= 0');
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[p]] = await conn.query(
      `SELECT * FROM payslip WHERE payslip_id = ? FOR UPDATE`,
      [payslipId]
    );
    if (!p) throw new AppError('Payslip not found', 404);
    if (!['Draft', 'Generated'].includes(p.status)) throw new AppError('Only unfinalized payslips can be edited', 409);
    if (deduction > Number(p.gross_pay)) {
      throw new AppError('Deduction cannot exceed gross pay');
    }

    const net = round2(Number(p.gross_pay) - deduction);
    await conn.query(
      `UPDATE payslip SET cash_advance_deduction = ?, net_pay = ? WHERE payslip_id = ?`,
      [round2(deduction), net, payslipId]
    );
    await conn.commit();
    return { ...p, cash_advance_deduction: round2(deduction), net_pay: net };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function recalculatePayslip(conn, payslipId, allowNegative = false) {
  const totals = await lineItemTotals(conn, payslipId);
  const net = round2(totals.gross - totals.deductions);
  if (net < 0 && !allowNegative) throw new AppError('Total deductions cannot exceed gross pay and earnings.');
  await conn.query(
    `UPDATE payslip SET basic_pay = ?, overtime_pay = ?, late_undertime_deduction = ?,
       gross_pay = ?, cash_advance_deduction = ?, net_pay = ?
     WHERE payslip_id = ?`,
    [totals.basic, totals.overtime, totals.late, totals.gross, totals.cashAdvance, net, payslipId]
  );
  return { ...totals, net };
}

async function refreshWithholdingTax(conn, payslipId) {
  const [rows] = await conn.query(
    `SELECT item_type, category, amount, taxable FROM payslip_line_item
      WHERE payslip_id = ? AND
        ((item_type = 'earning' AND taxable = 1)
         OR category IN ('Late/undertime', 'SSS', 'PhilHealth', 'Pag-IBIG'))`,
    [payslipId]
  );
  const total = (category) => rows
    .filter((item) => item.category === category)
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const taxableEarnings = rows
    .filter((item) => item.item_type === 'earning' && Number(item.taxable))
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const taxableBase = Math.max(0, taxableEarnings - total('Late/undertime') - total('SSS')
    - total('PhilHealth') - total('Pag-IBIG'));
  const [[cutoffRow]] = await conn.query(
    `SELECT pc.end_date FROM payslip p JOIN payslip_cutoff pc ON pc.cutoff_id = p.cutoff_id
      WHERE p.payslip_id = ?`,
    [payslipId]
  );
  const rateSet = await rateService.forDate(cutoffRow ? ymd(cutoffRow.end_date) : null, conn);
  const tax = semiMonthlyWithholdingTax(taxableBase, rateSet.rates.tax.brackets);
  await conn.query(
    "DELETE FROM payslip_line_item WHERE payslip_id = ? AND source_type = 'tax'",
    [payslipId]
  );
  if (tax > 0) {
    await conn.query(
      `INSERT INTO payslip_line_item
         (payslip_id, item_type, category, description, amount, source_type, source_key, taxable)
       VALUES (?, 'deduction', 'Withholding tax', 'BIR withholding tax', ?, 'tax', 'tax:withholding', 0)`,
      [payslipId, tax]
    );
  }
}

async function addLineItem(payslipId, createdBy, input = {}) {
  const itemType = input.item_type;
  const description = String(input.description || '').trim();
  const amount = Number(input.amount);
  if (!['earning', 'deduction'].includes(itemType)) throw new AppError('item_type must be earning or deduction.');
  if (!description || description.length > 255) throw new AppError('A description of up to 255 characters is required.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) throw new AppError('amount must be greater than zero.');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[payslip]] = await conn.query('SELECT * FROM payslip WHERE payslip_id = ? FOR UPDATE', [payslipId]);
    if (!payslip) throw new AppError('Payslip not found', 404);
    if (!['Draft', 'Generated'].includes(payslip.status)) throw new AppError('Finalized payslips cannot be edited.', 409);
    const [[cutoff]] = await conn.query('SELECT status FROM payslip_cutoff WHERE cutoff_id = ? FOR UPDATE', [payslip.cutoff_id]);
    if (!cutoff || cutoff.status === 'Closed') throw new AppError('The payroll cutoff is closed.', 409);
    const recurring = input.is_recurring === true;
    await conn.query(
      `INSERT INTO payslip_line_item
         (payslip_id, item_type, category, description, amount, source_type, is_recurring, taxable, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
      [payslipId, itemType, itemType === 'earning' ? 'Additional earning' : 'Other deduction',
       description, round2(amount), recurring ? 1 : 0, input.taxable === false ? 0 : 1, createdBy]
    );
    await refreshWithholdingTax(conn, payslipId);
    // An extra earning may be saved even while net pay is still negative (it is the way to fix a
    // negative payslip). Finalize stays blocked until net pay is zero or more. A deduction that
    // would push net pay below zero is still refused.
    const totals = await recalculatePayslip(conn, payslipId, itemType === 'earning');
    await conn.query("UPDATE payslip SET status = 'Generated' WHERE payslip_id = ?", [payslipId]);
    await conn.commit();
    return { payslip_id: payslipId, ...totals };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function removeLineItem(payslipId, lineItemId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[payslip]] = await conn.query('SELECT * FROM payslip WHERE payslip_id = ? FOR UPDATE', [payslipId]);
    if (!payslip) throw new AppError('Payslip not found', 404);
    if (!['Draft', 'Generated'].includes(payslip.status)) throw new AppError('Finalized payslips cannot be edited.', 409);
    const [[cutoff]] = await conn.query('SELECT status FROM payslip_cutoff WHERE cutoff_id = ? FOR UPDATE', [payslip.cutoff_id]);
    if (!cutoff || cutoff.status === 'Closed') throw new AppError('The payroll cutoff is closed.', 409);
    const [result] = await conn.query(
      `DELETE FROM payslip_line_item
        WHERE line_item_id = ? AND payslip_id = ? AND source_type IN ('manual', 'recurring')`,
      [lineItemId, payslipId]
    );
    if (!result.affectedRows) throw new AppError('Only manual or recurring line items can be removed.', 409);
    await refreshWithholdingTax(conn, payslipId);
    const totals = await recalculatePayslip(conn, payslipId, true);
    await conn.commit();
    return { payslip_id: payslipId, ...totals };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* ------------------------------ Finalize ------------------------------ */

async function finalizeCutoff(cutoffId, adminUserId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [[cutoff]] = await conn.query(
      `SELECT * FROM payslip_cutoff WHERE cutoff_id = ? FOR UPDATE`,
      [cutoffId]
    );
    if (!cutoff) throw new AppError('Cutoff not found', 404);
    if (cutoff.status === 'Closed') throw new AppError('Cutoff is already closed', 409);

    const [[{ unresolved }]] = await conn.query(
      `SELECT COUNT(*) AS unresolved FROM attendance_record
        WHERE attendance_date BETWEEN ? AND ? AND review_status = 'Pending'`,
      [cutoff.start_date, cutoff.end_date]
    );
    if (Number(unresolved) > 0) throw new AppError('Resolve flagged attendance before finalizing payroll.', 409);
    const [[{ missingPayslips }]] = await conn.query(
      `SELECT COUNT(*) AS missingPayslips
         FROM \`user\` u
         LEFT JOIN payslip p ON p.user_id = u.user_id AND p.cutoff_id = ?
        WHERE u.account_role = 'Staff' AND u.account_status = 'Active'
          AND p.payslip_id IS NULL`,
      [cutoffId]
    );
    if (Number(missingPayslips) > 0) {
      throw new AppError('Generate payslips for every active employee before finalizing.', 409);
    }
    const [[{ invalidPayslips }]] = await conn.query(
      `SELECT COUNT(*) AS invalidPayslips FROM payslip
        WHERE cutoff_id = ? AND (status = 'Draft' OR net_pay < 0)`,
      [cutoffId]
    );
    if (Number(invalidPayslips) > 0) throw new AppError('Generate every payslip and resolve negative net pay before finalizing.', 409);

    const [res] = await conn.query(
      `UPDATE payslip
          SET status = 'Finalized', finalized_by_user_id = ?
        WHERE cutoff_id = ? AND status IN ('Draft', 'Generated')`,
      [adminUserId, cutoffId]
    );
    if (!res.affectedRows) throw new AppError('No draft payslips to finalize. Generate first.', 409);

    const [advancePayments] = await conn.query(
      `SELECT li.source_id, SUM(li.amount) AS amount_paid
         FROM payslip_line_item li JOIN payslip p ON p.payslip_id = li.payslip_id
        WHERE p.cutoff_id = ? AND li.source_type = 'cash_advance'
        GROUP BY li.source_id`,
      [cutoffId]
    );
    for (const payment of advancePayments) {
      await conn.query(
        `UPDATE cash_advance SET repaid_amount = LEAST(amount, repaid_amount + ?)
          WHERE cash_advance_id = ? AND status = 'Approved'`,
        [Number(payment.amount_paid), payment.source_id]
      );
      await conn.query(
        `UPDATE cash_advance SET status = IF(repaid_amount >= amount, 'Deducted', 'Approved')
          WHERE cash_advance_id = ? AND status = 'Approved'`,
        [payment.source_id]
      );
    }
    await conn.query(
      `UPDATE payslip_cutoff SET status = 'Closed' WHERE cutoff_id = ?`,
      [cutoffId]
    );
    await conn.commit();
    return { cutoff_id: cutoffId, finalized: res.affectedRows, status: 'Closed' };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/* ------------------------------ Employee view ------------------------- */

async function listOwnPayslips(userId) {
  const [rows] = await db.query(
    `SELECT p.*, c.start_date, c.end_date
       FROM payslip p JOIN payslip_cutoff c ON c.cutoff_id = p.cutoff_id
      WHERE p.user_id = ? AND p.status = 'Finalized'
      ORDER BY c.start_date DESC`,
    [userId]
  );
  const ids = rows.map((row) => row.payslip_id);
  if (!ids.length) return [];
  const [items] = await db.query(
    `SELECT line_item_id, payslip_id, item_type, category, description, amount, is_recurring
       FROM payslip_line_item WHERE payslip_id IN (?) ORDER BY line_item_id`,
    [ids]
  );
  const itemsByPayslip = new Map();
  for (const item of items) {
    if (!itemsByPayslip.has(item.payslip_id)) itemsByPayslip.set(item.payslip_id, []);
    itemsByPayslip.get(item.payslip_id).push({
      line_item_id: item.line_item_id, item_type: item.item_type, category: item.category,
      description: item.description, amount: Number(item.amount), is_recurring: Boolean(item.is_recurring)
    });
  }
  return rows.map((row) => {
    const lineItems = itemsByPayslip.get(row.payslip_id) || [];
    return {
      ...row,
      line_items: lineItems,
      gross_pay: Number(row.gross_pay),
      total_deductions: round2(lineItems.filter((item) => item.item_type === 'deduction')
        .reduce((sum, item) => sum + item.amount, 0))
    };
  });
}

async function getPayslip(payslipId, requester) {
  const [[p]] = await db.query(
    `SELECT p.*, c.start_date, c.end_date
       FROM payslip p JOIN payslip_cutoff c ON c.cutoff_id = p.cutoff_id
      WHERE p.payslip_id = ?`,
    [payslipId]
  );
  // Same 404 for "missing" and "not yours/not finalized" to avoid leaking IDs.
  if (!p) throw new AppError('Payslip not found', 404);
  if (requester.role !== 'Admin' && (p.user_id !== requester.user_id || p.status !== 'Finalized')) {
    throw new AppError('Payslip not found', 404);
  }
  return p;
}

module.exports = {
  createCutoff, ensureCutoff, listCutoffs, generatePayslips, listPayslipsForCutoff,
  updateDraft, addLineItem, removeLineItem, finalizeCutoff, listOwnPayslips, getPayslip, AppError,
};
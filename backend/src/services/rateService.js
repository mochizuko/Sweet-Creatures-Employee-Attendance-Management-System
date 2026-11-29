// Versioned government contribution settings (SSS, PhilHealth, Pag-IBIG, withholding tax).
// Every save adds a new version with an effective date, so a payroll cut-off always uses the
// version that was in force on its end date and older payslips keep the values they were computed with.
const db = require('../config/db');
const { AppError } = require('../utils/http');
const { manilaParts } = require('../utils/time');
const { DEFAULT_RATES, normalizeRates } = require('./statutoryPayroll');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ymd = (value) => (value ? String(value).slice(0, 10) : null);
const isMissingTable = (err) => err && err.code === 'ER_NO_SUCH_TABLE';

function shape(row) {
  let config = row.config;
  if (typeof config === 'string') {
    try { config = JSON.parse(config); } catch { config = null; }
  }
  let rates;
  try { rates = config ? normalizeRates(config) : DEFAULT_RATES; } catch { rates = DEFAULT_RATES; }
  return {
    id: row.rate_id,
    effectiveFrom: ymd(row.effective_from),
    rates,
    notes: row.notes || '',
    savedBy: row.saved_by || null,
    createdAt: row.created_at || null
  };
}

async function list() {
  let rows;
  try {
    [rows] = await db.query(
      `SELECT r.*, u.username AS saved_by
         FROM payroll_rate_set r
         LEFT JOIN \`user\` u ON u.user_id = r.created_by_user_id
        ORDER BY r.effective_from DESC, r.rate_id DESC`
    );
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
  const today = manilaParts().date;
  let currentFound = false;
  return rows.map((row) => {
    const item = shape(row);
    if (item.effectiveFrom > today) return { ...item, status: 'Upcoming' };
    if (!currentFound) { currentFound = true; return { ...item, status: 'Current' }; }
    return { ...item, status: 'Replaced' };
  });
}

// The settings in force on a date (YYYY-MM-DD). Falls back to the earliest saved version, then to the defaults.
async function forDate(date, conn = db) {
  const day = DATE_RE.test(String(date || '')) ? String(date) : manilaParts().date;
  try {
    let [rows] = await conn.query(
      'SELECT * FROM payroll_rate_set WHERE effective_from <= ? ORDER BY effective_from DESC, rate_id DESC LIMIT 1',
      [day]
    );
    if (!rows[0]) {
      [rows] = await conn.query('SELECT * FROM payroll_rate_set ORDER BY effective_from ASC, rate_id ASC LIMIT 1');
    }
    return rows[0] ? shape(rows[0]) : { id: null, effectiveFrom: null, rates: DEFAULT_RATES };
  } catch (err) {
    if (isMissingTable(err)) return { id: null, effectiveFrom: null, rates: DEFAULT_RATES };
    throw err;
  }
}

async function save(input, userId) {
  const effectiveFrom = String(input && input.effectiveFrom || '');
  if (!DATE_RE.test(effectiveFrom)) throw new AppError('Choose the date these rates start.');
  const rates = normalizeRates(input.rates);
  const notes = String(input.notes || '').trim().slice(0, 255);
  await db.query(
    'INSERT INTO payroll_rate_set (effective_from, config, notes, created_by_user_id) VALUES (?, ?, ?, ?)',
    [effectiveFrom, JSON.stringify(rates), notes || null, userId]
  );
  return list();
}

module.exports = { list, forDate, save, DEFAULT_RATES };

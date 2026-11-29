// Job positions. The Maintenance page edits the job_position table; the old fixed list is only a
// fallback for the short time between a deploy and running the migration.
const db = require('../config/db');
const { AppError } = require('../utils/http');

const DEFAULT_POSITIONS = ['Administrator', 'Barista', 'Cashier', 'Kitchen Staff', 'Shift Supervisor', 'Manager'];
const isMissingTable = (err) => err && err.code === 'ER_NO_SUCH_TABLE';

async function legacyList() {
  const [rows] = await db.query(
    "SELECT DISTINCT job_position FROM `user` WHERE job_position IS NOT NULL AND TRIM(job_position) <> '' ORDER BY job_position"
  );
  const positions = new Map(DEFAULT_POSITIONS.map((position) => [position.toLowerCase(), position]));
  for (const row of rows) {
    const position = String(row.job_position).trim();
    if (position) positions.set(position.toLowerCase(), position);
  }
  return [...positions.values()].sort((a, b) => a.localeCompare(b));
}

// Active positions, used by every dropdown.
async function list() {
  try {
    const [rows] = await db.query('SELECT name FROM job_position WHERE is_active = 1 ORDER BY name');
    return rows.map((row) => row.name);
  } catch (err) {
    if (isMissingTable(err)) return legacyList();
    throw err;
  }
}

async function isAllowed(position) {
  if (typeof position !== 'string' || !position.trim()) return false;
  const allowed = await list();
  return allowed.some((item) => item.toLowerCase() === position.trim().toLowerCase());
}

// Everything, for the Maintenance page (with how many staff hold each position).
async function listAll() {
  const [rows] = await db.query(
    `SELECT p.position_id, p.name, p.is_active,
            (SELECT COUNT(*) FROM \`user\` u
              WHERE u.job_position = p.name AND u.account_status <> 'Inactive') AS staff_count
       FROM job_position p ORDER BY p.name`
  );
  return rows.map((row) => ({
    id: row.position_id, name: row.name, isActive: Boolean(row.is_active), staffCount: Number(row.staff_count)
  }));
}

function cleanName(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 100) throw new AppError('Position name must be 2 to 100 characters.');
  return name;
}

async function add(value) {
  const name = cleanName(value);
  try {
    await db.query('INSERT INTO job_position (name) VALUES (?)', [name]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError('That position already exists.', 409);
    throw err;
  }
  return listAll();
}

async function setActive(id, isActive) {
  const [result] = await db.query('UPDATE job_position SET is_active = ? WHERE position_id = ?', [isActive ? 1 : 0, id]);
  if (!result.affectedRows) throw new AppError('Position not found.', 404);
  return listAll();
}

module.exports = { list, isAllowed, listAll, add, setActive };

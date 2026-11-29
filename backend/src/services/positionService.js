const db = require('../config/db');

const DEFAULT_POSITIONS = ['Administrator', 'Barista', 'Cashier', 'Kitchen Staff', 'Shift Supervisor', 'Manager'];

async function list() {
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

async function isAllowed(position) {
  if (typeof position !== 'string' || !position.trim()) return false;
  const allowed = await list();
  return allowed.some((item) => item.toLowerCase() === position.trim().toLowerCase());
}

module.exports = { list, isAllowed };

// Departments. Same idea as positions: the Maintenance page edits the department table.
const db = require('../config/db');
const { AppError } = require('../utils/http');

const isMissingTable = (err) => err && err.code === 'ER_NO_SUCH_TABLE';

async function list() {
  try {
    const [rows] = await db.query('SELECT name FROM department WHERE is_active = 1 ORDER BY name');
    return rows.map((row) => row.name);
  } catch (err) {
    if (isMissingTable(err)) return [];
    throw err;
  }
}

// An empty department is fine. A named one must be an active department (before the migration, anything goes).
async function isAllowed(name) {
  const value = String(name || '').trim();
  if (!value) return true;
  try {
    const [rows] = await db.query('SELECT 1 FROM department WHERE name = ? AND is_active = 1 LIMIT 1', [value]);
    return rows.length > 0;
  } catch (err) {
    if (isMissingTable(err)) return true;
    throw err;
  }
}

async function listAll() {
  const [rows] = await db.query(
    `SELECT d.department_id, d.name, d.is_active,
            (SELECT COUNT(*) FROM \`user\` u
              WHERE u.department = d.name AND u.account_status <> 'Inactive') AS staff_count
       FROM department d ORDER BY d.name`
  );
  return rows.map((row) => ({
    id: row.department_id, name: row.name, isActive: Boolean(row.is_active), staffCount: Number(row.staff_count)
  }));
}

async function add(value) {
  const name = String(value || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 100) throw new AppError('Department name must be 2 to 100 characters.');
  try {
    await db.query('INSERT INTO department (name) VALUES (?)', [name]);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new AppError('That department already exists.', 409);
    throw err;
  }
  return listAll();
}

async function setActive(id, isActive) {
  const [result] = await db.query('UPDATE department SET is_active = ? WHERE department_id = ?', [isActive ? 1 : 0, id]);
  if (!result.affectedRows) throw new AppError('Department not found.', 404);
  return listAll();
}

module.exports = { list, isAllowed, listAll, add, setActive };

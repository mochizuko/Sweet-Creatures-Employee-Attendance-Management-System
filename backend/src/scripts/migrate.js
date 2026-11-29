// Idempotent schema upgrade. Safe to run many times:  node src/scripts/migrate.js
const db = require('../config/db');
const { DEFAULT_RATES } = require('../services/statutoryPayroll');

async function hasColumn(table, col) {
  const [r] = await db.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
    [table, col]
  );
  return r.length > 0;
}
async function addColumn(table, col, ddl) {
  if (await hasColumn(table, col)) return;
  await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${ddl}`);
  console.log(`added ${table}.${col}`);
}

async function main() {
  // Staff can be deactivated (the admin page already offers this)
  await db.query("ALTER TABLE `user` MODIFY `account_status` ENUM('Active','Locked','Inactive') NOT NULL DEFAULT 'Active'");
  await addColumn('user', 'department', 'VARCHAR(100) NULL');

  // Attendance: punctuality stays in `status`; review of flagged records gets its own columns
  await addColumn('attendance_record', 'review_status', "ENUM('None','Pending','Approved','Rejected') NOT NULL DEFAULT 'None'");
  await addColumn('attendance_record', 'flag_reason', 'VARCHAR(150) NULL');
  await addColumn('attendance_record', 'review_notes', 'VARCHAR(255) NULL');
  await addColumn('attendance_record', 'reviewed_at', 'DATETIME NULL');

  // Photos are stored in the database (compressed JPEG data URL)
  await db.query('ALTER TABLE `attendance_photo` MODIFY `photo_url` VARCHAR(255) NULL');
  await addColumn('attendance_photo', 'photo_data', 'MEDIUMTEXT NULL');

  // One row per submitted action; makes offline re-sync safe (no duplicates)
  await db.query(`CREATE TABLE IF NOT EXISTS attendance_event (
    client_id VARCHAR(64) NOT NULL PRIMARY KEY,
    record_id INT NOT NULL,
    action VARCHAR(20) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_attendance_event_record (record_id),
    CONSTRAINT fk_attendance_event_record FOREIGN KEY (record_id) REFERENCES attendance_record (record_id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Policy: the staff app needs shift start, standard shift and overtime multiplier
  await addColumn('attendance_policy', 'shift_start', "TIME NOT NULL DEFAULT '08:00:00'");
  await addColumn('attendance_policy', 'standard_shift_hours', "DECIMAL(4,2) NOT NULL DEFAULT 8.00");
  await addColumn('attendance_policy', 'ot_multiplier', "DECIMAL(4,2) NOT NULL DEFAULT 1.25");

  // SOPs can be draft or published
  await addColumn('sop_document', 'status', "VARCHAR(20) NOT NULL DEFAULT 'published'");

  // Cash advances: admin approves before payroll deducts them
  await db.query("ALTER TABLE `cash_advance` MODIFY `status` ENUM('Pending','Approved','Deducted','Rejected') NOT NULL DEFAULT 'Pending'");
  await addColumn('cash_advance', 'notes', 'VARCHAR(255) NULL');
  await addColumn('cash_advance', 'repaid_amount', "DECIMAL(10,2) NOT NULL DEFAULT 0.00");

  // Payslip breakdown (basic pay, overtime pay and late/undertime deduction)
  await addColumn('payslip', 'basic_pay', 'DECIMAL(10,2) NOT NULL DEFAULT 0.00');
  await addColumn('payslip', 'overtime_pay', 'DECIMAL(10,2) NOT NULL DEFAULT 0.00');
  await addColumn('payslip', 'late_undertime_minutes', 'INT NOT NULL DEFAULT 0');
  await addColumn('payslip', 'late_undertime_deduction', 'DECIMAL(10,2) NOT NULL DEFAULT 0.00');
  await db.query("ALTER TABLE `payslip` MODIFY `status` ENUM('Draft','Generated','Finalized') NOT NULL DEFAULT 'Draft'");
  await db.query(`CREATE TABLE IF NOT EXISTS payslip_line_item (
    line_item_id INT AUTO_INCREMENT PRIMARY KEY,
    payslip_id INT NOT NULL,
    item_type ENUM('earning','deduction') NOT NULL,
    category VARCHAR(60) NOT NULL,
    description VARCHAR(255) NOT NULL DEFAULT '',
    amount DECIMAL(10,2) NOT NULL,
    source_type VARCHAR(24) NOT NULL DEFAULT 'manual',
    source_id INT NULL,
    source_key VARCHAR(120) NULL,
    is_recurring TINYINT(1) NOT NULL DEFAULT 0,
    taxable TINYINT(1) NOT NULL DEFAULT 1,
    created_by_user_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_payslip_line_source (payslip_id, source_key),
    KEY ix_payslip_line_source (source_type, source_id),
    CONSTRAINT fk_payslip_line_item_payslip FOREIGN KEY (payslip_id) REFERENCES payslip (payslip_id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Time-in schedule: opening time and regular time-out by date range (no end date = until changed)
  await db.query(`CREATE TABLE IF NOT EXISTS attendance_schedule (
    schedule_id INT AUTO_INCREMENT PRIMARY KEY,
    effective_from DATE NOT NULL,
    effective_to DATE NULL,
    time_in_opens TIME NOT NULL,
    regular_time_out TIME NULL,
    ot_grace_minutes INT NOT NULL DEFAULT 15,
    created_by_user_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_attendance_schedule_from (effective_from)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Overtime past the regular time-out waits for owner approval before it is paid
  await addColumn('attendance_record', 'ot_pending_hours', 'DECIMAL(5,2) NOT NULL DEFAULT 0.00');
  await addColumn('attendance_record', 'ot_approved_hours', 'DECIMAL(5,2) NOT NULL DEFAULT 0.00');

  // Promotions and pay changes, with the date each change starts
  await db.query(`CREATE TABLE IF NOT EXISTS employee_change_history (
    history_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    effective_from DATE NOT NULL,
    job_position VARCHAR(100) NULL,
    hourly_rate DECIMAL(10,2) NULL,
    account_role VARCHAR(10) NULL,
    reason VARCHAR(255) NULL,
    changed_by_user_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_employee_change_user_date (user_id, effective_from)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // Maintenance page: positions, departments and versioned government contribution rates
  await db.query(`CREATE TABLE IF NOT EXISTS job_position (
    position_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_job_position_name (name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await db.query(`CREATE TABLE IF NOT EXISTS department (
    department_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_department_name (name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await db.query(`CREATE TABLE IF NOT EXISTS payroll_rate_set (
    rate_id INT AUTO_INCREMENT PRIMARY KEY,
    effective_from DATE NOT NULL,
    config TEXT NOT NULL,
    notes VARCHAR(255) NULL,
    created_by_user_id INT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY ix_payroll_rate_set_from (effective_from)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Seed once: the old fixed positions, every position and department already used by staff, and today's default rates.
  const defaultPositions = ['Administrator', 'Barista', 'Cashier', 'Kitchen Staff', 'Shift Supervisor', 'Manager'];
  for (const name of defaultPositions) {
    await db.query('INSERT IGNORE INTO job_position (name) VALUES (?)', [name]);
  }
  await db.query(
    "INSERT IGNORE INTO job_position (name) SELECT DISTINCT TRIM(job_position) FROM `user` WHERE job_position IS NOT NULL AND TRIM(job_position) <> ''");
  await db.query(
    "INSERT IGNORE INTO department (name) SELECT DISTINCT TRIM(department) FROM `user` WHERE department IS NOT NULL AND TRIM(department) <> ''");
  const [[rateCount]] = await db.query('SELECT COUNT(*) AS n FROM payroll_rate_set');
  if (!rateCount.n) {
    await db.query(
      'INSERT INTO payroll_rate_set (effective_from, config, notes) VALUES (?, ?, ?)',
      ['2025-01-01', JSON.stringify(DEFAULT_RATES), 'Initial rates (SSS 5% employee share, PhilHealth 5% total, Pag-IBIG 2%, TRAIN tax table)']
    );
    console.log('seeded payroll_rate_set');
  }

  console.log('Migration complete.');
  process.exit(0);
}

main().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });

/* Sweet Creatures admin app: every table loads from the backend API (RDS on AWS). */
const LOCAL_API_PORT = '5000';
const isLocalPreview = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  && window.location.port !== LOCAL_API_PORT;
const API_BASE_URL = isLocalPreview
  ? `http://${window.location.hostname}:${LOCAL_API_PORT}/api`
  : '/api';
const TOKEN_KEY = 'sweet-creatures-session-token';
const STAFF_SESSION_KEY = 'sc_staff_session';
const STAFF_HOME = 'staff-index.html';
window.SCTextCase.observe(document.body, '.staff-table td:nth-child(2), .staff-table td:nth-child(8)');

const WAGE_TABLES = [
  { region: 'NCR', category: 'nonAgriculture', dailyMinimum: 755, effectiveDate: '2026-09-26', order: 'NCR-28' },
  { region: 'NCR', category: 'smallRetail', dailyMinimum: 718, effectiveDate: '2026-09-26', order: 'NCR-28' }
];
const badgeClass = {
  OnTime: 'green', Late: 'gold', Flagged: 'red', Absent: 'neutral', 'Not in yet': 'neutral',
  Active: 'green', Locked: 'red', Inactive: 'neutral'
};
const STATUS_LABEL = { OnTime: 'On time' };

const state = {
  staff: [],
  positions: [],
  day: null,
  attendanceLogs: [],
  flagged: [],
  cash: [],
  policy: null,
  policies: [],
  cutoffs: [],
  payslips: [],
  summaryDay: null,
  sops: [],
  schedules: [],
  departments: [],
  maintenance: { rates: [], positions: [], departments: [] }
};

const message = document.querySelector('#app-message');
function notify(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('is-error', isError);
  message.hidden = false;
  window.clearTimeout(notify.timeout);
  notify.timeout = window.setTimeout(() => { message.hidden = true; }, 6000);
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
  } catch {
    throw new Error('Could not reach the backend. Make sure it is running.');
  }

  const responseText = await response.text();
  let result = {};
  if (responseText) {
    try {
      result = JSON.parse(responseText);
    } catch {
      throw new Error('The backend returned an unreadable response.');
    }
  }
  if (!response.ok) {
    throw new Error(result.message || `Request failed (${response.status}).`);
  }
  return result;
}

function mapEmployee(employee) {
  return {
    id: String(employee.user_id),
    name: [employee.first_name, employee.middle_name, employee.last_name].filter(Boolean).join(' '),
    username: employee.username,
    role: employee.account_role,
    department: employee.department || '',
    position: employee.job_position || '',
    rate: employee.hourly_rate ?? 0,
    hired: employee.created_at ? String(employee.created_at).slice(0, 10) : '',
    email: employee.email,
    status: employee.account_status
  };
}

/* ------------------------------ helpers ------------------------------ */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}
function formatAmount(value) {
  return Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatPeso(value) {
  return `₱${formatAmount(value)}`;
}
function formatDate(value) {
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function manilaToday() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function cutoffLabel(value) {
  const [start, end] = String(value).split('|');
  if (!start || !end) return value;
  const f = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${f(start)} - ${f(end)}, ${end.slice(0, 4)}`;
}

function applyFilter(group) {
  if (!group) return;
  const selected = group.querySelector('.filter.active');
  if (!selected) return;
  const isCash = group.dataset.filterGroup === 'cash';
  const search = isCash ? document.querySelector('#cash-search').value.trim().toLowerCase() : '';
  const rows = document.querySelectorAll(`#${group.dataset.filterGroup}-rows tr`);

  // "Late 2" -> "Late (2)" (only on buttons that already show a number)
  group.querySelectorAll('.filter').forEach(btn => {
    const text = btn.textContent.trim();
    if (!/\d+\)?$/.test(text)) return;
    const count = [...rows].filter(row => row.dataset.status && (btn.dataset.filter === 'all' || row.dataset.status === btn.dataset.filter)).length;
    btn.textContent = `${text.replace(/\s*\(?\d+\)?$/, '')} (${count})`;
  });

  rows.forEach(row => {
    const matchesStatus = selected.dataset.filter === 'all' || row.dataset.status === selected.dataset.filter;
    const matchesSearch = !search || (row.dataset.search || '').includes(search);
    row.hidden = !(matchesStatus && matchesSearch);
  });
  if (isCash) document.querySelector('#cash-empty').hidden = Array.from(rows).some(row => !row.hidden);
}

/* ------------------------------ loaders ------------------------------ */

async function loadEmployees() {
  const result = await apiRequest('/employees');
  if (!Array.isArray(result.rows)) throw new Error('The backend returned an invalid employee list.');
  state.staff = result.rows.map(mapEmployee);
  renderStaff();
  renderCashStaffOptions();
  renderEmployeeFilters();
}
async function loadPositions() {
  const result = await apiRequest('/employees/positions');
  if (!Array.isArray(result.data)) throw new Error('The backend returned an invalid position list.');
  state.positions = result.data;
  renderPositionOptions();
}
function renderPositionOptions() {
  const selectIds = ['#staff-form [name="position"]', '#promote-form [name="position"]', '#attendance-position', '#payroll-position'];
  for (const selector of selectIds) {
    const select = document.querySelector(selector);
    if (!select) continue;
    const current = select.value;
    const first = select.options[0]?.outerHTML || '';
    select.innerHTML = first + state.positions.map(position =>
      `<option value="${escapeHtml(position)}">${escapeHtml(position)}</option>`
    ).join('');
    if (state.positions.includes(current)) select.value = current;
  }
}
function renderEmployeeFilters() {
  const departments = [...new Set(state.staff.map(person => person.department).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  for (const selector of ['#attendance-department', '#payroll-department']) {
    const select = document.querySelector(selector);
    const current = select.value;
    select.innerHTML = '<option value="">All departments</option>' + departments.map(department =>
      `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`
    ).join('');
    if (departments.includes(current)) select.value = current;
  }
}
async function loadDay(date) {
  const picker = document.querySelector('#day-picker');
  const wanted = date || picker.value || '';
  const result = await apiRequest(`/attendance/day${wanted ? `?date=${encodeURIComponent(wanted)}` : ''}`);
  state.day = result;
  if (!state.summaryDay || result.isToday) state.summaryDay = result;
  picker.value = result.date;
  picker.max = manilaToday();
  renderAttendance();
  renderSummary();
}
async function loadAttendanceLogs() {
  const params = new URLSearchParams();
  const fields = {
    search: '#attendance-search',
    employee_id: '#attendance-employee-id',
    department: '#attendance-department',
    position: '#attendance-position',
    date_from: '#attendance-date-from',
    date_to: '#attendance-date-to',
    status: '#attendance-status'
  };
  for (const [key, selector] of Object.entries(fields)) {
    const value = document.querySelector(selector).value.trim();
    if (value) params.set(key, value);
  }
  const query = params.toString();
  const result = await apiRequest(`/attendance${query ? `?${query}` : ''}`);
  if (!Array.isArray(result.data)) throw new Error('The backend returned an invalid attendance log.');
  state.attendanceLogs = result.data;
  renderAttendanceLogs();
}
async function loadFlagged() {
  state.flagged = (await apiRequest('/attendance/flagged')).data;
  renderFlagged();
  renderSummary();
}
async function loadCash() {
  state.cash = (await apiRequest('/cash-advances')).data;
  renderCashAdvances();
  renderSummary();
}
async function loadPolicies() {
  const [current, history] = await Promise.all([apiRequest('/policy'), apiRequest('/policy/history')]);
  state.policy = current;
  state.policies = history.data;
  renderPolicies();
  fillPolicyForm();
}
function clock12(t) {
  const [h, m] = String(t).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
async function loadSchedules() {
  try {
    const result = await apiRequest('/schedules');
    state.schedules = result.data || [];
  } catch (error) {
    state.schedules = [];
  }
  renderSchedules();
}
function renderSchedules() {
  const rows = document.querySelector('#schedule-rows');
  if (!rows) return;
  const badge = { Current: 'green', Upcoming: 'gold' };
  rows.innerHTML = state.schedules.length
    ? state.schedules.map(item => `<tr><td>${escapeHtml(formatDate(item.effectiveFrom))}</td><td>${item.effectiveTo ? escapeHtml(formatDate(item.effectiveTo)) : 'Until changed'}</td><td>${escapeHtml(clock12(item.timeInOpens))}</td><td>${item.regularTimeOut ? escapeHtml(clock12(item.regularTimeOut)) : '--'}</td><td><span class="badge badge-${badge[item.status] || 'neutral'}">${escapeHtml(item.status)}</span></td><td><button class="action-button" type="button" data-schedule-del="${escapeHtml(item.id)}">Remove</button></td></tr>`).join('')
    : '<tr><td colspan="6">No schedule set. Staff can time in at any time.</td></tr>';
  const form = document.querySelector('#schedule-form');
  if (form && !form.elements.effectiveFrom.value) form.elements.effectiveFrom.value = manilaToday();
}
async function loadSops() {
  const result = await apiRequest('/sops?all=1');
  state.sops = Array.isArray(result) ? result : (result.data || []);
  renderSops();
}
async function loadCutoffs() {
  state.cutoffs = (await apiRequest('/payroll/cutoffs')).data;
  renderSummary();
}
function currentCutoff() {
  const [start, end] = cutoffValue().split('|');
  return state.cutoffs.find(c => c.start_date === start && c.end_date === end) || null;
}
async function loadPayroll() {
  const cutoff = currentCutoff();
  state.payslips = cutoff ? (await apiRequest(`/payroll/cutoffs/${cutoff.cutoff_id}/payslips`)).data : [];
  renderPayroll();
}
async function loadAll() {
  await Promise.all([loadEmployees(), loadPositions(), loadDay(), loadFlagged(), loadCash(), loadPolicies(), loadCutoffs(), loadSops(), loadSchedules(), loadDepartments()]);
  await loadPayroll();
  updateCashAdvanceLimit();
}
async function refresh(...fns) {
  try { await Promise.all(fns.map(fn => fn())); } catch (error) { notify(`Could not refresh: ${error.message}`, true); }
}

/* ------------------------------ renderers ---------------------------- */

function renderSummary() {
  const day = state.summaryDay;
  if (day) {
    document.querySelector('#sum-present').textContent = `${day.summary.present} / ${day.summary.total}`;
  }
  document.querySelector('#sum-flagged').textContent = state.flagged.filter(e => e.status === 'Pending').length;
  document.querySelector('#sum-cash').textContent = state.cash.filter(e => e.status === 'Pending').length;
  const today = manilaToday();
  const next = [...state.cutoffs].filter(c => c.status !== 'Closed' && c.end_date >= today)
    .sort((a, b) => a.end_date.localeCompare(b.end_date))[0];
  document.querySelector('#sum-cutoff').textContent = next
    ? new Date(`${next.end_date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    : '--';
}

function renderAttendance() {
  const day = state.day;
  if (!day) return;
  document.querySelector('#day-title').textContent = day.isToday ? "Today's Attendance" : `Attendance for ${formatDate(day.date)}`;
  document.querySelector('#sum-present-label').textContent = 'Present Today';
  document.querySelector('#attendance-rows').innerHTML = day.rows.length
    ? day.rows.map(row => {
      const photoCell = row.recordId
        ? `<button class="action-button" data-dashboard-photo="${row.recordId}" data-title="${escapeHtml(row.name)}, ${escapeHtml(formatDate(day.date))}">View</button>`
        : '--';
      const hours = row.hours != null ? formatAmount(row.hours) : '--';
      return `<tr data-status="${escapeHtml(row.status)}"><td>${escapeHtml(row.name)}</td><td>${escapeHtml(row.timeIn || '--')}</td><td>${escapeHtml(row.timeOut || '--')}</td><td>${hours}</td><td><span class="badge badge-${badgeClass[row.status] || 'neutral'}">${escapeHtml(STATUS_LABEL[row.status] || row.status)}</span></td><td>${photoCell}</td></tr>`;
    }).join('')
    : '<tr><td colspan="6">No active staff yet.</td></tr>';
  applyFilter(document.querySelector('[data-filter-group="attendance"]'));
}

function renderSops() {
  const rows = document.querySelector('#sop-rows');
  if (!rows) return;
  rows.innerHTML = state.sops.length
    ? state.sops.map(sop => {
      const published = sop.status === 'published';
      const updated = sop.updatedAt ? new Date(sop.updatedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '--';
      return `<tr><td>${escapeHtml(sop.title)}</td><td>${escapeHtml(sop.version)}</td><td>${escapeHtml(updated)}</td><td><span class="badge badge-${published ? 'green' : 'gold'}">${published ? 'Published' : 'Draft'}</span></td><td><button class="action-button" type="button" data-sop-edit="${escapeHtml(sop.id)}">Edit</button></td></tr>`;
    }).join('')
    : '<tr><td colspan="5">No SOPs yet. Select + New SOP to add one.</td></tr>';
}

function staffActions(person) {
  const id = escapeHtml(person.id);
  const buttons = [`<button class="action-button" type="button" data-staff-act="pin" data-id="${id}">Reset PIN</button>`];
  buttons.push(`<button class="action-button" type="button" data-staff-act="promote" data-id="${id}">Promote / Edit</button>`);
  if (person.status === 'Locked') buttons.push(`<button class="action-button" type="button" data-staff-act="unlock" data-id="${id}">Unlock</button>`);
  if (person.status === 'Inactive') buttons.push(`<button class="action-button" type="button" data-staff-act="reactivate" data-id="${id}">Reactivate</button>`);
  else buttons.push(`<button class="action-button" type="button" data-staff-act="deactivate" data-id="${id}">Deactivate</button>`);
  return `<div style="display:flex;gap:12px;flex-wrap:wrap">${buttons.join('')}</div>`;
}

function renderStaff() {
  document.querySelector('#staff-rows').innerHTML = state.staff.length
    ? state.staff.map(person =>
      `<tr data-id="${escapeHtml(person.id)}" data-status="${escapeHtml(person.status)}"><td>${escapeHtml(person.name)}</td><td>${escapeHtml(person.username)}</td><td>${escapeHtml(person.role)}</td><td>${escapeHtml(person.department || '--')}</td><td>${escapeHtml(person.position)}</td><td>PHP ${formatAmount(person.rate)}</td><td>${escapeHtml(person.hired)}</td><td>${escapeHtml(person.email)}</td><td><span class="badge badge-${badgeClass[person.status] || 'neutral'}">${escapeHtml(person.status)}</span></td><td>${staffActions(person)}</td></tr>`
    ).join('')
    : '<tr><td colspan="10">No employee accounts found.</td></tr>';
  applyFilter(document.querySelector('[data-filter-group="staff"]'));
}

function renderAttendanceLogs() {
  const rows = document.querySelector('#attendance-log-rows');
  rows.innerHTML = state.attendanceLogs.length
    ? state.attendanceLogs.map(entry => {
      const badge = entry.status === 'OnTime' ? 'green' : entry.status === 'Late' ? 'gold'
        : entry.status === 'Flagged' ? 'red' : 'neutral';
      return `<tr><td>${escapeHtml(entry.userId)}</td><td>${escapeHtml(entry.name)}</td><td>${escapeHtml(entry.department || '--')}</td><td>${escapeHtml(entry.position || '--')}</td><td>${escapeHtml(formatDate(entry.date))}</td><td>${escapeHtml(entry.timeIn || '--')}</td><td>${escapeHtml(entry.timeOut || '--')}</td><td>${entry.hours == null ? '--' : formatAmount(entry.hours)}</td><td><span class="badge badge-${badge}">${escapeHtml(entry.status)}</span></td><td>${escapeHtml(entry.review || '--')}</td><td>${escapeHtml(entry.reason || '--')}</td></tr>`;
    }).join('')
    : '<tr><td colspan="11">No attendance records match these filters.</td></tr>';
  document.querySelector('#attendance-log-count').textContent = `${state.attendanceLogs.length} record${state.attendanceLogs.length === 1 ? '' : 's'} shown (maximum 500).`;
}

function renderFlagged() {
  document.querySelector('#flagged-rows').innerHTML = state.flagged.length
    ? state.flagged.map(entry =>
      `<tr data-id="${entry.id}" data-status="${escapeHtml(entry.status)}"><td>${escapeHtml(entry.name)}</td><td>${escapeHtml(formatDate(entry.date))}</td><td>${escapeHtml(entry.timeIn || '--')}</td><td>${escapeHtml(entry.timeOut || '--')}</td><td>${escapeHtml(entry.reason)}${entry.notes ? `<br><small>${escapeHtml(entry.notes)}</small>` : ''}</td><td><span class="badge badge-${entry.status === 'Approved' ? 'green' : entry.status === 'Rejected' ? 'red' : 'gold'}">${escapeHtml(entry.status)}</span></td><td><button class="action-button" data-photo-action>View</button></td><td>${entry.status === 'Pending' ? '<button class="action-button" data-open="review-dialog">Review</button>' : '--'}</td></tr>`
    ).join('')
    : '<tr><td colspan="8">No flagged attendance.</td></tr>';
  const pendingCount = state.flagged.filter(entry => entry.status === 'Pending').length;
  document.querySelector('[data-filter-group="flagged"] [data-filter="Pending"]').textContent = `Pending ${pendingCount}`;
  applyFilter(document.querySelector('[data-filter-group="flagged"]'));
}

function renderCashAdvances() {
  closeCashMenu();
  const open = state.cash.filter(entry => ['Pending', 'Approved'].includes(entry.status));
  document.querySelector('#cash-active-count').textContent = open.length;
  document.querySelector('#cash-pending-count').textContent = state.cash.filter(entry => entry.status === 'Pending').length;
  document.querySelector('#cash-outstanding-total').textContent = formatPeso(open.reduce((total, entry) => total + Number(entry.outstanding ?? entry.amount), 0));
  document.querySelector('#cash-rows').innerHTML = state.cash.map(entry => {
    const badge = entry.status === 'Approved' ? 'green' : entry.status === 'Deducted' ? 'dark' : entry.status === 'Rejected' ? 'red' : 'gold';
    const id = escapeHtml(entry.id);
    return `<tr data-id="${id}" data-status="${escapeHtml(entry.status)}" data-search="${escapeHtml(entry.staffName.toLowerCase())}"><td>${escapeHtml(entry.staffName)}</td><td>${formatPeso(entry.amount)}</td><td>${formatPeso(entry.outstanding ?? entry.amount)}</td><td>${escapeHtml(formatDate(entry.dateGranted))}</td><td>${escapeHtml(entry.cutoff)}</td><td>${entry.notes ? escapeHtml(entry.notes) : '\u2014'}</td><td><span class="badge badge-${badge}">${escapeHtml(entry.status)}</span></td><td><button class="kebab" type="button" data-menu-toggle data-id="${id}" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${escapeHtml(entry.staffName)}"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg></button></td></tr>`;
  }).join('');
  applyFilter(document.querySelector('[data-filter-group="cash"]'));
}
function closeCashMenu() {
  const menu = document.querySelector('#cash-menu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  document.querySelectorAll('[data-menu-toggle][aria-expanded="true"]').forEach(button => button.setAttribute('aria-expanded', 'false'));
}
function openCashMenu(button) {
  const menu = document.querySelector('#cash-menu');
  const entry = state.cash.find(item => String(item.id) === button.dataset.id);
  if (!entry) return;
  const id = escapeHtml(entry.id);
  menu.innerHTML = entry.status === 'Pending'
    ? `<button class="menu-item" type="button" role="menuitem" data-cash-action="Approved" data-id="${id}">Approve</button><button class="menu-item" type="button" role="menuitem" data-cash-action="Rejected" data-id="${id}">Reject</button>`
    : '<p class="menu-empty">No actions available</p>';
  menu.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  const anchor = button.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(anchor.right - box.width, window.innerWidth - box.width - 8));
  const below = anchor.bottom + 4;
  const top = below + box.height > window.innerHeight - 8 ? Math.max(8, anchor.top - box.height - 4) : below;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}
function renderCashStaffOptions() {
  const select = document.querySelector('#cash-staff');
  const selected = select.value;
  const people = state.staff.filter(person => person.role === 'Staff' && person.status === 'Active');
  select.innerHTML = people.map(person => `<option value="${escapeHtml(person.id)}">${escapeHtml(person.name)}</option>`).join('');
  if (people.some(person => person.id === selected)) select.value = selected;
}
async function updateCashAdvanceLimit() {
  const userId = document.querySelector('#cash-staff').value;
  const [start, end] = document.querySelector('#cash-cutoff').value.split('|');
  const note = document.querySelector('#cash-advance-limit');
  const amount = document.querySelector('#cash-form').elements.amount;
  if (!userId) { note.textContent = 'Select a staff member'; return; }
  try {
    const result = await apiRequest(`/cash-advances/limit?userId=${encodeURIComponent(userId)}&start=${start}&end=${end}`);
    amount.max = result.data.available.toFixed(2);
    note.textContent = `Max PHP ${formatAmount(result.data.max)} (50% net); PHP ${formatAmount(result.data.available)} available`;
  } catch (error) {
    amount.removeAttribute('max');
    note.textContent = `Limit unavailable: ${error.message}`;
  }
}

function renderPolicies() {
  const today = manilaToday();
  document.querySelector('#policy-rows').innerHTML = state.policies.map(policy => {
    const status = policy.effectiveDate > today && policy.status === 'Current' ? 'Scheduled' : policy.status;
    return `<tr><td>v${escapeHtml(policy.version)}</td><td>${escapeHtml(formatDate(policy.effectiveDate))}</td><td>${escapeHtml(policy.savedBy || '')}</td><td><span class="badge badge-${status === 'Current' ? 'green' : status === 'Scheduled' ? 'gold' : 'neutral'}">${escapeHtml(status)}</span></td></tr>`;
  }).join('');
}
function fillPolicyForm() {
  const p = state.policy;
  const form = document.querySelector('#policy-form');
  if (!p || !form) return;
  form.elements.shiftStart.value = p.shiftStart;
  form.elements.gracePeriod.value = p.graceMinutes;
  form.elements.lateRule.value = p.lateRule;
  form.elements.undertimeRule.value = p.undertimeRule;
  form.elements.standardShift.value = p.standardShift;
  form.elements.otAfter.value = p.overtimeAfterHours;
  form.elements.otMultiplier.value = p.otMultiplier;
  form.elements.effectiveDate.value = manilaToday();
}

/* ------------------------------- payroll ------------------------------ */

function cutoffValue() {
  return document.querySelector('#payroll-cutoff').value;
}
function selectedWageTable() {
  const category = document.querySelector('#wage-category').value;
  return WAGE_TABLES.find(table => table.region === 'NCR' && table.category === category);
}
function payrollRows() {
  const table = selectedWageTable();
  return state.payslips.map(p => {
    const lineItems = p.line_items || [];
    const additionalEarnings = lineItems
      .filter(item => item.item_type === 'earning' && !['Basic salary', 'Overtime'].includes(item.category))
      .reduce((sum, item) => sum + Number(item.amount), 0);
    const totalDeductions = lineItems.filter(item => item.item_type === 'deduction')
      .reduce((sum, item) => sum + Number(item.amount), 0);
    return {
      id: p.payslip_id, userId: p.user_id, staffName: p.name, department: p.department || '',
      position: p.job_position || '', daysWorked: p.days_worked, hours: p.total_hours_worked,
      basicPay: p.basic_pay, additionalEarnings, totalDeductions,
      lateDeduction: p.late_undertime_deduction, lateMinutes: p.late_undertime_minutes,
      overtimeHours: p.overtime_hours, overtimePay: p.overtime_pay, cashAdvanceDeduction: p.cash_advance_deduction,
      grossPay: p.gross_pay, netPay: p.net_pay, hourlyRate: p.hourly_rate,
      overtimeRate: Number(p.hourly_rate) * Number(p.ot_multiplier || 1.25),
      status: p.status, lineItems,
      wageCompliant: p.hourly_rate * p.standard_shift >= (table?.dailyMinimum || 0)
    };
  });
}
function printPayrollRegister() {
  const rows = payrollRows();
  if (!rows.length) {
    notify('Compute payroll for this cutoff before printing the payroll register.', true);
    return;
  }
  const amountFor = (row, category) => row.lineItems
    .filter(item => item.item_type === 'deduction' && item.category === category)
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const otherDeductions = row => row.lineItems
    .filter(item => item.item_type === 'deduction'
      && !['SSS', 'PhilHealth', 'Pag-IBIG', 'Withholding tax'].includes(item.category))
    .reduce((sum, item) => sum + Number(item.amount), 0);
  const columns = [
    { label: 'ID No.', value: row => row.userId },
    { label: "Employee's Name", value: row => row.staffName },
    { label: 'Hourly Rate', amount: true, value: row => row.hourlyRate },
    { label: 'Working Hours', amount: true, value: row => row.hours },
    { label: 'Pay', amount: true, value: row => row.basicPay },
    { label: 'Overtime Rate', amount: true, value: row => row.overtimeRate },
    { label: 'Overtime Hours', amount: true, value: row => row.overtimeHours },
    { label: 'Overtime Pay', amount: true, value: row => row.overtimePay },
    { label: 'Additional Earnings', amount: true, value: row => row.additionalEarnings },
    { label: 'SSS', amount: true, value: row => amountFor(row, 'SSS') },
    { label: 'PhilHealth', amount: true, value: row => amountFor(row, 'PhilHealth') },
    { label: 'GSIS', value: () => 'N/A' },
    { label: 'Pag-IBIG', amount: true, value: row => amountFor(row, 'Pag-IBIG') },
    { label: 'Withholding Tax', amount: true, value: row => amountFor(row, 'Withholding tax') },
    { label: 'Other Deductions', amount: true, value: otherDeductions },
    { label: 'Net Pay', amount: true, value: row => row.netPay }
  ];
  const formatCell = (column, row) => {
    const value = column.value(row);
    return column.amount ? formatAmount(value) : escapeHtml(value);
  };
  const totals = columns.map(column => {
    if (!column.amount) return '';
    return rows.reduce((sum, row) => sum + Number(column.value(row) || 0), 0);
  });
  const period = cutoffLabel(cutoffValue());
  const report = document.querySelector('#payroll-print');
  report.innerHTML = `
    <header class="payroll-print-heading">
      <h1>Sweet Creatures</h1>
      <p>ANDAGAO, KALIBO AKLAN</p>
      <h2>EMPLOYEE'S PAYROLL</h2>
      <p>Payroll period: ${escapeHtml(period)} · Amounts in PHP</p>
    </header>
    <table class="payroll-register-table">
      <thead>
        <tr>${columns.slice(0, 9).map(column => `<th rowspan="2">${escapeHtml(column.label)}</th>`).join('')}
          <th colspan="6">DEDUCTIONS</th><th rowspan="2">Net Pay</th>
        </tr>
        <tr>${columns.slice(9, 15).map(column => `<th>${escapeHtml(column.label)}</th>`).join('')}</tr>
      </thead>
      <tbody>${rows.map(row => `<tr>${columns.map(column =>
    `<td class="${column.amount ? 'numeric' : ''}">${formatCell(column, row)}</td>`).join('')}</tr>`).join('')}
      </tbody>
      <tfoot><tr><th colspan="3">TOTAL</th>${totals.slice(3).map((value, index) =>
    `<th class="${columns[index + 3].amount ? 'numeric' : ''}">${value === '' ? '' : formatAmount(value)}</th>`).join('')}</tr></tfoot>
    </table>
    <p class="payroll-print-note">GSIS is not applicable/configured for this payroll. Other deductions include cash advances, late/undertime, and manual deductions.</p>`;
  report.hidden = false;
  document.body.classList.add('print-payroll');
  window.print();
}
function unresolvedFlaggedEntries() {
  const [start, end] = cutoffValue().split('|');
  return state.flagged.filter(entry => entry.status === 'Pending' && entry.date >= start && entry.date <= end);
}
function payrollFinalizeBlockers(cutoff, rows) {
  const blockers = [];
  if (!cutoff) blockers.push('select a valid cutoff');
  if (!rows.length) blockers.push('compute payroll before finalizing');
  if (cutoff?.status === 'Closed') blockers.push('the cutoff is already closed');
  if (rows.length && rows.every(row => row.status === 'Finalized')) blockers.push('all payslips are already finalized');
  if (rows.some(row => !['Generated', 'Finalized'].includes(row.status))) blockers.push('generate all payslips first');
  if (unresolvedFlaggedEntries().length) blockers.push('resolve flagged attendance');
  if (rows.some(row => !row.wageCompliant)) blockers.push('correct hourly rates below minimum wage');
  if (rows.some(row => row.netPay < 0)) blockers.push('resolve negative net pay');
  return blockers;
}
function showPayslip(row) {
  const details = [
    ['Employee ID', row.userId],
    ['Employee', row.staffName],
    ['Department', row.department || '--'],
    ['Position', row.position || '--'],
    ['Days worked', row.daysWorked],
    ['Hours worked', formatAmount(row.hours)],
    ['Hourly rate (PHP)', formatAmount(row.hourlyRate)],
    ['Basic pay (PHP)', formatAmount(row.basicPay)],
    ['Overtime hours', formatAmount(row.overtimeHours)],
    ['Overtime pay (PHP)', formatAmount(row.overtimePay)],
    ...row.lineItems.map(item => [
      `${item.item_type === 'earning' ? 'Earning' : 'Deduction'}: ${item.description}${item.is_recurring ? ' (recurring)' : ''}`,
      `${item.item_type === 'earning' ? '+' : '-'}${formatAmount(item.amount)}`
    ]),
    ['Gross pay (PHP)', formatAmount(row.grossPay)],
    ['Total deductions (PHP)', formatAmount(row.totalDeductions)],
    ['Net pay (PHP)', formatAmount(row.netPay)],
    ['Payroll status', row.status]
  ];
  document.querySelector('#payslip-title').textContent = `Payslip - ${row.staffName}`;
  document.querySelector('#payslip-description').textContent = `${cutoffLabel(cutoffValue())}. Net pay is gross pay less all deductions.`;
  document.querySelector('#payslip-details').innerHTML = details
    .map(([label, value]) => `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join('');
  document.querySelector('#payslip-dialog').showModal();
}
function renderPayroll() {
  const rows = document.querySelector('#payroll-rows');
  const warning = document.querySelector('#payroll-warning');
  const finalizeButton = document.querySelector('#finalize-payroll');
  const list = payrollRows();
  const finalized = list.length > 0 && list.every(row => row.status === 'Finalized');
  const cutoff = currentCutoff();
  const cutoffClosed = cutoff?.status === 'Closed';
  const finalizeBlockers = payrollFinalizeBlockers(cutoff, list);
  document.querySelector('#wage-category').disabled = finalized;
  document.querySelector('#payroll-compute').disabled = finalized || cutoffClosed;
  if (!list.length) {
    rows.innerHTML = '<tr><td colspan="13">Select Compute to calculate this cutoff.</td></tr>';
    warning.textContent = `Cannot finalize payroll: ${finalizeBlockers.join('; ')}.`;
    warning.hidden = false;
    finalizeButton.disabled = finalizeBlockers.length > 0;
    finalizeButton.title = warning.textContent;
    finalizeButton.textContent = cutoffClosed ? 'Cutoff Closed' : 'Finalize Payslips';
    return;
  }
  rows.innerHTML = list.map(row => {
    const status = row.status === 'Finalized' ? 'Finalized' : row.wageCompliant ? row.status : 'Below minimum wage';
    const badge = status === 'Finalized' ? 'green' : row.wageCompliant ? 'gold' : 'red';
    const locked = row.status === 'Finalized';
    return `<tr data-user-id="${escapeHtml(row.userId)}" data-department="${escapeHtml(row.department.toLowerCase())}" data-position="${escapeHtml(row.position.toLowerCase())}" data-search="${escapeHtml(`${row.staffName} ${row.userId}`.toLowerCase())}" data-status="${escapeHtml(row.status)}"><td>${escapeHtml(row.userId)}</td><td>${escapeHtml(row.staffName)}</td><td>${escapeHtml(row.department || '--')}</td><td>${escapeHtml(row.position || '--')}</td><td>${row.daysWorked}</td><td>${formatAmount(row.hours)}</td><td>${formatAmount(row.basicPay)}</td><td>${formatAmount(row.additionalEarnings)}</td><td>${formatAmount(row.totalDeductions)}</td><td>${formatAmount(row.grossPay)}</td><td>${formatAmount(row.netPay)}</td><td><span class="badge badge-${badge}">${escapeHtml(status)}</span></td><td><button class="action-button" data-payroll-review="${row.id}"${locked ? ' disabled title="Finalized payslips are locked." aria-label="Review locked: finalized payslip"' : ''}>Review</button> <button class="action-button" data-payslip-view="${row.id}">View</button></td></tr>`;
  }).join('');
  const pending = unresolvedFlaggedEntries();
  const belowMinimum = list.filter(row => !row.wageCompliant);
  const negativeNet = list.filter(row => row.netPay < 0);
  const warnings = [];
  if (pending.length) warnings.push(`${pending.length} flagged attendance entr${pending.length === 1 ? 'y is' : 'ies are'} unresolved and not paid yet; resolve ${pending.length === 1 ? 'it' : 'them'} and compute again before finalizing.`);
  if (belowMinimum.length) warnings.push(`${belowMinimum.map(row => row.staffName).join(', ')} have an hourly rate below the selected NCR minimum-wage equivalent.`);
  if (negativeNet.length) warnings.push(`${negativeNet.map(row => row.staffName).join(', ')} have negative net pay.`);
  const incomplete = list.filter(row => !['Generated', 'Finalized'].includes(row.status));
  if (incomplete.length) warnings.push('Generate all payslips before finalizing.');
  if (cutoffClosed && !finalized) warnings.push('This cutoff is closed and cannot be finalized again.');
  warning.textContent = finalized ? '' : warnings.join(' ');
  warning.hidden = finalized || warnings.length === 0;
  finalizeButton.disabled = finalizeBlockers.length > 0;
  finalizeButton.title = finalized ? 'All payslips are already finalized.' : finalizeBlockers.length
    ? `Cannot finalize payroll: ${finalizeBlockers.join('; ')}.` : '';
  finalizeButton.textContent = finalized ? 'Payslips Finalized' : 'Finalize Payslips';
  applyPayrollFilters();
}

function applyPayrollFilters() {
  const search = document.querySelector('#payroll-search').value.trim().toLowerCase();
  const department = document.querySelector('#payroll-department').value.toLowerCase();
  const position = document.querySelector('#payroll-position').value.toLowerCase();
  const status = document.querySelector('#payroll-status').value;
  document.querySelectorAll('#payroll-rows tr[data-user-id]').forEach(row => {
    row.hidden = !(row.dataset.search.includes(search)
      && (!department || row.dataset.department === department)
      && (!position || row.dataset.position === position)
      && (!status || row.dataset.status === status));
  });
}

function openPayrollReview(payslipId) {
  const row = payrollRows().find(item => String(item.id) === String(payslipId));
  if (!row || row.status === 'Finalized') return;
  const dialog = document.querySelector('#payroll-review-dialog');
  dialog.dataset.payslipId = String(row.id);
  document.querySelector('#payroll-review-title').textContent = `Review payroll: ${row.staffName}`;
  document.querySelector('#payroll-review-description').textContent =
    `${cutoffLabel(cutoffValue())} · Current net pay PHP ${formatAmount(row.netPay)}.`;
  renderPayrollLineItems(row);
  if (!dialog.open) document.querySelector('#payroll-review-error').hidden = true;
  if (!dialog.open) dialog.showModal();
}

function renderPayrollLineItems(row) {
  document.querySelector('#payroll-line-items').innerHTML = row.lineItems.length
    ? row.lineItems.map(item => `<tr><td>${item.item_type === 'earning' ? 'Earning' : 'Deduction'}</td><td>${escapeHtml(item.description)}${item.is_recurring ? '<br><small>Recurring</small>' : ''}</td><td>${formatAmount(item.amount)}</td><td>${['manual', 'recurring'].includes(item.source_type) ? `<button class="action-button" type="button" data-line-item-remove="${item.line_item_id}">Remove</button>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="4">No line items yet.</td></tr>';
}

/* ------------------------------ photos -------------------------------- */

async function openPhotos(recordId, title) {
  const dialog = document.querySelector('#photo-dialog');
  const gallery = document.querySelector('#photo-gallery');
  const text = document.querySelector('#photo-message');
  document.querySelector('#photo-title').textContent = title ? `Attendance photos: ${title}` : 'Attendance photos';
  gallery.innerHTML = '';
  text.textContent = 'Loading photos...';
  dialog.showModal();
  try {
    const result = await apiRequest(`/attendance/${recordId}/photos`);
    if (!result.data.length) {
      text.textContent = 'No photo was captured for this entry.';
      return;
    }
    text.textContent = 'Photos captured by the staff member when timing in and out.';
    result.data.forEach(photo => {
      const figure = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = `${photo.type === 'TimeIn' ? 'Time in' : 'Time out'} - ${photo.capturedAt}`;
      const image = document.createElement('img');
      image.alt = `${photo.type} photo`;
      if (typeof photo.data === 'string' && photo.data.startsWith('data:image/')) image.src = photo.data;
      figure.append(caption, image);
      gallery.append(figure);
    });
  } catch (error) {
    text.textContent = `Could not load photos: ${error.message}`;
  }
}

/* ------------------------------ navigation ---------------------------- */

function showPage(page) {
  const resolvedPage = page === 'money' ? 'payroll' : page;
  document.querySelectorAll('.page').forEach(section => { section.hidden = section.id !== resolvedPage; });
  const activePage = resolvedPage === 'policy' ? 'flagged' : resolvedPage;
  document.querySelectorAll('.nav-link').forEach(button => button.classList.toggle('active', button.dataset.page === activePage));
  if (resolvedPage === 'attendance-logs') refresh(loadAttendanceLogs);
  if (resolvedPage === 'maintenance') refresh(loadMaintenance);
}

document.querySelector('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('[type="submit"]');
  const loginError = document.querySelector('#login-error');
  const values = new FormData(form);
  loginError.hidden = true;
  submitButton.disabled = true;
  try {
    const result = await apiRequest('/auth/login', {
      method: 'POST',
      body: { username: values.get('username'), pin: values.get('pin') }
    });
    if (typeof result.token !== 'string' || !result.token) {
      throw new Error('The backend did not return a session token.');
    }
    // One login for everyone: the server says who this is, the page decides where to go.
    if (result.user?.role === 'Staff') {
      const u = result.user;
      localStorage.setItem(STAFF_SESSION_KEY, JSON.stringify({
        token: result.token,
        user: { id: String(u.id), username: u.username, role: 'staff', name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username },
        exp: Date.now() + 12 * 3600e3
      }));
      window.location.assign(STAFF_HOME);
      return;
    }
    if (result.user?.role !== 'Admin') throw new Error('This account type cannot log in here.');
    sessionStorage.setItem(TOKEN_KEY, result.token);
    await loadAll();
    document.querySelector('#login').hidden = true;
    document.querySelector('#app').hidden = false;
    showPage('dashboard');
  } catch (error) {
    sessionStorage.removeItem(TOKEN_KEY);
    loginError.textContent = error.message;
    loginError.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});
document.querySelector('#logout').addEventListener('click', () => {
  sessionStorage.removeItem(TOKEN_KEY);
  Object.assign(state, { staff: [], positions: [], attendanceLogs: [], day: null, summaryDay: null, flagged: [], cash: [], payslips: [], cutoffs: [] });
  document.querySelector('#app').hidden = true;
  document.querySelector('#login').hidden = false;
});
document.querySelector('#show-pin').addEventListener('click', event => {
  const pin = document.querySelector('#pin');
  pin.type = pin.type === 'password' ? 'text' : 'password';
  event.currentTarget.textContent = pin.type === 'password' ? 'Show' : 'Hide';
});

/* --------------------------- payroll controls ------------------------- */

document.querySelector('#payroll-cutoff').addEventListener('change', () => {
  refresh(loadPayroll);
  updateCashAdvanceLimit();
});
document.querySelector('#wage-category').addEventListener('change', renderPayroll);
let attendanceSearchTimer;
['#payroll-department', '#payroll-position', '#payroll-status'].forEach(selector =>
  document.querySelector(selector).addEventListener('change', applyPayrollFilters));
document.querySelector('#payroll-search').addEventListener('input', applyPayrollFilters);
['#attendance-search', '#attendance-employee-id'].forEach(selector =>
  document.querySelector(selector).addEventListener('input', () => {
    window.clearTimeout(attendanceSearchTimer);
    attendanceSearchTimer = window.setTimeout(() => refresh(loadAttendanceLogs), 250);
  }));
['#attendance-department', '#attendance-position', '#attendance-date-from', '#attendance-date-to', '#attendance-status'].forEach(selector =>
  document.querySelector(selector).addEventListener('change', () => refresh(loadAttendanceLogs)));
document.querySelector('#attendance-clear').addEventListener('click', () => {
  ['#attendance-search', '#attendance-employee-id', '#attendance-department', '#attendance-position',
    '#attendance-date-from', '#attendance-date-to', '#attendance-status']
    .forEach(selector => { document.querySelector(selector).value = ''; });
  refresh(loadAttendanceLogs);
});
document.querySelector('#payroll-clear').addEventListener('click', () => {
  ['#payroll-search', '#payroll-department', '#payroll-position', '#payroll-status']
    .forEach(selector => { document.querySelector(selector).value = ''; });
  applyPayrollFilters();
});
document.querySelector('#payroll-compute').addEventListener('click', async event => {
  const button = event.currentTarget;
  const [start, end] = cutoffValue().split('|');
  button.disabled = true;
  try {
    const cutoff = await apiRequest('/payroll/cutoffs/ensure', { method: 'POST', body: { start_date: start, end_date: end } });
    await apiRequest(`/payroll/cutoffs/${cutoff.data.cutoff_id}/generate`, { method: 'POST' });
    await loadCutoffs();
    await Promise.all([loadPayroll(), loadFlagged()]);
    notify(`Payroll computed for ${cutoffLabel(cutoffValue())}. Review warnings before finalizing.`);
  } catch (error) {
    notify(`Could not compute payroll: ${error.message}`, true);
  } finally {
    button.disabled = false;
    renderPayroll();
  }
});
document.querySelector('#finalize-payroll').addEventListener('click', async () => {
  const button = document.querySelector('#finalize-payroll');
  const cutoff = currentCutoff();
  const blockers = payrollFinalizeBlockers(cutoff, payrollRows());
  if (blockers.length) {
    notify(`Cannot finalize payroll: ${blockers.join('; ')}.`, true);
    return;
  }
  if (!window.confirm(`Finalize payroll for ${cutoffLabel(cutoffValue())}? This locks the payslips and cannot be undone.`)) return;
  button.disabled = true;
  try {
    await apiRequest(`/payroll/cutoffs/${cutoff.cutoff_id}/finalize`, { method: 'POST' });
    await loadCutoffs();
    await Promise.all([loadPayroll(), loadCash()]);
    notify('Payslips finalized and locked. Approved cash advances for this cutoff are marked as deducted.');
  } catch (error) {
    notify(`Could not finalize payroll: ${error.message}`, true);
  } finally {
    renderPayroll();
  }
});

/* ------------------------------ click handling ------------------------ */

document.addEventListener('click', event => {
  const target = event.target;
  const navigation = target.closest('[data-page], [data-go]');
  if (navigation) showPage(navigation.dataset.page || navigation.dataset.go);

  const opener = target.closest('[data-open]');
  if (opener) {
    const dialog = document.getElementById(opener.dataset.open);
    if (opener.dataset.open === 'staff-dialog') {
      const form = document.querySelector('#staff-form');
      form.reset();
      form.elements.role.value = 'Staff';
      syncStaffRoleFields();
    }
    if (opener.dataset.open === 'review-dialog') {
      const entry = state.flagged.find(item => String(item.id) === opener.closest('tr').dataset.id);
      if (!entry) return;
      dialog.dataset.recordId = entry.id;
      dialog.querySelector('h2').textContent = `Review: ${entry.name}, ${formatDate(entry.date)}`;
      dialog.querySelector('.modal-description').textContent = `Reason flagged: ${entry.reason}. Check the photos, then approve or reject.`;
      const form = dialog.querySelector('form');
      form.elements.timeIn.value = entry.timeIn || '';
      form.elements.timeOut.value = entry.timeOut || '';
      form.elements.timeOut.readOnly = Boolean(entry.timeOut);
      form.elements.remarks.value = '';
      form.elements.remarks.setCustomValidity('');
    }
    dialog.showModal();
  }

  const payslipButton = target.closest('[data-payslip-view]');
  if (payslipButton) {
    const row = payrollRows().find(item => String(item.id) === payslipButton.dataset.payslipView);
    if (row) showPayslip(row);
  }
  const payrollReview = target.closest('[data-payroll-review]');
  if (payrollReview) openPayrollReview(payrollReview.dataset.payrollReview);
  const removeLineItem = target.closest('[data-line-item-remove]');
  if (removeLineItem) {
    const dialog = document.querySelector('#payroll-review-dialog');
    const payslipId = dialog.dataset.payslipId;
    apiRequest(`/payroll/payslips/${encodeURIComponent(payslipId)}/line-items/${encodeURIComponent(removeLineItem.dataset.lineItemRemove)}`, {
      method: 'DELETE'
    }).then(async () => {
      await loadPayroll();
      openPayrollReview(payslipId);
      notify('Adjustment removed.');
    }).catch(error => notify(`Could not remove adjustment: ${error.message}`, true));
  }

  const photoAction = target.closest('[data-photo-action]');
  if (photoAction) {
    const entry = state.flagged.find(item => String(item.id) === photoAction.closest('tr').dataset.id);
    if (entry) openPhotos(entry.id, `${entry.name}, ${formatDate(entry.date)}`);
  }
  const dashboardPhoto = target.closest('[data-dashboard-photo]');
  if (dashboardPhoto) openPhotos(dashboardPhoto.dataset.dashboardPhoto, dashboardPhoto.dataset.title);

  const closeButton = target.closest('[data-close-dialog]');
  if (closeButton) closeButton.closest('dialog').close();

  const filter = target.closest('[data-filter]');
  if (filter) {
    const group = filter.closest('[data-filter-group]');
    group.querySelectorAll('.filter').forEach(button => button.classList.toggle('active', button === filter));
    applyFilter(group);
  }

  const cashAction = target.closest('[data-cash-action]');
  if (cashAction) {
    const id = cashAction.dataset.id;
    const status = cashAction.dataset.cashAction;
    closeCashMenu();
    apiRequest(`/cash-advances/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } })
      .then(async () => {
        await loadCash();
        updateCashAdvanceLimit();
        notify(`Cash advance ${status.toLowerCase()}.`);
      })
      .catch(error => notify(error.message, true));
  }
});

document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-menu-toggle]');
  if (toggle) {
    const wasOpen = toggle.getAttribute('aria-expanded') === 'true';
    closeCashMenu();
    if (!wasOpen) openCashMenu(toggle);
    return;
  }
  if (!document.querySelector('#cash-menu').contains(event.target)) closeCashMenu();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeCashMenu(); });
window.addEventListener('resize', closeCashMenu);
window.addEventListener('scroll', closeCashMenu, true);

/* ------------------------------- forms -------------------------------- */

document.querySelector('#day-picker').addEventListener('change', event => {
  if (event.currentTarget.value) refresh(() => loadDay(event.currentTarget.value));
});
document.querySelector('#day-today').addEventListener('click', () => refresh(() => loadDay(manilaToday())));

document.querySelector('#staff-form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  if (values.get('role') === 'Admin' && !window.confirm('Create an Admin account? Admins have full access to payroll and staff accounts, and are not tracked in attendance or payroll.')) return;
  const nameParts = String(values.get('name')).trim().split(/\s+/).filter(Boolean);
  if (nameParts.length < 2) {
    notify('Enter both a first and last name.', true);
    return;
  }
  const firstName = nameParts.shift();
  const lastName = nameParts.pop();
  const middleName = nameParts.join(' ');
  try {
    await apiRequest('/employees', {
      method: 'POST',
      body: {
        firstName, middleName, lastName,
        username: values.get('username'),
        email: values.get('email'),
        pin: values.get('pin'),
        role: values.get('role'),
        department: String(values.get('department') || '').trim(),
        jobPosition: String(values.get('position') || '').trim() || (values.get('role') === 'Admin' ? 'Administrator' : ''),
        hourlyRate: String(values.get('rate') || '').trim() === '' ? undefined : Number(values.get('rate'))
      }
    });
  } catch (error) {
    notify(`Could not create employee: ${error.message}`, true);
    return;
  }
  form.reset();
  form.elements.role.value = 'Staff';
  form.closest('dialog').close('save');
  await refresh(loadEmployees, loadDay);
  notify('Employee account saved to the database.');
});

/* Payroll review dialog: add an earning or deduction to a draft payslip.
   (This used to be registered inside the Add Staff handler, so it only worked after a staff account
   had been created in the same page session.) */
document.querySelector('#payroll-review-form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'add') return;
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const dialog = form.closest('dialog');
  const payslipId = dialog.dataset.payslipId;
  try {
    await apiRequest(`/payroll/payslips/${encodeURIComponent(payslipId)}/line-items`, {
      method: 'POST',
      body: {
        item_type: values.get('type'),
        description: values.get('description'),
        amount: Number(values.get('amount')),
        is_recurring: form.elements.is_recurring.checked
      }
    });
    form.reset();
    document.querySelector('#payroll-review-error').hidden = true;
    await loadPayroll();
    openPayrollReview(payslipId);
    notify('Payroll adjustment saved.');
  } catch (error) {
    // The page banner sits behind an open dialog, so show the reason inside the dialog.
    const box = document.querySelector('#payroll-review-error');
    box.textContent = `Could not save adjustment: ${error.message}`;
    box.hidden = false;
    notify(`Could not save adjustment: ${error.message}`, true);
  }
});

document.querySelector('#cash-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const [cutoffStart, cutoffEnd] = String(values.get('cutoff')).split('|');
  try {
    await apiRequest('/cash-advances', {
      method: 'POST',
      body: {
        userId: Number(values.get('staffName')),
        amount: Number(values.get('amount')),
        dateGranted: values.get('dateGranted'),
        cutoffStart, cutoffEnd,
        notes: String(values.get('notes') || '').trim()
      }
    });
  } catch (error) {
    notify(error.message, true);
    return;
  }
  form.reset();
  await refresh(loadCash, loadCutoffs);
  updateCashAdvanceLimit();
  notify('Cash advance saved as pending.');
});
document.querySelector('#cash-search').addEventListener('input', () => applyFilter(document.querySelector('[data-filter-group="cash"]')));
document.querySelector('#cash-staff').addEventListener('change', updateCashAdvanceLimit);
document.querySelector('#cash-cutoff').addEventListener('change', updateCashAdvanceLimit);

document.querySelector('#policy-form').addEventListener('submit', async event => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  try {
    const saved = await apiRequest('/policy', {
      method: 'PUT',
      body: {
        shiftStart: values.get('shiftStart'),
        graceMinutes: Number(values.get('gracePeriod')),
        lateRule: String(values.get('lateRule')).trim(),
        undertimeRule: String(values.get('undertimeRule')).trim(),
        standardShift: Number(values.get('standardShift')),
        overtimeAfterHours: Number(values.get('otAfter')),
        otMultiplier: Number(values.get('otMultiplier')),
        effectiveDate: values.get('effectiveDate')
      }
    });
    await loadPolicies();
    notify(`Policy version v${saved.version} saved.`);
  } catch (error) {
    notify(`Could not save the policy: ${error.message}`, true);
  }
});

document.querySelector('#review-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const decision = event.submitter?.value;
  if (decision === 'cancel') {
    form.closest('dialog').close('cancel');
    return;
  }
  const remarks = form.elements.remarks.value.trim();
  const id = form.closest('dialog').dataset.recordId;
  const entry = state.flagged.find(item => String(item.id) === id);
  if (!entry || !['approve', 'reject'].includes(decision)) return;
  if (!remarks) {
    form.elements.remarks.setCustomValidity('Enter remarks before saving the decision.');
    form.elements.remarks.reportValidity();
    return;
  }
  form.elements.remarks.setCustomValidity('');
  if (decision === 'approve' && !entry.timeOut && !form.elements.timeOut.value) {
    notify('Enter the correct Time Out before approving this entry.', true);
    return;
  }
  try {
    await apiRequest(`/attendance/${encodeURIComponent(id)}/review`, {
      method: 'PATCH',
      body: {
        decision: decision === 'approve' ? 'Approved' : 'Rejected',
        notes: remarks,
        timeOut: entry.timeOut ? undefined : form.elements.timeOut.value || undefined
      }
    });
  } catch (error) {
    notify(`Could not save the decision: ${error.message}`, true);
    return;
  }
  form.closest('dialog').close(decision);
  await refresh(loadFlagged, () => loadDay(state.day?.date), loadPayroll);
  notify(`Attendance entry ${decision === 'approve' ? 'approved' : 'rejected'}.`);
});

document.querySelector('#print').addEventListener('click', printPayrollRegister);
document.querySelector('#print-payslip').addEventListener('click', () => {
  document.body.classList.add('print-payslip');
  window.print();
});
window.addEventListener('afterprint', () => {
  document.body.classList.remove('print-payslip', 'print-payroll');
  document.querySelector('#payroll-print').hidden = true;
});

/* ------------------------------- startup ------------------------------ */

async function restoreSession() {
  if (!sessionStorage.getItem(TOKEN_KEY)) return;
  const loginError = document.querySelector('#login-error');
  try {
    const me = await apiRequest('/auth/me');
    if (me.account_role !== 'Admin') throw new Error('This session is not an admin session.');
    await loadAll();
    document.querySelector('#login').hidden = true;
    document.querySelector('#app').hidden = false;
  } catch (error) {
    sessionStorage.removeItem(TOKEN_KEY);
    loginError.textContent = `Your session could not be restored: ${error.message}`;
    loginError.hidden = false;
  }
}
renderStaff();
renderPayroll();
restoreSession();
try {
  const notice = sessionStorage.getItem('sc_login_notice');
  if (notice) {
    sessionStorage.removeItem('sc_login_notice');
    const box = document.querySelector('#login-error');
    box.textContent = notice; box.hidden = false;
  }
} catch { /* storage unavailable */ }

function showToday() {
  const now = new Date();
  const date = now.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const time = now.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  document.querySelector('#today').textContent = `${date} · ${time}`;
}
showToday();
setInterval(showToday, 1000);

/* ------------------------------ SOP management ------------------------ */

function openSopDialog(sop) {
  const dialog = document.querySelector('#sop-dialog');
  const form = document.querySelector('#sop-form');
  form.reset();
  dialog.dataset.sopId = sop ? sop.id : '';
  document.querySelector('#sop-dialog-title').textContent = sop ? `Edit SOP (${sop.version})` : 'New SOP';
  if (sop) {
    form.elements.title.value = sop.title;
    form.elements.body.value = sop.body || '';
    form.elements.status.value = sop.status === 'draft' ? 'draft' : 'published';
  }
  dialog.showModal();
}
document.querySelector('#sop-new').addEventListener('click', () => openSopDialog(null));
document.querySelector('#sop-rows').addEventListener('click', event => {
  const button = event.target.closest('[data-sop-edit]');
  if (!button) return;
  const sop = state.sops.find(item => String(item.id) === button.dataset.sopEdit);
  if (sop) openSopDialog(sop);
});
document.querySelector('#sop-form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  const form = event.currentTarget;
  const dialog = form.closest('dialog');
  const values = new FormData(form);
  const id = dialog.dataset.sopId;
  try {
    await apiRequest(id ? `/sops/${id}` : '/sops', {
      method: id ? 'PUT' : 'POST',
      body: {
        title: String(values.get('title')).trim(),
        body: String(values.get('body')).trim(),
        status: values.get('status')
      }
    });
  } catch (error) {
    notify(`Could not save SOP: ${error.message}`, true);
    return;
  }
  dialog.close('save');
  await refresh(loadSops);
  notify(id ? 'SOP updated.' : 'SOP created.');
});

/* ------------------------------ staff account actions ----------------- */

document.querySelector('#staff-rows').addEventListener('click', async event => {
  const button = event.target.closest('[data-staff-act]');
  if (!button) return;
  const person = state.staff.find(item => item.id === button.dataset.id);
  if (!person) return;
  const act = button.dataset.staffAct;

  if (act === 'pin') {
    const dialog = document.querySelector('#pin-dialog');
    document.querySelector('#pin-form').reset();
    dialog.dataset.userId = person.id;
    document.querySelector('#pin-dialog-title').textContent = `Reset PIN: ${person.name}`;
    dialog.showModal();
    return;
  }

  if (act === 'promote') {
    openPromoteDialog(person);
    return;
  }

  const actions = {
    deactivate: { url: `/employees/${person.id}/deactivate`, done: `${person.name} was deactivated and can no longer log in.`,
      confirm: `Deactivate ${person.name}? They will be unable to log in. Their attendance and payroll history is kept.` },
    reactivate: { url: `/employees/${person.id}/reactivate`, done: `${person.name} was reactivated.` },
    unlock: { url: `/auth/users/${person.id}/unlock`, done: `${person.name}'s account was unlocked.` }
  };
  const action = actions[act];
  if (!action) return;
  if (action.confirm && !window.confirm(action.confirm)) return;
  button.disabled = true;
  try {
    await apiRequest(action.url, { method: 'PATCH' });
  } catch (error) {
    button.disabled = false;
    notify(`Could not update account: ${error.message}`, true);
    return;
  }
  await refresh(loadEmployees, loadDay);
  notify(action.done);
});

document.querySelector('#pin-form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  const form = event.currentTarget;
  const dialog = form.closest('dialog');
  const pin = String(new FormData(form).get('pin') || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    notify('PIN must be 4 to 6 digits.', true);
    return;
  }
  const person = state.staff.find(item => item.id === dialog.dataset.userId);
  try {
    await apiRequest(`/employees/${dialog.dataset.userId}/pin`, { method: 'PATCH', body: { pin } });
  } catch (error) {
    notify(`Could not reset PIN: ${error.message}`, true);
    return;
  }
  form.reset();
  dialog.close('save');
  notify(`PIN reset for ${person ? person.name : 'the account'}. Give them the new PIN privately.`);
});

/* ------------------------------ time-in schedule ---------------------- */

document.querySelector('#schedule-form').addEventListener('submit', async event => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  try {
    await apiRequest('/schedules', {
      method: 'POST',
      body: {
        effectiveFrom: values.get('effectiveFrom'),
        effectiveTo: values.get('effectiveTo') || null,
        timeInOpens: values.get('timeInOpens'),
        regularTimeOut: values.get('regularTimeOut') || null,
        otGraceMinutes: Number(values.get('otGrace'))
      }
    });
  } catch (error) {
    notify(`Could not save the schedule: ${error.message}`, true);
    return;
  }
  await loadSchedules();
  notify('Schedule saved.');
});
document.querySelector('#schedule-rows').addEventListener('click', async event => {
  const button = event.target.closest('[data-schedule-del]');
  if (!button) return;
  if (!window.confirm('Remove this schedule? Earlier attendance records are not changed.')) return;
  try {
    await apiRequest(`/schedules/${button.dataset.scheduleDel}`, { method: 'DELETE' });
  } catch (error) {
    notify(`Could not remove the schedule: ${error.message}`, true);
    return;
  }
  await loadSchedules();
  notify('Schedule removed.');
});

/* ------------------------------ promotions and pay changes ------------ */

async function openPromoteDialog(person) {
  const dialog = document.querySelector('#promote-dialog');
  const form = document.querySelector('#promote-form');
  form.reset();
  dialog.dataset.userId = person.id;
  dialog.dataset.position = person.position;
  dialog.dataset.rate = String(person.rate);
  dialog.dataset.role = person.role;
  document.querySelector('#promote-title').textContent = `Promote / Edit: ${person.name}`;
  document.querySelector('#promote-current').textContent = `Current: ${person.position || 'no position'}, PHP ${formatAmount(person.rate)} per hour, ${person.role}`;
  form.elements.position.value = person.position;
  form.elements.rate.value = Number(person.rate) || '';
  form.elements.role.value = person.role === 'Admin' ? 'Admin' : 'Staff';
  form.elements.effectiveDate.value = manilaToday();
  form.elements.effectiveDate.max = manilaToday();
  document.querySelector('#promote-history').innerHTML = '<tr><td colspan="5">Loading history...</td></tr>';
  dialog.showModal();
  await loadPromotionHistory(person.id);
}

async function loadPromotionHistory(userId) {
  const body = document.querySelector('#promote-history');
  try {
    const result = await apiRequest(`/employees/${userId}/promotions`);
    const rows = result.data || [];
    body.innerHTML = rows.length
      ? rows.map(item => `<tr><td>${escapeHtml(formatDate(item.effectiveFrom))}</td><td>${escapeHtml(item.jobPosition || '--')}</td><td>${item.hourlyRate != null ? 'PHP ' + formatAmount(item.hourlyRate) : '--'}</td><td>${escapeHtml(item.role || '--')}</td><td>${escapeHtml(item.reason || '')}${item.changedBy ? `<br><small>by ${escapeHtml(item.changedBy)}</small>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="5">No changes recorded yet.</td></tr>';
  } catch (error) {
    body.innerHTML = '<tr><td colspan="5">History is not available yet.</td></tr>';
  }
}

document.querySelector('#promote-form').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  const form = event.currentTarget;
  const dialog = form.closest('dialog');
  const values = new FormData(form);
  const body = { effectiveDate: values.get('effectiveDate'), reason: String(values.get('reason') || '').trim() };
  const position = String(values.get('position') || '').trim();
  const rate = Number(values.get('rate'));
  const role = values.get('role');
  if (position && position !== dialog.dataset.position) body.jobPosition = position;
  if (rate > 0 && rate !== Number(dialog.dataset.rate)) body.hourlyRate = rate;
  if (role && role !== dialog.dataset.role) body.role = role;
  if (!body.jobPosition && !body.hourlyRate && !body.role) {
    notify('Change at least one of position, hourly rate or role.', true);
    return;
  }
  if (body.role === 'Admin' && !window.confirm('Make this account an Admin? Admins have full access to payroll and staff accounts, and are not tracked in attendance or payroll.')) return;
  try {
    await apiRequest(`/employees/${dialog.dataset.userId}/promotions`, { method: 'POST', body });
  } catch (error) {
    notify(`Could not save the change: ${error.message}`, true);
    return;
  }
  dialog.close('save');
  await refresh(loadEmployees, loadDay);
  notify('Change saved. Press Compute on the Payroll page to update open draft payslips.');
});


/* ------------------------------ Maintenance ---------------------------- */

async function loadDepartments() {
  try {
    const result = await apiRequest('/employees/departments');
    state.departments = Array.isArray(result.data) ? result.data : [];
  } catch (error) {
    state.departments = [];
  }
  const select = document.querySelector('#staff-form [name="department"]');
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="">No department</option>' + state.departments.map(name =>
    `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  if (state.departments.includes(current)) select.value = current;
}

async function loadMaintenance() {
  const [rates, positions, departments] = await Promise.all([
    apiRequest('/maintenance/rates'), apiRequest('/maintenance/positions'), apiRequest('/maintenance/departments')
  ]);
  state.maintenance.rates = rates.data || [];
  state.maintenance.positions = positions.data || [];
  state.maintenance.departments = departments.data || [];
  renderRates();
  renderNameList('positions');
  renderNameList('departments');
  const form = document.querySelector('#rates-form');
  if (!form.elements.effectiveFrom.value) form.elements.effectiveFrom.value = manilaToday();
  if (!document.querySelector('#rate-brackets').children.length) {
    const current = state.maintenance.rates.find(item => item.status === 'Current') || state.maintenance.rates[0];
    if (current) fillRateForm(current.rates);
  }
}

const pctText = value => `${Number((Number(value) * 100).toFixed(4))}%`;
const toPct = value => Number((Number(value) * 100).toFixed(4));
const fromPct = value => Number((Number(value) / 100).toFixed(6));

function bracketRowHtml(bracket = { over: '', base: '', rate: '' }) {
  const rate = bracket.rate === '' ? '' : toPct(bracket.rate);
  return `<div class="bracket-row"><label class="field">Over (PHP)<input data-b="over" type="number" min="0" step="any" value="${escapeHtml(bracket.over)}" required></label><label class="field">Base tax (PHP)<input data-b="base" type="number" min="0" step="any" value="${escapeHtml(bracket.base)}" required></label><label class="field">Rate on excess (%)<input data-b="rate" type="number" min="0" max="100" step="any" value="${escapeHtml(rate)}" required></label><button class="action-button" type="button" data-bracket-remove>Remove</button></div>`;
}

function fillRateForm(rates) {
  const form = document.querySelector('#rates-form');
  const set = (name, value, percent = false) => { form.elements[name].value = percent ? toPct(value) : value; };
  set('sss.employeeRate', rates.sss.employeeRate, true);
  set('sss.creditStep', rates.sss.creditStep);
  set('sss.minMonthlyCredit', rates.sss.minMonthlyCredit);
  set('sss.maxMonthlyCredit', rates.sss.maxMonthlyCredit);
  set('philhealth.totalRate', rates.philhealth.totalRate, true);
  set('philhealth.minMonthlyBase', rates.philhealth.minMonthlyBase);
  set('philhealth.maxMonthlyBase', rates.philhealth.maxMonthlyBase);
  set('pagibig.lowSalaryCeiling', rates.pagibig.lowSalaryCeiling);
  set('pagibig.maxMonthlyBase', rates.pagibig.maxMonthlyBase);
  set('pagibig.lowSalaryRate', rates.pagibig.lowSalaryRate, true);
  set('pagibig.highSalaryRate', rates.pagibig.highSalaryRate, true);
  document.querySelector('#rate-brackets').innerHTML = rates.tax.brackets.map(bracketRowHtml).join('');
}

function readRateForm() {
  const form = document.querySelector('#rates-form');
  const v = name => form.elements[name].value;
  return {
    effectiveFrom: v('effectiveFrom'),
    notes: v('notes'),
    rates: {
      sss: { employeeRate: fromPct(v('sss.employeeRate')), creditStep: v('sss.creditStep'), minMonthlyCredit: v('sss.minMonthlyCredit'), maxMonthlyCredit: v('sss.maxMonthlyCredit') },
      philhealth: { totalRate: fromPct(v('philhealth.totalRate')), minMonthlyBase: v('philhealth.minMonthlyBase'), maxMonthlyBase: v('philhealth.maxMonthlyBase') },
      pagibig: { lowSalaryCeiling: v('pagibig.lowSalaryCeiling'), maxMonthlyBase: v('pagibig.maxMonthlyBase'), lowSalaryRate: fromPct(v('pagibig.lowSalaryRate')), highSalaryRate: fromPct(v('pagibig.highSalaryRate')) },
      tax: {
        brackets: [...document.querySelectorAll('#rate-brackets .bracket-row')].map(row => ({
          over: row.querySelector('[data-b="over"]').value,
          base: row.querySelector('[data-b="base"]').value,
          rate: fromPct(row.querySelector('[data-b="rate"]').value)
        }))
      }
    }
  };
}

function renderRates() {
  const rows = document.querySelector('#rates-rows');
  const badge = { Current: 'green', Upcoming: 'gold' };
  rows.innerHTML = state.maintenance.rates.length
    ? state.maintenance.rates.map(item => {
      const r = item.rates;
      return `<tr><td>${escapeHtml(formatDate(item.effectiveFrom))}</td><td>${escapeHtml(pctText(r.sss.employeeRate))}, credit ${escapeHtml(formatAmount(r.sss.minMonthlyCredit))} to ${escapeHtml(formatAmount(r.sss.maxMonthlyCredit))}</td><td>${escapeHtml(pctText(r.philhealth.totalRate))}, salary ${escapeHtml(formatAmount(r.philhealth.minMonthlyBase))} to ${escapeHtml(formatAmount(r.philhealth.maxMonthlyBase))}</td><td>${escapeHtml(pctText(r.pagibig.lowSalaryRate))} / ${escapeHtml(pctText(r.pagibig.highSalaryRate))}, max ${escapeHtml(formatAmount(r.pagibig.maxMonthlyBase))}</td><td>${escapeHtml(item.savedBy || 'System')}</td><td><span class="badge badge-${badge[item.status] || 'neutral'}">${escapeHtml(item.status)}</span></td><td><button class="action-button" type="button" data-rate-load="${escapeHtml(item.id)}">Use as template</button></td></tr>`;
    }).join('')
    : '<tr><td colspan="7">No rates saved yet. Run the migration, or save a version here.</td></tr>';
}

function renderNameList(kind) {
  const body = document.querySelector(`#${kind}-rows`);
  const list = state.maintenance[kind];
  body.innerHTML = list.length
    ? list.map(item => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.staffCount)}</td><td><span class="badge badge-${item.isActive ? 'green' : 'neutral'}">${item.isActive ? 'Active' : 'Inactive'}</span></td><td><button class="action-button" type="button" data-mtoggle="${kind}" data-id="${escapeHtml(item.id)}" data-active="${item.isActive ? '1' : '0'}">${item.isActive ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')
    : '<tr><td colspan="4">Nothing here yet.</td></tr>';
}

async function refreshAfterListChange() {
  await Promise.all([loadMaintenance(), loadPositions(), loadDepartments()]);
}

document.querySelector('#maintenance').addEventListener('click', async event => {
  const tab = event.target.closest('[data-mtab]');
  if (tab) {
    document.querySelectorAll('[data-mtab]').forEach(button => button.classList.toggle('active', button === tab));
    document.querySelectorAll('.mpanel').forEach(panel => { panel.hidden = panel.id !== `mpanel-${tab.dataset.mtab}`; });
    return;
  }
  if (event.target.closest('#bracket-add')) {
    document.querySelector('#rate-brackets').insertAdjacentHTML('beforeend', bracketRowHtml());
    return;
  }
  const remove = event.target.closest('[data-bracket-remove]');
  if (remove) {
    if (document.querySelectorAll('#rate-brackets .bracket-row').length <= 1) { notify('Keep at least one tax bracket.', true); return; }
    remove.closest('.bracket-row').remove();
    return;
  }
  const load = event.target.closest('[data-rate-load]');
  if (load) {
    const item = state.maintenance.rates.find(entry => String(entry.id) === load.dataset.rateLoad);
    if (item) { fillRateForm(item.rates); notify('Loaded into the form. Change what you need, pick a start date and save.'); }
    return;
  }
  const toggle = event.target.closest('[data-mtoggle]');
  if (toggle) {
    const kind = toggle.dataset.mtoggle;
    const turningOff = toggle.dataset.active === '1';
    const item = state.maintenance[kind].find(entry => String(entry.id) === toggle.dataset.id);
    if (turningOff && item && item.staffCount > 0
      && !window.confirm(`${item.staffCount} staff currently use "${item.name}". They keep it, but it will no longer be offered in dropdowns. Deactivate it?`)) return;
    try {
      await apiRequest(`/maintenance/${kind}/${toggle.dataset.id}`, { method: 'PATCH', body: { isActive: !turningOff } });
      await refreshAfterListChange();
    } catch (error) {
      notify(`Could not update: ${error.message}`, true);
    }
  }
});

document.querySelector('#rates-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    await apiRequest('/maintenance/rates', { method: 'POST', body: readRateForm() });
    await loadMaintenance();
    notify('New rate version saved. Press Compute on the Payroll page to apply it to open draft payslips.');
  } catch (error) {
    notify(`Could not save the rates: ${error.message}`, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelectorAll('#maintenance [data-mlist]').forEach(form => form.addEventListener('submit', async event => {
  event.preventDefault();
  const kind = form.dataset.mlist;
  try {
    await apiRequest(`/maintenance/${kind}`, { method: 'POST', body: { name: form.elements.name.value } });
    form.reset();
    await refreshAfterListChange();
    notify(kind === 'positions' ? 'Position added.' : 'Department added.');
  } catch (error) {
    notify(`Could not add it: ${error.message}`, true);
  }
}));

/* ------------------------------ Add Staff: role-based required fields -- */

// Admin accounts do not clock in or get paid through the system, so position and rate are optional for them.
function syncStaffRoleFields() {
  const form = document.querySelector('#staff-form');
  const isAdmin = form.elements.role.value === 'Admin';
  form.elements.position.required = !isAdmin;
  form.elements.rate.required = !isAdmin;
  form.elements.position.placeholder = isAdmin ? 'Optional for Admin' : 'Position';
  form.elements.rate.placeholder = isAdmin ? 'Optional for Admin' : '0.00';
}
document.querySelector('#staff-form').elements.role.addEventListener('change', syncStaffRoleFields);

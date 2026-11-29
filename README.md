<h1 align="center">Sweet Creatures Attendance and Payroll System</h1>

<p align="center">
  <strong>
    A web-based attendance and payroll platform for a small caf&eacute; business, with photo time-in, flagged-attendance review, government-dues payroll and an offline-capable staff app.
  </strong>
</p>

<p align="center">
  <a href="https://d3qyrpbrdugqq1.cloudfront.net">
    <strong>Live Website</strong>
  </a>
  &nbsp;|&nbsp;
  <a href="https://d3qyrpbrdugqq1.cloudfront.net/staff-index.html">
    <strong>Staff App</strong>
  </a>
</p>

---

<a id="table-of-contents"></a>

# Table of Contents

- [About the Project](#about-the-project)
- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Test Accounts](#test-accounts)
- [User Roles & Permissions](#user-roles--permissions)
- [Usage Guide](#usage-guide)
- [API Overview](#api-overview)
- [Documentation and Test Cases](#documentation-and-test-cases)
- [Deployment and CI/CD](#deployment-and-cicd)
- [Security](#security)
- [Authors](#authors)
- [License](#license)
- [Test Accouts](#test-accounts)
---

<a id="about-the-project"></a>

# About the Project

The **Sweet Creatures Attendance and Payroll System** replaces paper time sheets and manual payroll computation for a small caf&eacute; business. Staff record their attendance with a photo from a phone, the owner reviews anything unusual, and payroll is computed per cut-off with the mandatory government contributions (SSS, PhilHealth, Pag-IBIG) and BIR withholding tax.

The system has two apps that share one backend:

- **Admin app** (`index.html`): used by the owner or manager to manage staff, review attendance, run payroll, handle cash advances and maintain settings.
- **Staff app** (`staff-index.html`): a phone-friendly Progressive Web App (PWA) for time in, break, time out, payslips, cash advances and SOPs. It keeps working offline and syncs later.

Access is controlled by roles: `ADMIN` and `STAFF`.

---

<a id="key-features"></a>

# Key Features

**Attendance**
- Time in, break and time out with a photo for every action
- Offline queue: entries made without a network are synced later, without duplicates, and flagged for review
- Time-in schedule: staff can only time in from the opening time set by the admin
- Flagged attendance review: missed time-outs, offline entries and early time-ins wait for approval
- Overtime past the regular time-out is held for admin approval before it is paid
- Attendance logs with filters (date range, department, position, status, absences)

**Payroll**
- Payroll cut-offs with one payslip per staff member
- Mandatory government deductions on every payslip: SSS, PhilHealth, Pag-IBIG and BIR withholding tax
- Late and undertime deductions, overtime pay, manual earnings and deductions, recurring items
- Pay by effective date: promotions and raises are paid at the right rate for each day
- Finalize safeguards: unresolved flagged attendance, ungenerated payslips, below-minimum-wage rates and negative net pay all block finalizing
- Printable payroll register and payslips
- Cash advances with an approval step, a maximum limit and automatic repayment through payroll

**Administration**
- Staff management: add staff, reset PIN, deactivate or reactivate, unlock, promote or change pay
- **Maintenance page** (admin only): government contribution rates with effective dates, positions and departments
- Attendance policy versions (grace period, shift start, overtime rule)
- SOP management with draft and published versions
- Role-based access, PIN lockout after 5 wrong attempts

---

<a id="tech-stack"></a>

# Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | HTML, CSS, JavaScript (admin app and staff PWA with a service worker) |
| Backend | Node.js, Express |
| Database | MySQL 8.4 (Amazon RDS) |
| Authentication | PIN with bcrypt hashing, JSON Web Tokens (12 hours), role checks |
| Hosting | Amazon S3 + CloudFront (web), ECS Fargate behind an Application Load Balancer (API) |
| Delivery | Docker, Amazon ECR, GitHub Actions (OIDC sign-in to AWS) |
| Tools | Git, GitHub, GitHub Desktop, VS Code, AWS CloudShell |

---

<a id="system-architecture"></a>

# System Architecture

```text
Browser / Phone
      |
 CloudFront (HTTPS)
   |-- default  -> S3 bucket (admin app, staff app)
   |-- /api/*   -> Application Load Balancer -> ECS Fargate (Node.js API) -> RDS MySQL
```

Region: `ap-southeast-2` (Sydney). The full design, the reasons behind each choice and the differences from the original design are in `docs/AWS-SETUP-AND-RATIONALE.md`.

---

<a id="project-structure"></a>

# Project Structure

```bash
.
├── .github/workflows/deploy.yml     # CI/CD pipeline (deploys only from main)
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── db/schema.sql                # Used by the one-time database setup
│   └── src/
│       ├── server.js                # Express app and route mounting
│       ├── config/db.js             # MySQL connection pool
│       ├── middleware/authMiddleware.js
│       ├── routes/                  # auth, employees, attendance, payroll, schedules, maintenance, misc
│       ├── controllers/
│       ├── services/                # attendance, payroll, statutory dues, rates, positions, departments, ...
│       ├── scripts/                 # migrate.js, seedDemo.js, createAdmin.js, initDb.js
│       └── utils/                   # time and HTTP helpers
├── frontend/
│   ├── index.html, app.js, styles.css          # Admin app
│   ├── staff-index.html, staff-app.js,
│   │   staff-api.js, staff-sw.js, staff-style.css   # Staff PWA
│   └── title-case.js, assets/
├── database/
│   ├── schema.sql                   # Full schema (local setup)
│   └── migrations/
├── docs/                            # Project documents (see Documentation and Test Cases)
├── docker-compose.yml               # Local MySQL + API
└── README.md
```

---

<a id="getting-started"></a>

# Getting Started

## Prerequisites

- Node.js `20+` and npm
- Docker Desktop (easiest way to run MySQL locally), or your own MySQL 8 server
- Git

## Option A: Run everything with Docker (recommended)

```bash
git clone https://github.com/mochizuko/Sweet-Creatures-Employee-Attendance-Management-System.git
cd Sweet-Creatures-Employee-Attendance-Management-System
docker compose up --build
```

When both containers are running:

```bash
# in a second terminal: apply the latest schema changes, then load demo data
docker compose exec api node src/scripts/migrate.js
docker compose exec -e SEED_STAFF_PIN=<choose 4-6 digits> api node src/scripts/seedDemo.js
```

Open `http://localhost:5000` for the admin app and `http://localhost:5000/staff-index.html` for the staff app.

## Option B: Run the API without Docker

1. Create a MySQL database named `sweet_creatures` and run `database/schema.sql` on it. The file starts with `DROP TABLE` statements, so only use an empty database.
2. In `backend`, create a `.env` file (see the table below).
3. Install and start:

```bash
cd backend
npm ci
node src/scripts/migrate.js
npm start
```

## Environment variables

| Variable | Purpose | Example |
| --- | --- | --- |
| `DB_HOST` | Database host | `localhost` |
| `DB_USER` | Database user | `root` |
| `DB_PASSWORD` | Database password | (your own) |
| `DB_NAME` | Database name | `sweet_creatures` |
| `JWT_SECRET` | Secret used to sign login tokens | (long random text) |
| `JWT_EXPIRES_IN` | Token lifetime | `12h` |
| `MAX_PIN_ATTEMPTS` | Wrong PINs before lockout | `5` |
| `PORT` | API port | `5000` |

> Never commit a `.env` file or real credentials to GitHub.

## Create an admin account

```bash
cd backend
node src/scripts/createAdmin.js <username> <email> <4-6 digit pin>
```

## After every schema change

Run `node src/scripts/migrate.js` once. It is safe to run again. The migration also creates the Maintenance tables and seeds the default contribution rates, positions and departments.

---

<a id="test-accounts"></a>

# Test Accounts

Login credentials are **not stored in this repository**. The admin username and PIN, and the shared PIN for the demo staff accounts, are given to the evaluator separately.

Demo staff (created by `seedDemo.js`): Kaye, Lysa, Trishia and Grace.

---

<a id="user-roles--permissions"></a>

# User Roles & Permissions

| Feature / Access | ADMIN | STAFF |
| --- | :---: | :---: |
| Log in | Yes | Yes |
| Time in, break, time out (own) | No | Yes |
| View own attendance log, payslips, cash advances | No | Yes |
| View published SOPs | Yes | Yes |
| Manage staff accounts (add, PIN reset, deactivate, unlock, promote) | Yes | No |
| Review flagged attendance, approve overtime | Yes | No |
| Compute and finalize payroll, print register | Yes | No |
| Cash advances (create, approve) | Yes | View own |
| Attendance policy, time-in schedule, SOP management | Yes | No |
| Maintenance (contribution rates, positions, departments) | Yes | No |

- `ADMIN` has full access to the admin app and all management endpoints.
- `STAFF` accounts are redirected to the staff app after login and can only reach their own records. Calling an admin endpoint with a staff token returns `403`.

---

<a id="usage-guide"></a>

# Usage Guide

## Staff workflow

1. Open the staff app and log in with your username and PIN.
2. Time In and take a photo. Use Break Start, Break End and Time Out the same way.
3. Check your attendance log, payslips, cash advances and SOPs.
4. If there is no network, keep using the app. Entries sync when the connection returns.

## Admin workflow

1. Log in and open the Dashboard.
2. **Staff:** add staff, reset PINs, promote or change pay.
3. **Flagged Attendance:** approve or reject flagged entries and overtime.
4. **Payroll:** choose a cut-off, Compute, review payslips and adjustments, Finalize, then Print the payroll register.
5. **Cash Advances:** create and approve advances. Approved amounts are deducted automatically.
6. **Maintenance:** update government contribution rates, positions and departments when they change.

---

<a id="api-overview"></a>

# API Overview

The backend is an Express REST API. All routes except `/health` and login require a bearer token.

| Route group | Description |
| --- | --- |
| `/health` | Health check used by the load balancer |
| `/api/auth` | Login, current user, unlock |
| `/api/employees` | Staff accounts, positions and departments lists, promotions (admin) |
| `/api/attendance` | Time in/out, flagged items, logs, review |
| `/api/payroll` | Cut-offs, generate, finalize, payslips, line items |
| `/api/policy` | Attendance policy versions |
| `/api/schedules` | Time-in schedule |
| `/api/cash-advances` | Cash advances |
| `/api/sops` | SOP documents |
| `/api/maintenance` | Contribution rates, positions, departments (admin only) |

Full request and response details: `docs/API-INTEGRATION.md`.

---

<a id="documentation-and-test-cases"></a>

# Documentation and Test Cases

| Document | Path in this repository |
| --- | --- |
| **Test cases and logs (TC, from log-in to report generation)** | [`docs/TEST-CASES-AND-LOGS.md`](docs/TEST-CASES-AND-LOGS.md) |
| API integration | [`docs/API-INTEGRATION.md`](docs/API-INTEGRATION.md) |
| AWS setup and rationale | [`docs/AWS-SETUP-AND-RATIONALE.md`](docs/AWS-SETUP-AND-RATIONALE.md) |
| CI/CD process | [`docs/CICD-PROCESS.md`](docs/CICD-PROCESS.md) |
| Live site notes | [`docs/LIVE-SITE.md`](docs/LIVE-SITE.md) |


The test case document lists every test case with its steps, expected result, status (`PASS`, `FAIL`, `TO RUN`, `NOT RUN`) and evidence, followed by the deployment log and the incident log.

---

<a id="deployment-and-cicd"></a>

# Deployment and CI/CD

- Work on a branch and open a pull request into `main`. The `Check code` job must be green.
- Merging to `main` deploys: the backend image is built, pushed to Amazon ECR and rolled out to ECS Fargate, and the frontend is synced to S3 with a CloudFront invalidation. Deploy jobs are skipped on pull requests.
- If a change alters the database, run `node src/scripts/migrate.js` as a one-off ECS task after the backend deploy is green.
- To roll back, revert the merged pull request and merge the revert. Never force-push `main`.

Details: `docs/CICD-PROCESS.md`.

---

<a id="security"></a>

# Security

**In place**
- PINs are stored as bcrypt hashes and are never returned by the API
- JSON Web Tokens expire after 12 hours; every protected route checks the token and the role
- Accounts lock after 5 wrong PINs; deactivated accounts cannot log in
- Staff can only read their own attendance, payslips and cash advances
- Database and secrets are private (RDS in private subnets, Secrets Manager); AWS sign-in from GitHub uses OIDC, not stored keys

**Known limitations and planned hardening**
- Lock the load balancer so it only accepts traffic from CloudFront
- Add rate limiting and security headers (`helmet`), and restrict CORS
- Remove or protect the public `/api/test-db` endpoint
- Use one identical login error message so usernames cannot be guessed
- Add CloudWatch alarms and automated tests to the pipeline

> Never reuse demo or development credentials in production. Government contribution rates in the Maintenance page are estimates and should be checked against the official SSS, PhilHealth, Pag-IBIG and BIR tables.

---

<a id="authors"></a>

# Authors

**Group 7, BSIS 3C-M, Technological University of the Philippines (IS393, Information Assurance and Security 1)**

| Name | Role |
| --- | --- |
| Tumanan, Lance Amwel B. | Team Lead, Deployment and CI/CD |
| (add full name) | (add role) |
| (add full name) | (add role) |
| (add full name) | (add role) |
| (add full name) | (add role) |

---

<a id="license"></a>

# License

This project is intended for academic use. All rights remain with the project authors unless stated otherwise.

<a id="test-accounts"></a>

# Test Accounts

**Admin app:** https://d3qyrpbrdugqq1.cloudfront.net
**Staff app:** https://d3qyrpbrdugqq1.cloudfront.net/staff-index.html

Both apps use the same login page. Staff accounts are sent to the staff app automatically.

| Role | Username | PIN |
| --- | --- | --- |
| Admin | `<admin@master1#>` | `<040224>` |
| Staff (Barista) | `kaye` | `<654321>` |
| Staff (Cashier) | `lysa.pido` | `<123654>` |
| Staff (Kitchen Staff) | `trishia` | `<123654>` |
| Staff (Barista) | `grace` | `<123654>` |

> These are demo accounts with demo data only. A wrong PIN 5 times locks an account. The admin can unlock it from the Staff page.
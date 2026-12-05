# Test Cases and Logs

Sweet Creatures Attendance and Payroll System, deployed on AWS (ap-southeast-2).
Prepared: November 26, 2026. Revised: December 5, 2026 (revision phase: payroll with government dues, Maintenance page, full test flow from log-in to report). Environment: live site https://d3qyrpbrdugqq1.cloudfront.net

## How to read this document
- **Summary:** 87 test cases. 84 PASS, 3 NOT RUN (TC-58, TC-59, TC-73), 0 TO RUN, 0 FAIL (last updated 2026-12-05).
- **Section 1** lists the test cases in the order a user meets the system: log in, staff, attendance, payroll, cash advances, policy and SOP, maintenance, reports, then security and CI/CD. The **Result** column uses:
  - `PASS`: run on the live site and the expected result was seen. `PASS (observed)` means it was seen working during deployment, as noted in the log.
  - `FAIL`: run and the expected result was not seen. Describe what happened in the Evidence column and record the fix in the incident log (Section 3).
  - `TO RUN`: the test is defined but its result has not been recorded yet. Run it on the live site, then replace `TO RUN` with `PASS` or `FAIL`, add the date, and attach a screenshot name in the Evidence column.
  - `NOT RUN`: skipped, with the reason given.
- **Before you run TC-52 to TC-86:** deploy the Maintenance update and run the migration task (it creates the rate, position and department tables). Use demo data only.
- **Section 2** is the deployment and pipeline log (real command output and timestamps).
- **Section 3** is the incident log (problems found and how each was fixed).

## 1. Test cases

### Authentication and accounts
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-01 | Admin login | Open the site, enter admin username and PIN | Dashboard opens | PASS (observed) | Admin dashboard loaded on the live site |
| TC-02 | Wrong PIN | Log in with a wrong PIN | Message "Invalid username or PIN" with attempts left | PASS | Live site, 2026-11-26 |
| TC-03 | Account lockout | Enter a wrong PIN 5 times for a demo account | Account locked, login returns "Account is locked" | PASS | Result reported by the team lead on 2026-12-05. |
| TC-04 | Admin unlock | Staff page, Unlock on the locked account | Status becomes Active, user can log in | PASS | Result reported by the team lead on 2026-12-05. |
| TC-05 | Staff login | Log in as a demo staff on the admin login page | Redirected to the staff app | PASS (observed) | Staff app used for photo upload test |
| TC-06 | Deactivated account | Deactivate a demo staff, then try to log in as them | Login refused with "Account is deactivated" | PASS | Live site, 2026-11-26. Deactivated account refused at login |

### Staff management
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-07 | Staff list from database | Open Staff page | Demo staff (Kaye, Lysa, Trishia, Grace) listed with status | PASS (observed) | Staff list loaded |
| TC-08 | Add staff | Add Staff, fill the form (choose the department and position from the dropdowns), save | New account appears in the list with the chosen department and position | PASS | Result reported by the team lead on 2026-12-05. |
| TC-09 | Admin PIN reset | Staff page, Reset PIN, enter 4 to 6 digits | Success message. New PIN works at login, old one does not | PASS | Live site, 2026-11-26. PIN reset by admin, login with new PIN |
| TC-10 | Deactivate and reactivate | Deactivate (confirm), then Reactivate | Status changes Inactive then Active. History is kept | PASS | Live site, 2026-11-26. Deactivate then reactivate |
| TC-11 | PIN validation | Reset PIN with 3 digits or letters | Rejected with "PIN must be 4 to 6 digits" | PASS | Live site, 2026-11-26. Short PIN rejected |

### Attendance
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-12 | Dashboard summary | Open the admin dashboard | Present Today shows "n / 4" for the 4 demo staff | PASS (observed) | Showed 0 / 4 before any time-in |
| TC-13 | Time in with photo | Staff app, Time In, take photo | Record saved, photo visible in admin app | PASS (observed) | Photo upload worked and showed in admin app |
| TC-14 | Duplicate time in | Time In twice on the same day | Second attempt refused ("You already timed in today") | PASS | Live site, 2026-11-26 |
| TC-15 | Break and time out order | Try Time Out during a break | Refused ("Finish your break before timing out") | PASS | Live site, 2026-11-26 |
| TC-16 | Offline entry | Turn off the network, Time In, turn it on, Sync | Entry sent once, appears flagged "Logged while offline" | PASS | Live site, 2026-11-26 |
| TC-17 | Flag review | Flagged page, Approve or Reject an item | Status changes. Approved items count toward payroll | PASS | Live site, 2026-11-26 |
| TC-18 | Missed time out | Leave a shift open past midnight | Next-day record flagged "Missed Time Out" | PASS | Result reported by the team lead on 2026-12-05. |

### Payroll and cash advances
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-19 | Compute payroll | Payroll page, choose cutoff, Compute | One draft payslip per staff with correct totals | PASS | Live site, 2026-11-26 |
| TC-20 | Finalize payroll | Finalize Payslips | Payslips locked. Approved advances marked Deducted | PASS | Live site, 2026-11-26 |
| TC-21 | Staff payslip view | Staff app, Payslips tab after finalizing | Values match the admin payslip (not zero) | PASS | Live site, 2026-11-26 |
| TC-22 | Create cash advance | Cash Advances, add an amount within the limit | Saved as Pending | PASS | Live site, 2026-11-26 |
| TC-23 | Advance over limit | Add an amount above the limit | Refused with the maximum allowed shown | PASS | Live site, 2026-11-26 |
| TC-24 | Approve advance | Approve a Pending advance | Status Approved, staff sees it in the staff app | PASS | Live site, 2026-11-26 |

### Policy and SOP
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-25 | Save policy | Policy page, change grace period, save | New policy version in history | PASS | Result reported by the team lead on 2026-12-05. |
| TC-26 | Create SOP | SOP page, + New SOP, status Published, save | Appears in the SOP table as v1, visible in the staff app | PASS | Live site, 2026-11-26 |
| TC-27 | Draft SOP hidden | Create an SOP with status Draft | Visible to admin only, not in the staff app | PASS | Live site, 2026-11-26 |
| TC-28 | Edit SOP | Edit an SOP and save | Version number increases | PASS | Live site, 2026-11-26 |

### Security and infrastructure
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-29 | HTTPS site | Open the live link | Loads over HTTPS (CloudFront) | PASS (observed) | Live site opened |
| TC-30 | Health check | Open `/health` on the API | `OK`, status 200 | PASS | PowerShell 2026-11-26: /api/test-db returned success True; ALB /health returned OK |
| TC-31 | No token | `GET /api/employees` without a token | `401` | PASS | PowerShell 2026-11-26: GET /api/employees without token returned 401 |
| TC-32 | Wrong role | Call an admin endpoint with a staff token | `403` | PASS | PowerShell 2026-11-26: staff token (grace) on /api/employees returned 403 |
| TC-33 | Data persists | Redeploy the API, reload the site | Data still present (it lives in RDS, not the container) | PASS (observed) | Data showed after force-redeploys |

### Time-in schedule and overtime
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-37 | Save a time-in schedule | Policy page, Time-In Schedule: opens 07:30, From today, Until empty, regular time-out 16:30, Save | Listed as Current (or Upcoming if it starts later) | PASS | Result reported by the team lead on 2026-12-05. |
| TC-38 | Early time-in refused | Staff app, Time In before the opening time (online) | Refused with "Time in opens at 7:30 AM." and no record is created | PASS | Result reported by the team lead on 2026-12-05. |
| TC-39 | Time-in at opening time | Time in at or after 07:30 | Recorded normally | PASS | Result reported by the team lead on 2026-12-05. |
| TC-40 | Offline early time-in | Time in offline before 07:30, then Sync | Saved and flagged "Timed in before opening time" | PASS | Result reported by the team lead on 2026-12-05. |
| TC-41 | Late time-out held as overtime | Time out more than the grace period after the regular time-out | Flagged "Overtime pending approval (n h)". Paid hours stop at the regular time-out | PASS | Result reported by the team lead on 2026-12-05. |
| TC-42 | Approve or reject overtime | Flagged page: approve one overtime item, reject another | Approve adds the overtime hours to the record. Reject keeps the regular hours only | PASS | Result reported by the team lead on 2026-12-05. |
| TC-43 | Newer schedule takes over | Save a second schedule starting later | Earlier dates keep the old opening time. The new one applies from its start date | PASS | Result reported by the team lead on 2026-12-05. |

### Promotions, pay changes and admin accounts
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-44 | Role dropdown | Staff page, Add Staff | Role is a dropdown with Staff and Admin. Choosing Admin and saving asks for confirmation | PASS | Result reported by the team lead on 2026-12-05. |
| TC-45 | Create another admin | Add Staff with Role Admin, confirm, then log in as the new admin | The new admin can open the dashboard | PASS | Result reported by the team lead on 2026-12-05. |
| TC-46 | Promote / Edit | Staff page, Promote / Edit: new position, new rate, effective today, reason, Save | The staff row shows the new position and rate. History lists the change and a starting-values row | PASS | Result reported by the team lead on 2026-12-05. |
| TC-47 | Pay by effective date | Back-date a raise to a day inside the current cutoff, then Compute payroll | Days before the date are paid at the old rate and days from it at the new rate | PASS | Result reported by the team lead on 2026-12-05. |
| TC-48 | Future date refused | Promote with an effective date in the future | Refused: "cannot be in the future" | PASS | Result reported by the team lead on 2026-12-05. |
| TC-49 | Finalized period protected | Promote with an effective date on or before the end of the last finalized cutoff | Refused: payroll for that date is already finalized | PASS | Result reported by the team lead on 2026-12-05. |
| TC-50 | Own admin role protected | Promote / Edit your own account and set the role to Staff | Refused: "You cannot remove your own Admin role." | PASS | Result reported by the team lead on 2026-12-05. |
| TC-51 | Rejected overtime still pays regular hours | Reject an overtime-pending item in Flagged Entries, then Compute payroll | That day is included in payroll with its regular hours only | PASS | Result reported by the team lead on 2026-12-05. |

### Attendance rules: overnight shifts and filters
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-52 | Old open shift does not block time-in | Use a staff account whose last shift from yesterday has no time-out and started more than 16 hours ago. Open the staff app and Time In | Time-in is recorded. The old shift shows as "Missed Time Out" (Pending) when the admin opens Flagged Entries | PASS | Result reported by the team lead on 2026-12-05. |
| TC-53 | Shift past midnight can be closed | Time in late in the evening, then Time Out after midnight (before the end of the next day) | Time-out is saved on the original record. Hours are counted across midnight (no negative or zero hours) | PASS | Result reported by the team lead on 2026-12-05. |
| TC-54 | Stale shift cannot be closed by staff | Try Time Out on a shift that is more than one day old (needs an old open record) | Refused: "This shift is no longer active. Ask an administrator to review it." | PASS | Result reported by the team lead on 2026-12-05. |
| TC-55 | Attendance Logs filters | Attendance Logs page: filter by date range, department, position and status | Only matching rows are shown. Clearing the filters shows all rows again | PASS | Result reported by the team lead on 2026-12-05. |
| TC-56 | Absence search rules | Attendance Logs, status Absent: search with no dates, then with a range longer than 90 days | No dates: "Choose a date or date range to search absences." Over 90 days: "Absent attendance can be searched for up to 90 days at a time." | PASS | Result reported by the team lead on 2026-12-05. |

### Payroll: government dues (SSS, PhilHealth, Pag-IBIG, tax)
Reference calculation used below (current default rates, standard shift 8 hours, 26 working days per month): monthly salary = hourly rate x 8 x 26. SSS = 5% of the monthly salary credit (salary rounded up to the next 500, minimum 5,000, maximum 35,000) divided by 2 for a semi-monthly cut-off. PhilHealth = 5% of the monthly salary (floor 10,000, ceiling 100,000), employee half, divided by 2. Pag-IBIG = 2% of the monthly salary (maximum base 10,000) divided by 2. Withholding tax uses the semi-monthly table on the pay left after those three.

| Hourly rate | Monthly salary | SSS | PhilHealth | Pag-IBIG |
|---|---|---|---|---|
| 90 | 18,720 | 475.00 | 234.00 | 100.00 |
| 95 | 19,760 | 500.00 | 247.00 | 100.00 |
| 100 | 20,800 | 525.00 | 260.00 | 100.00 |

| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-57 | Government lines on a payslip | Payroll page, choose a cut-off with attendance, Compute. Open a payslip | The payslip lists SSS, PhilHealth and Pag-IBIG deduction lines (and Withholding tax when the taxable pay is above the first bracket) | PASS | Result reported by the team lead on 2026-12-05. |
| TC-58 | Hand calculation matches | For one staff member, compare the SSS, PhilHealth and Pag-IBIG lines with the reference table above | Amounts match the table for that hourly rate (to the centavo) | NOT RUN | Not run as of 2026-12-05. |
| TC-59 | No work, no dues | Compute a cut-off where one staff member has no approved attendance | That person's payslip has no SSS, PhilHealth, Pag-IBIG or tax lines | NOT RUN | Not run as of 2026-12-05. |
| TC-60 | Net pay formula | On any computed payslip, add up the lines | Net pay = basic pay + overtime + manual earnings - late/undertime - SSS - PhilHealth - Pag-IBIG - tax - manual deductions - cash advance | PASS | Result reported by the team lead on 2026-12-05. |
| TC-61 | Staff sees the lines | After Finalize, open Payslips in the staff app | The same SSS, PhilHealth, Pag-IBIG and tax lines and the same net pay as the admin payslip | PASS | Result reported by the team lead on 2026-12-05. |

### Payroll: adjustments and finalize safeguards
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-62 | Add a manual earning | Open a draft payslip, add an earning (for example Allowance 500) | Line appears, gross and net pay go up, withholding tax is recalculated | PASS | Result reported by the team lead on 2026-12-05. |
| TC-63 | Add a manual deduction | Add a deduction with a description and amount | Line appears and net pay goes down. An amount above the available pay is refused | PASS | Result reported by the team lead on 2026-12-05. |
| TC-64 | Remove lines | Remove the manual line you added, then try to remove an SSS line | Manual line is removed. The SSS line cannot be removed ("Only manual or recurring line items can be removed.") | PASS | Result reported by the team lead on 2026-12-05. |
| TC-65 | Finalize blocked by flagged attendance | Leave one Pending flagged item inside the cut-off, press Finalize | Blocked with a message to resolve flagged attendance. Nothing is finalized | PASS | Result reported by the team lead on 2026-12-05. |
| TC-66 | Finalize blocked until all payslips exist | Add a new staff member after Compute, press Finalize | Blocked: generate payslips for every active employee first | PASS | Result reported by the team lead on 2026-12-05. |
| TC-67 | Below minimum wage blocked | Set one staff hourly rate below the minimum daily wage (Promote / Edit), Compute, press Finalize | That payslip shows "Below minimum wage" and Finalize is blocked until the rate is corrected | PASS | Result reported by the team lead on 2026-12-05. |
| TC-68 | Finalized payslip is locked | After Finalize, try to add a line or edit the payslip | Refused: finalized payslips cannot be edited | PASS | Result reported by the team lead on 2026-12-05. |
| TC-69 | Payroll page filters | Payroll page: filter by department, position, status and search by name | Only matching payslips are shown. The register and totals follow the filter | PASS | Result reported by the team lead on 2026-12-05. |
| TC-70 | Cash advance repayment | Approve an advance larger than one cut-off's available pay, Compute and Finalize | The deduction is limited to the available pay. The rest stays as a balance for the next cut-off (repaid amount increases) | PASS | Result reported by the team lead on 2026-12-05. |
| TC-87 | Finalize blocked on negative net pay | Compute a cut-off where one staff member worked only minutes (for example a test account), so deductions are larger than pay. Press Finalize Payslips | Finalize is blocked with a message to resolve negative net pay. Adding an earning to that payslip is allowed; a deduction that would push net pay lower is refused with the reason shown in the dialog | PASS (observed) | Observed 2026-12-05: a payslip of -914.25 could not be finalized |

### Maintenance (admin only)
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-71 | Admin-only access | Without a token and then with a staff token, call `GET /api/maintenance/rates` | No token: `401`. Staff token: `403`. Admin token: `200` | PASS | Result reported by the team lead on 2026-12-05. |
| TC-72 | Maintenance page and seeded rates | Log in as admin, open Maintenance, tab Government Contributions | Sidebar has Maintenance. History shows one version marked Current (SSS 5%, PhilHealth 5%, Pag-IBIG 1% / 2%) | PASS | Result reported by the team lead on 2026-12-05. |
| TC-73 | Save a future rate version | Change one value, set Starts on to a future date, Save New Rate Version | New row marked Upcoming. The current version stays Current. Payroll for the open cut-off is unchanged | NOT RUN | Not run as of 2026-12-05. |
| TC-74 | Invalid rates rejected | Enter an SSS rate of 500 (instead of 5), or put the tax brackets out of order, then Save | Refused with a clear message. Nothing is saved | PASS | Result reported by the team lead on 2026-12-05. |
| TC-75 | Version applies by cut-off date | Save a version that starts on or before a cut-off's end date with a different SSS rate, then Compute that cut-off | The payslip SSS line uses the new rate. A cut-off that ended before the start date still uses the older version | PASS | Result reported by the team lead on 2026-12-05. |
| TC-76 | Finalized payslips unchanged | Save a new rate version, open a finalized payslip from an earlier cut-off | Its amounts are exactly as before | PASS | Result reported by the team lead on 2026-12-05. |
| TC-77 | Add a position | Positions tab, add "Baker" | Appears in the table as Active. It is offered in Add Staff and Promote / Edit | PASS | Result reported by the team lead on 2026-12-05. |
| TC-78 | Duplicate position refused | Add "Baker" again (or "baker") | Refused: "That position already exists." | PASS | Result reported by the team lead on 2026-12-05. |
| TC-79 | Deactivate a position | Deactivate a position used by staff (confirm the prompt) | Status Inactive. It no longer appears in the dropdowns. Staff who already hold it keep it | PASS | Result reported by the team lead on 2026-12-05. |
| TC-80 | Add a department | Departments tab, add "Front of House", then Add Staff and pick it | Department appears in the Add Staff dropdown. The new staff row shows it | PASS | Result reported by the team lead on 2026-12-05. |
| TC-81 | Deactivate a department | Deactivate a department | Status Inactive. It no longer appears in the Add Staff dropdown | PASS | Result reported by the team lead on 2026-12-05. |
| TC-82 | Link to policy and schedule | Maintenance page, click Attendance Policy and Time-In Schedule | Opens the Attendance Policy page with the policy and schedule forms | PASS | Result reported by the team lead on 2026-12-05. |

### Reports
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-83 | Print the payroll register | Payroll page, a computed cut-off, Print payroll register | Print preview shows the register: every staff member with earnings, SSS, PhilHealth, Pag-IBIG, tax, other deductions and net pay, with totals | PASS | Result reported by the team lead on 2026-12-05. |
| TC-84 | Register blocked before Compute | Choose a cut-off that has not been computed, press Print payroll register | Message: compute payroll for this cut-off before printing the payroll register | PASS | Result reported by the team lead on 2026-12-05. |
| TC-85 | Print one payslip | Open a payslip, press Print payslip | Print preview shows that employee's payslip with all earning and deduction lines | PASS | Result reported by the team lead on 2026-12-05. |
| TC-86 | Staff sees finalized payslips only | Compute but do not finalize, then check Payslips in the staff app. Finalize and check again | Before Finalize: the new payslip is not listed. After Finalize: it is listed with the same values as the admin payslip | PASS | Result reported by the team lead on 2026-12-05. |

### CI/CD
| ID | Test | Steps | Expected result | Result | Evidence |
|---|---|---|---|---|---|
| TC-34 | Pipeline starts on push | Push a commit to `Aws-deployent` | A new workflow run appears in GitHub Actions | PASS (observed) | Runs #1 and #2 |
| TC-35 | Checks pass | Open the run | "Detect changes" and "Check code" green | PASS (observed) | Both green in runs #1 and #2 |
| TC-36 | Automatic deploy | Re-run after fixing AWS sign-in | Backend and frontend deploy jobs green | PASS (observed) | All four jobs green |

## 2. Deployment and pipeline log

Times are UTC unless noted (Manila is UTC+8).

### 2.1 Update 3 (banner text), packaging
```
git commit -m "Update 3: banner text"      -> commit 786ffed (11 files changed, 664 insertions, 725 deletions)
git archive --format=zip -o sc-source.zip HEAD   -> sc-source.zip, 377,295 bytes (tracked files only; node_modules and .env excluded)
```

### 2.2 Build and push (AWS CloudShell)
```
docker build -t sweet-creatures-api:latest .     -> succeeded, "naming to docker.io/library/sweet-creatures-api:latest"
docker login (ECR)                                -> Login Succeeded
docker push 940836045674.dkr.ecr.ap-southeast-2.amazonaws.com/sweet-creatures-api:latest
                                                  -> layers pushed, "latest: digest: sha256:..."
```

### 2.3 Database migration (ECS Fargate task, command: node src/scripts/migrate.js)
```
aws logs tail /ecs/sweet-creatures-api --since 15m
  ~16 lines "added <table>.<column>" (new columns)
  Migration complete.
```

### 2.4 Demo data seed (ECS Fargate task, command: node src/scripts/seedDemo.js)
```
  Seed complete.   (2026-11-25T17:53:34Z = 2026-11-26 01:53 Manila)
  Demo staff: Kaye, Lysa, Trishia, Grace
```

### 2.5 Release of code and frontend
```
aws ecs update-service --cluster sweet-creatures-cluster --service sweet-creatures-api-service-zkj8co1t --force-new-deployment
aws s3 sync ~/build/frontend s3://sweet-creatures-web-940836045674/ --exclude "*.md"
aws cloudfront create-invalidation --distribution-id E3T9UNN9V7TOF7 --paths "/*"
  Invalidation I7BAORRXHK1BCLV14TV5E61GJU  created 2026-11-25T19:53:56Z  Status: InProgress
  Invalidation I1E09AEQRBLWAM4OU4NMIHC1L4  created 2026-11-25T20:04:13Z  Status: InProgress
```

### 2.6 Git history of the final changes
```
786ffed  Update 3: banner text
3091d71  Add CI/CD pipeline
9c6dfdb  Stop tracking deployment helper files and zip
```

### 2.7 API verification from PowerShell (2026-11-26)
```
Invoke-RestMethod https://d3qyrpbrdugqq1.cloudfront.net/api/test-db
  success True | message "Connected to sweet_creatures database successfully!" | solution 2
Invoke-RestMethod http://sc-alb-1762454460.ap-southeast-2.elb.amazonaws.com/health
  OK
GET /api/employees (no token)                        -> 401
POST /api/auth/login (demo staff "grace")            -> token issued
GET /api/employees (staff token)                     -> 403
POST /api/auth/login (username that does not exist)  -> {"message":"Invalid username or PIN."}
```

### 2.8 GitHub Actions
| Run | Commit | Result | Note |
|---|---|---|---|
| #1 "Add CI/CD pipeline" | 3091d71 | Check code green, deploy jobs failed | AWS sign-in refused (see incident 3) |
| #2 "Stop tracking deployment helper files and zip" | 9c6dfdb | Check code green, deploy jobs failed | Same cause |
| Re-run after trust policy fix | 9c6dfdb | All four jobs green | Detect changes, Check code, Deploy backend, Deploy frontend |

### 2.9 Simulated logic test of the time-in schedule (2026-11-27)
This was run against an in-memory stand-in for the database, not the live system. It checks the rules only. Live results belong in TC-37 to TC-43.
```
ok  1: no restriction before the schedule start date
ok  2: online time-in at 07:00 refused with "Time in opens at 7:30 AM."
ok  3: time-in exactly at 07:30 allowed, not flagged
ok  4: time-out 10 min after the regular time-out (within grace): no overtime held
ok  5: time-out at 20:00 -> regular hours paid (7.75 h), 3.5 h overtime held for approval
ok  6: approving adds the overtime hours to the paid totals (total 11.25 h)
ok  7: rejecting keeps only the regular hours
ok  8: offline early time-in saved and flagged
ok  9: a newer schedule takes over from its start date; earlier dates keep the old one
```

### 2.10 Simulated test of pay by effective date and promotions (2026-11-27)
Run against an in-memory stand-in for the database, not the live system. It checks the rules only. Live results belong in TC-44 to TC-51.
```
ok  1: days before a raise are paid at the old rate, days from the raise at the new rate (2,560 = 8x100 + 8x100 + 8x120)
ok  2: an employee with no recorded change is paid exactly as before
ok  3: with no history, the current rate applies to every day (old behavior)
ok  4: payroll still runs if the new overtime columns do not exist yet
ok  5: shifts whose only rejected item was overtime are included in payroll
ok  6: a promotion saves position and rate, keeps a starting-values row, updates the employee
ok  7: a future effective date is refused
ok  8: a change inside a finalized cutoff is refused; one after it is recorded
ok  9: a back-dated entry does not override a later-dated one
ok 10: an admin cannot remove their own Admin role
ok 11: an empty change and an invalid role are refused
```

## 2a. Observations from testing
- The load balancer `/health` answered a direct request from the internet, so the ALB is reachable without going through CloudFront. Locking it to CloudFront is a planned hardening step.
- `GET /api/test-db` is public and reveals the database name. It should be removed or protected for production use.
- Login messages differ: a wrong PIN for an existing account adds "N attempt(s) left", while an unknown username returns only "Invalid username or PIN." This lets someone tell which usernames exist. A single identical message would remove the difference.

## 3. Incident log

| # | What happened | Cause | Fix |
|---|---|---|---|
| 1 | First seed task failed: `ParamValidation: Invalid JSON ... "value":""` | The PIN variable was empty because a long command was pasted before the PIN prompt finished | Re-entered the PIN, confirmed "PIN length: 6", re-ran the task. Log then showed "Seed complete." |
| 2 | `aws login` could not finish in Windows PowerShell (token expired after the browser step) | Local credential flow problem | Ran Docker build, push and ECS tasks from AWS CloudShell instead |
| 3 | GitHub Actions deploy jobs failed with `Could not assume role with OIDC: Not authorized to perform sts:AssumeRoleWithWebIdentity` | AWS CloudTrail showed event `AssumeRoleWithWebIdentity`, `errorCode: AccessDenied` (2026-11-25T20:46:15Z and 20:46:40Z). GitHub's token subject was `repo:mochizuko@182063318/Sweet-Creatures-Employee-Attendance-Management-System@1449057664:ref:refs/heads/Aws-deployent`. It contains numeric IDs, so the trust policy pattern without them never matched | Updated the IAM role trust policy to accept both subject formats (`aws iam update-assume-role-policy`). Re-ran the workflow: all jobs green |
| 4 | A zero-value payslip showed in the staff app | The staff app read camelCase fields but the API returns snake_case (`basic_pay`, `net_pay`, ...) | Added a field mapping in `staff-api.js` (Update 4) |
| 5 | Admin SOP buttons did nothing | The SOP page was static sample HTML with no handlers | Built the SOP page against `/api/sops` (Update 4) |
| 6 | Admin had no PIN reset or activate/deactivate buttons | Backend routes existed, no UI | Added Actions column and PIN dialog (Update 5) |
| 7 | A deactivated user with a correct PIN received a token, then every request failed | Login only blocked `Locked` accounts | Login now returns "Account is deactivated" for `Inactive` accounts (Update 5) |
| 8 | Laptop and phone showed different attendance, advances and payslips | Not fully confirmed. Likely different staff accounts per device, or an old cached copy of the staff app. The staff app also hides failed requests | Cache version bumped to `v9` (Update 4). Compare the logged-in account on each device, and clear site data on the device that looks wrong |

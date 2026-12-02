# Validation — 3 December 2026

**57 automated tests passed: 26 logic tests and 31 Firebase Emulator integration tests.**

## Logic

- Existing Cairo time conversion, midnight rollover, DST boundaries, both sides of buffer conflicts, exact-boundary acceptance, cancellation, phone normalization, safe map links, customer payments and profit calculations.
- Fixed package commissions with different amounts per employee; monthly salary once per month; per-event fee for completed events only; no earnings for confirmed, live or cancelled events.
- Separate Operations bonuses; backward-compatible manual Sales overrides, including an explicit zero override; no duplicate commission expense.
- Salary period start/end, no-event months, late-night event month attribution, missing package rates, extra hours, signed adjustments and nonnegative totals.
- Historical approved salary snapshots remain authoritative when current rates change; company profit includes salaries, event fees, commissions and bonuses once. Partial-date/source reports show full monthly salary costs explicitly.

## Firestore and real application transactions

- Existing authentication/role boundaries, Operations customer-finance denial by known ID, Sales ownership, deactivation, role escalation denial, staff profile provisioning, strict status transitions, timestamp restrictions, operational field allowlists and payment validation.
- Existing atomic booking creation, simultaneous conflicting and nonconflicting bookings, stale edits, cancellation, private event costs and duplicate stage-tap protection.
- Admin-only salary-plan creation and updates; employees can read only their own plan and approved statements. Employees cannot raise their salary, approve a payslip, mark one paid, or read colleagues' pay. Inactive/unprovisioned users are blocked.
- Optimistic plan revisions, actual statement approval and payment-record transactions, no company finance fields in employee statements, stale approval/payment rejection, explicit unpaid regeneration and immutable paid history.
- Regression: an already-paid statement remains viewable if a subsequent pay cut would make an old deduction produce a negative new estimate.

## Browser checks

Browser checks used an isolated synthetic data fixture. The fixture SDK and its test data are excluded from the downloadable source.

- Opened the Admin salary dashboard and confirmed separate monthly and per-event employees.
- Changed a package-specific employee commission and verified the recalculated completed-event total.
- Approved an employee statement with an explicit monthly adjustment and recorded the synthetic payment after confirmation.
- Opened the Operations salary page at a 390px viewport; confirmed its own paid breakdown, package commission rates, notes and payment status. Page content did not overflow the viewport.
- The underlying booking/customer finance rules remain denied for Operations despite the new own-salary read permission.

All production JavaScript was syntax-checked. Local imports/assets and relative repository-subpath paths were verified. No production framework, Node build step, Cloud Functions or Firebase Storage was added.

## Deployment boundary

The update was not deployed to the owner's live Firebase project or GitHub repository. Follow `UPDATE_PAYROLL.md`: publish the new rules first, preserve the existing `js/firebase-config.js`, then upload the new source files. Existing records need no destructive migration. Use the README's live account checks after deployment.

The README retains the original client-only architecture limits around raw Auth signup and scheduling enforcement against deliberately modified authorized clients. Salary approval is an Admin-reviewed client operation, not an unattended server payroll job. Paid snapshots do not recalculate automatically; later discrepancies require an explicit subsequent adjustment.

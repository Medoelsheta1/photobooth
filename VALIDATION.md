# Validation — 2 December 2026

## Automated results

- **10/10 pure-logic tests passed:** Cairo conversion, DST boundaries, midnight rollover, both sides of buffer conflicts, exact-boundary acceptance, cancellation, phone normalization, safe map links, payments and profit.
- **21/21 Firebase Emulator integration tests passed:** role reads and queries, Operations finance denial by known ID, Sales ownership, immediate deactivation, role escalation denial, staff profile provisioning, status transition/timestamp restrictions, operational field allowlists, payment arithmetic, deletion denial, atomic creation, concurrent conflicts, nonoverlapping concurrent saves, stale edits, actual edit/cancellation transactions and private cost/commission writes.
- Production JavaScript files passed `node --check`; all local imports and HTML asset references resolve. Local asset paths are relative. No unfinished implementation markers were found.
- SDK version `12.0.0` is pinned consistently; its official CDN endpoint was reachable during validation.

## Interface checks

Browser checks used a separate, temporary in-memory fixture; no test data or mock SDK is included in this source folder.

- Reviewed the Arabic RTL sign-in and desktop dashboard visually.
- Created a 22:00 booking of four hours, checked 02:00 next-day end and 04:00 release after buffer, then saved it in the UI fixture.
- Checked deposit/remaining totals and the financial dashboard.
- Reviewed Operations at a 390px viewport, with the mobile bottom navigation.
- Advanced an assigned event from confirmed to picked up, verified the next action, and saved an Operations note.
- Confirmed the Operations details interface contains no pricing/payment section. Database denial is separately tested with the real emulator rules.

## Owner setup still required

No live Firebase project, staff Auth credentials or GitHub repository was supplied. Therefore production authentication, password-reset delivery, live project configuration and actual GitHub Pages deployment have not been run. Follow README, then perform its first-use checks in your configured project.

The README explains two architectural limits of the requested client-only Spark setup: raw Auth signup cannot be disabled while using client SDK staff creation, and hostile authorized writers require a trusted backend for database-level arbitrary interval exclusion. The app denies all unprovisioned accounts and coordinates legitimate simultaneous scheduling transactions. Costs and commissions use additional private collections to preserve Firestore document-level privacy.

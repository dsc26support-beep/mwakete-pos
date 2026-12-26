# handoff: firebase-phase-a (LIVE)
project: mwakete-pos
type: code
generated: 2026-12-26 05:20
goal: Build Firebase Phase A — central multi-tenant vendor onboarding + stock on Firestore, FREE Spark only (no Blaze/Functions/new project). Spec: dsc26support-beep/simple-kiri-shop docs/firebase-phase-a-onboarding.md. Done = A1-A5 behind a default-OFF flag, emulator rule tests + unit tests green, draft PR open, do NOT enable for any real vendor.

## next-steps  <!-- resume here -->
1. PENDING USER DECISION: keep watching PR #24 vs unsubscribe now. Build is done; user asked "is this series done" — I explained the notification stream is just another session's repeated main-merges re-firing the preview deploy, and offered to unsubscribe. Await their pick before changing subscription.
2. If woken: re-read PR at head, run BOTH suites (CI only deploys hosting, never runs tests), fix forward if red. ANOTHER claude session keeps merging advanced main into this branch (stock-sync, photos, refunds, shared stock, receipt printing, pairing) — each wake I ff-merge + re-verify; only push if red. Head eaf77bc (9 commits) NOT yet re-verified by me (its CI was mid-flight / mergeable_state unstable = non-blocking check pending, not a conflict).
3. To run the owner's-shop pilot, ADMIN (admin@mwakete.com, owns GCP project) must: deploy firestore.rules + create one owner-invite doc (both free). See PR body + README "Firebase Phase A".

## state
- COMPLETE. Branch claude/firebase-phase-a-17982466164048 @ eaf77bc (local==remote after ff). Draft PR #24: https://github.com/dsc26support-beep/mwakete-pos/pull/24. Last head I ran suites on: 30313a5 (green).
- A1: stores/** + invites/** added to firestore.rules (businesses/** untouched). A2: js/integrations/firestore.js FirestoreBackend behind sync.js seam, DEFAULT OFF + reversible. A3: claimInvite(code). A4: transactional stock decrement (idempotent, clamp 0). A5: enablePilot/disablePilot + README/SECURITY.md.
- 4th commit "Merge main into Phase A" pushed by ANOTHER claude session (brought stock-sync/photos/refunds from advanced main); merged clean, verified green.

## verified (actual, this session)
- npm test: 499/499 pass (grew as main merged in: 455 -> 485 -> 499). Emulator rules: 66/66 pass. Re-verified at each new head.
- Phase A integration survived merge: sync.js CloudBackend, service-worker firestore.js precache (now v48), index.html script tag all present.

## decisions
- FREE/Spark only; no Blaze hit. Reused existing mwakete-pos Firebase config; did NOT touch Apps Script hub-push signer (Phase B).
- Vendor identity = admin-issued invite codes (not open sign-up). Pilot = owner's own shop first.
- Isolation = whole boundary (rules). Admin@mwakete.com read-all, NO blanket write. Store create gated by owner-invite; ownerUid immutable (no seizure). Sales append-only/idempotent; stock never negative.
- Payments + businesses/** "extra" ledgers NOT synced by Phase A stores backend (stay pending, Phase B).
- Could NOT message parent: no reachable peer / no send_message tool exposed. Status in PR + transcript.

## gotchas
- firebase-tools@latest needs JDK 25+; sandbox has JDK 21 -> verify rules with: cd tests/rules && npx -y firebase-tools@13.35.1 emulators:exec --only firestore --project demo-mwakete-pos "node --test *.test.js". Committed package.json keeps @latest (correct for real CI).
- Bash hook: <=10 statements, <=500 chars, no inline node/py -c, no heredocs. Formatter rewrites after Write -> Read before Edit.
- service-worker CACHE pinned by tests (don't bump arbitrarily); every index.html <script> must be in FILES (PWA test enforces).
- Can't reach script.google.com / mwakete-pos.web.app from sandbox -> emulator + Actions deploy only.

## open-questions
- Pilot not yet run (needs admin to deploy rules + create invite). Do NOT enable for a real vendor until isolation re-verified on pilot.

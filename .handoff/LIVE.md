# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head e4e3b3b + this file) -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS (few real shops, cloud-account path) + connect to mwakete.com. Honest line held: launch CANDIDATE, not certified production-ready (docs/ACCEPTANCE.md).

## state
- Done+pushed: security steps 1-8, compact till, launch docs, Business setup page stripped of ALL descriptions/notices (SW cache v46). Tests: unit 443, browser 31/31, a11y pass.
- DEPLOY BLOCKED: user said "you have access to firebase", but session has no valid login. firebase CLI saved login fails ("Failed to authenticate"); injected CLOUDSDK_AUTH_ACCESS_TOKEN is invalid (401 on all Google APIs). Env "mwakete-pos" lacks firebasehosting.googleapis.com + upload-firebasehosting.googleapis.com; user DENIED adding them (so token/REST deploy route stopped). Nothing on live Firebase changed. Live site still shows old UI.
- Mwakete link not built (mwakete.com unreachable, host denied earlier, no API docs).

## next-steps
1. User runs on own machine (pull branch first): `npx -y firebase-tools@latest login`, then `deploy --only firestore:rules --project mwakete-pos`, then `deploy --only hosting --project mwakete-pos`. Rules BEFORE hosting.
2. Alt offered: rules-only via fresh Google access token through request_credential (firebaserules host is already allowed); needs user say-so.
3. After deploy: hard-reload https://mwakete-pos.web.app, check SW cache v46, Settings activity log "Cloud copy: up to date"; update ACCEPTANCE.md Deployment row only to what was verified.
4. Offer: copy removed on-screen warnings (Google safety, Mwakete boundary, staff roles) into SECURITY.md/LAUNCH_CHECKLIST/PRIVACY draft (only CHANGELOG done).
5. Update PR #2 body via gh api REST (draft at scratchpad/pr_body.md). Real-phone/printer pilot, budget alert, privacy/terms review remain user tasks.

## decisions
Limited launch; PAY opens sheet; Mwakete colours; Firebase adapter; payments "recorded, not verified". Do not retry denied env host additions. Token route reasoning: request_credential only injects headers, so CLI refresh tokens do not work; REST + short-lived access token was the plan.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write + scripts; commit with `git commit -F`. Push only via scratchpad/push.sh. GitHub MCP retired; use gh REST. Cloud e2e needs FIREBASE_SDK_DIR. Never read/print credential files or tokens.

## open-questions
Which deploy route user picks; Mwakete API availability; legal review; real-device results; App Check; monitoring; tax review.

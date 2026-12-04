# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head d55d78d + this file) -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS (few real shops, cloud-account path) + connect to mwakete.com. Honest line held: launch CANDIDATE, not certified production-ready (docs/ACCEPTANCE.md).

## state
- Done+pushed: security steps 1-8, compact till, launch docs, Business setup page stripped of ALL descriptions/notices (SW cache v46). Tests: unit 443, browser 31/31, a11y pass.
- NOTHING DEPLOYED. Session has no valid Firebase login (CLI login fails; injected Google token 401). User DENIED: adding firebasehosting hosts to env, and the request_credential form (twice, incl. after saying "You do it"). Do NOT ask again unless user says "try again". Live site still shows old UI; Firebase unchanged.
- User asked how to get the rules: answered (clone branch / ZIP / paste firestore.rules in console; deploy rules before hosting).
- User asked "connected to mwakete.com and ready?": answered NO to both. Mwakete link not built (mwakete.com unreachable, host denied, no API docs); MWAKETE_API_SPEC.md is only a proposal.

## next-steps
1. User deploys on own machine: login, `deploy --only firestore:rules --project mwakete-pos`, then `deploy --only hosting --project mwakete-pos`. Then hard-reload https://mwakete-pos.web.app, check SW cache v46.
2. If user says "try again": reopen request_credential for firebaserules.googleapis.com (fresh `gcloud auth print-access-token`); hosting still needs the two denied hosts.
3. If Mwakete API docs/host allowance arrive: build MwaketeIntegration per docs/MWAKETE_API_SPEC.md, fake-server tests first.
4. Offer: copy removed on-screen warnings into SECURITY.md/LAUNCH_CHECKLIST/PRIVACY draft (only CHANGELOG done). Update PR #2 body via gh api REST. Real-phone/printer pilot, budget alert, legal review = user tasks.

## decisions
Limited launch; PAY opens sheet; Mwakete colours; Firebase adapter; payments "recorded, not verified". Honour denials; never retry. request_credential injects headers only, so a CLI refresh token cannot work; REST + short-lived access token was the plan.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write + scripts; commit with `git commit -F`. Push only via scratchpad/push.sh. GitHub MCP retired; use gh REST. Cloud e2e needs FIREBASE_SDK_DIR. Never read/print credential files or tokens. Plan mode keeps re-activating on new prompts; exit via ExitPlanMode before acting.

## open-questions
Will user deploy themselves or approve credential; Mwakete API availability; legal review; real-device results; App Check; monitoring; tax review.

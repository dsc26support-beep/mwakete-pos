# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). Current ask: let the shop owner personalize their POS (look + receipt details).

## state
- All earlier code pushed: Mwakete link v1 (fake-server tests only), phone home + scan screen, Mwakete 16 categories, Help guide g-sku-categories. SW v51. Unit 480/480, package e2e + a11y pass; firebase-cloud e2e not run (needs emulators+Java).
- NOTHING deployed to Firebase; live site (mwakete-pos.web.app) still shows OLD build. User must deploy on own device (Cloud Shell or Termux steps given). Reminder: send_later trig_016xtX2vPZ72jn2E6yFBanZr, Wed 2026-12-09 12:00 Pacific/Tarawa.
- PERSONALIZATION: only planned, NO code written. Plan shown in chat, awaiting user "go" and answer to one question.

## personalization plan (user answers)
- Who: shop owner personalizes own till.
- Look: logo (header + till only, not receipts: receipts are 32-col plain text), accent colour from ~8 pre-tested colours (contrast), light/dark, text size.
- Receipt/invoice fields: shop name (exists, settings.businessName), address, phone, footer (<=~60 chars), tax/registration number.
- Storage: device first (IndexedDB settings), then cloud sync as new doc businesses/{id}/settings/branding (logo as small data URL <=~20KB, like product pictures). Needs NEW Firestore rule: owner/manager/administrator write, members read; business doc itself is owner-only with strict key whitelist (validBusiness), so do not extend it. Until rules deployed show "Cloud copy: not enabled yet" (like audit copy, js/auditsync.js pattern).
- Access: owner+managers(+administrators) edit shop-wide look; any staff edit own text size/theme (device-only, assumed; user not yet confirmed whether it should follow them across devices).
- Tests planned: unit (validation, colour list, logo limit/type, receipt lines via RetailCore.buildReceiptText js/retail.js:226), rules tests (can't run here), e2e + a11y for every colour and dark mode, phone width.
- Backups carry settings; never mark anything synced.

## next-steps
1. Await user "go" (+ answer: personal text size/theme device-only?). Session is very long (>300k tokens): offer fresh session to build.
2. User deploys rules then hosting (needed before the new look syncs).
3. Real phone camera test; live Mwakete test.

## decisions
No secrets in files/Git. Help text goes in Help guides, not on product screens. Honour earlier denials (credential form, host additions). Categories store label text.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python/node -e; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired. Plan-mode reminders appear: ExitPlanMode approval before scheduling/edits. Playwright waitForFunction with promise predicate flaky: poll from Node.

## open-questions
Per-person text size/theme sync? POS_HUB on? test seller? legal review, real-device pilot, App Check, monitoring, tax review.

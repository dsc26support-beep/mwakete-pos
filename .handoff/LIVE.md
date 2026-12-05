# handoff: live
branch: claude/beautiful-fermi-vdsx4j -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS + connect it to mwakete.com. Honest line: launch CANDIDATE, not production-ready (docs/ACCEPTANCE.md). User wants phone-first UI, working Mwakete link, categories matching mwakete.com, in-app help.

## state
- All code work pushed (HEAD 11b64f0 + handoff): Mwakete link v1 (fake-server tests only), phone home + scan screen, set-up form fixes, Mwakete 16 categories (CategoryCore, one-time move, undo), Help guide g-sku-categories. SW v51.
- Tests: unit 480/480; package e2e pass; a11y passed (one unexplained first-run fail, not reproduced). firebase-cloud e2e NOT run (needs emulators+Java). Camera faked.
- NOTHING deployed to Firebase. User screenshot (2026-12-05, mwakete-pos.web.app on phone) still shows the OLD site (hero text, Ready to work card, tab strip) = proof deploy not done.
- Reminder scheduled: send_later trig_016xtX2vPZ72jn2E6yFBanZr, Wed 2026-12-09 12:00 Pacific/Tarawa, deploy reminder into this session.
- User pasted `npx -y firebase-tools@latest login` (probably to run it); I explained it must run on their own computer (browser OAuth; I must not take codes). No deploy attempted by me.

## next-steps
1. User, on own computer, repo root, branch claude/beautiful-fermi-vdsx4j pulled: `npx -y firebase-tools@latest login`; `deploy --only firestore:rules --project mwakete-pos`; `deploy --only hosting --project mwakete-pos`; reopen site on phone (maybe 2 reloads).
2. If they paste a deploy error, diagnose it.
3. Real phone camera test; live Mwakete test (POS_HUB=on, test seller, script.google.com reachable; docs/MWAKETE_INTEGRATION.md).
4. Later: signing relay, pull stock from Mwakete, Mwakete category register keywords, subcategories.

## decisions
No secrets in files/Git. Mwakete data separate (mwOutbox); synced only on applied/duplicate/echo. Phone tiles reuse drawer tabs. Breakpoint 699px. product.category stores label text. Help text goes in Help guides, not on product screens. User denied credential form + host additions earlier: honour it.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python/node -e; use Write/Edit + scripts; commit with git commit -F. Push via scratchpad/push.sh. GitHub MCP retired; use gh REST. Plan mode reminders sometimes appear: scheduling needs ExitPlanMode approval first. Playwright waitForFunction with promise predicate flaky: poll from Node.

## open-questions
POS_HUB on? test seller? script.google.com allowance? legal review, real-device pilot, App Check, monitoring, tax review.

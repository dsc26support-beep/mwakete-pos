# handoff: live
project: mwakete-pos
type: code
generated: 2026-12-27 02:40 UTC
goal: Small till UX fixes requested by the owner from screenshots of the live site; each via PR, owner approves merge.

## next-steps  <!-- resume here -->
1. PR 37 (draft): owner was asked whether to merge. Merge ONLY on their explicit yes. Merge to main auto-deploys live site.
2. Watch PR 37 CI/comments; one check-in scheduled 03:28 UTC.
3. After merge: confirm live service-worker.js shows cache v54.

## state
- done, live (PR 36, squash 7c4e0cf, cache v53, checked on live site): split payment in payment dropdown; "Set Up Now" sync link
- open (PR 37, branch claude/fervent-keller-xiys7z, cache v54): product Remove -> X -> confirm; green Edit below; phone product cards; Add form has category + picture + More details; category suggested from name (js/category-suggest.js)

## decisions (owner's choices + why)
- Split: checkbox removed, two methods only, second pays the rest. Cash may be first or last (before, cash could only be the remainder). Saved format unchanged; rules still allow 4 lines.
- Sync text: "Your sales are saved on this device only. Set Up Now" -> #cloudPanel in Business setup. Owner cut the second sentence.
- Remove: X appears only after tapping Remove, then asks first. Why: Edit/Remove too close on mobile, one tap deleted at once (and in cloud on next sync).
- Same buttons on phone + computer; cards under 740px because the table was cut off.
- Category: SUGGEST only, tap to accept (owner chose this over auto-fill); shop's own filing first, then word list keyed by marketplace id. All Edit fields in Add, folded. All in PR 37, one merge.
- Owner wants clarifying questions before builds, plain language, short plan first.

## verified
- PR 37: unit 559/559, 29 offline browser suites, axe scan
- not run: firebase emulator suites (firebase-cloud.e2e.js edited for new remove steps, never run); real phone/till not tried

## gotchas
- Bash hook: <=10 separators, <=500 chars: use script files
- Cache version is asserted in tests/mwakete-push.frontend.test.js: bump with service-worker.js
- a11y test needs axe-core on NODE_PATH (not in repo)
- brandsync + a11y suites can fail when run in parallel; rerun alone before blaming a change
- Playwright: "dialog" handlers needed for confirm()
- mwakete-pos.web.app now allowed in Default environment (owner approved); gstatic/mwakete.com blocked, harmless in tests

## git
- branch restarted from main after PR 36 merged; PR 37 head 0b89671 before this handoff commit

## open-questions
- Kiribati words in word list (babai, kamaimai, tibuta): owner to confirm / add more
- Merge PR 37?
- Owner had 2 sales waiting to sync, no cloud account set up yet
- Older backlog: .handoff/20261125-0900-capability-checklist.md (not touched this session; may be stale)
- Firebase Phase A pilot (merged as PR 24, default OFF): admin must still deploy firestore.rules + create owner invite; full notes in this file's previous git version

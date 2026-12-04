# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head 0046a04 + this file) -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS (few real shops, cloud-account path) + connect to mwakete.com. Honest line held: launch CANDIDATE, not certified production-ready (docs/ACCEPTANCE.md).

## state
- Done+pushed: security steps 1-8, compact till (menu drawer, category rail, pay sheet, phone cart bar), launch docs, and (latest) Business setup page stripped of ALL descriptions/notices (user request; whole page, safety notices too, Mwakete panel = title + status only). SW cache v46.
- Last runs: unit 443, browser 31/31, a11y pass. Cloud flow/rules not rerun (untouched by this change).
- Not done: Mwakete link (mwakete.com unreachable, user denied host allowance, no API docs). Past-sales restore to new phone. Live site still shows old UI until user deploys.

## next-steps
1. User: deploy firestore.rules then hosting (docs/LAUNCH_CHECKLIST.md s2); real-phone+printer pilot; budget alert; review privacy/terms drafts.
2. Offer: copy the removed on-screen warnings (Google safety, Mwakete boundary, staff roles, "never use email password") into SECURITY.md / LAUNCH_CHECKLIST / PRIVACY draft -- plan said to, only CHANGELOG was done; unverified whether docs already carry them.
3. Update PR #2 body via gh api REST (still describes older work; draft at scratchpad/pr_body.md).
4. If Mwakete API docs arrive: build MwaketeIntegration per docs/MWAKETE_API_SPEC.md (fake-server tests first).
5. Optional: cloud restore of sales, central stock, device list, local encryption (needs approval).

## decisions
Limited launch; PAY opens sheet; keep Mwakete colours; Firebase adapter; payments "recorded, not verified". Setup page: live status lines kept (cloudStatus, pinState, approvalState, auditState, backupLast, installText, version line); Accounts-page "not production-ready" warning kept (test asserts it).

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write + scripts; commit with `git commit -F`. Push only via scratchpad/push.sh. GitHub MCP retired; use gh REST. Cloud e2e needs FIREBASE_SDK_DIR. Scratchpad has run_all.sh (log all_e2e.log), shots.js (till only). Untracked .handoff/*auto-snapshot.md files are hook output; do not commit.

## open-questions
Mwakete API availability; legal review; real-device results; App Check enforcement; monitoring; tax review.

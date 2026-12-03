# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head after steps 1-3 + handoff file) -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.
Full detail: .handoff/20261130-0805-mwakete-pos-steps-4-16.md (read it first).

## goal
User: "Continue with full remaining list in priority order" (finish/verify POS vs Master Capability PDF). Plan: /root/.claude/plans/i-want-a-3-shimmering-parrot.md. Never claim production-ready without evidence.

## state
- Done+pushed: capability register test, ACCEPTANCE.md, POS-069 special prices, POS-156 administrator role, step 1 PBKDF2 PIN (+safe upgrade, Forgot-PIN via account password), step 2 approval PIN guard, step 3 6-char secure device code.
- Why steps were ordered this way: security findings first (lock-out/forgery risks), then data safety, then UX; risky local encryption (step 11) deliberately gated behind user approval.
- Tests at last full run: unit 409, 28 browser suites, rules 56, cloud flow, a11y all pass.
- User chose "Write a handoff" (session context too long); fresh session should continue at step 4.

## next-steps
4 backup restore -> records pending (js/backup.js parse). 5 role/data on reload e2e. 6 CSP not narrowed (App Check recaptcha untestable), vendor not precached (0.9MB): document. 7 Code.gs unauthenticated: label only. 8 cloud audit trail (rules+tests, degrade on old rules). 9 restore from cloud. 10 central stock view. 12-14 error log, device list/desktop layout, profit coverage. 15-16 docs, full re-run, recount ACCEPTANCE, PR body, final report.

## decisions
Firebase adapter; link messaging; Mwakete boundary only; free only; tax 12.5%. Local special prices not synced. Step 11 needs separate user OK.

## gotchas
Bash hook limits (<=500 chars, <=10 statements, no heredoc/inline python): use Write + scripts, `git commit -F`. Push via scratchpad push.sh only to my branch. Cloud e2e needs FIREBASE_SDK_DIR (sandbox blocks gstatic). Bump service-worker CACHE (now v39). Device-code tests expect 6 chars. Untracked .handoff/*auto-snapshot.md: don't commit.

## open-questions
User must deploy firestore.rules then hosting. Blocked on user/hardware: real phones, printer, App Check enforcement, Cloud Functions, monitoring, Mwakete API contract, message providers, tax review, production deploy check.

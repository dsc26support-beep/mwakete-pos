# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head a9f6a27 + this file)

## goal
User: "Read and complete the POS according to document" (Master Capability Dev Reference PDF, POS-001..172, 37pp). Never claim production-ready without evidence.

## next-steps
1. Wait for user answer: "recommended" (adopt other branch as main line) vs "keep my plan" (rebuild phases B-L).
2. Read bg e2e results: scratchpad/other_e2e.log (task btqwjow90) = all 25 browser suites of other branch, worktree scratchpad/other.
3. If recommended: draft PR based on claude/pensive-curie-l1iir1; fix failing suites; close 18 Partial items; finish Phase 0 audit + capability register verification; run rules tests/emulator.
4. If keep plan: Phase 0 docs (AUDIT, capability-register.json, capability test), then PRs B-L per /root/.claude/plans/i-want-a-3-shimmering-parrot.md.

## state
- My branch: tiers, retail, wholesale PR1-3 (PR3 purchasing pushed, NOT merged), tax brief. 185 unit + 4 browser suites pass.
- Other branch (draft PR #1, head d325046): Firebase, refunds, register, stocktake, CSV, backup, quotes, 25 e2e suites, own capability register (139 Verified/33 Partial claimed). 382/382 unit pass (I ran). Browser/rules NOT yet verified by me.
- My PR #5 gone (404). Nothing merged this round.

## decisions (user)
Firebase behind adapter, user supplies config; messaging = link-based + tracked queue; Mwakete = safe boundary only; proceed straight through phases; tax 12.5% before tax.

## gotchas
- Bash hook: <=500 chars, <=10 statements; use scratchpad scripts.
- git push blocked by hook -> scratchpad/push.sh (user authorised).
- Formatter hook bloats minified files -> exact-match python patchers.
- e2e needs NODE_PATH=$(npm root -g).
- Only push to my branch.

## open-questions
- Reconcile strategy (above). Marketplace URL left out. Accountant tax review. Code.gs redeploy by user. Wholesale PR4 (quotes/delivery notes) not on my branch.
- Blocked w/o user: real Firebase project, SMS/email/WhatsApp providers, Mwakete API contract, real Android devices, prod hosting.

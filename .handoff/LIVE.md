# handoff: live
branch: claude/beautiful-fermi-vdsx4j (head 8f9b075 + this file) -> draft PR #2 (base claude/pensive-curie-l1iir1 = PR #1). Subscribed to PR #2.

## goal
Limited first launch of Mwakete POS (few real shops, cloud-account path) + connect to mwakete.com. User: "ready for customers tomorrow". Honest line held: launch CANDIDATE, not certified production-ready (docs/ACCEPTANCE.md).

## state
- Done+pushed: steps 1-8 (PBKDF2 PIN, approval guard, device code, backup pending, role restore, Apps Script confirm, cloud audit trail), compact till (menu drawer, category rail, photo cards, short cart, payment sheet, phone bottom bar), launch docs (LAUNCH_CHECKLIST, PRIVACY_AND_TERMS_DRAFT, MWAKETE_API_SPEC).
- Last full run: unit 443, 31 browser suites, cloud flow, a11y (incl. menu + pay sheet) all green; rules 61 (earlier).
- Mwakete link NOT built: mwakete.com unreachable (network), user DENIED adding it to allowed hosts, no API docs given. Session was switched to env "mwakete-pos" (Firebase hosts allowed).
- Past-sales restore to a new phone NOT built (documented in checklist s6).

## next-steps
1. Update PR #2 body via `gh api` (still describes older work). GitHub MCP tools are retired; use gh REST.
2. If user pastes Mwakete API docs: build MwaketeIntegration.create per docs/MWAKETE_API_SPEC.md (fake-server tests first; add API host to connect-src in firebase.json).
3. User must: deploy rules then hosting (checklist s2), review privacy/terms drafts, real-phone+printer pilot (checklist s4), budget alert.
4. Optional later: cloud restore of sales, central stock view, device list, profit coverage, local encryption (needs separate approval).

## decisions
Limited launch scope; PAY opens payment sheet; menu drawer; keep Mwakete colours; Firebase adapter; payments "recorded, not verified"; Apps Script ledger not used.

## gotchas
Bash hook: <=10 statements, <=500 chars, no heredocs/inline python; use Write + scripts; commit with `git commit -F`. Push only via scratchpad/push.sh to my branch. Scratchpad: .../scratchpad (run_suites.sh, run_all.sh, run_cloud_full.sh, why.sh, shots.js). Cloud e2e needs FIREBASE_SDK_DIR (sandbox blocks gstatic). a11y/phone viewport: `#year` hidden on phones, wait with state "attached". Fixed `.till-cart` needs top:auto (old .cart sets top:16px). Free-plan reads are the first limit (sync re-reads all products).

## open-questions
Mwakete API availability; legal review of terms/privacy; real-device results; App Check enforcement; monitoring; tax review.

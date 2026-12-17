# Copilot review — v265 monitor worker (github.com/copilot, 2026-12-17)

Findings, verbatim summary, and the fix applied.

1. **Partial set() can erase the rest of a group document.** `firestore-rest.mjs` `doc().set()` sends `:commit` with no `updateMask`, so Firestore replaces the document. `monitor-write.mjs` `applyChange()` templates/bless branches call it with only `{templates, adhanOk}` / `{bless}` → wipes the group's other fields.
   FIX: add `set(data, {merge:true})` (updateMask.fieldPaths) and use merge for group and DM writes.
2. **Confirm can send to the wrong person; omitted scope becomes a group broadcast.** worker.mjs confirm path rebuilt member labels from only the selected group (numbering from #1) while the proposal numbered across all groups. `validateChange()` treated any scope other than "people" as "group".
   FIX: store resolved target UIDs in the pending doc and verify those UIDs at confirm; require an explicit `group` or `people` scope.
3. **Pending not single-use; notify writes can partially succeed.** Two confirms can both read the same pending and send twice; the DM/message/inbox loop can half-write and the catch falls through to normal chat.
   FIX: claim the pending atomically in a transaction before applying; deterministic message ids (idempotency key); report delivered vs expected explicitly.
4. **Names can reach Gemini.** `buildChangeRequest()` includes the manager's raw text; uploaded file bytes go to Gemini unchanged; history sanitization only ran when the question triggered `wantMembers`.
   FIX: sanitize the question and history against freshly read member names (people are now always read for the groups in scope); sanitize the write-request text. Uploaded file content remains the manager's own choice — documented limitation.
5. **12-pair cap silently turns a week request into today-only.** `loadScope()` used `days.slice(0,1)`.
   FIX: `days.slice(0, max(1, floor(MAX_PAIRS / groups.length)))` and the facts state the reduced range.
6. **Owner limited to 5 groups.** `scopeGroups()` capped the owner's query at MAX_GROUPS.
   FIX: paginate the owner's group query up to OWNER_MAX_GROUPS (20).
7. **Audit log is best-effort while the reply claims success.** worker.mjs swallowed `logChange()` failures.
   FIX: report "applied, log failed" explicitly.
8. **isConfirm accepts too many words** (`yes`, `موافق`, `ابعت`) so an ambiguous reply can apply an older pending proposal.
   FIX: only the exact normalized confirmation word «نفّذ» (نفذ/نفّذ), plus the 15-minute TTL and one pending per manager.
9. DM shape could not be verified from the diff alone — verified against `cloud.js` `dmSend` (`dms/{pair}/msgs` row shape and `inbox/{uid}/items` with `from, fromName, text<=80, ts, kind:'dm', pair`). Matches.

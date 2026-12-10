# Restore conversations and course plans after refresh

Closes #39.

## Summary

Refreshing an active chat previously cleared the visible conversation and course plan and returned the student to the welcome screen, even though their anonymous session and intake profile remained available.

This PR restores the conversation screen, messages, course cards, completed checkpoint IDs, and course-plan choices using browser-tab `sessionStorage`. It adds no backend transcript database or `localStorage` usage.

For example, a student can add courses, select a different section, move a course to alternatives, remove another course, and refresh. Their conversation and latest successfully saved plan choices return without replaying old additions or restoring removed courses.

## Changes

### Conversation restoration

- Add versioned chat and plan snapshots scoped to the anonymous session token.
- Restore the conversation screen and visible messages, including attached course context and course cards.
- Preserve completed server checkpoint IDs for continued tool-context reuse.
- Keep the original conversation ID separately from saved messages so trimming older history does not break checkpoint matching.
- Preserve the existing HTTP 409 fallback to bounded visible history when a server checkpoint expires.

### Interrupted replies

A reload during streaming restores the affected turn as interrupted. Partial text stays visible, empty assistant placeholders are removed, and unfinished checkpoints are discarded. The app starts idle and lets the student retry explicitly; it does not automatically resend a question or treat partial output as completed history.

### Course-plan restoration

Restore planned courses, selected sections, the selected semester, and week/alternative assignments. Persist applied plan-event IDs and outcomes so restoring an old assistant message does not re-add a course the student removed.

### Storage limits and notices

- Enforce matching read/write limits: 500 chat messages, 200 plan entries, and 2,000,000 serialized characters per snapshot.
- Trim complete older turns from the saved chat copy when necessary, preserving the latest usable checkpoint and active turn. The live conversation remains visible.
- Retry smaller chat snapshots after browser quota errors.
- Save plans whole, including removals and applied-event markers; never silently trim courses to fit storage.
- Keep the last usable snapshot if a replacement cannot be written.
- Show persistent notices for shortened saved history and failed chat/plan saves. Local retry buttons attempt saving again without calling the model.
- Ignore malformed, incompatible, and wrong-session stored data. Keep a page-lifetime token fallback when browser storage is blocked.

### Session cleanup and privacy

Clear saved conversation/plan state when the app detects session expiration or replacement. Abort old chat requests and ignore late output; a delayed HTTP 410 from an old token cannot clear a newer session.

Existing intake profiles continue using the temporary backend database. This PR adds a programmatic `DELETE /sessions` endpoint that deletes the caller's session/student/profile records. It is idempotent for an already-deleted token and rejects a missing token. There is no End session button in the UI; ordinary cleanup follows the existing idle-expiration flow.

Update the privacy notice and documentation to explain temporary tab storage, refresh retention, and browser session restoration. Mock and preview modes remain separate from real-session snapshots.

## Validation

- **157 frontend tests passed** across 20 files.
- **122 backend checks passed** for session, chat, intake, and profile-update behavior.
- **Production build passed**, including TypeScript checks.
- **Lint passed for every changed source/test file.** Full-project lint still reports three existing errors in unchanged `PlanPanel.tsx`.

Tests cover App remount restoration, course cards and checkpoints, interrupted streams, expired-checkpoint fallback, session isolation/cleanup, selected plan sections, alternatives and removals, quota failures, complete-turn trimming, stable conversation IDs, visible notices, and local save retries.

Browser UI automation was unavailable because computer-use permission was not granted. The restoration behavior is covered by component/integration tests; a real-browser refresh check remains useful before merge.

## Manual verification

1. Start the backend and frontend and open a real session.
2. Send a question, wait for its reply, and refresh. Confirm the conversation returns and a follow-up continues normally.
3. Add courses to the plan, choose a section, move a course to alternatives, and remove another course. Refresh and confirm those choices remain.
4. Refresh while a reply is streaming. Confirm the partial turn is stopped, no request is automatically resent, and Try again works.
5. Restart the backend after a completed reply and send a follow-up. Confirm checkpoint recovery preserves the visible conversation.
6. Simulate storage/quota failures. Confirm notices appear, current messages/plan remain usable, and Retry saving does not send another model request.
7. Expire or replace the anonymous session. Confirm the old conversation and plan are cleared.

## Limitations

- Closing a tab is not a guaranteed deletion action: browsers may restore tab sessions. The app clears snapshots when it detects an expired or replaced session.
- Refresh restores the latest successfully saved snapshot. When storage is limited, older saved turns or recent unsaved changes may be unavailable; notices explain this.
- Native provider/tool history remains temporary server-memory state with its existing lifetime. It is not persisted by this change.
- This branch excludes unrelated knowledge-database runtime changes and the local advising end-to-end report.

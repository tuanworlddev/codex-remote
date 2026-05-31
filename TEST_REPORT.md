# CodexRemote Test Report

Date: 2026-06-01

## Implemented tasks

- Task 1 Reply Keyboard Main Menu: implemented persistent reply keyboard on `/start` and `/help`; reply buttons route to existing handlers or wizard flows.
- Task 2 Wizard Flows: implemented add project, new plan, direct run, add note, settings input, upload save, and `/cancel`.
- Task 3 Project Alias and Button Project Selection: implemented alias-based project storage, migration from old path strings, `/addproject`, `/use`, `/removeproject`, and project inline buttons.
- Task 4 Task History and Retry: implemented `tasks.json`, task creation/update for Codex runs, `/history`, `/task <id>`, and `/retry <id>`.
- Task 5 Quick Actions After Task Completion: implemented success/failure quick action keyboards, Retry, View Log, Run Tests, Build, Changed Files, and Ask Codex to Fix.
- Task 6 Project Scripts: implemented `/scripts`, `/setscript`, `/runscript`, script auto-detection, script logs, and quick actions for test/build.
- Task 7 Settings Through Telegram: implemented `/settings`, permission mode buttons, Codex binary/message limit/log throttle/default project text wizards, and command refresh.
- Task 8 File Upload / Spec Upload: implemented document/photo download to `~/.codexremote/uploads/`, supported extensions, Plan with file, Run with file, Save into active project, and Ignore.
- Task 9 Conversation Task Mode: implemented planning/direct/note modes, `/cancel`, and follow-up note confirmation for normal text when a pending plan exists.
- Task 10 Dev Server / Local Preview Helper: implemented `/dev`, `/preview`, `/stopdev`, dev script detection, background process state, URL detection, and dev logs.
- Quota / Rate Limit Detection: implemented output scanning for quota, rate limit, auth, and token limit patterns; task status is marked accordingly.
- Live Testing and TEST_REPORT.md: this report was created; automated checks were run. Live Telegram testing was not completed because no `~/.codexremote/config.json` exists on this machine.

## Automated checks

- `node --check` for all source and bin files: pass.
- Project migration smoke test: pass.
- Project alias, task store, script detection, and issue detection smoke test: pass.
- Codex runner smoke test with fake Codex binary: pass.
  - Confirmed `stdio: ['ignore', 'pipe', 'pipe']`.
  - Confirmed full-access args include `--dangerously-bypass-approvals-and-sandbox`.
- `npm pack --dry-run --json`: pass.
- `CODEXREMOTE_HOME=$(mktemp -d) node src/index.js`: pass as startup guard; exits with expected missing-config message.

## npm scripts

- `npm test`: fail/not available. Reason: package has no `test` script.
- `npm run lint`: fail/not available. Reason: package has no `lint` script.
- `npm run build`: fail/not available. Reason: package has no `build` script.

## Manual Telegram tests

Live Telegram tests were not run because this machine has no `~/.codexremote/config.json`, so there is no configured Telegram bot token or allowed Telegram user ID available to this process.

- `/start`: not run.
- `/help`: not run.
- `/status`: not run.
- `/settings`: not run.
- `/projects`: not run.
- `/addproject test <valid_test_project_path>`: not run.
- `/use test`: not run.
- `/current`: not run.
- `/plan create a simple markdown file named CODEXREMOTE_TEST.md`: not run.
- `/note keep it simple`: not run.
- `/pending`: not run.
- `/approve`: not run.
- `/log`: not run.
- `/history`: not run.
- `/task <latest_id>`: not run.
- `/retry <latest_id>`: not run.
- `/scripts`: not run.
- `/setscript test echo test-ok`: not run.
- `/runscript test`: not run.
- `/dev`: not run.
- `/preview`: not run.
- `/stopdev`: not run.

## Button tests

Not run live for the same reason: no configured Telegram bot token/user.

- Main reply keyboard: not run live.
- Project buttons: not run live.
- Approve button: not run live.
- Reject button: not run live.
- View Log button: not run live.
- Retry button: not run live.
- Run Tests button: not run live.
- Settings buttons: not run live.

## Quota / rate limit

- Detection implemented: yes.
- Automated pattern test: pass for `429 rate limit`.
- Any quota error during live test: no live test was run.
- Details: no real Codex API run was performed during this report.

## Known limitations

- Live Telegram behavior still needs validation after running `codexremote config` with a real bot token and allowed user ID.
- `/retry` for approved-plan tasks depends on a current pending plan if retrying approval after it was cleared.
- Dev server URL detection is best-effort based on stdout/stderr.
- File upload action cache is stored in the current wizard state, so only one active upload action is retained for MVP.
- Script execution uses shell because scripts are user-configured command strings.

## Next recommended improvements

- Add automated handler-level tests with a mocked Telegram bot.
- Add `npm test` and a focused test suite for project migration, task history, uploads, and callback routing.
- Add a controlled live-test helper that can send Bot API messages when a test chat ID is configured.
- Add richer task summaries from Codex final messages instead of generic output tail summaries.

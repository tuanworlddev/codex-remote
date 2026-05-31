# SPEC: CodexRemote Telegram UX Roadmap — 10 Tasks

## Goal

Upgrade `codexremote` from a command-based Telegram bot into a convenient chat-based remote control interface for Codex CLI.

The user should be able to operate most features through Telegram buttons, guided flows, history, quick actions, and project-aware helpers without remembering many slash commands.

This spec contains 10 tasks. Implement all tasks safely and incrementally.

---

## Current Context

`codexremote` is a Node.js Telegram bot + global CLI tool.

Known existing features may include:

* Global CLI command: `codexremote`
* Interactive setup for Telegram token and user ID
* Background bot process
* Project selection
* `/plan`
* `/note`
* `/pending`
* `/approve`
* `/reject`
* `/codex`
* `/log`
* `/status`
* `/stop`
* Inline buttons
* Codex execution with non-interactive stdio:

  ```js
  stdio: ['ignore', 'pipe', 'pipe']
  ```

Keep Codex non-interactive.

Do not reopen stdin.

Never use:

```js
stdio: ['pipe', 'pipe', 'pipe']
```

---

## Core Rules

1. Keep all existing commands working.
2. Do not break global CLI usage.
3. Do not require `.env` for normal use.
4. Keep user config under `~/.codexremote/`.
5. Keep one allowed Telegram user for MVP.
6. Do not add a database unless already present.
7. Use JSON persistence for this roadmap.
8. Prefer small modules over huge files.
9. Avoid over-engineering.
10. Every task must be tested manually through Telegram or with a mockable handler test if possible.
11. If Codex quota/rate limit happens, detect it from CLI output and notify the user clearly.

---

# Task 1: Reply Keyboard Main Menu

## Goal

Add a persistent Telegram reply keyboard so users can tap common actions instead of typing commands.

## Required Buttons

Main keyboard:

```text
📁 Project
🧠 New Plan
🚀 Run Codex
📋 Pending
📄 Logs
📊 Status
⚙️ Settings
```

Secondary/expanded actions can include:

```text
📁 Current Project
📂 Projects
➕ Add Project
🧠 New Plan
📝 Add Note
✅ Approve
❌ Reject
🚀 Run Direct
📄 Latest Log
⛔ Stop Task
📊 Status
⚙️ Settings
```

## Behavior

* Show the reply keyboard on `/start`.
* Show it after `/help`.
* Show it after successful setup/start if the bot sends a welcome message.
* Text button presses should route to the same logic as slash commands or wizard flows.

## Acceptance Criteria

* `/start` displays reply keyboard.
* Tapping `📊 Status` behaves like `/status`.
* Tapping `📄 Logs` behaves like `/log`.
* Tapping `📋 Pending` behaves like `/pending`.
* Existing slash commands still work.

---

# Task 2: Wizard Flows for Common Actions

## Goal

Replace long command typing with guided chat flows.

## Required Wizards

### 2.1 Add Project Wizard

Triggered by:

```text
➕ Add Project
```

Flow:

1. Bot asks: `Send the absolute project path.`
2. User sends path.
3. Bot validates:

   * absolute path
   * exists
   * directory
4. Bot asks: `Project alias?`
5. User sends alias.
6. Bot saves alias + path.
7. Bot asks if user wants to make it active.
8. User chooses with buttons:

   * `Use this project`
   * `Not now`

### 2.2 New Plan Wizard

Triggered by:

```text
🧠 New Plan
```

Flow:

1. Bot asks: `What should Codex plan?`
2. User sends task text.
3. Bot runs planning workflow as `/plan <task>`.

### 2.3 Run Codex Wizard

Triggered by:

```text
🚀 Run Codex`
```

Flow:

1. Bot asks: `What should Codex do directly?`
2. User sends task text.
3. Bot runs `/codex <task>`.

### 2.4 Add Note Wizard

Triggered by:

```text
📝 Add Note
```

Flow:

1. Bot checks pending plan exists.
2. Bot asks: `Send your note for the pending plan.`
3. User sends note.
4. Bot saves note.

## State

Store wizard state in `state.json`:

```json
{
  "wizard": {
    "type": "add_project",
    "step": "awaiting_path",
    "data": {}
  }
}
```

Clear wizard after completion or cancel.

Add:

```text
/cancel
```

to cancel current wizard.

## Acceptance Criteria

* User can add project without typing `/setproject`.
* User can start a plan without typing `/plan`.
* User can run direct Codex without typing `/codex`.
* User can cancel wizard with `/cancel`.
* Normal commands still work during no active wizard.
* Commands like `/status` should still be handled even if wizard is active.

---

# Task 3: Project Alias and Button-Based Project Selection

## Goal

Make project switching easy.

## Commands

Add:

```text
/addproject <alias> <absolute_path>
/use <alias>
/removeproject <alias>
```

Keep `/setproject <absolute_path>` working.

## Data Format

Update `projects.json` to support aliases:

```json
{
  "projects": [
    {
      "alias": "seller",
      "path": "/Users/me/Projects/seller-agent",
      "createdAt": "2026-06-01T00:00:00.000Z",
      "lastUsedAt": "2026-06-01T00:00:00.000Z",
      "scripts": {}
    }
  ]
}
```

Backward compatibility:

* If old `projects.json` contains plain strings, migrate them automatically.
* Generate alias from folder name if missing.

## Button Selection

When user taps:

```text
📂 Projects
```

or sends:

```text
/projects
```

Bot shows saved projects as inline buttons:

```text
[ seller ]
[ codexremote ]
[ Add Project ]
```

Tapping a project makes it active.

## Acceptance Criteria

* `/addproject seller /Users/me/Projects/seller-agent` works.
* `/use seller` switches active project.
* `/projects` shows inline buttons.
* Tapping project button switches active project.
* Old project data format is migrated safely.

---

# Task 4: Task History and Retry

## Goal

Store completed/running task history and allow retry.

## Data

Create:

```text
~/.codexremote/tasks.json
```

Example:

```json
{
  "tasks": [
    {
      "id": 1,
      "mode": "plan",
      "projectAlias": "seller",
      "projectPath": "/Users/me/Projects/seller-agent",
      "task": "create landing page",
      "status": "success",
      "startedAt": "2026-06-01T10:00:00.000Z",
      "finishedAt": "2026-06-01T10:02:00.000Z",
      "exitCode": 0,
      "logFile": "/Users/me/.codexremote/codex-runs/...",
      "summary": "Created landing page"
    }
  ]
}
```

## Commands

Add:

```text
/history
/task <id>
/retry <id>
```

## Behavior

* Every `/plan`, `/approve`, `/codex`, `/resume`, `/resume_last` creates a task record.
* Update status when finished.
* `/history` shows last 10 tasks with status.
* `/task <id>` shows task detail + buttons:

  * Retry
  * View Log
  * Status
* `/retry <id>` reruns same mode/task/project.

## Acceptance Criteria

* Tasks are saved.
* `/history` displays recent tasks.
* `/task <id>` works.
* `/retry <id>` reruns task.
* Failed tasks are marked failed.
* Quota/rate-limit tasks are marked `quota_limited` if detected.

---

# Task 5: Quick Actions After Task Completion

## Goal

After Codex completes or fails, show useful next action buttons.

## Success Buttons

After success:

```text
[📄 View Log]
[📊 Status]
[🔁 Retry]
[🧪 Run Tests]
[📦 Build]
[📁 Changed Files]
```

## Failure Buttons

After failure:

```text
[📄 View Log]
[🔁 Retry]
[🛠 Ask Codex to Fix]
[⛔ Stop]
[📊 Status]
```

## Pending Plan Buttons

After plan saved:

```text
[✅ Approve]
[❌ Reject]
[📝 Add Note]
[📋 View Pending]
[📄 Latest Log]
```

## Behavior

* Buttons reuse existing handlers.
* `Ask Codex to Fix` should create a direct `/codex` task with prompt based on latest log tail.
* `Changed Files` should show git changed files if project is a Git repo.

## Acceptance Criteria

* Success/failure messages include relevant buttons.
* Retry button works.
* View Log works.
* Changed Files works in Git repo.
* Ask Codex to Fix uses latest failed task/log context.

---

# Task 6: Project Scripts: Test / Build / Dev

## Goal

Allow users to run common project scripts from Telegram.

## Data

Each project can have scripts:

```json
{
  "alias": "seller",
  "path": "/Users/me/Projects/seller-agent",
  "scripts": {
    "test": "npm test",
    "build": "npm run build",
    "dev": "npm run dev"
  }
}
```

## Commands

Add:

```text
/scripts
/setscript <name> <command>
/runscript <name>
```

Common names:

```text
test
build
dev
lint
format
```

## Behavior

* `/scripts` shows configured scripts for active project.
* If no scripts are configured, auto-detect from:

  * `package.json`
  * `Makefile`
  * `pom.xml`
  * `go.mod`
  * `pyproject.toml`
* `/runscript test` runs the configured test command in active project.
* Save script logs.
* Show result.

## Safety

Scripts are user-configured. Run them through shell only if necessary. Clearly log the command.

## Acceptance Criteria

* `/scripts` works.
* `/setscript test npm test` works.
* `/runscript test` works.
* Quick action `Run Tests` uses project script named `test`.
* Quick action `Build` uses project script named `build`.

---

# Task 7: Settings Through Telegram

## Goal

Allow changing common config from Telegram.

## Command

Add:

```text
/settings
```

Also map reply keyboard button:

```text
⚙️ Settings
```

## Settings UI

Show inline buttons:

```text
[Permission Mode]
[Codex Binary]
[Message Limit]
[Log Throttle]
[Default Project]
[Refresh Commands]
```

## Editable Settings

### Permission Mode

Values:

```text
workspace-write
full-access
```

### Codex Binary

Example:

```text
codex
/opt/homebrew/bin/codex
```

### Message Limit

Default:

```text
3500
```

### Log Throttle

Default:

```text
1500
```

## Wizard

When a setting requires text input, use wizard state.

Example:

1. User taps `Codex Binary`.
2. Bot asks: `Send codex binary path or command.`
3. User sends `codex`.
4. Bot saves config.

## Acceptance Criteria

* `/settings` shows settings menu.
* Permission mode can be changed with buttons.
* Codex binary can be changed with wizard.
* Message limit can be changed.
* Log throttle can be changed.
* Config is persisted to `config.json`.

---

# Task 8: File Upload / Spec Upload

## Goal

Allow user to send files to Telegram and use them as task context.

## Supported Files

Support at least:

```text
.txt
.md
.json
.yaml
.yml
.js
.ts
tsx
jsx
py
java
go
xml
html
css
png
jpg
jpeg
webp
```

## Storage

Save uploaded files to:

```text
~/.codexremote/uploads/
```

Use safe filenames.

## Behavior

When user uploads a file:

1. Bot downloads it.
2. Saves it to uploads folder.
3. Shows buttons:

   * `Plan with this file`
   * `Run Codex with this file`
   * `Save into active project`
   * `Ignore`

For `Plan with this file`, call `/plan` with prompt:

```text
Use this uploaded file as context:
<file path>

User uploaded file name:
<original name>

Read it and create an implementation plan only.
```

For `Run Codex with this file`, call `/codex` with similar context.

For `Save into active project`, ask for target relative path.

## Acceptance Criteria

* Uploading `.md` file works.
* Bot saves uploaded file.
* Plan with file works.
* Run with file works.
* Save into active project works.
* Unsafe paths are rejected.

---

# Task 9: Conversation Task Mode

## Goal

Make the bot feel more natural by allowing temporary modes.

## Modes

Add modes:

```text
planning
direct_run
note
project_path
setting_input
```

## Example Flow

User taps:

```text
🧠 New Plan
```

Bot:

```text
Planning mode active.
Send your task now.
Use /cancel to exit.
```

User:

```text
Create landing page for football rules in Vietnamese
```

Bot runs planning workflow.

## Follow-Up Notes

After a plan exists, if user sends a normal text message without command, bot can ask:

```text
Do you want to add this as a note to the pending plan?
[Add Note]
[Ignore]
```

Do not automatically treat every normal message as a note unless in note mode.

## Acceptance Criteria

* Planning mode works.
* Direct run mode works.
* Note mode works.
* `/cancel` exits mode.
* Normal text messages do not accidentally trigger Codex unless a mode is active.

---

# Task 10: Dev Server / Local Preview Helper

## Goal

Help users run and preview local web apps.

## Commands

Add:

```text
/dev
/preview
/stopdev
```

## Behavior

### `/dev`

* Detect dev script for active project.
* Run it as background process.
* Save PID.
* Stream startup logs briefly.
* Detect local URL if possible:

  * `http://localhost:5173`
  * `http://localhost:3000`
  * `http://localhost:8080`
  * any URL printed in stdout

### `/preview`

* Show currently detected local preview URL.
* If no dev server running, suggest `/dev`.

### `/stopdev`

* Stop dev server process.

## Data

Store dev server state in `state.json`:

```json
{
  "devServer": {
    "projectPath": "/Users/me/Projects/app",
    "pid": 12345,
    "command": "npm run dev",
    "url": "http://localhost:5173",
    "startedAt": "2026-06-01T10:00:00.000Z"
  }
}
```

## Acceptance Criteria

* `/dev` starts dev server for Vite/Next/common npm app.
* `/preview` shows URL.
* `/stopdev` stops process.
* Dev server does not block the bot.
* Logs are saved.

---

# Quota / Rate Limit Detection

## Goal

If Codex hits quota, rate limit, usage limit, authentication, or token limit, the bot must notify the user clearly.

## Detection

Inspect Codex stdout/stderr/final output for patterns like:

```text
quota
rate limit
rate_limit
usage limit
too many requests
429
insufficient_quota
billing
authentication failed
unauthorized
context length
maximum context
token limit
```

## Task Status

If detected, mark task status as:

```text
quota_limited
```

or:

```text
auth_error
token_limit
rate_limited
```

## Telegram Message

Example:

```text
Codex stopped because of a quota/rate limit issue.

Detected:
rate limit / 429

What you can do:
- Wait and retry later
- Check Codex/OpenAI account quota
- Reduce task size
- Use /retry <task_id> later
```

## Acceptance Criteria

* Quota/rate-limit output is detected.
* User receives a clear message.
* Task history records status correctly.
* `/status` shows quota issue if latest task hit limit.

---

# Live Testing Requirement

After implementing all tasks, perform a real manual test of the entire bot flow.

## Required Live Tests

Run these from Telegram:

```text
/start
/help
/status
/settings
/projects
/addproject test <valid_test_project_path>
/use test
/current
/plan create a simple markdown file named CODEXREMOTE_TEST.md
/note keep it simple
/pending
/approve
/log
/history
/task <latest_id>
/retry <latest_id>
/scripts
/setscript test echo test-ok
/runscript test
/dev
/preview
/stopdev
```

Also test buttons:

* Main reply keyboard
* Project buttons
* Approve button
* Reject button
* View Log button
* Retry button
* Run Tests button
* Settings buttons

## Test Report

At the end, create or update:

```text
TEST_REPORT.md
```

Include:

```text
Implemented tasks:
- Task 1 ...
- Task 2 ...

Manual tests:
- /start: pass/fail
- /help: pass/fail
- /plan: pass/fail
- /approve: pass/fail
...

Quota/rate limit:
- Detected: yes/no
- Any quota error during live test: yes/no
- Details if any

Known limitations:
- ...
```

---

# Final Acceptance Criteria

The roadmap is complete when:

1. All 10 tasks are implemented.
2. All existing commands still work.
3. Reply keyboard works.
4. Wizard flows work.
5. Project alias works.
6. Task history works.
7. Quick actions work.
8. Project scripts work.
9. Settings through Telegram work.
10. File upload works.
11. Conversation task mode works.
12. Dev server preview works.
13. Quota/rate-limit detection works.
14. Live Telegram test is performed.
15. `TEST_REPORT.md` is created.
16. README is updated.
17. Bot does not hang waiting for Codex stdin.
18. Codex runner still uses:

    ```js
    stdio: ['ignore', 'pipe', 'pipe']
    ```


# SPEC: Build `codex-remote` — Telegram Remote Controller for Codex CLI on macOS

## 1. Goal

Build a lightweight Node.js Telegram bot named `codex-remote`.

The bot runs directly on my Mac and lets me control Codex CLI through Telegram.

Main use cases:

1. I can select an active project folder from Telegram.
2. I can send a task to Codex.
3. Codex runs inside the selected project folder.
4. The bot streams short logs back to Telegram in real time.
5. The bot saves full logs to local files.
6. I can ask Codex to only create a plan.
7. I can ask Codex to execute the task directly.
8. I can stop the currently running Codex process.

This is the first MVP. Keep it simple, stable, and easy to run.

---

## 2. Tech Stack

Use:

* Node.js
* `node-telegram-bot-api`
* `dotenv`
* Native Node.js modules:

  * `child_process`
  * `fs`
  * `path`
  * `os`

Do not use a database for this MVP.

Persist state in local JSON files.

---

## 3. Runtime Environment

The bot runs directly on macOS.

Codex CLI is already installed on the machine.

The bot must call Codex using this format:

```bash
codex exec --cd PROJECT_DIR --sandbox workspace-write "TASK"
```

For now, do not integrate Claude Code CLI.

---

## 4. Project Name

The project name is:

```text
codex-remote
```

Expected root structure:

```text
codex-remote/
  package.json
  .env.example
  README.md
  src/
    index.js
    config.js
    telegram.js
    codexRunner.js
    projectStore.js
    logStore.js
    utils.js
  data/
    projects.json
    state.json
  logs/
```

If a simpler structure is better, it is acceptable, but keep the code clean and easy to extend.

---

## 5. Environment Variables

Create `.env.example`:

```env
TELEGRAM_BOT_TOKEN=
TELEGRAM_ALLOWED_USER_ID=
DEFAULT_PROJECT_DIR=
LOG_DIR=./logs
DATA_DIR=./data
CODEX_BIN=codex
CODEX_SANDBOX=workspace-write
MAX_TELEGRAM_MESSAGE_LENGTH=3500
LOG_THROTTLE_MS=1500
```

Rules:

* `TELEGRAM_BOT_TOKEN` is required.
* `TELEGRAM_ALLOWED_USER_ID` is required.
* Only the allowed Telegram user can use the bot.
* If `DEFAULT_PROJECT_DIR` is provided, use it as the initial active project.
* If `DEFAULT_PROJECT_DIR` is not provided, the user must set a project using Telegram.

---

## 6. Telegram Commands for MVP

Implement only these commands first:

```text
/start
/help
/status
/stop
/projects
/setproject <absolute_path>
/current
/plan <task>
/codex <task>
/log
```

Do not implement `/approve`, `/reject`, or advanced workflow yet.

---

## 7. Command Behavior

### `/start`

Reply with a short welcome message and show available commands.

### `/help`

Show all commands and examples.

Example response:

```text
Available commands:

/setproject /Users/me/Projects/my-app
/current
/projects
/plan check architecture and propose safe refactor
/codex implement the refactor safely and run tests
/status
/stop
/log
```

### `/setproject <absolute_path>`

Set the active project directory.

Requirements:

* Path must be absolute.
* Path must exist.
* Path must be a directory.
* Save it to `data/state.json`.
* Also add it to `data/projects.json` if not already present.

Example:

```text
/setproject /Users/tuan/Projects/seller-agent
```

Success response:

```text
Active project set to:
/Users/tuan/Projects/seller-agent
```

### `/projects`

Show saved project paths.

Example:

```text
Saved projects:
1. /Users/tuan/Projects/seller-agent
2. /Users/tuan/Projects/codex-remote

Use:
/setproject /absolute/path
```

### `/current`

Show current active project.

If no active project:

```text
No active project selected. Use:
/setproject /absolute/path
```

### `/plan <task>`

Run Codex in planning mode.

The bot should call:

```bash
codex exec --cd ACTIVE_PROJECT --sandbox workspace-write "Read the project, analyze the request, and create a clear implementation plan only. Do not modify files. Do not run destructive commands. User request: <task>"
```

Important:

* `/plan` should strongly instruct Codex not to edit files.
* Save full log.
* Send short real-time log chunks.
* Send final result when process ends.

### `/codex <task>`

Run Codex to execute the task.

The bot should call:

```bash
codex exec --cd ACTIVE_PROJECT --sandbox workspace-write "<task>"
```

Requirements:

* Use active project.
* Stream short logs back to Telegram.
* Save full log to file.
* Send final result when done.
* Only allow one running Codex process at a time.

### `/status`

If no process is running:

```text
No Codex task is running.
Current project: <path or none>
```

If a process is running:

```text
Codex is running.
Project: <active project>
Started at: <time>
Log file: <path>
```

### `/stop`

Stop the currently running Codex process.

Use `SIGTERM` first.

If the process does not stop after a short delay, use `SIGKILL`.

Response:

```text
Stopped current Codex task.
```

If nothing is running:

```text
No running task to stop.
```

### `/log`

Send the latest log tail.

Requirements:

* Read the most recent log file.
* Send only the last 3500 characters to Telegram.
* If no logs exist, say so.

---

## 8. State Persistence

Use JSON files.

### `data/state.json`

Example:

```json
{
  "activeProject": "/Users/tuan/Projects/seller-agent",
  "lastLogFile": "./logs/2026-06-01_20-30-15_codex.log"
}
```

### `data/projects.json`

Example:

```json
{
  "projects": [
    "/Users/tuan/Projects/seller-agent",
    "/Users/tuan/Projects/codex-remote"
  ]
}
```

Create these files automatically if they do not exist.

---

## 9. Log System

Create one log file per Codex run.

Log filename format:

```text
YYYY-MM-DD_HH-mm-ss_codex.log
```

For each run, log:

```text
Started at:
Project:
Command:
Task:
---
<full stdout and stderr>
---
Finished at:
Exit code:
```

Telegram streaming rules:

* Do not send every tiny output immediately.
* Buffer logs and send chunks every `LOG_THROTTLE_MS`.
* Each Telegram message must be limited to `MAX_TELEGRAM_MESSAGE_LENGTH`.
* If output is too noisy, send summarized chunks.
* Always save full raw output to log file.

---

## 10. Process Management

Only one Codex process can run at a time.

If user starts `/plan` or `/codex` while one task is running:

```text
A Codex task is already running. Use /status or /stop.
```

Keep in memory:

```js
currentProcess = {
  child,
  startedAt,
  project,
  task,
  mode,
  logFile
}
```

When process exits, clear `currentProcess`.

---

## 11. Security Rules for MVP

The user explicitly allows full execution behavior through Codex.

However, still implement minimum safety:

1. Only allow one Telegram user based on `TELEGRAM_ALLOWED_USER_ID`.
2. Do not accept commands from other users.
3. Do not expose `.env` content.
4. Do not print Telegram bot token.
5. Do not run arbitrary shell commands from Telegram.
6. Only call the Codex binary with controlled arguments.
7. Project path must be an existing absolute directory.

The bot does not need to block dangerous Codex behavior in this MVP.

---

## 12. Error Handling

Handle these cases clearly:

* Missing `.env`
* Missing `TELEGRAM_BOT_TOKEN`
* Missing `TELEGRAM_ALLOWED_USER_ID`
* Codex command not found
* No active project selected
* Invalid project path
* Codex process exits with non-zero code
* Telegram send message fails because message is too long
* Log file cannot be written

User-facing messages should be short and clear.

---

## 13. README Requirements

Create a clear `README.md` with:

### Installation

```bash
npm install
cp .env.example .env
```

### Run

```bash
npm start
```

### Development

```bash
npm run dev
```

If using `nodemon`, add it as a dev dependency. If not, skip dev mode.

### PM2 optional run

```bash
npm install -g pm2
pm2 start src/index.js --name codex-remote
pm2 save
```

### Telegram setup

Explain:

1. Create bot with BotFather.
2. Put token into `.env`.
3. Get Telegram user ID.
4. Put user ID into `.env`.
5. Run the bot.
6. Use `/setproject`.

### Example commands

```text
/setproject /Users/tuan/Projects/seller-agent
/current
/plan analyze current architecture and propose safe refactor
/codex implement the approved refactor and run tests
/status
/log
/stop
```

---

## 14. Package Scripts

`package.json` should include:

```json
{
  "scripts": {
    "start": "node src/index.js"
  }
}
```

Optional:

```json
{
  "scripts": {
    "dev": "nodemon src/index.js"
  }
}
```

---

## 15. Implementation Plan

Implement in small safe steps:

1. Initialize Node.js project.
2. Add dependencies.
3. Create config loader.
4. Create data directory and JSON state utilities.
5. Implement project store:

   * get active project
   * set active project
   * list projects
6. Implement log store:

   * create log file
   * append log
   * read latest tail
7. Implement Codex runner:

   * spawn Codex
   * stream stdout/stderr
   * throttle Telegram output
   * write full log
   * stop process
8. Implement Telegram bot commands.
9. Add README.
10. Test manually.

---

## 16. Manual Test Checklist

After implementation, test these commands:

```text
/start
/help
/current
/projects
/setproject /invalid/path
/setproject /Users/tuan/Projects/seller-agent
/current
/plan inspect this project and summarize architecture only
/status
/log
/codex create a small TODO file named CODEX_REMOTE_TEST.md
/log
/stop
```

Expected behavior:

* Invalid project path is rejected.
* Valid project path is saved.
* `/current` returns active project.
* `/plan` runs Codex without editing files.
* `/codex` runs Codex in the selected project.
* Logs are streamed to Telegram.
* Full logs are saved in `logs/`.
* `/log` returns latest log tail.
* `/stop` stops running process.

---

## 17. Acceptance Criteria

The task is complete when:

1. `npm install` works.
2. `.env.example` exists.
3. `npm start` starts the Telegram bot.
4. Only the allowed Telegram user can use the bot.
5. `/setproject` can set an active project.
6. `/current` shows the active project.
7. `/projects` shows saved projects.
8. `/plan` calls Codex in planning-only mode.
9. `/codex` calls Codex in execution mode.
10. Codex runs inside the selected active project.
11. Real-time short logs are sent to Telegram.
12. Full logs are saved locally.
13. `/log` returns latest log tail.
14. `/status` shows running state.
15. `/stop` can stop a running Codex task.
16. The code is clean and easy to extend later.

---

## 18. Future Features — Do Not Implement Now

Do not implement these in the MVP, but keep the code structure extendable for them:

* `/approve`
* `/reject`
* task queue
* SQLite database
* multi-user support
* Docker support
* Claude Code CLI support
* webhook mode
* Git branch safety mode
* automatic PR creation
* Telegram inline buttons
* project aliases
* conversation memory per project
* file upload from Telegram into project
* scheduled tasks

---

## 19. Important Coding Style

Keep the code simple.

Prefer readable functions over complex abstractions.

Do not over-engineer.

Make the MVP work reliably first.

Use clear error messages.

Avoid huge single-file code if possible.

Do not hardcode my local path.

Use `.env` and `/setproject`.

---

## 20. Final Deliverables

When finished, provide:

1. Summary of files created.
2. How to install.
3. How to configure `.env`.
4. How to run.
5. Example Telegram commands.
6. Any limitations.
7. Manual test result.


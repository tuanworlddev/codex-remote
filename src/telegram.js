const TelegramBot = require('node-telegram-bot-api');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  addNotePromptKeyboard,
  authInProgressKeyboard,
  authLoggedInKeyboard,
  authLoggedOutKeyboard,
  finishedTaskKeyboard,
  mainMenuKeyboard,
  permissionKeyboard,
  pendingPlanKeyboard,
  pendingViewKeyboard,
  projectMenuKeyboard,
  projectsKeyboard,
  replyMainMenuKeyboard,
  runningTaskKeyboard,
  sessionsKeyboard,
  settingsKeyboard,
  taskFailureKeyboard,
  taskSuccessKeyboard,
  uploadKeyboard
} = require('./keyboards');
const { discoverSessions } = require('./sessionDiscovery');
const { detectScripts, runShellCommand } = require('./scriptRunner');
const { registerBotCommands } = require('./telegramCommands');
const {
  buildAuthStatusMessage,
  extractDeviceCodeLines,
  extractUrls,
  latestUsefulAuthTail,
  runCommandCollect,
  sanitizeSecretOutput
} = require('./codexAuth');
const { ensureDir, limitText, safeFilename, shellQuote } = require('./utils');
const { createDoctorReport } = require('./telegram/doctor');
const { HELP_TEXT } = require('./telegram/helpText');
const {
  formatPendingPlan,
  formatSessionTime,
  noActiveProjectMessage,
  shortTitle
} = require('./telegram/formatters');
const { projectSlug, uniqueProjectPath } = require('./telegram/projectUtils');
const { createTaskTracker } = require('./telegram/taskTracking');

const CALLBACK_PREFIX = 'codexremote:';

function createTelegramBot(config, projectStore, logStore, codexRunner, taskStore) {
  const bot = new TelegramBot(config.telegramBotToken, { polling: true });
  registerBotCommands(bot, console);
  let currentLoginProcess = null;

  function isAllowedUser(userId) {
    return String(userId) === String(config.allowedUserId);
  }

  function isAllowed(msg) {
    return isAllowedUser(msg.from && msg.from.id);
  }

  async function send(chatId, text, options) {
    const sanitizedText = sanitizeSecretOutput(String(text || ''));
    const message = sanitizedText.length > config.maxTelegramMessageLength
      ? sanitizedText.slice(sanitizedText.length - config.maxTelegramMessageLength)
      : sanitizedText;

    await bot.sendMessage(chatId, message, options);
  }

  function requireAllowed(handler) {
    return async (msg, match) => {
      if (!isAllowed(msg)) {
        return;
      }

      try {
        await handler(msg.chat.id, match);
      } catch (error) {
        await send(msg.chat.id, error.message || 'Unexpected error.');
      }
    };
  }

  const { startTrackedCodex } = createTaskTracker({
    projectStore,
    taskStore,
    codexRunner,
    send
  });

  async function activeProjectOrReply(chatId) {
    const activeProject = projectStore.getActiveProject();
    if (!activeProject) {
      await send(chatId, noActiveProjectMessage());
      return null;
    }

    return activeProject;
  }

  function currentProjectAlias(projectPath) {
    const project = projectStore.getProjectByPath(projectPath);
    return project ? project.alias : null;
  }

  async function handleHelp(chatId) {
    await send(chatId, HELP_TEXT, replyMainMenuKeyboard());
  }

  function authKeyboardForState(state) {
    if (state === 'logged_in') {
      return authLoggedInKeyboard();
    }
    if (state === 'in_progress') {
      return authInProgressKeyboard();
    }
    return authLoggedOutKeyboard();
  }

  async function getCodexAuthStatus() {
    return runCommandCollect({
      command: config.codexBin,
      args: ['login', 'status'],
      cwd: os.homedir(),
      env: process.env,
      timeoutMs: 30000
    });
  }

  function stopLoginProcess(loginProcess, signal) {
    if (!loginProcess || !loginProcess.child) {
      return;
    }

    try {
      loginProcess.child.kill(signal || 'SIGTERM');
    } catch (_) {
      // Process already exited.
    }
  }

  async function handleAuthStatus(chatId) {
    if (currentLoginProcess) {
      await send(
        chatId,
        'Codex login is in progress.\n\nComplete the browser/device flow, then check again.',
        authKeyboardForState('in_progress')
      );
      return;
    }

    const result = await getCodexAuthStatus();
    const state = result.code === 0 ? 'logged_in' : 'logged_out';
    const message = buildAuthStatusMessage(result, authKeyboardForState(state));
    await send(chatId, message.text, message.options);
  }

  async function handleLogout(chatId) {
    if (currentLoginProcess) {
      await send(chatId, 'Codex login is already in progress.\nPlease complete it or wait until it times out.', authInProgressKeyboard());
      return;
    }

    if (codexRunner.getStatus()) {
      await send(chatId, 'A Codex task is currently running.\nStop it first with /stop, then use /logout.');
      return;
    }

    const result = await runCommandCollect({
      command: config.codexBin,
      args: ['logout'],
      cwd: os.homedir(),
      env: process.env,
      timeoutMs: 30000
    });

    if (result.code !== 0) {
      const details = latestUsefulAuthTail([result.stdout, result.stderr].join('\n'), 1500);
      await send(
        chatId,
        details
          ? `Codex logout failed.\n\nLatest output:\n${details}`
          : 'Codex logout failed.',
        authLoggedOutKeyboard()
      );
      return;
    }

    const status = await getCodexAuthStatus();
    if (status.code === 0) {
      await send(
        chatId,
        'Codex logout completed.\nWarning: Codex still appears to be logged in.',
        authLoggedInKeyboard()
      );
      return;
    }

    await send(chatId, 'Codex logout completed.\nYou are now signed out.', authLoggedOutKeyboard());
  }

  async function handleLogin(chatId) {
    if (codexRunner.getStatus()) {
      await send(chatId, 'A Codex task is currently running.\nStop it first with /stop, then use /login.');
      return;
    }

    if (currentLoginProcess) {
      await send(chatId, 'Codex login is already in progress.\nPlease complete it or wait until it times out.', authInProgressKeyboard());
      return;
    }

    await send(
      chatId,
      'Starting Codex login...\n\nI will send the login link/code here.',
      authInProgressKeyboard()
    );

    const child = spawn(config.codexBin, ['login', '--device-auth'], {
      cwd: os.homedir(),
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    currentLoginProcess = {
      child,
      startedAt: new Date(),
      logTail: '',
      urlsSent: new Set(),
      linesSent: new Set(),
      settled: false,
      timeout: null
    };

    const appendAuthOutput = async (chunk) => {
      if (!currentLoginProcess || currentLoginProcess.child !== child) {
        return;
      }

      const text = chunk.toString();
      currentLoginProcess.logTail = latestUsefulAuthTail(
        `${currentLoginProcess.logTail}\n${text}`,
        4000
      );

      const urls = extractUrls(text);
      for (const url of urls) {
        const sanitizedUrl = sanitizeSecretOutput(url);
        if (!currentLoginProcess.urlsSent.has(sanitizedUrl)) {
          currentLoginProcess.urlsSent.add(sanitizedUrl);
          await send(chatId, sanitizedUrl, authInProgressKeyboard());
        }
      }

      const lines = extractDeviceCodeLines(text);
      for (const line of lines) {
        const sanitizedLine = sanitizeSecretOutput(line);
        if (!currentLoginProcess.linesSent.has(sanitizedLine)) {
          currentLoginProcess.linesSent.add(sanitizedLine);
          await send(chatId, sanitizedLine, authInProgressKeyboard());
        }
      }
    };

    currentLoginProcess.timeout = setTimeout(async () => {
      const loginProcess = currentLoginProcess;
      if (!loginProcess || loginProcess.child !== child || loginProcess.settled) {
        return;
      }

      loginProcess.settled = true;
      stopLoginProcess(loginProcess, 'SIGTERM');
      setTimeout(() => stopLoginProcess(loginProcess, 'SIGKILL'), 3000);
      currentLoginProcess = null;
      await send(chatId, 'Codex login timed out.\n\nUse /login to try again.', authLoggedOutKeyboard());
    }, config.codexLoginTimeoutMs);

    child.stdout.on('data', appendAuthOutput);
    child.stderr.on('data', appendAuthOutput);

    child.on('error', async (error) => {
      const loginProcess = currentLoginProcess;
      if (!loginProcess || loginProcess.child !== child || loginProcess.settled) {
        return;
      }

      loginProcess.settled = true;
      if (loginProcess.timeout) {
        clearTimeout(loginProcess.timeout);
      }
      currentLoginProcess = null;
      await send(chatId, `Could not start Codex login: ${sanitizeSecretOutput(error.message)}`, authLoggedOutKeyboard());
    });

    child.on('close', async (code) => {
      const loginProcess = currentLoginProcess;
      if (!loginProcess || loginProcess.child !== child || loginProcess.settled) {
        return;
      }

      loginProcess.settled = true;
      if (loginProcess.timeout) {
        clearTimeout(loginProcess.timeout);
      }
      currentLoginProcess = null;

      if (code === 0) {
        const status = await getCodexAuthStatus();
        if (status.code === 0) {
          await send(
            chatId,
            'Codex login completed successfully.\n\nYou can now use:\n/plan <task>\n/codex <task>',
            authLoggedInKeyboard()
          );
          return;
        }
      }

      const tail = latestUsefulAuthTail(loginProcess.logTail, 1500);
      await send(
        chatId,
        tail
          ? `Codex login did not complete.\n\nUse /login to try again.\nLatest output:\n${tail}`
          : 'Codex login did not complete.\n\nUse /login to try again.',
        authLoggedOutKeyboard()
      );
    });
  }

  async function handleStart(chatId) {
    const activeProject = projectStore.getActiveProject();
    const lines = [
      'CodexRemote is ready.',
      '',
      'Use /setproject to choose a project.',
      'Use /login to sign in to Codex if needed.',
      'Use /plan to create a plan first.',
      'Use /codex to run Codex directly.',
      'Use /help to see all commands.'
    ];

    if (activeProject) {
      lines.push('', 'Current project:', activeProject);
    }

    await send(chatId, lines.join('\n'), replyMainMenuKeyboard());
  }

  async function handleSetProject(chatId, projectPath) {
    const trimmedPath = (projectPath || '').trim();
    if (!trimmedPath) {
      await send(chatId, 'Usage:\n/setproject /absolute/path');
      return;
    }

    const activeProject = projectStore.setActiveProject(trimmedPath);
    await send(chatId, `Active project set to:\n${activeProject}`);
  }

  async function handleAddProject(chatId, alias, projectPath) {
    if (!alias || !projectPath) {
      await send(chatId, 'Usage:\n/addproject <alias> <absolute_path>');
      return;
    }

    const project = projectStore.addProject(alias, projectPath);
    await send(chatId, `Project added:\n${project.alias} -> ${project.path}`);
  }

  async function handleNewProject(chatId, projectName) {
    const trimmedName = String(projectName || '').trim();
    if (!trimmedName) {
      await send(chatId, 'Usage:\n/newproject <Project name>');
      return;
    }

    const slug = projectSlug(trimmedName);
    if (!slug) {
      await send(chatId, 'Project name must contain letters or numbers.');
      return;
    }

    const parentDir = path.resolve(config.defaultProjectDir || path.join(os.homedir(), 'Projects'));
    ensureDir(parentDir);

    const projectPath = uniqueProjectPath(parentDir, slug);
    ensureDir(projectPath);
    const activeProject = projectStore.setActiveProject(projectPath);
    const project = projectStore.getProjectByPath(activeProject);

    await send(
      chatId,
      [
        'New project created and activated.',
        `Name: ${trimmedName}`,
        `Alias: ${project ? project.alias : slug}`,
        `Path: ${activeProject}`
      ].join('\n')
    );
  }

  async function handleUseProject(chatId, alias) {
    if (!alias) {
      await send(chatId, 'Usage:\n/use <alias>');
      return;
    }

    const project = projectStore.useProject(alias);
    await send(chatId, `Active project set to:\n${project.alias}\n${project.path}`);
  }

  async function handleRemoveProject(chatId, alias) {
    if (!alias) {
      await send(chatId, 'Usage:\n/removeproject <alias>');
      return;
    }

    const project = projectStore.removeProject(alias);
    await send(chatId, `Project removed:\n${project.alias}`);
  }

  async function handleProjects(chatId) {
    const projects = projectStore.listProjects();
    if (projects.length === 0) {
      await send(chatId, 'No saved projects.\n\nUse /addproject <alias> <absolute_path> or tap Add Project.', projectsKeyboard([]));
      return;
    }

    const list = projects.map((project, index) => `${index + 1}. ${project.alias} -> ${project.path}`).join('\n');
    await send(chatId, `Saved projects:\n${list}\n\nTap a project or use /use <alias>.`, projectsKeyboard(projects));
  }

  async function handleCurrent(chatId) {
    const activeProject = projectStore.getActiveProject();
    if (!activeProject) {
      await send(chatId, noActiveProjectMessage());
      return;
    }

    const project = projectStore.getActiveProjectRecord();
    await send(chatId, `Current project:\n${project ? `${project.alias}\n${project.path}` : activeProject}`);
  }

  async function handleStatus(chatId) {
    const status = codexRunner.getStatus();
    if (!status) {
      const latestTask = taskStore && taskStore.latestTask();
      await send(
        chatId,
        [
          'No Codex task is running.',
          `Current project: ${projectStore.getActiveProject() || 'none'}`,
          `Permission mode: ${config.codexPermissionMode || 'full-access'}`,
          latestTask && ['quota_limited', 'rate_limited', 'auth_error', 'token_limit'].includes(latestTask.status)
            ? `Latest issue: ${latestTask.status} (${latestTask.summary || 'see /log'})`
            : null
        ].filter(Boolean).join('\n')
      );
      return;
    }

    await send(
      chatId,
      [
        'Codex is running.',
        `Project: ${status.project}`,
        `Permission mode: ${config.codexPermissionMode || 'full-access'}`,
        `Task: ${status.mode}`,
        `Started at: ${status.startedAtText}`,
        `Log file: ${status.logFile}`
      ].join('\n')
    );
  }

  async function handleStop(chatId) {
    const stopped = codexRunner.stop();
    if (!stopped) {
      await send(chatId, 'No running task to stop.');
      return;
    }

    await send(chatId, 'Stopped current Codex task.');
  }

  async function handleLog(chatId) {
    const latest = logStore.readLatestTail(config.maxTelegramMessageLength);
    if (!latest) {
      await send(chatId, 'No logs found.');
      return;
    }

    await send(chatId, latest.text || 'Latest log is empty.');
  }

  async function handlePending(chatId) {
    const pendingPlan = projectStore.getPendingPlan();
    if (!pendingPlan) {
      await send(chatId, 'No pending plan.\nUse /plan <task> first.');
      return;
    }

    await send(chatId, formatPendingPlan(pendingPlan), pendingViewKeyboard());
  }

  async function handleNote(chatId, note) {
    const trimmedNote = (note || '').trim();
    if (!trimmedNote) {
      await send(chatId, 'Usage:\n/note <message>');
      return;
    }

    const pendingPlan = projectStore.addPendingPlanNote(trimmedNote);
    if (!pendingPlan) {
      await send(chatId, 'No pending plan. Use /plan <task> first.');
      return;
    }

    await send(chatId, 'Note added to pending plan.\nUse /approve to implement or /pending to review.', pendingViewKeyboard());
  }

  async function handleReject(chatId) {
    const pendingPlan = projectStore.getPendingPlan();
    if (!pendingPlan) {
      await send(chatId, 'No pending plan to reject.');
      return;
    }

    projectStore.clearPendingPlan();
    await send(chatId, 'Pending plan rejected and cleared.');
  }

  async function handleApprove(chatId) {
    const pendingPlan = projectStore.getPendingPlan();
    if (!pendingPlan) {
      await send(chatId, 'No pending plan. Use /plan <task> first.');
      return;
    }

    const validationError = projectStore.validateProject(pendingPlan.project);
    if (validationError) {
      await send(chatId, `Pending plan project is invalid: ${validationError}`);
      return;
    }

    startTrackedCodex({
      chatId,
      mode: 'approve',
      project: pendingPlan.project,
      task: pendingPlan,
      retry: { type: 'approve' },
      onComplete: async ({ code }) => {
        if (code === 0) {
          projectStore.clearPendingPlan();
          await send(chatId, 'Approved task finished. Pending plan cleared.', finishedTaskKeyboard());
        } else {
          await send(chatId, 'Approved task failed. Pending plan kept so you can retry or add notes.', pendingPlanKeyboard());
        }
      }
    });
    await send(
      chatId,
      [
        'Codex task started.',
        '',
        'Mode: approve',
        `Project: ${pendingPlan.project}`
      ].join('\n'),
      runningTaskKeyboard()
    );
  }

  async function handlePlan(chatId, task) {
    const trimmedTask = (task || '').trim();
    if (!trimmedTask) {
      await send(chatId, 'Usage:\n/plan <task>');
      return;
    }

    const project = await activeProjectOrReply(chatId);
    if (!project) {
      return;
    }

    startTrackedCodex({
      chatId,
      mode: 'plan',
      project,
      task: trimmedTask,
      onComplete: async ({ code, logFile, output }) => {
        if (code !== 0) {
          await send(chatId, 'Plan failed. No pending plan was saved.', finishedTaskKeyboard());
          return;
        }

        projectStore.setPendingPlan({
          task: trimmedTask,
          project,
          planText: output.trim(),
          notes: [],
          createdAt: new Date().toISOString(),
          logFile
        });

        await send(
          chatId,
          [
            'Plan saved.',
            '',
            'Next actions:',
            '- Add note: /note <your instruction>',
            '- Approve: tap Approve or send /approve',
            '- Reject: tap Reject or send /reject'
          ].join('\n'),
          pendingPlanKeyboard()
        );
      },
      getFinalMessageOptions: ({ code }) => (code === 0 ? pendingPlanKeyboard() : finishedTaskKeyboard())
    });
    await send(
      chatId,
      [
        'Codex task started.',
        '',
        'Mode: plan',
        `Project: ${project}`
      ].join('\n'),
      runningTaskKeyboard()
    );
  }

  async function handleCodex(chatId, task) {
    const trimmedTask = (task || '').trim();
    if (!trimmedTask) {
      await send(chatId, 'Usage:\n/codex <task>');
      return;
    }

    const project = await activeProjectOrReply(chatId);
    if (!project) {
      return;
    }

    startTrackedCodex({
      chatId,
      mode: 'codex',
      project,
      task: trimmedTask
    });
    await send(
      chatId,
      [
        'Codex task started.',
        '',
        'Mode: codex',
        `Project: ${project}`
      ].join('\n'),
      runningTaskKeyboard()
    );
  }

  async function handleSessions(chatId, mode) {
    const activeProject = await activeProjectOrReply(chatId);
    if (!activeProject) {
      return;
    }

    const showAll = String(mode || '').trim() === 'all';
    const result = discoverSessions({
      activeProject,
      all: showAll,
      limit: 5
    });

    if (result.missing) {
      await send(chatId, `No Codex sessions found.\nMissing: ${result.rootDir}`);
      return;
    }

    if (result.sessions.length === 0) {
      await send(chatId, 'No Codex sessions found.');
      return;
    }

    const sessionCache = {};
    const sessions = result.sessions.map((session, index) => {
      const key = String(index + 1);
      sessionCache[key] = {
        sessionId: session.sessionId,
        path: session.path,
        title: session.title,
        mtime: session.mtime,
        project: session.cwd || null
      };
      return {
        ...session,
        cacheKey: key
      };
    });
    projectStore.setSessionCache(sessionCache);

    const lines = sessions.map((session, index) => {
      const projectLabel = session.cwdMatches
        ? 'active project'
        : session.projectLabel;
      return `${index + 1}. ${formatSessionTime(session.mtime)} - ${shortTitle(session.title)} (${projectLabel})`;
    });

    await send(
      chatId,
      [
        'Recent Codex sessions:',
        '',
        ...lines,
        '',
        'Tap a session to resume it.'
      ].join('\n'),
      sessionsKeyboard(sessions)
    );
  }

  async function handleResume(chatId, sessionId) {
    const trimmedSessionId = (sessionId || '').trim();
    if (!trimmedSessionId) {
      await send(chatId, 'Usage:\n/resume <session_id>');
      return;
    }

    const project = await activeProjectOrReply(chatId);
    if (!project) {
      return;
    }

    startTrackedCodex({
      chatId,
      mode: 'resume',
      project,
      task: trimmedSessionId,
      retry: { type: 'resume', sessionId: trimmedSessionId },
      startFn: ({ project: runProject, sendMessage, onComplete, getFinalMessageOptions }) => codexRunner.resumeSession({
        project: runProject,
        sessionId: trimmedSessionId,
        sendMessage,
        onComplete,
        getFinalMessageOptions
      })
    });

    await send(
      chatId,
      [
        'Codex task started.',
        '',
        'Mode: resume',
        `Project: ${project}`,
        `Session: ${trimmedSessionId}`
      ].join('\n'),
      runningTaskKeyboard()
    );
  }

  async function handleResumeFromCache(chatId, cacheKey) {
    const cached = projectStore.getSessionCacheEntry(cacheKey);
    if (!cached || !cached.sessionId) {
      await send(chatId, 'Session button expired. Use /sessions again.');
      return;
    }

    await handleResume(chatId, cached.sessionId);
  }

  async function handleResumeLast(chatId, task, requireTask) {
    const trimmedTask = (task || '').trim();
    if (requireTask && !trimmedTask) {
      await send(chatId, 'Usage:\n/resume_last <task>');
      return;
    }

    const project = await activeProjectOrReply(chatId);
    if (!project) {
      return;
    }

    startTrackedCodex({
      chatId,
      mode: 'resume_last',
      project,
      task: trimmedTask,
      retry: { type: 'resume_last', task: trimmedTask },
      startFn: ({ project: runProject, task: runTask, sendMessage, onComplete, getFinalMessageOptions }) => codexRunner.resumeLast({
        project: runProject,
        task: runTask,
        sendMessage,
        onComplete,
        getFinalMessageOptions
      })
    });

    await send(
      chatId,
      [
        'Codex task started.',
        '',
        'Mode: resume_last',
        `Project: ${project}`
      ].join('\n'),
      runningTaskKeyboard()
    );
  }

  async function handleHistory(chatId) {
    const tasks = taskStore ? taskStore.recentTasks(10) : [];
    if (tasks.length === 0) {
      await send(chatId, 'No task history yet.');
      return;
    }

    const lines = tasks.map((task) => `#${task.id} ${task.status} ${task.mode} - ${shortTitle(task.task)}`);
    await send(chatId, ['Recent tasks:', '', ...lines, '', 'Use /task <id> or /retry <id>.'].join('\n'));
  }

  async function handleTaskDetail(chatId, id) {
    const task = taskStore && taskStore.getTask(id);
    if (!task) {
      await send(chatId, 'Task not found.');
      return;
    }

    await send(
      chatId,
      [
        `Task #${task.id}`,
        `Status: ${task.status}`,
        `Mode: ${task.mode}`,
        `Project: ${task.projectAlias || task.projectPath}`,
        `Started: ${task.startedAt}`,
        `Finished: ${task.finishedAt || 'running'}`,
        `Exit code: ${task.exitCode === null ? 'none' : task.exitCode}`,
        `Log: ${task.logFile || 'none'}`,
        '',
        `Task: ${task.task}`,
        task.summary ? `\nSummary: ${task.summary}` : ''
      ].join('\n'),
      task.status === 'success' ? taskSuccessKeyboard(task.id) : taskFailureKeyboard(task.id)
    );
  }

  async function handleRetry(chatId, id) {
    const task = taskStore && taskStore.getTask(id);
    if (!task) {
      await send(chatId, 'Task not found.');
      return;
    }

    const retry = task.retry || { type: task.mode, task: task.task };
    if (retry.type === 'plan') return handlePlan(chatId, retry.task || task.task);
    if (retry.type === 'codex') return handleCodex(chatId, retry.task || task.task);
    if (retry.type === 'resume') return handleResume(chatId, retry.sessionId || task.task);
    if (retry.type === 'resume_last') return handleResumeLast(chatId, retry.task || task.task, false);
    if (retry.type === 'approve') return handleApprove(chatId);

    await send(chatId, 'This task cannot be retried.');
  }

  async function handleScripts(chatId) {
    const project = projectStore.getActiveProjectRecord();
    if (!project) {
      await send(chatId, noActiveProjectMessage());
      return;
    }

    let scripts = project.scripts || {};
    if (Object.keys(scripts).length === 0) {
      scripts = detectScripts(project.path);
      if (Object.keys(scripts).length > 0) {
        projectStore.setProjectScripts(project.path, scripts);
      }
    }

    if (Object.keys(scripts).length === 0) {
      await send(chatId, 'No scripts configured or detected.\nUse /setscript <name> <command>.');
      return;
    }

    const lines = Object.entries(scripts).map(([name, command]) => `${name}: ${command}`);
    await send(chatId, ['Project scripts:', '', ...lines, '', 'Use /runscript <name>.'].join('\n'));
  }

  async function handleSetScript(chatId, name, command) {
    if (!name || !command) {
      await send(chatId, 'Usage:\n/setscript <name> <command>');
      return;
    }
    const project = projectStore.getActiveProjectRecord();
    if (!project) {
      await send(chatId, noActiveProjectMessage());
      return;
    }
    projectStore.setProjectScript(project.path, name, command);
    await send(chatId, `Script saved:\n${name}: ${command}`);
  }

  async function handleRunScript(chatId, name) {
    const scriptName = (name || '').trim();
    if (!scriptName) {
      await send(chatId, 'Usage:\n/runscript <name>');
      return;
    }
    const project = projectStore.getActiveProjectRecord();
    if (!project) {
      await send(chatId, noActiveProjectMessage());
      return;
    }
    let scripts = project.scripts || {};
    if (!scripts[scriptName]) {
      scripts = { ...detectScripts(project.path), ...scripts };
      projectStore.setProjectScripts(project.path, scripts);
    }
    if (!scripts[scriptName]) {
      await send(chatId, `Script not found: ${scriptName}`);
      return;
    }

    await send(chatId, `Running script ${scriptName}:\n${scripts[scriptName]}`);
    const run = runShellCommand({
      command: scripts[scriptName],
      cwd: project.path,
      logDir: config.logDir,
      timeoutMs: 5 * 60 * 1000
    });
    const result = await run.promise;
    projectStore.setLastLogFile(result.logFile);
    await send(
      chatId,
      [
        `Script ${scriptName} finished with exit code ${result.code === null ? 'unknown' : result.code}.`,
        `Log file: ${result.logFile}`,
        '',
        limitText(result.output || 'No output.', 1200)
      ].join('\n')
    );
  }

  async function handleChangedFiles(chatId) {
    const project = projectStore.getActiveProjectRecord();
    if (!project) {
      await send(chatId, noActiveProjectMessage());
      return;
    }
    if (!fs.existsSync(path.join(project.path, '.git'))) {
      await send(chatId, 'Active project is not a Git repository.');
      return;
    }
    const result = await runShellCommand({
      command: 'git status --short',
      cwd: project.path,
      logDir: config.logDir,
      timeoutMs: 30000
    }).promise;
    projectStore.setLastLogFile(result.logFile);
    await send(chatId, result.output.trim() ? `Changed files:\n${result.output}` : 'No changed files.');
  }

  async function handleFixLatest(chatId) {
    const latest = taskStore && taskStore.latestTask();
    const log = logStore.readLatestTail(2000);
    if (!latest || !log) {
      await send(chatId, 'No failed task/log found to fix.');
      return;
    }
    await handleCodex(chatId, [
      'Fix the latest failed Codex task using this log context.',
      '',
      `Task #${latest.id}: ${latest.task}`,
      '',
      'Latest log tail:',
      log.text
    ].join('\n'));
  }

  async function handleSettings(chatId) {
    await send(
      chatId,
      [
        'Settings',
        `Permission mode: ${config.codexPermissionMode || 'full-access'}`,
        `Codex binary: ${config.codexBin}`,
        `Message limit: ${config.maxTelegramMessageLength}`,
        `Log throttle: ${config.logThrottleMs}`,
        `Login timeout: ${config.codexLoginTimeoutMs}`,
        `Default project: ${config.defaultProjectDir || 'none'}`
      ].join('\n'),
      settingsKeyboard()
    );
  }

  async function handleDoctor(chatId) {
    await send(chatId, createDoctorReport({ config, projectStore }));
  }

  async function setWizard(chatId, wizard, message) {
    projectStore.setWizard(wizard);
    await send(chatId, `${message}\n\nUse /cancel to exit.`);
  }

  async function handleCancel(chatId) {
    projectStore.clearWizard();
    await send(chatId, 'Current wizard cancelled.', replyMainMenuKeyboard());
  }

  async function updateSetting(chatId, key, value) {
    const patch = {};
    if (key === 'maxTelegramMessageLength' || key === 'logThrottleMs') {
      const number = Number(value);
      if (!Number.isFinite(number) || number <= 0) {
        await send(chatId, 'Value must be a positive number.');
        return;
      }
      patch[key] = number;
      config[key] = number;
    } else if (key === 'defaultProjectDir') {
      const validationError = projectStore.validateProject(value);
      if (validationError) {
        await send(chatId, `Invalid default project: ${validationError}`);
        return;
      }
      patch[key] = value;
      config[key] = value;
    } else if (key === 'codexPermissionMode') {
      if (!['full-access', 'workspace-write'].includes(value)) {
        await send(chatId, 'Invalid permission mode.');
        return;
      }
      patch[key] = value;
      config[key] = value;
    } else {
      patch[key] = value;
      config[key] = value;
    }
    projectStore.updateConfigPatch(patch);
    await send(chatId, 'Setting saved. Restart CodexRemote if this setting does not take effect immediately.');
  }

  async function handleDev(chatId) {
    const project = projectStore.getActiveProjectRecord();
    if (!project) {
      await send(chatId, noActiveProjectMessage());
      return;
    }
    let scripts = project.scripts || {};
    if (!scripts.dev) {
      scripts = { ...detectScripts(project.path), ...scripts };
      projectStore.setProjectScripts(project.path, scripts);
    }
    if (!scripts.dev) {
      await send(chatId, 'No dev script found. Use /setscript dev <command>.');
      return;
    }
    const existing = projectStore.getDevServer();
    if (existing && existing.pid) {
      try {
        process.kill(existing.pid, 0);
        await send(chatId, `Dev server already running.\nURL: ${existing.url || 'detecting...'}`);
        return;
      } catch (_) {
        projectStore.clearDevServer();
      }
    }

    const run = runShellCommand({
      command: scripts.dev,
      cwd: project.path,
      logDir: config.logDir
    });
    projectStore.setLastLogFile(run.logFile);
    const devState = {
      projectPath: project.path,
      pid: run.child.pid,
      command: scripts.dev,
      url: null,
      logFile: run.logFile,
      startedAt: new Date().toISOString()
    };
    projectStore.setDevServer(devState);

    let startupBuffer = '';
    const urlPattern = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+[^\s]*/i;
    run.child.stdout.on('data', (data) => {
      startupBuffer += data.toString();
      const match = startupBuffer.match(urlPattern);
      if (match) {
        projectStore.setDevServer({ ...devState, url: match[0].replace('0.0.0.0', 'localhost') });
      }
    });
    run.child.stderr.on('data', (data) => {
      startupBuffer += data.toString();
    });
    run.promise.then(() => {
      const current = projectStore.getDevServer();
      if (current && current.pid === run.child.pid) {
        projectStore.clearDevServer();
      }
    });

    setTimeout(async () => {
      const current = projectStore.getDevServer();
      const fallbackUrl = current && current.url ? current.url : 'Check /preview shortly.';
      await send(chatId, `Dev server started.\nPID: ${run.child.pid}\nPreview: ${fallbackUrl}\nLog: ${run.logFile}`);
    }, 1500);
  }

  async function handlePreview(chatId) {
    const dev = projectStore.getDevServer();
    if (!dev) {
      await send(chatId, 'No dev server is running. Use /dev.');
      return;
    }
    await send(chatId, `Dev server:\nPID: ${dev.pid}\nURL: ${dev.url || 'not detected yet'}\nCommand: ${dev.command}`);
  }

  async function handleStopDev(chatId) {
    const dev = projectStore.getDevServer();
    if (!dev || !dev.pid) {
      await send(chatId, 'No dev server is running.');
      return;
    }
    try {
      process.kill(dev.pid, 'SIGTERM');
    } catch (_) {
      // Already stopped.
    }
    projectStore.clearDevServer();
    await send(chatId, 'Dev server stopped.');
  }

  function validUploadExtension(filename) {
    const ext = path.extname(filename || '').toLowerCase().replace('.', '');
    return ['txt', 'md', 'json', 'yaml', 'yml', 'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'go', 'xml', 'html', 'css', 'png', 'jpg', 'jpeg', 'webp'].includes(ext);
  }

  async function handleDocument(chatId, document) {
    const originalName = document.file_name || 'upload';
    if (!validUploadExtension(originalName)) {
      await send(chatId, 'Unsupported file type.');
      return;
    }
    ensureDir(config.uploadsDir);
    const uploadId = String(Date.now());
    const safeName = `${uploadId}_${safeFilename(originalName)}`;
    const downloaded = await bot.downloadFile(document.file_id, config.uploadsDir);
    const targetPath = path.join(config.uploadsDir, safeName);
    fs.renameSync(downloaded, targetPath);
    const state = projectStore.getWizard();
    projectStore.setWizard({
      type: state && state.type === 'upload_target' ? state.type : 'upload',
      step: 'ready',
      data: {
        uploadId,
        path: targetPath,
        originalName
      }
    });
    await send(
      chatId,
      `File uploaded:\n${originalName}\nSaved to:\n${targetPath}`,
      uploadKeyboard(uploadId)
    );
  }

  function currentUpload(uploadId) {
    const wizard = projectStore.getWizard();
    if (!wizard || !wizard.data || wizard.data.uploadId !== uploadId) {
      return null;
    }
    return wizard.data;
  }

  async function handleUploadPlan(chatId, uploadId) {
    const upload = currentUpload(uploadId);
    if (!upload) {
      await send(chatId, 'Upload action expired. Upload the file again.');
      return;
    }
    await handlePlan(chatId, [
      'Use this uploaded file as context:',
      upload.path,
      '',
      'User uploaded file name:',
      upload.originalName,
      '',
      'Read it and create an implementation plan only.'
    ].join('\n'));
  }

  async function handleUploadRun(chatId, uploadId) {
    const upload = currentUpload(uploadId);
    if (!upload) {
      await send(chatId, 'Upload action expired. Upload the file again.');
      return;
    }
    await handleCodex(chatId, [
      'Use this uploaded file as context:',
      upload.path,
      '',
      'User uploaded file name:',
      upload.originalName,
      '',
      'Read it and implement the requested change safely.'
    ].join('\n'));
  }

  async function handleUploadSave(chatId, uploadId) {
    const upload = currentUpload(uploadId);
    if (!upload) {
      await send(chatId, 'Upload action expired. Upload the file again.');
      return;
    }
    await setWizard(chatId, {
      type: 'upload_save',
      step: 'awaiting_target',
      data: upload
    }, 'Send target relative path inside the active project.');
  }

  async function handleWizardText(chatId, text) {
    const wizard = projectStore.getWizard();
    if (!wizard) {
      return false;
    }

    const value = String(text || '').trim();
    if (!value) {
      await send(chatId, 'Please send a non-empty value, or /cancel.');
      return true;
    }

    if (wizard.type === 'add_project' && wizard.step === 'awaiting_path') {
      const validationError = projectStore.validateProject(value);
      if (validationError) {
        await send(chatId, `Invalid project path: ${validationError}`);
        return true;
      }
      projectStore.setWizard({ type: 'add_project', step: 'awaiting_alias', data: { path: value } });
      await send(chatId, 'Project alias?');
      return true;
    }

    if (wizard.type === 'add_project' && wizard.step === 'awaiting_alias') {
      const project = projectStore.addProject(value, wizard.data.path);
      projectStore.setWizard({ type: 'add_project', step: 'confirm_active', data: project });
      await send(chatId, `Project saved:\n${project.alias}\n${project.path}`, {
        reply_markup: {
          inline_keyboard: [
            [{ text: 'Use this project', callback_data: 'codexremote:wizard_use_project' }],
            [{ text: 'Not now', callback_data: 'codexremote:wizard_done' }]
          ]
        }
      });
      return true;
    }

    if (wizard.type === 'planning') {
      projectStore.clearWizard();
      await handlePlan(chatId, value);
      return true;
    }

    if (wizard.type === 'direct_run') {
      projectStore.clearWizard();
      await handleCodex(chatId, value);
      return true;
    }

    if (wizard.type === 'note') {
      projectStore.clearWizard();
      await handleNote(chatId, value);
      return true;
    }

    if (wizard.type === 'setting_input') {
      projectStore.clearWizard();
      await updateSetting(chatId, wizard.data.key, value);
      return true;
    }

    if (wizard.type === 'upload_save' && wizard.step === 'awaiting_target') {
      const project = projectStore.getActiveProjectRecord();
      if (!project) {
        await send(chatId, noActiveProjectMessage());
        projectStore.clearWizard();
        return true;
      }
      if (path.isAbsolute(value) || value.includes('..')) {
        await send(chatId, 'Unsafe target path rejected. Send a relative path inside the project.');
        return true;
      }
      const target = path.join(project.path, value);
      ensureDir(path.dirname(target));
      fs.copyFileSync(wizard.data.path, target);
      projectStore.clearWizard();
      await send(chatId, `File saved into active project:\n${target}`);
      return true;
    }

    return false;
  }

  async function routeCallback(chatId, actionName) {
    if (actionName === 'current') return handleCurrent(chatId);
    if (actionName === 'projects') return handleProjects(chatId);
    if (actionName === 'status') return handleStatus(chatId);
    if (actionName === 'login') return handleLogin(chatId);
    if (actionName === 'logout') return handleLogout(chatId);
    if (actionName === 'authstatus') return handleAuthStatus(chatId);
    if (actionName === 'log') return handleLog(chatId);
    if (actionName === 'help') return handleHelp(chatId);
    if (actionName === 'approve') return handleApprove(chatId);
    if (actionName === 'reject') return handleReject(chatId);
    if (actionName === 'pending') return handlePending(chatId);
    if (actionName === 'stop') return handleStop(chatId);
    if (actionName === 'resume_last') return handleResumeLast(chatId, '', false);
    if (actionName === 'add_project_wizard') return setWizard(chatId, { type: 'add_project', step: 'awaiting_path', data: {} }, 'Send the absolute project path.');
    if (actionName === 'note_wizard') return setWizard(chatId, { type: 'note', step: 'awaiting_note', data: {} }, 'Send your note for the pending plan.');
    if (actionName === 'wizard_use_project') {
      const wizard = projectStore.getWizard();
      if (wizard && wizard.data && wizard.data.alias) {
        projectStore.useProject(wizard.data.alias);
        projectStore.clearWizard();
        return send(chatId, `Active project set to:\n${wizard.data.alias}`);
      }
      return send(chatId, 'Wizard expired.');
    }
    if (actionName === 'wizard_done') {
      projectStore.clearWizard();
      return send(chatId, 'Done.');
    }
    if (actionName === 'add_text_as_note') {
      const wizard = projectStore.getWizard();
      if (wizard && wizard.type === 'confirm_note' && wizard.data && wizard.data.text) {
        projectStore.clearWizard();
        return handleNote(chatId, wizard.data.text);
      }
      return send(chatId, 'No text to add.');
    }
    if (actionName === 'ignore_text') {
      projectStore.clearWizard();
      return send(chatId, 'Ignored.');
    }
    if (actionName.startsWith('use_project:')) return handleUseProject(chatId, actionName.slice('use_project:'.length));
    if (actionName.startsWith('retry:')) return handleRetry(chatId, actionName.slice('retry:'.length));
    if (actionName.startsWith('runscript:')) return handleRunScript(chatId, actionName.slice('runscript:'.length));
    if (actionName === 'changed_files') return handleChangedFiles(chatId);
    if (actionName === 'fix_latest') return handleFixLatest(chatId);
    if (actionName === 'settings') return handleSettings(chatId);
    if (actionName === 'refresh_commands') {
      const ok = await registerBotCommands(bot, console);
      return send(chatId, ok ? 'Telegram command suggestions refreshed.' : 'Failed to refresh Telegram command suggestions.');
    }
    if (actionName === 'setting:permission') return send(chatId, 'Choose permission mode:', permissionKeyboard());
    if (actionName === 'setting:codexBin') return setWizard(chatId, { type: 'setting_input', step: 'awaiting_value', data: { key: 'codexBin' } }, 'Send codex binary path or command.');
    if (actionName === 'setting:maxTelegramMessageLength') return setWizard(chatId, { type: 'setting_input', step: 'awaiting_value', data: { key: 'maxTelegramMessageLength' } }, 'Send maximum Telegram message length.');
    if (actionName === 'setting:logThrottleMs') return setWizard(chatId, { type: 'setting_input', step: 'awaiting_value', data: { key: 'logThrottleMs' } }, 'Send log throttle in milliseconds.');
    if (actionName === 'setting:defaultProjectDir') return setWizard(chatId, { type: 'setting_input', step: 'awaiting_value', data: { key: 'defaultProjectDir' } }, 'Send default project directory.');
    if (actionName.startsWith('set_permission:')) return updateSetting(chatId, 'codexPermissionMode', actionName.slice('set_permission:'.length));
    if (actionName.startsWith('upload_plan:')) return handleUploadPlan(chatId, actionName.slice('upload_plan:'.length));
    if (actionName.startsWith('upload_run:')) return handleUploadRun(chatId, actionName.slice('upload_run:'.length));
    if (actionName.startsWith('upload_save:')) return handleUploadSave(chatId, actionName.slice('upload_save:'.length));
    if (actionName.startsWith('upload_ignore:')) {
      projectStore.clearWizard();
      return send(chatId, 'Upload ignored.');
    }
    if (actionName.startsWith('resume_session:')) {
      return handleResumeFromCache(chatId, actionName.slice('resume_session:'.length));
    }

    await send(chatId, 'Unknown action.');
  }

  bot.onText(/^\/start$/, requireAllowed(async (chatId) => handleStart(chatId)));
  bot.onText(/^\/help$/, requireAllowed(async (chatId) => handleHelp(chatId)));
  bot.onText(/^\/setproject(?:\s+(.+))?$/, requireAllowed(async (chatId, match) => handleSetProject(chatId, match[1])));
  bot.onText(/^\/newproject(?:\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handleNewProject(chatId, match[1])));
  bot.onText(/^\/addproject(?:\s+(\S+)\s+(.+))?$/, requireAllowed(async (chatId, match) => handleAddProject(chatId, match[1], match[2])));
  bot.onText(/^\/use(?:\s+(\S+))?$/, requireAllowed(async (chatId, match) => handleUseProject(chatId, match[1])));
  bot.onText(/^\/removeproject(?:\s+(\S+))?$/, requireAllowed(async (chatId, match) => handleRemoveProject(chatId, match[1])));
  bot.onText(/^\/projects$/, requireAllowed(async (chatId) => handleProjects(chatId)));
  bot.onText(/^\/current$/, requireAllowed(async (chatId) => handleCurrent(chatId)));
  bot.onText(/^\/status$/, requireAllowed(async (chatId) => handleStatus(chatId)));
  bot.onText(/^\/login$/, requireAllowed(async (chatId) => handleLogin(chatId)));
  bot.onText(/^\/logout$/, requireAllowed(async (chatId) => handleLogout(chatId)));
  bot.onText(/^\/authstatus$/, requireAllowed(async (chatId) => handleAuthStatus(chatId)));
  bot.onText(/^\/stop$/, requireAllowed(async (chatId) => handleStop(chatId)));
  bot.onText(/^\/log$/, requireAllowed(async (chatId) => handleLog(chatId)));
  bot.onText(/^\/pending$/, requireAllowed(async (chatId) => handlePending(chatId)));
  bot.onText(/^\/note(?:\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handleNote(chatId, match[1])));
  bot.onText(/^\/reject$/, requireAllowed(async (chatId) => handleReject(chatId)));
  bot.onText(/^\/approve$/, requireAllowed(async (chatId) => handleApprove(chatId)));
  bot.onText(/^\/plan(?:\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handlePlan(chatId, match[1])));
  bot.onText(/^\/codex(?:\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handleCodex(chatId, match[1])));
  bot.onText(/^\/sessions(?:\s+(all))?$/, requireAllowed(async (chatId, match) => handleSessions(chatId, match[1])));
  bot.onText(/^\/resume(?:\s+(\S+))?$/, requireAllowed(async (chatId, match) => handleResume(chatId, match[1])));
  bot.onText(/^\/session(?:\s+(\S+))?$/, requireAllowed(async (chatId, match) => handleResume(chatId, match[1])));
  bot.onText(/^\/resume_last(?:\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handleResumeLast(chatId, match[1], true)));
  bot.onText(/^\/history$/, requireAllowed(async (chatId) => handleHistory(chatId)));
  bot.onText(/^\/task(?:\s+(\d+))?$/, requireAllowed(async (chatId, match) => handleTaskDetail(chatId, match[1])));
  bot.onText(/^\/retry(?:\s+(\d+))?$/, requireAllowed(async (chatId, match) => handleRetry(chatId, match[1])));
  bot.onText(/^\/scripts$/, requireAllowed(async (chatId) => handleScripts(chatId)));
  bot.onText(/^\/setscript(?:\s+(\S+)\s+([\s\S]+))?$/, requireAllowed(async (chatId, match) => handleSetScript(chatId, match[1], match[2])));
  bot.onText(/^\/runscript(?:\s+(\S+))?$/, requireAllowed(async (chatId, match) => handleRunScript(chatId, match[1])));
  bot.onText(/^\/settings$/, requireAllowed(async (chatId) => handleSettings(chatId)));
  bot.onText(/^\/doctor$/, requireAllowed(async (chatId) => handleDoctor(chatId)));
  bot.onText(/^\/dev$/, requireAllowed(async (chatId) => handleDev(chatId)));
  bot.onText(/^\/preview$/, requireAllowed(async (chatId) => handlePreview(chatId)));
  bot.onText(/^\/stopdev$/, requireAllowed(async (chatId) => handleStopDev(chatId)));
  bot.onText(/^\/cancel$/, requireAllowed(async (chatId) => handleCancel(chatId)));

  bot.on('message', async (msg) => {
    if (!isAllowed(msg)) {
      return;
    }

    const chatId = msg.chat.id;
    try {
      if (msg.document) {
        await handleDocument(chatId, msg.document);
        return;
      }
      if (msg.photo && msg.photo.length > 0) {
        const photo = msg.photo[msg.photo.length - 1];
        await handleDocument(chatId, {
          file_id: photo.file_id,
          file_name: `photo_${photo.file_unique_id || Date.now()}.jpg`
        });
        return;
      }

      const text = msg.text;
      if (!text || text.startsWith('/')) {
        return;
      }

      const replyActions = {
        '📁 Project': () => send(chatId, 'Project actions:', projectMenuKeyboard()),
        '📁 Current Project': () => handleCurrent(chatId),
        '📂 Projects': () => handleProjects(chatId),
        '➕ Add Project': () => setWizard(chatId, { type: 'add_project', step: 'awaiting_path', data: {} }, 'Send the absolute project path.'),
        '🧠 New Plan': () => setWizard(chatId, { type: 'planning', step: 'awaiting_task', data: {} }, 'Planning mode active.\nSend your task now.'),
        '🚀 Run Codex': () => setWizard(chatId, { type: 'direct_run', step: 'awaiting_task', data: {} }, 'Direct run mode active.\nWhat should Codex do directly?'),
        '🚀 Run Direct': () => setWizard(chatId, { type: 'direct_run', step: 'awaiting_task', data: {} }, 'Direct run mode active.\nWhat should Codex do directly?'),
        '📋 Pending': () => handlePending(chatId),
        '📝 Add Note': () => setWizard(chatId, { type: 'note', step: 'awaiting_note', data: {} }, 'Send your note for the pending plan.'),
        '✅ Approve': () => handleApprove(chatId),
        '❌ Reject': () => handleReject(chatId),
        '📄 Logs': () => handleLog(chatId),
        '📄 Latest Log': () => handleLog(chatId),
        '⛔ Stop Task': () => handleStop(chatId),
        '📊 Status': () => handleStatus(chatId),
        '⚙️ Settings': () => handleSettings(chatId)
      };

      if (replyActions[text]) {
        await replyActions[text]();
        return;
      }

      if (await handleWizardText(chatId, text)) {
        return;
      }

      if (projectStore.getPendingPlan()) {
        projectStore.setWizard({ type: 'confirm_note', step: 'awaiting_choice', data: { text } });
        await send(chatId, 'Do you want to add this as a note to the pending plan?', addNotePromptKeyboard());
      }
    } catch (error) {
      await send(chatId, error.message || 'Unexpected error.');
    }
  });

  bot.on('callback_query', async (query) => {
    try {
      if (!isAllowedUser(query.from && query.from.id)) {
        await bot.answerCallbackQuery(query.id, {
          text: 'Unauthorized',
          show_alert: true
        });
        return;
      }

      const data = query.data || '';
      if (!data.startsWith(CALLBACK_PREFIX)) {
        await bot.answerCallbackQuery(query.id);
        return;
      }

      await bot.answerCallbackQuery(query.id);
      const chatId = query.message && query.message.chat && query.message.chat.id;
      if (!chatId) {
        return;
      }

      await routeCallback(chatId, data.slice(CALLBACK_PREFIX.length));
    } catch (error) {
      const chatId = query.message && query.message.chat && query.message.chat.id;
      if (chatId) {
        await send(chatId, error.message || 'Unexpected error.');
      }
    }
  });

  bot.on('polling_error', (error) => {
    console.error(`Telegram polling error: ${error.message}`);
  });

  return bot;
}

module.exports = {
  createTelegramBot
};

const { spawn } = require('child_process');
const { formatDate, limitText } = require('./utils');

function buildCodexArgs({ config, projectDir, prompt }) {
  const args = ['exec', '--cd', projectDir];

  if ((config.codexPermissionMode || 'full-access') === 'full-access') {
    args.push('--dangerously-bypass-approvals-and-sandbox');
  } else {
    args.push('--sandbox', 'workspace-write');
  }

  args.push(prompt);
  return args;
}

function buildCodexExecPrefix({ config, projectDir }) {
  const args = ['exec', '--cd', projectDir];

  if ((config.codexPermissionMode || 'full-access') === 'full-access') {
    args.push('--dangerously-bypass-approvals-and-sandbox');
  } else {
    args.push('--sandbox', 'workspace-write');
  }

  return args;
}

function createCodexRunner(config, logStore) {
  let currentProcess = null;
  let outputBuffer = '';
  let flushTimer = null;

  function buildPlanPrompt(task) {
    return [
      'You are running inside a Telegram-controlled non-interactive Codex workflow.',
      '',
      'Analyze the project and create an implementation plan only.',
      '',
      'Do not modify files.',
      'Do not run destructive commands.',
      'Do not wait for interactive input.',
      'Do not ask the user to choose inside the CLI.',
      '',
      'If there are multiple possible approaches, list them clearly as numbered options.',
      'If you need user clarification, write a section called "Questions / Options for User".',
      'Then stop.',
      '',
      'User request:',
      task
    ].join('\n');
  }

  function buildDirectPrompt(task) {
    return [
      'You are running inside a Telegram-controlled non-interactive Codex workflow.',
      '',
      'Do not ask for interactive input.',
      'Do not wait for CLI choices.',
      'If decisions are needed, make the safest reasonable choice and explain it in the final response.',
      '',
      'User request:',
      task
    ].join('\n');
  }

  function buildApprovedPrompt(pendingPlan) {
    const notes = Array.isArray(pendingPlan.notes) && pendingPlan.notes.length > 0
      ? pendingPlan.notes.map((note, index) => `${index + 1}. ${note}`).join('\n')
      : 'None';

    return [
      'You are running inside a Telegram-controlled non-interactive Codex workflow.',
      '',
      'Implement the task based on the approved plan.',
      '',
      'Do not ask for interactive input.',
      'Do not wait for CLI choices.',
      'Make reasonable decisions based on the approved plan and user notes.',
      'If something is ambiguous, choose the safest/simple option and document it in the final response.',
      '',
      'Original user task:',
      pendingPlan.task,
      '',
      'Approved plan:',
      pendingPlan.planText,
      '',
      'User notes:',
      notes,
      '',
      'Now implement the task in the current project.',
      'After implementation, run reasonable validation commands if available.',
      'Return a concise summary of changed files, validation results, and any limitations.'
    ].join('\n');
  }

  function buildResumePrompt(task) {
    return [
      'You are resuming an existing Codex session from Telegram.',
      '',
      'Continue from the previous context and handle this new user instruction.',
      '',
      'Do not ask for interactive input.',
      'Do not wait for CLI choices.',
      'Make reasonable safe decisions if needed.',
      '',
      'User instruction:',
      task
    ].join('\n');
  }

  function buildResumeSummaryPrompt() {
    return [
      'You are resuming an existing Codex session from Telegram.',
      '',
      'Review the previous context and provide a concise summary of the current state and sensible next steps.',
      '',
      'Do not modify files.',
      'Do not ask for interactive input.',
      'Do not wait for CLI choices.'
    ].join('\n');
  }

  async function safeSend(sendMessage, text, options) {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }

    const message = limitText(trimmed, config.maxTelegramMessageLength);
    try {
      await sendMessage(message, options);
    } catch (error) {
      const fallback = limitText(message, 1000);
      try {
        await sendMessage(fallback);
      } catch (_) {
        // Telegram delivery failures should not stop logging or the child process.
      }
    }
  }

  function scheduleFlush(sendMessage) {
    if (flushTimer) {
      return;
    }

    flushTimer = setTimeout(async () => {
      flushTimer = null;
      const chunk = outputBuffer;
      outputBuffer = '';
      await safeSend(sendMessage, chunk);
    }, config.logThrottleMs);
  }

  async function flushNow(sendMessage) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }

    const chunk = outputBuffer;
    outputBuffer = '';
    await safeSend(sendMessage, chunk);
  }

  function buildTask(mode, task) {
    if (mode === 'plan') {
      return buildPlanPrompt(task);
    }

    if (mode === 'codex') {
      return buildDirectPrompt(task);
    }

    if (mode === 'approve') {
      return buildApprovedPrompt(task);
    }

    return task;
  }

  function runProcess({ mode, project, task, args, commandTask, sendMessage, onComplete, getFinalMessageOptions }) {
    if (currentProcess) {
      throw new Error('A Codex task is already running. Use /status or /stop.');
    }

    const codexTask = commandTask || task;
    const command = `${config.codexBin} ${args.map((arg) => JSON.stringify(arg)).join(' ')}`;
    const logFile = logStore.createLogFile({
      project,
      task: codexTask,
      command
    });

    const child = spawn(config.codexBin, args, {
      cwd: project,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    currentProcess = {
      child,
      startedAt: new Date(),
      project,
      task: codexTask,
      mode,
      logFile,
      output: ''
    };

    child.stdout.on('data', (data) => {
      const text = data.toString();
      logStore.append(logFile, text);
      if (currentProcess && currentProcess.child === child) {
        currentProcess.output += text;
      }
      outputBuffer += text;
      scheduleFlush(sendMessage);
    });

    child.stderr.on('data', (data) => {
      const text = data.toString();
      logStore.append(logFile, text);
      if (currentProcess && currentProcess.child === child) {
        currentProcess.output += text;
      }
      outputBuffer += text;
      scheduleFlush(sendMessage);
    });

    child.on('error', async (error) => {
      const message = error.code === 'ENOENT'
        ? 'Codex command not found. Check codeXBin in ~/.codexremote/config.json.'
        : `Could not start Codex: ${error.message}`;

      logStore.append(logFile, `\n${message}\n`);
      await flushNow(sendMessage);
      await safeSend(sendMessage, message);
    });

    child.on('close', async (code, signal) => {
      const completedProcess = currentProcess;
      await flushNow(sendMessage);
      logStore.finish(logFile, code);

      const finalMessage = code === 0
        ? `Codex finished successfully.\nLog file: ${logFile}`
        : `Codex finished with exit code ${code === null ? 'unknown' : code}${signal ? ` (${signal})` : ''}.\nLog file: ${logFile}`;

      currentProcess = null;
      if (onComplete) {
        await onComplete({
          code,
          signal,
          logFile,
          output: completedProcess ? completedProcess.output : '',
          project,
          mode
        });
      }
      const finalMessageOptions = getFinalMessageOptions ? getFinalMessageOptions({ code, signal, mode }) : undefined;
      await safeSend(sendMessage, finalMessage, finalMessageOptions);
    });

    return currentProcess;
  }

  function start({ mode, project, task, sendMessage, onComplete, getFinalMessageOptions }) {
    const codexTask = buildTask(mode, task);
    const args = buildCodexArgs({
      config,
      projectDir: project,
      prompt: codexTask
    });

    return runProcess({
      mode,
      project,
      task: codexTask,
      args,
      sendMessage,
      onComplete,
      getFinalMessageOptions
    });
  }

  function resumeSession({ project, sessionId, prompt, sendMessage, onComplete, getFinalMessageOptions }) {
    if (!sessionId) {
      throw new Error('Session ID is required.');
    }

    const resumePrompt = prompt || buildResumeSummaryPrompt();
    const args = buildCodexExecPrefix({
      config,
      projectDir: project
    }).concat([
      'resume',
      sessionId,
      resumePrompt
    ]);

    return runProcess({
      mode: 'resume',
      project,
      task: resumePrompt,
      args,
      sendMessage,
      onComplete,
      getFinalMessageOptions
    });
  }

  function resumeLast({ project, task, sendMessage, onComplete, getFinalMessageOptions }) {
    const prompt = task ? buildResumePrompt(task) : buildResumeSummaryPrompt();
    const args = buildCodexExecPrefix({
      config,
      projectDir: project
    }).concat([
      'resume',
      '--last',
      prompt
    ]);

    return runProcess({
      mode: 'resume_last',
      project,
      task: prompt,
      args,
      sendMessage,
      onComplete,
      getFinalMessageOptions
    });
  }

  function getStatus() {
    if (!currentProcess) {
      return null;
    }

    return {
      ...currentProcess,
      startedAtText: formatDate(currentProcess.startedAt)
    };
  }

  function stop() {
    if (!currentProcess) {
      return false;
    }

    const processToStop = currentProcess.child;
    processToStop.kill('SIGTERM');

    setTimeout(() => {
      if (currentProcess && currentProcess.child === processToStop) {
        processToStop.kill('SIGKILL');
      }
    }, 3000);

    return true;
  }

  return {
    buildApprovedPrompt,
    buildDirectPrompt,
    buildPlanPrompt,
    buildResumePrompt,
    buildResumeSummaryPrompt,
    buildCodexArgs: (projectDir, prompt) => buildCodexArgs({ config, projectDir, prompt }),
    getStatus,
    resumeLast,
    resumeSession,
    start,
    stop
  };
}

module.exports = {
  buildCodexArgs,
  createCodexRunner
};

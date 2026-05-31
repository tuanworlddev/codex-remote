const { detectRunIssue, formatIssueMessage } = require('../issueDetector');
const { taskFailureKeyboard, taskSuccessKeyboard } = require('../keyboards');
const { summarizeOutput } = require('./formatters');

function createTaskTracker({ projectStore, taskStore, codexRunner, send }) {
  function completeTask(taskId, { code, logFile, output }) {
    if (!taskStore || !taskId) {
      return null;
    }

    const issue = code === 0 ? null : detectRunIssue(output);
    const status = issue ? issue.status : (code === 0 ? 'success' : 'failed');
    return taskStore.updateTask(taskId, {
      status,
      finishedAt: new Date().toISOString(),
      exitCode: code,
      logFile,
      summary: issue ? issue.label : summarizeOutput(output)
    });
  }

  async function notifyIssueIfNeeded(chatId, { code, output }) {
    const issue = code === 0 ? null : detectRunIssue(output);
    if (issue) {
      const latest = taskStore && taskStore.latestTask();
      await send(chatId, formatIssueMessage(issue), taskFailureKeyboard(latest ? latest.id : 'latest'));
    }
    return issue;
  }

  function makeRetry(mode, task) {
    if (mode === 'approve') {
      return { type: 'approve' };
    }
    return { type: mode, task };
  }

  function activeProjectRecordOrPath(projectPath) {
    return projectStore.getProjectByPath(projectPath) || {
      alias: null,
      path: projectPath,
      scripts: {}
    };
  }

  function startTrackedCodex({ chatId, mode, project, task, retry, onComplete, getFinalMessageOptions, startFn }) {
    const projectRecord = activeProjectRecordOrPath(project);
    const taskRecord = taskStore ? taskStore.createTask({
      mode,
      projectAlias: projectRecord.alias,
      projectPath: project,
      task: typeof task === 'string' ? task : JSON.stringify(task),
      retry: retry || makeRetry(mode, task)
    }) : null;

    const wrappedComplete = async (result) => {
      completeTask(taskRecord && taskRecord.id, result);
      await notifyIssueIfNeeded(chatId, result);
      if (onComplete) {
        await onComplete(result, taskRecord);
      }
    };

    const finalOptions = (result) => {
      if (getFinalMessageOptions) {
        return getFinalMessageOptions(result, taskRecord);
      }
      return result.code === 0
        ? taskSuccessKeyboard(taskRecord ? taskRecord.id : 'latest')
        : taskFailureKeyboard(taskRecord ? taskRecord.id : 'latest');
    };

    const run = startFn || ((options) => codexRunner.start(options));
    return {
      taskRecord,
      process: run({
        mode,
        project,
        task,
        sendMessage: (text, options) => send(chatId, text, options),
        onComplete: wrappedComplete,
        getFinalMessageOptions: finalOptions
      })
    };
  }

  return {
    startTrackedCodex
  };
}

module.exports = {
  createTaskTracker
};

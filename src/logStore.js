const fs = require('fs');
const path = require('path');
const { ensureDir, formatDate, limitText, timestampForFile } = require('./utils');

function createLogStore(config, projectStore) {
  ensureDir(config.logDir);

  function createLogFile({ project, task, command }) {
    const logFile = path.join(config.logDir, `${timestampForFile()}_codex.log`);
    const header = [
      `Started at: ${formatDate(new Date())}`,
      `Project: ${project}`,
      `Command: ${command}`,
      `Task: ${task}`,
      '---',
      ''
    ].join('\n');

    fs.writeFileSync(logFile, header);
    projectStore.setLastLogFile(logFile);
    return logFile;
  }

  function append(logFile, text) {
    fs.appendFileSync(logFile, text);
  }

  function finish(logFile, exitCode) {
    const footer = [
      '',
      '---',
      `Finished at: ${formatDate(new Date())}`,
      `Exit code: ${exitCode === null ? 'unknown' : exitCode}`,
      ''
    ].join('\n');

    append(logFile, footer);
  }

  function readLatestTail(maxLength) {
    const lastLogFile = projectStore.getLastLogFile();
    if (!lastLogFile || !fs.existsSync(lastLogFile)) {
      return null;
    }

    const raw = fs.readFileSync(lastLogFile, 'utf8');
    return {
      file: lastLogFile,
      text: limitText(raw, maxLength)
    };
  }

  return {
    append,
    createLogFile,
    finish,
    readLatestTail
  };
}

module.exports = {
  createLogStore
};

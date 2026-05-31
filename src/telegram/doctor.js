const fs = require('fs');
const { checkCodexBin } = require('../cliUtils');

function createDoctorReport({ config, projectStore, pid = process.pid }) {
  const activeProject = projectStore.getActiveProject();
  const codexCheck = checkCodexBin(config.codexBin);
  const issues = [];
  const lines = [
    'CodexRemote Doctor',
    '',
    `Bot process: running (PID ${pid})`,
    `Permission mode: ${config.codexPermissionMode || 'full-access'}`,
    `Codex binary: ${config.codexBin}`,
    `Codex available: ${codexCheck.found ? 'yes' : 'no'}`,
    codexCheck.output ? `Codex version: ${codexCheck.output}` : null,
    `Telegram user configured: ${config.allowedUserId ? 'yes' : 'no'}`,
    `Default project dir: ${config.defaultProjectDir || 'none'}`,
    `Active project: ${activeProject || 'none'}`
  ].filter(Boolean);

  if (!codexCheck.found) {
    issues.push('Codex CLI is not available. Check /settings -> Codex Binary.');
  }

  if (!activeProject) {
    issues.push('No active project selected. Use /newproject <name>, /projects, or /setproject <path>.');
  } else if (!fs.existsSync(activeProject)) {
    issues.push('Active project path does not exist.');
  } else if (!fs.statSync(activeProject).isDirectory()) {
    issues.push('Active project path is not a directory.');
  }

  if (config.defaultProjectDir && !fs.existsSync(config.defaultProjectDir)) {
    issues.push('Default project directory does not exist.');
  }

  return [
    ...lines,
    '',
    issues.length > 0 ? 'Issues:' : 'Issues: none',
    ...issues.map((issue) => `- ${issue}`)
  ].join('\n');
}

module.exports = {
  createDoctorReport
};

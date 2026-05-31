const fs = require('fs');
const { getHomePaths } = require('./home');
const { readJson } = require('./utils');

function readNumber(value, fallback, name) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number`);
  }

  return parsed;
}

function requireConfigValue(config, name) {
  const value = config[name];
  if (!value || !String(value).trim()) {
    throw new Error(`${name} is required. Run: codexremote config`);
  }

  return String(value).trim();
}

function readPermissionMode(saved) {
  const mode = saved.codexPermissionMode || saved.codeXSandbox || saved.codexSandbox || 'full-access';
  if (mode === 'full-access' || mode === 'workspace-write') {
    return mode;
  }

  return 'full-access';
}

function loadConfig() {
  const paths = getHomePaths();
  if (!fs.existsSync(paths.configPath)) {
    throw new Error(`Missing config. Run: codexremote config\nExpected: ${paths.configPath}`);
  }

  const saved = readJson(paths.configPath, {});

  return {
    homeDir: paths.homeDir,
    configPath: paths.configPath,
    telegramBotToken: requireConfigValue(saved, 'telegramBotToken'),
    allowedUserId: requireConfigValue(saved, 'telegramAllowedUserId'),
    defaultProjectDir: saved.defaultProjectDir || null,
    logDir: paths.codexRunsDir,
    dataDir: paths.homeDir,
    statePath: paths.statePath,
    projectsPath: paths.projectsPath,
    tasksPath: paths.tasksPath,
    uploadsDir: paths.uploadsDir,
    appLogPath: paths.appLogPath,
    codexBin: saved.codeXBin || saved.codexBin || 'codex',
    codexSandbox: saved.codeXSandbox || saved.codexSandbox || 'workspace-write',
    codexPermissionMode: readPermissionMode(saved),
    maxTelegramMessageLength: readNumber(saved.maxTelegramMessageLength, 3500, 'maxTelegramMessageLength'),
    logThrottleMs: readNumber(saved.logThrottleMs, 1500, 'logThrottleMs'),
    codexLoginTimeoutMs: readNumber(saved.codexLoginTimeoutMs, 10 * 60 * 1000, 'codexLoginTimeoutMs')
  };
}

module.exports = {
  loadConfig
};

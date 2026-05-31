const fs = require('fs');
const https = require('https');
const path = require('path');
const { spawnSync } = require('child_process');
const { getHomeDir, getHomePaths } = require('./home');
const { ensureDir, limitText, readJson, writeJson } = require('./utils');

function maskToken(token) {
  if (!token) {
    return '';
  }

  const visibleLength = Math.min(12, token.length);
  return `${token.slice(0, visibleLength)}************`;
}

function loadSavedConfig(homeDir = getHomeDir()) {
  const { configPath } = getHomePaths(homeDir);
  if (!fs.existsSync(configPath)) {
    return null;
  }

  return readJson(configPath, null);
}

function saveConfig(config, homeDir = getHomeDir()) {
  const { configPath } = getHomePaths(homeDir);
  ensureDir(path.dirname(configPath));
  writeJson(configPath, config);

  try {
    fs.chmodSync(configPath, 0o600);
  } catch (_) {
    // Best effort. Some filesystems do not support chmod.
  }

  return configPath;
}

function validateTelegramToken(token) {
  return new Promise((resolve, reject) => {
    const request = https.get(`https://api.telegram.org/bot${token}/getMe`, (response) => {
      let body = '';

      response.on('data', (chunk) => {
        body += chunk.toString();
      });

      response.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (!parsed.ok || !parsed.result || !parsed.result.is_bot) {
            reject(new Error('Invalid Telegram bot token. Please check BotFather token.'));
            return;
          }

          resolve(parsed.result);
        } catch (error) {
          reject(new Error(`Could not validate Telegram token: ${error.message}`));
        }
      });
    });

    request.on('error', (error) => {
      reject(new Error(`Could not validate Telegram token: ${error.message}`));
    });

    request.setTimeout(10000, () => {
      request.destroy(new Error('Telegram token validation timed out.'));
    });
  });
}

function validateUserId(userId) {
  return Boolean(userId && /^\d+$/.test(String(userId).trim()));
}

function validateDefaultProjectDir(projectDir) {
  const trimmed = (projectDir || '').trim();
  if (!trimmed) {
    return null;
  }

  const resolved = path.resolve(trimmed);
  if (!path.isAbsolute(trimmed)) {
    throw new Error('Default Project Directory must be an absolute path.');
  }

  if (!fs.existsSync(resolved)) {
    throw new Error('Default Project Directory does not exist.');
  }

  if (!fs.statSync(resolved).isDirectory()) {
    throw new Error('Default Project Directory is not a directory.');
  }

  return resolved;
}

function checkCodexBin(codexBin = 'codex') {
  const result = spawnSync(codexBin, ['--version'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });

  return {
    found: result.status === 0,
    output: ((result.stdout || result.stderr || '').trim())
  };
}

function readStateSummary(homeDir = getHomeDir()) {
  const paths = getHomePaths(homeDir);
  if (!fs.existsSync(paths.statePath)) {
    return {
      activeProject: null,
      lastLogFile: null
    };
  }

  const state = readJson(paths.statePath, {});
  return {
    activeProject: state.activeProject || null,
    lastLogFile: state.lastLogFile || null
  };
}

function readAppLogTail(homeDir = getHomeDir(), maxLength = 8000) {
  const { appLogPath } = getHomePaths(homeDir);
  if (!fs.existsSync(appLogPath)) {
    return null;
  }

  return limitText(fs.readFileSync(appLogPath, 'utf8'), maxLength);
}

module.exports = {
  checkCodexBin,
  loadSavedConfig,
  maskToken,
  readAppLogTail,
  readStateSummary,
  saveConfig,
  validateDefaultProjectDir,
  validateTelegramToken,
  validateUserId
};

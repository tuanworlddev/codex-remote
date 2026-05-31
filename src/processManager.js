const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { getHomeDir, getHomePaths } = require('./home');
const { ensureDir } = require('./utils');

function isProcessAlive(pid) {
  if (!pid) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch (_) {
    return false;
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function readPid(paths) {
  if (!fs.existsSync(paths.pidPath)) {
    return null;
  }

  const pid = Number(fs.readFileSync(paths.pidPath, 'utf8').trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function removePid(paths) {
  if (fs.existsSync(paths.pidPath)) {
    fs.rmSync(paths.pidPath, { force: true });
  }
}

function getStatus(homeDir = getHomeDir()) {
  const paths = getHomePaths(homeDir);
  const pid = readPid(paths);
  const running = isProcessAlive(pid);

  if (pid && !running) {
    removePid(paths);
  }

  return {
    running,
    pid: running ? pid : null,
    paths
  };
}

function startBot(homeDir = getHomeDir()) {
  const paths = getHomePaths(homeDir);
  ensureDir(paths.homeDir);
  ensureDir(paths.codexRunsDir);
  ensureDir(paths.uploadsDir);

  const status = getStatus(homeDir);
  if (status.running) {
    return {
      started: false,
      pid: status.pid,
      alreadyRunning: true,
      paths
    };
  }

  removePid(paths);

  const botEntryPath = path.resolve(__dirname, 'index.js');
  const outFd = fs.openSync(paths.appLogPath, 'a');
  const errFd = fs.openSync(paths.appLogPath, 'a');
  const child = spawn(process.execPath, [botEntryPath], {
    detached: true,
    stdio: ['ignore', outFd, errFd],
    env: {
      ...process.env,
      CODEXREMOTE_HOME: homeDir
    }
  });

  child.unref();
  fs.writeFileSync(paths.pidPath, `${child.pid}\n`);

  return {
    started: true,
    pid: child.pid,
    alreadyRunning: false,
    paths
  };
}

function stopBot(homeDir = getHomeDir()) {
  const status = getStatus(homeDir);
  const paths = status.paths;
  if (!status.running) {
    removePid(paths);
    return {
      stopped: false,
      paths
    };
  }

  process.kill(status.pid, 'SIGTERM');
  for (let i = 0; i < 20; i += 1) {
    sleep(100);
    if (!isProcessAlive(status.pid)) {
      removePid(paths);
      return {
        stopped: true,
        paths
      };
    }
  }

  if (isProcessAlive(status.pid)) {
    process.kill(status.pid, 'SIGKILL');
  }

  removePid(paths);
  return {
    stopped: true,
    paths
  };
}

module.exports = {
  getStatus,
  isProcessAlive,
  startBot,
  stopBot
};

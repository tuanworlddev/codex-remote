const os = require('os');
const path = require('path');

function getHomeDir() {
  return process.env.CODEXREMOTE_HOME || path.join(os.homedir(), '.codexremote');
}

function getHomePaths(homeDir = getHomeDir()) {
  return {
    homeDir,
    configPath: path.join(homeDir, 'config.json'),
    statePath: path.join(homeDir, 'state.json'),
    projectsPath: path.join(homeDir, 'projects.json'),
    tasksPath: path.join(homeDir, 'tasks.json'),
    appLogPath: path.join(homeDir, 'bot.log'),
    codexRunsDir: path.join(homeDir, 'codex-runs'),
    uploadsDir: path.join(homeDir, 'uploads'),
    pidPath: path.join(homeDir, 'codexremote.pid')
  };
}

module.exports = {
  getHomeDir,
  getHomePaths
};

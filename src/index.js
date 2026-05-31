const { loadConfig } = require('./config');
const { createCodexRunner } = require('./codexRunner');
const { createLogStore } = require('./logStore');
const { createProjectStore } = require('./projectStore');
const { createTaskStore } = require('./taskStore');
const { createTelegramBot } = require('./telegram');
const { ensureDir } = require('./utils');

function main() {
  try {
    const config = loadConfig();
    ensureDir(config.dataDir);
    ensureDir(config.logDir);
    ensureDir(config.uploadsDir);

    const projectStore = createProjectStore(config);
    projectStore.initializeDefaultProject();

    const logStore = createLogStore(config, projectStore);
    const taskStore = createTaskStore(config);
    const codexRunner = createCodexRunner(config, logStore);
    createTelegramBot(config, projectStore, logStore, codexRunner, taskStore);

    console.log('codex-remote started.');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

main();

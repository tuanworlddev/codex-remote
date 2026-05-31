const TELEGRAM_COMMANDS = [
  { command: 'start', description: 'Start CodexRemote' },
  { command: 'help', description: 'Show available commands' },
  { command: 'status', description: 'Show current bot and Codex task status' },
  { command: 'stop', description: 'Stop the running Codex task' },
  { command: 'projects', description: 'List saved projects' },
  { command: 'newproject', description: 'Create and activate a new project' },
  { command: 'addproject', description: 'Add a project alias' },
  { command: 'use', description: 'Switch active project by alias' },
  { command: 'removeproject', description: 'Remove a saved project alias' },
  { command: 'current', description: 'Show current active project' },
  { command: 'plan', description: 'Create an implementation plan only' },
  { command: 'note', description: 'Add a note to the pending plan' },
  { command: 'pending', description: 'Show the pending plan' },
  { command: 'approve', description: 'Approve and implement the pending plan' },
  { command: 'reject', description: 'Reject and clear the pending plan' },
  { command: 'codex', description: 'Run Codex directly on a task' },
  { command: 'login', description: 'Sign in to Codex' },
  { command: 'logout', description: 'Sign out from Codex' },
  { command: 'authstatus', description: 'Show Codex auth status' },
  { command: 'log', description: 'Show the latest log output' },
  { command: 'history', description: 'Show recent Codex tasks' },
  { command: 'task', description: 'Show a task detail' },
  { command: 'retry', description: 'Retry a previous task' },
  { command: 'scripts', description: 'Show project scripts' },
  { command: 'setscript', description: 'Set a project script' },
  { command: 'runscript', description: 'Run a project script' },
  { command: 'settings', description: 'Open CodexRemote settings' },
  { command: 'doctor', description: 'Check CodexRemote health' },
  { command: 'dev', description: 'Start project dev server' },
  { command: 'preview', description: 'Show local preview URL' },
  { command: 'stopdev', description: 'Stop project dev server' },
  { command: 'cancel', description: 'Cancel current wizard' },
  { command: 'sessions', description: 'Show recent Codex sessions' },
  { command: 'resume', description: 'Resume a specific Codex session' },
  { command: 'resume_last', description: 'Resume the latest Codex session' }
];

async function registerBotCommands(bot, logger = console) {
  try {
    await bot.setMyCommands(TELEGRAM_COMMANDS);
    logger.info('Telegram bot commands registered successfully.');
    return true;
  } catch (error) {
    logger.error(`Failed to register Telegram bot commands: ${error.message}`);
    return false;
  }
}

module.exports = {
  TELEGRAM_COMMANDS,
  registerBotCommands
};

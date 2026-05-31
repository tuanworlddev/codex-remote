#!/usr/bin/env node

const fs = require('fs');
const TelegramBot = require('node-telegram-bot-api');
const inquirer = require('inquirer');
const { Command } = require('commander');
const { getHomeDir, getHomePaths } = require('../src/home');
const {
  checkCodexBin,
  loadSavedConfig,
  maskToken,
  readAppLogTail,
  readStateSummary,
  saveConfig,
  validateDefaultProjectDir,
  validateTelegramToken,
  validateUserId
} = require('../src/cliUtils');
const { getStatus, startBot, stopBot } = require('../src/processManager');
const { registerBotCommands } = require('../src/telegramCommands');
const { ensureDir } = require('../src/utils');

const program = new Command();

function readPermissionMode(config = {}) {
  const mode = config.codexPermissionMode || config.codeXSandbox || config.codexSandbox || 'full-access';
  return mode === 'workspace-write' ? 'workspace-write' : 'full-access';
}

function printStatus() {
  const homeDir = getHomeDir();
  const paths = getHomePaths(homeDir);
  const status = getStatus(homeDir);
  const state = readStateSummary(homeDir);
  const config = loadSavedConfig(homeDir);

  console.log(status.running ? 'CodexRemote is running.' : 'CodexRemote is not running.');
  if (status.pid) {
    console.log(`PID: ${status.pid}`);
  }
  console.log(`Config: ${paths.configPath}`);
  if (config) {
    console.log(`Permission mode: ${readPermissionMode(config)}`);
  }
  console.log(`Active project: ${state.activeProject || 'none'}`);
  console.log(`Latest Codex log: ${state.lastLogFile || 'none'}`);
  console.log(`App log: ${paths.appLogPath}`);
}

async function promptForConfig(existingConfig = {}) {
  console.log('Welcome to CodexRemote setup.');
  console.log('');

  const answers = await inquirer.prompt([
    {
      type: 'password',
      name: 'telegramBotToken',
      message: 'Telegram Bot Token:',
      mask: '*',
      default: existingConfig.telegramBotToken || undefined,
      validate: (value) => value && value.trim() ? true : 'Telegram Bot Token is required.'
    },
    {
      type: 'input',
      name: 'telegramAllowedUserId',
      message: 'Allowed Telegram User ID:',
      default: existingConfig.telegramAllowedUserId || existingConfig.allowedUserId || '',
      validate: (value) => validateUserId(value) ? true : 'Allowed Telegram User ID must be numeric.'
    },
    {
      type: 'input',
      name: 'defaultProjectDir',
      message: 'Default Project Directory (optional):',
      default: existingConfig.defaultProjectDir || '',
      validate: (value) => {
        try {
          validateDefaultProjectDir(value);
          return true;
        } catch (error) {
          return error.message;
        }
      }
    },
    {
      type: 'list',
      name: 'codexPermissionMode',
      message: 'Choose permission mode:',
      default: readPermissionMode(existingConfig),
      choices: [
        {
          name: 'full-access - no sandbox, no approvals',
          value: 'full-access'
        },
        {
          name: 'workspace-write - safer, can write inside project',
          value: 'workspace-write'
        }
      ]
    }
  ]);

  if (answers.codexPermissionMode === 'full-access') {
    console.log('');
    console.log('Warning: full-access disables Codex sandbox and approval prompts.');
    console.log('Codex will run with the same permissions as your macOS user.');
    console.log('Use only on trusted machines and trusted projects.');
  }

  console.log('');
  console.log('Checking Telegram bot token...');
  const botInfo = await validateTelegramToken(answers.telegramBotToken.trim());
  console.log(`Telegram bot verified: @${botInfo.username || botInfo.first_name || botInfo.id}`);

  console.log('');
  console.log('Checking Codex CLI...');
  const codexCheck = checkCodexBin(existingConfig.codexBin || existingConfig.codeXBin || 'codex');
  if (codexCheck.found) {
    console.log('Codex CLI found.');
  } else {
    console.log('Warning: codex command was not found. Install Codex CLI before using /plan or /codex.');
  }

  return {
    telegramBotToken: answers.telegramBotToken.trim(),
    telegramAllowedUserId: String(answers.telegramAllowedUserId).trim(),
    defaultProjectDir: validateDefaultProjectDir(answers.defaultProjectDir),
    codexBin: existingConfig.codexBin || existingConfig.codeXBin || 'codex',
    codexPermissionMode: answers.codexPermissionMode,
    maxTelegramMessageLength: existingConfig.maxTelegramMessageLength || 3500,
    logThrottleMs: existingConfig.logThrottleMs || 1500
  };
}

async function runSetup() {
  const homeDir = getHomeDir();
  const paths = getHomePaths(homeDir);
  ensureDir(paths.homeDir);
  ensureDir(paths.codexRunsDir);

  const existingConfig = loadSavedConfig(homeDir) || {};
  const config = await promptForConfig(existingConfig);

  console.log('');
  console.log('Saving config...');
  saveConfig(config, homeDir);
  console.log(`Config saved to ${paths.configPath}`);
  console.log(`Telegram token: ${maskToken(config.telegramBotToken)}`);

  return config;
}

function ensureConfigExists() {
  const config = loadSavedConfig();
  if (!config) {
    console.error('No config found. Run: codexremote config');
    process.exit(1);
  }

  return config;
}

async function defaultCommand() {
  const config = loadSavedConfig();
  if (!config) {
    await runSetup();
    console.log('');
    console.log('Starting CodexRemote in background...');
    const started = startBot();
    console.log('CodexRemote started successfully.');
    console.log(`PID: ${started.pid}`);
    console.log('');
    console.log('Open Telegram and send:');
    console.log('/start');
    console.log('/current');
    console.log('/plan inspect this project and summarize architecture');
    return;
  }

  printStatus();
  const status = getStatus();
  if (status.running) {
    console.log('');
    console.log('CodexRemote is already running.');
    return;
  }

  console.log('');
  console.log('Starting CodexRemote in background...');
  const started = startBot();
  console.log('CodexRemote started successfully.');
  console.log(`PID: ${started.pid}`);
}

program
  .name('codexremote')
  .description('Telegram remote controller for Codex CLI')
  .version('0.1.0')
  .action(defaultCommand);

program
  .command('config')
  .description('Run interactive setup and overwrite saved config')
  .action(async () => {
    await runSetup();
    console.log('Config updated.');
  });

program
  .command('start')
  .description('Start CodexRemote in the background')
  .action(() => {
    ensureConfigExists();
    const result = startBot();
    if (result.alreadyRunning) {
      console.log('CodexRemote is already running.');
      console.log(`PID: ${result.pid}`);
      return;
    }

    console.log('CodexRemote started successfully.');
    console.log(`PID: ${result.pid}`);
  });

program
  .command('stop')
  .description('Stop the background bot')
  .action(() => {
    const result = stopBot();
    console.log(result.stopped ? 'CodexRemote stopped.' : 'CodexRemote is not running.');
  });

program
  .command('restart')
  .description('Restart the background bot')
  .action(() => {
    ensureConfigExists();
    stopBot();
    const result = startBot();
    console.log('CodexRemote restarted.');
    console.log(`PID: ${result.pid}`);
  });

program
  .command('status')
  .description('Show CodexRemote status')
  .action(() => {
    printStatus();
  });

program
  .command('logs')
  .description('Show latest app logs')
  .action(() => {
    const logs = readAppLogTail();
    if (!logs) {
      console.log('No app logs found.');
      return;
    }

    console.log(logs);
  });

program
  .command('commands')
  .description('Refresh Telegram slash command suggestions')
  .action(async () => {
    const config = ensureConfigExists();
    const bot = new TelegramBot(config.telegramBotToken, { polling: false });
    const ok = await registerBotCommands(bot, {
      info: () => {},
      error: () => {}
    });

    if (ok) {
      console.log('Telegram command suggestions updated successfully.');
      console.log('Open your bot chat and type / to see commands.');
    } else {
      console.error('Failed to update Telegram command suggestions.');
      console.error('Check your Telegram bot token.');
      process.exit(1);
    }
  });

program
  .command('reset')
  .description('Stop CodexRemote and remove saved config/state')
  .action(async () => {
    const paths = getHomePaths();
    const first = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirm',
        message: `This will stop CodexRemote and delete ${paths.homeDir} config/state references. Are you sure?`,
        default: false
      }
    ]);

    if (!first.confirm) {
      console.log('Reset cancelled.');
      return;
    }

    stopBot();

    const second = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'deleteLogs',
        message: 'Delete logs too?',
        default: false
      }
    ]);

    [paths.configPath, paths.statePath, paths.projectsPath, paths.pidPath].forEach((filePath) => {
      if (fs.existsSync(filePath)) {
        fs.rmSync(filePath, { force: true });
      }
    });

    if (second.deleteLogs) {
      [paths.appLogPath, paths.codexRunsDir].forEach((targetPath) => {
        if (fs.existsSync(targetPath)) {
          fs.rmSync(targetPath, { recursive: true, force: true });
        }
      });
    }

    console.log('CodexRemote reset complete.');
  });

program.parseAsync(process.argv).catch((error) => {
  console.error(error.message);
  process.exit(1);
});

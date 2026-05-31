const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { ensureDir, formatDate, timestampForFile } = require('./utils');

function detectScripts(projectPath) {
  const scripts = {};
  const packagePath = path.join(projectPath, 'package.json');
  if (fs.existsSync(packagePath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
      for (const name of ['test', 'build', 'dev', 'lint', 'format']) {
        if (pkg.scripts && pkg.scripts[name]) {
          scripts[name] = `npm run ${name}`;
        }
      }
      if (pkg.scripts && pkg.scripts.start && !scripts.dev) {
        scripts.dev = 'npm run start';
      }
    } catch (_) {
      // Ignore malformed package.json and continue with other detectors.
    }
  }

  if (fs.existsSync(path.join(projectPath, 'Makefile'))) {
    if (!scripts.test) scripts.test = 'make test';
    if (!scripts.build) scripts.build = 'make build';
  }
  if (fs.existsSync(path.join(projectPath, 'go.mod')) && !scripts.test) {
    scripts.test = 'go test ./...';
  }
  if (fs.existsSync(path.join(projectPath, 'pom.xml')) && !scripts.test) {
    scripts.test = 'mvn test';
  }
  if (fs.existsSync(path.join(projectPath, 'pyproject.toml')) && !scripts.test) {
    scripts.test = 'python -m pytest';
  }

  return scripts;
}

function runShellCommand({ command, cwd, logDir, onData, timeoutMs }) {
  ensureDir(logDir);
  const logFile = path.join(logDir, `${timestampForFile()}_script.log`);
  fs.writeFileSync(logFile, [
    `Started at: ${formatDate(new Date())}`,
    `Project: ${cwd}`,
    `Command: ${command}`,
    '---',
    ''
  ].join('\n'));

  const child = spawn(command, {
    cwd,
    shell: true,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let output = '';
  const append = (text) => {
    output += text;
    fs.appendFileSync(logFile, text);
    if (onData) onData(text);
  };

  child.stdout.on('data', (data) => append(data.toString()));
  child.stderr.on('data', (data) => append(data.toString()));

  let timer = null;
  if (timeoutMs) {
    timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, timeoutMs);
  }

  const promise = new Promise((resolve) => {
    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      fs.appendFileSync(logFile, [
        '',
        '---',
        `Finished at: ${formatDate(new Date())}`,
        `Exit code: ${code === null ? 'unknown' : code}`,
        signal ? `Signal: ${signal}` : null,
        ''
      ].filter(Boolean).join('\n'));
      resolve({ code, signal, output, logFile });
    });
  });

  return {
    child,
    logFile,
    promise
  };
}

module.exports = {
  detectScripts,
  runShellCommand
};

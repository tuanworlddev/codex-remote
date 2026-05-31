const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { buildAuthStatusMessage, extractDeviceCodeLines, extractUrls, sanitizeSecretOutput } = require('../src/codexAuth');
const { detectRunIssue } = require('../src/issueDetector');
const { createProjectStore } = require('../src/projectStore');
const { detectScripts } = require('../src/scriptRunner');
const { createDoctorReport } = require('../src/telegram/doctor');
const { noActiveProjectMessage, shortTitle } = require('../src/telegram/formatters');
const { projectSlug } = require('../src/telegram/projectUtils');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'codexremote-test-'));
}

function makeConfig(root) {
  return {
    dataDir: root,
    statePath: path.join(root, 'state.json'),
    projectsPath: path.join(root, 'projects.json'),
    configPath: path.join(root, 'config.json'),
    defaultProjectDir: null
  };
}

function testIssueDetector() {
  const banner = 'Visit https://chatgpt.com/codex/settings/usage for up-to-date information on rate limits and credits';
  assert.strictEqual(detectRunIssue(banner), null);

  const realLimit = detectRunIssue('Error: 429 too many requests: rate limit exceeded');
  assert.strictEqual(realLimit.status, 'rate_limited');
}

function testProjectStore() {
  const root = makeTempDir();
  const projectPath = path.join(root, 'My App');
  fs.mkdirSync(projectPath);

  const store = createProjectStore(makeConfig(root));
  const created = store.addProject('My App', projectPath);
  assert.strictEqual(created.alias, 'my-app');
  assert.strictEqual(created.path, projectPath);

  const active = store.setActiveProject(projectPath);
  assert.strictEqual(active, projectPath);
  assert.strictEqual(store.getActiveProject(), projectPath);
  assert.strictEqual(store.getActiveProjectRecord().alias, 'my-app');
}

function testScriptDetection() {
  const root = makeTempDir();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    scripts: {
      dev: 'vite',
      test: 'node --test',
      build: 'vite build'
    }
  }));

  assert.deepStrictEqual(detectScripts(root), {
    test: 'npm run test',
    build: 'npm run build',
    dev: 'npm run dev'
  });
}

function testTelegramHelpers() {
  assert.strictEqual(projectSlug('Dự án Mới 01'), 'du-an-moi-01');
  assert(noActiveProjectMessage().includes('/newproject <Project name>'));
  assert.strictEqual(shortTitle('a'.repeat(80)).length, 60);
}

function testDoctorReport() {
  const root = makeTempDir();
  const store = createProjectStore(makeConfig(root));
  const report = createDoctorReport({
    config: {
      allowedUserId: '123',
      codexBin: process.execPath,
      codexPermissionMode: 'workspace-write',
      defaultProjectDir: null
    },
    projectStore: store,
    pid: 1
  });

  assert(report.includes('CodexRemote Doctor'));
  assert(report.includes('Codex available: yes'));
  assert(report.includes('No active project selected.'));
}

function testAuthHelpers() {
  assert.strictEqual(sanitizeSecretOutput('Bearer abc.def sk-123 sess-456 eyJabc'), 'Bearer *** sk-*** sess-*** eyJ***');
  assert.deepStrictEqual(extractUrls('Open https://example.com/device and https://example.com/verify'), [
    'https://example.com/device',
    'https://example.com/verify'
  ]);
  assert.deepStrictEqual(extractDeviceCodeLines('Your user code: ABCD-EFGH\nnoise\nOpen browser to continue'), [
    'Your user code: ABCD-EFGH',
    'Open browser to continue'
  ]);
  assert(buildAuthStatusMessage({ code: 0, stdout: 'Logged in with ChatGPT', stderr: '' }).text.includes('logged in'));
  assert(buildAuthStatusMessage({ code: 1, stdout: '', stderr: 'not logged in' }).text.includes('not logged in'));
}

testIssueDetector();
testProjectStore();
testScriptDetection();
testTelegramHelpers();
testDoctorReport();
testAuthHelpers();

console.log('smoke tests passed');

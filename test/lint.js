const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET_DIRS = ['src', 'bin', 'test'];
const JS_FILE = /\.js$/;

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (JS_FILE.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function relative(filePath) {
  return path.relative(ROOT, filePath);
}

function checkText(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const errors = [];
  if (text.includes('\r\n')) {
    errors.push('uses CRLF line endings');
  }
  if (!text.endsWith('\n')) {
    errors.push('missing final newline');
  }

  text.split('\n').forEach((line, index) => {
    if (/\s+$/.test(line)) {
      errors.push(`line ${index + 1} has trailing whitespace`);
    }
    if (line.includes('\t')) {
      errors.push(`line ${index + 1} contains a tab`);
    }
  });

  return errors;
}

function checkSyntax(filePath) {
  const result = spawnSync(process.execPath, ['--check', filePath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  if (result.status === 0) {
    return [];
  }
  return [(result.stderr || result.stdout || 'syntax check failed').trim()];
}

const files = TARGET_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)));
const failures = [];

for (const file of files) {
  const errors = [
    ...checkText(file),
    ...checkSyntax(file)
  ];
  for (const error of errors) {
    failures.push(`${relative(file)}: ${error}`);
  }
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`lint passed (${files.length} files)`);

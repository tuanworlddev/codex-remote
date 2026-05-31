const { extractDeviceCodeLines, extractUrls, sanitizeSecretOutput } = require('./authUtils');

function runCommandCollect({ command, args, cwd, env, timeoutMs, spawnImpl }) {
  const spawn = spawnImpl || require('child_process').spawn;

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(result);
    };

    let timer = null;
    if (timeoutMs) {
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch (_) {
            // Process already exited.
          }
        }, 3000);
      }, timeoutMs);
    }

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (error) => {
      if (timer) {
        clearTimeout(timer);
      }
      finish({
        code: null,
        signal: null,
        stdout,
        stderr,
        error,
        timedOut
      });
    });

    child.on('close', (code, signal) => {
      if (timer) {
        clearTimeout(timer);
      }
      finish({
        code,
        signal,
        stdout,
        stderr,
        timedOut
      });
    });
  });
}

function summarizeStatusOutput(stdout, stderr) {
  return sanitizeSecretOutput([stdout, stderr].filter(Boolean).join('\n').trim());
}

function buildAuthStatusMessage(result, keyboard) {
  const details = summarizeStatusOutput(result.stdout, result.stderr);
  if (result.code === 0) {
    return {
      text: details
        ? `Codex auth status: logged in.\n\nDetails:\n${details}`
        : 'Codex auth status: logged in.',
      options: keyboard || undefined
    };
  }

  return {
    text: 'Codex is not logged in.\n\nUse /login to sign in.',
    options: keyboard || undefined
  };
}

function latestUsefulAuthTail(text, maxLength) {
  const sanitized = sanitizeSecretOutput(String(text || '').trim());
  if (!sanitized) {
    return '';
  }

  if (sanitized.length <= maxLength) {
    return sanitized;
  }

  return sanitized.slice(sanitized.length - maxLength);
}

module.exports = {
  buildAuthStatusMessage,
  extractDeviceCodeLines,
  extractUrls,
  latestUsefulAuthTail,
  runCommandCollect,
  sanitizeSecretOutput
};

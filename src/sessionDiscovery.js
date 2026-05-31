const fs = require('fs');
const os = require('os');
const path = require('path');

function walkJsonlFiles(dirPath, files = []) {
  if (!fs.existsSync(dirPath)) {
    return files;
  }

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkJsonlFiles(entryPath, files);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push(entryPath);
    }
  }

  return files;
}

function visit(value, visitor, depth = 0) {
  if (depth > 6 || value === null || value === undefined) {
    return undefined;
  }

  const direct = visitor(value);
  if (direct !== undefined) {
    return direct;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = visit(item, visitor, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }

  if (typeof value === 'object') {
    for (const item of Object.values(value)) {
      const found = visit(item, visitor, depth + 1);
      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function findStringByKey(value, keys) {
  return visit(value, (item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return undefined;
    }

    for (const key of keys) {
      if (typeof item[key] === 'string' && item[key].trim()) {
        return item[key].trim();
      }
    }

    return undefined;
  });
}

function extractText(value) {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value.map(extractText).filter(Boolean).join(' ').trim();
  }

  if (value && typeof value === 'object') {
    if (typeof value.text === 'string') {
      return value.text.trim();
    }
    if (typeof value.content === 'string') {
      return value.content.trim();
    }
    if (typeof value.message === 'string') {
      return value.message.trim();
    }
  }

  return '';
}

function findUserMessage(event) {
  const directRole = findStringByKey(event, ['role']);
  if (directRole === 'user') {
    const content = findStringByKey(event, ['content', 'message', 'text', 'input']);
    if (content) {
      return content;
    }
  }

  return visit(event, (item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return undefined;
    }

    if (item.role === 'user') {
      const text = extractText(item.content || item.message || item.text || item.input);
      return text || undefined;
    }

    return undefined;
  });
}

function parseSessionFile(filePath, stat) {
  const fallbackId = path.basename(filePath, '.jsonl');
  const session = {
    sessionId: fallbackId,
    cwd: null,
    title: null,
    path: filePath,
    mtime: stat.mtime.toISOString(),
    parseFailed: false
  };

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    const sample = lines.slice(0, 200).concat(lines.slice(-50));

    for (const line of sample) {
      let event;
      try {
        event = JSON.parse(line);
      } catch (_) {
        session.parseFailed = true;
        continue;
      }

      if (!session.sessionId || session.sessionId === fallbackId) {
        session.sessionId = findStringByKey(event, [
          'session_id',
          'sessionId',
          'conversation_id',
          'conversationId',
          'id'
        ]) || session.sessionId;
      }

      if (!session.cwd) {
        session.cwd = findStringByKey(event, [
          'cwd',
          'workspace',
          'workspacePath',
          'working_directory',
          'workingDirectory',
          'workdir',
          'current_dir'
        ]) || null;
      }

      if (!session.title) {
        session.title = findUserMessage(event) || null;
      }

      if (session.sessionId && session.cwd && session.title) {
        break;
      }
    }
  } catch (_) {
    session.parseFailed = true;
  }

  if (!session.title) {
    session.title = fallbackId;
  }

  return session;
}

function discoverSessions({ activeProject, all = false, limit = 5, sessionsDir } = {}) {
  const rootDir = sessionsDir || path.join(os.homedir(), '.codex', 'sessions');
  if (!fs.existsSync(rootDir)) {
    return {
      rootDir,
      sessions: [],
      missing: true
    };
  }

  const sessions = walkJsonlFiles(rootDir)
    .map((filePath) => {
      const stat = fs.statSync(filePath);
      const session = parseSessionFile(filePath, stat);
      const cwdMatches = Boolean(activeProject && session.cwd && path.resolve(session.cwd) === path.resolve(activeProject));
      return {
        ...session,
        projectLabel: session.cwd || 'unknown project',
        cwdMatches,
        mtimeMs: stat.mtimeMs
      };
    })
    .sort((a, b) => {
      if (!all && a.cwdMatches !== b.cwdMatches) {
        return a.cwdMatches ? -1 : 1;
      }
      return b.mtimeMs - a.mtimeMs;
    })
    .slice(0, limit);

  return {
    rootDir,
    sessions,
    missing: false
  };
}

module.exports = {
  discoverSessions
};

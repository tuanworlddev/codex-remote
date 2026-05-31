const fs = require('fs');
const path = require('path');
const { ensureDir, readJson, writeJson } = require('./utils');

function createProjectStore(config) {
  ensureDir(config.dataDir);

  const statePath = config.statePath || path.join(config.dataDir, 'state.json');
  const projectsPath = config.projectsPath || path.join(config.dataDir, 'projects.json');

  function readState() {
    return readJson(statePath, {
      activeProject: null,
      lastLogFile: null,
      pendingPlan: null,
      sessionCache: {}
    });
  }

  function writeState(state) {
    writeJson(statePath, state);
  }

  function aliasFromPath(projectPath) {
    return path.basename(projectPath).replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase() || 'project';
  }

  function normalizeAlias(alias) {
    return String(alias || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
  }

  function uniqueAlias(alias, projects, currentPath) {
    let candidate = normalizeAlias(alias) || aliasFromPath(currentPath);
    let suffix = 2;
    while (projects.some((project) => project.alias === candidate && project.path !== currentPath)) {
      candidate = `${normalizeAlias(alias) || aliasFromPath(currentPath)}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  function normalizeProject(entry, projects = []) {
    const now = new Date().toISOString();
    if (typeof entry === 'string') {
      const resolved = path.resolve(entry);
      return {
        alias: uniqueAlias(aliasFromPath(resolved), projects, resolved),
        path: resolved,
        createdAt: now,
        lastUsedAt: null,
        scripts: {}
      };
    }

    const resolved = path.resolve(entry.path);
    return {
      alias: uniqueAlias(entry.alias || aliasFromPath(resolved), projects, resolved),
      path: resolved,
      createdAt: entry.createdAt || now,
      lastUsedAt: entry.lastUsedAt || null,
      scripts: entry.scripts && typeof entry.scripts === 'object' ? entry.scripts : {}
    };
  }

  function readProjects() {
    const data = readJson(projectsPath, { projects: [] });
    const rawProjects = Array.isArray(data.projects) ? data.projects : [];
    const normalized = [];
    let changed = false;
    for (const entry of rawProjects) {
      if (typeof entry === 'string' || !entry.alias || !entry.path) {
        changed = true;
      }
      const project = normalizeProject(entry, normalized);
      normalized.push(project);
    }
    if (changed) {
      writeProjects(normalized);
    }
    return normalized;
  }

  function writeProjects(projects) {
    writeJson(projectsPath, { projects });
  }

  function validateProject(projectPath) {
    if (!projectPath || !path.isAbsolute(projectPath)) {
      return 'Path must be absolute.';
    }

    if (!fs.existsSync(projectPath)) {
      return 'Path does not exist.';
    }

    if (!fs.statSync(projectPath).isDirectory()) {
      return 'Path is not a directory.';
    }

    return null;
  }

  function setActiveProject(projectPath) {
    const resolvedPath = path.resolve(projectPath);
    const validationError = validateProject(resolvedPath);
    if (validationError) {
      throw new Error(validationError);
    }

    const state = readState();
    state.activeProject = resolvedPath;
    writeState(state);

    let projects = readProjects();
    let project = projects.find((item) => item.path === resolvedPath);
    if (!project) {
      project = normalizeProject(resolvedPath, projects);
      projects.push(project);
    }
    projects = projects.map((item) => item.path === resolvedPath
      ? { ...item, lastUsedAt: new Date().toISOString() }
      : item);
      writeProjects(projects);

    return resolvedPath;
  }

  function addProject(alias, projectPath) {
    const resolvedPath = path.resolve(projectPath);
    const validationError = validateProject(resolvedPath);
    if (validationError) {
      throw new Error(validationError);
    }

    const projects = readProjects();
    const normalizedAlias = normalizeAlias(alias);
    if (!normalizedAlias) {
      throw new Error('Project alias is required.');
    }
    if (projects.some((project) => project.alias === normalizedAlias)) {
      throw new Error('Project alias already exists.');
    }

    const project = {
      alias: normalizedAlias,
      path: resolvedPath,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      scripts: {}
    };
    projects.push(project);
    writeProjects(projects);
    return project;
  }

  function useProject(alias) {
    const normalizedAlias = normalizeAlias(alias);
    const project = readProjects().find((item) => item.alias === normalizedAlias);
    if (!project) {
      throw new Error('Project alias not found.');
    }
    setActiveProject(project.path);
    return project;
  }

  function removeProject(alias) {
    const normalizedAlias = normalizeAlias(alias);
    const projects = readProjects();
    const project = projects.find((item) => item.alias === normalizedAlias);
    if (!project) {
      throw new Error('Project alias not found.');
    }
    writeProjects(projects.filter((item) => item.alias !== normalizedAlias));

    const state = readState();
    if (state.activeProject === project.path) {
      state.activeProject = null;
      writeState(state);
    }
    return project;
  }

  function getProjectByAlias(alias) {
    const normalizedAlias = normalizeAlias(alias);
    return readProjects().find((project) => project.alias === normalizedAlias) || null;
  }

  function getProjectByPath(projectPath) {
    const resolvedPath = path.resolve(projectPath);
    return readProjects().find((project) => project.path === resolvedPath) || null;
  }

  function getActiveProjectRecord() {
    const activePath = readState().activeProject;
    if (!activePath) {
      return null;
    }
    return getProjectByPath(activePath) || {
      alias: aliasFromPath(activePath),
      path: activePath,
      scripts: {}
    };
  }

  function setProjectScript(projectPath, name, command) {
    const resolvedPath = path.resolve(projectPath);
    const projects = readProjects();
    const index = projects.findIndex((project) => project.path === resolvedPath);
    if (index === -1) {
      throw new Error('Project is not saved. Add it first.');
    }
    projects[index].scripts = projects[index].scripts || {};
    projects[index].scripts[name] = command;
    writeProjects(projects);
    return projects[index];
  }

  function setProjectScripts(projectPath, scripts) {
    const resolvedPath = path.resolve(projectPath);
    const projects = readProjects();
    const index = projects.findIndex((project) => project.path === resolvedPath);
    if (index === -1) {
      return null;
    }
    projects[index].scripts = {
      ...(projects[index].scripts || {}),
      ...scripts
    };
    writeProjects(projects);
    return projects[index];
  }

  function setLastLogFile(logFile) {
    const state = readState();
    state.lastLogFile = logFile;
    writeState(state);
  }

  function getPendingPlan() {
    return readState().pendingPlan || null;
  }

  function setPendingPlan(pendingPlan) {
    const state = readState();
    state.pendingPlan = pendingPlan;
    writeState(state);
  }

  function clearPendingPlan() {
    const state = readState();
    state.pendingPlan = null;
    writeState(state);
  }

  function addPendingPlanNote(note) {
    const state = readState();
    if (!state.pendingPlan) {
      return null;
    }

    const notes = Array.isArray(state.pendingPlan.notes)
      ? state.pendingPlan.notes
      : [];
    state.pendingPlan.notes = notes.concat(note);
    writeState(state);

    return state.pendingPlan;
  }

  function setSessionCache(sessionCache) {
    const state = readState();
    state.sessionCache = sessionCache || {};
    writeState(state);
  }

  function getWizard() {
    return readState().wizard || null;
  }

  function setWizard(wizard) {
    const state = readState();
    state.wizard = wizard;
    writeState(state);
  }

  function clearWizard() {
    const state = readState();
    state.wizard = null;
    writeState(state);
  }

  function updateConfigPatch(patch) {
    const current = readJson(config.configPath, {});
    writeJson(config.configPath, {
      ...current,
      ...patch
    });
  }

  function getDevServer() {
    return readState().devServer || null;
  }

  function setDevServer(devServer) {
    const state = readState();
    state.devServer = devServer;
    writeState(state);
  }

  function clearDevServer() {
    const state = readState();
    state.devServer = null;
    writeState(state);
  }

  function getSessionCacheEntry(key) {
    const state = readState();
    const cache = state.sessionCache || {};
    return cache[String(key)] || null;
  }

  function initializeDefaultProject() {
    if (!config.defaultProjectDir) {
      return;
    }

    const state = readState();
    if (!state.activeProject) {
      setActiveProject(config.defaultProjectDir);
    }
  }

  return {
    addPendingPlanNote,
    addProject,
    clearPendingPlan,
    clearDevServer,
    clearWizard,
    getActiveProject: () => readState().activeProject || null,
    getActiveProjectRecord,
    getDevServer,
    getLastLogFile: () => readState().lastLogFile || null,
    getPendingPlan,
    getProjectByAlias,
    getProjectByPath,
    getSessionCacheEntry,
    getWizard,
    initializeDefaultProject,
    listProjects: readProjects,
    removeProject,
    setActiveProject,
    setDevServer,
    setLastLogFile,
    setPendingPlan,
    setProjectScript,
    setProjectScripts,
    setSessionCache,
    setWizard,
    updateConfigPatch,
    useProject,
    validateProject
  };
}

module.exports = {
  createProjectStore
};

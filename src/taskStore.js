const { readJson, writeJson } = require('./utils');

function createTaskStore(config) {
  const tasksPath = config.tasksPath;

  function readTasks() {
    const data = readJson(tasksPath, { tasks: [] });
    return Array.isArray(data.tasks) ? data.tasks : [];
  }

  function writeTasks(tasks) {
    writeJson(tasksPath, { tasks });
  }

  function nextId(tasks) {
    return tasks.reduce((max, task) => Math.max(max, Number(task.id) || 0), 0) + 1;
  }

  function createTask(input) {
    const tasks = readTasks();
    const task = {
      id: nextId(tasks),
      mode: input.mode,
      projectAlias: input.projectAlias || null,
      projectPath: input.projectPath,
      task: input.task,
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      logFile: null,
      summary: null,
      retry: input.retry || null
    };
    tasks.push(task);
    writeTasks(tasks);
    return task;
  }

  function updateTask(id, patch) {
    const tasks = readTasks();
    const index = tasks.findIndex((task) => Number(task.id) === Number(id));
    if (index === -1) {
      return null;
    }

    tasks[index] = {
      ...tasks[index],
      ...patch
    };
    writeTasks(tasks);
    return tasks[index];
  }

  function getTask(id) {
    return readTasks().find((task) => Number(task.id) === Number(id)) || null;
  }

  function latestTask() {
    const tasks = readTasks();
    return tasks[tasks.length - 1] || null;
  }

  function recentTasks(limit = 10) {
    return readTasks().slice(-limit).reverse();
  }

  return {
    createTask,
    getTask,
    latestTask,
    recentTasks,
    updateTask
  };
}

module.exports = {
  createTaskStore
};

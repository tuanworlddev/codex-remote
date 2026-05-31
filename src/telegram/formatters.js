const { limitText } = require('../utils');

function noActiveProjectMessage() {
  return [
    'No active project selected.',
    '',
    'Create one:',
    '/newproject <Project name>',
    '',
    'Or choose an existing project:',
    '/projects',
    '/setproject /absolute/path'
  ].join('\n');
}

function formatPendingPlan(pendingPlan) {
  const notes = Array.isArray(pendingPlan.notes) && pendingPlan.notes.length > 0
    ? pendingPlan.notes.map((note, index) => `${index + 1}. ${note}`).join('\n')
    : 'None';
  const planTail = limitText(pendingPlan.planText || '', 1200);

  return [
    'Pending plan:',
    `Project: ${pendingPlan.project}`,
    `Original task: ${pendingPlan.task}`,
    `Created at: ${pendingPlan.createdAt}`,
    `Log file: ${pendingPlan.logFile}`,
    '',
    'Notes:',
    notes,
    '',
    'Plan tail:',
    planTail || 'No plan text saved.',
    '',
    'Next commands:',
    '/note <message>',
    '/approve',
    '/reject'
  ].join('\n');
}

function summarizeOutput(output) {
  return limitText(String(output || '').replace(/\s+/g, ' ').trim(), 300);
}

function formatSessionTime(isoDate) {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }

  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    '-',
    pad(date.getMonth() + 1),
    '-',
    pad(date.getDate()),
    ' ',
    pad(date.getHours()),
    ':',
    pad(date.getMinutes())
  ].join('');
}

function shortTitle(title) {
  const clean = (title || 'Untitled session').replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}...` : clean;
}

module.exports = {
  formatPendingPlan,
  formatSessionTime,
  noActiveProjectMessage,
  shortTitle,
  summarizeOutput
};

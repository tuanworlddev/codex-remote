function action(name) {
  return `codexremote:${name}`;
}

function mainMenuKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Current Project', callback_data: action('current') },
          { text: 'Projects', callback_data: action('projects') }
        ],
        [
          { text: 'Status', callback_data: action('status') },
          { text: 'Latest Log', callback_data: action('log') }
        ],
        [
          { text: 'Help', callback_data: action('help') }
        ]
      ]
    }
  };
}

function replyMainMenuKeyboard() {
  return {
    reply_markup: {
      remove_keyboard: true
    }
  };
}

function projectMenuKeyboard() {
  return {
    reply_markup: {
      remove_keyboard: true
    }
  };
}

function pendingPlanKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Approve', callback_data: action('approve') },
          { text: 'Reject', callback_data: action('reject') }
        ],
        [
          { text: 'Add Note', callback_data: action('note_wizard') },
          { text: 'View Pending', callback_data: action('pending') }
        ],
        [
          { text: 'Latest Log', callback_data: action('log') }
        ]
      ]
    }
  };
}

function pendingViewKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Approve', callback_data: action('approve') },
          { text: 'Reject', callback_data: action('reject') }
        ],
        [
          { text: 'Latest Log', callback_data: action('log') }
        ]
      ]
    }
  };
}

function runningTaskKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Status', callback_data: action('status') },
          { text: 'Stop', callback_data: action('stop') }
        ],
        [
          { text: 'Latest Log', callback_data: action('log') }
        ]
      ]
    }
  };
}

function authLoggedOutKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Login', callback_data: action('login') }
        ]
      ]
    }
  };
}

function authLoggedInKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Logout', callback_data: action('logout') }
        ]
      ]
    }
  };
}

function authInProgressKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Auth Status', callback_data: action('authstatus') }
        ]
      ]
    }
  };
}

function finishedTaskKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'Latest Log', callback_data: action('log') },
          { text: 'Status', callback_data: action('status') }
        ]
      ]
    }
  };
}

function taskSuccessKeyboard(taskId) {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📄 View Log', callback_data: action('log') },
          { text: '📊 Status', callback_data: action('status') }
        ],
        [
          { text: '🔁 Retry', callback_data: action(`retry:${taskId}`) },
          { text: '📁 Changed Files', callback_data: action('changed_files') }
        ],
        [
          { text: '🧪 Run Tests', callback_data: action('runscript:test') },
          { text: '📦 Build', callback_data: action('runscript:build') }
        ]
      ]
    }
  };
}

function taskFailureKeyboard(taskId) {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '📄 View Log', callback_data: action('log') },
          { text: '🔁 Retry', callback_data: action(`retry:${taskId}`) }
        ],
        [
          { text: '🛠 Ask Codex to Fix', callback_data: action('fix_latest') },
          { text: '⛔ Stop', callback_data: action('stop') }
        ],
        [
          { text: '📊 Status', callback_data: action('status') }
        ]
      ]
    }
  };
}

function projectsKeyboard(projects) {
  return {
    reply_markup: {
      inline_keyboard: projects.map((project) => ([
        { text: project.alias, callback_data: action(`use_project:${project.alias}`) }
      ])).concat([
        [{ text: 'Add Project', callback_data: action('add_project_wizard') }]
      ])
    }
  };
}

function settingsKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Permission Mode', callback_data: action('setting:permission') }],
        [{ text: 'Codex Binary', callback_data: action('setting:codexBin') }],
        [{ text: 'Message Limit', callback_data: action('setting:maxTelegramMessageLength') }],
        [{ text: 'Log Throttle', callback_data: action('setting:logThrottleMs') }],
        [{ text: 'Default Project', callback_data: action('setting:defaultProjectDir') }],
        [{ text: 'Refresh Commands', callback_data: action('refresh_commands') }]
      ]
    }
  };
}

function permissionKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: 'full-access', callback_data: action('set_permission:full-access') }],
        [{ text: 'workspace-write', callback_data: action('set_permission:workspace-write') }]
      ]
    }
  };
}

function uploadKeyboard(uploadId) {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Plan with this file', callback_data: action(`upload_plan:${uploadId}`) }],
        [{ text: 'Run Codex with this file', callback_data: action(`upload_run:${uploadId}`) }],
        [{ text: 'Save into active project', callback_data: action(`upload_save:${uploadId}`) }],
        [{ text: 'Ignore', callback_data: action(`upload_ignore:${uploadId}`) }]
      ]
    }
  };
}

function addNotePromptKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [{ text: 'Add Note', callback_data: action('add_text_as_note') }],
        [{ text: 'Ignore', callback_data: action('ignore_text') }]
      ]
    }
  };
}

function sessionsKeyboard(sessions) {
  const rows = sessions.map((session, index) => ([
    {
      text: `Resume #${index + 1}`,
      callback_data: action(`resume_session:${session.cacheKey}`)
    }
  ]));

  rows.push([
    { text: 'Resume Last', callback_data: action('resume_last') }
  ]);

  return {
    reply_markup: {
      inline_keyboard: rows
    }
  };
}

module.exports = {
  action,
  addNotePromptKeyboard,
  authInProgressKeyboard,
  authLoggedInKeyboard,
  authLoggedOutKeyboard,
  finishedTaskKeyboard,
  mainMenuKeyboard,
  permissionKeyboard,
  projectMenuKeyboard,
  projectsKeyboard,
  pendingPlanKeyboard,
  pendingViewKeyboard,
  replyMainMenuKeyboard,
  runningTaskKeyboard,
  sessionsKeyboard,
  settingsKeyboard,
  taskFailureKeyboard,
  taskSuccessKeyboard,
  uploadKeyboard
};

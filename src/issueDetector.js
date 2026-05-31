function detectRunIssue(output) {
  const text = String(output || '').toLowerCase();
  const normalizedText = text.replace(/rate limits and credits/g, '');

  const checks = [
    {
      status: 'rate_limited',
      label: 'rate limit / 429',
      patterns: ['rate limit', 'rate_limit', 'too many requests', '429']
    },
    {
      status: 'quota_limited',
      label: 'quota / billing',
      patterns: ['quota', 'insufficient_quota', 'usage limit', 'billing']
    },
    {
      status: 'auth_error',
      label: 'authentication / authorization',
      patterns: ['authentication failed', 'unauthorized', 'invalid api key', 'auth error']
    },
    {
      status: 'token_limit',
      label: 'context or token limit',
      patterns: ['context length', 'maximum context', 'token limit']
    }
  ];

  for (const check of checks) {
    const matched = check.patterns.find((pattern) => normalizedText.includes(pattern));
    if (matched) {
      return {
        status: check.status,
        label: check.label,
        matched
      };
    }
  }

  return null;
}

function formatIssueMessage(issue) {
  if (!issue) {
    return '';
  }

  return [
    'Codex stopped because of a quota/rate/auth/token issue.',
    '',
    `Detected: ${issue.label}`,
    '',
    'What you can do:',
    '- Wait and retry later',
    '- Check Codex/OpenAI account quota and authentication',
    '- Reduce task size',
    '- Use /retry <task_id> later'
  ].join('\n');
}

module.exports = {
  detectRunIssue,
  formatIssueMessage
};

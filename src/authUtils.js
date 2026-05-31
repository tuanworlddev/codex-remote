function stripAnsi(text) {
  return String(text || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function sanitizeSecretOutput(text) {
  return stripAnsi(String(text || ''))
    .replace(/sk-[A-Za-z0-9_-]+/g, 'sk-***')
    .replace(/sess-[A-Za-z0-9_-]+/g, 'sess-***')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer ***')
    .replace(/eyJ[A-Za-z0-9._-]+/g, 'eyJ***')
    .replace(/\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token)\b\s*[:=]\s*\S+/gi, (match) => {
      const key = match.split(/[:=]/)[0];
      return `${key}: ***`;
    });
}

function extractUrls(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s]+/g);
  return matches || [];
}

function extractDeviceCodeLines(text) {
  return stripAnsi(String(text || ''))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => {
      if (/(?:^|\b)(?:code|device code|user code|verification|authorize|authorise|browser|open|login)(?:\b|:)/i.test(line)) {
        return true;
      }

      return /\b[A-Z0-9]{4,}(?:-[A-Z0-9]{3,})+\b/.test(line);
    });
}

module.exports = {
  extractDeviceCodeLines,
  extractUrls,
  sanitizeSecretOutput,
  stripAnsi
};

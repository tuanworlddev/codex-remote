const fs = require('fs');
const path = require('path');

function projectSlug(name) {
  return String(name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
    .replace(/[-_]{2,}/g, '-')
    .toLowerCase()
    .slice(0, 80);
}

function uniqueProjectPath(parentDir, slug) {
  let candidate = path.join(parentDir, slug);
  let suffix = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(parentDir, `${slug}-${suffix}`);
    suffix += 1;
  }
  return candidate;
}

module.exports = {
  projectSlug,
  uniqueProjectPath
};

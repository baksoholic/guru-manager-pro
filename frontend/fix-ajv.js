const fs = require('fs');
const path = require('path');

function findAjv8(dir) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && e.name === 'ajv') {
      const pkgPath = path.join(full, 'package.json');
      if (fs.existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
          if (pkg.version && pkg.version.startsWith('8')) return full;
        } catch {}
      }
    } else if (e.isDirectory() && e.name !== '.git' && !e.name.startsWith('@craco')) {
      const found = findAjv8(full);
      if (found) return found;
    }
  }
  return null;
}

const ajv8 =
  findAjv8(path.join(__dirname, 'node_modules', 'schema-utils')) ||
  findAjv8(path.join(__dirname, 'node_modules', '@pmmmwh')) ||
  findAjv8(path.join(__dirname, 'node_modules'));

if (ajv8) {
  const targetDir = path.join(__dirname, 'node_modules', 'ajv-keywords', 'node_modules');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.cpSync(ajv8, path.join(targetDir, 'ajv'), { recursive: true });
  console.log(`[build-fix] Copied AJV 8 from ${ajv8} to ajv-keywords/node_modules/ajv`);
} else {
  console.log('[build-fix] Warning: AJV 8 not found in subdirectories');
}

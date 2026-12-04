const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const seedFiles = ['scripts/seed_editor_qa.js', 'scripts/seed_wiki_qa.js'];
const documentation = /\.(?:md|markdown|mdc|mdx|txt|rst|adoc|html)$|(?:^|\/)(?:\.cursorrules|(?:README|LICENSE))$/i;

function seedDefault(source, sourcePath) {
  const match = source.match(/^const PASSWORD = process\.env\.[A-Z_]+ \|\| (['"])([^'"\r\n]+)\1;$/m);
  if (!match || match[2].includes('\\')) throw new Error(`Cannot read the QA seed password default in ${sourcePath}`);
  return match[2];
}

function violations(files, read) {
  const defaults = seedFiles.map(file => seedDefault(read(file), file));
  return files.filter(file => {
    if (!documentation.test(file)) return false;
    const text = read(file);
    return defaults.some(value => text?.includes(value));
  });
}

if (require.main === module) {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root }).toString().split('\0').filter(Boolean);
  const read = file => {
    try { return fs.readFileSync(path.join(root, file), 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return '';
    }
  };
  const matched = violations(files, read);
  if (matched.length) {
    console.error(`QA seed password appears in documentation:\n${matched.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('No QA seed passwords found in tracked documentation.');
  }
}

module.exports = { violations };

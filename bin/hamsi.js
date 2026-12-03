#!/usr/bin/env node
// Hamsi needs Node 22.13+. It reads an older Hamsi's SQLite data once (node:sqlite)
// when it moves to PostgreSQL: hide that module's one-time "experimental" notice.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Hamsi needs Node.js 22.13 or newer (found ${process.versions.node}).`);
  process.exit(1);
}
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  const type = typeof args[0] === 'string' ? args[0] : args[0]?.type;
  const message = typeof warning === 'string' ? warning : warning?.message;
  if (type === 'ExperimentalWarning' && /sqlite/i.test(String(message))) return;
  return emitWarning.call(process, warning, ...args);
};

const { main } = await import('../src/cli.js');
await main(process.argv.slice(2));

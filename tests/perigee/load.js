'use strict';
// Loads Perigee's scripts into one context, as the page does, for tests run with node.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

module.exports = function load(files) {
  const dir = path.join(__dirname, '../../perigee/js');
  const ctx = vm.createContext({ console, Math, JSON, Date });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });
  return (expr) => vm.runInContext(expr, ctx);
};

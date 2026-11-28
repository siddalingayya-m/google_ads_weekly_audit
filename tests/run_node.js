#!/usr/bin/env node
/*
 * Runs every test with Node (used by the GitHub job). On a Mac: ruby scripts/build.rb test.
 * The test files were written for a plain JavaScript engine, so give them its two helpers: print and readFile.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
process.chdir(ROOT);

const SUITES = [
  ['src/settings.js', 'src/core.js', 'src/layout.js', 'src/alerts.js', 'tests/tests.js'],
  ['src/settings.js', 'src/core.js', 'src/layout.js', 'src/alerts.js', 'apps-script/SheetWriter.js', 'apps-script/Demo.js',
    'tests/fake_sheets.js', 'tests/sheet_writer_test.js'],
  ['src/settings.js', 'src/core.js', 'src/layout.js', 'src/alerts.js', 'apps-script/SheetWriter.js', 'google-ads-script/main.js',
    'tests/fake_sheets.js', 'tests/ads_script_test.js']
];

let ok = true;
SUITES.forEach((files) => {
  const out = [];
  const ctx = vm.createContext({ print: (...a) => out.push(a.join(' ')), readFile: (f) => fs.readFileSync(f, 'utf8') });
  try {
    files.forEach((f) => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }));
  } catch (err) {
    out.push('Exception: ' + (err && err.stack || err));
  }
  console.log(out.join('\n'));
  if (out.some((l) => /FAIL|Exception/.test(l))) ok = false;
});
console.log(ok ? 'ALL TESTS PASS' : 'SOME TESTS FAILED');
process.exit(ok ? 0 : 1);

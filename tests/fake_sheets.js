/*
 * Shared test fakes: a small Google Sheet, chat webhook, properties and logger.
 * Loaded before sheet_writer_test.js and ads_script_test.js.
 */
/* ---------- fake Sheets ---------- */
var calls = [];
function FakeRange(sheet, r, c, nr, nc) { this.sheet = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
['setBackgrounds', 'setFontColors', 'setFontWeights', 'setFontSizes', 'setFontStyles', 'setHorizontalAlignments',
  'setWraps', 'setVerticalAlignment', 'setFontFamily', 'breakApart'].forEach(function (m) {
  FakeRange.prototype[m] = function (x) { calls.push([this.sheet.name, m, this.nr, this.nc]); if (m === 'setBackgrounds') this.sheet.bgs = x; return this; };
});
FakeRange.prototype.setValues = function (v) {
  calls.push([this.sheet.name, 'setValues', v.length, v[0].length]);
  ok(v.length === this.nr && v.every(function (r) { return r.length === this.nc; }, this), this.sheet.name + ': values match the range size');
  this.sheet.values = v; return this;
};
FakeRange.prototype.setNumberFormats = function (f) { calls.push([this.sheet.name, 'setNumberFormats']); this.sheet.formats = f; return this; };
FakeRange.prototype.merge = function () { this.sheet.merges.push([this.r, this.c, this.nr, this.nc]); return this; };
FakeRange.prototype.createFilter = function () { this.sheet.filter = [this.r, this.nr]; return this; };
FakeRange.prototype.getValues = function () { return (this.sheet.raw || this.sheet.values).map(function (r) { return r.slice(); }); };   // a fresh copy, like Sheets

function FakeSheet(name, raw) {
  this.name = name; this.raw = raw || null; this.merges = []; this.filter = null; this.widths = {}; this.heights = {};
  this.maxR = 1000; this.maxC = 26; this.frozenR = 0; this.frozenC = 0;
}
FakeSheet.prototype.getRange = function (r, c, nr, nc) { return new FakeRange(this, r, c, nr || 1, nc || 1); };
FakeSheet.prototype.getDataRange = function () { var g = this.raw || this.values; return new FakeRange(this, 1, 1, g.length, g[0].length); };
FakeSheet.prototype.getFilter = function () { var s = this; return s.filter ? { remove: function () { s.filter = null; } } : null; };
FakeSheet.prototype.setFrozenRows = function (n) { this.frozenR = n; };
FakeSheet.prototype.setFrozenColumns = function (n) {
  // like Sheets: a frozen line may not cut through a merged cell
  this.merges.forEach(function (m) { if (n && m[1] <= n && m[1] + m[3] - 1 > n) throw new Error("cannot freeze through a merge"); });
  this.frozenC = n;
};
FakeSheet.prototype.clear = function () { calls.push([this.name, 'clear']); };
FakeSheet.prototype.clearConditionalFormatRules = function () { calls.push([this.name, 'clearRules']); };
FakeSheet.prototype.getMaxRows = function () { return this.maxR; };
FakeSheet.prototype.getMaxColumns = function () { return this.maxC; };
FakeSheet.prototype.insertColumnsAfter = function (a, n) { this.maxC += n; };
FakeSheet.prototype.deleteColumns = function (a, n) { this.maxC -= n; };
FakeSheet.prototype.insertRowsAfter = function (a, n) { this.maxR += n; };
FakeSheet.prototype.setColumnWidth = function (j, px) { this.widths[j] = px; };
FakeSheet.prototype.setRowHeight = function (i, px) { this.heights[i] = px; };
FakeSheet.prototype.setHiddenGridlines = function () {};
FakeSheet.prototype.setTabColor = function (c) { this.tab = c; };

function FakeBook(sheets) {
  this.sheets = sheets; this.active = null;
}
FakeBook.prototype.getSheetByName = function (n) { return this.sheets.filter(function (s) { return s.name === n; })[0] || null; };
FakeBook.prototype.insertSheet = function (n) { var s = new FakeSheet(n); this.sheets.push(s); calls.push([n, 'insertSheet']); return s; };
FakeBook.prototype.getSpreadsheetTimeZone = function () { return 'Asia/Kolkata'; };
FakeBook.prototype.getSheets = function () { return this.sheets.slice(); };
FakeBook.prototype.setActiveSheet = function (s) { this.active = s; };

var book;
var fakeNow = { day: '2026-10-19', stamp: '27 Nov 2026, 10:00' };
var SpreadsheetApp = {
  getActiveSpreadsheet: function () { return book; },
  openByUrl: function (u) { if (!/^https:\/\/docs\.google\.com\//.test(u)) throw new Error('bad url'); return book; }
};
var Utilities = {
  formatDate: function (d, tz, f) { return f === 'yyyy-MM-dd' ? fakeNow.day : fakeNow.stamp; },
  sleep: function () {}
};
var logged = [];
var Logger = { log: function (s) { logged.push(String(s)); } };

/* Chat webhook: records every post; set webhookCodes to make posts fail (e.g. [500, 500]). */
var posts = [], webhookCodes = [];
var UrlFetchApp = {
  fetch: function (url, opts) {
    posts.push({ url: url, body: JSON.parse(opts.payload) });
    var code = webhookCodes.length ? webhookCodes.shift() : 204;
    return { getResponseCode: function () { return code; } };
  }
};
var userProps = {};
var PropertiesService = {
  getUserProperties: function () {
    return {
      getProperty: function (k) { return userProps.hasOwnProperty(k) ? userProps[k] : null; },
      setProperty: function (k, v) { userProps[k] = v; },
      deleteProperty: function (k) { delete userProps[k]; }
    };
  }
};

/* Turn a CSV into the 2-D array Sheets would hand back (numbers as numbers). */
function grid(file) {
  var rows = AuditCore.parseCsv(readFile('data/' + file + '.csv'));
  var head = Object.keys(rows[0]);
  return [head].concat(rows.map(function (r) {
    return head.map(function (h) { var v = r[h]; return v !== '' && !isNaN(v) && !/^0\d/.test(v) ? Number(v) : v; });
  }));
}

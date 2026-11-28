/*
 * Browser preview: draws the same tab models the Google Sheet gets, in a sheet-like grid.
 * Data comes from window.AUDIT_DATA (bundled by scripts/build.rb).
 */
(function () {
  'use strict';
  var C = AuditCore, L = AuditLayout;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* Same look as the Sheets number formats in apps-script/Sheet.js */
  function show(v, f) {
    if (v === null || v === undefined) return '–';
    if (v === '') return '';
    switch (f) {
      case 'inr': return C.inr(v);
      case 'int': return C.count(v);
      case 'pct': return (v * 100).toFixed(1) + '%';
      case 'dec': var p = Math.abs(v).toFixed(1).split('.'); return (v < 0 ? '-' : '') + C.groupLakh(+p[0]) + '.' + p[1];
      case 'chg': return arrow(v) + Math.abs(v * 100).toFixed(1) + '%';
      case 'pts': return arrow(v) + Math.abs(v).toFixed(1) + ' pts';
      default: return String(v);
    }
  }
  function arrow(v) { return v > 0 ? '▲ ' : v < 0 ? '▼ ' : '● '; }
  function colName(j) { var s = ''; j++; while (j) { var m = (j - 1) % 26; s = String.fromCharCode(65 + m) + s; j = (j - m - 1) / 26; } return s; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function render(tab, S, K) {
    var nC = tab.widths.length, covered = {}, spans = {};
    tab.merges.forEach(function (m) {
      spans[m.row + ':' + m.col] = m;
      for (var i = 0; i < m.rows; i++) for (var j = 0; j < m.cols; j++) if (i || j) covered[(m.row + i) + ':' + (m.col + j)] = true;
    });
    var RN = 42, left = [RN], acc = RN;
    tab.widths.forEach(function (w) { acc += w; left.push(acc); });
    var tops = [22], h = 22;
    tab.rows.forEach(function (r, i) { h += tab.heights[i] || 22; tops.push(h); });

    var out = '<table class="grid' + (tab.gridlines ? '' : ' nolines') + '" style="width:' + acc + 'px"><colgroup><col style="width:' + RN + 'px">' +
      tab.widths.map(function (w) { return '<col style="width:' + w + 'px">'; }).join('') + '</colgroup>';
    out += '<thead><tr><th class="rn"></th>' + tab.widths.map(function (w, j) {
      var fz = tab.freezeCols && j < tab.freezeCols ? ' class="fzc" style="left:' + left[j] + 'px"' : '';
      return '<th' + fz + '>' + colName(j) + '</th>';
    }).join('') + '</tr></thead><tbody>';

    tab.rows.forEach(function (row, i) {
      var fz = tab.freezeRows && i < tab.freezeRows;
      out += '<tr class="' + (fz ? 'fz' : '') + (tab.freezeRows && i === tab.freezeRows - 1 ? ' fzlast' : '') +
        '" style="height:' + (tab.heights[i] || 22) + 'px"><th class="rn"' + (fz ? ' style="top:' + tops[i] + 'px"' : '') + '>' + (i + 1) + '</th>';
      for (var j = 0; j < nC; j++) {
        if (covered[i + ':' + j]) continue;
        var c = row[j] || { v: '', f: 'text', s: 'cell' }, st = S[c.s] || S.cell, m = spans[i + ':' + j];
        var missing = c.v === null || c.v === undefined;
        var css = ['background:' + (c.bg || st.bg || '#fff'), 'color:' + (st.color || K.ink),
          'font-size:' + Math.round((st.size || 10) * 1.333) + 'px',
          'text-align:' + (missing ? 'center' : st.align || (c.f === 'text' ? 'left' : 'right')),
          'white-space:' + (st.wrap ? 'normal' : 'nowrap')];
        if (st.bold) css.push('font-weight:700');
        if (st.italic) css.push('font-style:italic');
        var cls = [];
        if (fz) css.push('top:' + tops[i] + 'px');
        if (tab.freezeCols && j < tab.freezeCols) { cls.push('fzc'); css.push('left:' + left[j] + 'px'); }
        if (tab.filterRow === i) cls.push('filt');
        out += '<td' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') +
          (m ? ' colspan="' + m.cols + '"' + (m.rows > 1 ? ' rowspan="' + m.rows + '"' : '') : '') +
          ' style="' + css.join(';') + '">' + esc(show(c.v, c.f)) + '</td>';
      }
      out += '</tr>';
    });
    return out + '</tbody></table>';
  }

  var d = window.AUDIT_DATA, P = C.parseCsv;
  var data = {
    campaignDays: P(d.campaignDays), adGroupDays: P(d.adGroupDays), keywords: P(d.keywords),
    ads: P(d.ads), campaigns: P(d.campaigns), codes: P(d.codes)
  };
  var settings = JSON.parse(JSON.stringify(AuditSettings));
  var built = null, current = 0, log = [];   // log = this session's runs, newest first (the sheet keeps its own)
  var weekSel = document.getElementById('week'), msg = document.getElementById('msg');

  function nowText() {
    var n = new Date();
    return n.getDate() + ' ' + MONTHS[n.getMonth()] + ' ' + n.getFullYear() + ', ' +
      ('0' + n.getHours()).slice(-2) + ':' + ('0' + n.getMinutes()).slice(-2);
  }

  function run(week) {
    var t0 = Date.now();
    try {
      var input = C.fromCsvData(data, week);
      if (!weekSel.options.length) {
        weekSel.innerHTML = input.weeks.map(function (w, i) {
          return '<option value="' + w + '">' + C.niceRange(w, C.addDays(w, 6)) + (i === 0 ? ' (last full week)' : '') + '</option>';
        }).join('');
      }
      var result = C.audit(input, settings), at = nowText();
      log.unshift(L.logEntry(result, at));
      built = L.build(result, settings, at, log);
      chatText = AuditAlerts.summary(result, settings);
      msg.className = ''; msg.textContent = result.findings.length + ' findings · audit took ' + (Date.now() - t0) + ' ms';
    } catch (e) {
      // Same as the sheet: a failed run only adds a Run Log row; the other tabs keep their last good version.
      log.unshift(L.failedEntry(nowText(), week, e));
      if (built) built.tabs[built.tabs.length - 1] = L.runLogTab(log, settings);
      msg.className = 'err'; msg.textContent = 'Audit failed: ' + e.message;
    }
    draw();
  }

  function draw() {
    if (!built) return;
    document.getElementById('tabs').innerHTML = L.TAB_NAMES.map(function (name, i) {
      var ready = i < built.tabs.length;
      return '<button class="tab' + (i === current ? ' on' : '') + '"' + (ready ? '' : ' disabled title="Comes in the next build step"') +
        ' data-i="' + i + '">' + esc(name) + '</button>';
    }).join('');
    var sheet = document.getElementById('sheet');
    sheet.innerHTML = render(built.tabs[Math.min(current, built.tabs.length - 1)], built.styles, settings.colors);
    sheet.scrollTop = 0; sheet.scrollLeft = 0;
  }

  document.getElementById('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    current = Number(b.dataset.i); draw();
  });
  weekSel.addEventListener('change', function () { run(weekSel.value); drawChat(); });

  /* 💬 The weekly chat post for the week on screen, drawn roughly the way Discord shows it. */
  var chatText = '', chat = document.getElementById('chat'), chatBtn = document.getElementById('chatBtn');
  function drawChat() {
    if (chat.hidden) return;
    var body = esc(chatText).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    chat.innerHTML = '<div class="who">Weekly Audit bot<small>Today at 09:00</small></div>' + body +
      '<div class="note">This is the message posted to Discord (or Slack) after each run. It changes with the week you pick.</div>';
  }
  chatBtn.addEventListener('click', function () {
    chat.hidden = !chat.hidden;
    chatBtn.setAttribute('aria-pressed', String(!chat.hidden));
    drawChat();
  });
  run('auto');
})();

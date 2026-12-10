// embedded in data.js, and checks the recomputed board against board.json.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.body.innerHTML = '<p style="padding:40px">No radar data.</p>'; return; }

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e10 ? 0 : 2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function money2(n) {
    var sign = n < 0 ? '-' : '';
    var a = Math.abs(n);
    if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return sign + '$' + (a / 1e3).toFixed(2) + 'K';
    return sign + '$' + a.toFixed(2);
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(1) + '%';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' y';
    return days + ' d';
  }
  function pill(v) {
    if (v === 'Farm') return '<span class="pill good">Farm</span>';
    if (v === 'Marginal') return '<span class="pill mid">Marginal</span>';
    return '<span class="pill low">Skip</span>';
  }
  function median(v) {
    if (!v.length) return 0;
    var s = v.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  var V = R.validation, L = R.ledger, C = R.curve;
  $('asOf').textContent = R.as_of;
  $('modelVer').textContent = R.model_version;
  $('srcLine').textContent = R.source;

  // The record behind the odds: dated peers by years listed, computed from the
  // snapshot figures on this page — the same buckets the odds model uses.
  function bucketStats() {
    var bk = { '0-1': [0, 0], '1-2': [0, 0], '2-3': [0, 0], '3+': [0, 0] };
    R.protocols.forEach(function (p) {
      if (!p.listed_at) return;
      var a = (Date.parse(R.as_of + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000 / 365;
      var b = a < 1 ? '0-1' : a < 2 ? '1-2' : a < 3 ? '2-3' : '3+';
      bk[b][1]++;
      if (!(p.mcap_usd === null && p.gecko_id === null && p.symbol === null)) bk[b][0]++;
    });
    return bk;
  }
  function bucketLine(bk) {
    return ['0-1', '1-2', '2-3', '3+'].map(function (b) {
      return Math.round(bk[b][0] / Math.max(1, bk[b][1]) * 100) + '%';
    });
  }

  $('statCards').innerHTML =
    '<div class="stat"><dt>Out-of-sample miss</dt><dd>&times;' + V.curve_median_miss + ' / &times;' + V.curve_wf_miss + '<small>leave-one-out / walk-forward, on ' + V.heldout_peers + ' priced comps. Flat 0.25&times; TVL: &times;' + V.flat_median_miss + ' / &times;' + V.flat_wf_miss + '</small></dd></div>' +
    '<div class="stat"><dt>Is the printed range honest?</dt><dd>' + Math.round(V.range_loo_p50 * 100) + '% / ' + Math.round(V.range_wf_p50 * 100) + '%<small>P25–P75 bands (stated 50%), leave-one-out / walk-forward. P10–P90: ' + Math.round(V.range_loo_p80 * 100) + '% / ' + Math.round(V.range_wf_p80 * 100) + '% (stated 80%)</small></dd></div>' +
    '<div class="stat"><dt>Token odds · Brier</dt><dd>' + V.odds_brier + ' / ' + V.odds_wf_brier + '<small>ten-fold / walk-forward. AUC ' + V.odds_auc + ' / ' + V.odds_wf_auc + '. Base rate: ' + V.odds_base_brier + ' / ' + V.odds_base_wf_brier + '</small></dd></div>' +
    '<div class="stat"><dt>Terms survived</dt><dd>' + V.value_kept + ' of ' + V.value_tried + ' · ' + V.odds_kept + ' of ' + V.odds_tried + '<small>value · odds. Each kept only if it won on both held-out tests; placebos rejected.</small></dd></div>' +
    '<div class="stat"><dt>Worth farming</dt><dd>' + R.farm_counts.farm + ' of ' + R.board_size + '<small>clears the T-bill carry and $40 an hour at a $' + R.farm_ticket_usd.toLocaleString() + ' ticket, ' + R.farm_weeks + ' weeks, ' + (R.farm_drop_share * 100) + '% drop. ' + R.farm_counts.marginal + ' marginal, ' + R.farm_counts.skip + ' skip.</small></dd></div>' +
    '<div class="stat"><dt>Watchlist covered</dt><dd>' + L.ranked_watchlist + ' / ' + R.watchlist_size + '<small>plus ' + L.ranked_early + ' early finds below the $' + (R.floor_usd / 1e6) + 'M floor and ' + L.ranked_off_list + ' off-list above it.</small></dd></div>';
  $('formula').innerHTML =
    '<b>Implied value = TVL &times; fitted multiple &times; token odds.</b> ' +
    'The fitted multiple is &times;' + (Math.pow(10, C.intercept + C.slope * 8 - 8)).toFixed(3) +
    ' at $100M TVL, falling with size (slope ' + C.slope + '), and ' +
    (C.chain_coef < 0 ? 'thinner by ' : 'thicker by ') + Math.abs(C.chain_coef).toFixed(2) +
    ' dex per log chain. The odds are the peers&rsquo; record — of protocols that looked like this one, ' +
    'the share that already record a token — fitted on all ' + L.protocols_total +
    ' protocols and tested held-out twice. Years listed carry the odds: of the dated peers, ' +
    (function () { var bk = bucketStats(), r = bucketLine(bk); return r[0] + ' of those listed under a year record a token, ' + r[1] + ' at one to two years, ' + r[2] + ' at two to three, ' + r[3] + ' past three'; })() +
    '. The watchlist&rsquo;s giants: ' +
    (function () { var g = R.rows.filter(function (r) { return r.on_watchlist && r.tvl_usd > 250000000; }); var top = R.rows.slice(0, 10).filter(function (r) { return r.on_watchlist && r.tvl_usd > 250000000; }).length; return g.length + ' of the 40 hold over $250M TVL with no token, and ' + top + ' of them sit in the top 10 by expected value'; })() +
    '. Every coefficient is fitted on this snapshot and tested held-out; ' +
    'nothing is a hardcoded name list.';

  var groups = [
    ['Ranked · watchlist', L.ranked_watchlist, '#f5a524'],
    ['Ranked · early', L.ranked_early, '#e07b39'],
    ['Ranked · off-list', L.ranked_off_list, '#c2571f'],
    ['Token trades · priced comp', L.priced_comps, '#38bdf8'],
    ['Token recorded · no usable comp', L.recorded_no_comp, '#5b7a99'],
    ['Out · versioned', L.excluded_versioned, '#7c5cd6'],
    ['Out · wrapped / staked / exchange', L.excluded_wrapped_or_staked, '#4a5568'],
    ['Out · bridge / CEX / liquid staking', L.excluded_bridge_or_cex, '#2d3748'],
  ];
  $('acctBar').innerHTML = groups.map(function (g) {
    return '<span style="width:' + (g[1] / L.protocols_total * 100).toFixed(2) + '%;background:' + g[2] + '" title="' + esc(g[0]) + ': ' + g[1] + '"></span>';
  }).join('');
  $('acctLegend').innerHTML = groups.map(function (g) {
    return '<span><i class="sw" style="background:' + g[2] + '"></i>' + esc(g[0]) + ' <b>' + g[1] + '</b></span>';
  }).join('');
  $('acctNote').textContent = L.protocols_total + ' protocols = ' + L.ranked + ' ranked + ' + L.priced_comps + ' priced comps + ' + L.recorded_no_comp + ' token recorded, no usable comp + ' + (L.excluded_versioned + L.excluded_wrapped_or_staked + L.excluded_bridge_or_cex + L.excluded_other) + ' set aside';
  $('neverRanked').innerHTML = '<b>Never ranked: ' + (L.excluded_versioned + L.excluded_wrapped_or_staked + L.excluded_bridge_or_cex + L.excluded_other) + ' set aside.</b> ' +
    L.excluded_bridge_or_cex + ' are bridges, canonical bridges, liquid staking or restaking, or CEX — a bridge or a staked form of a token that already trades is not a pre-token protocol. ' +
    L.excluded_versioned + ' are versioned releases and ' + L.excluded_wrapped_or_staked + ' are wrapped, staked or exchange-named. Every one is priced at $0 here: set aside, not silently dropped.';
  $('offListNote').innerHTML = '<b>Ranked but not on the watchlist: ' + L.ranked_off_list + ' protocols above the $' + (R.floor_usd / 1e6) + 'M floor.</b> ' +
    'The watchlist names no parent protocol, and the snapshot carries no parent field, so a protocol DefiLlama ties to a parent can pass the watchlist rule here. They are ranked on the same curve and odds as everything else, and labelled off-list so a reader can see the seam.';

  function ladderTable(rows, aHead, bHead) {
    var h = '<table><thead><tr><th>Term, added in order</th><th>' + aHead + '</th><th>' + bHead + '</th><th></th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var cls = r.kept ? 'kept' : (r.label.indexOf('Placebo') === 0 ? 'rejected' : 'dropped');
      var mark = r.kept ? 'kept' : (r.label.indexOf('Placebo') === 0 ? 'rejected' : 'not kept');
      h += '<tr><td>' + esc(r.label) + '</td><td class="num">' + r.test_a + '</td><td class="num">' + r.test_b + '</td><td class="' + cls + '">' + mark + '</td></tr>';
    });
    return h + '</tbody></table>';
  }
  $('valueLadder').innerHTML = ladderTable(V.value_ladder, 'Leave-one-out', 'Walk-forward');
  $('valueNote').textContent = 'Held-out median miss on the ' + V.heldout_peers + ' priced comps. The walk-forward fits on the older tokens and prices the newer ones. The placebo (another protocol\u2019s growth) improves the leave-one-out miss and fails the walk-forward: one test would have kept it, two do not.';
  $('oddsLadder').innerHTML = ladderTable(V.odds_ladder, 'Ten-fold', 'Walk-forward');
  (function () {
    var rows = V.odds_ladder, bi = -1;
    rows.forEach(function (r, i) { if (r.label === '+ brandRate') bi = i; });
    var lift = bi > 0 ? ' The brand term — the share of a protocol\u2019s same-brand products that already record a token — is the single biggest lift, from ' + rows[bi - 1].test_a + ' to ' + rows[bi].test_a + ' ten-fold.' : '';
    $('oddsNote').textContent = 'Brier score on the peers\u2019 record (lower is better).' + lift + ' Size (log TVL) is tried first and kept; age is carried by the years-listed buckets, floored at one year. The raw category rate is not a candidate: it is confounded by category age, so it cannot stand in for the odds — see the record behind the odds below.';
  })();
  (function () {
    var bk = bucketStats();
    var rows = ['0-1', '1-2', '2-3', '3+'].map(function (b) {
      return '<tr><td>' + (b === '0-1' ? 'Under a year' : b === '1-2' ? '1–2 years' : b === '2-3' ? '2–3 years' : 'Over 3 years') + '</td><td class="num">' + bk[b][1] + '</td><td class="num">' + Math.round(bk[b][0] / Math.max(1, bk[b][1]) * 100) + '%</td></tr>';
    }).join('');
    // The lowest-rate large category, computed live: the audit trail for why the
    // raw category rate is not an odds term.
    var cats = {};
    R.protocols.forEach(function (p) {
      var c = p.category || 'Uncategorised';
      var s = cats[c] || (cats[c] = { n: 0, t: 0, ages: [] });
      s.n++;
      if (!(p.mcap_usd === null && p.gecko_id === null && p.symbol === null)) s.t++;
      if (p.listed_at) s.ages.push((Date.parse(R.as_of + 'T00:00:00Z') - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000 / 365);
    });
    var worst = null;
    Object.keys(cats).forEach(function (c) {
      var s = cats[c];
      if (s.n < 10) return;
      var rate = s.t / s.n;
      if (!worst || rate < worst.rate) worst = { cat: c, rate: rate, n: s.n, t: s.t, ages: s.ages };
    });
    var catNote = '';
    if (worst) {
      worst.ages.sort(function (a, b) { return a - b; });
      var med = worst.ages[Math.floor(worst.ages.length / 2)];
      var bb = med < 1 ? '0-1' : med < 2 ? '1-2' : med < 3 ? '2-3' : '3+';
      catNote = ' ' + worst.cat + ' records a token ' + Math.round(worst.rate * 100) + '% of the time (' + worst.t + ' of ' + worst.n + ') — but the category is young: its median listing is ' + med.toFixed(1) + ' years, when ' + Math.round(bk[bb][0] / Math.max(1, bk[bb][1]) * 100) + '% of any category\u2019s peers record one. The raw category rate would punish the category for its youth, so the odds use the years-listed buckets above instead of the raw category rate.';
    }
    var col = document.querySelectorAll('.evidence > div')[1];
    if (col) {
      var h = document.createElement('h3');
      h.textContent = 'The record behind the odds';
      h.style.marginTop = '14px';
      var t = document.createElement('div');
      t.innerHTML = '<table><thead><tr><th>Years listed</th><th>Peers</th><th>Record a token</th></tr></thead><tbody>' + rows + '</tbody></table>';
      var p = document.createElement('p');
      p.className = 'fine';
      p.textContent = 'Dated peers only, from the snapshot on this page. The odds are this record, read through size, age and brand — not a forecast of an issuance date.' + catNote;
      col.appendChild(h);
      col.appendChild(t);
      col.appendChild(p);
    }
  })();
  $('rangePanel').innerHTML = '<table><thead><tr><th>Band (stated)</th><th>Leave-one-out</th><th>Walk-forward</th></tr></thead><tbody>' +
    '<tr><td>P25–P75 (50%)</td><td class="num">' + Math.round(V.range_loo_p50 * 100) + '%</td><td class="num">' + Math.round(V.range_wf_p50 * 100) + '%</td></tr>' +
    '<tr><td>P10–P90 (80%)</td><td class="num">' + Math.round(V.range_loo_p80 * 100) + '%</td><td class="num">' + Math.round(V.range_wf_p80 * 100) + '%</td></tr>' +
    '</tbody></table>';
  $('rangeNote').textContent = 'Share of real market caps inside the printed band. The bands are predictive: each bootstrap refit plus one residual drawn from that refit\u2019s own peers. The walk-forward P10–P90 runs a little under its 80% — the newest tokens run wider, and three of the fifteen newest priced peers sit more than 10\u00d7 off the curve.';

  $('top4').innerHTML = R.rows.slice(0, 4).map(function (r) {
    return '<div class="t4" data-slug="' + esc(r.slug) + '"><div class="rk">#' + r.rank + ' BY EXPECTED VALUE</div>' +
      '<div class="nm">' + esc(r.name) + '</div><div class="vl">' + money(r.implied_value_usd) + '</div>' +
      '<div class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + money(r.tvl_usd) + ' TVL · ' + money(r.fitted_value_usd) + ' if it launches · odds ' + r.token_odds.toFixed(2) + '</div>' +
      '<div class="sub">' + pill(r.verdict) + ' ' + money2(r.farm_net_usd) + ' net · ' + money2(r.farm_net_per_hour) + '/h</div></div>';
  }).join('');

  $('curveNote').textContent =
    'log10(market cap) = ' + C.intercept + ' + ' + C.slope + ' × log10(TVL) + ' + C.chain_coef +
    ' × log10(chains+1), Huber-fitted on ' + C.n + ' priced comps. Residual spread ±' + C.resid_sd +
    ' dex — the curve is a guide, not a promise.';
  (function scatter() {
    var svg = $('scatter');
    var W = 920, H = 430, Lm = 64, Rm = 16, T = 18, B = 44;
    var x0 = Math.log10(5e6), x1 = Math.log10(1.2e11);
    var y0 = 5, y1 = 11;
    function X(v) { return Lm + (Math.log10(Math.max(5e6, v)) - x0) / (x1 - x0) * (W - Lm - Rm); }
    function Y(v) { return T + (1 - (Math.log10(Math.max(1e5, v)) - y0) / (y1 - y0)) * (H - T - B); }
    var s = '';
    function tick(v, label, isX) {
      if (isX) {
        s += '<line x1="' + X(v) + '" y1="' + T + '" x2="' + X(v) + '" y2="' + (H - B) + '" stroke="#1e2740"/>' +
          '<text x="' + X(v) + '" y="' + (H - B + 20) + '" fill="#6b7891" font-size="11" text-anchor="middle">' + label + '</text>';
      } else {
        s += '<line x1="' + Lm + '" y1="' + Y(v) + '" x2="' + (W - Rm) + '" y2="' + Y(v) + '" stroke="#1e2740"/>' +
          '<text x="' + (Lm - 8) + '" y="' + (Y(v) + 4) + '" fill="#6b7891" font-size="11" text-anchor="end">' + label + '</text>';
      }
    }
    [[5e6, '$5M'], [5e7, '$50M'], [5e8, '$500M'], [5e9, '$5B'], [5e10, '$50B']].forEach(function (t) { tick(t[0], t[1], true); });
    [[1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].forEach(function (t) { tick(t[0], t[1], false); });
    s += '<text x="' + ((W - Lm - Rm) / 2 + Lm) + '" y="' + (H - 6) + '" fill="#9aa7bd" font-size="12" text-anchor="middle">TVL (log scale)</text>';
    s += '<text x="14" y="' + ((H - T - B) / 2 + T) + '" fill="#9aa7bd" font-size="12" text-anchor="middle" transform="rotate(-90 14 ' + ((H - T - B) / 2 + T) + ')">Market cap (log scale)</text>';
    R.peers.forEach(function (p) {
      s += '<circle cx="' + X(p.tvl_usd).toFixed(1) + '" cy="' + Y(p.mcap_usd).toFixed(1) + '" r="3" fill="#38bdf8" opacity="0.65"><title>' + esc(p.slug) + '</title></circle>';
    });
    var medLogCh = median(R.peers.map(function (p) { return Math.log10(p.chains.length + 1); }));
    var pts = [];
    for (var i = 0; i <= 60; i++) {
      var tvl = Math.pow(10, x0 + (x1 - x0) * i / 60);
      var fit = Math.pow(10, C.intercept + C.slope * Math.log10(tvl) + C.chain_coef * medLogCh);
      pts.push(X(tvl).toFixed(1) + ',' + Y(fit).toFixed(1));
    }
    s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#f5a524" stroke-width="2"/>';
    R.rows.forEach(function (r) {
      s += '<circle cx="' + X(r.tvl_usd).toFixed(1) + '" cy="' + Y(Math.max(1e5, r.fitted_value_usd)).toFixed(1) + '" r="3.5" fill="#f5a524" opacity="0.9"><title>#' + r.rank + ' ' + esc(r.slug) + '</title></circle>';
    });
    R.rows.slice(0, 3).forEach(function (r, i) {
      var dy = i % 2 === 0 ? -8 : 12;
      s += '<text x="' + (X(r.tvl_usd) + 8).toFixed(1) + '" y="' + (Y(Math.max(1e5, r.fitted_value_usd)) + dy).toFixed(1) + '" fill="#e8ecf3" font-size="11">#' + r.rank + ' ' + esc(r.name) + '</text>';
    });
    svg.innerHTML = s;
  })();

  var refit = (function () {
    function ageDays(listedAt) {
      if (!listedAt) return null;
      var a = Date.parse(R.as_of + 'T00:00:00Z'), b = Date.parse(listedAt + 'T00:00:00Z');
      if (!isFinite(a) || !isFinite(b)) return null;
      return Math.max(0, Math.floor((a - b) / 86400000));
    }
    function isPre(p) { return p.mcap_usd === null && p.gecko_id === null && p.symbol === null; }
    function brandOf(p) { return p.name.split(/[\s-]/)[0].toLowerCase(); }
    function wls(X, y, w) {
      var d = X[0].length, A = [], b = [], i, j, k;
      for (j = 0; j < d; j++) { A.push(new Array(d).fill(0)); b.push(0); }
      for (i = 0; i < X.length; i++) {
        var wi = w === null ? 1 : w[i];
        for (j = 0; j < d; j++) {
          b[j] += wi * X[i][j] * y[i];
          for (k = 0; k < d; k++) A[j][k] += wi * X[i][j] * X[i][k];
        }
      }
      for (var c = 0; c < d; c++) {
        var piv = c;
        for (var r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
        var tr = A[c]; A[c] = A[piv]; A[piv] = tr;
        var tb = b[c]; b[c] = b[piv]; b[piv] = tb;
        for (r = 0; r < d; r++) {
          if (r === c) continue;
          var f = A[r][c] / A[c][c];
          for (k = 0; k < d; k++) A[r][k] -= f * A[c][k];
          b[r] -= f * b[c];
        }
      }
      return b.map(function (v, i2) { return v / A[i2][i2]; });
    }
    var EXC = { CEX: 1, Bridge: 1, 'Canonical Bridge': 1, 'Liquid Staking': 1, 'Liquid Restaking': 1, 'Restaked BTC': 1 };
    var comps = R.protocols.filter(function (p) {
      return p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && !EXC[p.category || ''];
    });
    // Curve design: [1, log10 TVL, ...terms]. Terms come from the handed-in model.
    var terms = R.curve.terms;
    function design(p, catAdj, medLnAge) {
      var row = [1, Math.log10(Math.max(1, p.tvl_usd))];
      terms.forEach(function (t) {
        if (t === 'cat') row.push(catAdj[p.category || 'null'] || 0);
        else if (t === 'growth') row.push(p.change_7d === null ? 0 : Math.min(30, Math.max(-30, p.change_7d)) / 100);
        else if (t === 'lnAge') { var a = ageDays(p.listed_at); row.push(a === null ? medLnAge : Math.log1p(a / 365)); }
        else if (t === 'logCh') row.push(Math.log10(p.chains.length + 1));
        else if (t === 'bend') row.push(Math.log10(Math.max(1, p.tvl_usd)) * Math.log10(Math.max(1, p.tvl_usd)));
        else row.push(0);
      });
      return row;
    }
    var xs = comps.map(function (p) { return [1, Math.log10(p.tvl_usd)]; });
    var ys = comps.map(function (p) { return Math.log10(p.mcap_usd); });
    var beta = wls(xs, ys, null), w = null;
    for (var round = 0; round < 3; round++) {
      var res = xs.map(function (row, i) { return ys[i] - row.reduce(function (t, v, j) { return t + v * beta[j]; }, 0); });
      var mad = 1.4826 * median(res.map(function (x) { return Math.abs(x - median(res)); }));
      if (mad <= 0) break;
      var k = 1.345 * mad;
      w = res.map(function (x) { return Math.abs(x) <= k ? 1 : k / Math.abs(x); });
      beta = wls(xs, ys, w);
    }
    var catAdj = {};
    if (terms.indexOf('cat') >= 0) {
      var res2 = xs.map(function (row, i) { return ys[i] - row.reduce(function (t, v, j) { return t + v * beta[j]; }, 0); });
      var byCat = {};
      comps.forEach(function (p, i) {
        var c = p.category || 'null';
        (byCat[c] = byCat[c] || []).push(res2[i]);
      });
      Object.keys(byCat).forEach(function (c) {
        var rs = byCat[c];
        if (rs.length >= 3) catAdj[c] = median(rs) * (rs.length / (rs.length + 5));
      });
    }
    var medLnAge = median(comps.map(function (p) { return ageDays(p.listed_at); }).filter(function (a) { return a !== null; }).map(function (a) { return Math.log1p(a / 365); }));
    var fullBeta = wls(comps.map(function (p) { return design(p, catAdj, medLnAge); }), ys, w);
    function fitted(p) {
      return Math.pow(10, design(p, catAdj, medLnAge).reduce(function (t, v, j) { return t + v * fullBeta[j]; }, 0));
    }
    // Odds: context from all protocols, logistic gradient descent, same constants.
    var ctx = (function () {
      var prior = 0, cat = {}, ch = {}, br = {};
      R.protocols.forEach(function (p) {
        var has = isPre(p) ? 0 : 1; prior += has;
        var c = p.category || 'null';
        var s = cat[c] || (cat[c] = [0, 0]); s[1]++; s[0] += has;
        p.chains.forEach(function (cn) {
          var t = ch[cn] || (ch[cn] = [0, 0]); t[1]++; t[0] += has;
        });
        var k2 = brandOf(p);
        var u = br[k2] || (br[k2] = [0, 0]); u[1]++; u[0] += has;
      });
      prior /= Math.max(1, R.protocols.length);
      function shr(s) { return s ? (s[0] + 5 * prior) / (s[1] + 5) : prior; }
      function bucket(a) { var y = a / 365; return y < 1 ? '0-1' : y < 2 ? '1-2' : y < 3 ? '2-3' : '3+'; }
      var catR = {}, chR = {}, brR = {}, brN = {}, bkR = {};
      var bk = {};
      R.protocols.forEach(function (p) {
        var a = ageDays(p.listed_at);
        if (a === null) return;
        var b = bucket(a);
        var v = bk[b] || (bk[b] = [0, 0]); v[1]++; v[0] += isPre(p) ? 0 : 1;
      });
      Object.keys(bk).forEach(function (b) { bkR[b] = shr(bk[b]); });
      Object.keys(cat).forEach(function (c) { catR[c] = shr(cat[c]); });
      Object.keys(ch).forEach(function (c) { chR[c] = shr(ch[c]); });
      Object.keys(br).forEach(function (k2) {
        brN[k2] = br[k2][1];
        brR[k2] = br[k2][1] <= 1 ? prior : (br[k2][0] + 2 * prior) / (br[k2][1] + 2);
      });
      return { prior: prior, catR: catR, chR: chR, brR: brR, brN: brN, bkR: bkR };
    })();
    var ages = R.protocols.map(function (p) { return ageDays(p.listed_at); }).filter(function (a) { return a !== null; }).map(function (a) { return a / 365; }).sort(function (a, b) { return a - b; });
    var medAge = ages.length ? ages[Math.floor(ages.length / 2)] : 1;
    var oTerms = R.odds.terms;
    function oFeats(p) {
      var a = ageDays(p.listed_at);
      var ageY = a === null ? medAge : a / 365;
      var lnA = Math.log1p(Math.max(ageY, 1));
      var lnT = Math.log10(Math.max(1, p.tvl_usd));
      var g = p.change_7d === null ? 0 : Math.min(30, Math.max(-30, p.change_7d)) / 100;
      var lCh = Math.log10(p.chains.length + 1);
      var chR = p.chains.length === 0 ? ctx.prior : p.chains.reduce(function (t, c) { return t + (ctx.chR[c] || ctx.prior); }, 0) / p.chains.length;
      var bk = ageY < 1 ? '0-1' : ageY < 2 ? '1-2' : ageY < 3 ? '2-3' : '3+';
      var all = {
        lnAge: lnA, ageBucket: ctx.bkR[bk] || ctx.prior, catRate: ctx.catR[p.category || 'null'] || ctx.prior, growth: g,
        logChains: lCh, chainRate: chR, brandRate: ctx.brR[brandOf(p)] || ctx.prior,
        namedChain: p.chains.some(function (c) { return p.name.toLowerCase().indexOf(c.toLowerCase()) >= 0; }) ? 1 : 0,
        lnTvl: lnT, noDate: a === null ? 1 : 0, ageBend: lnA * lnA,
        mainChainRate: p.chains.length === 0 ? ctx.prior : (ctx.chR[p.chains[0]] || ctx.prior),
        brandSize: Math.log1p((ctx.brN[brandOf(p)] || 1) - 1),
        tvlPerChain: lnT - lCh, sizeAge: lnT * lnA, placebo: 0,
      };
      return oTerms.map(function (t) { return all[t]; });
    }
    function sig(z) { if (z >= 0) return 1 / (1 + Math.exp(-z)); var e = Math.exp(z); return e / (1 + e); }
    var X = R.protocols.map(oFeats);
    var Y = R.protocols.map(function (p) { return isPre(p) ? 0 : 1; });
    var n = X.length, d = X[0].length;
    var means = X[0].map(function (_, j) { return X.reduce(function (t, r) { return t + r[j]; }, 0) / n; });
    var scales = X[0].map(function (_, j) {
      var m = means[j];
      var sd = Math.sqrt(X.reduce(function (t, r) { return t + (r[j] - m) * (r[j] - m); }, 0) / n);
      return sd > 1e-9 ? sd : 1;
    });
    var Z = X.map(function (r) { return r.map(function (v, j) { return (v - means[j]) / scales[j]; }); });
    var wts = new Array(d + 1).fill(0);
    for (var step = 0; step < 1000; step++) {
      var grad = new Array(d + 1).fill(0);
      for (var i = 0; i < n; i++) {
        var z = wts[0];
        for (var j = 0; j < d; j++) z += wts[j + 1] * Z[i][j];
        var err = sig(z) - Y[i];
        grad[0] += err;
        for (j = 0; j < d; j++) grad[j + 1] += err * Z[i][j];
      }
      for (j = 0; j <= d; j++) {
        grad[j] = grad[j] / n + (j === 0 ? 0 : (1.0 * wts[j]) / n);
        wts[j] -= 0.3 * grad[j];
      }
    }
    function odds(p) {
      var f = oFeats(p);
      var z = wts[0];
      for (var j = 0; j < f.length; j++) z += wts[j + 1] * ((f[j] - means[j]) / scales[j]);
      return sig(z);
    }
    return { fitted: fitted, odds: odds };
  })();

  (function integrity() {
    var checks = [];
    var ok = true;
    function check(label, passed, detail) {
      checks.push((passed ? '✓ ' : '✗ ') + label + (detail ? ' — ' + detail : ''));
      if (!passed) ok = false;
    }
    var bySlug = {};
    R.protocols.forEach(function (p) { bySlug[p.slug] = p; });
    var mismatches = 0, worst = 0;
    R.rows.forEach(function (r) {
      var p = bySlug[r.slug];
      if (!p) { mismatches++; return; }
      var ev = Math.max(1, Math.round(refit.fitted(p) * refit.odds(p)));
      var rel = Math.abs(ev - r.implied_value_usd) / Math.max(1, r.implied_value_usd);
      if (rel > 0.005) mismatches++;
      if (rel > worst) worst = rel;
    });
    check('this table = board.json: ' + (R.rows.length - mismatches) + '/' + R.rows.length + ' rows recomputed here', mismatches === 0, mismatches === 0 ? 'worst refit gap ' + (worst * 100).toFixed(2) + '%' : mismatches + ' rows differ');
    var sorted = true;
    for (var i = 1; i < R.rows.length; i++) {
      if (R.rows[i].rank !== i + 1 || R.rows[i].implied_value_usd > R.rows[i - 1].implied_value_usd) { sorted = false; break; }
    }
    check('ranks 1–' + R.rows.length + ' in order, values never rise', sorted);
    var total = R.rows.reduce(function (t, r) { return t + r.implied_value_usd; }, 0);
    check('totals equal ' + money(total), total === R.implied_total_usd);
    var h = 2166136261;
    var s = R.rows.map(function (r) { return r.rank + ':' + r.slug + ':' + r.implied_value_usd; }).join('|');
    for (var i2 = 0; i2 < s.length; i2++) { h ^= s.charCodeAt(i2); h = Math.imul(h, 16777619); }
    var cs = (h >>> 0).toString(16).padStart(8, '0');
    check('checksum ' + cs + ' = board.json', cs === R.checksum);
    check('watchlist ' + L.ranked_watchlist + '/' + R.watchlist_size, L.ranked_watchlist === R.watchlist_size);
    var ledgerSum = L.ranked + L.priced_comps + L.recorded_no_comp + L.excluded_versioned + L.excluded_wrapped_or_staked + L.excluded_bridge_or_cex + L.excluded_other;
    check('ledger ' + ledgerSum + '/' + L.protocols_total + ' protocols', ledgerSum === L.protocols_total);
    var placeboBad = V.value_ladder.concat(V.odds_ladder).some(function (r) { return r.label.indexOf('Placebo') === 0 && r.kept; });
    check('placebos rejected', !placeboBad);
    var el = $('integrity');
    el.textContent = checks.join('  ·  ');
    if (!ok) el.classList.add('bad');
  })();

  var FEES = { Solana: 0.25, Base: 0.5, Arbitrum: 0.5, Optimism: 0.5, Polygon: 0.5, Ethereum: 3, Bitcoin: 1 };
  function cheapestFee(chains) {
    var best = Infinity;
    chains.forEach(function (c) { var f = FEES[c] === undefined ? 0.5 : FEES[c]; if (f < best) best = f; });
    return best === Infinity ? 0.5 : best;
  }
  function econ(r, ticket, drop, weeks) {
    var gross = r.implied_value_usd * drop * (ticket / Math.max(1, r.tvl_usd));
    var fees = (2 + Math.ceil(weeks / 4) + 1) * cheapestFee(r.chains);
    var carry = ticket * 0.04 * (weeks / 52);
    var net = gross - fees;
    var hours = 0.75 + 0.17 * weeks;
    var perHour = net / hours;
    var verdict = (perHour >= 40 && gross >= carry) ? 'Farm' : (net > 0 ? 'Marginal' : 'Skip');
    return { gross: gross, fees: fees, carry: carry, net: net, hours: hours, perHour: perHour, verdict: verdict };
  }
  function sb() {
    return {
      ticket: parseFloat($('sbTicket').value),
      drop: parseFloat($('sbDrop').value),
      weeks: parseFloat($('sbWeeks').value),
    };
  }
  function sbNote() {
    var s = sb();
    $('sbNote').textContent = 'A $' + s.ticket.toLocaleString() + ' ticket over ' + s.weeks + ' weeks earns (ticket / TVL) of a ' + (s.drop * 100) + '% drop. Gas is six transactions at the cheapest chain\u2019s typical fee; the T-bill carry (4% a year on the ticket) is a separate hurdle. FARM clears the carry and $40 an hour.';
  }

  var cats = {}, chains = {};
  R.rows.forEach(function (r) {
    if (r.category) cats[r.category] = true;
    r.chains.forEach(function (c) { chains[c] = true; });
  });
  Object.keys(cats).sort().forEach(function (c) { $('fCat').appendChild(new Option(c, c)); });
  Object.keys(chains).sort().forEach(function (c) { $('fChain').appendChild(new Option(c, c)); });
  var groupNames = {
    'ranked-watchlist': 'Ranked · watchlist', 'ranked-early': 'Ranked · early',
    'ranked-off-list': 'Ranked · off-list', 'priced-comp': 'Token trades · priced comp',
    'recorded-no-comp': 'Token recorded · no usable comp',
    'out-versioned': 'Out · versioned', 'out-wrapped': 'Out · wrapped / staked / exchange',
    'out-bridge': 'Out · bridge / CEX / liquid staking',
  };
  Object.keys(groupNames).forEach(function (g) { $('fGroup').appendChild(new Option(groupNames[g], g)); });

  var selected = null;
  var compareSet = [];
  var pillVerdict = '';
  var sbState = sb();

  function rowEcon(r) { return econ(r, sbState.ticket, sbState.drop, sbState.weeks); }
  function verdictPillHtml(v) { return pill(v); }

  function currentRows() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('fCat').value, ch = $('fChain').value, set = $('fSet').value;
    var sort = $('sort').value;
    var rows = R.rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (cat && r.category !== cat) return false;
      if (ch && r.chains.indexOf(ch) < 0) return false;
      if (set === 'watchlist' && r.set !== 'watchlist') return false;
      if (set === 'early' && r.set !== 'early') return false;
      if (set === 'off-list' && r.set !== 'off-list') return false;
      if (pillVerdict && rowEcon(r).verdict !== pillVerdict) return false;
      return true;
    }).map(function (r) { return { r: r, e: rowEcon(r) }; });
    var key = {
      rank: function (a, b) { return a.r.rank - b.r.rank; },
      ev: function (a, b) { return b.r.implied_value_usd - a.r.implied_value_usd; },
      net: function (a, b) { return b.e.perHour - a.e.perHour; },
      fitted: function (a, b) { return b.r.fitted_value_usd - a.r.fitted_value_usd; },
      odds: function (a, b) { return b.r.token_odds - a.r.token_odds; },
      tvl: function (a, b) { return b.r.tvl_usd - a.r.tvl_usd; },
      growth: function (a, b) { return (b.r.change_7d || 0) - (a.r.change_7d || 0); },
    }[sort];
    rows.sort(key);
    return rows;
  }

  function renderPills() {
    var counts = { Farm: 0, Marginal: 0, Skip: 0 };
    R.rows.forEach(function (r) { counts[rowEcon(r).verdict]++; });
    $('verdictPills').innerHTML =
      '<button class="pillbtn' + (pillVerdict === '' ? ' active' : '') + '" data-v="">All ' + R.board_size + '</button>' +
      '<button class="pillbtn' + (pillVerdict === 'Farm' ? ' active' : '') + '" data-v="Farm">Farm ' + counts.Farm + '</button>' +
      '<button class="pillbtn' + (pillVerdict === 'Marginal' ? ' active' : '') + '" data-v="Marginal">Marginal ' + counts.Marginal + '</button>' +
      '<button class="pillbtn' + (pillVerdict === 'Skip' ? ' active' : '') + '" data-v="Skip">Skip ' + counts.Skip + '</button>';
    $('verdictPills').querySelectorAll('.pillbtn').forEach(function (b) {
      b.addEventListener('click', function () { pillVerdict = b.dataset.v; renderPills(); renderBoard(); });
    });
  }

  function renderBoard() {
    var rows = currentRows();
    $('count').textContent = rows.length + ' of ' + R.board_size + ' ranked protocols shown' +
      (sbState.ticket !== R.farm_ticket_usd || sbState.drop !== R.farm_drop_share || sbState.weeks !== R.farm_weeks ? ' — farm sandbox active, verdicts recomputed live' : '');
    var html = '';
    rows.forEach(function (x) {
      var r = x.r, e = x.e;
      var g = r.change_7d === null ? '<span class="muted">—</span>' :
        '<span class="' + (r.change_7d >= 0 ? 'up' : 'down') + '">' + pct(r.change_7d) + '</span>';
      var badge = r.set === 'watchlist' ? '<span class="badge">Watchlist</span>' : (r.set === 'off-list' ? '<span class="badge off">Off-list</span>' : '');
      var lo = Math.max(1, r.value_p25), hi = Math.max(lo, r.value_p75);
      var span = Math.log10(Math.max(1, r.value_p90)) - Math.log10(Math.max(1, r.value_p10));
      var left = span > 0 ? ((Math.log10(lo) - Math.log10(Math.max(1, r.value_p10))) / span * 100) : 0;
      var width = span > 0 ? ((Math.log10(hi) - Math.log10(lo)) / span * 100) : 100;
      html += '<tr data-slug="' + esc(r.slug) + '"' + (selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td><input type="checkbox" class="cmp" data-slug="' + esc(r.slug) + '"' + (compareSet.indexOf(r.slug) >= 0 ? ' checked' : '') + '></td>' +
        '<td class="num">#' + r.rank + '<br><span class="muted">#' + r.rank_low + '–' + r.rank_high + '</span></td>' +
        '<td class="name"><b>' + esc(r.name) + badge + '</b><span>' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.slice(0, 1).join(', ')) + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</span></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + g + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num"><span class="oddsbar"><i style="width:' + Math.round(r.token_odds * 100) + '%"></i></span>' + r.token_odds.toFixed(2) + '</td>' +
        '<td class="num">' + money(r.fitted_value_usd) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b><span class="rangebar"><i style="left:' + left.toFixed(0) + '%;width:' + Math.max(4, width).toFixed(0) + '%"></i></span><span class="muted">' + money(r.value_p25) + '–' + money(r.value_p75) + '</span></td>' +
        '<td>' + verdictPillHtml(e.verdict) + ' ' + money2(e.net) + '<br><span class="muted">gross ' + money2(e.gross) + ' · fees ' + money2(e.fees) + '</span></td>' +
        '<td class="num">' + money2(e.perHour) + '</td></tr>';
    });
    $('board').querySelector('tbody').innerHTML = html;
  }

  function renderCompare() {
    var el = $('compare');
    if (!compareSet.length) { el.innerHTML = ''; return; }
    el.innerHTML = compareSet.map(function (slug) {
      var r = null;
      for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) { r = R.rows[i]; break; }
      if (!r) return '';
      var e = rowEcon(r);
      return '<div class="cmp"><button class="x" data-slug="' + esc(slug) + '" type="button">✕</button>' +
        '<b>#' + r.rank + ' ' + esc(r.name) + '</b><br>TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) +
        '<br>Fitted ' + money(r.fitted_value_usd) + ' · odds ' + r.token_odds.toFixed(2) +
        '<br>Implied <b>' + money(r.implied_value_usd) + '</b> · P25–P75 ' + money(r.value_p25) + '–' + money(r.value_p75) +
        '<br>Rank range #' + r.rank_low + '–' + r.rank_high +
        '<br>' + pill(e.verdict) + ' net ' + money2(e.net) + ' · ' + money2(e.perHour) + '/h · gross ' + money2(e.gross) + ' · fees ' + money2(e.fees) + ' · carry ' + money2(e.carry) + '</div>';
    }).join('');
    el.querySelectorAll('.x').forEach(function (b) {
      b.addEventListener('click', function () {
        compareSet = compareSet.filter(function (s) { return s !== b.dataset.slug; });
        renderCompare(); renderBoard();
      });
    });
  }

  function splitStep(s) {
    var i = s.indexOf(' Cost: ');
    if (i < 0) return { text: s, cost: '', time: '' };
    var head = s.slice(0, i);
    var rest = s.slice(i + 7);
    var j = rest.indexOf(' Time: ');
    if (j < 0) return { text: head, cost: rest.replace(/\.$/, ''), time: '' };
    return { text: head, cost: rest.slice(0, j).replace(/\.$/, ''), time: rest.slice(j + 7).replace(/\.$/, '') };
  }

  var TERM_NAMES = {
    lnAge: 'No-token age, ln(1+years)', catRate: 'Category token rate', growth: '7-day growth (±30%)',
    logChains: 'Chain count, ln', chainRate: 'Chain token rate', brandRate: 'Brand token rate',
    namedChain: 'Named for its own chain', lnTvl: 'Size, ln TVL', noDate: 'No listing date',
    ageBend: 'Age bend, ln²', mainChainRate: 'Main-chain token rate', brandSize: 'Brand size, ln',
    tvlPerChain: 'TVL per chain', sizeAge: 'Size × age', placebo: 'Placebo: other\u2019s growth',
  };

  function renderDetail(slug) {
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) { r = R.rows[i]; break; }
    if (!r) return;
    selected = slug;
    var e = rowEcon(r);
    $('detailTitle').textContent = '#' + r.rank + ' — ' + r.name + (r.set === 'watchlist' ? ' · on the watchlist' : r.set === 'off-list' ? ' · off-list' : ' · early find');
    var pulls = r.odds_terms.map(function (t) {
      return '<dt>' + esc(TERM_NAMES[t.term] || t.term) + '</dt><dd>' + (t.pull >= 0 ? '+' : '') + t.pull.toFixed(2) + '</dd>';
    }).join('');
    var steps = r.farm_steps.map(function (s) {
      var p = splitStep(s);
      return '<li>' + esc(p.text) + ' <b>Cost:</b> ' + esc(p.cost) + '. <b>Time:</b> ' + esc(p.time) + '.</li>';
    }).join('');
    $('detailBody').innerHTML =
      '<div class="detail-grid"><div><h3>Why it ranks #' + r.rank + '</h3>' +
      '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>7-day change</dt><dd>' + pct(r.change_7d) + '</dd>' +
      '<dt>Age (listed)</dt><dd>' + ageText(r.age_days) + '</dd>' +
      '<dt>Fitted token value</dt><dd>' + money(r.fitted_value_usd) + '</dd>' +
      '<dt>Curve</dt><dd>log10(mcap) = ' + r.model.curve_intercept + ' + ' + r.model.curve_slope + ' × log10(TVL) + ' + r.model.chain_coef + ' × log10(chains+1)</dd>' +
      '<dt>Chain adjustment</dt><dd>' + (r.model.chain_adj_dex >= 0 ? '+' : '') + r.model.chain_adj_dex.toFixed(2) + ' dex</dd>' +
      '<dt>Token odds</dt><dd>' + r.token_odds.toFixed(2) + ' (peers&rsquo; record)</dd>' +
      '<dt>Expected value</dt><dd><b>' + money(r.implied_value_usd) + '</b></dd>' +
      '<dt>Predictive band</dt><dd>' + money(r.value_p25) + '–' + money(r.value_p75) + ' (P25–P75) · ' + money(r.value_p10) + '–' + money(r.value_p90) + ' (P10–P90)</dd>' +
      '<dt>Rank range</dt><dd>#' + r.rank_low + '–' + r.rank_high + ' (10th–90th pct, curve only)</dd></dl>' +
      '<h3 style="margin-top:14px">What pushes the odds</h3><dl class="kv">' + pulls + '</dl>' +
      '<p class="muted">Each pull is that term&rsquo;s push on the log-odds, in standard deviations. The odds are the peers&rsquo; cross-sectional record — of protocols that looked like this one, that share already record a token — not a prediction of when a token arrives. This protocol records no token in the snapshot; that is not proof it has none.</p>' +
      '</div><div><h3>Farm economics — $' + sbState.ticket.toLocaleString() + ' ticket, ' + sbState.weeks + ' weeks, ' + (sbState.drop * 100) + '% drop</h3>' +
      '<dl class="kv">' +
      '<dt>Expected drop (pro-rata)</dt><dd>' + money2(e.gross) + '</dd>' +
      '<dt>Gas (priced)</dt><dd>' + money2(e.fees) + '</dd>' +
      '<dt>T-bill carry (4% a year)</dt><dd>' + money2(e.carry) + '</dd>' +
      '<dt>Net of fees</dt><dd><b>' + money2(e.net) + '</b></dd>' +
      '<dt>Hours</dt><dd>' + e.hours.toFixed(2) + '</dd>' +
      '<dt>Net per hour</dt><dd><b>' + money2(e.perHour) + '</b></dd>' +
      '<dt>Verdict</dt><dd>' + pill(e.verdict) + '</dd></dl>' +
      '<p class="muted">FARM clears the T-bill carry and $40 an hour; MARGINAL nets positive after fees; SKIP never covers its fees. Change the ticket, drop or weeks in the sandbox above the board and this panel recomputes.</p>' +
      '<h3 style="margin-top:14px">How to farm it</h3><ol class="steps">' + steps + '</ol></div></div>';
    renderBoard();
  }

  var rowBySlug = {};
  R.rows.forEach(function (r) { rowBySlug[r.slug] = r; });
  var compSlugs = {};
  R.peers.forEach(function (p) { compSlugs[p.slug] = true; });
  var ledgerRows = R.protocols.map(function (p) {
    var r = rowBySlug[p.slug];
    if (r) return { p: p, group: r.set === 'watchlist' ? 'ranked-watchlist' : r.set === 'early' ? 'ranked-early' : 'ranked-off-list', why: 'Ranked #' + r.rank + ' by expected value ' + money(r.implied_value_usd) };
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && compSlugs[p.slug]) return { p: p, group: 'priced-comp', why: 'Already records a token; its market cap prices the curve' };
    if (p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null) return { p: p, group: 'recorded-no-comp', why: 'Already records a token, but no usable market cap for the curve' };
    var why = 'Pre-token, not ranked: ';
    if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) why += 'versioned release';
    else if (/\b(wrapped|staked|staking)\b/i.test(p.name) || /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/.test(p.name)) why += 'wrapped, staked or exchange-named';
    else if (['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC'].indexOf(p.category || '') >= 0) why += 'bridge, CEX or liquid staking/restaking';
    else why += 'excluded by the watchlist rule';
    var g = why.indexOf('versioned') >= 0 ? 'out-versioned' : why.indexOf('wrapped') >= 0 ? 'out-wrapped' : 'out-bridge';
    return { p: p, group: g, why: why };
  });
  function renderLedger() {
    var q = $('qL').value.trim().toLowerCase();
    var g = $('fGroup').value;
    var rows = ledgerRows.filter(function (x) {
      if (g && x.group !== g) return false;
      if (q && x.p.name.toLowerCase().indexOf(q) < 0 && x.p.slug.indexOf(q) < 0) return false;
      return true;
    });
    $('countL').textContent = rows.length + ' of ' + L.protocols_total + ' protocols shown';
    $('ledgerTable').querySelector('tbody').innerHTML = rows.map(function (x) {
      var p = x.p;
      var link = rowBySlug[p.slug] ? '<b>' + esc(p.name) + '</b>' : esc(p.name);
      return '<tr data-slug="' + esc(p.slug) + '"><td class="name">' + link + '<span>' + esc(p.slug) + ' · ' + esc(p.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td><td>' + esc(groupNames[x.group]) + '</td><td style="white-space:normal">' + esc(x.why) + '</td></tr>';
    }).join('');
  }

  $('liveNote').textContent = 'The ' + R.curve.n + ' priced comps below are the peers the size curve is fitted on. The top ' + R.live_size + ' live-token protocols by market cap are set aside here; the board does not rank a protocol that already records a token.';
  (function renderLive() {
    $('liveTable').querySelector('tbody').innerHTML = R.live.map(function (p) {
      return '<tr><td class="name"><b>' + esc(p.name) + '</b><span>' + esc(p.slug) + ' · ' + esc(p.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td>' +
        '<td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td>' +
        '<td class="num">' + pct(p.change_7d) + '</td></tr>';
    }).join('');
  })();

  (function method() {
    $('methodBody').innerHTML =
      '<h3>The value model</h3>' +
      '<p>Expected value = <code>fitted token value × token odds</code>. The fitted value is a Huber-robust log-log regression of market cap on TVL over the ' + R.curve.n + ' priced comps: <code>log10(mcap) = ' + C.intercept + ' + ' + C.slope + ' × log10(TVL) + ' + C.chain_coef + ' × log10(chains+1)</code>. Bridge, CEX, liquid-staking and restaking tokens trade in another regime, so they are set aside, never fitted on. Five extra terms were tried and only the chain count survived both held-out tests. The flat 0.25× TVL misses by ×' + V.flat_median_miss + ' / ×' + V.flat_wf_miss + ' against this curve&rsquo;s ×' + V.curve_median_miss + ' / ×' + V.curve_wf_miss + '.</p>' +
      '<h3>The odds</h3>' +
      '<p>A logistic fit on all ' + L.protocols_total + ' protocols: P(records a token | ' + R.odds.terms.join(', ') + '). ' + V.odds_tried + ' candidates were tried in order and ' + V.odds_kept + ' kept, each only because it lowered the Brier score on both held-out tests. Age carries it — ' + (function () { var bk = bucketStats(), r = bucketLine(bk); return r[0] + ' under a year old record a token, ' + r[3] + ' over three years do'; })() + ' — and size (log TVL) is tried first and kept, and the brand term carries the rest. The raw category rate is not a candidate: it is confounded by category age — a young category&rsquo;s protocols have barely had time to record tokens, so the rate punishes exactly the young-category giants the radar exists to find. Held out: AUC ' + V.odds_auc + ', Brier ' + V.odds_brier + ' ten-fold; AUC ' + V.odds_wf_auc + ', Brier ' + V.odds_wf_brier + ' walk-forward. The odds are the peers&rsquo; record, not a forecast of an issuance date.</p>' +
      '<h3>Rank ranges and value bands</h3>' +
      '<p>Each row&rsquo;s rank range is its 10th–90th percentile rank across 200 seeded bootstrap resamples of the priced comps. The implied-value band is predictive: each resample&rsquo;s fitted value plus one residual drawn from that resample&rsquo;s own peers. The bands hold as stated leave-one-out (' + Math.round(V.range_loo_p50 * 100) + '% / ' + Math.round(V.range_loo_p80 * 100) + '%) and a little under walk-forward (' + Math.round(V.range_wf_p50 * 100) + '% / ' + Math.round(V.range_wf_p80 * 100) + '%) — the newest tokens run wider.</p>' +
      '<h3>The ledger — all ' + L.protocols_total + ' protocols accounted for</h3>' +
      '<p>Ranked: ' + L.ranked + ' pre-token protocols (the whole ' + L.watchlist + '-protocol watchlist plus ' + L.ranked_early + ' early finds below the $' + (R.floor_usd / 1e6) + 'M floor and ' + L.ranked_off_list + ' off-list above it). Priced comps: ' + L.priced_comps + '. Token recorded, no usable comp: ' + L.recorded_no_comp + '. Set aside, never ranked: ' + (L.excluded_versioned + L.excluded_wrapped_or_staked + L.excluded_bridge_or_cex + L.excluded_other) + ' — ' + L.excluded_versioned + ' versioned, ' + L.excluded_wrapped_or_staked + ' wrapped / staked / exchange-named, ' + L.excluded_bridge_or_cex + ' bridges, canonical bridges, liquid staking/restaking or CEX. The snapshot carries no parent protocol, so a ranked row can sit above the floor yet off the watchlist because DefiLlama ties it to a parent.</p>' +
      '<h3>Farm economics</h3>' +
      '<p>A farmer&rsquo;s expected drop is their pro-rata share of the drop pool: (ticket / TVL) of ' + (R.farm_drop_share * 100) + '% of the expected launch value. Gas is priced at the protocol&rsquo;s cheapest chain&rsquo;s typical fee (Solana $0.25, Base / Arbitrum / Optimism / Polygon $0.50, Ethereum $3, Bitcoin $1, other $0.50), six transactions over the plan. The T-bill carry (4% a year) is a separate hurdle, not hidden in the net: FARM clears the carry and $40 an hour; MARGINAL nets positive after fees; SKIP never covers its fees.</p>' +
      '<h3>Limits</h3>' +
      '<p>The curve&rsquo;s residual spread is ±' + C.resid_sd + ' dex — about ×' + Math.pow(10, C.resid_sd).toFixed(1) + ' one-sigma — so any single implied value is a rough guide and the ranking matters more than the dollars. The snapshot is frozen at ' + R.as_of + '; nothing here updates. Farm plans assume a reader who already holds the capital and the wallet. The odds are a cross-section, not a clock: they say nothing about when any one protocol issues a token.</p>';
  })();

  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      ['board', 'ledger', 'live', 'method'].forEach(function (v) {
        $('view-' + v).classList.toggle('hidden', b.dataset.view !== v);
      });
      if (b.dataset.view === 'ledger') renderLedger();
    });
  });
  ['q', 'fCat', 'fChain', 'fSet', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });
  ['sbTicket', 'sbDrop', 'sbWeeks'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      sbState = sb(); sbNote(); renderPills(); renderBoard();
      if (selected) renderDetail(selected);
    });
  });
  ['qL', 'fGroup'].forEach(function (id) {
    $(id).addEventListener('input', renderLedger);
    $(id).addEventListener('change', renderLedger);
  });
  $('board').querySelector('tbody').addEventListener('click', function (e) {
    if (e.target.classList.contains('cmp')) return;
    var tr = e.target.closest('tr');
    if (tr) renderDetail(tr.dataset.slug);
  });
  $('board').querySelector('tbody').addEventListener('change', function (e) {
    if (!e.target.classList.contains('cmp')) return;
    var slug = e.target.dataset.slug;
    if (e.target.checked) {
      if (compareSet.length >= 3) { e.target.checked = false; return; }
      compareSet.push(slug);
    } else {
      compareSet = compareSet.filter(function (s) { return s !== slug; });
    }
    renderCompare();
  });
  $('ledgerTable').querySelector('tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (!tr || !rowBySlug[tr.dataset.slug]) return;
    document.querySelector('.tab[data-view="board"]').click();
    renderDetail(tr.dataset.slug);
    window.scrollTo({ top: $('detail').offsetTop - 20, behavior: 'smooth' });
  });
  document.querySelectorAll('.t4').forEach(function (el) {
    el.addEventListener('click', function () { renderDetail(el.dataset.slug); });
  });
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  $('csvBtn').addEventListener('click', function () {
    var rows = currentRows();
    var csv = 'rank,slug,name,category,tvl_usd,fitted_value_usd,token_odds,implied_value_usd,value_p25,value_p75,verdict,net_usd,net_per_hour\n' +
      rows.map(function (x) {
        var r = x.r, e = x.e;
        return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + (r.category || '') + '"', r.tvl_usd, r.fitted_value_usd, r.token_odds, r.implied_value_usd, r.value_p25, r.value_p75, e.verdict, e.net.toFixed(2), e.perHour.toFixed(2)].join(',');
      }).join('\n');
    download('token-radar-board.csv', csv, 'text/csv');
  });
  $('jsonBtn').addEventListener('click', function () {
    download('token-radar-board.json', JSON.stringify({ rows: currentRows().map(function (x) { return x.r; }) }, null, 2), 'application/json');
  });

  renderPills();
  sbNote();
  renderBoard();
  // Deep links: ?slug=gauntlet opens that protocol's detail.
  // ?set=watchlist&cat=RWA&sort=net&q=veda pre-sets the board controls.
  var params = new URLSearchParams(location.search);
  if (params.get('set')) $('fSet').value = params.get('set');
  if (params.get('cat')) $('fCat').value = params.get('cat');
  if (params.get('chain')) $('fChain').value = params.get('chain');
  if (params.get('sort')) $('sort').value = params.get('sort');
  if (params.get('q')) $('q').value = params.get('q');
  if (params.get('set') || params.get('cat') || params.get('chain') || params.get('sort') || params.get('q')) renderBoard();
  var m = /[?&]slug=([^&]+)/.exec(location.search);
  if (m) renderDetail(decodeURIComponent(m[1]));
  // Screenshot modes: ?shot=board shows the cover; ?shot=detail shows one
  // protocol's detail; ?shot=filtered shows the board with filters applied.
  var shot = params.get('shot');
  if (shot === 'filtered') {
    $('scatterCard').style.display = 'none';
    $('evidenceCard').style.display = 'none';
    $('top4Card').style.display = 'none';
  }
  if (shot === 'detail') {
    ['scatterCard', 'evidenceCard', 'top4Card'].forEach(function (id) { $(id).style.display = 'none'; });
    document.querySelectorAll('.tabs').forEach(function (el) { el.style.display = 'none'; });
    ['view-board', 'view-ledger', 'view-live', 'view-method'].forEach(function (id) { $(id).style.display = 'none'; });
  }
})();

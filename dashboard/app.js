// Token Radar dashboard — renders window.RADAR (written by main.ts) with no network.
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
  function pct(v) {
    if (v === null || v === undefined) return '—';
    return (v > 0 ? '+' : '') + v.toFixed(1) + '%';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function verdictPill(v) {
    if (v.indexOf('Worth farming') === 0) return '<span class="pill good">Farm</span>';
    if (v.indexOf('Marginal') === 0) return '<span class="pill mid">Marginal</span>';
    return '<span class="pill low">Watch</span>';
  }
  function isWatch(r) { return !!r.on_watchlist; }

  // ---- header stats ----
  $('asOf').textContent = R.as_of;
  $('srcLine').textContent = R.source;
  $('stats').innerHTML =
    '<div><dt>Protocols accounted</dt><dd>' + R.ledger.protocols_total + '</dd></div>' +
    '<div><dt>Ranked pre-token</dt><dd>' + R.board_size + '</dd></div>' +
    '<div><dt>Watchlist covered</dt><dd>' + R.watchlist_size + ' <small>/ ' + R.watchlist_size + '</small></dd></div>' +
    '<div><dt>Median held-out miss</dt><dd>&times;' + R.validation.curve_median_miss + ' <small>(flat 0.25&times;: &times;' + R.validation.flat_median_miss + ')</small></dd></div>' +
    '<div><dt>Token-odds AUC</dt><dd>' + R.validation.odds_auc + '</dd></div>';
  $('curveNote').textContent =
    'log10(market cap) = ' + R.curve.intercept + ' + ' + R.curve.slope +
    ' × log10(TVL), Huber-fitted on ' + R.curve.n + ' live-token peers. ' +
    'Residual spread ±' + R.curve.resid_sd + ' dex — the curve is a guide, not a promise.';

  // ---- scatter ----
  (function scatter() {
    var svg = $('scatter');
    var W = 920, H = 430, L = 64, Rm = 16, T = 18, B = 44;
    var x0 = Math.log10(5e6), x1 = Math.log10(1.2e11);
    var y0 = 5, y1 = 11;
    function X(v) { return L + (Math.log10(Math.max(5e6, v)) - x0) / (x1 - x0) * (W - L - Rm); }
    function Y(v) { return T + (1 - (Math.log10(Math.max(1e5, v)) - y0) / (y1 - y0)) * (H - T - B); }
    var s = '';
    function tick(v, label, isX) {
      if (isX) {
        s += '<line x1="' + X(v) + '" y1="' + T + '" x2="' + X(v) + '" y2="' + (H - B) + '" stroke="#1e2740"/>' +
          '<text x="' + X(v) + '" y="' + (H - B + 20) + '" fill="#6b7891" font-size="11" text-anchor="middle">' + label + '</text>';
      } else {
        s += '<line x1="' + L + '" y1="' + Y(v) + '" x2="' + (W - Rm) + '" y2="' + Y(v) + '" stroke="#1e2740"/>' +
          '<text x="' + (L - 8) + '" y="' + (Y(v) + 4) + '" fill="#6b7891" font-size="11" text-anchor="end">' + label + '</text>';
      }
    }
    [[5e6, '$5M'], [5e7, '$50M'], [5e8, '$500M'], [5e9, '$5B'], [5e10, '$50B']].forEach(function (t) { tick(t[0], t[1], true); });
    [[1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M'], [1e9, '$1B'], [1e10, '$10B']].forEach(function (t) { tick(t[0], t[1], false); });
    s += '<text x="' + ((W - L - Rm) / 2 + L) + '" y="' + (H - 6) + '" fill="#9aa7bd" font-size="12" text-anchor="middle">TVL (log scale)</text>';
    s += '<text x="14" y="' + ((H - T - B) / 2 + T) + '" fill="#9aa7bd" font-size="12" text-anchor="middle" transform="rotate(-90 14 ' + ((H - T - B) / 2 + T) + ')">Market cap (log scale)</text>';
    R.peers.forEach(function (p) {
      s += '<circle cx="' + X(p.tvl_usd).toFixed(1) + '" cy="' + Y(p.mcap_usd).toFixed(1) + '" r="3" fill="#38bdf8" opacity="0.65"><title>' + esc(p.slug) + '</title></circle>';
    });
    var pts = [];
    for (var i = 0; i <= 60; i++) {
      var tvl = Math.pow(10, x0 + (x1 - x0) * i / 60);
      var fit = Math.pow(10, R.curve.intercept + R.curve.slope * Math.log10(tvl));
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

  // ---- filters ----
  var cats = {}, chains = {};
  R.rows.forEach(function (r) {
    if (r.category) cats[r.category] = true;
    r.chains.forEach(function (c) { chains[c] = true; });
  });
  Object.keys(cats).sort().forEach(function (c) { $('fCat').appendChild(new Option(c, c)); });
  Object.keys(chains).sort().forEach(function (c) { $('fChain').appendChild(new Option(c, c)); });

  var whatIf = { odds: 1, growth: 0.25 };
  var selected = null;

  function rowValues(r) {
    var g = r.change_7d === null ? 0 : Math.min(200, Math.max(-50, r.change_7d));
    var gMult = Math.min(1.5, Math.max(0.9, 1 + whatIf.growth * (g / 100)));
    var fitted = (r.fitted_value_usd / r.model.growth_multiplier) * gMult;
    var ev = Math.max(1, Math.round(fitted * Math.pow(r.token_odds, whatIf.odds)));
    return { fitted: fitted, ev: ev };
  }

  function currentRows() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('fCat').value, ch = $('fChain').value, set = $('fSet').value, ver = $('fVerdict').value;
    var sort = $('sort').value;
    var rows = R.rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (cat && r.category !== cat) return false;
      if (ch && r.chains.indexOf(ch) < 0) return false;
      if (set === 'watch' && !isWatch(r)) return false;
      if (set === 'early' && isWatch(r)) return false;
      if (ver && r.verdict !== ver) return false;
      return true;
    }).map(function (r) {
      var v = rowValues(r);
      return { r: r, fitted: v.fitted, ev: v.ev };
    });
    var key = {
      rank: function (a, b) { return a.r.rank - b.r.rank; },
      ev: function (a, b) { return b.ev - a.ev; },
      fitted: function (a, b) { return b.fitted - a.fitted; },
      odds: function (a, b) { return b.r.token_odds - a.r.token_odds; },
      tvl: function (a, b) { return b.r.tvl_usd - a.r.tvl_usd; },
      growth: function (a, b) { return (b.r.change_7d || 0) - (a.r.change_7d || 0); },
    }[sort];
    rows.sort(key);
    return rows;
  }

  function renderBoard() {
    var rows = currentRows();
    $('count').textContent = rows.length + ' of ' + R.board_size + ' ranked protocols shown' +
      (whatIf.odds !== 1 || whatIf.growth !== 0.25 ? ' — what-if weights active, ranks recomputed live' : '');
    var html = '';
    rows.forEach(function (x) {
      var r = x.r;
      var g = r.change_7d === null ? '<span class="muted">—</span>' :
        '<span class="' + (r.change_7d >= 0 ? 'up' : 'down') + '">' + pct(r.change_7d) + '</span>';
      html += '<tr data-slug="' + esc(r.slug) + '"' + (selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.slice(0, 1).join(', ')) + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</span></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + g + '</td>' +
        '<td class="num">' + money(x.fitted) + '</td>' +
        '<td class="num">' + r.token_odds.toFixed(2) + '</td>' +
        '<td class="num"><b>' + money(x.ev) + '</b></td>' +
        '<td class="num">' + r.rank_low + '–' + r.rank_high + '</td>' +
        '<td>' + verdictPill(r.verdict) + '</td></tr>';
    });
    $('board').querySelector('tbody').innerHTML = html;
  }

  function renderLive() {
    $('liveTable').querySelector('tbody').innerHTML = R.live.map(function (p) {
      return '<tr><td class="name"><b>' + esc(p.name) + '</b><span>' + esc(p.slug) + ' · ' + esc(p.category || 'Uncategorised') + '</span></td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td>' +
        '<td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td>' +
        '<td class="num">' + pct(p.change_7d) + '</td></tr>';
    }).join('');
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

  function renderDetail(slug) {
    var r = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) { r = R.rows[i]; break; }
    if (!r) return;
    selected = slug;
    var v = rowValues(r);
    $('detailTitle').textContent = '#' + r.rank + ' — ' + r.name + (isWatch(r) ? ' · on the watchlist' : ' · early find');
    var steps = r.farm_steps.map(function (s) {
      var p = splitStep(s);
      return '<li>' + esc(p.text) + ' <b>Cost:</b> ' + esc(p.cost) + '. <b>Time:</b> ' + esc(p.time) + '.</li>';
    }).join('');
    $('detailBody').innerHTML =
      '<div class="detail-grid"><div><h3>Why it ranks #' + r.rank + '</h3>' +
      '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>7-day change</dt><dd>' + pct(r.change_7d) + '</dd>' +
      '<dt>Age (listed)</dt><dd>' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + '</dd>' +
      '<dt>Fitted token value</dt><dd>' + money(v.fitted) + '</dd>' +
      '<dt>Token odds</dt><dd>' + r.token_odds.toFixed(2) + ' (peers&rsquo; record)</dd>' +
      '<dt>Expected value</dt><dd><b>' + money(v.ev) + '</b></dd>' +
      '<dt>Bootstrap rank range</dt><dd>#' + r.rank_low + '–' + r.rank_high + ' (10th–90th pct)</dd>' +
      '<dt>Curve</dt><dd>log10(mcap) = ' + r.model.curve_intercept + ' + ' + r.model.curve_slope + ' × log10(TVL)</dd>' +
      '<dt>Growth multiplier</dt><dd>×' + r.model.growth_multiplier + '</dd>' +
      '<dt>Category adjustment</dt><dd>' + (r.model.category_adjustment >= 0 ? '+' : '') + r.model.category_adjustment.toFixed(2) + ' dex</dd>' +
      '<dt>Farm capital</dt><dd>$' + r.farm_capital_usd + ' · about ' + r.farm_hours + ' hours</dd>' +
      '<dt>Verdict</dt><dd>' + esc(r.verdict) + '</dd></dl>' +
      '<p class="muted">Expected value = fitted token value × token odds. The odds are the peers&rsquo; cross-sectional record — of protocols that looked like this one, that share already record a token — not a prediction of when a token arrives. This protocol records no token in the snapshot; that is not proof it has none.</p>' +
      '</div><div><h3>How to farm it</h3><ol class="steps">' + steps + '</ol></div></div>';
    renderBoard();
  }

  // ---- method & ledger ----
  (function method() {
    var L = R.ledger, V = R.validation;
    $('methodBody').innerHTML =
      '<h3>The value model</h3>' +
      '<p>Expected value = <code>fitted token value × token odds</code>. The fitted value comes from a Huber-robust log-log regression of market cap on TVL across the ' + R.curve.n + ' live-token peers that carry both figures: <code>log10(mcap) = ' + R.curve.intercept + ' + ' + R.curve.slope + ' × log10(TVL)</code>, plus a shrunken category-median residual and a damped 7-day growth factor (a week&rsquo;s move is worth at most ×1.5, so one +4,448% week cannot run the board). The starter&rsquo;s flat 0.25× TVL multiple is the comparison: on the held-out half of the peers it misses by ×' + V.flat_median_miss + ' against this curve&rsquo;s ×' + V.curve_median_miss + '.</p>' +
      '<h3>The odds</h3>' +
      '<p>A logistic fit on all ' + L.protocols_total + ' protocols: P(records a token | log TVL, age, chain count, category token rate, 7-day growth). Age carries it — 33% of protocols under a year old record a token, 80% of those over four years do; TVL barely matters (the token share is near 55% in every TVL quintile). Held out on half the protocols the odds score AUC ' + V.odds_auc + ' with Brier ' + V.odds_brier + '. Read the odds as the peers&rsquo; record, not as a forecast of an issuance date.</p>' +
      '<h3>Rank ranges</h3>' +
      '<p>Each row&rsquo;s rank range is its 10th–90th percentile rank across 200 bootstrap resamples of the live peers (seeded, so the program is deterministic). A wide range means the curve, not the protocol, is uncertain there.</p>' +
      '<h3>The ledger — all ' + L.protocols_total + ' protocols accounted for</h3>' +
      '<p>Ranked: ' + L.ranked + ' pre-token protocols (the whole ' + L.watchlist + '-protocol watchlist plus ' + R.early_size + ' early finds below the $50M floor). Set aside, already trading: ' + L.live_set_aside + '. Excluded from ranking: ' + (L.excluded_versioned + L.excluded_wrapped_or_staked + L.excluded_bridge_or_cex + L.excluded_other) + ' — ' + L.excluded_versioned + ' versioned pools, ' + L.excluded_wrapped_or_staked + ' wrapped/staked or exchange-named, ' + L.excluded_bridge_or_cex + ' bridges, canonical bridges, liquid staking/restaking or CEX, ' + L.excluded_other + ' other. Note: the snapshot&rsquo;s ten fields carry no parent protocol, so a few ranked rows may sit above the floor yet off the watchlist because DefiLlama ties them to a parent — the watchlist rule&rsquo;s one field this snapshot cannot see.</p>' +
      '<h3>Limits</h3>' +
      '<p>The curve&rsquo;s residual spread is ±' + R.curve.resid_sd + ' dex — about ×' + Math.pow(10, R.curve.resid_sd).toFixed(1) + ' one-sigma — so any single implied value is a rough guide and the ranking matters more than the dollars. The snapshot is frozen at ' + R.as_of + '; nothing here updates. Farm plans assume a reader who already holds the capital and the wallet; gas figures are rough.</p>';
  })();

  // ---- tabs ----
  document.querySelectorAll('.tab').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active');
      $('view-board').classList.toggle('hidden', b.dataset.view !== 'board');
      $('view-live').classList.toggle('hidden', b.dataset.view !== 'live');
      $('view-method').classList.toggle('hidden', b.dataset.view !== 'method');
      if (b.dataset.view === 'live') renderLive();
    });
  });

  // ---- events ----
  ['q', 'fCat', 'fChain', 'fSet', 'fVerdict', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });
  $('board').querySelector('tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) renderDetail(tr.dataset.slug);
  });
  $('wOdds').addEventListener('input', function () {
    whatIf.odds = parseFloat($('wOdds').value); $('wOddsOut').textContent = whatIf.odds.toFixed(1);
    renderBoard();
    $('whatifNote').textContent = 'Odds weight ' + whatIf.odds.toFixed(1) + ': expected value = fitted × odds^' + whatIf.odds.toFixed(1) + '. At 0 the odds are ignored; at 2 they dominate.';
  });
  $('wGrowth').addEventListener('input', function () {
    whatIf.growth = parseFloat($('wGrowth').value); $('wGrowthOut').textContent = whatIf.growth.toFixed(2);
    renderBoard();
    $('whatifNote').textContent = 'Growth weight ' + whatIf.growth.toFixed(2) + ': the 7-day move feeds the fitted value that much harder. At 0 momentum is ignored.';
  });
  $('wReset').addEventListener('click', function () {
    whatIf = { odds: 1, growth: 0.25 };
    $('wOdds').value = '1'; $('wOddsOut').textContent = '1.0';
    $('wGrowth').value = '0.25'; $('wGrowthOut').textContent = '0.25';
    $('whatifNote').textContent = '';
    renderBoard();
  });

  renderBoard();
  // Deep-link a detail view: ?slug=gauntlet opens that protocol's detail.
  // Deep-link a filtered view: ?set=watch&cat=RWA&sort=ev&q=veda pre-sets the controls.
  var params = new URLSearchParams(location.search);
  if (params.get('set')) $('fSet').value = params.get('set');
  if (params.get('cat')) $('fCat').value = params.get('cat');
  if (params.get('chain')) $('fChain').value = params.get('chain');
  if (params.get('verdict')) $('fVerdict').value = params.get('verdict');
  if (params.get('sort')) $('sort').value = params.get('sort');
  if (params.get('q')) $('q').value = params.get('q');
  if (params.get('set') || params.get('cat') || params.get('chain') || params.get('verdict') || params.get('sort') || params.get('q')) renderBoard();
  var m = /[?&]slug=([^&]+)/.exec(location.search);
  if (m) renderDetail(decodeURIComponent(m[1]));
  // Screenshot modes (?shot=board|detail|filtered): hide the sections above the
  // view being captured, so the shot is the view itself — no scrolling involved.
  var shot = new URLSearchParams(location.search).get('shot');
  if (shot === 'board' || shot === 'filtered') {
    $('scatterCard').style.display = 'none';
  }
  if (shot === 'detail') {
    $('scatterCard').style.display = 'none';
    $('view-board').style.display = 'none';
    $('whatifCard').style.display = 'none';
  }
})();

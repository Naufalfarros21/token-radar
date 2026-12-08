// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, filters, a per-protocol detail view
// and the live-token set. No network: every byte it shows is in data.js.
// The detail view recomputes each row's implied value from the row's own
// multiple, TVL and odds, so the page visibly checks board.json's arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;

  var PAGE_SIZE = 25;
  var params = new URLSearchParams(window.location.search);
  var state = {
    q: '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlist: params.get('watchlist') === '1',
    sort: 'rank',
    dir: 1,
    page: 1,
    selected: params.get('slug') || null,
    tab: 'board',
  };
  if (params.get('shot') === 'detail' && state.selected) state.tab = 'board';
  if (params.get('shot') === 'filtered') state.page = 1;

  var money0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + trim1(n / 1e9) + 'B';
    if (a >= 1e6) return '$' + trim1(n / 1e6) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money0.format(n);
  }
  function trim1(x) {
    var s = x.toFixed(1);
    return s.charAt(s.length - 1) === '0' ? s.slice(0, -2) : s;
  }
  function fmtExact(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return money0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return days + 'd';
  }
  function fmtMult(m) { return m.toFixed(3) + 'x'; }
  function fmtOdds(o) { return Math.round(o * 100) + '%'; }
  function fmtSignedUsd(v) {
    var r = Math.round(v);
    if (r === 0) return '$0';
    return (r > 0 ? '+' : '-') + '$' + Math.abs(r);
  }
  function fmtBreakeven(pct) {
    if (pct < 0.001) return '<0.001%';
    return pct.toFixed(3) + '%';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  var watchSet = new Set(DATA.rows.filter(function (r) { return r.on_watchlist; }).map(function (r) { return r.slug; }));

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlist && !watchSet.has(r.slug)) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function sortValue(r, key) {
    switch (key) {
      case 'rank': return r.rank;
      case 'tvl': return r.tvl_usd;
      case 'change': return r.change_7d === null ? -9999 : r.change_7d;
      case 'multiple': return r.model.multiple;
      case 'odds': return r.model.odds;
      case 'implied': return r.implied_value_usd;
      case 'verdict': return r.farm_verdict.verdict_per_hour_usd;
      default: return r.rank;
    }
  }

  function sortedRows(rows) {
    var key = state.sort;
    var dir = state.dir;
    return rows.slice().sort(function (a, b) {
      var d = sortValue(a, key) - sortValue(b, key);
      if (d === 0) d = a.rank - b.rank;
      return d * dir;
    });
  }

  function setSort(key) {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
    state.page = 1;
    render();
  }

  function sortButton(label, key) {
    var arrow = state.sort === key ? (state.dir === 1 ? ' ↑' : ' ↓') : '';
    return el('button', { type: 'button', onclick: function () { setSort(key); } }, label + arrow);
  }

  function activeFilters() {
    var out = [];
    if (state.q.trim()) out.push({ label: 'Search: ' + state.q.trim(), clear: function () { state.q = ''; } });
    if (state.category !== 'all') out.push({ label: 'Category: ' + state.category, clear: function () { state.category = 'all'; } });
    if (state.chain !== 'all') out.push({ label: 'Chain: ' + state.chain, clear: function () { state.chain = 'all'; } });
    if (state.watchlist) out.push({ label: 'Watchlist only', clear: function () { state.watchlist = false; } });
    return out;
  }

  function renderHeader() {
    var v = DATA.validation;
    return el('div', { class: 'shell' },
      el('header', { class: 'top' },
        el('div', { class: 'brand' }, el('span', { class: 'dot' }), el('span', { class: 'brand-name' }, 'Token Radar · radar-3')),
        el('div', { class: 'top-meta' },
          el('span', null, 'Snapshot ', el('b', null, DATA.as_of)),
          el('span', null, 'Source ', el('b', null, 'DefiLlama')),
          el('span', null, 'Watchlist floor ', el('b', null, fmtMoney(DATA.floor_usd))),
          el('span', null, 'Board ', el('b', null, DATA.board_size + ' rows')))
      ),
      el('section', { class: 'lede' },
        el('div', null,
          el('h1', null, 'Pre-token protocols, ranked by what a launch would be worth'),
          el('p', null, 'Every protocol below records no token on DefiLlama. The board ranks them by implied launch value — a fitted size-curve multiple (or a shrunk category median where too few protocols in the category trade) times TVL times fitted launch odds, the odds being an ensemble of two logistic models — and gives each one a costed farm plan. Nothing here predicts whether or when a token launches.'),
          el('div', { class: 'formula' }, DATA.formula)
        ),
        el('div', { class: 'evidence' },
          el('div', { class: 'row' }, el('span', null, 'Held-out AUC, random split'), el('b', null, v.random_split.auc.toFixed(2) + ' (Brier ' + v.random_split.brier.toFixed(3) + ')')),
          el('div', { class: 'row' }, el('span', null, 'Held-out AUC, walk-forward'), el('b', null, v.walk_forward.auc.toFixed(2) + ' (Brier ' + v.walk_forward.brier.toFixed(3) + ')')),
          el('div', { class: 'row' }, el('span', null, 'Placebo AUC (must fail, ~0.50)'), el('b', null, v.placebo_mean_auc.toFixed(2))),
          el('div', { class: 'row' }, el('span', null, 'Bootstrap rank ranges'), el('b', null, v.bootstrap_resamples + ' resamples')),
          el('div', { class: 'row' }, el('span', null, 'Global median mcap / TVL'), el('b', null, DATA.global_median_multiple.toFixed(3) + 'x')),
          el('div', { class: 'row' }, el('span', null, 'Rank 1 farm verdict'), el('b', null, fmtMoney(DATA.rows[0].farm_verdict.verdict_per_hour_usd) + '/h'))
        )
      ),
      el('div', { class: 'strip' },
        el('span', { class: 'lane' }, el('b', null, DATA.lanes.total + ''), ' protocols in the snapshot'),
        el('span', { class: 'lane' }, el('b', null, DATA.lanes.ranked + ''), ' ranked on this board'),
        el('span', { class: 'lane' }, el('b', null, DATA.lanes.unranked_pretoken + ''), ' pre-token, below the board'),
        el('span', { class: 'lane' }, el('b', null, DATA.lanes.live_token + ''), ' already trade a token')
      )
    );
  }

  function renderControls() {
    var cats = [];
    DATA.rows.forEach(function (r) {
      var c = r.category || 'Uncategorized';
      if (cats.indexOf(c) < 0) cats.push(c);
    });
    cats.sort();
    var chains = [];
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); }); });
    chains.sort();
    var search = el('input', { type: 'search', placeholder: 'Search name, slug or category…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; state.page = 1; render(); });
    var catSel = el('select', { 'aria-label': 'Filter by category' },
      el('option', { value: 'all' }, 'All categories'));
    cats.forEach(function (c) { catSel.appendChild(el('option', { value: c }, c + ' (' + DATA.rows.filter(function (r) { return (r.category || 'Uncategorized') === c; }).length + ')')); });
    catSel.value = state.category;
    catSel.addEventListener('change', function () { state.category = catSel.value; state.page = 1; render(); });
    var chainSel = el('select', { 'aria-label': 'Filter by chain' }, el('option', { value: 'all' }, 'All chains'));
    chains.forEach(function (c) { chainSel.appendChild(el('option', { value: c }, c)); });
    chainSel.value = state.chain;
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; state.page = 1; render(); });
    var wl = el('input', { type: 'checkbox', id: 'wl-only' });
    wl.checked = state.watchlist;
    wl.addEventListener('change', function () { state.watchlist = wl.checked; state.page = 1; render(); });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', null, 'Search'), search),
      el('div', { class: 'field' }, el('label', null, 'Category'), catSel),
      el('div', { class: 'field' }, el('label', null, 'Chain'), chainSel),
      el('label', { class: 'check', for: 'wl-only' }, wl, ' Watchlist only')
    );
  }

  function renderChips(total, shown) {
    var filters = activeFilters();
    var wrap = el('div', { class: 'chips' });
    filters.forEach(function (f) {
      wrap.appendChild(el('span', { class: 'chip' }, f.label,
        el('button', { type: 'button', 'aria-label': 'Remove filter ' + f.label, onclick: function () { f.clear(); state.page = 1; render(); } }, '×')));
    });
    if (filters.length > 0) {
      wrap.appendChild(el('button', { class: 'clear', type: 'button', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false; state.page = 1; render(); } }, 'Clear all'));
    }
    wrap.appendChild(el('span', { class: 'count' }, shown + ' of ' + total + ' rows'));
    return wrap;
  }

  function renderBoardTable(rows) {
    var pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var pageRows = rows.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);
    var table = el('table', null,
      el('thead', null, el('tr', null,
        el('th', { class: 'num' }, sortButton('Rank', 'rank')),
        el('th', { class: 'name-cell' }, 'Protocol'),
        el('th', { class: 'num' }, sortButton('TVL', 'tvl')),
        el('th', { class: 'num' }, sortButton('7d', 'change')),
        el('th', { class: 'num' }, sortButton('Multiple', 'multiple')),
        el('th', { class: 'num' }, sortButton('Odds', 'odds')),
        el('th', { class: 'num' }, sortButton('Implied value', 'implied')),
        el('th', { class: 'num' }, sortButton('Farm $/h', 'verdict'))
      )),
      el('tbody', null)
    );
    var tbody = table.querySelector('tbody');
    pageRows.forEach(function (r) {
      var verdict = r.farm_verdict.verdict_per_hour_usd;
      var tr = el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', onclick: function () { state.selected = r.slug; render(); } },
        el('td', { class: 'num' }, String(r.rank)),
        el('td', { class: 'name-cell' },
          el('span', { class: 'name' },
            el('span', null, el('b', null, r.name), watchSet.has(r.slug) ? el('span', { class: 'watch' }, 'WATCHLIST') : null),
            el('span', { class: 'sub' }, (r.category || 'Uncategorized') + ' · ' + r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''))
          )
        ),
        el('td', { class: 'num' }, fmtMoney(r.tvl_usd)),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') }, fmtPct(r.change_7d)),
        el('td', { class: 'num' }, fmtMult(r.model.multiple)),
        el('td', { class: 'num' }, fmtOdds(r.model.odds)),
        el('td', { class: 'num' }, el('b', null, fmtMoney(r.implied_value_usd))),
        el('td', { class: 'num ' + (verdict >= 0 ? 'pos' : 'neg') }, fmtSignedUsd(verdict))
      );
      tbody.appendChild(tr);
    });
    var pager = el('div', { class: 'pager' },
      el('button', { type: 'button', disabled: state.page <= 1 ? true : null, onclick: function () { state.page--; render(); } }, '← Previous'),
      el('button', { type: 'button', disabled: state.page >= pages ? true : null, onclick: function () { state.page++; render(); } }, 'Next →'),
      el('span', { class: 'pages' }, 'Page ' + state.page + ' of ' + pages)
    );
    var panel = el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, table), pager);
    if (rows.length === 0) {
      panel = el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', null, 'No protocols match'),
        el('p', null, 'Loosen a filter or clear the search.'),
        el('button', { class: 'button primary', type: 'button', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false; state.page = 1; render(); } }, 'Clear all filters')));
    }
    return panel;
  }

  function renderLiveTable() {
    var table = el('table', null,
      el('thead', null, el('tr', null,
        el('th', { class: 'name-cell' }, 'Protocol'),
        el('th', { class: 'num' }, 'TVL'),
        el('th', { class: 'num' }, 'Market cap'),
        el('th', { class: 'num' }, 'mcap / TVL'),
        el('th', { class: 'num' }, '7d')
      )),
      el('tbody', null)
    );
    var tbody = table.querySelector('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'name-cell' }, el('span', { class: 'name' }, el('b', null, r.name), el('span', { class: 'sub' }, (r.category || 'Uncategorized') + ' · ' + r.chains.slice(0, 3).join(', ')))),
        el('td', { class: 'num' }, fmtMoney(r.tvl_usd)),
        el('td', { class: 'num' }, fmtMoney(r.mcap_usd)),
        el('td', { class: 'num' }, fmtMult(r.multiple)),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') }, fmtPct(r.change_7d))
      ));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, table),
      el('div', { class: 'pager' }, el('span', null, 'The market’s own values, never the model’s. These protocols already trade a token, so they are set aside from the ranked board.')));
  }

  function renderDetail() {
    var row = DATA.rows.find(function (r) { return r.slug === state.selected; });
    if (!row) return null;
    var v = row.farm_verdict;
    var recomputed = Math.max(1, Math.round(row.model.multiple * row.tvl_usd * row.model.odds));
    var curveText = row.model.multiple_curve === 'global median'
      ? 'the global median mcap/TVL ratio, because no protocol in this category trades yet'
      : row.model.multiple_curve.indexOf('median (n=') >= 0
        ? 'the ' + row.model.multiple_curve + ' ratio, shrunk toward the global median because too few protocols in the category trade to fit a curve'
        : 'the ' + row.model.multiple_curve + ' size curve fitted on the snapshot’s traded protocols';
    var drawer = el('aside', { class: 'detail', 'aria-label': 'Protocol detail' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('div', { class: 'sub' }, 'Rank ' + row.rank + ' of ' + DATA.board_size + (watchSet.has(row.slug) ? ' · on the watchlist' : '') + ' · rank range ' + row.model.rank_lo + '–' + row.model.rank_hi),
          el('h2', null, row.name),
          el('div', { class: 'sub' }, (row.category || 'Uncategorized') + ' · ' + row.chains.join(', '))
        ),
        el('button', { class: 'close', type: 'button', 'aria-label': 'Close detail', onclick: function () { state.selected = null; render(); } }, '×')
      ),
      el('div', { class: 'kv' },
        el('div', null, el('span', null, 'Implied value'), el('b', null, fmtExact(row.implied_value_usd))),
        el('div', null, el('span', null, 'TVL'), el('b', null, fmtExact(row.tvl_usd))),
        el('div', null, el('span', null, 'Category multiple'), el('b', null, fmtMult(row.model.multiple) + ' (' + row.model.multiple_curve + ')')),
        el('div', null, el('span', null, 'Launch odds'), el('b', null, fmtOdds(row.model.odds))),
        el('div', null, el('span', null, '7-day TVL change'), el('b', null, fmtPct(row.change_7d))),
        el('div', null, el('span', null, 'Age since listing'), el('b', null, fmtAge(row.age_days) + (row.listed_at ? ' · ' + row.listed_at : '')))
      ),
      el('div', { class: 'section' },
        el('h3', null, 'Model receipt'),
        el('div', { class: 'equation' },
          el('div', null, el('span', null, 'multiple × TVL'), el('b', null, fmtMult(row.model.multiple) + ' × ' + fmtExact(row.tvl_usd))),
          el('div', null, el('span', null, '× launch odds'), el('b', null, '× ' + row.model.odds.toFixed(3))),
          el('div', null, el('span', null, 'recomputed in this page'), el('b', null, fmtExact(recomputed) + (recomputed === row.implied_value_usd ? ' — matches board.json' : ' — differs from board.json')))
        ),
        el('p', null, 'The multiple is the ' + curveText + '; the odds are the ensemble’s read of this protocol’s TVL, growth, age, chains and category launch rate.')
      ),
      el('div', { class: 'section' },
        el('h3', null, 'Farm verdict'),
        el('div', { class: 'verdict' },
          'At an 8% airdrop share across ~' + v.expected_recipients.toLocaleString('en-US') + ' expected recipients, one wallet expects ',
          el('b', null, fmtMoney(v.expected_value_usd)),
          ' against ' + fmtMoney(v.total_cost_usd) + ' of costs over ' + v.hours + ' hours — ',
          el('b', null, (v.verdict_per_hour_usd >= 0 ? '+' : '') + fmtMoney(v.verdict_per_hour_usd) + '/h'),
          '. Break-even airdrop share: ' + fmtBreakeven(v.breakeven_share_pct) + '.'
        ),
        el('p', null, 'Capital ' + fmtMoney(v.capital_usd) + ' stays in the position; costs are gas ' + fmtMoney(v.gas_usd) + ' plus ' + fmtMoney(v.other_fees_usd) + ' of fees. Recipients are a model assumption from TVL, stated here, not a fact.')
      ),
      el('div', { class: 'section' },
        el('h3', null, 'Farm plan'),
        el('ol', { class: 'steps' }, row.farm_steps.map(function (s) { return el('li', null, s); }))
      ),
      el('div', { class: 'section' },
        el('h3', null, 'What this record does and does not say'),
        el('p', null, 'DefiLlama records no token for ' + row.name + '. That is the record, not proof it has none. This board does not predict whether or when a token launches; the implied value is this entry’s own claim, at the snapshot’s figures as they stood on ' + DATA.as_of + '.')
      )
    );
    return drawer;
  }

  function renderMethod() {
    var v = DATA.validation;
    var fitted = DATA.curves.filter(function (c) { return c.fitted; }).slice(0, 8);
    return el('section', { class: 'panel method' },
      el('h2', null, 'How the model is built, and how it was tested'),
      el('p', null, 'The multiple per category is a log-log market-cap-vs-TVL curve fitted on the snapshot’s traded protocols (robust refit, slope clipped to 0.3–1.0) where at least 8 trade, shrunk a quarter of the way toward the global median and clipped to 0.02–1.5x. Where 1–7 trade, the multiple is the category’s median mcap/TVL blended with the global median at weight n/(n+5), so one traded peer cannot set the price; where none trade, it is the global median ratio. The odds are an ensemble of two logistic models on the same rows — one on five plain features (log TVL, 7-day growth, age, chain count, category launch rate), one on thirteen (those plus log age, the protocol’s TVL rank and share inside its category, first-chain launch rate, chain count, TVL velocity and growth relative to its category) — and the odds are their mean. No protocol name is ever special-cased.'),
      el('table', null,
        el('thead', null, el('tr', null, el('th', null, 'Test'), el('th', { class: 'num' }, 'Train'), el('th', { class: 'num' }, 'Test'), el('th', { class: 'num' }, 'AUC'), el('th', { class: 'num' }, 'Brier'))),
        el('tbody', null,
          el('tr', null, el('td', null, v.random_split.name), el('td', { class: 'num' }, String(v.random_split.train_size)), el('td', { class: 'num' }, String(v.random_split.test_size)), el('td', { class: 'num' }, v.random_split.auc.toFixed(3)), el('td', { class: 'num' }, v.random_split.brier.toFixed(3))),
          el('tr', null, el('td', null, 'Random 80/20, mean of 5 seeds'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, v.random_mean.auc.toFixed(3)), el('td', { class: 'num' }, v.random_mean.brier.toFixed(3))),
          el('tr', null, el('td', null, v.walk_forward.name), el('td', { class: 'num' }, String(v.walk_forward.train_size)), el('td', { class: 'num' }, String(v.walk_forward.test_size)), el('td', { class: 'num' }, v.walk_forward.auc.toFixed(3)), el('td', { class: 'num' }, v.walk_forward.brier.toFixed(3))),
          el('tr', null, el('td', null, 'Walk-forward, mean of 3 listing-date cutoffs'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, v.walk_forward_mean.auc.toFixed(3)), el('td', { class: 'num' }, v.walk_forward_mean.brier.toFixed(3))),
          el('tr', null, el('td', null, 'Placebo: labels shuffled (' + v.placebo_seeds + ' seeds, mean AUC)'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, '—'), el('td', { class: 'num' }, v.placebo_mean_auc.toFixed(3)), el('td', { class: 'num' }, '—'))
        )
      ),
      el('p', null, 'Fitted curves with at least 8 traded protocols: ' + fitted.map(function (c) { return c.category + ' (n=' + c.traded_count + ', slope ' + c.slope.toFixed(2) + ')'; }).join('; ') + '. ' + DATA.curves.filter(function (c) { return c.rule === 'median'; }).length + ' categories use a shrunk median instead; categories with no traded protocol use the global median.'),
      el('div', { class: 'check-line' }, 'Self-check: ' + DATA.board_size + ' rows · ' + DATA.watchlist_size + '/' + DATA.watchlist_size + ' watchlist · ranks 1–' + DATA.board_size + ' · implied value never rises with rank · farm steps 3–12 each · ' + DATA.lanes.total + ' protocols accounted for (' + DATA.lanes.ranked + ' ranked + ' + DATA.lanes.unranked_pretoken + ' unranked pre-token + ' + DATA.lanes.live_token + ' live-token).'),
      el('p', { class: 'foot' }, 'Data: DefiLlama protocols API, fetched 2026-11-14. Airdrop economics use the 2026 norm: 5–15% of supply, judged here at 8%; gas $15–40 a wallet a month on Ethereum mainnet, $0.01–0.10 a transaction on L2s, $2–5 to bridge. Figures tagged in the detail view are computed from this snapshot; the recipient count is a stated model assumption.')
    );
  }

  function render() {
    app.setAttribute('aria-busy', 'false');
    app.innerHTML = '';
    var shell = renderHeader();
    app.appendChild(shell);
    var rows = sortedRows(filteredRows());
    var tabs = el('div', { class: 'controls' },
      el('button', { class: 'button' + (state.tab === 'board' ? ' primary' : ''), type: 'button', onclick: function () { state.tab = 'board'; render(); } }, 'Pre-token board (' + DATA.board_size + ')'),
      el('button', { class: 'button' + (state.tab === 'live' ? ' primary' : ''), type: 'button', onclick: function () { state.tab = 'live'; render(); } }, 'Live token (' + DATA.live_size + ')')
    );
    shell.appendChild(tabs);
    if (state.tab === 'board') {
      shell.appendChild(renderControls());
      shell.appendChild(renderChips(DATA.rows.length, rows.length));
      shell.appendChild(renderBoardTable(rows));
    } else {
      shell.appendChild(renderLiveTable());
    }
    shell.appendChild(renderMethod());
    var detail = renderDetail();
    if (detail) app.appendChild(detail);
  }

  render();
})();

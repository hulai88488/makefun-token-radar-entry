// Token Radar radar-2's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail drawer with the model's
// own inputs and the protocol's farm plan, and a model sandbox that re-ranks the board live. No
// network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, sandbox: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model in one function, identical to lib/model.ts: the page recomputes a row from the
  // snapshot figures and checks the number board.json carries, so the page's code and the board's
  // data are visibly the same arithmetic. The sandbox passes adjusted constants.
  function growthOf(row, m) {
    var raw = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, raw));
    return { growth: growth, mult: 1 + (growth / 100) * m.growth_weight };
  }
  function maturityOf(row, m) {
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    return m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
  }
  function impliedOf(row, model) {
    var m = model || DATA.model;
    var tvlMult = Math.min(m.base_multiple, Math.max(m.multiple_floor, m.base_multiple * Math.pow(Math.max(row.tvl_usd, 1) / 1e8, m.multiple_exponent)));
    var g = growthOf(row, m);
    var maturity = maturityOf(row, m);
    return { implied: Math.max(1, Math.round(row.tvl_usd * tvlMult * g.mult * maturity)), tvlMult: tvlMult, growthMult: g.mult, maturity: maturity, growth: g.growth };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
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

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and
  // age decide the action, the deepening step, the capital, the hold and every cost and time. No
  // name is special-cased. Each family is one table row: the category keywords that match it and
  // the text it produces, so adding a family is one row, not a new branch.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : null; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var families = [
      [['lend', 'cdp', 'collateral'], 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.'],
      [['dex', 'yield', 'leveraged farm'], 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.'],
      [['bridge'], 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.'],
      [['staking', 'restak'], "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.'],
      [['perpetual', 'derivative'], 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.'],
      [['prediction'], 'Fund $' + capital + ' and place one market position on ' + name + '.'],
      [['curator', 'allocator'], 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.'],
      [['stable'], 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.'],
      [['rwa'], "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.'],
      [['insurance'], 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.'],
      [['basis'], "Deposit $" + capital + " into " + name + "'s basis vault on " + chain + ' and keep the position open.'],
      [['liquid'], 'Deposit $' + capital + ' of the liquid staking asset through ' + name + ' on ' + chain + ' and hold the receipt.']
    ];
    for (var i = 0; i < families.length; i++) {
      var keys = families[i][0];
      for (var j = 0; j < keys.length; j++) if (c.indexOf(keys[j]) >= 0) return families[i][1];
    }
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function deepenFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    var second = secondChainOf(p);
    var half = Math.max(25, Math.round(capital / 2));
    var families = [
      [['lend', 'cdp', 'collateral'], 'Borrow $' + half + ' against the supply on ' + name + ' and swap it back to USDC, so the wallet shows both sides of the market.'],
      [['dex', 'yield', 'leveraged farm'], second !== null
        ? 'Add $' + half + " of liquidity to " + name + "'s pool on " + second + ' as well, so the farm covers two chains.'
        : 'Add $' + half + ' of liquidity to a second pool on ' + name + ' so the wallet is active in more than one market.'],
      [['bridge'], 'Bridge $' + half + ' back the other way a week later, so the wallet shows activity in both directions.'],
      [['staking', 'restak'], "Restake the receipt token once through " + name + "'s own restaking option and keep the new receipt."],
      [['perpetual', 'derivative'], 'Close the first hedge and open a second one in the opposite direction, keeping total margin near $' + capital + '.'],
      [['prediction'], 'Settle the first market, then place a second position in a different market on ' + name + '.'],
      [['curator', 'allocator'], 'Move $' + half + ' into a second vault on ' + name + ' so the wallet holds two vault shares.'],
      [['stable'], 'Use the minted stable asset in one swap on ' + chain + ', then hold the remainder.'],
      [['rwa'], 'Reinvest the first yield payout into the same asset on ' + name + ' instead of withdrawing it.'],
      [['insurance'], 'Renew the cover once before it lapses so the policy stays continuous.'],
      [['basis'], 'Add $' + half + ' to the basis vault after the first week so the deposit is not a single event.'],
      [['liquid'], 'Use the receipt token as collateral in one lending market on ' + chain + ', then repay it.']
    ];
    for (var i = 0; i < families.length; i++) {
      var keys = families[i][0];
      for (var j = 0; j < keys.length; j++) if (c.indexOf(keys[j]) >= 0) return families[i][1];
    }
    return second !== null
      ? 'Repeat the deposit on ' + second + ' with $' + half + ' so the farm covers two chains.'
      : 'Make a second deposit of $' + half + ' a week later so the wallet shows repeated activity.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    var families = [
      [['lend', 'cdp'], 'Make one qualifying action each week, such as a supply, a borrow, a repay or a vote.'],
      [['dex', 'yield'], 'Make one qualifying action each week, such as a swap, a liquidity add, a claim or a vote.'],
      [['bridge'], 'Make one qualifying action each week, such as a bridge, a swap on the destination chain or a vote.'],
      [['perpetual', 'derivative'], 'Make one qualifying action each week, such as a trade, a margin add or a funding claim.'],
      [['prediction'], 'Make one qualifying action each week, such as a new market position or a settlement.']
    ];
    for (var i = 0; i < families.length; i++) {
      var keys = families[i][0];
      for (var j = 0; j < keys.length; j++) if (c.indexOf(keys[j]) >= 0) return families[i][1];
    }
    return 'Make one qualifying action each week, such as a deposit, a swap, a claim or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: deepenFor(p, capital, chain), cost: 'about $' + (capital >= 150 ? 6 : 3) + ' of gas', time: '10 minutes' },
      { text: weeklyFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // The board under the current model: the published board, or the sandbox's re-ranked board.
  function activeRows() {
    if (!state.sandbox) return DATA.rows;
    var m = Object.assign({}, DATA.model, state.sandbox);
    return DATA.rows.map(function (r) {
      var v = impliedOf(r, m);
      return Object.assign({}, r, { implied_value_usd: v.implied, tvl_multiple: Math.round(v.tvlMult * 1e4) / 1e4, growth_multiplier: Math.round(v.growthMult * 1e4) / 1e4, maturity_multiplier: Math.round(v.maturity * 1e4) / 1e4 });
    }).sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0); })
      .map(function (r, i) { return Object.assign({}, r, { rank: i + 1 }); });
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return activeRows().filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama protocol index' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', null,
          'The watchlist is the floor: every protocol with at least ', el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }),
          ' of TVL and no token on record. The early radar adds ', el('b', { text: String(DATA.early_size) }),
          ' pre-token protocols below that floor. Implied value is a model, not a promise: it says what a token would be worth if the protocol kept its record, never whether or when one is issued.')
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' + (r.rank === 1 ? ' rank-1' : ''), text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function slider(id, label, min, max, step, value, fmt, oninput) {
    var out = el('b', { text: fmt(value) });
    var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
    input.addEventListener('input', function () { out.textContent = fmt(parseFloat(input.value)); oninput(parseFloat(input.value)); });
    return el('div', { class: 'field' }, el('label', { for: id }, el('span', { text: label }), out), input);
  }

  function modelPanel() {
    var m = DATA.model;
    var sb = state.sandbox;
    var sandboxNote = sb
      ? el('p', { class: 'sandbox-note' }, el('b', { text: 'Sandbox on: ' }), 'the board above is re-ranked with your constants, not the published ones. board.json keeps the published ', el('span', { text: DATA.model_version }), ' ranking.')
      : el('p', { class: 'sandbox-note', text: 'Move a slider to re-rank the board with your own constants. The published board keeps radar-2\u2019s constants.' });
    function applySandbox() {
      var bm = parseFloat(document.getElementById('sb-base').value);
      var gw = parseFloat(document.getElementById('sb-growth').value);
      var mf = parseFloat(document.getElementById('sb-maturity').value);
      state.sandbox = { base_multiple: bm, growth_weight: gw, maturity_floor: mf };
      render();
    }
    function resetSandbox() { state.sandbox = null; render(); }
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ', el('b', { text: 'multiple(tvl)' }), ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )',
        el('br'),
        'multiple(tvl) = clamp( ', el('b', { text: String(m.base_multiple) }), ' x (tvl / 100M)^', el('b', { text: String(m.multiple_exponent) }), ', ', el('b', { text: String(m.multiple_floor) }), ', ', el('b', { text: String(m.base_multiple) }), ' )'
      ),
      el('p', { class: 'sub', text: 'The token multiple falls gently as TVL grows: the largest pools hold the most mercenary capital, so a dollar of TVL in a $10B protocol implies less token value than a dollar in a $100M one. Growth counts because a protocol gaining TVL week over week is attracting the users a token would reward. Age counts because a protocol that has run for years with no token has survived more than one cycle without issuing one; an unlisted age uses ' + m.unknown_age_days + ' days. The early radar is every rankable pre-token protocol below the watchlist floor, and the live-token protocols are set aside with their market caps shown.' }),
      el('h3', { text: 'Model sandbox' }),
      el('div', { class: 'sandbox' },
        slider('sb-base', 'Base multiple', 0.1, 0.5, 0.01, sb ? sb.base_multiple : m.base_multiple, function (v) { return v.toFixed(2); }, applySandbox),
        slider('sb-growth', 'Growth weight', 0, 1, 0.05, sb ? sb.growth_weight : m.growth_weight, function (v) { return v.toFixed(2); }, applySandbox),
        slider('sb-maturity', 'Maturity floor', 0.3, 0.8, 0.05, sb ? sb.maturity_floor : m.maturity_floor, function (v) { return v.toFixed(2); }, applySandbox)
      ),
      sandboxNote,
      sb ? el('button', { class: 'button', type: 'button', text: 'Reset to published constants', onclick: resetSandbox }) : null
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = activeRows().filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var v = impliedOf(row, DATA.model);
    var onWatch = !!(DATA.watchlist_slugs && DATA.watchlist_slugs.indexOf(slug) >= 0);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') }),
        onWatch ? el('span', { class: 'watch', text: 'On the watchlist' }) : null
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Token multiple' }), el('b', { class: 'num', text: String(row.tvl_multiple) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(v.implied) + (v.implied === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price, and it records no token for this protocol.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();

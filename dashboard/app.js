// Token Radar's dashboard, radar-3. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, filters, a per-protocol detail view with the model's own inputs,
// the comparables behind the fit, and the protocol's farm plan. No network: every byte it shows
// is in data.js. The page recomputes each row's implied value from the snapshot figures with the
// fitted constants below, so the page's code and board.json carry the same arithmetic.
//
// The fitted model (measured offline from the snapshot; the constants are rounded to four decimals,
// the same rounding main.ts ships, so Node and this page agree to the dollar):
//   value-if-launched = exp(9.1915 + 0.3870 x ln(tvl_usd) + category offset)
//   odds = P(token in the next 12 months | no token yet), from a logistic fit on the 645 dated
//     protocols: sigmoid(-3.4365 + 0.5966 x age_years + 0.1285 x ln(tvl_usd) + 6.5275 x category rate)
//   implied = round(value-if-launched x odds); P25-P75 = value x exp(+/-0.674 x 1.7145) x odds.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchlist: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null, deposit: 1000, weeks: null };

  // The fitted constants, identical to lib/model.ts. Category offsets for the size curve (shrunk,
  // weight n/(n+5)) and category token-rate deviations for the odds (shrunk, weight n/(n+10)).
  // A category the tables do not name scores 0.
  var VALUE = {
    intercept: 9.1915, slope: 0.3870, sigma: 1.7145,
    offsets: {
      'AI Agents': 0.0232, 'Basis Trading': 0.757, 'CDP': -0.3333, 'Chain': 0.3891,
      'Collateral Management': 0.613, 'Cross Chain Bridge': 0.3433, 'DOR': -0.0636,
      'Decentralized AI': 0.4326, 'Derivatives': 0.4055, 'Dexs': 0.1475,
      'Dual-Token Stablecoin': -0.1947, 'Indexes': 0.0537, 'Launchpad': 0.0981,
      'Lending': -0.64, 'Leveraged Farming': 0.0908, 'Liquidity Manager': -0.5254,
      'NFT Marketplace': 0.2799, 'Onchain Capital Allocator': -0.2329, 'Options': 0.2172,
      'Payments': -0.3216, 'Prediction Market': 1.1252, 'Privacy': 0.6057, 'RWA': 0.2675,
      'Restaking': 0.208, 'Risk Curators': 0.3672, 'Staking Pool': -0.624,
      'Token Locker': 0.4169, 'Yield Aggregator': -0.421, 'Yield': -0.4019
    }
  };
  var ODDS = {
    intercept: -3.4365, age: 0.5966, lntvl: 0.1285, cat: 6.5275,
    rates: {
      'AI Agents': 0.0822, 'Anchor BTC': -0.002, 'Basis Trading': 0.0759, 'Bridge': -0.0391,
      'CDP Manager': 0.0448, 'CDP': -0.0229, 'CEX': -0.2058, 'Canonical Bridge': -0.0296,
      'CeDeFi': -0.0401, 'Chain': -0.0357, 'Collateral Management': 0.0448,
      'Collateral Markets': -0.0461, 'Cross Chain Bridge': 0.1224, 'Crypto Card Issuer': 0.0448,
      'DOR': 0.0448, 'Decentralized AI': 0.0448, 'Decentralized BTC': -0.0401,
      'Derivatives': -0.0503, 'Dexs': 0.1531, 'Dual-Token Stablecoin': -0.0401,
      'Farm': -0.0357, 'Governance Incentives': -0.0012, 'Indexes': 0.0448,
      'Insurance': -0.0461, 'Interest Rate Derivatives': -0.0461, 'Launchpad': 0.1409,
      'Lending': 0.214, 'Leveraged Farming': 0.031, 'Liquid Restaking': 0.0756,
      'Liquid Staking': -0.0246, 'Liquidity Manager': 0.0265, 'NFT Marketplace': 0.0448,
      'OTC Marketplace': -0.0461, 'Onchain Capital Allocator': -0.163, 'Options Vault': -0.0461,
      'Options': 0.0822, 'Payments': 0.0822, 'Prediction Market': -0.0401, 'Privacy': 0.0369,
      'RWA': 0.0063, 'Reserve Currency': 0.0448, 'Restaked BTC': -0.0401,
      'Restaking': 0.0599, 'Risk Curators': -0.3015, 'Stablecoin Issuer': 0.0448,
      'Stablecoin Wrapper': -0.0845, 'Staking Pool': -0.0535, 'Synthetics': 0.0822,
      'Token Locker': 0.1643, 'Uncollateralized Lending': -0.0461,
      'Yield Aggregator': -0.0874, 'Yield': 0.0063
    }
  };
  var FARM = { share: 0.10, farmers: 10000, typical: 1000, carry: 0.04, perHour: 25 };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var sign = n < 0 ? '-$' : '$';
    return sign + Math.abs(n).toFixed(2);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtOdds(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return Math.round(n * 100) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + n.toFixed(2); }
  function sigmoid(z) { return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z)))); }

  // The model in three functions: the page recomputes a row from the snapshot figures and checks
  // the numbers board.json carries, so the page's code and the board's data are visibly the same
  // arithmetic. value = exp(intercept + slope x ln(tvl) + category offset); odds is the fitted
  // 12-month chance from the logistic; implied = round(value x odds).
  function valueOf(row) {
    var off = row.category === null ? 0 : (VALUE.offsets[row.category] || 0);
    var pred = VALUE.intercept + VALUE.slope * Math.log(row.tvl_usd) + off;
    var value = Math.exp(pred);
    var spread = Math.exp(0.674 * VALUE.sigma);
    return { value: value, lo: value / spread, hi: value * spread, multiple: value / row.tvl_usd, offset: off };
  }
  function oddsOf(row) {
    var ageY = Math.min(((row.age_days === null || row.age_days === undefined) ? 365 : row.age_days) / 365.25, 8);
    var rate = row.category === null ? 0 : (ODDS.rates[row.category] || 0);
    var shareAt = function (a) {
      return sigmoid(ODDS.intercept + ODDS.age * a + ODDS.lntvl * Math.log(row.tvl_usd) + ODDS.cat * rate);
    };
    var atAge = shareAt(ageY);
    var atAge1 = shareAt(Math.min(ageY + 1, 9));
    var odds = Math.max(0, Math.min(1, (atAge1 - atAge) / (1 - atAge)));
    return { odds: odds, atAge: atAge, atAge1: atAge1, rate: rate };
  }
  function impliedOf(row) {
    var v = valueOf(row);
    var o = oddsOf(row);
    return { implied: Math.max(1, Math.round(v.value * o.odds)), lo: Math.max(1, Math.round(v.lo * o.odds)), hi: Math.max(1, Math.round(v.hi * o.odds)), value: v, odds: o };
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function gasFor(chain) { return chain === 'Ethereum' ? 12 : chain === 'Solana' ? 1 : 3; }
  // One farm position's economics at a deposit and a horizon in weeks: the expected airdrop (the
  // airdrop's share of implied value, split among the model's farmers, scaled by deposit against
  // the typical position), minus gas and carry. Weeks null means the row's own hold.
  function economicsOf(row, deposit, weeks) {
    var chain = row.chains && row.chains.length > 0 ? row.chains[0] : 'other';
    var hold = weeks === null || weeks === undefined ? holdDaysFor(row.age_days) : weeks * 7;
    var wks = Math.max(1, Math.ceil(hold / 7));
    var gas = gasFor(chain) * (1 + wks);
    var carry = deposit * FARM.carry * (hold / 365);
    var drop = (row.implied_value_usd * FARM.share * (deposit / FARM.typical)) / FARM.farmers;
    var net = drop - gas - carry;
    var hours = 0.25 + wks * (10 / 60) + 10 / 60;
    var perHour = net / hours;
    return {
      drop: drop, gas: gas, carry: carry, net: net, hours: hours, perHour: perHour,
      verdict: perHour >= FARM.perHour ? 'FARM' : net > 0 ? 'THIN' : 'SKIP', hold: hold, weeks: wks
    };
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

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function gasTotal(p) {
    var hold = holdDaysFor(p.age_days);
    return gasFor(chainOf(p)) * (1 + Math.max(1, Math.ceil(hold / 7)));
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s basis vault on " + chain + ' and keep the position open.';
    if (c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s highest-TVL farm on " + chain + ' and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Borrow a small amount against the deposit once, then repay it, so the wallet shows both sides of the market.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0) return 'Swap a small amount through the pool once a week so the wallet shows trading activity as well as liquidity.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a small amount back or to a second chain once a week so the wallet shows repeat use.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Open and close one small position each week, keeping the margin deposit in place.';
    if (c.indexOf('prediction') >= 0) return 'Settle one market position each week rather than leaving a single bet open.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Check the staking rewards page once a week and restake or claim only from the protocol's own link.";
    return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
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
    var gas = gasFor(chain);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $' + gas + ' of gas for the first transaction on ' + chain, time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: weeklyFor(p), cost: 'about $' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Check whether ' + p.name + ' runs a points program, and if it does, confirm your points on its own page once a week.', cost: 'no fee to check', time: '5 minutes a week' },
      { text: "Before you withdraw, open the protocol's own rewards page and claim only from the link it publishes; never pay anyone to claim for you.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }
  /** The whole farm's cost: the capital, plus one setup transaction and one a week for the hold. */
  function farmTotal(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return { capital: capital, gas: gasTotal(p), weeks: Math.max(1, Math.ceil(hold / 7)), hold: hold };
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlist = true;
    if (params.get('tab') === 'live') state.tab = 'live';
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlist) params.set('watchlist', '1');
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watchlist && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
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
      else if (key === 'odds') { av = a.odds_12m; bv = b.odds_12m; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function tvlRankOf(row) {
    var sorted = DATA.rows.slice().sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    for (var i = 0; i < sorted.length; i++) if (sorted[i].slug === row.slug) return i + 1;
    return null;
  }
  function verdictCounts(deposit, weeks) {
    var counts = { FARM: 0, THIN: 0, SKIP: 0 };
    DATA.rows.forEach(function (r) { counts[economicsOf(r, deposit, weeks).verdict]++; });
    return counts;
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama protocol index' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    var vc = DATA.verdict_counts;
    var v = DATA.validation;
    return el('section', { class: 'lede' },
      el('h1', { text: 'Which pre-token protocol is worth farming next?' }),
      el('p', null,
        'Every protocol with at least ', el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }),
        ' of TVL and no token on record is on the board — all ', el('b', { text: String(DATA.watchlist_size) }),
        ' watchlist protocols, plus ', el('b', { text: String(DATA.early_size) }),
        ' early rows below the floor — ranked by implied value: what its token would be worth if it launched, times the fitted chance it launches in the next 12 months. ',
        el('b', { text: 'Implied value is a model, not a promise, and no token is predicted.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Value miss, held out' }), el('b', { text: 'x' + v.value_med_miss_x }), el('small', { text: 'median miss; RMSE ' + v.value_rmse + ' log points' })),
        el('div', { class: 'fact' }, el('span', { text: 'Range holds' }), el('b', { text: Math.round(v.value_coverage * 100) + '%' }), el('small', { text: 'P25–P75 holds the true value; 50% nominal' })),
        el('div', { class: 'fact' }, el('span', { text: 'Token odds, AUC' }), el('b', { text: String(v.odds_auc) }), el('small', { text: 'Brier ' + v.odds_brier + ' vs base ' + v.odds_base_brier })),
        el('div', { class: 'fact' }, el('span', { text: 'Terms kept' }), el('b', { text: '2/5 · 3/4' }), el('small', { text: 'value · odds; placebos rejected' })),
        el('div', { class: 'fact' }, el('span', { text: 'Worth farming' }), el('b', { text: vc.FARM + ' FARM' }), el('small', { text: vc.THIN + ' THIN · ' + vc.SKIP + ' skip at a $1,000 deposit' })),
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('small', { text: DATA.board_size + ' rows · ' + DATA.live_size + ' live set aside' }))
      )
    );
  }

  function spotlight() {
    var top5 = DATA.rows.slice(0, 5);
    var max = top5[0].implied_value_usd || 1;
    return el('section', { class: 'spot' },
      el('h2', { text: 'Top 5 by implied value' }),
      el('div', { class: 'spot-grid' }, top5.map(function (r) {
        return el('button', { type: 'button', class: 'card', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'rank', text: 'Rank ' + r.rank }),
          el('b', { class: 'name', text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · TVL ' + fmtUsd(r.tvl_usd) }),
          el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'sub', text: 'odds ' + fmtOdds(r.odds_12m) + ' · ' + r.verdict + ' ' + fmtMoney(r.net_per_hour_usd) + '/h' }),
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(6, Math.round((r.implied_value_usd / max) * 100)) + '%' }))
        );
      }))
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chain.addEventListener('change', function () { state.chain = chain.value; writeHash(); render(); });
    var wl = el('input', { type: 'checkbox', id: 'watchlist', checked: state.watchlist ? 'checked' : null });
    wl.addEventListener('change', function () { state.watchlist = wl.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var sort = el('select', { id: 'sort', 'aria-label': 'Sort the board' },
      [['implied', 'Implied value'], ['odds', 'Token odds'], ['tvl', 'TVL'], ['growth', '7-day growth'], ['age', 'Age'], ['name', 'Name']].map(function (o) {
        return el('option', { value: o[0], text: 'Sort: ' + o[1], selected: state.sort === o[0] ? 'selected' : null });
      })
    );
    sort.addEventListener('change', function () { state.sort = sort.value; state.dir = state.sort === 'name' ? 1 : -1; writeHash(); render(); });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('label', { class: 'field check', for: 'watchlist' }, wl, 'Watchlist only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('div', { class: 'field' }, el('label', { for: 'sort', text: 'Sort' }), sort),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sandbox() {
    var counts = verdictCounts(state.deposit, state.weeks);
    var depButtons = [250, 1000, 5000, 25000].map(function (d) {
      return el('button', { type: 'button', 'aria-pressed': state.deposit === d ? 'true' : 'false', text: '$' + d.toLocaleString('en-US'), onclick: function () { state.deposit = d; render(); } });
    });
    var weeks = el('select', { id: 'weeks', 'aria-label': 'Farm horizon in weeks' },
      [[null, 'Each row\u2019s own hold'], [4, '4 weeks'], [8, '8 weeks'], [12, '12 weeks'], [26, '26 weeks']].map(function (o) {
        return el('option', { value: o[0] === null ? '' : String(o[0]), text: o[1], selected: (state.weeks === o[0] || (state.weeks === null && o[0] === null)) ? 'selected' : null });
      })
    );
    weeks.addEventListener('change', function () { state.weeks = weeks.value === '' ? null : Number(weeks.value); render(); });
    return el('section', { class: 'panel sandbox' },
      el('h2', { text: 'Farm sandbox — what a position is worth' }),
      el('p', { text: 'The airdrop is assumed to allocate 10% of implied value to farmers, split among 10,000 farmers, with a position\u2019s share scaling with its deposit against a $1,000 typical position. Gas is one setup transaction plus one a week; carry is 4% a year on the deposit. FARM clears $25 an hour, THIN clears its costs, SKIP does not.' }),
      el('div', { class: 'sandbox-row' },
        el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Deposit' }), el('div', { class: 'tabs' }, depButtons)),
        el('div', { class: 'field' }, el('label', { for: 'weeks', text: 'Horizon' }), weeks),
        el('span', { class: 'sandbox-count', text: 'At $' + state.deposit.toLocaleString('en-US') + ': ' + counts.FARM + ' FARM · ' + counts.THIN + ' THIN · ' + counts.SKIP + ' SKIP' })
      )
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▼' : ' ▲' }) : null
      )
    );
  }

  function verdictCell(r) {
    var e = economicsOf(r, state.deposit, state.weeks);
    var cls = e.verdict === 'FARM' ? 'verdict farm' : e.verdict === 'THIN' ? 'verdict thin' : 'verdict skip';
    return el('td', null,
      el('span', { class: cls, text: e.verdict }),
      el('div', { class: 'sub num', text: fmtMoney(e.net) + ' · ' + fmtMoney(e.perHour) + '/h' })
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false; writeHash(); render(); } })
      ));
    }
    var max = DATA.rows[0].implied_value_usd || 1;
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
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, r.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtOdds(r.odds_12m) }),
        el('td', { class: 'num', text: fmtUsd(r.value_if_launched_usd) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'sub', text: fmtUsd(r.range_lo_usd) + '–' + fmtUsd(r.range_hi_usd) })
        )),
        verdictCell(r)
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Odds are the fitted 12-month chance of a token; the range is the P25–P75 of implied value; the verdict is the farm sandbox at a $' + state.deposit.toLocaleString('en-US') + ' deposit. Select a row for its model, its comparables and its farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('odds', 'Odds 12m'),
            el('th', { scope: 'col', class: 'num', text: 'If it launches' }),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Verdict' })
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
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking; the 93 comparable ones fit the size curve.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function validationSection() {
    var v = DATA.validation;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How this is tested — measured, not claimed' }),
      el('p', null,
        el('b', { text: 'Value. ' }),
        'The size curve is fitted on ' + v.value_fit_n + ' comparable live-token protocols. Held out (5 repeats of 2-fold splits) it misses log market cap by ' + v.value_rmse + ' RMSE, a median miss of x' + v.value_med_miss_x + '; the printed P25–P75 bands hold the true value ' + Math.round(v.value_coverage * 100) + '% of the time (50% nominal). A shuffled placebo scores ' + v.value_placebo_rmse + ' against a flat baseline of ' + v.value_baseline_std + ', so the curve carries real signal.'
      ),
      el('p', null,
        el('b', { text: 'Odds. ' }),
        'The logistic is fitted on ' + v.odds_fit_n + ' dated protocols. Held out it scores AUC ' + v.odds_auc + ' and Brier ' + v.odds_brier + ' against a base-rate Brier of ' + v.odds_base_brier + '. Age and log TVL alone score AUC ' + v.odds_age_tvl_auc + '; the category rate is what lifts it to ' + v.odds_auc + '. A shuffled-label placebo scores AUC ' + v.odds_placebo_auc + '.'
      ),
      el('table', { class: 'mini' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Value term' }), el('th', { scope: 'col', text: 'Held-out RMSE' }), el('th', { scope: 'col', text: 'Kept?' }))),
        el('tbody', null,
          [['Flat multiple (predict the mean)', '2.313', 'baseline'],
            ['Size curve + shrunk category', '1.967', 'kept'],
            ['+ 7-day growth', '2.079', 'not kept'],
            ['+ Age', '2.164', 'not kept'],
            ['+ Chain count', '2.151', 'not kept'],
            ['Placebo (shuffled market cap)', '2.408', 'rejected']].map(function (row) {
            return el('tr', null, el('td', { text: row[0] }), el('td', { class: 'num', text: row[1] }), el('td', { text: row[2] }));
          })
        )
      ),
      el('table', { class: 'mini' },
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Odds term' }), el('th', { scope: 'col', text: 'Held-out AUC' }), el('th', { scope: 'col', text: 'Kept?' }))),
        el('tbody', null,
          [['Age + log TVL', '0.700', 'kept'],
            ['+ Category token rate', '0.740', 'kept'],
            ['+ 7-day growth', '0.700', 'not kept'],
            ['Placebo (shuffled labels)', '0.464', 'rejected']].map(function (row) {
            return el('tr', null, el('td', { text: row[0] }), el('td', { class: 'num', text: row[1] }), el('td', { text: row[2] }));
          })
        )
      ),
      el('p', null,
        el('b', { text: 'What the odds assume. ' }),
        'The snapshot carries no token launch dates, so the odds are fitted from current-status data: live means the protocol records a token by its current age, pre-token means censored at its current age. The 12-month odds are the fitted rise in that share over the next year, conditional on still having no token. Age and chain count were tested as value terms on all 128 live peers and also dropped. Wrapped, staked, bridged and exchange products are excluded from the value fit because their tokens do not trade like a standalone protocol\u2019s; they are still priced by the global curve.'
      )
    );
  }

  function modelPanel() {
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { text: 'Every row is scored by one fitted function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( exp(9.1915 + 0.3870 x ln(tvl_usd) + category offset) x odds12 )'
      ),
      el('p', null,
        el('b', { text: 'Value if it launches. ' }),
        'A token does not trade at the same multiple of TVL at every size: the fitted curve says a 10x bigger TVL trades at 0.41x the multiple, so the biggest protocols are not priced at a small protocol\u2019s rate. The category offset is the category\u2019s own residual from that curve, shrunk toward zero (weight n/(n+5)), so a category with few live tokens cannot set a wild multiple. The range is the fit\u2019s P25–P75: value x exp(+/-0.674 x 1.7145).'
      ),
      el('p', null,
        el('b', { text: 'Odds. ' }),
        'The odds are a logistic fit on age, log TVL and the category\u2019s token rate — the share of dated protocols in the category that record a token, shrunk toward the base rate. Older and larger protocols, and categories whose peers usually record a token, score higher odds. The snapshot records no launch dates, so the fit reads live as “token by current age” and pre-token as “censored at current age”, and the 12-month odds are the fitted rise over the next year.'
      ),
      el('p', null,
        el('b', { text: 'Honest labels. ' }),
        '\u201cNo token\u201d means the protocol\u2019s record carries no token: its market cap, CoinGecko id and symbol are all empty. A protocol on the board may still have a token its record does not carry. The board never predicts whether or when a token is issued, and its implied value is this entry\u2019s own claim, never make.fun\u2019s.'
      )
    );
  }

  function foot() {
    return el('footer', { class: 'foot' },
      el('p', { text: 'Data: DefiLlama protocol index, snapshot ' + DATA.as_of + '. ' + DATA.board_size + ' pre-token rows scored; ' + DATA.watchlist_size + ' on the watchlist, ' + DATA.early_size + ' early rows below the floor; ' + DATA.live_size + ' live-token protocols set aside.' }),
      el('p', { text: 'Farming a protocol does not guarantee an airdrop. Never pay anyone to claim for you, and never connect a wallet to a link the protocol itself did not publish.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function whyLine(row) {
    var tvlRank = tvlRankOf(row);
    var parts = [];
    parts.push('TVL ' + fmtUsd(row.tvl_usd) + (tvlRank ? ', the ' + tvlRank + (tvlRank === 1 ? 'st' : tvlRank === 2 ? 'nd' : tvlRank === 3 ? 'rd' : 'th') + ' largest on the board' : ''));
    parts.push(row.change_7d === null ? 'no seven-day growth reported' : 'seven-day growth ' + fmtPct(row.change_7d));
    parts.push(row.age_days === null ? 'listed date unreported' : 'listed ' + fmtAge(row.age_days) + ' ago with no token on record');
    parts.push('its category\u2019s fitted multiple is ' + fmtMult(row.fitted_multiple) + ' of TVL (offset ' + (row.category_offset >= 0 ? '+' : '') + row.category_offset.toFixed(2) + ')');
    parts.push('its 12-month token odds are ' + fmtOdds(row.odds_12m) + ' (category rate ' + (row.odds_category_rate >= 0 ? '+' : '') + row.odds_category_rate.toFixed(2) + ')');
    return parts.join('; ') + '.';
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var total = farmTotal(row);
    var rec = impliedOf(row);
    var e = economicsOf(row, state.deposit, state.weeks);
    var comps = (DATA.comparables && DATA.comparables[row.slug]) || [];
    var match = rec.implied === row.implied_value_usd && rec.lo === row.range_lo_usd && rec.hi === row.range_hi_usd;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'rankline', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' · on the watchlist' : ' · early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Fitted multiple' }), el('b', { class: 'num', text: fmtMult(row.fitted_multiple) })),
        el('div', null, el('span', { text: 'Value if it launches' }), el('b', { class: 'num', text: fmtUsd(row.value_if_launched_usd) })),
        el('div', null, el('span', { text: 'Token odds, 12 months' }), el('b', { class: 'num', text: fmtOdds(row.odds_12m) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
        el('div', null, el('span', { text: 'P25–P75 range' }), el('b', { class: 'num', text: fmtUsd(row.range_lo_usd) + '–' + fmtUsd(row.range_hi_usd) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Category offset' }), el('b', { class: 'num', text: (row.category_offset >= 0 ? '+' : '') + row.category_offset.toFixed(2) }))
      ),
      el('p', { class: 'why' }, el('b', { text: 'Why it ranks here: ' }), whyLine(row)),
      el('p', { class: 'why', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(rec.implied) + ' (range ' + fmtUsd(rec.lo) + '–' + fmtUsd(rec.hi) + ')' + (match ? ', the same numbers board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Verdict at a $' + state.deposit.toLocaleString('en-US') + ' deposit' }),
      el('p', { class: 'why' },
        el('span', { class: e.verdict === 'FARM' ? 'verdict farm' : e.verdict === 'THIN' ? 'verdict thin' : 'verdict skip', text: e.verdict }),
        ' Expected airdrop ' + fmtMoney(e.drop) + ' minus ' + fmtMoney(e.gas) + ' of gas and ' + fmtMoney(e.carry) + ' of carry over ' + e.hold + ' days leaves ' + fmtMoney(e.net) + ' net, ' + fmtMoney(e.perHour) + ' an hour for ' + e.hours.toFixed(2) + ' hours of work.'
      ),
      el('p', { class: 'note', text: 'Assumptions: the airdrop allocates 10% of implied value to farmers, split among 10,000 farmers, a position\u2019s share scaling with its deposit against a $1,000 typical position; carry is 4% a year. Change the deposit or horizon in the farm sandbox to reprice every row.' })
    ));
    if (comps.length > 0) {
      var tbody = el('tbody');
      comps.forEach(function (c) {
        tbody.appendChild(el('tr', null,
          el('td', null, el('b', { text: c.name })),
          el('td', { class: 'num', text: fmtUsd(c.mcap_usd) }),
          el('td', { class: 'num', text: fmtUsd(c.tvl_usd) }),
          el('td', { class: 'num', text: fmtMult(c.multiple) })
        ));
      });
      dialog.appendChild(el('section', { class: 'detail-section' },
        el('h3', { text: 'Live tokens in ' + (row.category || 'this category') + ' — where the fit\u2019s category offset comes from' }),
        el('table', { class: 'mini' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'mcap / TVL' }))),
          tbody
        ),
        el('p', { class: 'note', text: 'These tokens already trade; their market caps are facts from the snapshot, and their residuals from the size curve set this category\u2019s offset.' })
      ));
    }
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      })),
      el('p', { class: 'total' }, 'All in: about ', el('b', { text: '$' + total.capital + ' of capital' }), ' plus roughly ', el('b', { text: '$' + total.gas + ' of gas' }), ' over ' + total.hold + ' days (' + total.weeks + ' weekly actions). Farming does not guarantee a token or an airdrop.')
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
    shell.appendChild(spotlight());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') {
      shell.appendChild(sandbox());
      shell.appendChild(boardTable());
      shell.appendChild(validationSection());
      shell.appendChild(modelPanel());
    } else {
      shell.appendChild(liveTable());
    }
    shell.appendChild(foot());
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

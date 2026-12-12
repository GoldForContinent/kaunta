// Owner dashboard: a single pull of everything needed to render the live view.

import { json } from './util.js';
import { subOf, pourMlOf, isKeg } from './sync.js';

// Convert one sale row back into stock units (bottles, packs or full barrels).
// drinks.cost is always the buying price for one of those units.
function saleStockUnits(info, s) {
  if (!info) return 0;
  const raw = pourMlOf(info, s.size, s.qty);
  if (isKeg(info)) return raw / Math.max(1, +info.barrelMl || 50000);
  return raw / Math.max(1, +info.size || 1);
}

export async function summaryHandler({ DB }, ctx, q) {
  // The merged shell gates Owner mode in the UI; enforce it here too.
  if (!ctx.user || ctx.user.role !== 'owner') return json({ error: 'Owner only' }, 403);
  const barId = ctx.bar.id;
  const now = Date.now();
  const from = Math.min(now, Math.max(0, parseInt(q.get('from')) || 0) || 0);
  const until = Math.min(now, Math.max(0, parseInt(q.get('until')) || 0) || now) || now;
  const tzMin = parseInt(q.get('tz')) || 0;

  const sub = await subOf(DB, barId);

  const [totRows, debts, drinks, salesRes, meta, regsRes, restocksRes, wasteRes, shiftsRes, stocktakesRes, takeAggRes] = await Promise.all([
    DB.prepare(`SELECT pay,
                  COALESCE(SUM(CASE WHEN price > 0 THEN price ELSE 0 END),0) AS s,
                  COALESCE(SUM(CASE WHEN price < 0 THEN -price ELSE 0 END),0) AS refunds,
                  COUNT(*) AS n,
                  COALESCE(SUM(CASE WHEN price < 0 THEN 1 ELSE 0 END),0) AS refund_n
                FROM sales
                WHERE bar_id = ? AND t >= ? AND t <= ? AND drink NOT IN ('_pay','_deni') GROUP BY pay`)
      .bind(barId, from, until).all(),
    DB.prepare('SELECT name, amount FROM debts WHERE bar_id = ? AND amount > 0 ORDER BY amount DESC LIMIT 200').bind(barId).all(),
    DB.prepare('SELECT * FROM drinks WHERE bar_id = ? ORDER BY name').bind(barId).all(),
    DB.prepare(`SELECT id, t, drink, size, qty, price, pay, who, uid, staff, round FROM sales
                WHERE bar_id = ? AND t >= ? AND t <= ? AND drink NOT IN ('_pay','_deni') ORDER BY id DESC LIMIT 4000`)
      .bind(barId, from, until).all(),
    DB.prepare('SELECT open FROM bar_meta WHERE bar_id = ?').bind(barId).first(),
    DB.prepare('SELECT name, cnt FROM regs WHERE bar_id = ? ORDER BY cnt DESC LIMIT 10').bind(barId).all(),
    DB.prepare('SELECT drink, qty, t FROM restocks WHERE bar_id = ? AND t >= ? ORDER BY t ASC LIMIT 500').bind(barId, from).all(),
    DB.prepare('SELECT drink, qty, t FROM waste WHERE bar_id = ? AND t >= ? ORDER BY t ASC LIMIT 500').bind(barId, from).all(),
    DB.prepare('SELECT * FROM shifts WHERE bar_id = ? ORDER BY open_at DESC LIMIT 20').bind(barId).all(),
    DB.prepare('SELECT * FROM stocktakes WHERE bar_id = ? ORDER BY t DESC LIMIT 20').bind(barId).all(),
    DB.prepare(`SELECT drink, COALESCE(SUM(price),0) AS s FROM sales
                WHERE bar_id = ? AND t > ? AND t <= ? AND drink NOT IN ('_pay','_deni') GROUP BY drink`)
      .bind(barId, from, until).all(),
  ]);

  // Ledger since the most recent stock-take (used by the stock-take card).
  const lastTake = (stocktakesRes.results || [])[0] || null;
  const takeSince = lastTake ? lastTake.t : from;
  const takeAgg = {};
  if (takeSince > from) {
    const r2 = await DB.prepare(`SELECT drink, COALESCE(SUM(price),0) AS s FROM sales
                WHERE bar_id = ? AND t > ? AND t <= ? AND drink NOT IN ('_pay','_deni') GROUP BY drink`)
      .bind(barId, takeSince, until).all();
    r2.results.forEach((x) => { takeAgg[x.drink] = x.s; });
  } else {
    (takeAggRes.results || []).forEach((x) => { takeAgg[x.drink] = x.s; });
  }

  /* Owner comps left the shelf but no money was collected. Expose their value and
     shelf units so the stock-take card can excuse them on both sides of the check. */
  const ownerTakeAgg = {}, ownerTakeUnits = {};
  const ownerInfo = {};
  (drinks.results || []).forEach((d) => { ownerInfo[d.id] = d; });
  const ownerRows = (await DB.prepare("SELECT drink, price, size, qty FROM sales WHERE bar_id = ? AND t > ? AND t <= ? AND drink NOT IN ('_pay','_deni') AND pay = 'owner'").bind(barId, takeSince, until).all()).results || [];
  ownerRows.forEach((s) => {
    ownerTakeAgg[s.drink] = (ownerTakeAgg[s.drink] || 0) + (s.price || 0);
    const info = ownerInfo[s.drink];
    const raw = ((s.price || 0) < 0 ? -1 : 1) * pourMlOf(info, s.size, s.qty);
    const shelf = isKeg(info) ? raw : raw / Math.max(1, +info?.size || 1);
    ownerTakeUnits[s.drink] = (ownerTakeUnits[s.drink] || 0) + shelf;
  });

  // Returns are stored as negative sale rows. Keep them out of the headline
  // collection figures (never show a bare negative) and report them separately.
  const RET_KEY = { cash: 'returnsCash', mpesa: 'returnsMpesa', deni: 'returnsDeni' };
  const totals = { cash: 0, mpesa: 0, deni: 0, owner: 0, count: 0, returns: 0, returnsCash: 0, returnsMpesa: 0, returnsDeni: 0, returnsCount: 0 };
  (totRows.results || []).forEach((r) => {
    const pay = String(r.pay || '');
    const refund = Math.max(0, r.refunds || 0);
    const refundN = Math.max(0, r.refund_n || 0);
    if (pay === 'owner') {
      // Owner comps are not collected money and are not refunds to a customer.
      totals.owner = Math.max(0, (r.s || 0) - refund);
      return;
    }
    if (RET_KEY[pay]) totals[RET_KEY[pay]] += refund;
    totals.returns += refund;
    totals.returnsCount += refundN;
    if (pay === 'cash' || pay === 'mpesa' || pay === 'deni') {
      totals[pay] = Math.max(0, (r.s || 0) - refund);
      totals.count += Math.max(0, (r.n || 0) - refundN);
    }
  });
  totals.total = totals.cash + totals.mpesa;

  const drinkMap = new Map((drinks.results || []).map((d) => [d.id, d]));
  const salesRaw = salesRes.results || [];
  const sales = salesRaw.slice().reverse();

  /* ---- Cost of goods sold and gross profit -------------------------------
     A sale carries the serving size, so convert it back into stock units and
     multiply by the current buying cost. Owner comps move stock but earn no
     money: their cost is included, their price is not revenue. Returns are
     negative sale rows, so they credit the cost back automatically. */
  const profitMap = new Map();
  const uncostedSold = new Set();
  salesRaw.forEach((s) => {
    const d = drinkMap.get(s.drink);
    if (!d) return;
    const sign = (s.price || 0) < 0 ? -1 : 1;
    const units = saleStockUnits(d, s) * sign;
    const cost = Math.max(0, +d.cost || 0);
    let p = profitMap.get(d.id);
    if (!p) {
      p = { id: d.id, name: d.name, revenue: 0, cogs: 0, units: 0, cost_known: cost > 0 };
      profitMap.set(d.id, p);
    }
    if (String(s.pay || '') !== 'owner') p.revenue += s.price || 0;
    if (cost > 0) {
      p.cogs += units * cost;
      p.units += units;
    } else if (sign > 0) {
      uncostedSold.add(d.name);
    }
  });
  const profitDrinks = [...profitMap.values()].map((p) => {
    const revenue = Math.round(p.revenue);
    const cogs = Math.round(p.cogs);
    const profit = revenue - cogs;
    return {
      id: p.id, name: p.name, revenue, cogs, profit,
      margin: p.cost_known && revenue > 0 ? Math.round((profit / revenue) * 100) : null,
      cost_known: p.cost_known,
    };
  }).sort((a, b) => b.profit - a.profit);
  // Only products with a known buying price can be reconciled. Revenue from
  // uncosted products is left out of the headline instead of being reported as
  // pure profit, and their names are returned so the owner can fill the gap.
  const costedDrinks = profitDrinks.filter((p) => p.cost_known);
  const cogsTotal = costedDrinks.reduce((a, p) => a + p.cogs, 0);
  const profitRevenue = costedDrinks.reduce((a, p) => a + p.revenue, 0);
  const anyCost = (drinks.results || []).some((d) => (+d.cost || 0) > 0);
  totals.revenue_for_profit = profitRevenue;
  totals.cogs = cogsTotal;
  totals.gross_profit = Math.round(profitRevenue - cogsTotal);
  totals.profit_margin = profitRevenue > 0 ? Math.round((totals.gross_profit / profitRevenue) * 100) : null;
  totals.costed = anyCost;
  totals.uncosted_drinks = [...uncostedSold];

  const hourly = new Array(24).fill(0);
  const hourlyKes = new Array(24).fill(0);
  const agg = {};
  const drinkAgg = {};   // drinkId -> KES recorded today (all payment methods)
  const uidAgg = {};     // staff uid -> {name, cash, mpesa, deni, n}
  const staffBucket = (s) => uidAgg[s.uid] = uidAgg[s.uid] || { name: s.staff || '', cash: 0, mpesa: 0, deni: 0, owner: 0, n: 0, returns: 0, returnsCash: 0, returnsMpesa: 0, returnsDeni: 0 };
  salesRaw.forEach((s) => {
    const isReturn = (s.price || 0) < 0;
    const isOwner = String(s.pay || '') === 'owner';
    const h = new Date(s.t + tzMin * 60000).getUTCHours();
    hourly[h] = (hourly[h] || 0) + 1;
    // Owner comps move stock but are not KES through the till.
    hourlyKes[h] = (hourlyKes[h] || 0) + (isReturn || isOwner ? 0 : s.price || 0);
    // The stock-take ledger stays net: returning a drink really does undo its sale.
    drinkAgg[s.drink] = (drinkAgg[s.drink] || 0) + (isOwner ? 0 : s.price);
    if (isReturn) {
      if (s.uid && !isOwner) {
        const o = staffBucket(s);
        const amt = Math.abs(s.price || 0);
        o.returns = (o.returns || 0) + amt;
        const rk = RET_KEY[String(s.pay || '')];
        if (rk) o[rk] = (o[rk] || 0) + amt;
      }
      return;
    }
    agg[s.drink] = (agg[s.drink] || 0) + (isOwner ? 0 : s.price);
    if (s.uid) {
      const o = staffBucket(s);
      o[s.pay] = (o[s.pay] || 0) + s.price;
      o.n++;
    }
  });
  Object.values(uidAgg).forEach((o) => {
    o.cash = Math.max(0, (o.cash || 0) - (o.returnsCash || 0));
    o.mpesa = Math.max(0, (o.mpesa || 0) - (o.returnsMpesa || 0));
    o.deni = Math.max(0, (o.deni || 0) - (o.returnsDeni || 0));
  });
  const top = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([id, v]) => ({ id, name: drinkMap.get(id)?.name || '?', value: v }));

  const feed = sales.slice(-500).reverse().map((s) => {
    const d = drinkMap.get(s.drink);
    return {
      t: s.t, drink: s.drink, name: d ? d.name : s.drink, size: s.size, qty: s.qty,
      price: s.price, amount: Math.abs(s.price || 0), isReturn: (s.price || 0) < 0,
      pay: s.pay, who: s.who, uid: s.uid, staff: s.staff, dname: d ? d.name : '',
      round: s.round || '', id: s.id,
    };
  });

  // Per-shift totals (who sold what, inside each open/closed shift window).
  const parseCounts = (raw) => { try { return JSON.parse(raw || '{}'); } catch (e) { return {}; } };
  const shifts = (shiftsRes.results || []).map((sh) => {
    const end = sh.close_at || now;
    const mine = salesRaw.filter((s) => s.t >= sh.open_at && s.t <= end);
    const totals = { cash: 0, mpesa: 0, deni: 0, owner: 0, n: 0, returns: 0, returnsCash: 0, returnsMpesa: 0, returnsDeni: 0 };
    mine.forEach((s) => {
      const isOwner = String(s.pay || '') === 'owner';
      if ((s.price || 0) < 0) {
        if (isOwner) return;
        const amt = Math.abs(s.price || 0);
        totals.returns += amt;
        const rk = RET_KEY[String(s.pay || '')];
        if (rk) totals[rk] += amt;
        return;
      }
      totals[s.pay] = (totals[s.pay] || 0) + s.price;
      totals.n++;
    });
    Object.keys(RET_KEY).forEach((p) => { totals[p] = Math.max(0, totals[p] - totals[RET_KEY[p]]); });
    return {
      id: sh.id, user_id: sh.user_id, user_name: sh.user_name,
      open_at: sh.open_at, close_at: sh.close_at,
      close_counts: parseCounts(sh.close_counts),
      stored: { cash: sh.close_cash, mpesa: sh.close_mpesa, deni: sh.close_deni },
      totals,
    };
  });

  const debtOutstanding = (debts.results || []).reduce((a, d) => a + d.amount, 0);
  const debtAgeRows = await DB.prepare("SELECT who, MAX(t) as last_t, MIN(t) as first_t, COALESCE(SUM(price),0) as total FROM sales WHERE bar_id=? AND drink='_deni' AND who<>'' GROUP BY who").bind(barId).all();
  const debtAge = {};
  (debtAgeRows.results || []).forEach((r) => { debtAge[r.who] = { last_t: r.last_t, first_t: r.first_t, total: r.total }; });
  const debtsOut = (debts.results || []).map((d) => ({ ...d, last_t: (debtAge[d.name] && debtAge[d.name].last_t) || 0, first_t: (debtAge[d.name] && debtAge[d.name].first_t) || 0 }));

  // Cash/M-Pesa that should be on hand for this window: net drink sales plus
  // debt payments received (debt_payment rows are stored as drink '_pay', pay 'cash').
  const dpRow = await DB.prepare(`SELECT pay, COALESCE(SUM(price),0) AS s, COUNT(*) AS n FROM sales WHERE bar_id = ? AND t >= ? AND t <= ? AND drink = '_pay' GROUP BY pay`).bind(barId, from, until).all();
  const debtPayments = { cash: 0, mpesa: 0, count: 0 };
  (dpRow.results || []).forEach((r) => {
    const p = String(r.pay || 'cash');
    if (p === 'mpesa') debtPayments.mpesa += Math.max(0, r.s || 0);
    else debtPayments.cash += Math.max(0, r.s || 0);
    debtPayments.count += Math.max(0, r.n || 0);
  });
  totals.debt_payments_cash = debtPayments.cash;
  totals.debt_payments_mpesa = debtPayments.mpesa;
  totals.debt_payments_count = debtPayments.count;
  totals.drawer_cash = Math.max(0, (totals.cash || 0) + debtPayments.cash);
  totals.drawer_mpesa = Math.max(0, (totals.mpesa || 0) + debtPayments.mpesa);
  totals.drawer_total = totals.drawer_cash + totals.drawer_mpesa;

  // Comparison: previous period of same length (for "is today good?" context).
  let prev = null;
  const span = Math.max(0, until - from);
  if (span > 0 && span <= 8 * 86400000) {
    const pFrom = from - span;
    const pUntil = from;
    const pRows = await DB.prepare(`SELECT pay,
        COALESCE(SUM(CASE WHEN price>0 THEN price ELSE 0 END),0) AS gross,
        COALESCE(SUM(CASE WHEN price<0 THEN -price ELSE 0 END),0) AS refunds,
        COUNT(*) AS n
      FROM sales WHERE bar_id=? AND t>=? AND t<? AND drink NOT IN ('_pay','_deni') AND pay IN ('cash','mpesa','deni') GROUP BY pay`)
      .bind(barId, pFrom, pUntil).all();
    const p = { cash: 0, mpesa: 0, deni: 0, total: 0, count: 0 };
    (pRows.results || []).forEach((r) => {
      const pay = String(r.pay || '');
      const net = Math.max(0, (r.gross || 0) - Math.max(0, r.refunds || 0));
      if (pay === 'cash' || pay === 'mpesa' || pay === 'deni') { p[pay] = net; p.count += Math.max(0, (r.n || 0)); }
    });
    p.total = p.cash + p.mpesa;
    prev = { from: pFrom, until: pUntil, totals: p };
  }

  return json({
    ok: true,
    bar: { id: ctx.bar.id, name: ctx.bar.name, slug: ctx.bar.slug, join_code: ctx.bar.join_code },
    subscription: sub,
    shift_open: meta ? meta.open : now,
    totals,
    hourly,
    hourlyKes,
    debt_outstanding: debtOutstanding,
    debt_count: debts.results.length,
    drinks: drinks.results || [],
    debts: debtsOut,
    top,
    profit_drinks: profitDrinks,
    feed,
    regs: regsRes.results || [],
    restocks: restocksRes.results || [],
    waste: wasteRes.results || [],
    shifts,
    stocktakes: stocktakesRes.results || [],
    last_take: lastTake,
    take_agg: takeAgg,
    owner_take_agg: ownerTakeAgg,
    owner_take_units: ownerTakeUnits,
    drink_agg: drinkAgg,
    uid_totals: uidAgg,
    prev,
    server_time: now,
  });
}
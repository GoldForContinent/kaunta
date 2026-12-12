// A tiny, clearly-labelled starter catalogue for a brand-new bar.
//
// These are teaching examples only. They exist so a new owner can immediately
// see how a whole bottle, a divisible bottle with shots, a keg with cups and a
// reserve barrel, a pack with sub-units, and a single retail item behave.
// They never create sales, debts, restocks, waste, stocktakes or shifts.

import { uuid } from './util.js';

const cup = (label, ml, price) => ({ label, ml, price });

export function sampleCatalog(barId, ownerId, ownerName, now) {
  const rows = [
    {
      name: 'Example · Lager (whole bottle)',
      size: 500, full: 250, half: 0, quarter: 0,
      open: 6, stockMl: 3000, divisible: 0,
      shot_ml: 0, shot_price: 0, cups: [],
      keg: 0, barrels: 0, barrelMl: 50000,
      goods: 0, unit: '', sub_unit: '', cost: 180,
    },
    {
      name: 'Example · Gin (full / half / quarter / shots)',
      size: 750, full: 900, half: 470, quarter: 240,
      open: 5, stockMl: 3750, divisible: 1,
      shot_ml: 50, shot_price: 90, cups: [],
      keg: 0, barrels: 0, barrelMl: 50000,
      goods: 0, unit: '', sub_unit: '', cost: 550,
    },
    {
      name: 'Example · Keg (cups + reserve barrel)',
      size: 500, full: 0, half: 0, quarter: 0,
      open: 20000, stockMl: 70000, divisible: 1,
      shot_ml: 0, shot_price: 0,
      cups: [cup('300ml cup', 300, 120), cup('500ml mug', 500, 200)],
      keg: 1, barrels: 1, barrelMl: 50000,
      goods: 0, unit: '', sub_unit: '', cost: 6500,
    },
    {
      name: 'Example · Cigarettes (pack / stick)',
      size: 20, full: 200, half: 0, quarter: 0,
      open: 2, stockMl: 40, divisible: 0,
      shot_ml: 1, shot_price: 15, cups: [],
      keg: 0, barrels: 0, barrelMl: 50000,
      goods: 1, unit: 'pack', sub_unit: 'stick', cost: 160,
    },
    {
      name: 'Example · Soda (single piece)',
      size: 1, full: 100, half: 0, quarter: 0,
      open: 5, stockMl: 5, divisible: 0,
      shot_ml: 0, shot_price: 0, cups: [],
      keg: 0, barrels: 0, barrelMl: 50000,
      goods: 1, unit: 'piece', sub_unit: '', cost: 70,
    },
  ];

  return rows.map((r) => {
    const id = uuid();
    // D1 needs the cups column as JSON text; the change payload keeps the array
    // because that is what the client applies.
    const drink = { id, bar_id: barId, soldMl: 0, ...r, cups: JSON.stringify(r.cups) };
    const payload = {
      id, name: r.name, size: r.size, full: r.full, half: r.half, quarter: r.quarter,
      divisible: r.divisible, shot_ml: r.shot_ml, shot_price: r.shot_price,
      cups: r.cups, stockMl: r.stockMl, open: r.open, keg: r.keg,
      goods: r.goods, unit: r.unit, sub_unit: r.sub_unit,
      barrels: r.barrels, barrelMl: r.barrelMl, cost: r.cost,
      oid: 'sample-' + id, uid: ownerId, actor: ownerName, t: now,
    };
    return { drink, payload };
  });
}

export const DRINK_COLUMNS = [
  'id', 'bar_id', 'name', 'size', 'full', 'half', 'quarter', 'open', 'soldMl',
  'divisible', 'shot_ml', 'shot_price', 'cups', 'stockMl', 'keg', 'barrels',
  'barrelMl', 'goods', 'unit', 'sub_unit', 'cost',
];

export function drinkInsert(DB, d) {
  return DB.prepare(
    `INSERT INTO drinks (${DRINK_COLUMNS.join(',')}) VALUES (${DRINK_COLUMNS.map(() => '?').join(',')})`
  ).bind(...DRINK_COLUMNS.map((c) => d[c]));
}

export function sampleChangeInsert(DB, barId, payload, ownerId, ownerName, now) {
  return DB.prepare(
    'INSERT INTO changes (bar_id, type, payload, oid, uid, uname, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(barId, 'add_drink', JSON.stringify(payload), payload.oid, ownerId, ownerName, now);
}

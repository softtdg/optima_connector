'use strict';
const { MongoClient } = require('mongodb');


const MONGO_URL = process.env.MONGO_URL || 'mongodb://localhost:27017';
const DB_NAME   = process.env.MONGO_DB   || 'poland';
const INVENTORY_COLLECTION = 'inventory';

// The other dashboard syncs a different QuickBooks company file into its own
// database (BOMs) on this same MongoDB server. Purchase orders it raised against
// TDG_PO_VENDOR are, from this file's point of view, incoming orders — so a
// filtered copy of them is mirrored into tdg_po on every sync.
const SOURCE_DB_NAME    = process.env.SOURCE_MONGO_DB || 'BOMs';
const TDG_PO_COLLECTION = 'tdg_po';
const TDG_PO_VENDOR     = process.env.TDG_PO_VENDOR || 'DDG DESIGN GROUP INC (USD)';

// Inventory assemblies are a separate QuickBooks item type (ItemInventoryAssembly)
// from ordinary inventory parts, and are not returned by ItemInventoryQueryRq — they
// are pulled by their own sync phase and kept in their own collection.
const ASSEMBLY_COLLECTION = 'assemblies';

// 'filename' (lowercase) is the marker every query uses to select QB-sourced rows;
// 'fileName' (capital N) is only ever a display label. They are easy to confuse, so
// both live here rather than being spelled out at each call site.
const SOURCE_FILENAME   = 'optima quickbooks';
const SOURCE_FILE_LABEL = 'OPTIMA';
const FILE_TYPE         = 'POL';


let db       = null;
let sourceDb = null;

// ── Connect ───────────────────────────────────────────────────────────────────
async function connect() {
  const client = new MongoClient(MONGO_URL);
  await client.connect();
  db = client.db(DB_NAME);
  sourceDb = client.db(SOURCE_DB_NAME);
  await setupIndexes();
  await backfillInventoryEnrichment();
  console.log(`[DB] Connected → ${MONGO_URL} / ${DB_NAME}`);
}

async function setupIndexes() {
  await db.collection(INVENTORY_COLLECTION).createIndex({ name: 1 });
  await db.collection('sales_orders').createIndex({ date: -1, number: -1 });
  await db.collection('purchase_orders').createIndex({ date: -1, number: -1 });
  await db.collection(TDG_PO_COLLECTION).createIndex({ date: -1, number: -1 });
  await db.collection(TDG_PO_COLLECTION).createIndex({ number: 1 });

  // Assemblies are a QuickBooks bill-of-materials collection. This dashboard
  // never reads it, and an empty one is only an index left over from the copy.
  const assemblies = await db.listCollections({ name: ASSEMBLY_COLLECTION }).toArray();
  if (assemblies.length) {
    const count = await db.collection(ASSEMBLY_COLLECTION).countDocuments();
    if (count === 0) {
      await db.collection(ASSEMBLY_COLLECTION).drop();
      console.log('[DB] Dropped empty assemblies collection');
    }
  }
}

// ── Save all data after a sync ────────────────────────────────────────────────
async function saveAll({ inventory, assemblies = [], siteData = {}, salesOrders, purchaseOrders, mode = 'full' }) {
  const orderInfo = mode === 'inventory'
    ? '(orders preserved)'
    : `SOs: ${salesOrders.length} | POs: ${purchaseOrders.length}`;
  console.log(`[DB] Saving (mode: ${mode}) — Inventory: ${inventory.length} | Assemblies: ${assemblies.length} | ${orderInfo}`);

  const hasSiteData = Object.keys(siteData).length > 0;


  // category (always) and sites (on inventory-only syncs) are not present in QB's
  // response — preserve whatever is already in the DB for each item
  const existingDocs = await db.collection(INVENTORY_COLLECTION)
    .find({ _id: { $in: inventory.map(i => i.id) } })
    .project({ _id: 1, sites: 1, category: 1, costCurrency: 1 })
    .toArray();
  const existingById = Object.fromEntries(existingDocs.map(e => [e._id, e]));

  const inventoryDocs = inventory.map(i => {
    const existing = existingById[i.id];
    return enrichInventoryDoc({
      _id:          i.id,
      name:         s(i.name),
      description:  s(i.description),
      partNo:       s(i.partNo),
      uom:          s(i.uom),
      // A file import is the whole truth for its items: don't carry a category over
      // from an earlier, different file (the old Optima export had item types).
      category:     (i.category != null && i.category !== '') ? s(i.category)
                      : i.importedFrom === 'file' ? null : (existing?.category ?? null),
      // QuickBooks doesn't track currency on items at all — this is a derived best
      // guess from the item's most recent PO (see updateInventoryCostCurrency below),
      // refreshed after every full sync and otherwise preserved like category/sites.
      // A file import may already know the currency, so an explicit value wins.
      costCurrency: (i.costCurrency != null && i.costCurrency !== '') ? s(i.costCurrency) : (existing?.costCurrency ?? null),
      salesPrice:   i.salesPrice == null ? null : n(i.salesPrice),
      cost:         n(i.cost),
      avgCost:      n(i.avgCost),
      qtyOnHand:    n(i.qtyOnHand),
      qtyOnOrder:   n(i.qtyOnOrder),
      qtyOnSO:      n(i.qtyOnSO),
      reorderPoint: n(i.reorderPoint),
      filename:     i.filename || SOURCE_FILENAME,
      fileType:     FILE_TYPE,
      fileName:     SOURCE_FILE_LABEL,
      consumable:   i.consumable ?? null,
      location:     i.location || null,
      ...(i.importedFrom ? { importedFrom: i.importedFrom } : {}),
      sites:        (hasSiteData ? (siteData[i.id] || []) : (existing?.sites || []))
                      .filter(site => site.qty > 0)
                      .map(site => ({ siteName: site.siteName, qty: site.qty, qbSiteRef: site.qbSiteRef ?? null }))
    });
  });

  // Upsert per item instead of delete-then-reinsert — a paused/interrupted sync only
  // ever supplies a partial batch, and a blanket delete would wipe out every item
  // not in that batch (which then permanently loses its category too, since later
  // syncs can no longer find an existing doc to preserve it from).
  if (inventoryDocs.length > 0) {
    const invOps = inventoryDocs.map(doc => ({
      replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true }
    }));
    await db.collection(INVENTORY_COLLECTION).bulkWrite(invOps, { ordered: false });
  }

  // Assemblies come from their own QuickBooks query, so they are saved on every
  // sync mode alongside inventory rather than with the order data.
  if (assemblies.length > 0) {
    const asmOps = assemblies.map(a => ({
      replaceOne: {
        filter: { _id: a.id },
        replacement: {
          _id:          a.id,
          name:         s(a.name),
          description:  s(a.description),
          uom:          s(a.uom),
          qtyOnHand:    n(a.qtyOnHand),
          qtyOnOrder:   n(a.qtyOnOrder),
          qtyOnSO:      n(a.qtyOnSO),
          buildPoint:   n(a.buildPoint),
          reorderPoint: n(a.reorderPoint),
          salesPrice:   n(a.salesPrice),
          cost:         n(a.cost),
          avgCost:      n(a.avgCost),
          // The bill of materials: what this assembly is built from
          lines:        (a.lines || []).map(l => ({ item: s(l.item), qty: n(l.qty) })),
          filename:     SOURCE_FILENAME,
          fileName:     SOURCE_FILE_LABEL,
          ...(a.importedFrom ? { importedFrom: a.importedFrom } : {})
        },
        upsert: true
      }
    }));
    await db.collection(ASSEMBLY_COLLECTION).bulkWrite(asmOps, { ordered: false });
    console.log(`[DB] Saved ${assemblies.length} inventory assembly item(s)`);
  }

  if (mode !== 'inventory') {
    if (salesOrders.length > 0) {
      const soDocs = salesOrders.map(o => ({
        _id:          o.id,
        SOP:          s(o.number),
        status:       s(o.status),
        ODD:          s(o.shipDate),
        date:         s(o.date),
        dueDate:      s(o.dueDate),
        tdgProject:   s(o.customer),
        total:        n(o.total),
        openBalance:  n(o.balanceRemaining),
        printed:      s(o.printed),
        currency:     s(o.currency),
        memo:         s(o.memo),
        po:           s(o.poNumber),
        via:          s(o.shipMethod),
        fob:          s(o.fob),
        customer:     s(o.activityNo),
        comments:     s(o.comments),
        lines: (o.lines || []).map(l => ({
          tdgItemNo:     s(l.tdgItemNo),
          custItemNo:    s(l.custItemNo),
          prgmCont:      s(l.prgmCont),
          ploc:          s(l.ploc),
          item:          s(l.item),
          description:   s(l.description),
          qty:           n(l.qty),
          rate:          n(l.rate),
          amount:        n(l.amount),
          invoiced:      n(l.invoiced),
          backordered:   n(l.backordered),
          unitOfMeasure: s(l.unitOfMeasure)
        })),
        ...(o.importedFrom ? { importedFrom: o.importedFrom } : {})
      }));
      const soOps = soDocs.map(doc => ({
        replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true }
      }));
      await db.collection('sales_orders').bulkWrite(soOps, { ordered: false });
    }

    if (purchaseOrders.length > 0) {
      const poDocs = purchaseOrders.map(o => ({
        _id:         o.id,
        number:      s(o.number),
        status:      s(o.status),
        date:        s(o.date),
        dueDate:     s(o.dueDate),
        vendor:      s(o.vendor),
        total:       n(o.total),
        currency:    s(o.currency),
        terms:       s(o.terms),
        shipToAddr2: s(o.shipToAddr2),
        comments:    s(o.comments),
        projCust:    s(o.projCust),
        conf:        s(o.conf),
        buyer:       s(o.buyer),
        lines:       (o.lines || []).map(l => ({
          mfgrPartNo:    s(l.mfgrPartNo),
          item:          s(l.item),
          description:   s(l.description),
          unitOfMeasure: s(l.unitOfMeasure),
          qty:           n(l.qty),
          received:      n(l.received),
          backordered:   n(l.backordered),
          rate:          n(l.rate),
          amount:        n(l.amount)
        })),
        ...(o.importedFrom ? { importedFrom: o.importedFrom } : {})
      }));
      const poOps = poDocs.map(doc => ({
        replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true }
      }));
      await db.collection('purchase_orders').bulkWrite(poOps, { ordered: false });
    }

    // Recompute from the full PO history now in the DB (not just this sync's batch),
    // so the derived currency stays accurate as new POs come in over time.
    await updateInventoryCostCurrency();
  }

  // Spreadsheet rows are only a stand-in until QuickBooks sends the real
  // documents. Once a phase actually returns data, drop file rows that this
  // run did not just write (their ids are not QuickBooks TxnIDs).
  if (inventory.length > 0) await dropStaleFileImports(INVENTORY_COLLECTION, inventory.map(i => i.id));
  if (mode !== 'inventory' && salesOrders.length > 0) await dropStaleFileImports('sales_orders', salesOrders.map(o => o.id));
  if (mode !== 'inventory' && purchaseOrders.length > 0) await dropStaleFileImports('purchase_orders', purchaseOrders.map(o => o.id));

  console.log('[DB] Save complete.');
}

async function dropStaleFileImports(collectionName, keepIds) {
  const { deletedCount } = await db.collection(collectionName).deleteMany({
    importedFrom: 'file',
    _id: { $nin: keepIds }
  });
  if (deletedCount) console.log(`[DB] Removed ${deletedCount} stale file-import row(s) from ${collectionName}`);
}

// QuickBooks stores the full descriptive name on CurrencyRef (e.g. "US Dollar"), never
// a code — normalize to the standard 3-letter code. Falls back to the original name for
// anything not in this list, rather than silently dropping a currency we don't recognize.
const CURRENCY_CODES = {
  'US Dollar': 'USD', 'Canadian Dollar': 'CAD', 'Euro': 'EUR', 'British Pound': 'GBP',
  'Australian Dollar': 'AUD', 'Mexican Peso': 'MXN', 'Japanese Yen': 'JPY',
  'Chinese Yuan': 'CNY', 'Indian Rupee': 'INR', 'Swiss Franc': 'CHF',
  'Hong Kong Dollar': 'HKD', 'Singapore Dollar': 'SGD', 'New Zealand Dollar': 'NZD',
  'South African Rand': 'ZAR', 'Brazilian Real': 'BRL', 'South Korean Won': 'KRW',
  'Swedish Krona': 'SEK', 'Norwegian Krone': 'NOK', 'Danish Krone': 'DKK',
  'Polish Zloty': 'PLN', 'Russian Ruble': 'RUB', 'Thai Baht': 'THB',
  'Malaysian Ringgit': 'MYR', 'Philippine Peso': 'PHP', 'Indonesian Rupiah': 'IDR',
  'Israeli New Shekel': 'ILS', 'United Arab Emirates Dirham': 'AED', 'Saudi Riyal': 'SAR',
  'Vietnamese Dong': 'VND', 'Taiwan New Dollar': 'TWD'
};
function toCurrencyCode(name) {
  const trimmed = (name || '').trim();
  return trimmed ? (CURRENCY_CODES[trimmed] || trimmed) : trimmed;
}

// Best-guess currency for each item's cost: whichever currency it was most recently
// bought in, per its purchase order history. Ties on the same date fall back to the
// higher PO number, matching the default PO sort order used elsewhere.
async function updateInventoryCostCurrency() {
  const orders = await db.collection('purchase_orders')
    .find({ currency: { $nin: [null, ''] } })
    .project({ date: 1, number: 1, currency: 1, lines: 1 })
    .sort({ date: -1, number: -1 })
    .toArray();

  const currencyByItem = new Map();
  for (const o of orders) {
    for (const l of (o.lines || [])) {
      if (l.item && !currencyByItem.has(l.item)) currencyByItem.set(l.item, toCurrencyCode(o.currency));
    }
  }
  if (currencyByItem.size === 0) return;

  const ops = [...currencyByItem.entries()].map(([itemName, currency]) => ({
    updateOne: {
      filter: { name: itemName, filename: SOURCE_FILENAME },
      update: { $set: { costCurrency: currency } }
    }
  }));
  const res = await db.collection(INVENTORY_COLLECTION).bulkWrite(ops, { ordered: false });
  console.log(`[DB] Derived cost currency for ${res.modifiedCount} item(s) from most recent PO`);
}

// ── TDG purchase orders, mirrored from the source database ───────────────────
// Kept as a true mirror of the filter: every matching PO is upserted by _id (the
// QuickBooks TxnID, so re-runs are idempotent), then anything this run did not
// touch is dropped — that is how a PO whose vendor changed, or that was deleted
// upstream, leaves tdg_po instead of lingering forever.
async function syncTdgPurchaseOrders() {
  if (!sourceDb) throw new Error('source database handle not initialised');

  const orders = await sourceDb.collection('purchase_orders')
    .find({ vendor: TDG_PO_VENDOR })
    .toArray();

  const target  = db.collection(TDG_PO_COLLECTION);
  // Stamped on every doc this run writes, so stale rows can be removed with a
  // cheap equality match rather than an $nin over thousands of ids.
  const runId   = new Date().toISOString();

  if (orders.length > 0) {
    const ops = orders.map(doc => ({
      replaceOne: {
        filter:      { _id: doc._id },
        replacement: { ...doc, sourceDb: SOURCE_DB_NAME, mirroredAt: runId },
        upsert:      true
      }
    }));
    await target.bulkWrite(ops, { ordered: false });
  }

  const { deletedCount } = await target.deleteMany({ mirroredAt: { $ne: runId } });
  return { matched: orders.length, removed: deletedCount || 0 };
}

// ── Counts & metadata ─────────────────────────────────────────────────────────
async function getCounts() {
  // Header stat tiles are labeled "Open Sales/Purchase Orders" — now that closed
  // orders are stored too, these counts must stay scoped to status: 'open'.
  // Inventory must stay scoped to the QB marker too — this collection also
  // holds non-QB data (e.g. consignment imports) that shouldn't inflate the tile.
  const [inventory, salesOrders, purchaseOrders, tdgPurchaseOrders] = await Promise.all([
    db.collection(INVENTORY_COLLECTION).countDocuments({ filename: SOURCE_FILENAME }),
    db.collection('sales_orders').countDocuments({ status: 'open' }),
    db.collection('purchase_orders').countDocuments({ status: 'open' }),
    db.collection(TDG_PO_COLLECTION).countDocuments({ status: 'open' })
  ]);
  return { inventory, salesOrders, purchaseOrders, tdgPurchaseOrders };
}

async function getLastSync() {
  try {
    const doc = await db.collection('sync_meta').findOne({ _id: 'lastSync' });
    return doc?.settingVal || null;
  } catch { return null; }
}

async function setLastSync(isoString) {
  await db.collection('sync_meta').updateOne(
    { _id: 'lastSync' },
    { $set: { settingVal: isoString } },
    { upsert: true }
  );
}

async function getLastFullSyncDate() {
  try {
    const doc = await db.collection('sync_meta').findOne({ _id: 'lastFullSyncDate' });
    return doc?.settingVal || null;
  } catch { return null; }
}

async function setLastFullSyncDate(dateStr) {
  await db.collection('sync_meta').updateOne(
    { _id: 'lastFullSyncDate' },
    { $set: { settingVal: dateStr } },
    { upsert: true }
  );
}

async function getMeta(id) {
  try {
    const doc = await db.collection('sync_meta').findOne({ _id: id });
    return doc?.settingVal ?? null;
  } catch { return null; }
}

async function setMeta(id, settingVal) {
  await db.collection('sync_meta').updateOne(
    { _id: id },
    { $set: { settingVal } },
    { upsert: true }
  );
}

// ── Paginated queries ─────────────────────────────────────────────────────────
// Sort field whitelists — the key is what the frontend passes as `sort`, the
// value is the actual field name stored in Mongo (kept separate since a few
// frontend column accessors don't line up 1:1 with the stored doc's field names).
const INVENTORY_SORT_FIELDS = {
  name: 'name', category: 'category', description: 'description', partNo: 'partNo', uom: 'uom',
  salesPrice: 'salesPrice', cost: 'cost', avgCost: 'avgCost', qtyOnHand: 'qtyOnHand',
  qtyOnSO: 'qtyOnSO', qtyOnOrder: 'qtyOnOrder', reorderPoint: 'reorderPoint'
};
const SALES_ORDER_SORT_FIELDS = {
  number: 'SOP', tdgProject: 'tdgProject', date: 'date', shipDate: 'ODD', dueDate: 'dueDate',
  currency: 'currency', poNumber: 'po', shipMethod: 'via', fob: 'fob', printed: 'printed',
  total: 'total', balanceRemaining: 'openBalance', status: 'status'
};
const PURCHASE_ORDER_SORT_FIELDS = {
  number: 'number', vendor: 'vendor', date: 'date', dueDate: 'dueDate', currency: 'currency',
  terms: 'terms', shipToAddr2: 'shipToAddr2', total: 'total', status: 'status'
};

function buildSort(sort, dir, fieldMap, fallback) {
  const field = Object.hasOwn(fieldMap, sort) ? fieldMap[sort] : null;
  if (!field) return fallback;
  return { [field]: dir === 'desc' ? -1 : 1 };
}

// ── Column filters ────────────────────────────────────────────────────────────
// Each table sends its Excel-style column filters as filters=<json>, keyed by the
// frontend column key. A key is only used if it is in that table's map, which names
// the stored field and how it compares:
//   text   { in: [...] } or { nin: [...] }; null stands for blank
//   number { min, max } (either may be left out)
//   date   { min, max } as YYYY-MM-DD strings, which is how dates are stored
//   count  { min, max } on the number of lines in the order
// line: true fields live on the order lines. An order matches when ONE of its lines
// matches every line filter, so "Item X" + "U/M ROLL" means X bought by the roll.
const INVENTORY_FILTER_FIELDS = {
  name:         { field: 'name',         type: 'text' },
  category:     { field: 'category',     type: 'text' },
  description:  { field: 'description',  type: 'text' },
  partNo:       { field: 'partNo',       type: 'text' },
  uom:          { field: 'uom',          type: 'text' },
  salesPrice:   { field: 'salesPrice',   type: 'number' },
  cost:         { field: 'cost',         type: 'number' },
  qtyOnHand:    { field: 'qtyOnHand',    type: 'number' },
  qtyOnSO:      { field: 'qtyOnSO',      type: 'number' },
  qtyOnOrder:   { field: 'qtyOnOrder',   type: 'number' },
  reorderPoint: { field: 'reorderPoint', type: 'number' }
};
const SALES_ORDER_FILTER_FIELDS = {
  number:          { field: 'SOP',           type: 'text' },
  customer:        { field: 'tdgProject',    type: 'text' },
  date:            { field: 'date',          type: 'date' },
  shipDate:        { field: 'ODD',           type: 'date' },
  dueDate:         { field: 'dueDate',       type: 'date' },
  currency:        { field: 'currency',      type: 'text' },
  poNumber:        { field: 'po',            type: 'text' },
  via:             { field: 'via',           type: 'text' },
  fob:             { field: 'fob',           type: 'text' },
  printed:         { field: 'printed',       type: 'text' },
  lines:           { field: 'lines',         type: 'count' },
  total:           { field: 'total',         type: 'number' },
  balance:         { field: 'openBalance',   type: 'number' },
  'line.sku':      { field: 'tdgItemNo',     type: 'text', line: true },
  'line.item':     { field: 'item',          type: 'text', line: true },
  'line.uom':      { field: 'unitOfMeasure', type: 'text', line: true },
  'line.prgmCont': { field: 'prgmCont',      type: 'text', line: true }
};
const PURCHASE_ORDER_FILTER_FIELDS = {
  number:            { field: 'number',        type: 'text' },
  vendor:            { field: 'vendor',        type: 'text' },
  date:              { field: 'date',          type: 'date' },
  dueDate:           { field: 'dueDate',       type: 'date' },
  currency:          { field: 'currency',      type: 'text' },
  terms:             { field: 'terms',         type: 'text' },
  shipTo:            { field: 'shipToAddr2',   type: 'text' },
  lines:             { field: 'lines',         type: 'count' },
  total:             { field: 'total',         type: 'number' },
  'line.mfgrPartNo': { field: 'mfgrPartNo',    type: 'text', line: true },
  'line.item':       { field: 'item',          type: 'text', line: true },
  'line.uom':        { field: 'unitOfMeasure', type: 'text', line: true }
};

const MAX_FILTER_VALUES = 5000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Unknown keys and malformed values are dropped rather than rejected: a stale
// browser tab sending an old filter should still get a table back.
function parseFilters(raw, fieldMap) {
  if (typeof raw !== 'string' || !raw) return {};
  let input;
  try { input = JSON.parse(raw); } catch { return {}; }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};

  const out = {};
  for (const [key, spec] of Object.entries(input)) {
    if (!Object.hasOwn(fieldMap, key) || !spec || typeof spec !== 'object') continue;
    const def = fieldMap[key];
    if (def.type === 'text') {
      const op = Array.isArray(spec.in) ? 'in' : Array.isArray(spec.nin) ? 'nin' : null;
      if (!op) continue;
      const values = spec[op].slice(0, MAX_FILTER_VALUES).map(v => (v == null || v === '' ? null : String(v)));
      out[key] = { def, op, values };
    } else {
      const valid = def.type === 'date'
        ? v => typeof v === 'string' && ISO_DATE.test(v)
        : v => typeof v === 'number' && Number.isFinite(v);
      const min = valid(spec.min) ? spec.min : undefined;
      const max = valid(spec.max) ? spec.max : undefined;
      if (min === undefined && max === undefined) continue;
      out[key] = { def, min, max };
    }
  }
  return out;
}

function fieldCondition(f) {
  if (f.def.type === 'text') {
    // A blank is stored as null, '' or a missing field: one "(Blanks)" choice covers all three
    const list = f.values.includes(null) ? [...f.values.filter(v => v !== null), null, ''] : f.values;
    return f.op === 'in' ? { $in: list } : { $nin: list };
  }
  const cond = {};
  if (f.min !== undefined) cond.$gte = f.min;
  if (f.max !== undefined) cond.$lte = f.max;
  return cond;
}

function lineCountCondition(f) {
  const size = { $size: { $ifNull: [`$${f.def.field}`, []] } };
  const parts = [];
  if (f.min !== undefined) parts.push({ $gte: [size, f.min] });
  if (f.max !== undefined) parts.push({ $lte: [size, f.max] });
  return { $expr: { $and: parts } };
}

// skipKey leaves one column's own filter out, so its value list still offers the
// values that filter removed (Excel behaves the same way)
function filterClauses(filters, skipKey) {
  const clauses = [];
  const line = {};
  for (const [key, f] of Object.entries(filters)) {
    if (key === skipKey) continue;
    if (f.def.line) line[f.def.field] = fieldCondition(f);
    else if (f.def.type === 'count') clauses.push(lineCountCondition(f));
    else clauses.push({ [f.def.field]: fieldCondition(f) });
  }
  if (Object.keys(line).length) clauses.push({ lines: { $elemMatch: line } });
  return { clauses, line };
}

function filterableTextColumn(fieldMap, column) {
  if (!Object.hasOwn(fieldMap, column) || fieldMap[column].type !== 'text') {
    const err = new Error(`No value list for column "${column}"`);
    err.status = 400;
    throw err;
  }
  return fieldMap[column];
}

// The checkbox list for one text column: every value still possible under the other
// filters, with how many rows (orders, for line fields) carry it. Blanks sort last.
async function distinctValues(collectionName, match, def, lineFilters) {
  const pipeline = [{ $match: match }];
  if (def.line) {
    pipeline.push({ $unwind: '$lines' });
    // Only lines that pass the other line filters, matching the one-line rule above
    const lineConds = Object.entries(lineFilters).map(([field, cond]) => ({ [`lines.${field}`]: cond }));
    if (lineConds.length) pipeline.push({ $match: { $and: lineConds } });
    pipeline.push(
      { $group: { _id: { value: `$lines.${def.field}`, doc: '$_id' } } },
      { $group: { _id: '$_id.value', count: { $sum: 1 } } }
    );
  } else {
    pipeline.push({ $group: { _id: `$${def.field}`, count: { $sum: 1 } } });
  }
  const rows = await db.collection(collectionName).aggregate(pipeline).toArray();

  const counts = new Map();
  for (const { _id, count } of rows) {
    const value = _id == null || _id === '' ? null : String(_id);
    counts.set(value, (counts.get(value) || 0) + count);
  }
  const values = [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => (a.value === null) - (b.value === null)
      || (a.value ?? '').localeCompare(b.value ?? '', 'en', { numeric: true, sensitivity: 'base' }));
  return { values: values.slice(0, MAX_FILTER_VALUES), truncated: values.length > MAX_FILTER_VALUES };
}

function inventoryMatch(q, filters, skipKey) {
  // Exclude records with no item name — this collection may also hold non-inventory
  // data (e.g. consignment imports) that shouldn't appear in the dashboard table
  const clauses = [{ name: { $nin: [null, ''] } }];
  if (q) clauses.push({
    $or: [
      { name:        { $regex: escapeRegex(q), $options: 'i' } },
      { description: { $regex: escapeRegex(q), $options: 'i' } },
      { partNo:      { $regex: escapeRegex(q), $options: 'i' } }
    ]
  });
  const { clauses: filterParts, line } = filterClauses(filters, skipKey);
  return { match: { $and: [...clauses, ...filterParts] }, line };
}

async function getInventory(page, limit, q, sort, dir, filtersRaw) {
  const { match: filter } = inventoryMatch(q, parseFilters(filtersRaw, INVENTORY_FILTER_FIELDS));
  const sortSpec = buildSort(sort, dir, INVENTORY_SORT_FIELDS, { name: 1 });

  const skip = (page - 1) * limit;
  const [total, items] = await Promise.all([
    db.collection(INVENTORY_COLLECTION).countDocuments(filter),
    db.collection(INVENTORY_COLLECTION).find(filter).sort(sortSpec).skip(skip).limit(limit).toArray()
  ]);

  const data = items.map(({ _id, sites = [], ...rest }) =>
    enrichInventoryDoc({ id: _id, ...rest, sites })
  );
  return { data, total, page, pages: Math.ceil(total / limit) || 1, limit };
}

// The CSV export follows whatever search, column filters and sort the table shows
async function getAllInventoryForExport(q = '', sort = '', dir = 'asc', filtersRaw = '') {
  const { match } = inventoryMatch(q, parseFilters(filtersRaw, INVENTORY_FILTER_FIELDS));
  const items = await db.collection(INVENTORY_COLLECTION)
    .find(match)
    .sort(buildSort(sort, dir, INVENTORY_SORT_FIELDS, { name: 1 }))
    .toArray();
  return items.map(({ _id, sites = [], ...rest }) => enrichInventoryDoc({ id: _id, ...rest, sites }));
}

async function getInventoryValues(column, q, filtersRaw) {
  const def = filterableTextColumn(INVENTORY_FILTER_FIELDS, column);
  const { match, line } = inventoryMatch(q, parseFilters(filtersRaw, INVENTORY_FILTER_FIELDS), column);
  return distinctValues(INVENTORY_COLLECTION, match, def, line);
}

function salesOrderMatch(q, status, filters, skipKey) {
  const clauses = [];
  if (status === 'open' || status === 'closed') clauses.push({ status });
  if (q) clauses.push({
    $or: [
      { SOP:             { $regex: escapeRegex(q), $options: 'i' } },
      { tdgProject:      { $regex: escapeRegex(q), $options: 'i' } },
      { 'lines.tdgItemNo':  { $regex: escapeRegex(q), $options: 'i' } }, // fixture / TDG FG ITEM#
      { 'lines.item':       { $regex: escapeRegex(q), $options: 'i' } },
      { 'lines.custItemNo': { $regex: escapeRegex(q), $options: 'i' } }
    ]
  });
  const { clauses: filterParts, line } = filterClauses(filters, skipKey);
  const all = [...clauses, ...filterParts];
  return { match: all.length ? { $and: all } : {}, line };
}

async function getSalesOrders(page, limit, q, sort, dir, status, filtersRaw) {
  const { match: filter } = salesOrderMatch(q, status, parseFilters(filtersRaw, SALES_ORDER_FILTER_FIELDS));
  const sortSpec = buildSort(sort, dir, SALES_ORDER_SORT_FIELDS, { date: -1, SOP: -1 });

  const skip = (page - 1) * limit;
  const [total, orders] = await Promise.all([
    db.collection('sales_orders').countDocuments(filter),
    db.collection('sales_orders').find(filter).sort(sortSpec).skip(skip).limit(limit).toArray()
  ]);

  const data = orders.map(({ _id, lines = [], ...rest }) => ({ id: _id, lines, ...rest }));
  return { data, total, page, pages: Math.ceil(total / limit) || 1, limit };
}

async function getSalesOrderValues(column, q, status, filtersRaw) {
  const def = filterableTextColumn(SALES_ORDER_FILTER_FIELDS, column);
  const { match, line } = salesOrderMatch(q, status, parseFilters(filtersRaw, SALES_ORDER_FILTER_FIELDS), column);
  return distinctValues('sales_orders', match, def, line);
}

function purchaseOrderMatch(q, status, filters, skipKey) {
  const clauses = [];
  if (status === 'open' || status === 'closed') clauses.push({ status });
  if (q) clauses.push({
    $or: [
      { number:            { $regex: escapeRegex(q), $options: 'i' } },
      { vendor:            { $regex: escapeRegex(q), $options: 'i' } },
      { 'lines.item':       { $regex: escapeRegex(q), $options: 'i' } },
      { 'lines.mfgrPartNo': { $regex: escapeRegex(q), $options: 'i' } }
    ]
  });
  const { clauses: filterParts, line } = filterClauses(filters, skipKey);
  const all = [...clauses, ...filterParts];
  return { match: all.length ? { $and: all } : {}, line };
}

// tdg_po mirrors the purchase_orders shape exactly, so both are served by one
// query — only the collection differs.
async function queryPurchaseOrders(collectionName, page, limit, q, sort, dir, status, filtersRaw) {
  const { match: filter } = purchaseOrderMatch(q, status, parseFilters(filtersRaw, PURCHASE_ORDER_FILTER_FIELDS));
  const sortSpec = buildSort(sort, dir, PURCHASE_ORDER_SORT_FIELDS, { date: -1, number: -1 });

  const skip = (page - 1) * limit;
  const [total, orders] = await Promise.all([
    db.collection(collectionName).countDocuments(filter),
    db.collection(collectionName).find(filter).sort(sortSpec).skip(skip).limit(limit).toArray()
  ]);

  const data = orders.map(({ _id, lines = [], ...rest }) => ({ id: _id, lines, ...rest }));
  return { data, total, page, pages: Math.ceil(total / limit) || 1, limit };
}

const getPurchaseOrders = (page, limit, q, sort, dir, status, filtersRaw) =>
  queryPurchaseOrders('purchase_orders', page, limit, q, sort, dir, status, filtersRaw);

const getTdgPurchaseOrders = (page, limit, q, sort, dir, status, filtersRaw) =>
  queryPurchaseOrders(TDG_PO_COLLECTION, page, limit, q, sort, dir, status, filtersRaw);

async function getPurchaseOrderValues(column, q, status, filtersRaw) {
  const def = filterableTextColumn(PURCHASE_ORDER_FILTER_FIELDS, column);
  const { match, line } = purchaseOrderMatch(q, status, parseFilters(filtersRaw, PURCHASE_ORDER_FILTER_FIELDS), column);
  return distinctValues('purchase_orders', match, def, line);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
// Search text is user input and goes straight into $regex — escape it so the term
// is matched literally. Unescaped, "(" or "[" makes Mongo throw (the request 500s and
// the table silently shows nothing) and "*" is read as a quantifier, not a character.
const escapeRegex = v => String(v == null ? '' : v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const s = v => v != null ? String(v) : null;
const n = v => Number(v) || 0;

function siteToLocation(site) {
  let siteName = site?.siteName;
  if ((!siteName || siteName === site?.qbSiteRef) && site?.qbBinRef) {
    siteName = site.qbBinRef.split(':').pop();
  }
  if (!siteName) return null;
  if (siteName.toLowerCase() === 'unassigned') return null;
  if (siteName.startsWith('RACK')) {
    const commaIdx = siteName.indexOf(',');
    return commaIdx >= 0 ? siteName.slice(commaIdx + 1) : null;
  }
  return siteName;
}

function buildLocationFromSites(sites = []) {
  return sites
    .filter(site => (site?.qty ?? 0) > 0)
    .map(site => siteToLocation(site))
    .filter(Boolean)
    .sort()
    .join(',');
}

function enrichInventoryDoc(doc) {
  return {
    ...doc,
    TDGPN:          doc.name,
    location:       doc.location || null,
    qty:            doc.qtyOnHand,
    unitPrice:      doc.cost,
    conversionRate: doc.reorderPoint
  };
}

async function backfillInventoryEnrichment() {
  const items = await db.collection(INVENTORY_COLLECTION).find({}).project({ name: 1, location: 1, qtyOnHand: 1, cost: 1, reorderPoint: 1 }).toArray();
  if (!items.length) return;
  const ops = items.map(item => {
    const { TDGPN, location, qty, unitPrice, conversionRate } = enrichInventoryDoc(item);
    return {
      updateOne: {
        filter: { _id: item._id },
        update: { $set: { TDGPN, location, qty, unitPrice, conversionRate } }
      }
    };
  });
  await db.collection(INVENTORY_COLLECTION).bulkWrite(ops, { ordered: false });
  console.log(`[DB] Refreshed enrichment fields for ${items.length} inventory item(s)`);
}

module.exports = {
  // Exported so one-off scripts (see scripts/) target the same database and
  // collection as the server — these previously drifted apart and a script
  // silently wrote to a collection the dashboard never reads.
  MONGO_URL,
  DB_NAME,
  INVENTORY_COLLECTION,
  ASSEMBLY_COLLECTION,
  SOURCE_FILENAME,
  SOURCE_FILE_LABEL,
  SOURCE_DB_NAME,
  TDG_PO_COLLECTION,
  TDG_PO_VENDOR,
  connect,
  syncTdgPurchaseOrders,
  saveAll,
  getCounts,
  getLastSync,
  setLastSync,
  getLastFullSyncDate,
  setLastFullSyncDate,
  getMeta,
  setMeta,
  getInventory,
  getInventoryValues,
  getAllInventoryForExport,
  getSalesOrders,
  getSalesOrderValues,
  getPurchaseOrders,
  getPurchaseOrderValues,
  getTdgPurchaseOrders
};

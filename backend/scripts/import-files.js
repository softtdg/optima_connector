'use strict';

// Load the three Optima exports from the folder in import.config.json.
// Inventory comes from the XLS item list, sales orders from SO_Report.csv,
// purchase orders from purchase order.csv.

const fs   = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const XLSX = require('xlsx');
const db   = require('../db');

const CONFIG_PATH = path.join(__dirname, '..', 'import.config.json');

const FILE_TAG = 'file';

function clean(v) {
  if (v == null) return '';
  return String(v).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function blankish(v) {
  const s = clean(v);
  if (!s || s === '{pusty}' || s === '-' || s === '—') return '';
  return s;
}

function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = clean(v).replace(/\s/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toIsoDate(v) {
  const s = clean(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    return `${year}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  }
  return s;
}

function col(row, name) {
  if (!row) return '';
  if (row[name] != null && row[name] !== '') return row[name];
  const want = name.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const key of Object.keys(row)) {
    if (key.replace(/\s+/g, ' ').trim().toLowerCase() === want) return row[key];
  }
  return '';
}

function first(rows, name) {
  for (const row of rows) {
    const value = blankish(col(row, name));
    if (value) return value;
  }
  return '';
}

function orderStatus(raw) {
  const s = clean(raw).toLowerCase();
  if (!s) return 'open';
  if (/complet|clos|cancel|anul/.test(s)) return 'closed';
  return 'open';
}

function readCsv(filePath) {
  let text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  if (/^sep=/i.test(text)) text = text.slice(text.indexOf('\n') + 1);
  return parse(text, {
    columns: true,
    delimiter: ';',
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    trim: true,
    bom: true,
  });
}

function readSheet(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
}

function groupBy(rows, field) {
  const map = new Map();
  for (const row of rows) {
    const key = blankish(col(row, field));
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

function rackShelfLocation(rack, shelf) {
  const rackValue = blankish(rack);
  const shelfValue = blankish(shelf);
  if (!rackValue || !shelfValue) return null;
  return `${rackValue}-${shelfValue}`;
}

function categoryFromGroup(value) {
  const parts = clean(value).split('\\').map(s => s.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (!last || last.toUpperCase() === 'CATEGORIES') return '';
  return last;
}

function buildInventory(itemRows, resourceRows) {
  const resourcesByCode = new Map();
  for (const row of resourceRows) {
    const code = blankish(col(row, 'TDG Part Number')).toUpperCase();
    if (!code) continue;
    if (!resourcesByCode.has(code)) resourcesByCode.set(code, []);
    resourcesByCode.get(code).push(row);
  }

  const inventory = [];
  const siteData = {};

  for (const row of itemRows) {
    const code = blankish(col(row, 'Code'));
    if (!code) continue;
    const id = `file:inv:${code}`;
    const resources = resourcesByCode.get(code.toUpperCase()) || [];
    const sites = [];
    const seen = new Map();
    for (const bin of resources) {
      const qty = num(col(bin, 'Quantity'));
      if (qty <= 0) continue;
      const siteName = [col(bin, 'Warehouse'), col(bin, 'Rack'), col(bin, 'Shelf')]
        .map(blankish)
        .filter(Boolean)
        .join(' / ');
      if (!siteName) continue;
      const prev = seen.get(siteName) || 0;
      seen.set(siteName, prev + qty);
    }
    for (const [siteName, qty] of seen) sites.push({ siteName, qty, qbSiteRef: null });

    if (sites.length === 0) {
      const rack = blankish(col(row, 'RACK (Atrybut)'));
      const shelf = blankish(col(row, 'SHELF (Atrybut)'));
      const siteName = [rack, shelf].filter(Boolean).join(' / ');
      const qty = num(col(row, 'Quantity'));
      if (siteName && qty > 0) sites.push({ siteName, qty, qbSiteRef: null });
    }

    const group = resources.length ? categoryFromGroup(col(resources[0], 'Group')) : '';
    inventory.push({
      id,
      name: code,
      description: blankish(col(row, 'Name')),
      partNo: blankish(col(row, 'Reference Code')) || blankish(col(row, 'SKU')) || null,
      uom: blankish(col(row, 'UOM')) || (resources.length ? blankish(col(resources[0], 'U/M')) : null),
      category: blankish(col(row, 'Type')) || group || null,
      salesPrice: null,
      cost: num(col(row, 'Price')),
      // Optima's Price-PLN: the cost converted to PLN, not an average cost.
      // Kept in avgCost so the stored document shape does not change; the CSV
      // export labels it "Cost (PLN)".
      avgCost: num(col(row, 'Price-PLN')),
      costCurrency: blankish(col(row, 'Currency')) || null,
      qtyOnHand: num(col(row, 'Quantity')),
      qtyOnOrder: num(col(row, 'Orders')),
      qtyOnSO: num(col(row, 'Reservations')),
      reorderPoint: num(col(row, 'Stock Level')),
      location: rackShelfLocation(col(row, 'RACK (Atrybut)'), col(row, 'SHELF (Atrybut)')),
      consumable: null,
      importedFrom: FILE_TAG,
    });
    if (sites.length) siteData[id] = sites;
  }

  return { inventory, siteData };
}

function buildSalesOrders(headerRows, lineRows) {
  const headers = new Map();
  for (const row of headerRows) {
    const number = blankish(col(row, 'Document Number'));
    if (number) headers.set(number, row);
  }
  const linesByOrder = groupBy(lineRows, 'SO Num');
  const numbers = new Set([...headers.keys(), ...linesByOrder.keys()]);

  const salesOrders = [];
  for (const number of numbers) {
    const header = headers.get(number);
    const lineRowsForOrder = linesByOrder.get(number) || [];
    const lines = lineRowsForOrder.map(row => {
      const qty = num(col(row, 'Qty'));
      const rate = num(col(row, 'Sales Price'));
      return {
        tdgItemNo: blankish(col(row, 'SKU')) || null,
        custItemNo: null,
        prgmCont: blankish(col(row, 'PROJ/CUST')) || null,
        ploc: null,
        item: blankish(col(row, 'Item')) || blankish(col(row, 'Name')) || null,
        description: blankish(col(row, 'Desc')) || blankish(col(row, 'Name')) || null,
        qty,
        rate,
        amount: round2(qty * rate),
        invoiced: num(col(row, 'Completed')),
        backordered: num(col(row, 'Remaining')),
        unitOfMeasure: blankish(col(row, 'U/M')) || null,
      };
    });

    let status = header ? orderStatus(col(header, 'Status')) : '';
    if (!status) {
      const anyDraft = lineRowsForOrder.some(row => /^y/i.test(blankish(col(row, 'Draft'))));
      const allShipped = lines.length > 0 && lines.every(l => l.backordered <= 0 && l.invoiced >= l.qty);
      status = !anyDraft && allShipped ? 'closed' : 'open';
    }

    const lineTotal = round2(lines.reduce((sum, l) => sum + l.amount, 0));
    const headerTotal = header ? num(col(header, 'Total')) : 0;
    const total = headerTotal || lineTotal;
    const customer = header
      ? (blankish(col(header, 'Recipient')) || blankish(col(header, 'Customer/Vendor')))
      : first(lineRowsForOrder, 'Customer Name');

    salesOrders.push({
      id: `file:so:${number}`,
      number,
      status,
      date: header ? toIsoDate(col(header, 'Date of Issue')) : toIsoDate(first(lineRowsForOrder, 'Issue Date')),
      shipDate: header ? toIsoDate(col(header, 'Reservation Date')) : toIsoDate(first(lineRowsForOrder, 'Reservation Date')),
      dueDate: toIsoDate(first(lineRowsForOrder, 'Due Date')),
      customer: customer || null,
      activityNo: null,
      total,
      balanceRemaining: status === 'closed' ? 0 : total,
      printed: null,
      currency: (header && blankish(col(header, 'Currency'))) || first(lineRowsForOrder, 'Currency') || null,
      memo: null,
      poNumber: null,
      shipMethod: null,
      fob: null,
      comments: null,
      lines,
      importedFrom: FILE_TAG,
    });
  }
  return salesOrders;
}

function buildPurchaseOrders(rows) {
  const grouped = groupBy(rows, 'PO Num');
  const purchaseOrders = [];
  for (const [number, lineRows] of grouped) {
    const lines = lineRows.map(row => {
      const qty = num(col(row, 'Qty'));
      const rate = num(col(row, 'Sales Price'));
      return {
        mfgrPartNo: blankish(col(row, 'Vendor Reference Code')) || null,
        item: blankish(col(row, 'Item')) || null,
        description: blankish(col(row, 'Item Description')) || null,
        unitOfMeasure: blankish(col(row, 'U/M')) || null,
        qty,
        received: num(col(row, 'Rcvd')),
        backordered: num(col(row, 'Backordered')),
        rate,
        amount: round2(qty * rate),
      };
    });
    const statuses = lineRows.map(row => orderStatus(col(row, 'Status')));
    const status = statuses.every(s => s === 'closed') ? 'closed' : 'open';
    purchaseOrders.push({
      id: `file:po:${number}`,
      number,
      status,
      date: toIsoDate(first(lineRows, 'Issue Date')),
      dueDate: toIsoDate(first(lineRows, 'Deliv Date')),
      vendor: first(lineRows, 'Vendor Name') || null,
      total: round2(lines.reduce((sum, l) => sum + l.amount, 0)),
      currency: first(lineRows, 'Currency') || null,
      terms: first(lineRows, 'Terms') || null,
      shipToAddr2: first(lineRows, 'Ship To Address 2') || null,
      comments: first(lineRows, 'COMMENTS') || null,
      projCust: first(lineRows, 'PROJ/CUST') || null,
      conf: null,
      buyer: first(lineRows, 'BUYER') || null,
      lines,
      importedFrom: FILE_TAG,
    });
  }
  return purchaseOrders;
}

function loadConfig() {
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  if (process.env.IMPORT_DIR) cfg.directory = process.env.IMPORT_DIR;
  return cfg;
}

function feedPaths(cfg) {
  const dir = cfg.directory || '';
  return {
    inventory: path.join(dir, cfg.files.inventory),
    salesOrders: path.join(dir, cfg.files.salesOrders),
    purchaseOrders: path.join(dir, cfg.files.purchaseOrders),
  };
}

async function importFeed(paths) {
  for (const [label, filePath] of Object.entries(paths)) {
    if (!fs.existsSync(filePath)) throw new Error(`${label} file not found: ${filePath}`);
  }

  const { inventory, siteData } = buildInventory(readSheet(paths.inventory), []);
  const salesOrders = buildSalesOrders([], readCsv(paths.salesOrders));
  const purchaseOrders = buildPurchaseOrders(readCsv(paths.purchaseOrders));
  const openSo = salesOrders.filter(o => o.status === 'open').length;
  const openPo = purchaseOrders.filter(o => o.status === 'open').length;
  console.log(`[import] inventory ${inventory.length}, sales orders ${salesOrders.length} (${openSo} open), purchase orders ${purchaseOrders.length} (${openPo} open)`);

  await db.saveAll({
    inventory,
    assemblies: [],
    siteData,
    salesOrders,
    purchaseOrders,
    mode: 'full',
  });
  await db.setLastSync(new Date().toISOString());
  const counts = await db.getCounts();
  console.log(`[import] poland — inventory ${counts.inventory}, open SOs ${counts.salesOrders}, open POs ${counts.purchaseOrders}`);
  return counts;
}

async function main() {
  const cfg = loadConfig();
  if (!cfg.directory || !fs.existsSync(cfg.directory)) {
    throw new Error(`Import folder not found: ${cfg.directory || '(empty)'}`);
  }
  await db.connect();
  await importFeed(feedPaths(cfg));
  process.exit(0);
}

module.exports = { importFeed, loadConfig, feedPaths, CONFIG_PATH };

if (require.main === module) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

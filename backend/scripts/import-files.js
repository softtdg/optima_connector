'use strict';

// Load the three files listed in import.config.json.
// Inventory comes from the hand-kept rack listing (COMPLETE INVENTORY LISTING.xlsx),
// sales orders from the Optima SO_Report.csv, purchase orders from purchase order.csv.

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

// The rack listing keeps its data on the "Rack" sheet, under a couple of title
// rows; the header row is the one with "TDG Part Number". Each data row is one
// part on one rack, so a part on several racks has several rows.
function readRackListing(filePath) {
  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames.find(name => name.trim().toLowerCase() === 'rack') || wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '', raw: true });
  const headerIdx = rows.findIndex(r => r.some(v => clean(v).toLowerCase() === 'tdg part number'));
  if (headerIdx < 0) throw new Error(`No "TDG Part Number" header on sheet "${sheetName}" of ${filePath}`);
  const header = rows[headerIdx].map(clean);
  return rows.slice(headerIdx + 1).map(r => {
    const row = {};
    header.forEach((name, i) => { if (name) row[name] = r[i]; });
    return row;
  });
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

// Rack quantities are typed by hand: 47, "47 NOK" (rejected stock), "2x0.5"
// (two half kits = 1), "6 R", "3m", "1 rolka", "3 z 9" (3 of 9).
function rackQty(value) {
  if (typeof value === 'number') return { qty: Number.isFinite(value) ? value : 0, nok: false };
  const s = clean(value);
  const nok = /\bnok\b/i.test(s);
  const times = s.match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i);
  if (times) return { qty: round2(num(times[1]) * num(times[2])), nok };
  const lead = s.match(/\d+(?:[.,]\d+)?/);
  return { qty: lead ? num(lead[0]) : 0, nok };
}

const byRack = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// Remaining qty on open order lines, per part number in `known`.
function openQtyByPart(orders, partsOf, known) {
  const totals = new Map();
  for (const order of orders) {
    if (order.status !== 'open') continue;
    for (const line of order.lines) {
      if (!(line.backordered > 0)) continue;
      const part = partsOf(line).map(p => clean(p).toUpperCase()).find(p => known.has(p));
      if (part) totals.set(part, round2((totals.get(part) || 0) + line.backordered));
    }
  }
  return totals;
}

// One item per TDG Part Number, with each rack it sits on as a site. NOK
// (rejected) stock is listed as its own "<rack> (NOK)" site but is left out of
// qty on hand. The listing has no order figures, so On SO / On PO come from the
// open sales and purchase order lines; it has no reorder points.
function buildInventory(rackRows, { salesOrders = [], purchaseOrders = [] } = {}) {
  const parts = new Map();
  let skipped = 0;

  for (const row of rackRows) {
    const code = blankish(col(row, 'TDG Part Number'));
    if (!code) {
      if (blankish(col(row, 'Description')) || blankish(col(row, 'Quantity'))) skipped++;
      continue;
    }
    const key = code.toUpperCase();
    let part = parts.get(key);
    if (!part) {
      part = { code, description: '', uom: '', partNo: '', cost: 0, qty: 0, sites: new Map() };
      parts.set(key, part);
    }
    part.description ||= blankish(col(row, 'Description'));
    part.uom ||= blankish(col(row, 'U/M')).toUpperCase();
    part.partNo ||= blankish(col(row, 'Vendor Part'));
    part.cost ||= num(col(row, 'U/PRC'));

    const { qty, nok } = rackQty(col(row, 'Quantity'));
    if (qty <= 0) continue;
    if (!nok) part.qty = round2(part.qty + qty);
    const rack = blankish(col(row, 'RACK#')) || blankish(col(row, 'Location'));
    if (!rack) continue;
    const siteName = nok ? `${rack} (NOK)` : rack;
    part.sites.set(siteName, round2((part.sites.get(siteName) || 0) + qty));
  }

  const known = new Set(parts.keys());
  const onSO = openQtyByPart(salesOrders, l => [l.tdgItemNo, l.item], known);
  const onPO = openQtyByPart(purchaseOrders, l => [l.item], known);

  const inventory = [];
  const siteData = {};
  for (const [key, part] of parts) {
    const id = `file:inv:${part.code}`;
    const sites = [...part.sites]
      .map(([siteName, qty]) => ({ siteName, qty, qbSiteRef: null }))
      .sort((a, b) => a.siteName.endsWith('(NOK)') - b.siteName.endsWith('(NOK)') || byRack(a.siteName, b.siteName));
    const goodRacks = sites.filter(s => !s.siteName.endsWith('(NOK)')).map(s => s.siteName);
    inventory.push({
      id,
      name: part.code,
      description: part.description,
      partNo: part.partNo || null,
      uom: part.uom || null,
      category: null,
      salesPrice: null,
      cost: part.cost,
      // The sheet's title row says its prices are in euro
      costCurrency: part.cost ? 'EUR' : null,
      avgCost: 0,
      qtyOnHand: part.qty,
      qtyOnOrder: onPO.get(key) || 0,
      qtyOnSO: onSO.get(key) || 0,
      reorderPoint: 0,
      location: goodRacks.join(',') || null,
      consumable: null,
      importedFrom: FILE_TAG,
    });
    if (sites.length) siteData[id] = sites;
  }

  if (skipped) console.log(`[import] Skipped ${skipped} rack row(s) with no TDG Part Number`);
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

// A file entry may be a bare name (read from cfg.directory) or an absolute
// path, which path.resolve keeps as-is — e.g. the inventory listing lives on
// a different drive from the order exports.
function feedPaths(cfg) {
  const dir = cfg.directory || '';
  return {
    inventory: path.resolve(dir, cfg.files.inventory),
    salesOrders: path.resolve(dir, cfg.files.salesOrders),
    purchaseOrders: path.resolve(dir, cfg.files.purchaseOrders),
  };
}

async function importFeed(paths) {
  for (const [label, filePath] of Object.entries(paths)) {
    if (!fs.existsSync(filePath)) throw new Error(`${label} file not found: ${filePath}`);
  }

  const salesOrders = buildSalesOrders([], readCsv(paths.salesOrders));
  const purchaseOrders = buildPurchaseOrders(readCsv(paths.purchaseOrders));
  const { inventory, siteData } = buildInventory(readRackListing(paths.inventory), { salesOrders, purchaseOrders });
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

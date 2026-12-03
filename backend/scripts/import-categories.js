'use strict';
// One-off / repeatable import: bulk-set inventory.category from a QuickBooks
// CSV export (columns: TDG Part Number, Description, Category), matched by
// item name. Usage: node scripts/import-categories.js "C:\path\to\file.csv"
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const { MongoClient } = require('mongodb');

// Same database/collection the dashboard reads — see the note on db.js's exports.
const { MONGO_URL, DB_NAME, INVENTORY_COLLECTION, SOURCE_FILENAME } = require('../db');

const csvPath = process.argv[2];
if (!csvPath) {
  console.error('Usage: node scripts/import-categories.js "<path-to-csv>"');
  process.exit(1);
}

async function main() {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const rows = parse(raw, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true
  });
  console.log(`Parsed ${rows.length} CSV rows`);

  // QuickBooks prefixes RMAT list entries with "(1) RMAT:" (list level + list name) —
  // strip it so only the actual category ("CUSTOM BUY", "STORE-BOUGHT", etc.) is stored
  const normalizeCategory = c => c.replace(/^\(\d+\)\s*RMAT:\s*/i, '').trim();

  const csvMap = new Map();
  let dupes = 0;
  for (const row of rows) {
    const part = (row['TDG Part Number'] || '').trim();
    const cat  = normalizeCategory((row['Category'] || '').trim());
    if (!part) continue;
    if (csvMap.has(part) && csvMap.get(part) !== cat) dupes++;
    csvMap.set(part, cat);
  }
  console.log(`Unique part numbers in CSV: ${csvMap.size} (${dupes} duplicate part# with differing category)`);

  const client = new MongoClient(MONGO_URL);
  await client.connect();
  const db  = client.db(DB_NAME);
  const col = db.collection(INVENTORY_COLLECTION);

  // Only touch QB-sourced docs — 'filename' (lowercase) is the QB-sync marker field,
  // not to be confused with 'fileName' (capital N), which is just a display label
  const dbItems = await col.find({ filename: SOURCE_FILENAME }).project({ _id: 1, name: 1, category: 1 }).toArray();
  console.log(`Inventory items in DB (filename: '${SOURCE_FILENAME}'): ${dbItems.length}`);
  const dbByName = new Map(dbItems.map(d => [d.name, d]));

  let matched = 0, unchanged = 0;
  const ops = [];
  for (const [part, cat] of csvMap) {
    const dbItem = dbByName.get(part);
    if (!dbItem) continue;
    matched++;
    if (dbItem.category === cat) { unchanged++; continue; }
    ops.push({ updateOne: { filter: { _id: dbItem._id }, update: { $set: { category: cat || null } } } });
  }

  let updated = 0;
  if (ops.length > 0) {
    const res = await col.bulkWrite(ops, { ordered: false });
    updated = res.modifiedCount;
  }

  const csvNotInDb = [...csvMap.keys()].filter(p => !dbByName.has(p));
  const dbNotInCsv = dbItems.filter(d => !csvMap.has(d.name));

  console.log('\n=== SUMMARY ===');
  console.log(`CSV rows (unique parts):     ${csvMap.size}`);
  console.log(`DB inventory items:          ${dbItems.length}`);
  console.log(`Matched by name:             ${matched}`);
  console.log(`  - already correct:         ${unchanged}`);
  console.log(`  - updated:                 ${updated}`);
  console.log(`In CSV but NOT in DB:        ${csvNotInDb.length}`);
  console.log(`In DB but NOT in CSV:        ${dbNotInCsv.length}`);

  const outDir = path.dirname(csvPath);
  fs.writeFileSync(path.join(outDir, 'csv-not-in-db.txt'), csvNotInDb.join('\n'));
  fs.writeFileSync(path.join(outDir, 'db-not-in-csv.txt'), dbNotInCsv.map(d => d.name).join('\n'));
  console.log(`\nWrote csv-not-in-db.txt and db-not-in-csv.txt next to the CSV for review.`);

  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });

'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const { startFolderSync, runImport, scheduleInfo } = require('./folderSync');

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/api/data', async (_req, res) => {
  try {
    const counts = await db.getCounts();
    const lastSync = await db.getLastSync();
    const hasData = counts.inventory > 0 || counts.salesOrders > 0 || counts.purchaseOrders > 0;
    const schedule = scheduleInfo();
    res.json({
      status: hasData ? 'loaded' : 'empty',
      lastSync,
      importFolder: schedule.directory,
      importHour: schedule.hour,
      counts: {
        inventory: counts.inventory,
        salesOrders: counts.salesOrders,
        purchaseOrders: counts.purchaseOrders,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/import', async (_req, res) => {
  try {
    res.json(await runImport());
  } catch (e) {
    res.status(e.status || 400).json({ error: e.message });
  }
});

app.get('/api/inventory/export', async (_req, res) => {
  try {
    const items = await db.getAllInventoryForExport();
    const csvEsc = v => {
      const str = v == null ? '' : String(v);
      return str.includes(',') || str.includes('"') || str.includes('\n')
        ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      'Item Name', 'Description', 'Part #', 'UOM', 'Category', 'Location',
      'Qty On Hand', 'Qty On Order', 'Qty On SO', 'Reorder Point',
      // avgCost holds Optima's Price-PLN (the cost converted to PLN), not an average cost
      'Sales Price', 'Cost', 'Cost Currency (from most recent PO)', 'Cost (PLN)', 'Consumable', 'Filename'
    ];
    const rows = items.map(i => [
      i.name, i.description, i.partNo, i.uom, i.category, i.location,
      i.qtyOnHand, i.qtyOnOrder, i.qtyOnSO, i.reorderPoint,
      i.salesPrice, i.cost, i.costCurrency, i.avgCost, i.consumable, i.filename
    ].map(csvEsc).join(','));
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="inventory-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send([headers.join(','), ...rows].join('\r\n'));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/inventory', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page || 1));
  const limit = Math.min(500, parseInt(req.query.limit || 100));
  const q = req.query.q || '';
  const sort = req.query.sort || '';
  const dir = req.query.dir || 'asc';
  try {
    res.json(await db.getInventory(page, limit, q, sort, dir));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/sales-orders', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page || 1));
  const limit = Math.min(200, parseInt(req.query.limit || 50));
  const q = req.query.q || '';
  const sort = req.query.sort || '';
  const dir = req.query.dir || 'asc';
  const orderStatus = req.query.status || '';
  try {
    res.json(await db.getSalesOrders(page, limit, q, sort, dir, orderStatus));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/purchase-orders', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page || 1));
  const limit = Math.min(200, parseInt(req.query.limit || 50));
  const q = req.query.q || '';
  const sort = req.query.sort || '';
  const dir = req.query.dir || 'asc';
  const orderStatus = req.query.status || '';
  try {
    res.json(await db.getPurchaseOrders(page, limit, q, sort, dir, orderStatus));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const FRONTEND_DIST = path.join(__dirname, '..', 'frontend', 'dist');
app.use(express.static(FRONTEND_DIST, { index: false }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
});

const PORT = Number(process.env.PORT) || 3005;

async function start() {
  try {
    await db.connect();
    const counts = await db.getCounts();
    console.log(`Inventory: ${counts.inventory} | Open SOs: ${counts.salesOrders} | Open POs: ${counts.purchaseOrders}`);
    startFolderSync();
  } catch (e) {
    console.error('\n[DB] Could not connect to MongoDB');
    console.error(`[DB] Server: ${db.MONGO_URL} / ${db.DB_NAME}`);
    console.error(`[DB] Error : ${e.message}\n`);
  }

  app.listen(PORT, () => {
    console.log(`\nOptima Poland dashboard API`);
    console.log(`  API : http://localhost:${PORT}/api/data`);
    console.log(`  DB  : ${db.DB_NAME}\n`);
  });
}

start();

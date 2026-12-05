'use strict';

const fs = require('fs');
const path = require('path');
const db = require('./db');
const { importFeed, loadConfig, feedPaths } = require('./scripts/import-files');

const AUTO_DATE_ID = 'lastAutoImportDate';
const INTERVAL_MS = 60 * 1000;

let running = false;

function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizeHour(value) {
  const hour = Number(value);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 23;
}

function scheduleInfo() {
  try {
    const cfg = loadConfig();
    return {
      directory: String(cfg.directory || '').trim(),
      hour: normalizeHour(cfg.hour),
    };
  } catch {
    return { directory: '', hour: 23 };
  }
}

function fileName(filePath) {
  return filePath.split(/[\\/]/).pop();
}

function resolveFeed() {
  const cfg = loadConfig();
  const directory = String(cfg.directory || '').trim();
  if (!directory) throw new Error('Set "directory" in backend/import.config.json');
  if (!fs.existsSync(directory)) throw new Error(`Folder not found: ${directory}`);
  const paths = feedPaths(cfg);
  // Files outside the import folder (e.g. the inventory listing) are shown with their full path.
  const inFolder = filePath => path.dirname(filePath) === path.resolve(directory);
  const missing = Object.values(paths)
    .filter(filePath => !fs.existsSync(filePath))
    .map(filePath => (inFolder(filePath) ? fileName(filePath) : filePath));
  if (missing.length) throw new Error(`Missing in ${directory}: ${missing.join(', ')}`);
  return { directory, paths };
}

async function runImport() {
  if (running) {
    const err = new Error('An update is already running');
    err.status = 409;
    throw err;
  }
  const { directory, paths } = resolveFeed();
  running = true;
  try {
    console.log(`[import] Updating poland from ${directory}`);
    const counts = await importFeed(paths);
    return { ok: true, directory, counts };
  } finally {
    running = false;
  }
}

async function isDailyDue(hour) {
  const last = await db.getMeta(AUTO_DATE_ID);
  const now = new Date();
  const today = localDateStr(now);
  if (last === today) return false;
  if (now.getHours() >= hour) return true;
  if (!last) return false;
  const daysSince = Math.floor((now - new Date(`${last}T00:00:00`)) / 86400000);
  return daysSince >= 2;
}

async function dailyTick() {
  const { directory, hour } = scheduleInfo();
  if (!directory || !fs.existsSync(directory)) return;
  if (!(await isDailyDue(hour))) return;
  try {
    await runImport();
    await db.setMeta(AUTO_DATE_ID, localDateStr());
    console.log(`[import] Daily update done for ${localDateStr()}`);
  } catch (e) {
    console.error(`[import] Daily update failed: ${e.message}`);
  }
}

function startFolderSync() {
  const { directory, hour } = scheduleInfo();
  const label = `${String(hour).padStart(2, '0')}:00`;
  console.log(`[import] Daily update at ${label} from ${directory || '(no folder set)'}`);
  dailyTick().catch(err => console.error('[import]', err.message));
  setInterval(() => {
    dailyTick().catch(err => console.error('[import]', err.message));
  }, INTERVAL_MS);
}

module.exports = { startFolderSync, runImport, scheduleInfo };

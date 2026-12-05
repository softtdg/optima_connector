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
  const inFolder = filePath => path.dirname(filePath) === path.resolve(directory);
  const missing = Object.values(paths).filter(filePath => !fs.existsSync(filePath));
  const missingHere = missing.filter(inFolder).map(fileName);
  if (missingHere.length) throw new Error(`Missing in ${directory}: ${missingHere.join(', ')}`);
  if (missing.length) throw new Error(unreachableReason(missing[0]));
  return { directory, paths };
}

// Why a file kept outside the import folder (the inventory listing on the file
// server) can't be read. A mapped drive letter only exists for the Windows user
// who mapped it, and a service account may reach a share but not every folder on
// it. Node reports a file in a folder the account may not open as "not found",
// so walk up to the deepest folder that exists and try to list it.
function unreachableReason(filePath) {
  let dir = path.dirname(filePath);
  let next = path.basename(filePath);
  while (!fs.existsSync(dir)) {
    const up = path.dirname(dir);
    if (up === dir) return `Cannot reach ${dir.replace(/\\$/, '')} from the server: ${filePath}`;
    next = path.basename(dir);
    dir = up;
  }
  const denied = target => {
    try { fs.readdirSync(target); return false; } catch (e) { return e.code === 'EPERM' || e.code === 'EACCES'; }
  };
  if (denied(dir)) return `No permission to open ${dir} from the server: ${filePath}`;
  // Over a network share, opening a folder the account may not enter fails with
  // UNKNOWN (or EPERM/EACCES), while a name that isn't there gives ENOENT.
  try { fs.statSync(path.join(dir, next)); } catch (e) {
    if (e.code !== 'ENOENT') return `No permission to open ${path.join(dir, next)} from the server: ${filePath}`;
  }
  // The file server hides a folder from an account that may not open it, so
  // "not there" can also mean the server's Windows account has no access.
  return `File not found: ${filePath} (the server cannot see "${next}" in ${dir}: it is missing, or the server's Windows account has no access to it)`;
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

#!/usr/bin/env node
/**
 * Safely enable, disable, or uninstall agy-tuibar in ~/.gemini/antigravity-cli/settings.json.
 * Always creates a timestamped backup before modifying an existing settings file.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, 'statusline.mjs');
const SETTINGS_PATH =
  process.env.AGY_SETTINGS_PATH ||
  path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');

const arg = process.argv[2] || '--enable';
const stackWithDefault = process.argv.includes('--stack');

function loadSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) return {};
  const raw = fs.readFileSync(SETTINGS_PATH, 'utf8');
  return JSON.parse(raw);
}

function saveSettings(settings) {
  const dir = path.dirname(SETTINGS_PATH);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(SETTINGS_PATH)) {
    const backupPath = `${SETTINGS_PATH}.bak.${Date.now()}`;
    fs.copyFileSync(SETTINGS_PATH, backupPath);
    console.log(`Backup saved: ${backupPath}`);
  }
  const tmpPath = `${SETTINGS_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, SETTINGS_PATH);
}

function buildCommand() {
  const nodeBin = process.execPath;
  const quote = (s) => (/\s/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  return `${quote(nodeBin)} ${quote(SCRIPT_PATH)}`;
}

if (arg === '--enable' || arg === 'enable') {
  fs.chmodSync(SCRIPT_PATH, 0o755);
  const settings = loadSettings();
  const prev = settings.statusLine && typeof settings.statusLine === 'object' ? settings.statusLine : {};
  settings.statusLine = {
    ...prev,
    type: 'command',
    command: buildCommand(),
    enabled: true,
    ...(stackWithDefault ? { stack_with_default: true } : {}),
  };
  saveSettings(settings);
  console.log(`Enabled agy-tuibar in ${SETTINGS_PATH}`);
  console.log(`Command: ${settings.statusLine.command}`);
} else if (arg === '--disable' || arg === 'disable') {
  const settings = loadSettings();
  if (settings.statusLine && typeof settings.statusLine === 'object') {
    settings.statusLine.enabled = false;
    saveSettings(settings);
    console.log(`Disabled statusLine in ${SETTINGS_PATH}`);
  } else {
    console.log('No statusLine config found.');
  }
} else if (arg === '--uninstall' || arg === 'uninstall') {
  const settings = loadSettings();
  settings.statusLine = {
    type: '',
    command: '',
    enabled: false,
  };
  saveSettings(settings);
  console.log(`Cleared statusLine command in ${SETTINGS_PATH}`);
} else {
  console.error('Usage: node install.mjs [--enable [--stack] | --disable | --uninstall]');
  process.exit(1);
}

#!/usr/bin/env node
/**
 * agy-tuibar: Custom status line renderer for Antigravity CLI (agy).
 *
 * Reads the JSON state payload piped to stdin by `agy` and prints a
 * terminal-width-aware status bar showing:
 *   Line 1: agent state · vim/cycle mode · model · project (git branch) · session
 *   Line 2: context bar & tokens · cache hit · plan tier · quota buckets · cost · counts
 *
 * Zero external dependencies. Safe fallback on malformed/empty input. Always exits 0.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const USE_COLOR =
  !process.env.NO_COLOR &&
  process.env.TERM !== 'dumb' &&
  process.env.AGY_TUIBAR_COLOR !== '0';

const ANSI_RE = /\x1b\[[0-9;]*m/g;

function c(code, text) {
  if (!USE_COLOR || text === '') return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

const style = {
  reset: (s) => c('0', s),
  bold: (s) => c('1', s),
  dim: (s) => c('2', s),
  red: (s) => c('31', s),
  green: (s) => c('32', s),
  yellow: (s) => c('33', s),
  blue: (s) => c('34', s),
  magenta: (s) => c('35', s),
  cyan: (s) => c('36', s),
  white: (s) => c('37', s),
  brightBlack: (s) => c('90', s),
  brightRed: (s) => c('91', s),
  brightGreen: (s) => c('92', s),
  brightYellow: (s) => c('93', s),
  brightBlue: (s) => c('94', s),
  brightMagenta: (s) => c('95', s),
  brightCyan: (s) => c('96', s),
  boldGreen: (s) => c('1;32', s),
  boldYellow: (s) => c('1;33', s),
  boldRed: (s) => c('1;31', s),
  boldCyan: (s) => c('1;36', s),
  boldMagenta: (s) => c('1;35', s),
  boldBlue: (s) => c('1;34', s),
  bgBlue: (s) => c('44;97;1', s),
  bgYellow: (s) => c('43;30;1', s),
  bgGreen: (s) => c('42;30;1', s),
  bgMagenta: (s) => c('45;97;1', s),
  bgRed: (s) => c('41;97;1', s),
};

export function stripAnsi(str) {
  return String(str).replace(ANSI_RE, '');
}

/**
 * Return approximate terminal column width for a single Unicode code point.
 * Handles East Asian Wide / Fullwidth characters and common wide emojis.
 */
function charWidth(codePoint) {
  if (codePoint === 0) return 0;
  // Combining marks & variation selectors
  if (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    codePoint === 0x200d
  ) {
    return 0;
  }
  // Common CJK / Fullwidth / Wide ranges
  if (
    codePoint >= 0x1100 &&
    (codePoint <= 0x115f ||
      codePoint === 0x2329 ||
      codePoint === 0x232a ||
      (codePoint >= 0x2e80 && codePoint <= 0xa4cf && codePoint !== 0x303f) ||
      (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
      (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
      (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
      (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
      (codePoint >= 0xff00 && codePoint <= 0xff60) ||
      (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
      (codePoint >= 0x1f300 && codePoint <= 0x1faff) ||
      (codePoint >= 0x20000 && codePoint <= 0x3fffd))
  ) {
    return 2;
  }
  return 1;
}

export function stringWidth(str) {
  const plain = stripAnsi(str);
  let width = 0;
  for (const ch of plain) {
    width += charWidth(ch.codePointAt(0));
  }
  return width;
}

export function truncatePlain(str, maxCols) {
  const s = String(str ?? '').replace(/\s+/g, ' ').trim();
  if (maxCols <= 0) return '';
  if (stringWidth(s) <= maxCols) return s;
  if (maxCols <= 1) return '…';
  let out = '';
  let used = 0;
  for (const ch of s) {
    const w = charWidth(ch.codePointAt(0));
    if (used + w + 1 > maxCols) break;
    out += ch;
    used += w;
  }
  return out + '…';
}

export function formatTokens(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '--';
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 1_000) {
    const v = n / 1_000;
    return v >= 100 ? `${Math.round(v)}k` : `${v.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(Math.round(n));
}

export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return '';
  }
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return h > 0 ? `${d}d${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h${m}m` : `${h}h`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

/**
 * Render a sleek horizontal progress bar.
 * When `invert` is false (e.g. context usage): higher % = warning/red.
 * When `invert` is true  (e.g. remaining quota): lower % = warning/red.
 */
export function renderBar(percent, width = 10, { invert = false } = {}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * width);
  const empty = Math.max(0, width - filled);
  let colorFn;
  if (invert) {
    colorFn = clamped <= 15 ? style.brightRed : clamped <= 40 ? style.brightYellow : style.brightGreen;
  } else {
    colorFn = clamped >= 85 ? style.brightRed : clamped >= 65 ? style.brightYellow : style.brightGreen;
  }
  return colorFn('━'.repeat(filled)) + style.brightBlack('─'.repeat(empty));
}

/**
 * Read current Git branch directly from `.git/HEAD` without spawning a subprocess.
 * Supports normal repos, linked worktrees, and submodules.
 */
export function readGitBranch(startDir) {
  if (!startDir) return '';
  let dir = path.resolve(startDir);
  for (let i = 0; i < 16; i += 1) {
    const dotGit = path.join(dir, '.git');
    try {
      const stat = fs.statSync(dotGit);
      let gitDir = dotGit;
      if (stat.isFile()) {
        const ptr = fs.readFileSync(dotGit, 'utf8').trim();
        const match = ptr.match(/^gitdir:\s*(.+)$/i);
        if (!match) return '';
        gitDir = path.resolve(dir, match[1].trim());
      }
      const headPath = path.join(gitDir, 'HEAD');
      const head = fs.readFileSync(headPath, 'utf8').trim();
      const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
      if (refMatch) return refMatch[1];
      if (/^[0-9a-f]{7,40}$/i.test(head)) return head.slice(0, 7);
      return '';
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return '';
}

function formatState(agentState) {
  switch (agentState) {
    case 'working':
      return style.boldCyan('● WORK');
    case 'tool_use':
      return style.boldBlue('● TOOL');
    case 'reviewing':
      return style.boldYellow('● REVIEW');
    case 'authenticating':
      return style.boldMagenta('● AUTH');
    case 'initializing':
      return style.dim('● INIT');
    case 'error':
      return style.boldRed('● ERR');
    case 'idle':
    default:
      return style.boldGreen('● READY');
  }
}

function formatModel(model) {
  if (!model) return '';
  let name = String(model.display_name || model.id || '').trim();
  if (!name) return '';
  // Shorten verbose "Gemini " prefix if very long or normalize effort display
  name = name
    .replace(/\s*\(Medium\)/i, ' (M)')
    .replace(/\s*\(High\)/i, ' (H)')
    .replace(/\s*\(Low\)/i, ' (L)')
    .replace(/\s*\(Extra\)/i, ' (X)')
    .replace(/\s*\(Max\)/i, ' (Max)');
  return style.cyan(truncatePlain(name, 26));
}

function uriToPath(uri) {
  if (!uri || typeof uri !== 'string') return '';
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return '';
    }
  }
  return uri;
}

function loadProjectById(projectsDir, projectId) {
  if (!projectId) return '';
  try {
    const raw = fs.readFileSync(path.join(projectsDir, `${projectId}.json`), 'utf8');
    const obj = JSON.parse(raw);
    return obj?.name ? String(obj.name).trim() : '';
  } catch {
    return '';
  }
}

function matchProjectByDir(projectsDir, targetDir) {
  if (!targetDir) return '';
  const resolved = path.resolve(targetDir);
  let bestLen = -1;
  let bestName = '';

  let files;
  try {
    files = fs.readdirSync(projectsDir);
  } catch {
    return '';
  }

  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    try {
      const obj = JSON.parse(fs.readFileSync(path.join(projectsDir, file), 'utf8'));
      const name = obj?.name ? String(obj.name).trim() : '';
      const resources = obj?.projectResources?.resources;
      if (!name || !Array.isArray(resources)) continue;
      for (const r of resources) {
        const uri = r?.folderUri || r?.gitFolder?.folderUri || '';
        const folder = uriToPath(uri);
        if (!folder) continue;
        const norm = path.resolve(folder);
        if (resolved === norm || resolved.startsWith(norm + path.sep)) {
          if (norm.length > bestLen) {
            bestLen = norm.length;
            bestName = name;
          }
        }
      }
    } catch {
      // ignore malformed project file
    }
  }
  return bestName;
}

let sqliteModulePromise;
async function lookupConversationProjectId(dbPath, conversationId) {
  if (!conversationId || !fs.existsSync(dbPath)) return '';
  try {
    if (!sqliteModulePromise) {
      sqliteModulePromise = import('node:sqlite').catch(() => null);
    }
    const mod = await sqliteModulePromise;
    if (!mod?.DatabaseSync) return '';
    const db = new mod.DatabaseSync(dbPath, { readOnly: true });
    try {
      const row = db
        .prepare('SELECT project_id FROM conversation_summaries WHERE conversation_id = ?')
        .get(conversationId);
      return row?.project_id ? String(row.project_id) : '';
    } finally {
      db.close();
    }
  } catch {
    return '';
  }
}

/**
 * Resolve the agy Project name (not just directory basename).
 * Checks:
 *   1. Direct payload fields (`project_id`, `project`)
 *   2. `~/.gemini/antigravity-cli/conversation_summaries.db` (by `conversation_id`) -> `~/.gemini/config/projects/<id>.json`
 *   3. Longest `folderUri` prefix match across `~/.gemini/config/projects/*.json`
 */
export async function resolveAgyProjectName(data = {}, options = {}) {
  const home = options.homeDir || os.homedir();
  const projectsDir = options.projectsDir || path.join(home, '.gemini', 'config', 'projects');
  const dbPath =
    options.dbPath || path.join(home, '.gemini', 'antigravity-cli', 'conversation_summaries.db');

  if (data.project?.name) return String(data.project.name).trim();
  const directId = data.project_id || data.project?.id || '';
  if (directId) {
    const name = loadProjectById(projectsDir, directId);
    if (name) return name;
  }

  const convId = data.conversation_id || data.session_id || '';
  if (convId) {
    const projectId = await lookupConversationProjectId(dbPath, convId);
    if (projectId) {
      const name = loadProjectById(projectsDir, projectId);
      if (name) return name;
    }
  }

  const currentDir = data.workspace?.current_dir || data.workspace?.project_dir || data.cwd || '';
  if (currentDir) {
    const matched = matchProjectByDir(projectsDir, currentDir);
    if (matched) return matched;
  }
  return '';
}

function formatProject(data, branch, agyProjectName = '') {
  const currentDir = data.workspace?.current_dir || data.cwd || process.cwd() || '';
  const projectDir = data.workspace?.project_dir || currentDir;
  if (!agyProjectName && !projectDir && !currentDir) return '';

  let label = agyProjectName;
  if (!label) {
    const baseName = path.basename(projectDir || currentDir) || projectDir || currentDir;
    label = baseName;
    if (projectDir && currentDir && currentDir !== projectDir) {
      const rel = path.relative(projectDir, currentDir);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        label = `${baseName}/${rel}`;
      }
    }
  }
  label = truncatePlain(label, 24);

  let out = style.brightBlue(label);
  if (branch) {
    out += ' ' + style.brightBlack('⎇ ') + style.magenta(truncatePlain(branch, 18));
  } else if (data.vcs?.type && data.vcs.type !== 'git') {
    out += ' ' + style.dim(`(${data.vcs.type})`);
  }
  return out;
}

function formatSession(data, maxTitleCols = 22) {
  const convId = data.conversation_id || data.session_id || '';
  const shortId = convId ? convId.slice(0, 6) : '';
  const title = data.conversation_title ? String(data.conversation_title).trim() : '';

  if (!title && !shortId) {
    return style.dim('new session');
  }
  const parts = [];
  if (title) {
    parts.push(style.white(truncatePlain(title, maxTitleCols)));
  }
  if (shortId) {
    parts.push(style.brightBlack(`#${shortId}`));
  }
  return parts.join(' ');
}

function formatContext(cw, barWidth = 10) {
  if (!cw || typeof cw !== 'object') {
    return `${style.dim('CTX')}  ${style.brightBlack('--')}`;
  }

  const size = typeof cw.context_window_size === 'number' ? cw.context_window_size : 0;
  const current = cw.current_usage;
  const totalIn = typeof cw.total_input_tokens === 'number' ? cw.total_input_tokens : 0;

  let usedPct =
    typeof cw.used_percentage === 'number' && Number.isFinite(cw.used_percentage)
      ? cw.used_percentage
      : null;

  // Use actual input + cache tokens (excluding output_tokens).
  // Never back-calculate usedTokens from used_percentage * context_window_size,
  // because used_percentage may be aligned with an auto-compaction ceiling.
  const hasCurrent = current && typeof current === 'object';
  const usedTokens = hasCurrent
    ? (current.input_tokens || 0) +
      (current.cache_read_input_tokens || 0) +
      (current.cache_creation_input_tokens || 0)
    : totalIn;

  if (usedPct === null && size > 0 && usedTokens > 0) {
    usedPct = (usedTokens / size) * 100;
  }

  const parts = [style.dim('CTX')];
  if (usedPct !== null) {
    const pctColor =
      usedPct >= 85 ? style.brightRed : usedPct >= 65 ? style.brightYellow : style.brightGreen;
    if (barWidth > 0) parts.push(renderBar(usedPct, barWidth, { invert: false }));
    parts.push(pctColor(`${usedPct.toFixed(usedPct >= 10 ? 0 : 1)}%`));
  }

  if (size > 0 && usedTokens > 0) {
    parts.push(style.brightBlack(`${formatTokens(usedTokens)} / ${formatTokens(size)}`));
  } else if (usedTokens > 0) {
    parts.push(style.brightBlack(formatTokens(usedTokens)));
  } else if (usedPct === null) {
    parts.push(style.brightBlack('--'));
  }

  return parts.join('  ');
}

function formatCache(cw) {
  const cur = cw?.current_usage;
  if (!cur || typeof cur !== 'object') {
    return `${style.dim('CACHE')}  ${style.brightBlack('--')}`;
  }
  const cacheRead = Number(cur.cache_read_input_tokens || 0);
  const cacheCreate = Number(cur.cache_creation_input_tokens || 0);
  const input = Number(cur.input_tokens || 0);
  const denom = input + cacheRead + cacheCreate;

  if (cacheRead === 0 && cacheCreate === 0) {
    return `${style.dim('CACHE')}  ${style.brightBlack('0')}`;
  }

  const hitPct = denom > 0 ? Math.min(100, (cacheRead / denom) * 100) : 0;
  const hitColor =
    hitPct >= 70 ? style.brightGreen : hitPct >= 30 ? style.brightCyan : style.brightYellow;

  let text = `${style.dim('CACHE')}  ${hitColor(formatTokens(cacheRead))}`;
  if (denom > 0) {
    text += ` ${hitColor(`(${Math.round(hitPct)}%)`)}`;
  }
  if (cacheCreate > 0) {
    text += `  ${style.brightBlack(`+${formatTokens(cacheCreate)}`)}`;
  }
  return text;
}

function shortBucketLabel(id) {
  const lower = String(id).toLowerCase();
  if (lower.includes('5h') || lower.includes('5-hour') || lower.includes('five')) return '5h';
  if (lower.includes('week')) return 'wk';
  if (lower.includes('day') || lower.includes('daily')) return 'day';
  if (lower.includes('month')) return 'mo';
  return (
    lower
      .replace(/^(?:gemini|claude|anthropic|3p)[-_]?/, '')
      .replace(/[-_]+/g, '')
      .slice(0, 6) || 'q'
  );
}

export function detectModelFamily(model) {
  if (!model || typeof model !== 'object') return '';
  const text = `${model.id || ''} ${model.display_name || ''}`.toLowerCase();
  if (/\b(?:claude|anthropic|opus|sonnet|haiku)\b/.test(text)) return 'claude';
  if (/\b(?:gemini|argon|helium|neon|carbon|hydrogen)\b/.test(text)) return 'gemini';
  return '';
}

function detectBucketFamily(id) {
  const lower = String(id).toLowerCase();
  if (/claude|anthropic|opus|sonnet|haiku/.test(lower)) return 'claude';
  if (/gemini/.test(lower)) return 'gemini';
  if (/(?:^|[-_])(?:3p|third[-_]?party|partner)(?:$|[-_])/.test(lower)) return '3p';
  return 'generic';
}

function selectQuotaEntriesForModel(entries, model) {
  const family = detectModelFamily(model);
  if (!family || entries.length === 0) return entries;

  if (family === 'claude') {
    const claudeBuckets = entries.filter((e) => detectBucketFamily(e.id) === 'claude');
    if (claudeBuckets.length > 0) return claudeBuckets;
    const thirdPartyBuckets = entries.filter((e) => detectBucketFamily(e.id) === '3p');
    if (thirdPartyBuckets.length > 0) return thirdPartyBuckets;
    const genericBuckets = entries.filter((e) => detectBucketFamily(e.id) === 'generic');
    if (genericBuckets.length > 0) return genericBuckets;
    return entries;
  }

  if (family === 'gemini') {
    const geminiBuckets = entries.filter((e) => detectBucketFamily(e.id) === 'gemini');
    if (geminiBuckets.length > 0) return geminiBuckets;
    const genericBuckets = entries.filter((e) => detectBucketFamily(e.id) === 'generic');
    if (genericBuckets.length > 0) return genericBuckets;
    return entries;
  }

  return entries;
}

function formatQuotaGroupTag(bucketFamily, modelFamily) {
  if (bucketFamily === 'claude' || (bucketFamily === '3p' && modelFamily === 'claude')) {
    return 'Claude';
  }
  if (bucketFamily === '3p') return '3P';
  if (bucketFamily === 'gemini') return 'Gemini';
  return '';
}

function formatQuotaItems(quota, planTier, { maxBuckets = 2, barWidth = 8, model = null } = {}) {
  const items = [];
  const modelFamily = detectModelFamily(model);

  if (quota && typeof quota === 'object') {
    const allEntries = Object.entries(quota)
      .filter(([, v]) => v && typeof v === 'object' && !v.disabled)
      .map(([id, v]) => ({ id, ...v }));

    const entries = selectQuotaEntriesForModel(allEntries, model).sort((a, b) => {
      const fa = typeof a.remaining_fraction === 'number' ? a.remaining_fraction : 1;
      const fb = typeof b.remaining_fraction === 'number' ? b.remaining_fraction : 1;
      if (Math.abs(fa - fb) > 0.01) return fa - fb;
      const ra = typeof a.reset_in_seconds === 'number' ? a.reset_in_seconds : Infinity;
      const rb = typeof b.reset_in_seconds === 'number' ? b.reset_in_seconds : Infinity;
      return ra - rb;
    });

    const chosen = entries.slice(0, maxBuckets);
    const groupTag =
      chosen.length > 0 ? formatQuotaGroupTag(detectBucketFamily(chosen[0].id), modelFamily) : '';
    const tierBadge = groupTag || (planTier ? String(planTier) : '');
    if (tierBadge) {
      items.push(style.brightMagenta(tierBadge));
    }

    for (const b of chosen) {
      const label = shortBucketLabel(b.id);
      const reset = formatDuration(b.reset_in_seconds);
      if (typeof b.remaining_fraction === 'number') {
        const pct = Math.max(0, Math.min(100, b.remaining_fraction * 100));
        const pctColor =
          pct <= 15 ? style.brightRed : pct <= 40 ? style.brightYellow : style.brightGreen;
        const bar = barWidth > 0 ? `${renderBar(pct, barWidth, { invert: true })} ` : '';
        let seg = `${style.dim(label)} ${bar}${pctColor(`${Math.round(pct)}%`)}`;
        if (reset) seg += ` ${style.brightBlack(`(${reset})`)}`;
        items.push(seg);
      } else if (typeof b.remaining_amount === 'number') {
        let seg = `${style.dim(label)} ${style.brightCyan(String(b.remaining_amount))}`;
        if (reset) seg += ` ${style.brightBlack(`(${reset})`)}`;
        items.push(seg);
      }
    }
  } else if (planTier) {
    items.push(style.brightMagenta(String(planTier)));
  }

  return items;
}

function formatCost(cost) {
  if (!cost || typeof cost.total_usd !== 'number' || !Number.isFinite(cost.total_usd)) {
    return '';
  }
  const prefix = cost.estimated ? '~' : '';
  const val = cost.total_usd >= 1 ? cost.total_usd.toFixed(2) : cost.total_usd.toFixed(3);
  return style.brightBlack(`${prefix}$${val}`);
}

function formatCounters(data) {
  const tags = [];
  if (data.tool_confirmation_pending) {
    tags.push(style.bgYellow(' CONFIRM '));
  }
  if (data.sandbox?.enabled) {
    tags.push(style.cyan('SBX'));
  }
  if (data.exceeds_200k_tokens) {
    tags.push(style.brightRed('>200k'));
  }
  if (Array.isArray(data.subagents)) {
    const running = data.subagents.filter((s) => s?.status === 'running').length;
    if (running > 0) tags.push(style.brightCyan(`${running}S`));
  }
  if (typeof data.task_count === 'number' && data.task_count > 0) {
    tags.push(style.brightYellow(`${data.task_count}T`));
  }
  if (typeof data.artifact_count === 'number' && data.artifact_count > 0) {
    tags.push(style.dim(`${data.artifact_count}A`));
  }
  if (typeof data.pending_input_count === 'number' && data.pending_input_count > 0) {
    tags.push(style.brightMagenta(`${data.pending_input_count}Q`));
  }
  return tags.join(' ');
}

function joinFitting(segments, sep, maxWidth) {
  const nonEmpty = segments.filter(Boolean);
  if (!maxWidth || maxWidth <= 0) return nonEmpty.join(sep);

  const sepW = stringWidth(sep);
  const kept = [];
  let used = 0;

  for (let i = 0; i < nonEmpty.length; i += 1) {
    const seg = nonEmpty[i];
    const w = stringWidth(seg);
    const needed = i === 0 ? w : sepW + w;
    if (kept.length === 0 || used + needed <= maxWidth) {
      kept.push(seg);
      used += needed;
    }
  }
  return kept.join(sep);
}

export function renderStatusLine(data = {}, options = {}) {
  const safe = data && typeof data === 'object' ? data : {};
  const termWidth =
    Number(options.terminalWidth ?? safe.terminal_width ?? process.stdout.columns ?? 0) || 100;
  const sep = style.brightBlack(' │ ');
  const branch =
    options.branch !== undefined
      ? options.branch
      : readGitBranch(
          safe.workspace?.current_dir || safe.workspace?.project_dir || safe.cwd || process.cwd()
        );

  const state = formatState(safe.agent_state);
  const model = formatModel(safe.model);
  const project = formatProject(safe, branch, options.projectName || '');
  const session = formatSession(safe, termWidth >= 110 ? 22 : 14);
  const counters = formatCounters(safe);
  const cost = formatCost(safe.cost);

  if (termWidth < 68) {
    // Compact single-line layout for narrow terminals (keep project visible)
    const ctx = formatContext(safe.context_window, 0);
    const cache = formatCache(safe.context_window);
    const quota = formatQuotaItems(safe.quota, safe.plan_tier, {
      maxBuckets: 1,
      barWidth: 0,
      model: safe.model,
    });
    return joinFitting([state, project, ctx, cache, quota[0]], sep, termWidth);
  }

  const ctxBarWidth = termWidth >= 100 ? 8 : 5;
  const quotaBarWidth = termWidth >= 100 ? 6 : 4;
  const ctx = formatContext(safe.context_window, ctxBarWidth);
  const cache = formatCache(safe.context_window);
  const quotaItems = formatQuotaItems(safe.quota, safe.plan_tier, {
    maxBuckets: termWidth >= 96 ? 2 : 1,
    barWidth: quotaBarWidth,
    model: safe.model,
  });

  const line1 = joinFitting([state, model, ctx, project, session], sep, termWidth);
  const line2 = joinFitting([cache, ...quotaItems, cost, counters], sep, termWidth);
  return `${line1}\n${line2}`;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function main() {
  try {
    const data = await readStdin();
    const projectName = await resolveAgyProjectName(data);
    const out = renderStatusLine(data, { projectName });
    process.stdout.write(out);
  } catch {
    // Never fail loudly in status line to avoid hitting agy's 30-failure auto-disable.
    process.stdout.write('● READY');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}

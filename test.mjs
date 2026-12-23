import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  detectModelFamily,
  formatDuration,
  formatTokens,
  readGitBranch,
  renderStatusLine,
  resolveAgyProjectName,
  stringWidth,
  stripAnsi,
  truncatePlain,
} from './statusline.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, 'statusline.mjs');

const SAMPLE_FULL = {
  cwd: '/Users/demo/workspace/agy-tuibar',
  session_id: 'd57fa25e-1237-4c70-bc8d-b7ca67657597',
  conversation_id: 'd57fa25e-1237-4c70-bc8d-b7ca67657597',
  conversation_title: '编写 agy tui statusline 插件',
  model: {
    id: 'Gemini Helium (Medium)',
    display_name: 'Gemini Helium (Medium)',
    effort: 'medium',
  },
  workspace: {
    current_dir: '/Users/demo/workspace/agy-tuibar',
    project_dir: '/Users/demo/workspace/agy-tuibar',
  },
  context_window: {
    total_input_tokens: 88244,
    total_output_tokens: 61074,
    context_window_size: 1048576,
    used_percentage: 14.24,
    remaining_percentage: 85.76,
    current_usage: {
      input_tokens: 63382,
      output_tokens: 346,
      cache_creation_input_tokens: 4096,
      cache_read_input_tokens: 20857,
    },
  },
  exceeds_200k_tokens: false,
  quota: {
    'gemini-5h': {
      remaining_fraction: 0.72,
      reset_in_seconds: 9420,
    },
    'gemini-weekly': {
      remaining_fraction: 0.9378,
      reset_in_seconds: 560580,
    },
  },
  agent_state: 'idle',
  vcs: { type: 'git' },
  cycle_mode: 'plan',
  sandbox: { enabled: false },
  artifact_count: 2,
  plan_tier: 'Pro',
  task_count: 1,
  subagents: [{ name: 'research', role: 'Researcher', status: 'running' }],
  vim: { mode: 'NORMAL' },
  terminal_width: 120,
  cost: {
    total_usd: 0.4213,
    subagent_usd: 0,
    estimated: false,
  },
};

const SAMPLE_HIGH_LOAD = {
  ...SAMPLE_FULL,
  agent_state: 'working',
  vim: { mode: 'INSERT' },
  tool_confirmation_pending: true,
  sandbox: { enabled: true },
  exceeds_200k_tokens: true,
  context_window: {
    total_input_tokens: 220000,
    total_output_tokens: 18000,
    context_window_size: 256000,
    used_percentage: 92.5,
    current_usage: {
      input_tokens: 10000,
      output_tokens: 500,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 90000,
    },
  },
  quota: {
    'gemini-5h': {
      remaining_fraction: 0.12,
      reset_in_seconds: 1800,
    },
  },
  terminal_width: 120,
};

if (process.argv.includes('--preview')) {
  const scenarios = [
    ['Full (120 cols, idle, 2 quotas)', SAMPLE_FULL, 'feat/statusline'],
    ['High load (120 cols, working, confirm)', SAMPLE_HIGH_LOAD, 'main'],
    ['Narrow (60 cols)', { ...SAMPLE_FULL, terminal_width: 60 }, 'feat/statusline'],
    ['Empty / cold start', { terminal_width: 100 }, ''],
  ];
  for (const [label, payload, branch] of scenarios) {
    console.log(`\n=== ${label} ===`);
    console.log(renderStatusLine(payload, { branch }));
  }
  process.exit(0);
}

test('formatTokens handles small, k, and M ranges', () => {
  assert.equal(formatTokens(0), '0');
  assert.equal(formatTokens(512), '512');
  assert.equal(formatTokens(1500), '1.5k');
  assert.equal(formatTokens(20857), '20.9k');
  assert.equal(formatTokens(149000), '149k');
  assert.equal(formatTokens(1048576), '1M');
  assert.equal(formatTokens(2500000), '2.5M');
});

test('formatDuration formats days, hours, minutes, and seconds', () => {
  assert.equal(formatDuration(0), '');
  assert.equal(formatDuration(45), '45s');
  assert.equal(formatDuration(1800), '30m');
  assert.equal(formatDuration(9420), '2h37m');
  assert.equal(formatDuration(560580), '6d11h');
});

test('stringWidth and truncatePlain handle CJK and ANSI', () => {
  assert.equal(stringWidth('\x1b[32mREADY\x1b[0m'), 5);
  assert.equal(stringWidth('中文'), 4);
  assert.equal(truncatePlain('你好世界测试', 6), '你好…');
});

test('readGitBranch reads normal .git/HEAD and detached HEAD', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tuibar-'));
  try {
    fs.mkdirSync(path.join(tmp, '.git'));
    fs.writeFileSync(path.join(tmp, '.git', 'HEAD'), 'ref: refs/heads/feat/demo\n');
    assert.equal(readGitBranch(tmp), 'feat/demo');

    fs.writeFileSync(path.join(tmp, '.git', 'HEAD'), '0123456789abcdef0123456789abcdef01234567\n');
    assert.equal(readGitBranch(tmp), '0123456');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('renderStatusLine stacks metrics compactly without mode badges', () => {
  const out = stripAnsi(renderStatusLine(SAMPLE_FULL, { branch: 'feat/statusline' }));
  const lines = out.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /READY/);
  assert.doesNotMatch(lines[0], /\bNOR\b|\bINS\b|\bPLAN\b/);
  assert.match(lines[0], /Gemini Helium \(M\).*CTX.*14%/);
  assert.match(lines[0], /agy-tuibar/);
  assert.match(lines[0], /feat\/statusline/);

  assert.match(lines[1], /CACHE\s+20\.9k \(24%\)/);
  assert.match(lines[1], /\+4\.1k/);
  assert.match(lines[1], /Gemini/);
  assert.match(lines[1], /5h [━─]+ 72% \(2h37m\)/);
});

test('renderStatusLine falls back to cwd for project name', () => {
  const out = stripAnsi(renderStatusLine({ terminal_width: 100 }, { branch: '' }));
  assert.match(out.split('\n')[0], new RegExp(path.basename(process.cwd())));
});

test('resolveAgyProjectName matches folderUri from projects directory', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-proj-'));
  try {
    const projectsDir = path.join(tmp, 'projects');
    fs.mkdirSync(projectsDir, { recursive: true });
    fs.writeFileSync(
      path.join(projectsDir, 'p1.json'),
      JSON.stringify({
        id: 'p1',
        name: 'MyAgyProject',
        projectResources: {
          resources: [{ folderUri: 'file:///Users/demo/repo' }],
        },
      })
    );
    const name = await resolveAgyProjectName(
      { workspace: { current_dir: '/Users/demo/repo/sub' } },
      { projectsDir, dbPath: path.join(tmp, 'missing.db') }
    );
    assert.equal(name, 'MyAgyProject');

    const rendered = stripAnsi(
      renderStatusLine(
        { workspace: { current_dir: '/Users/demo/repo/sub' }, terminal_width: 100 },
        { projectName: name, branch: '' }
      )
    );
    assert.match(rendered, /MyAgyProject/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('renderStatusLine uses real input+cache tokens without back-calculating from percentage', () => {
  const rendered = stripAnsi(
    renderStatusLine(SAMPLE_FULL, { branch: 'feat/statusline' })
  );
  // 63382 + 4096 + 20857 = 88335 (88.3k), NOT 14.24% * 1048576 (149k)
  assert.match(rendered, /CTX\s+[━─]+\s+14%\s+88\.3k \/ 1M/);
});

test('renderStatusLine collapses cleanly on narrow terminals', () => {
  const out = stripAnsi(
    renderStatusLine({ ...SAMPLE_FULL, terminal_width: 60 }, { branch: 'feat/statusline' })
  );
  assert.equal(out.includes('\n'), false);
  assert.ok(stringWidth(out) <= 60);
});

test('detectModelFamily identifies claude and gemini models', () => {
  assert.equal(detectModelFamily({ id: 'Claude Opus 5.5 (Medium)' }), 'claude');
  assert.equal(detectModelFamily({ display_name: 'Claude Sonnet 4.5 (High)' }), 'claude');
  assert.equal(detectModelFamily({ id: 'Gemini Helium (Medium)' }), 'gemini');
  assert.equal(detectModelFamily({ display_name: 'Gemini 4 Argon (Low)' }), 'gemini');
  assert.equal(detectModelFamily({ id: 'Custom Model' }), '');
  assert.equal(detectModelFamily(null), '');
});

test('renderStatusLine shows Claude quota buckets when active model is Claude', () => {
  const payload = {
    ...SAMPLE_FULL,
    model: {
      id: 'Claude Opus 5.5 (Medium)',
      display_name: 'Claude Opus 5.5 (Medium)',
      effort: 'medium',
    },
    quota: {
      'gemini-5h': { remaining_fraction: 0.11, reset_in_seconds: 1200 },
      'gemini-weekly': { remaining_fraction: 0.22, reset_in_seconds: 86400 },
      'claude-5h': { remaining_fraction: 0.84, reset_in_seconds: 10800 },
      'claude-weekly': { remaining_fraction: 0.65, reset_in_seconds: 259200 },
    },
  };
  const out = stripAnsi(renderStatusLine(payload, { branch: 'feat/model-aware-quota' }));
  const line2 = out.split('\n')[1];
  assert.match(line2, /│ Claude │ wk\s+[━─]+\s+65%\s+\(3d\)/);
  assert.match(line2, /5h\s+[━─]+\s+84%\s+\(3h\)/);
  assert.doesNotMatch(line2, /11%|22%|Google AI Pro/);
});

test('renderStatusLine matches 3p quota buckets for Claude when no claude-* bucket exists', () => {
  const payload = {
    ...SAMPLE_FULL,
    model: {
      id: 'Claude Sonnet 4.5',
      display_name: 'Claude Sonnet 4.5',
    },
    quota: {
      'gemini-5h': { remaining_fraction: 0.05, reset_in_seconds: 600 },
      '3p-5h': { remaining_fraction: 0.77, reset_in_seconds: 5400 },
      '3p-weekly': { remaining_fraction: 0.91, reset_in_seconds: 432000 },
    },
  };
  const out = stripAnsi(renderStatusLine(payload, { branch: 'main' }));
  const line2 = out.split('\n')[1];
  assert.match(line2, /│ Claude │ 5h\s+[━─]+\s+77%\s+\(1h30m\)/);
  assert.match(line2, /wk\s+[━─]+\s+91%\s+\(5d\)/);
  assert.doesNotMatch(line2, /5%/);
});

test('renderStatusLine shows Gemini quota buckets when active model is Gemini', () => {
  const payload = {
    ...SAMPLE_FULL,
    model: {
      id: 'Gemini Helium (Medium)',
      display_name: 'Gemini Helium (Medium)',
    },
    quota: {
      'claude-5h': { remaining_fraction: 0.08, reset_in_seconds: 900 },
      'gemini-5h': { remaining_fraction: 0.72, reset_in_seconds: 9420 },
      'gemini-weekly': { remaining_fraction: 0.94, reset_in_seconds: 560580 },
    },
  };
  const out = stripAnsi(renderStatusLine(payload, { branch: 'main' }));
  const line2 = out.split('\n')[1];
  assert.match(line2, /│ Gemini │ 5h\s+[━─]+\s+72%\s+\(2h37m\)/);
  assert.match(line2, /wk\s+[━─]+\s+94%\s+\(6d11h\)/);
  assert.doesNotMatch(line2, /8%/);
});

test('CLI handles empty and invalid JSON gracefully with exit code 0', () => {
  const emptyOut = execFileSync(process.execPath, [SCRIPT_PATH], {
    input: '',
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.match(emptyOut, /READY/);

  const badOut = execFileSync(process.execPath, [SCRIPT_PATH], {
    input: '{not valid json',
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  assert.match(badOut, /READY/);
});

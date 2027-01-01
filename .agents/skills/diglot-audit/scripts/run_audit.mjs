#!/usr/bin/env node
/**
 * Reusable CLI runner for Mixlingual forward Diglot and Reverse Diglot audits.
 * Writes generated test harnesses, neural caches, and reports strictly outside
 * the Git repository (defaulting to os.tmpdir()/mixlingual-audit).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.join(SCRIPT_DIR, 'audit_harness.template.ts');
const REPO_ROOT = path.resolve(SCRIPT_DIR, '../../../..');

function parseArgs(argv) {
  const out = {
    lang: 'ru',
    mode: 'both',
    book: 'sample_alice',
    levels: '',
    chapters: 'auto',
    paras: '10',
    cache: '',
    out: '',
    noNeural: false,
    regenCache: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? '';
    if (a === '--lang') out.lang = next();
    else if (a === '--mode') out.mode = next();
    else if (a === '--book') out.book = next();
    else if (a === '--levels') out.levels = next();
    else if (a === '--chapters') out.chapters = next();
    else if (a === '--paras') out.paras = next();
    else if (a === '--cache') out.cache = next();
    else if (a === '--out') out.out = next();
    else if (a === '--no-neural') out.noNeural = true;
    else if (a === '--regen-cache') out.regenCache = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        [
          'Usage: node .agents/skills/diglot-audit/scripts/run_audit.mjs [options]',
          '  --lang <ru|es>             Target language pack (default: ru)',
          '  --mode <forward|reverse|both>  Mode(s) to audit (default: both)',
          '  --book <sampleId|path>     sample_alice | sample_wild | sample_pride | /abs/path/to/book',
          '  --levels <csv>             Override default percentages',
          '                             (forward defaults: 25,50,70,85; reverse defaults: 50,70,85,95)',
          '  --chapters <auto|csv>      Chapter indices or "auto" (default: auto)',
          '  --paras <N>                Paragraphs per chapter (default: 10)',
          '  --cache <path>             OPUS-MT translation cache JSON (default: tmpdir)',
          '  --out <path>               Report output path (default: tmpdir)',
          '  --no-neural                Skip running OPUS-MT if cache is missing',
          '  --regen-cache              Force regeneration of neural cache',
        ].join('\n')
      );
      process.exit(0);
    } else {
      console.error(`Unknown option: ${a}`);
      process.exit(1);
    }
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
if (!['ru', 'es'].includes(opts.lang)) {
  console.error(`Unsupported --lang "${opts.lang}". Expected "ru" or "es".`);
  process.exit(1);
}
if (!['forward', 'reverse', 'both'].includes(opts.mode)) {
  console.error(`Unsupported --mode "${opts.mode}". Expected "forward", "reverse", or "both".`);
  process.exit(1);
}

const resolvedBook = ['sample_alice', 'sample_wild', 'sample_pride'].includes(opts.book)
  ? opts.book
  : path.resolve(opts.book);

const workDir = path.join(os.tmpdir(), 'mixlingual-audit');
fs.mkdirSync(workDir, { recursive: true });

const slug = path.basename(resolvedBook).replace(/[^a-zA-Z0-9_-]+/g, '_');
const cachePath = opts.cache
  ? path.resolve(opts.cache)
  : path.join(workDir, `${slug}-${opts.lang}-neural.json`);
const outPath = opts.out
  ? path.resolve(opts.out)
  : path.join(workDir, `${slug}-${opts.lang}-${opts.mode}-report.txt`);

const generatedTestPath = path.join(workDir, `audit_${slug}_${opts.lang}_${process.pid}.test.ts`);
const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
const filled = template.replaceAll('__REPO_ROOT__', REPO_ROOT.replace(/\\/g, '/'));
fs.writeFileSync(generatedTestPath, filled, 'utf8');

const configPath = path.join(workDir, `vitest.audit.${process.pid}.config.mjs`);
fs.writeFileSync(
  configPath,
  `export default { test: { include: [${JSON.stringify(generatedTestPath)}], testTimeout: 600000 } };\n`,
  'utf8'
);

const vitestBin = path.join(REPO_ROOT, 'node_modules', '.bin', 'vitest');
const res = spawnSync(vitestBin, ['run', '--config', configPath], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    AUDIT_LANG: opts.lang,
    AUDIT_MODE: opts.mode,
    AUDIT_BOOK: resolvedBook,
    AUDIT_LEVELS: opts.levels,
    AUDIT_CHAPTERS: opts.chapters,
    AUDIT_PARAS: opts.paras,
    AUDIT_CACHE: cachePath,
    AUDIT_OUT: outPath,
    AUDIT_NO_NEURAL: opts.noNeural ? '1' : '0',
    AUDIT_REGEN_CACHE: opts.regenCache ? '1' : '0',
  },
});

fs.rmSync(generatedTestPath, { force: true });
fs.rmSync(configPath, { force: true });

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}
console.log(`Audit report saved to: ${outPath}`);

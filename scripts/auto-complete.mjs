#!/usr/bin/env node
/**
 * generic-auto-complete.mjs — self-completing workflow for any repo.
 * Runs on cron. Checks for available credentials and finishes pending work:
 *   - .env with STRIPE_SECRET_KEY → runs `npm run stripe:links` if present
 *   - git remote reachable        → commit + push pending work
 * Idempotent and prompt-free. Safe to run with stdin = /dev/null (cron).
 *
 * Hardened for Windows Git Credential Manager: all git invocations run with
 * GCM_INTERACTIVE=never so a missing TTY never crashes the process, and the
 * script always exits 0 on an expected skip (no auth / unreachable remote).
 *
 * Usage: node generic-auto-complete.mjs   (run inside the target repo)
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const envPath = resolve(root, '.env');

function log(m) { console.log(`[auto ${new Date().toISOString()}] ${m}`); }

// Prompt-free / tty-free env for every git invocation (cron-safe on Windows GCM).
const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  GCM_NONINTERACTIVE: 'true',
  LEFTHOOK: '0',
};

function git(args, opts = {}) {
  // Windows git 2.53 intermittently fails the TLS handshake to github.com
  // ("Failed to connect to github.com port 443"). Force HTTP/1.1 for every call.
  return execSync(`git -c http.version=HTTP/1.1 ${args}`, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: GIT_ENV,
    ...opts,
  });
}

// Stripe links if script exists
if (existsSync(envPath)) {
  const env = readFileSync(envPath, 'utf8');
  const m = env.match(/STRIPE_SECRET_KEY=(\S+)/);
  if (m && m[1] && m[1].startsWith('sk_') && existsSync(resolve(root, 'scripts/gen-stripe-links.mjs'))) {
    log('key + gen script found — generating links…');
    try { execSync('node scripts/gen-stripe-links.mjs', { cwd: root, stdio: 'ignore' }); log('✅ links done'); }
    catch (e) { log(`⚠ links failed: ${e.message.split('\n')[0]}`); }
  }
}

// Git auto-push
try {
  const st = git('status --short').trim();
  if (st) {
    git('add -A');
    git('-c user.email="ansy0@ansygroup.com" -c user.name="ansy0" commit -q -m "chore: auto-complete pending work"');
    log('✅ committed pending work');
  } else {
    log('no pending work to commit');
  }
  const b = git('branch --show-current').trim();
  let pushRemote = 'origin';
  try { const r = git('config --get autoComplete.pushRemote').trim(); if (r) pushRemote = r; } catch {}
  // Transient TLS/connect failures to github.com are common on this host
  // (git's HTTP/2 stack intermittently times out on :443). Retry with
  // backoff before declaring a skip, so a blip never strands a commit.
  const TRANSIENT = /Failed to connect to|Connection timed out|Operation timed out|early EOF|Connection reset|tls handshake|SSL_ERROR|remote end hung up|The remote end closed|empty reply from server/i;
  const PUSH_TIMEOUT = 180000;
  const RETRIES = 4;
  let pushed = false;
  let lastMsg = '';
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const out = git(`push ${pushRemote} ${b}`, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...GIT_ENV, LEFTHOOK: '0' }, timeout: PUSH_TIMEOUT });
      if (out) process.stdout.write(out);
      log(`✅ pushed (attempt ${attempt}/${RETRIES})`);
      pushed = true;
      break;
    } catch (e) {
      lastMsg = String(e.stderr || e.stdout || e.message).split('\n').filter(Boolean).slice(0, 3).join(' | ');
      if (attempt === RETRIES || !TRANSIENT.test(lastMsg)) {
        if (attempt === RETRIES) lastMsg = `gave up after ${RETRIES} attempts — ${lastMsg}`;
        break;
      }
      const waitMs = 5000 * attempt;
      log(`⚠ push attempt ${attempt}/${RETRIES} transient failure; retrying in ${waitMs / 1000}s`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
  if (!pushed) log(`⚠ push skipped (no auth / unreachable): ${lastMsg}`);
} catch (e) {
  log(`⚠ git step failed: ${String(e.message).split('\n')[0]}`);
}
log('done.');

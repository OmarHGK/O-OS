import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const VITE_URL = 'http://localhost:5173';
const isWin = process.platform === 'win32';

function spawnCmd(cmd, args, extraEnv = {}) {
  return spawn(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
}

function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
          return;
        }
        setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

function runOnce(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawnCmd(cmd, args);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

async function main() {
  console.log('[o-os:dev] Compiling main & preload...');
  await runOnce('pnpm', ['run', 'build:main']);

  console.log('[o-os:dev] Starting Vite renderer dev server...');
  const vite = spawnCmd('pnpm', ['exec', 'vite']);

  const children = [vite];
  let shuttingDown = false;

  const cleanup = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (child && !child.killed) {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
    }
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  await waitForServer(VITE_URL);
  console.log('[o-os:dev] Vite ready at', VITE_URL, '— launching Electron...');

  const electron = spawnCmd('pnpm', ['exec', 'electron', '.'], {
    O_OS_DEV_URL: VITE_URL,
    NODE_ENV: 'development',
  });
  children.push(electron);

  electron.on('exit', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[o-os:dev] Failed:', err);
  process.exit(1);
});

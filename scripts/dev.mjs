#!/usr/bin/env node
/**
 * Запускает API и Vite-клиент одной командой без внешних зависимостей.
 * Использование: node scripts/dev.mjs
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [];

function run(name, args, color) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env
  });

  const prefix = `\u001b[${color}m[${name}]\u001b[0m`;

  child.stdout.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) console.log(`${prefix} ${line}`);
    }
  });

  child.stderr.on('data', (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) {
      if (line.trim()) console.error(`${prefix} ${line}`);
    }
  });

  child.on('error', (error) => {
    console.error(`${prefix} не удалось запустить: ${error.message}`);
    shutdown(1);
  });

  child.on('exit', (code) => {
    if (code !== 0) {
      console.error(`${prefix} завершился с кодом ${code}`);
      shutdown(code ?? 1);
    }
  });

  children.push(child);
  return child;
}

let closing = false;

function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('Запускаем API (3001) и клиент (5173)…');
run('API', ['--watch', 'server/src/index.js'], '32');
run('WEB', [viteBin], '36');

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Injects the hashed build assets into dist/sw.js so the whole app shell is
 * precached on install, and the app cold-starts with no network at all.
 */
function precacheManifest(): Plugin {
  let assets: string[] = [];
  let outDir = 'dist';
  return {
    name: 'haven-precache-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_opts, bundle) {
      assets = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map'))
        .map((f) => `/${f}`);
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      if (!existsSync(swPath)) return;
      const urls = Array.from(new Set(['/', '/index.html', '/manifest.json', '/icon.svg', ...assets]));
      const version = createHash('sha256').update(urls.join('|')).digest('hex').slice(0, 10);
      const src = readFileSync(swPath, 'utf8')
        .replace('__HAVEN_PRECACHE_URLS__', JSON.stringify(urls))
        .replace('__HAVEN_CACHE_VERSION__', version);
      writeFileSync(swPath, src);
    },
  };
}

/** The build's release id for error reports: CI sets HAVEN_RELEASE, else the git commit. */
function releaseId(): string {
  if (process.env.HAVEN_RELEASE) return process.env.HAVEN_RELEASE;
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  plugins: [react(), precacheManifest()],
  define: {
    __HAVEN_RELEASE__: JSON.stringify(releaseId()),
  },
  server: {
    port: 5173,
    open: false,
  },
});

import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Precache only files produced by this build. API and workspace responses stay out of Cache Storage.
export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'mobile-shell',
      enforce: 'post',
      generateBundle(_, bundle) {
        const files = [
          'index.html',
          'manifest.webmanifest',
          'icon-192.png',
          'icon-512.png',
          'apple-touch-icon.png',
          ...Object.keys(bundle).filter((k) => k.startsWith('assets/')),
        ];
        const binding = readFileSync(
          new URL('./src/device-binding.mjs', import.meta.url),
          'utf8',
        ).replace('export function', 'function');
        const template =
          binding + '\n' + readFileSync(new URL('./worker.js', import.meta.url), 'utf8');
        const digest = createHash('sha256').update(files.join('|') + template);
        for (const file of files.filter((name) => !name.startsWith('assets/'))) {
          digest.update(
            file === 'index.html'
              ? bundle[file].source
              : readFileSync(new URL('./public/' + file, import.meta.url)),
          );
        }
        const version = digest.digest('hex').slice(0, 16);
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template
            .replace('__SHELL_FILES__', JSON.stringify(files))
            .replace('__BUILD__', version),
        });
      },
    },
  ],
});

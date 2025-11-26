import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { crx } from '@crxjs/vite-plugin';
import manifest from './src/manifest';
import { resolve } from 'path';
import type { OutputChunk } from 'rollup';

const swallowBrokenPipe = (stream?: NodeJS.WritableStream) => {
  stream?.on('error', (err) => {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'EPIPE') {
      throw err;
    }
  });
};

swallowBrokenPipe(process.stdout);
swallowBrokenPipe(process.stderr);

const serviceWorkerSingleFilePlugin = (): Plugin => ({
  name: 'bundle-service-worker-single-file',
  apply: 'build',
  generateBundle(_options, bundle) {
    const entry = Object.entries(bundle).find(([, output]) =>
      output.type === 'chunk' && (output as OutputChunk).name === 'service-worker',
    );

    if (!entry) {
      return;
    }

    const [fileName, chunkOutput] = entry;
    const chunk = chunkOutput as OutputChunk;
    const visited = new Set<string>([fileName]);

    const inlineChunk = (currentChunk: OutputChunk): string => {
      let inlinedCode = '';

      for (const importedFile of [...(currentChunk.imports ?? []), ...(currentChunk.dynamicImports ?? [])]) {
        if (visited.has(importedFile)) {
          continue;
        }

        const importedChunk = bundle[importedFile];
        if (importedChunk?.type === 'chunk') {
          visited.add(importedFile);
          inlinedCode += inlineChunk(importedChunk as OutputChunk);
        }
      }

      return `${inlinedCode}${currentChunk.code}`;
    };

    chunk.code = inlineChunk(chunk);
    chunk.imports = [];
    chunk.dynamicImports = [];

    bundle[fileName] = chunk;
  },
});

export default defineConfig(({ command, mode }) => {
  const isBuild = command === 'build';
  const isDevelopment = mode === 'development';

  return {
    base: './',
    plugins: [react(), crx({ manifest: manifest as any })],
    build: {
      sourcemap: !isBuild,
      chunkSizeWarningLimit: 3000,
      // Memory optimization settings
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: false, // Enable console logs for debugging
          drop_debugger: isBuild,
        },
        mangle: {
          keep_fnames: false,
        },
      },
      cssMinify: 'lightningcss',
      // Reduce memory usage
      rollupOptions: {
        input: {
          popup: 'src/popup/index.html',
          'inject-provider': 'inject-provider.ts',
          'inpage-provider': 'src/inpage/inpage-provider.ts',
          'service-worker': 'service-worker.ts',
          offscreen: 'src/offscreen/index.html',
        },
        output: {
          entryFileNames: '[name].js',
          chunkFileNames: '[name].js',
          assetFileNames: '[name].[ext]',
          // Optimize chunking to reduce bundle sizes
          manualChunks: (id) => {
            // Service worker should be self-contained - no chunking for service worker files
            if (id.includes('service-worker') || id.includes('background/')) {
              return undefined;
            }

            if (id.includes('node_modules')) {
              // Split large dependencies into separate chunks
              if (id.includes('@keetanetwork/keetanet-client')) {
                return 'keeta-sdk';
              }
              if (id.includes('@keetanetwork/anchor')) {
                return 'anchor';
              }
              if (id.includes('lucide-react')) {
                return 'icons';
              }
              // Keep React and related modules in vendor to avoid circular dependencies
              if (id.includes('@crxjs') || id.includes('vite')) {
                return 'crx-tools';
              }
              // Group all other vendor modules (including React) together
              return 'vendor';
            }
            // Force all source files into their respective entry chunks
            return undefined;
          },
          // Ensure Service Worker compatibility
          format: 'es',
          // Prevent dynamic imports in service worker
          inlineDynamicImports: false,
        },
        // Remove externalization - we'll handle with aliases instead
      }
    },
    resolve: {
      alias: {
        // ensure CRXJS can find the background worker
        '~background': '/src/background',
        '~': '/src',
        // Force use of browser build for keetanet-client
        '@keetanetwork/keetanet-client': resolve(__dirname, 'node_modules/@keetanetwork/keetanet-client/client/index-browser.js'),
        // Use local workspace build for wallet-core
        '@keetanetwork/wallet-core': resolve(__dirname, 'packages/wallet-core/dist/index.js'),
        // Lightweight currency info shim to avoid bundling heavy flag assets
        '@keetanetwork/currency-info': resolve(__dirname, 'src/lib/shims/currency-info.ts'),
        // Polyfills for Node.js built-in modules
        'buffer': 'buffer',
        'process': 'process/browser'
      }
    },
    define: {
      // Define global variables for browser compatibility
      global: 'globalThis',
      // Add process.env with NODE_ENV properly set
      'process.env': JSON.stringify({
        NODE_ENV: isDevelopment ? 'development' : 'production',
      }),
      // Add window polyfill for service worker context
      'window': 'globalThis'
    },
    optimizeDeps: {
      // Include browser-compatible polyfills
      include: [
        'buffer',
        'process'
      ],
      // Force pre-bundling to avoid initialization issues
      force: true
    },
    esbuild: {
      // Ensure proper module handling
      target: 'es2020',
      format: 'esm',
      // Prevent hoisting issues
      keepNames: true,
      // Define window for service worker context
      define: {
        'window': 'globalThis'
      },
      // Service Worker specific configuration
      platform: 'browser'
    },
    // Additional configuration to prevent initialization issues
    commonjsOptions: {
      // Prevent circular dependency issues
      transformMixedEsModules: true,
      // Ensure proper module resolution
      strictRequires: true
    },
    // Memory optimization settings
    server: {
      fs: {
        strict: false
      }
    }
  };
});



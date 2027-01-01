import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version as string;
const ONNX_SRC_DIR = path.resolve(__dirname, 'node_modules/@huggingface/transformers/dist');
const ONNX_RUNTIME_FILES = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
] as const;

function bundleOnnxRuntimeAssets(): Plugin {
  return {
    name: 'bundle-onnx-runtime-assets',
    configureServer(server) {
      server.middlewares.use('/onnx', (req, res, next) => {
        const reqPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
        if (!ONNX_RUNTIME_FILES.includes(reqPath as (typeof ONNX_RUNTIME_FILES)[number])) {
          next();
          return;
        }
        const filePath = path.join(ONNX_SRC_DIR, reqPath);
        if (!fs.existsSync(filePath)) {
          next();
          return;
        }
        res.setHeader(
          'Content-Type',
          reqPath.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8'
        );
        fs.createReadStream(filePath).pipe(res);
      });
    },
    generateBundle(_options, bundle) {
      // Remove the orphaned hashed copy emitted by Vite for ort.mjs's fallback URL
      // so we ship only one unhashed mjs+wasm pair under dist/onnx/.
      for (const fileName of Object.keys(bundle)) {
        if (/^assets\/ort-wasm-.*\.wasm$/.test(fileName)) {
          delete bundle[fileName];
        }
      }
      for (const name of ONNX_RUNTIME_FILES) {
        const source = fs.readFileSync(path.join(ONNX_SRC_DIR, name));
        this.emitFile({
          type: 'asset',
          fileName: `onnx/${name}`,
          source,
        });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [bundleOnnxRuntimeAssets()],
  worker: {
    format: 'es',
  },
  define: {
    __APP_VERSION__: JSON.stringify(PKG_VERSION),
    __APP_BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 19) + 'Z'),
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1800,
  },
});

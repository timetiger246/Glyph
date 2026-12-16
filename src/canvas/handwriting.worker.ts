/**
 * Glyph's on-device handwriting recognizer (runs in a Web Worker).
 *
 * Uses TrOCR (small, handwritten; MIT-licensed, trained on handwriting) through
 * transformers.js and ONNX Runtime Web. The model (~60 MB quantized) is fetched
 * once from Hugging Face and cached by the browser; after that it works offline.
 * The ONNX Runtime WebAssembly is bundled with Glyph, so no CDN is involved.
 */
import { env, pipeline, RawImage, type ImageToTextPipeline } from '@huggingface/transformers';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

export const MODEL_ID = 'Xenova/trocr-small-handwritten';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
}

export type WorkerRequest = { id: number; type: 'load' } | { id: number; type: 'recognize'; lines: { width: number; height: number; data: Uint8ClampedArray }[] };
export type WorkerResponse =
  | { id: number; type: 'progress'; loaded: number; total: number }
  | { id: number; type: 'ready' }
  | { id: number; type: 'result'; texts: string[] }
  | { id: number; type: 'error'; message: string };

let model: Promise<ImageToTextPipeline> | null = null;

function load(id: number) {
  const files = new Map<string, { loaded: number; total: number }>();
  model ??= pipeline('image-to-text', MODEL_ID, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === 'progress' && p.file) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        (self as unknown as Worker).postMessage({ id, type: 'progress', loaded, total } satisfies WorkerResponse);
      }
    },
  }) as Promise<ImageToTextPipeline>;
  return model;
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  const post = (r: WorkerResponse) => (self as unknown as Worker).postMessage(r);
  try {
    const m = await load(msg.id);
    if (msg.type === 'load') return post({ id: msg.id, type: 'ready' });
    const texts: string[] = [];
    for (const line of msg.lines) {
      const image = new RawImage(line.data, line.width, line.height, 4);
      const out = (await m(image, { max_new_tokens: 64 })) as { generated_text: string }[];
      texts.push((out[0]?.generated_text ?? '').trim());
    }
    post({ id: msg.id, type: 'result', texts });
  } catch (err) {
    model = null;
    post({ id: msg.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

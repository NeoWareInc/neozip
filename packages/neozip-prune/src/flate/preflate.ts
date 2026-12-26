/**
 * Bundled preflate WASM + optional worker_threads pool.
 *
 * Loads `dist/flate/preflate.wasm` or `assets/preflate.wasm` and the
 * wasm-pack JS glue. When unavailable, callers fall back to zlib-exact or
 * keep the original deflate bytes.
 */

import { existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { cpus } from 'os';
import { dirname, join } from 'path';
import { Worker } from 'worker_threads';
import {
  checkCompressedSize,
  checkInflatedSize,
  resolveGuardrails,
  timedOut,
  type GuardrailLimits,
} from './limits';

export interface PreflateDecodeResult {
  inflated: Buffer;
  reconBlob: Buffer;
}

type BindgenApi = {
  preflateDecode: (raw: Uint8Array) => { inflated: Uint8Array; reconBlob: Uint8Array };
  preflateReencode: (inflated: Uint8Array, recon: Uint8Array) => Uint8Array;
};

type WasmModule = InstanceType<typeof globalThis.WebAssembly.Module>;

let api: BindgenApi | null | undefined;
let wasmModule: WasmModule | null = null;
let gluePath: string | null = null;
let loadError: Error | null = null;

const requireFromHere = createRequire(__filename);

function packageRoot(): string {
  // dist/flate → ../.. ; src/flate → ../..
  return join(__dirname, '..', '..');
}

function findWasm(): string | null {
  const root = packageRoot();
  for (const p of [
    join(__dirname, 'preflate.wasm'),
    join(root, 'dist', 'flate', 'preflate.wasm'),
    join(root, 'assets', 'preflate.wasm'),
  ]) {
    if (existsSync(p)) return p;
  }
  return null;
}

function findGlue(): string | null {
  const root = packageRoot();
  for (const p of [
    join(__dirname, 'neozip_preflate_wasm.js'),
    join(root, 'dist', 'flate', 'neozip_preflate_wasm.js'),
    join(root, 'native', 'preflate-wasm', 'pkg', 'neozip_preflate_wasm.js'),
  ]) {
    if (existsSync(p)) return p;
  }
  return null;
}

function ensureApi(): BindgenApi {
  if (api) return api;
  if (loadError) throw loadError;
  const wasmPath = findWasm();
  const glue = findGlue();
  if (!wasmPath || !glue) {
    loadError = new Error(
      'preflate.wasm not found; run node scripts/build-preflate-wasm.mjs'
    );
    throw loadError;
  }
  try {
    const bytes = readFileSync(wasmPath);
    wasmModule = new globalThis.WebAssembly.Module(bytes);
    gluePath = glue;
    const mod = requireFromHere(glue) as {
      initSync?: (input: { module: WasmModule }) => void;
      preflateDecode: BindgenApi['preflateDecode'];
      preflateReencode: BindgenApi['preflateReencode'];
    };
    mod.initSync?.({ module: wasmModule });
    if (typeof mod.preflateDecode !== 'function' || typeof mod.preflateReencode !== 'function') {
      throw new Error('preflate glue missing exports');
    }
    api = {
      preflateDecode: mod.preflateDecode.bind(mod),
      preflateReencode: mod.preflateReencode.bind(mod),
    };
    return api;
  } catch (err) {
    loadError = err as Error;
    throw loadError;
  }
}

export function preflateAvailable(): boolean {
  try {
    ensureApi();
    return true;
  } catch {
    return false;
  }
}

export function preflateDecode(
  rawDeflate: Buffer,
  limits?: Partial<GuardrailLimits>
): PreflateDecodeResult {
  const caps = resolveGuardrails(limits);
  const bad = checkCompressedSize(rawDeflate.length, caps);
  if (bad) throw new Error(`preflate refused: ${bad}`);
  const started = Date.now();
  const result = ensureApi().preflateDecode(rawDeflate);
  if (timedOut(started, caps)) throw new Error('preflate refused: timeout');
  const inflated = Buffer.from(result.inflated);
  const ratio = checkInflatedSize(rawDeflate.length, inflated.length, caps);
  if (ratio) throw new Error(`preflate refused: ${ratio}`);
  const rebuilt = Buffer.from(ensureApi().preflateReencode(inflated, result.reconBlob));
  if (rebuilt.length !== rawDeflate.length || !rebuilt.equals(rawDeflate)) {
    throw new Error('preflate refused: roundtrip_mismatch');
  }
  return { inflated, reconBlob: Buffer.from(result.reconBlob) };
}

export function preflateReencode(inflated: Buffer, reconBlob: Buffer): Buffer {
  return Buffer.from(ensureApi().preflateReencode(inflated, reconBlob));
}

export interface PreflatePool {
  decode(rawDeflate: Buffer): Promise<PreflateDecodeResult>;
  close(): Promise<void>;
}

class MainThreadPool implements PreflatePool {
  async decode(rawDeflate: Buffer): Promise<PreflateDecodeResult> {
    return preflateDecode(rawDeflate);
  }
  async close(): Promise<void> {
    /* no-op */
  }
}

class WorkerPool implements PreflatePool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: {
    raw: Buffer;
    resolve: (v: PreflateDecodeResult) => void;
    reject: (e: Error) => void;
  }[] = [];
  private closed = false;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    {
      resolve: (v: PreflateDecodeResult) => void;
      reject: (e: Error) => void;
    }
  >();

  constructor(module: WasmModule, glue: string, size: number) {
    const bootstrap = `
      const { parentPort, workerData } = require('worker_threads');
      const mod = require(workerData.gluePath);
      mod.initSync({ module: workerData.wasmModule });
      parentPort.on('message', (msg) => {
        try {
          const raw = Buffer.from(msg.raw);
          const result = mod.preflateDecode(raw);
          const inflated = Buffer.from(result.inflated);
          const reconBlob = Buffer.from(result.reconBlob);
          const rebuilt = Buffer.from(mod.preflateReencode(inflated, reconBlob));
          if (rebuilt.length !== raw.length || !rebuilt.equals(raw)) {
            parentPort.postMessage({ id: msg.id, error: 'roundtrip_mismatch' });
            return;
          }
          parentPort.postMessage({ id: msg.id, inflated, reconBlob });
        } catch (err) {
          parentPort.postMessage({ id: msg.id, error: String(err && err.message || err) });
        }
      });
    `;
    for (let i = 0; i < size; i++) {
      const w = new Worker(bootstrap, {
        eval: true,
        workerData: { wasmModule: module, gluePath: glue },
      });
      w.on('message', (msg: { id: number; inflated?: Buffer; reconBlob?: Buffer; error?: string }) => {
        const job = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        this.idle.push(w);
        if (!job) {
          this.pump();
          return;
        }
        if (msg.error) job.reject(new Error(msg.error));
        else
          job.resolve({
            inflated: Buffer.from(msg.inflated!),
            reconBlob: Buffer.from(msg.reconBlob!),
          });
        this.pump();
      });
      w.on('error', (err) => {
        for (const [, job] of this.pending) job.reject(err);
        this.pending.clear();
      });
      this.workers.push(w);
      this.idle.push(w);
    }
  }

  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const w = this.idle.pop()!;
      const job = this.queue.shift()!;
      const id = this.nextId++;
      this.pending.set(id, { resolve: job.resolve, reject: job.reject });
      w.postMessage({ type: 'decode', id, raw: job.raw });
    }
  }

  decode(rawDeflate: Buffer): Promise<PreflateDecodeResult> {
    if (this.closed) return Promise.reject(new Error('preflate pool closed'));
    return new Promise((resolve, reject) => {
      this.queue.push({ raw: Buffer.from(rawDeflate), resolve, reject });
      this.pump();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.workers.map((w) => w.terminate()));
    this.workers.length = 0;
    this.idle.length = 0;
  }
}

export function createPreflatePool(threads?: number): PreflatePool {
  const n = threads ?? Math.max(1, Math.min((cpus()?.length ?? 2) - 1, 8));
  try {
    ensureApi();
  } catch {
    return new MainThreadPool();
  }
  if (n <= 1 || !wasmModule || !gluePath) return new MainThreadPool();
  try {
    return new WorkerPool(wasmModule, gluePath, n);
  } catch {
    return new MainThreadPool();
  }
}

// Keep dirname import used under emit.
void dirname;

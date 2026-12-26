import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface StubRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: unknown;
}

export interface StubReply {
  status?: number;
  body?: unknown;
}

export type StubHandler = (req: StubRequest) => StubReply | undefined | Promise<StubReply | undefined>;

export interface HttpStub {
  url: string;
  requests: StubRequest[];
  close(): Promise<void>;
}

/** JSON HTTP stub on 127.0.0.1 with a random port. Unhandled routes return 404. */
export async function startHttpStub(handler: StubHandler): Promise<HttpStub> {
  const requests: StubRequest[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      let body: unknown = raw;
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        /* keep raw text */
      }
      const r: StubRequest = { method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers, body };
      requests.push(r);
      try {
        const reply = (await handler(r)) ?? { status: 404, body: { success: false, error: 'not found' } };
        res.statusCode = reply.status ?? 200;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(reply.body ?? {}));
      } catch (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, error: String(err) }));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export interface TokenServiceStub extends HttpStub {
  /** Digests submitted to `/stamp`. */
  stamps: Array<Record<string, unknown>>;
  /** Make `/verify` report the batch as confirmed. */
  confirm(): void;
}

/**
 * Minimal Token Service: `POST /stamp` queues a digest and `POST /verify`
 * reports it pending until `confirm()`, then confirmed in a one-leaf batch
 * (empty proof, batch root = digest) on Base Sepolia.
 */
export async function startTokenServiceStub(extra?: StubHandler): Promise<TokenServiceStub> {
  let confirmed = false;
  const stamps: Array<Record<string, unknown>> = [];
  const stub = await startHttpStub(async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (req.method === 'POST' && req.url === '/stamp') {
      stamps.push(body);
      return {
        body: {
          success: true,
          digest: body.digest,
          batchId: 'batch-1',
          batchNumber: 1,
          chainId: 84532,
          network: 'base-sepolia',
          status: 'pending',
        },
      };
    }
    if (req.method === 'POST' && req.url === '/verify') {
      return {
        body: {
          success: true,
          verified: confirmed,
          status: confirmed ? 'confirmed' : 'pending',
          digest: body.digest,
          merkleRoot: body.digest,
          merkleProof: [],
          transactionHash: '0xabc123',
          blockNumber: 42,
          tokenId: '7',
          network: 'base-sepolia',
          chainId: 84532,
          contractAddress: '0x0000000000000000000000000000000000000001',
          batchId: 'batch-1',
          timestamp: 1_700_000_000,
        },
      };
    }
    return extra?.(req);
  });
  return { ...stub, stamps, confirm: () => void (confirmed = true) };
}

export type FetchRoute = (url: string, init: RequestInit | undefined) => Response | undefined | Promise<Response | undefined>;

export interface FetchMock {
  calls: Array<{ url: string; init: RequestInit | undefined }>;
  restore(): void;
}

/** Replace `globalThis.fetch`; the first route returning a Response wins, otherwise 404. */
export function mockFetch(...routes: FetchRoute[]): FetchMock {
  const original = globalThis.fetch;
  const calls: FetchMock['calls'] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    for (const route of routes) {
      const r = await route(url, init);
      if (r) return r;
    }
    return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 });
  }) as typeof fetch;
  return { calls, restore: () => void (globalThis.fetch = original) };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

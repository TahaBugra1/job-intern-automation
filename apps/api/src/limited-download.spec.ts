import { once } from 'node:events';
import {
  createServer,
  type RequestListener,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { DOWNLOAD_LIMIT, LimitedDownload } from './limited-download.js';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const BLOCK = Buffer.alloc(MIB);

describe('LimitedDownload', () => {
  let server: Server;
  let url: string;
  let sockets: Socket[];
  let requests: (string | undefined)[];
  let answer: RequestListener;

  // What the other side has really sent, headers included.
  const sent = () => sockets.reduce((sum, s) => sum + s.bytesWritten, 0);

  // Sends as much as it is asked for, but gives up when a missing limit would let it
  // go on for ever.
  const send = async (response: ServerResponse, bytes: number) => {
    try {
      for (let left = bytes; left > 0 && !response.destroyed; left -= MIB) {
        if (sent() > 300 * MIB) return response.destroy();
        if (!response.write(BLOCK.subarray(0, left))) {
          const wait = [once(response, 'drain'), once(response, 'close')];
          await Promise.race(wait);
        }
      }
      response.end();
    } catch {
      // The other side has hung up.
    }
  };

  // Behaves like the real file server.
  const sendRange: RequestListener = ({ headers }, response) => {
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.range!)!;
    const length = Number(end) - Number(start) + 1;
    response.writeHead(206, { 'Content-Length': length });
    void send(response, length);
  };

  // A new server each time, because fetch keeps connections for the next request.
  beforeEach(async () => {
    sockets = [];
    requests = [];
    answer = sendRange;
    server = createServer((request, response) => {
      requests.push(request.headers.range);
      answer(request, response);
    }).on('connection', (socket) => sockets.push(socket));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/file`;
  });
  afterEach(() => {
    server.close();
    server.closeAllConnections();
  });

  it('returns the part of the file that was asked for', async () => {
    answer = (_, response) => response.writeHead(206).end('cde');
    const download = new LimitedDownload(fetch);

    const part = await download.range(url, 2, 5);

    expect(Buffer.from(part).toString()).toBe('cde');
    expect(requests).toEqual(['bytes=2-4']);
    expect(download.received).toBe(3);
  });

  it('returns a JSON document', async () => {
    answer = (_, response) => response.end('{"latest":"Şubat"}');
    const download = new LimitedDownload(fetch);

    expect(await download.json(url)).toEqual({ latest: 'Şubat' });
    expect(download.received).toBe(19);
  });

  it('counts what is sent, so it does not ask for a compressed answer', async () => {
    answer = ({ headers }, response) =>
      response.end(JSON.stringify(headers['accept-encoding']));

    expect(await new LimitedDownload(fetch).json(url)).toBe('identity');
  });

  it('is limited to 200 MiB', () => {
    expect(DOWNLOAD_LIMIT).toBe(200 * MIB);
  });

  it('stops a query for 12 GiB before 200 MiB have been sent', async () => {
    const download = new LimitedDownload(fetch);
    const readAll = async () => {
      for (let start = 0; start < 12 * GIB; start += 8 * MIB) {
        await download.range(url, start, start + 8 * MIB);
      }
    };

    await expect(readAll()).rejects.toThrow(/200 MiB/);

    // TLS and TCP/IP add about 6% on a real network, which this server cannot see.
    expect(sent() * 1.06).toBeLessThan(200 * MIB);
    // It has used what it may, so the limit is the reason that it stopped.
    expect(sent()).toBeGreaterThan(160 * MIB);
    expect(download.received).toBeLessThan(sent());
  }, 20_000);

  it('counts simultaneous requests before their answers arrive', async () => {
    const download = new LimitedDownload(fetch);
    const parts = Array.from({ length: 1536 }, (_, i) =>
      download.range(url, i * 8 * MIB, (i + 1) * 8 * MIB),
    );

    const outcomes = await Promise.allSettled(parts);

    expect(requests.length).toBeLessThan(25);
    expect(sent()).toBeLessThan(200 * MIB);
    // All say the same, also those that were on their way when the limit was reached.
    const failed = outcomes.filter(({ status }) => status === 'rejected');
    expect(
      new Set(failed.map((o) => (o as PromiseRejectedResult).reason)).size,
    ).toBe(1);
  }, 20_000);

  it('counts what comes on top of many small answers', async () => {
    const download = new LimitedDownload(fetch, MIB);
    const readAll = async () => {
      for (let i = 0; i < 10_000; i++) await download.range(url, i, i + 1);
    };

    await expect(readAll()).rejects.toThrow(/1 MiB/);

    expect(download.received).toBeLessThan(100);
    expect(sent()).toBeLessThan(MIB);
  });

  it('does not even ask for a part that does not fit', async () => {
    const download = new LimitedDownload(fetch);
    // Only the size, because a failing test would try to print the whole part.
    const size = async () =>
      (await download.range(url, 0, 201 * MIB)).byteLength;

    await expect(size()).rejects.toThrow(/200 MiB/);

    expect(requests).toEqual([]);
  });

  describe('when the server does not do as it is told', () => {
    it.each<[string, RequestListener]>([
      [
        'ignores the range and sends the whole file',
        (_, response) => {
          response.writeHead(200);
          void send(response, 12 * GIB);
        },
      ],
      [
        'sends more than was asked for',
        (_, response) => {
          response.writeHead(206);
          void send(response, 12 * GIB);
        },
      ],
    ])('stops one that %s', async (_, behaviour) => {
      answer = behaviour;
      const download = new LimitedDownload(fetch);

      await expect(download.range(url, 0, 1000)).rejects.toThrow();
      await vi.waitFor(() => expect(sockets[0].destroyed).toBe(true));

      expect(sent()).toBeLessThan(20 * MIB);
    });

    it('stops a JSON document that does not end', async () => {
      answer = (_, response) => void send(response, 12 * GIB);

      await expect(new LimitedDownload(fetch).json(url)).rejects.toThrow();
      await vi.waitFor(() => expect(sockets[0].destroyed).toBe(true));

      expect(sent()).toBeLessThan(20 * MIB);
    });

    it.each<[string, RequestListener]>([
      ['too little', (_, response) => response.writeHead(206).end('c')],
      ['an error', (_, response) => response.writeHead(503).end('cde')],
      [
        'another address',
        ({ url: path }, response) =>
          path === '/file'
            ? response.writeHead(302, { Location: '/other' }).end()
            : response.writeHead(206).end('cde'),
      ],
    ])('does not accept %s as an answer', async (_, behaviour) => {
      answer = behaviour;

      await expect(
        new LimitedDownload(fetch).range(url, 2, 5),
      ).rejects.toThrow();
      expect(requests).toHaveLength(1);
    });
  });

  it('ends the other requests after a failure and sends no new ones', async () => {
    let closed: Promise<unknown> | undefined;
    answer = ({ headers }, response) => {
      if (headers.range === 'bytes=9-9') {
        response.writeHead(500).end();
      } else {
        // The rest of this answer would never come.
        response.writeHead(206, { 'Content-Length': 5 }).write('a');
        closed = once(response, 'close');
      }
    };
    const download = new LimitedDownload(fetch);
    const slow = download.range(url, 0, 5);
    // Handled here already, because it fails before the test looks at it.
    slow.catch(() => undefined);
    await vi.waitFor(() => expect(download.received).toBe(1));

    await expect(download.range(url, 9, 10)).rejects.toThrow(/500/);

    await expect(slow).rejects.toThrow(/500/);
    await closed;
    await expect(download.json(url)).rejects.toThrow(/500/);
    expect(requests).toHaveLength(2);
  });
});

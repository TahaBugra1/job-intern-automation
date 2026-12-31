const KIB = 1024;
const MIB = 1024 * KIB;

// The most that one import may bring over the network.
export const DOWNLOAD_LIMIT = 200 * MIB;

// The JSON documents of a catalogue have a few kilobytes.
const JSON_LIMIT = MIB;

// Everything that an import downloads goes through one of these. A request is only sent
// when the largest answer to it still fits, so no query can pass the limit, however wrong
// it is. After the first failure nothing more is downloaded.
export class LimitedDownload {
  // Bytes of the answers so far, without their headers.
  received = 0;
  // What the requests so far may cost at most.
  private reserved = 0;
  private readonly stop = new AbortController();

  constructor(
    // Tests pass their own, so that they never reach the real service.
    private readonly send: typeof fetch,
    private readonly limit = DOWNLOAD_LIMIT,
  ) {}

  // The bytes of a file from start up to, but not including, end.
  async range(url: string, start: number, end: number): Promise<ArrayBuffer> {
    const length = end - start;
    const headers = { Range: `bytes=${start}-${end - 1}` };
    const bytes = await this.get(url, length, 206, headers);
    if (bytes.byteLength !== length) {
      throw new Error(`${url} sent ${bytes.byteLength} of ${length} bytes`);
    }
    return bytes.buffer;
  }

  async json(url: string): Promise<unknown> {
    const bytes = await this.get(url, JSON_LIMIT, 200);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  private async get(
    url: string,
    mostBytes: number,
    status: number,
    headers: Record<string, string> = {},
  ): Promise<Uint8Array<ArrayBuffer>> {
    try {
      // Counted before anything is awaited, so that simultaneous requests cannot pass the
      // limit together.
      this.stop.signal.throwIfAborted();
      const cost = costOf(mostBytes);
      if (this.reserved + cost > this.limit) {
        throw new Error(
          `The download would pass the limit of ${this.limit / MIB} MiB`,
        );
      }
      this.reserved += cost;

      const response = await this.send(url, {
        // A compressed answer would be larger here than on the network.
        headers: { ...headers, 'Accept-Encoding': 'identity' },
        // The answer to a redirect would not be counted.
        redirect: 'error',
        signal: this.stop.signal,
      });
      if (response.status !== status || !response.body) {
        throw new Error(`${url} answered ${response.status}`);
      }
      const bytes = await this.read(response.body, mostBytes, url);
      this.reserved -= cost - costOf(bytes.byteLength);
      return bytes;
    } catch (error) {
      // Only the first reason stays. It also ends the answers that are still arriving.
      this.stop.abort(error);
      throw this.stop.signal.reason;
    }
  }

  private async read(body: ReadableStream, mostBytes: number, url: string) {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of body) {
      size += chunk.byteLength;
      this.received += chunk.byteLength;
      if (size > mostBytes) {
        throw new Error(`${url} sent more than ${mostBytes} bytes`);
      }
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }
}

// An answer costs more than its bytes: its headers and the connection (16 KiB), and the
// framing of TLS and TCP/IP (about 6%). The rest of the 10% covers what is already on its
// way when an answer is cut off.
function costOf(bytes: number): number {
  return bytes * 1.1 + 16 * KIB;
}

// Galactic War fork (GPL-3.0-or-later): a minimal WebSocket server for Node (RFC 6455), with no package.
//
// Only what the battle relay needs: the upgrade handshake, text frames in both directions (fragmented or not),
// ping/pong and close. Binary frames are read as text. Browsers and Node's own WebSocket client both speak it.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
// the largest message a peer may send us, in one frame or several: a joiner sends poses and orders, never a game
const MAX_IN = 4 * 1024 * 1024;
const MAX_PARTS = 1024; // of one message: empty ones cost memory too
const LAST_WORDS = 2000; // how long a closed connection may take to send what is left, in milliseconds

export class WsPeer {
  /** `maxOut`: bytes that may wait for a peer who doesn't read; over it the connection is cut. */
  constructor(socket, { maxIn = MAX_IN, maxOut = Infinity } = {}) {
    this.socket = socket;
    this.maxOut = maxOut;
    this.maxIn = maxIn;
    this.held = 0;
    this.open = true;
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.handlers = { message: [], close: [], heard: [], wrote: [] }; // (the last two: so many bytes came, went)
    this.bytesOut = 0;
    this.bytesIn = 0;
    socket.setNoDelay(true);
    socket.on('data', d => this.data(d));
    socket.on('close', () => this.closed(1006, ''));
    socket.on('error', () => this.closed(1006, ''));
  }

  on(ev, fn) {
    this.handlers[ev].push(fn);
  }

  emit(ev, ...a) {
    for (const fn of this.handlers[ev]) fn(...a);
  }

  data(d) {
    if (!this.open) return;
    this.emit('heard', d.length);
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    while (this.open) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0,
        op = b[0] & 0x0f,
        masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f,
        o = 2;
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        o = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        len = Number(b.readBigUInt64BE(2));
        o = 10;
      }
      if (!masked) return this.close(1002, 'not masked'); // (every client must)
      if (op >= 0x8 && (len > 125 || !fin)) return this.close(1002, 'a control frame is small'); // (they are answered in full)
      if (len + this.held > this.maxIn || this.parts.length >= MAX_PARTS) return this.close(1009, 'too big');
      const need = o + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      let payload = b.subarray(o + (masked ? 4 : 0), need);
      if (masked) {
        const mask = b.subarray(o, o + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = b.subarray(need);
      this.bytesIn += need;
      if (op === 0x8) return this.close(1000, '');
      if (op === 0x9) {
        this.frame(0xa, payload);
        continue;
      }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this.parts.push(payload);
        this.held += len;
        if (fin) {
          const text = Buffer.concat(this.parts).toString('utf8');
          this.parts = [];
          this.held = 0;
          this.emit('message', text);
        }
      }
    }
  }

  frame(op, payload) {
    if (!this.open) return;
    const n = payload.length;
    const head = n < 126 ? Buffer.alloc(2) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    head[0] = 0x80 | op;
    if (n < 126) head[1] = n;
    else if (n < 65536) {
      head[1] = 126;
      head.writeUInt16BE(n, 2);
    } else {
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(n), 2);
    }
    this.bytesOut += head.length + n;
    this.socket.write(Buffer.concat([head, payload]));
    this.emit('wrote', head.length + n);
    if (this.socket.writableLength > this.maxOut) {
      this.socket.destroy();
      this.closed(4012, 'the connection is too slow');
    }
  }

  send(text) {
    this.frame(0x1, Buffer.from(text, 'utf8'));
  }

  close(code = 1000, reason = '') {
    if (!this.open) return;
    const r = Buffer.from(String(reason).slice(0, 100), 'utf8'),
      p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    this.frame(0x8, p);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), LAST_WORDS).unref();
    this.closed(code, reason);
  }

  closed(code, reason) {
    if (!this.open) return;
    this.open = false;
    this.emit('close', code, reason);
  }
}

/** Answers an HTTP upgrade request (http.Server 'upgrade'); returns the peer, or null when it isn't a WebSocket. */
export function acceptUpgrade(req, socket, options) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const accept = createHash('sha1')
    .update(key + GUID)
    .digest('base64');
  socket.write(
    ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', 'Sec-WebSocket-Accept: ' + accept, '', ''].join(
      '\r\n'
    )
  );
  return new WsPeer(socket, options);
}

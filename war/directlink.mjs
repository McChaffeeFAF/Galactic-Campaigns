// Galactic War fork (GPL-3.0-or-later): a player's direct connection to the host (DESIGN.md §6 decision 321).
//
// A player comes in over the relay (hostlink.mjs). Once they are let in, never before, the host offers them a direct connection, and the
// relay carries only the introduction. The page's end is upstream's own (net.js Link): it answers an offer and needs nothing of ours but
// the answer to FENCE. If the two can't reach each other in time, all goes on over the relay, and nobody notices.
//
// When it opens, the host sends FENCE as the last thing over the relay and holds what comes after it. The page's answer means that all
// before it has arrived, and what was held goes the new way: nothing overtakes anything. What the page sends is taken from either way;
// it numbers its messages (seatlink.js), and the session puts them back in order (battlerelay.mjs).
//
// Node has no WebRTC of its own. `loadRtc` finds the library if it is installed; without it every player stays on the relay.
//
// Either end learns the other's internet address by this, which over the relay neither does. A host can turn it off (server.mjs
// --no-direct).
const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]; // (net.js uses the same)
const TIMEOUT = 8000, // milliseconds to get through, as the page has it
  ANSWER = 5000, // and for the page to answer FENCE
  MAX_IN = 256 * 1024, // the largest message taken, as on the relay
  MAX_RATE = 5 * 1024 * 1024, // characters a second a player may send: the largest message in one go (battlerelay.mjs), and some
  MAX_WAYS = 32, // ways to a player that are tried
  MAX_WAITING = 12 * 1024 * 1024; // bytes that may wait for one who doesn't read (battlerelay.mjs)
export const FENCE = '{"k":"war-fence"}';

/** The library's RTCPeerConnection and how to end it, or null. */
export async function loadRtc() {
  try {
    const [{ RTCPeerConnection }, lib] = await Promise.all([import('node-datachannel/polyfill'), import('node-datachannel')]);
    return { RTCPeerConnection, end: () => (lib.cleanup || lib.default?.cleanup)?.() };
  } catch {
    return null;
  }
}

/**
 * One player's. `signal(d)` sends the introduction, `relay(text)` a message over the relay; `heard(text)` gets the page's messages;
 * `stay()` when the two could not reach each other in time: the page is told to stay on the relay too.
 * `lost()` is called when a connection that was in use has ended.
 */
export class DirectLink {
  constructor({ RTCPeerConnection, signal, relay, heard, lost, stay = () => {}, timeout = TIMEOUT, answer = ANSWER }) {
    Object.assign(this, { signal, relay, heard, lost, stay });
    this.state = 'trying'; // 'fenced': open, and what the host sends is held; 'on'; 'in': only the page uses it; 'off'
    this.held = [];
    this.signals = Promise.resolve();
    this.second = 0;
    this.taken = 0;
    this.ways = 0;
    const pc = (this.pc = new RTCPeerConnection({ iceServers: STUN }));
    let dc;
    try {
      dc = this.dc = pc.createDataChannel('game', { ordered: true });
    } catch (e) {
      this.close();
      throw e;
    }
    this.timer = setTimeout(() => {
      if (this.state !== 'trying') return;
      this.close();
      this.stay();
    }, timeout);
    this.timer.unref?.();
    pc.onicecandidate = e => {
      const c = e.candidate;
      if (c?.candidate && this.state !== 'off')
        signal({ ice: { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex } });
    };
    pc.onconnectionstatechange = () => /^(failed|closed)$/.test(pc.connectionState) && this.ended();
    dc.onopen = () => {
      if (this.state !== 'trying') return;
      clearTimeout(this.timer);
      this.state = 'fenced';
      relay(FENCE);
      this.timer = setTimeout(() => this.release('in'), answer); // (a page that knows nothing of it)
      this.timer.unref?.();
    };
    dc.onclose = () => this.ended();
    dc.onerror = () => {};
    dc.onmessage = e => this.take(e.data);
    this.offer().catch(() => this.close());
  }

  async offer() {
    const { pc } = this;
    await pc.setLocalDescription(await pc.createOffer());
    const { type, sdp } = pc.localDescription;
    if (this.state !== 'off') this.signal({ sdp: { type, sdp } });
  }

  /** The page's part of the introduction, one at a time: a way to it must not come before the answer it belongs to. */
  onSignal(d) {
    if (this.state !== 'trying' || !d || typeof d !== 'object') return;
    if (!d.sdp && ++this.ways > MAX_WAYS) return;
    this.signals = this.signals
      .then(async () => {
        if (this.state !== 'trying') return;
        if (d.sdp?.type === 'answer' && typeof d.sdp.sdp === 'string') {
          if (this.pc.signalingState === 'have-local-offer') await this.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp.sdp });
        } else if (typeof d.ice?.candidate === 'string' && d.ice.candidate) {
          const { candidate, sdpMid, sdpMLineIndex: line } = d.ice;
          await this.pc.addIceCandidate({
            candidate,
            sdpMid: typeof sdpMid === 'string' ? sdpMid : null,
            sdpMLineIndex: Number.isInteger(line) ? line : null
          });
        }
      })
      .catch(() => {}); // (a way that makes no sense is one less to try)
  }

  take(text) {
    if (this.state === 'off') return;
    const second = Math.floor(performance.now() / 1000);
    if (second !== this.second) [this.second, this.taken] = [second, 0];
    if (typeof text !== 'string' || text.length > MAX_IN || (this.taken += text.length) > MAX_RATE) return this.ended();
    this.heard(text);
  }

  /** The page has everything that went over the relay. */
  fenced() {
    this.release('on');
  }
  release(state) {
    if (this.state !== 'fenced') return;
    clearTimeout(this.timer);
    this.state = state;
    for (const text of this.held.splice(0)) if (!this.send(text)) this.relay(text);
  }

  /** True if it went this way. */
  send(text) {
    if (this.state === 'fenced') return !!this.held.push(text);
    if (this.state !== 'on') return false;
    if (this.dc.readyState !== 'open' || this.dc.bufferedAmount > MAX_WAITING) {
      this.ended();
      return true; // (the player is gone with it, and comes back)
    }
    try {
      this.dc.send(text);
    } catch {
      this.ended();
    }
    return true;
  }

  ended() {
    // (the page counts itself in from the moment it opens, so it leaves in either case)
    const used = /^(on|in|fenced)$/.test(this.state);
    this.close();
    if (used) this.lost();
  }
  close() {
    if (this.state === 'off') return;
    this.state = 'off';
    this.held = [];
    clearTimeout(this.timer);
    try {
      this.pc.close();
    } catch {}
  }
}

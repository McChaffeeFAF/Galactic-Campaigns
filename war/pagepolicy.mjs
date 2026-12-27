// Galactic War fork (GPL-3.0-or-later): which scripts a page of the game may run (server.mjs).
//
// In a hosted war the page shows what another player's computer sends it. Everything shown is meant to be escaped; should one place
// forget, this keeps a text that holds a script from running: only our own files run, and the scripts written in the page itself.
// Pictures come from here too: one from elsewhere would tell its owner the player's address. The engine makes functions out of the mod's formulas ('unsafe-eval'), and the wars' film sounds and pictures are blobs.
import { createHash } from 'node:crypto';

/** The header for a page of this HTML. */
export function pagePolicy(html) {
  // (the browser reads every line end as \n, and takes its fingerprint of that)
  const inline = [...html.replace(/\r\n?/g, '\n').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
    m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`
  );
  return `script-src 'self' 'unsafe-eval' ${inline.join(' ')}; worker-src 'self' blob:; img-src 'self' data: blob:; form-action 'self'; object-src 'none'; base-uri 'self'`.replace(
    / +/g,
    ' '
  );
}

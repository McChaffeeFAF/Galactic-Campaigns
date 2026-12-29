// Galactic War fork (GPL-3.0-or-later): the commander's 2D avatar (DESIGN.md §4.3.1, decision 130).
//
// The player uploads a PNG, JPG or WebP; it is resized in the browser to at most AVATAR_LIMITS.px on its longer side
// and encoded to at most AVATAR_LIMITS.bytes. The image is kept by an AvatarStore and the commander's state keeps only
// a reference (state.avatar): warSandbox rides every galaxy snapshot and battle set-up, so the picture stays out of it.
// For now the store is the browser's own (LocalAvatarStore, localStorage). A server store only has to implement the
// same three async calls (save, load, remove) and be installed with setAvatarStore. Every place a hero portrait shows
// reads commanderFace(state), which is synchronous and falls back to the default portrait while an image loads.

import { stockUrl } from './portraits.js';

export const AVATAR_LIMITS = { bytes: 512 * 1024, px: 512, input: 10 * 1024 * 1024, types: ['image/png', 'image/jpeg', 'image/webp'] };

/** The interface a store implements: save(blob) → ref, load(ref) → data URL or null, remove(ref). */
export class LocalAvatarStore {
  constructor(prefix = 'gw-avatar:') {
    this.prefix = prefix;
  }
  get storage() {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  }
  async save(blob) {
    const url = await blobToDataUrl(blob),
      ref = 'local:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const s = this.storage;
    if (!s) throw new Error('This browser has no local storage for the avatar.');
    s.setItem(this.prefix + ref, url);
    return ref;
  }
  async load(ref) {
    return (ref && this.storage?.getItem(this.prefix + ref)) || null;
  }
  async remove(ref) {
    if (ref) this.storage?.removeItem(this.prefix + ref);
  }
}

let store = new LocalAvatarStore();
export function setAvatarStore(s) {
  store = s;
  cache.clear();
}

const blobToDataUrl = blob =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error || new Error('Could not read the image.'));
    r.readAsDataURL(blob);
  });

/** Checks an upload before it is decoded: its type and its size. Returns an error message, or null. */
export function checkAvatarFile(file) {
  if (!file) return 'No file was chosen.';
  if (!AVATAR_LIMITS.types.includes(file.type)) return 'The avatar must be a PNG, JPG or WebP image.';
  if (file.size > AVATAR_LIMITS.input) return `The image is too large to read (over ${AVATAR_LIMITS.input / 1024 / 1024} MB).`;
  return null;
}

/** The size an image is drawn at: its longer side at most `px`. */
export function fitSize(w, h, px = AVATAR_LIMITS.px) {
  const k = Math.min(1, px / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Decodes, resizes and encodes an upload in the browser. Resolves to a Blob within AVATAR_LIMITS, or throws. */
export async function prepareAvatar(file) {
  const bad = checkAvatarFile(file);
  if (bad) throw new Error(bad);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('The image could not be read.');
  });
  const { w, h } = fitSize(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const encode = (type, q) => new Promise(r => canvas.toBlob(r, type, q));
  for (const q of [0.9, 0.8, 0.65, 0.5, 0.35]) {
    const b = (await encode('image/webp', q)) || (await encode('image/jpeg', q));
    if (b && b.size <= AVATAR_LIMITS.bytes) return b;
  }
  throw new Error(`The image is still over ${AVATAR_LIMITS.bytes / 1024} KB after resizing.`);
}

// ---- the default portrait -------------------------------------------------------------------------------------------

const FACTION_INK = { EMPIRE: '#9aa7b4', REBELALLIANCE: '#e0483c', CRIMINALUNDERWORLD: '#f2c81e', CIS: '#2dd4aa' };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Our own default portrait (an SVG, no game art): a helmeted silhouette in the faction's colour with an initial. */
export function defaultPortrait(faction = '', name = '') {
  const ink = FACTION_INK[String(faction).toUpperCase()] || '#8fb3d9',
    initial = esc((String(name).trim()[0] || 'C').toUpperCase());
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="g" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="#2b3440"/><stop offset="1" stop-color="#0c0f14"/></radialGradient></defs><rect width="64" height="64" fill="url(#g)"/><path d="M32 12c-9 0-15 6-15 15v5c0 3 2 5 4 6v4h22v-4c2-1 4-3 4-6v-5c0-9-6-15-15-15z" fill="${ink}" opacity=".85"/><path d="M21 30h22v4H21z" fill="#0c0f14" opacity=".8"/><path d="M12 64c2-11 10-16 20-16s18 5 20 16z" fill="${ink}" opacity=".6"/><text x="52" y="60" font-family="Segoe UI,sans-serif" font-size="13" font-weight="700" fill="#fff" text-anchor="middle">${initial}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// ---- the portrait every display reads -------------------------------------------------------------------------------

const cache = new Map(); // ref -> { url, img }
const listeners = new Set();
/** Called when a portrait finishes loading or changes, so displays can redraw. */
export const onAvatarChange = fn => (listeners.add(fn), () => listeners.delete(fn));
const changed = () => {
  for (const fn of listeners)
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
};

function entry(ref) {
  let e = cache.get(ref);
  if (e) return e;
  e = { url: null, img: null };
  cache.set(ref, e);
  store
    .load(ref)
    .then(url => {
      if (!url) return;
      e.url = url;
      changed();
    })
    .catch(() => {});
  return e;
}

// ---- everyone's portraits (decision 351) ------------------------------------------------------------------------------
// An upload stays in its player's browser. In a hosted war the page sends the host a small copy, and the host sends it to every other
// page, which keeps it here by the same reference. A battle's page is a frame of the map's, and asks there.

/** What goes to the others: at most this wide, and this long as a data URL. */
export const SHARED_PICTURE = { px: 160, length: 40000 };
const PICTURE = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
export const isPicture = url => typeof url === 'string' && url.length <= SHARED_PICTURE.length && PICTURE.test(url);
/** A reference a player may have: a portrait of ours, or an upload in their browser. */
export const isAvatarRef = ref => typeof ref === 'string' && (!!stockUrl(ref) || /^local:[a-z0-9]{1,40}$/.test(ref));

const faces = (globalThis.gwFaces ||= new Map());
const faceOf = new Map(); // player's id -> the reference of the one picture kept of them
/** Another player's picture has come: it takes the place of their last. */
export function learnFace(ref, url, id) {
  if (!isAvatarRef(ref) || !isPicture(url)) return;
  const old = faceOf.get(id);
  if (old !== ref) faces.delete(old);
  faceOf.set(id, ref);
  faces.set(ref, url);
  changed();
}
function sharedFace(ref) {
  let url = faces.get(ref);
  try {
    url ||= globalThis.parent?.gwFaces?.get(ref);
  } catch {} // (another site's page around ours)
  return isPicture(url) ? url : null;
}
/** The small copy of an upload of this browser's, or null when it isn't here. */
export async function faceToShare(ref) {
  const url = !stockUrl(ref) && (await store.load(ref).catch(() => null));
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, SHARED_PICTURE.px),
    canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  for (const q of [0.85, 0.7, 0.5, 0.3]) {
    const out = canvas.toDataURL('image/webp', q);
    if (isPicture(out)) return out;
  }
  return null;
}

/** The commander's portrait as a URL: the one they picked or uploaded once loaded, else the default portrait. */
export function commanderFace(state) {
  const ref = state?.avatar;
  return stockUrl(ref) || (ref && (entry(ref).url || sharedFace(ref))) || defaultPortrait(state?.faction, state?.name);
}

/** The portrait as a loaded image for canvas drawing, or null while it loads. */
export function commanderFaceImage(state) {
  if (typeof Image === 'undefined') return null;
  const url = commanderFace(state),
    key = 'img:' + url.length + ':' + url.slice(-48);
  let e = cache.get(key);
  if (!e) {
    e = { img: new Image(), ready: false };
    e.img.onload = () => {
      e.ready = true;
      changed();
    };
    e.img.src = url;
    cache.set(key, e);
  }
  return e.ready ? e.img : null;
}

/** Saves an upload as the commander's avatar: resized, stored, and referenced from the state. */
export async function setCommanderAvatar(state, file) {
  const blob = await prepareAvatar(file),
    ref = await store.save(blob),
    old = state.avatar;
  state.avatar = ref;
  if (old && old !== ref) store.remove(old).catch(() => {});
  changed();
  return ref;
}

/** Takes one of our own portraits. */
export function pickPortrait(state, ref) {
  const old = state.avatar;
  if (!stockUrl(ref)) return false;
  state.avatar = ref;
  if (old && old !== ref) store.remove(old).catch(() => {});
  changed();
  return true;
}

/** Goes back to the default portrait. */
export function clearCommanderAvatar(state) {
  const old = state.avatar;
  state.avatar = null;
  if (old) store.remove(old).catch(() => {});
  changed();
}

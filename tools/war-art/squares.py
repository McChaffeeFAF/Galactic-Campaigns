# Galactic War fork (GPL-3.0-or-later): what plating.py and city.py share: a square that meets itself on all sides, and its DDS file.
import os
import struct
import sys
import zlib

import numpy as np

SIZE = 2048
_folder = [a for a in sys.argv[1:] if not a.startswith('--')]
OUT = _folder[0] if _folder else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'war-art')
LOOK = bool(_folder)
rng = np.random.default_rng(1138)


def at(x, y, w, h):
    """The texels of a box, round the square's sides."""
    return np.ix_(np.arange(int(y), int(y) + int(h)) % SIZE, np.arange(int(x), int(x) + int(w)) % SIZE)


def noise(cy, cx):
    """Smooth noise on cells of cy by cx texels that meets itself at the sides."""
    ny, nx = max(1, round(SIZE / cy)), max(1, round(SIZE / cx))
    g = rng.random((ny, nx)).astype(np.float32)
    y, x = np.arange(SIZE) * ny / SIZE, np.arange(SIZE) * nx / SIZE
    y0, x0 = y.astype(int), x.astype(int)
    fy, fx = (f * f * (3 - 2 * f) for f in (y - y0, x - x0))
    a, b = g[y0 % ny], g[(y0 + 1) % ny]
    a, b = (q[:, x0 % nx] * (1 - fx) + q[:, (x0 + 1) % nx] * fx for q in (a, b))
    return (a * (1 - fy[:, None]) + b * fy[:, None]).astype(np.float32)


def blur(a, n):
    """Softened over n texels, round the sides."""
    for ax in (0, 1):
        for _ in range(2):
            c = np.cumsum(np.concatenate([np.take(a, range(-n - 1, 0), ax), a, np.take(a, range(0, n), ax)], ax), ax, dtype=np.float64)
            k = 2 * n + 1
            a = ((np.take(c, range(k, k + SIZE), ax) - np.take(c, range(0, SIZE), ax)) / k).astype(np.float32)
    return a


def inside(w, h, cut=(0, 0, 0, 0)):
    """How far each texel of a box lies from its edge; `cut` takes off its corners (left top, right top, right bottom, left bottom)."""
    x, y = np.meshgrid(np.arange(w) + 0.5, np.arange(h) + 0.5)
    d = np.minimum(np.minimum(x, w - x), np.minimum(y, h - y))
    for c, u, v in zip(cut, (x, w - x, w - x, x), (y, y, h - y, h - y)):
        if c:
            d = np.minimum(d, (u + v - c) / 1.414)
    return d.astype(np.float32)


def halve(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


def blocks(a):
    """DXT5 blocks of an RGBA picture (floats from 0 to 1), the two colours along each block's longest spread."""
    h, w = a.shape[:2]
    b = a.reshape(h // 4, 4, w // 4, 4, 4).swapaxes(1, 2).reshape(-1, 16, 4)
    full, done = np.array([31, 63, 31]), []
    for part in np.array_split(b, max(1, len(b) // 65536)):
        c = part[..., :3] * 255
        m = c.mean(1, keepdims=True)
        off = c - m
        ax, cov = np.ptp(c, axis=1) + 1e-3, np.einsum('nij,nik->njk', off, off)
        for _ in range(5):
            ax = np.einsum('njk,nk->nj', cov, ax)
            ax /= np.maximum(np.linalg.norm(ax, axis=1, keepdims=True), 1e-6)
        t = np.einsum('nij,nj->ni', off, ax)
        ends = [np.clip(np.rint((m[:, 0] + ax * e[:, None]) / 255 * full), 0, full).astype(np.uint64) for e in (t.max(1), t.min(1))]
        code = [e[:, 0] << np.uint64(11) | e[:, 1] << np.uint64(5) | e[:, 2] for e in ends]
        swap = code[0] < code[1]
        p0, p1 = (np.where(swap[:, None], ends[1 - i], ends[i]) for i in (0, 1))
        c0, c1 = (np.where(swap, code[1 - i], code[i]) for i in (0, 1))
        u0, u1 = p0 * 255 / full, p1 * 255 / full
        pal = np.stack([u0, u1, (2 * u0 + u1) / 3, (u0 + 2 * u1) / 3], 1)
        ix = np.where((c0 == c1)[:, None], 0, ((c[:, :, None] - pal[:, None]) ** 2).sum(-1).argmin(-1)).astype(np.uint64)
        colours = c0 | c1 << np.uint64(16) | (ix << (np.arange(16, dtype=np.uint64) * np.uint64(2))).sum(1, dtype=np.uint64) << np.uint64(32)
        al = np.clip(np.rint(part[..., 3] * 255), 0, 255)
        a0, a1 = al.max(1), al.min(1)
        s = np.rint((a0[:, None] - al) / np.maximum(a0 - a1, 1)[:, None] * 7).astype(int)
        ai = np.where((a0 == a1)[:, None], 0, np.array([0, 2, 3, 4, 5, 6, 7, 1])[s]).astype(np.uint64)
        alphas = a0.astype(np.uint64) | a1.astype(np.uint64) << np.uint64(8) | (ai << (np.arange(16, dtype=np.uint64) * np.uint64(3))).sum(1, dtype=np.uint64) << np.uint64(16)
        done.append(np.stack([alphas, colours], 1))
    return np.concatenate(done).astype('<u8').tobytes()


def save(name, a, is_normal=False):
    levels, n, first = b'', 0, a
    while True:
        levels += blocks(np.clip(a, 0, 1))
        n += 1
        if a.shape[0] == 4:
            break
        a = halve(a)
        if is_normal:
            v = a[..., :3] * 2 - 1
            a = np.concatenate([v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6) * 0.5 + 0.5, a[..., 3:]], -1)
    head = struct.pack('<4s7I44x', b'DDS ', 124, 0xA1007, SIZE, SIZE, SIZE * SIZE, 0, n) + struct.pack('<2I4s5I', 32, 4, b'DXT5', 0, 0, 0, 0, 0) + struct.pack('<5I', 0x401008, 0, 0, 0, 0)
    with open(os.path.join(OUT, name + '.DDS'), 'wb') as f:
        f.write(head + levels)
    print('PLATING', name, n, 'levels', (len(head) + len(levels)) // 1024, 'KB')
    if LOOK:
        for tag, p in (('', first[..., :3]), ('_A', np.repeat(first[..., 3:], 3, -1))):
            q = np.rint(np.clip(p, 0, 1) * 255).astype(np.uint8)
            raw = np.concatenate([np.zeros((SIZE, 1), np.uint8), q.reshape(SIZE, -1)], 1).tobytes()
            bit = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
            with open(os.path.join(OUT, name + tag + '.PNG'), 'wb') as f:
                f.write(b'\x89PNG\r\n\x1a\n' + bit(b'IHDR', struct.pack('>2I5B', SIZE, SIZE, 8, 2, 0, 0, 0)) + bit(b'IDAT', zlib.compress(raw, 3)) + bit(b'IEND', b''))

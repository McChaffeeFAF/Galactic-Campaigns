# Galactic War fork (GPL-3.0-or-later): how the Yuuzhan Vong fleet's ships are grown and painted. vong_*.py describe the ships.
#
# No game or mod data goes in. A ship is a solid, given as a distance (`body`), which is skinned with a net, cut into charts and
# laid out on a sheet of its own. Every dot of the sheet knows its place on the ship, so colour, relief, light and shade are worked
# out there, in space: nothing repeats, no seam shows, and what lies under a shell's lip is dark because it lies there. Small
# parts (thorns, guns, organs, roots) are turned shapes with one place on the sheet each, however many times they are used.
#
# The bow is at -Y, up is +Z, one unit is one of the game's before a ship's Scale_Factor. Needs only numpy.
import math, os, struct, time, zlib
from concurrent.futures import ProcessPoolExecutor

for k_ in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ.setdefault(k_, '1')
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get('SHIP_OUT') or os.path.join(HERE, '..', '..', 'public', 'war-art')
WORKERS = int(os.environ.get('WORKERS', 8))
T0 = time.time()
say = lambda *a: print('CORAL', f'{time.time() - T0:5.1f}s', *a, flush=True)
f32 = np.float32
V3 = lambda *a: np.array(a, f32)
C = V3
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
bump = lambda x, c, w: np.exp(-(((x - c) / w) ** 2))
mix = lambda a, b, t: a + (b - a) * np.clip(t, 0, 1)[..., None]


# ==== noise in space ==============================================================================================================
_r = np.random.default_rng(4401)
GRID = _r.random((64, 64, 64)).astype(f32)
SEEDS = _r.random((64, 64, 64, 4)).astype(f32)
TURN = np.array([[0.36, 0.48, -0.8], [-0.8, 0.6, 0.0], [0.48, 0.64, 0.6]], f32)


def noise(p, size, seed=0):
    """Smooth noise from -1 to 1, with features about `size` across."""
    q = p / size + np.array([seed * 7.31, seed * 3.17, seed * 5.73], f32)
    i = np.floor(q)
    f = q - i
    f = f * f * (3 - 2 * f)
    i = i.astype(np.int32) & 63
    j = (i + 1) & 63
    x0, y0, z0, x1, y1, z1 = i[..., 0], i[..., 1], i[..., 2], j[..., 0], j[..., 1], j[..., 2]
    fx, fy, fz = f[..., 0], f[..., 1], f[..., 2]
    a = GRID[x0, y0, z0] * (1 - fx) + GRID[x1, y0, z0] * fx
    b = GRID[x0, y1, z0] * (1 - fx) + GRID[x1, y1, z0] * fx
    c = GRID[x0, y0, z1] * (1 - fx) + GRID[x1, y0, z1] * fx
    d = GRID[x0, y1, z1] * (1 - fx) + GRID[x1, y1, z1] * fx
    return ((a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz) * 2 - 1


def fbm(p, size, seed=0, octaves=4, gain=0.5):
    s, k, t = 0, 1.0, 0
    for i in range(octaves):
        s = s + k * noise(p, size, seed + i * 11)
        t += k
        k *= gain
        p, size = p @ TURN, size * 0.49
    return s / t * 1.4


def ridged(p, size, seed=0, octaves=3):
    s, k, t = 0, 1.0, 0
    for i in range(octaves):
        s = s + k * (1 - np.abs(noise(p, size, seed + i * 13)) * 2.2)
        t += k
        k *= 0.5
        p, size = p @ TURN, size * 0.49
    return s / t


def cells(p, size, seed=0, jitter=0.8):
    """In cells: how far the nearest seed is, how much farther the next one, and a number for whose it is."""
    q = p / size + np.array([seed * 5.11, seed * 9.7, seed * 2.3], f32)
    base = np.floor(q - 0.5)
    f1 = np.full(q.shape[:-1], 9, f32)
    f2, own = f1.copy(), np.zeros_like(f1)
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                i = base + np.array([a, b, c], f32)
                w = i.astype(np.int32) & 63
                s = SEEDS[w[..., 0], w[..., 1], w[..., 2]]
                d = i + 0.5 + (s[..., :3] - 0.5) * jitter - q
                d = np.sqrt((d * d).sum(-1))
                near = d < f1
                f2 = np.where(near, f1, np.minimum(f2, d))
                own = np.where(near, s[..., 3], own)
                f1 = np.where(near, d, f1)
    return f1, f2 - f1, own


# ==== solids ======================================================================================================================
def ellipsoid(p, c, r):
    q = p - np.asarray(c, f32)
    r = np.asarray(r, f32)
    a, b = np.linalg.norm(q / r, axis=-1), np.linalg.norm(q / (r * r), axis=-1)
    return a * (a - 1) / np.maximum(b, 1e-6)


def union(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


both = lambda a, b, k: -union(-a, -b, k)  # what is in both
minus = lambda a, b, k: -union(-a, b, k)  # the first without the second


def bezier(pts, n):
    p = np.array(pts, float)
    t = np.linspace(0, 1, n)[:, None, None]
    p = np.repeat(p[None], n, 0)
    while p.shape[1] > 1:
        p = p[:, :-1] * (1 - t) + p[:, 1:] * t
    return p[:, 0].astype(f32)


def limb(p, pts, radii, flat=1.0, n=10):
    """A bent limb through `pts`, `radii` thick along it; returns its distance and how far along."""
    k = np.array([1, 1, 1 / flat], f32)
    c, q = bezier(pts, n) * k, p * k
    r = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(radii)), radii).astype(f32)
    best, where = np.full(p.shape[:-1], 1e9, f32), np.zeros(p.shape[:-1], f32)
    for i in range(n - 1):
        ab, o = c[i + 1] - c[i], q - c[i]
        t = np.clip(o @ ab / (ab @ ab), 0, 1)
        o = o - t[..., None] * ab
        d = np.sqrt((o * o).sum(-1)) - (r[i] * (1 - t) + r[i + 1] * t)
        near = d < best
        best, where = np.where(near, d, best), np.where(near, (i + t) / (n - 1), where)
    return best * (flat if flat < 1 else 1) ** 0.5, where


def slope(f, p, e=0.8):
    k = np.array([[1, -1, -1], [-1, -1, 1], [-1, 1, -1], [1, 1, 1]], f32)
    return sum(k[i] * f(p + k[i] * e)[..., None] for i in range(4)) / (4 * e)


def settle(f, p, steps=5):
    """The surface nearest to each point, about, and the way out of it there."""
    p = np.array(p, f32)
    for _ in range(steps):
        g = slope(f, p)
        p = p - (f(p) / np.maximum((g * g).sum(-1), 0.1))[..., None] * g * 0.95
    return p, unit(slope(f, p, 2.0))


def net(f, cell, lo, hi):
    """The surface as a net of squares (naive surface nets), each corner drawn onto the surface."""
    ax = [np.arange(a, b + cell, cell, dtype=f32) for a, b in zip(lo, hi)]
    n = [len(a) for a in ax]
    d = np.empty(n, f32)
    for i in range(0, n[0], 4):
        g = np.stack(np.meshgrid(ax[0][i:i + 4], ax[1], ax[2], indexing='ij'), -1)
        d[i:i + 4] = f(g.reshape(-1, 3)).reshape(g.shape[:3])
    inside = d < 0
    m = tuple(k - 1 for k in n)
    total, count = np.zeros((*m, 3), f32), np.zeros(m, f32)
    corner = lambda a, o: a[o[0]:o[0] + m[0], o[1]:o[1] + m[1], o[2]:o[2] + m[2]]
    for k in range(3):
        for o in ((0, 0), (0, 1), (1, 0), (1, 1)):
            a = list(o)
            a.insert(k, 0)
            b = list(o)
            b.insert(k, 1)
            da, db = corner(d, a), corner(d, b)
            cut = (da < 0) != (db < 0)
            t = np.where(cut, da / np.where(cut, da - db, 1), 0)
            for j in range(3):
                total[..., j] += np.where(cut, t if j == k else a[j], 0)
            count += cut
    used = count > 0
    ids = np.full(m, -1)
    ids[used] = np.arange(used.sum())
    at = np.stack(np.nonzero(used), -1)
    P = (np.array(lo, f32) + (at + total[used] / count[used][:, None]) * cell).astype(f32)
    quads = []
    for k in range(3):
        u, v = (k + 1) % 3, (k + 2) % 3
        s = [slice(1, -1)] * 3
        s[k] = slice(0, -1)
        e = [slice(1, -1)] * 3
        e[k] = slice(1, None)
        a, b = inside[tuple(s)], inside[tuple(e)]
        w = np.stack(np.nonzero(a != b), -1)
        flip = a[tuple(w.T)]
        w[:, u] += 1
        w[:, v] += 1
        du, dv = np.eye(3, dtype=int)[u], np.eye(3, dtype=int)[v]
        q = np.stack([ids[tuple((w - x).T)] for x in (0 * du, du, du + dv, dv)], 1)
        quads.append(np.where(flip[:, None], q, q[:, ::-1]))
    q = np.concatenate(quads)
    q = q[(q >= 0).all(1)]
    g = slope(f, P, cell * 0.15)
    P = P - np.clip(f(P) / np.maximum((g * g).sum(-1), 0.25), -cell * 0.3, cell * 0.3)[:, None] * g
    short = np.linalg.norm(P[q[:, 0]] - P[q[:, 2]], axis=1) < np.linalg.norm(P[q[:, 1]] - P[q[:, 3]], axis=1)
    F = np.concatenate([q[short][:, [0, 1, 2]], q[short][:, [0, 2, 3]], q[~short][:, [0, 1, 3]], q[~short][:, [1, 2, 3]]])
    return P, F


def groups(F, link):
    """A number for each face, the same for all that `link` joins across an edge: link(face a, face b) -> which may be."""
    e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
    who = np.tile(np.arange(len(F)), 3)
    key = e[:, 0].astype(np.int64) * (F.max() + 1) + e[:, 1]
    o = np.argsort(key, kind='stable')
    same = key[o][1:] == key[o][:-1]
    a, b = who[o][:-1][same], who[o][1:][same]
    ok = link(a, b)
    a, b = a[ok], b[ok]
    lab = np.arange(len(F))
    while True:
        low = np.minimum(lab[a], lab[b])
        new = lab.copy()
        np.minimum.at(new, lab[a], low)
        np.minimum.at(new, lab[b], low)
        new = new[new]
        while (new[new] != new).any():
            new = new[new]
        new = new[lab]
        if (new == lab).all():
            break
        lab = new
    return np.unique(lab, return_inverse=True)[1].ravel(), (who[o][:-1][same], who[o][1:][same])


def simplify(P, F, want):
    """Down to `want` faces: edges are drawn together where the shape loses least by it, many at once but never two that touch."""
    P = P.astype(float)
    c = P[F]
    fn = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    ar = np.linalg.norm(fn, axis=1)
    n = fn / np.maximum(ar, 1e-12)[:, None]
    pl = np.concatenate([n, -(n * c[:, 0]).sum(1)[:, None]], 1)
    K = pl[:, :, None] * pl[:, None] * ar[:, None, None]
    Q = np.zeros((len(P), 4, 4))
    for k in range(3):
        np.add.at(Q, F[:, k], K)
    banned = np.zeros(0, np.int64)
    for _ in range(200):
        if len(F) <= want:
            break
        e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
        key, count = np.unique(e[:, 0].astype(np.int64) * len(P) + e[:, 1], return_counts=True)
        a, b = key // len(P), key % len(P)
        q = Q[a] + Q[b]
        put = np.stack([P[a], P[b], (P[a] + P[b]) / 2], 1)
        h = np.concatenate([put, np.ones((*put.shape[:2], 1))], -1)
        cost = np.einsum('ijk,ikl,ijl->ij', h, q, h)
        best = cost.argmin(1)
        long = ((P[a] - P[b]) ** 2).sum(1)
        cost = np.maximum(cost.min(1), 0) + 3e-4 * long * long
        cost[(count != 2) | np.isin(key, banned)] = np.inf
        limit = np.quantile(cost, 0.35)
        m = np.full(len(P), np.inf)
        np.minimum.at(m, a, cost)
        np.minimum.at(m, b, cost)
        m2 = m.copy()
        np.minimum.at(m2, a, m[b])
        np.minimum.at(m2, b, m[a])
        pick = np.nonzero((cost <= m2[a]) & (cost <= m2[b]) & (cost <= limit) & np.isfinite(cost))[0]
        pick = pick[np.argsort(cost[pick])][:max(1, (len(F) - want + 1) // 2)]
        if not len(pick):
            break
        # refused where a face would turn over, or two sheets would be sewn together
        who = np.full(len(P), -1)
        who[a[pick]] = who[b[pick]] = np.arange(len(pick))
        W = np.where(who[F] >= 0, 1, 0).sum(1)
        t = np.nonzero(W == 1)[0]
        new = P.copy()
        spot = put[pick, best[pick]]
        new[a[pick]] = new[b[pick]] = spot
        o, w = P[F[t]], new[F[t]]
        n0, n1 = unit(np.cross(o[:, 1] - o[:, 0], o[:, 2] - o[:, 0])), np.cross(w[:, 1] - w[:, 0], w[:, 2] - w[:, 0])
        l1 = np.linalg.norm(n1, axis=1)
        span = np.maximum(((w - np.roll(w, 1, 1)) ** 2).sum(-1).max(1), 1e-9)
        bad = ((n0 * n1).sum(1) < 0.55 * l1) | (l1 < 0.06 * span)
        no = np.zeros(len(pick), bool)
        no[who[F[t][bad]].max(1)] = True
        ends = np.concatenate([a, b]), np.concatenate([b, a])
        near = who[ends[0]] >= 0
        pair = np.unique(np.stack([who[ends[0][near]], ends[1][near], ends[0][near]], 1), axis=0)
        same = (pair[1:, 0] == pair[:-1, 0]) & (pair[1:, 1] == pair[:-1, 1])
        no |= np.bincount(pair[1:][same][:, 0], minlength=len(pick)) != 2
        banned = np.concatenate([banned, key[pick[no]]])
        pick, spot = pick[~no], spot[~no]
        P[a[pick]] = spot
        Q[a[pick]] += Q[b[pick]]
        to = np.arange(len(P))
        to[b[pick]] = a[pick]
        F = to[F]
        F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    use, F = np.unique(F, return_inverse=True)
    return P[use].astype(f32), F.reshape(-1, 3)


# ==== turned parts ================================================================================================================
def turned(path, radii, sides=10, squash=1.0, caps=True):
    """A bent, turned shape: a grid of corners with `s` along it and `a` round it. Radii and path are sampled evenly."""
    path = np.array(path, float)
    n = len(path)
    fwd = unit(np.gradient(path, axis=0))
    for i in range(1, n):  # (a bore turns back into the shape: the way round stays the same)
        turn = fwd[i] @ fwd[i - 1]
        fwd[i] = fwd[i - 1] if np.linalg.norm(fwd[i]) < 0.5 else -fwd[i] if turn < 0 else fwd[i]
    up = V3(0, 0, 1) if abs(fwd[0][2]) < 0.9 else V3(0, 1, 0)
    side = unit(np.cross(fwd[0], up))
    P, S, A = [], [], []
    for i in range(n):
        side = unit(side - fwd[i] * (side @ fwd[i]))
        up = np.cross(side, fwd[i])
        a = np.linspace(0, 2 * math.pi, sides + 1)
        P.append(path[i] + radii[i] * (np.cos(a)[:, None] * side + squash * np.sin(a)[:, None] * up))
        S.append(np.full(sides + 1, i / (n - 1)))
        A.append(a / (2 * math.pi))
    k = sides + 1
    q = (np.arange(n - 1)[:, None] * k + np.arange(sides)[None]).ravel()
    F = np.concatenate([np.stack([q, q + k + 1, q + 1], 1), np.stack([q, q + k, q + k + 1], 1)])
    P = np.concatenate(P)
    F = F[np.linalg.norm(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]), axis=1) > 1e-7]
    long = np.linalg.norm(np.diff(path, axis=0), axis=1).sum() + np.abs(np.diff(radii)).sum() * 0.5
    round_ = 2 * math.pi * max(radii) * (1 + squash) / 2
    s, a = np.concatenate(S), np.concatenate(A)
    return dict(P=P.astype(f32), F=F, uv=np.stack([a * round_, s * long], 1).astype(f32), s=s.astype(f32), a=a.astype(f32))


def thorn(long, thick, bend=0.25, sides=7, n=6):
    t = np.linspace(0, 1, n)
    path = np.stack([0 * t, long * bend * t**2, long * t], 1)
    return turned(path, thick * (1 - t) ** 0.85 + 1e-3, sides)


def dome(r, high, sides=14, n=6):
    """Half a ball that stands on the ground, a little sunk."""
    t = np.linspace(-0.12, 1, n) * math.pi / 2
    return turned(np.stack([0 * t, 0 * t, high * np.sin(t)], 1), r * np.cos(t) + 1e-3, sides)


def mouth(r, high, deep, sides=12):
    """A gun: a throat that leans forward, a flared lip and the bore inside it. It opens along +Z."""
    prof = [(1.12, 0.0), (1.10, 0.18), (0.98, 0.45), (0.86, 0.70), (1.0, 0.93), (0.90, 1.0), (0.62, 0.93), (0.50, 0.93 - deep * 0.5), (0.36, 0.95 - deep), (0.01, 0.93 - deep)]
    t = turned([(0, 0, high * z) for _, z in prof], [r * a for a, _ in prof], sides)
    a, s = t['a'] * 2 * math.pi, t['s']
    t['P'][:, :2] *= (1 + (0.055 * np.cos(3 * a + 0.7) + 0.045 * np.cos(5 * a)) * smooth(s, 0.15, 0.5))[:, None]  # grown, not turned
    t['P'][:, 2] += high * 0.10 * np.cos(2 * a + 1.9) * smooth(s, 0.2, 0.5)
    return t


# ==== a ship ======================================================================================================================
class Ship:
    def __init__(self, name, sheet, texel=None, light=None):
        self.name, self.sheet = name, int(os.environ.get('SHEET', sheet))
        self.scale = 1.0  # small craft are described large and written small
        self.parts, self.placed, self.seats, self.bones = [], [], [], [('Root', -1, np.eye(3, 4)), ('Hull', 0, np.eye(3, 4)), ('Collision', 0, np.eye(3, 4)), ('Lights', 0, np.eye(3, 4))]
        self.rng = np.random.default_rng(sum(map(ord, name)))

    # A part does not stand on the hull: the hull has grown round it. A seat is a swelling, or a crater with a rim.
    def seat(self, at, out, r, crater=0):  # crater: 1 for an organ's, 2 for an empty one, 3 for a gun's bore
        self.seats.append((*at, *unit(np.asarray(out, float)), r, float(crater)))

    def body(self, p):
        d = self.bare(p)
        if not len(self.seats):
            return d
        lo, hi = p.min(0) - 4, p.max(0) + 4
        for q in np.asarray(self.seats, f32):
            c, n, r, crater = q[:3], q[3:6], q[6], q[7]
            if (c + 2.6 * r < lo).any() or (c - 2.6 * r > hi).any():
                continue
            i = np.nonzero((np.abs(p - c) < 2.6 * r).all(1))[0]
            if not len(i):
                continue
            v = p[i] - c
            h = v @ n
            o = np.sqrt(np.maximum((v * v).sum(1) - h * h, 0))
            e = d[i]
            if crater in (1, 2):
                o = o * (1 + 0.16 * noise(v, 1.3 * r, int(abs(c[1])) % 40) + 0.10 * noise(v, 0.5 * r, 7))  # no two alike, none quite round
                e = union(e, np.hypot(o - 1.16 * r, h - 0.02 * r) - 0.17 * r, 0.30 * r)
                e = minus(e, np.sqrt(o * o + (h - 0.45 * r) ** 2) - 1.08 * r, 0.10 * r)
            else:
                e = union(e, np.hypot(o, h * 1.7) - 1.05 * r, 0.75 * r)
                if crater == 3:
                    e = np.maximum(e, 0.46 * r - np.hypot(o, (h - 0.35 * r) * 0.72))
            d[i] = e
        return d

    def clear(self, at, r):
        """Whether nothing else is seated there."""
        return all(np.linalg.norm(np.asarray(at) - q[:3]) > q[6] * (1.45 if q[7] in (1, 2) else 1.0) + r for q in self.seats)

    def near(self, p):
        """How far each point is from the middle of the nearest seat, in its radii, and whether that is a crater."""
        best, crater = np.full(len(p), 9, f32), np.zeros(len(p), bool)
        lo, hi = p.min(0), p.max(0)
        for q in np.asarray(self.seats, f32).reshape(-1, 8):
            if (q[:3] + 3 * q[6] < lo).any() or (q[:3] - 3 * q[6] > hi).any():
                continue
            v = p - q[:3]
            o = np.sqrt((v * v).sum(1)) / q[6]
            m = o < best
            best[m], crater[m] = o[m], q[7] == 1
        return best, crater

    def grow(self, cell, lo, hi, faces, see=True):
        """The hull, in about so many faces: `bare(p)` is how far a point is outside it, before the seats."""
        self.lo, self.hi, self.cell = lo, hi, cell
        P, F = net(self.body, cell, lo, hi)
        lab, _ = groups(F, lambda a, b: a >= 0)  # crumbs that hang loose are not part of it
        F = F[np.bincount(lab)[lab] > 0.02 * len(F)]
        a = len(F)
        if see:  # what no eye can reach is left out
            c = P[F].mean(1)
            n = unit(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]))
            hid = ~self.seen(c, n)
            faces = faces / max(1 - hid.mean(), 0.2)
        P, F = simplify(P, F, int(faces))
        if see:
            c = P[F].mean(1)
            n = unit(np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]))
            some = np.zeros(len(P), bool)  # with every face that touches one an eye can reach
            some[F[self.seen(c, n)]] = True
            F = F[some[F].any(1)]
        use, F = np.unique(F, return_inverse=True)
        P, F = P[use], F.reshape(-1, 3)
        say(self.name, 'net', a, 'faces, kept', len(F))
        self.P, self.F = P, F
        return self

    def seen(self, c, n, steps=26):
        """Whether any of some ways out of the surface gets clear of the ship."""
        far = float(np.linalg.norm(np.array(self.hi) - np.array(self.lo)))
        ok = np.zeros(len(c), bool)
        k = np.arange(22) + 0.5
        ph, th = np.arccos(1 - 2 * k / 22), math.pi * (1 + 5**0.5) * k
        for w in np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], 1).astype(f32):
            i = np.nonzero(~ok & (n @ w > 0.05))[0]
            p, t = c[i] + n[i] * 1.2, np.zeros(len(i), f32)
            live = np.ones(len(i), bool)
            for _ in range(steps):
                j = np.nonzero(live & (t < far))[0]
                if not len(j):
                    break
                d = self.body(p[j] + w * t[j][:, None])
                live[j] = d > -0.3
                t[j] += np.maximum(d, 1.0)
            ok[i] |= live & (t > far * 0.25)
        return ok

    def part(self, shape, paint, texel=1.0):
        """A small part with a place of its own on the sheet; `texel` is how much finer than the hull it is painted."""
        self.parts.append({**shape, 'paint': paint, 'texel': texel})
        return len(self.parts) - 1

    def put(self, part, at, up, size=1.0, spin=0.0, lean=None):
        """A copy of a part, its +Z along `up`."""
        z = unit(np.asarray(up, float))
        r = np.asarray(lean, float) if lean is not None else (V3(0, 1, 0) if abs(z[1]) < 0.9 else V3(0, 0, 1))
        y = unit(r - z * (r @ z))
        x = np.cross(y, z)
        c, s = math.cos(spin), math.sin(spin)
        x, y = x * c + y * s, y * c - x * s
        s3 = np.broadcast_to(np.array(size, float), 3)
        self.placed.append((part, np.asarray(at, float), np.stack([x, y, z], 1) * s3[None]))

    def bend(self, part, path, radii, sides=6, squash=1.0):
        """A part's skin on a shape of its own, for roots and tentacles."""
        self.placed.append((part, turned(path, radii, sides, squash), None))

    def surface(self, at, steps=8):
        p, n = settle(self.body, np.atleast_2d(np.array(at, f32)), steps)
        return p, n

    def meet(self, start, way, far=900):
        """Where a line from outside first meets the hull: the place and the way out of it."""
        p, w = np.array(start, f32), unit(np.array(way, float)).astype(f32)
        t, step = 0.0, 1.5
        for _ in range(3):  # a row of places along it, then a finer row before the first that is inside
            row = t + np.arange(int(far / step) if step == 1.5 else 42, dtype=f32) * step
            inside = np.nonzero(self.bare(p + w * row[:, None]) < 0)[0]
            if not len(inside):
                raise ValueError(f'nothing of {self.name} lies that way: {start} {way}')
            t, step = row[max(inside[0] - 1, 0)], step / 40
        q = p + w * t
        return q, unit(slope(self.bare, q[None], self.cell * 2))[0]

    def bone(self, name, at, fore=(0, -1, 0), up=(0, 0, 1)):
        """A gun looks along its own -Y with +Z away from the hull."""
        y = -unit(np.asarray(fore, float))
        z = np.asarray(up, float)
        z = z - y * (z @ y)
        if np.linalg.norm(z) < 1e-3:
            z = np.cross(y, V3(1, 0, 0))
        z = unit(z)
        m = np.zeros((3, 4))
        m[:, 0], m[:, 1], m[:, 2], m[:, 3] = np.cross(y, z), y, z, at
        self.bones.append((name, 0, m))

    def lamp(self, kind, at, r):
        """A place the game hangs a soft light on (war/vongfx.js): its bone's name says what kind and how large, in tenths."""
        n = sum(b[0].startswith(kind + '_') for b in self.bones)
        self.bone(f'{kind}_{n:02d}_R{r * self.scale * 10:.0f}', at)

    def finish(self, coarse=None):
        """Lays out the sheet, paints it (with `look(ship, p, n, shadow, full)` of the ship's file), and writes the model."""
        chart(self)
        paint_sheet(self)
        write(self, coarse or self.cell * 3)
        say(self.name, 'done')


# ==== laying out the sheet ========================================================================================================
def chart(ship):
    P, F = ship.P, ship.F
    c = P[F]
    fn = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    area = np.linalg.norm(fn, axis=1) / 2
    n = fn / np.maximum(2 * area, 1e-9)[:, None]
    ways = unit(np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (0.7, 0, 0.7), (-0.7, 0, 0.7), (0.7, 0, -0.7), (-0.7, 0, -0.7)], float)).astype(f32)
    lik = n @ ways.T
    g, (a, b) = groups(F, lambda a, b: a < 0)
    # neighbours agree on a way to be seen from, so the pieces come out large
    lab = lik.argmax(1)
    for it in range(14):
        near = np.zeros_like(lik)
        np.add.at(near, a, np.eye(len(ways), dtype=f32)[lab[b]])
        np.add.at(near, b, np.eye(len(ways), dtype=f32)[lab[a]])
        s = lik + near * 0.30
        s[lik < 0.42] -= 5
        lab = s.argmax(1)
    parts = []
    todo = [(lab, np.arange(len(F)))]
    grp, _ = groups(F, lambda x, y: lab[x] == lab[y])
    # small pieces join the neighbour they are most in touch with, where they can be seen from its side
    for it in range(4):
        size = np.bincount(grp, area)
        small = size[grp] < area.sum() * 0.003
        x, y = np.concatenate([a, b]), np.concatenate([b, a])
        ok = small[x] & (grp[x] != grp[y]) & (lik[x, lab[y]] > 0.22) & (size[grp[y]] > size[grp[x]])
        lab = lab.copy()
        lab[x[ok]] = lab[y[ok]]
        grp, _ = groups(F, lambda p, q: lab[p] == lab[q])
    ship.charts = []
    order = np.argsort(grp, kind='stable')
    for idx in np.split(order, np.nonzero(np.diff(grp[order]))[0] + 1):
        w = ways[lab[idx[0]]]
        u = unit(np.cross(V3(0, 0, 1) if abs(w[2]) < 0.8 else V3(0, 1, 0), w))
        v = np.cross(w, u)
        stack = [idx]
        while stack:
            idx = stack.pop()
            vs, G = np.unique(F[idx], return_inverse=True)
            G = G.reshape(-1, 3)
            q = P[vs]
            uv = np.stack([q @ u, q @ v], 1)
            over = overlap(uv, q @ w, G, ship.cell)
            if over is not None and over.any() and not over.all():
                stack += [idx[~over], idx[over]]
                continue
            ship.charts.append(dict(P=q, F=G, uv=uv, kind=-1, texel=1.0))
    count = len(ship.charts)
    for k, p in enumerate(ship.parts):
        ship.charts.append(dict(P=p['P'], F=p['F'], uv=p['uv'].copy(), kind=k, texel=p['texel'], s=p['s'], a=p['a']))
    pack(ship)
    say(ship.name, count, 'charts,', round(ship.dense, 2), 'dots to a unit')


def cover(uv, F, px, w, h):
    """Which face covers each dot of a small picture, and which are covered twice."""
    who = np.full((h, w), -1, np.int32)
    t = uv[F] * px
    twice = []
    for i, (a, b, c) in enumerate(t):
        x0, x1 = int(max(min(a[0], b[0], c[0]), 0)), int(min(max(a[0], b[0], c[0]) + 1, w - 1))
        y0, y1 = int(max(min(a[1], b[1], c[1]), 0)), int(min(max(a[1], b[1], c[1]) + 1, h - 1))
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9 or x1 < x0 or y1 < y0:
            continue
        X, Y = np.arange(x0, x1 + 1) + 0.5 - a[0], (np.arange(y0, y1 + 1) + 0.5 - a[1])[:, None]
        l1 = (X * (c[1] - a[1]) - Y * (c[0] - a[0])) / det
        l2 = (Y * (b[0] - a[0]) - X * (b[1] - a[1])) / det
        m = (l1 >= 0) & (l2 >= 0) & (l1 + l2 <= 1)
        s = who[y0:y1 + 1, x0:x1 + 1]
        hit = m & (s >= 0)
        if hit.any():
            twice.append((i, s[hit]))
        s[m] = i
    return who, twice


def overlap(uv, depth, F, cell):
    """Faces of a chart that lie behind others of it: they need a place of their own."""
    lo = uv.min(0)
    px = 3.0 / cell
    w, h = (np.ptp(uv, 0) * px).astype(int) + 2
    if len(F) < 12:
        return None
    _, twice = cover(uv - lo, F, px, w, h)
    z = depth[F].mean(1)
    out = np.zeros(len(F), bool)
    for i, js in twice:
        for j in np.unique(js):
            if abs(z[i] - z[j]) > cell * 1.2:
                out[i if z[i] < z[j] else j] = True
    if not out.any():
        return None
    for _ in range(2):  # and what is round them, so the cut is not ragged
        near = np.zeros(F.max() + 1, bool)
        near[F[out]] = True
        out |= near[F].sum(1) >= 2
    return out


def pack(ship):
    """Finds the finest scale at which all charts fit, laying them out as they are cut (not as boxes)."""
    N, g = ship.sheet, max(ship.sheet // 256, 1)
    n = N // g
    gap = max(2, round(3 * N / 2048))

    def masks(dense):
        out = []
        for c in ship.charts:
            k = dense * c['texel']
            lo = c['uv'].min(0)
            w, h = np.ceil((np.ptp(c['uv'], 0) * k + 2 * gap) / g).astype(int) + 1
            if w > n or h > n:
                return None
            if c['kind'] >= 0:
                m = np.ones((h, w), bool)
            else:
                f = 3
                who, _ = cover((c['uv'] - lo) * k + gap, c['F'], f / g, w * f, h * f)
                m = who >= 0
                r = math.ceil(gap * f / g) + 1
                q = np.pad(m, r)
                q = np.max([np.roll(q, i, 0) for i in range(-r, r + 1)], 0)
                q = np.max([np.roll(q, i, 1) for i in range(-r, r + 1)], 0)
                m = q[r:-r, r:-r].reshape(h, f, w, f).any((1, 3))
            out.append(m)
        return out

    def lay(ms):
        full = np.zeros((n, n), f32)
        spots = [None] * len(ms)
        size = 2 * n
        for i in sorted(range(len(ms)), key=lambda i: -ms[i].sum()):
            best = None
            spec = np.fft.rfft2(full, (size, size))
            for turn in (0, 1):
                m = np.rot90(ms[i], turn)
                h, w = m.shape
                if h > n or w > n:
                    continue
                hit = np.fft.irfft2(spec * np.conj(np.fft.rfft2(m, (size, size))), (size, size))[:n - h + 1, :n - w + 1]
                free = np.argwhere(hit < 0.5)
                if len(free):
                    y, x = free[np.argmin(free[:, 0] + h + (free[:, 1] + w) * 0.25)]
                    cost = y + h + (x + w) * 0.25
                    if best is None or cost < best[0]:
                        best = (cost, y, x, turn, m)
            if best is None:
                return None
            _, y, x, turn, m = best
            full[y:y + m.shape[0], x:x + m.shape[1]] += m
            spots[i] = (y, x, turn)
        return spots

    def spread(c):
        t = c['uv'][c['F']]
        a, b = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
        return np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2 * c['texel'] ** 2

    total = sum(map(spread, ship.charts))
    top = N / math.sqrt(total)
    for part in np.linspace(0.90, 0.40, 26):
        ms = masks(top * part)
        spots = ms and lay(ms)
        if spots:
            break
    else:
        raise SystemExit('the charts do not fit')
    ship.dense = top * part
    for c, (y, x, turn), m in zip(ship.charts, spots, ms):
        uv = (c['uv'] - c['uv'].min(0)) * ship.dense * c['texel'] + gap
        if turn:  # as np.rot90 turns a picture: right becomes up
            uv = np.stack([uv[:, 1], m.shape[1] * g - uv[:, 0]], 1)
        c['UV'] = (uv + (x * g, y * g)).astype(f32)


def shade(P, UV, F, G):
    """Smooth ways out within each part, and the sheet's own two ways across the surface."""
    a, b, c = P[F[:, 0]].astype(float), P[F[:, 1]].astype(float), P[F[:, 2]].astype(float)
    fn = np.cross(b - a, c - a)
    key = np.concatenate([np.round(P * 50), G[:, None]], 1).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    N = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(N, inv[F[:, k]], fn)
    N = unit(N[inv])
    d1, d2 = b - a, c - a
    u1, u2 = UV[F[:, 1]] - UV[F[:, 0]], UV[F[:, 2]] - UV[F[:, 0]]
    det = u1[:, 0] * u2[:, 1] - u2[:, 0] * u1[:, 1]
    det = np.where(np.abs(det) < 1e-12, np.inf, det)[:, None]
    T, B = np.zeros(P.shape), np.zeros(P.shape)
    w = np.linalg.norm(fn, axis=1)[:, None]
    ft, fb = unit((d1 * u2[:, 1:] - d2 * u1[:, 1:]) / det) * w, unit((d2 * u1[:, :1] - d1 * u2[:, :1]) / det) * w
    for k in range(3):
        np.add.at(T, F[:, k], ft)
        np.add.at(B, F[:, k], fb)
    T = unit(T - N * (T * N).sum(1)[:, None])
    B = B - N * (B * N).sum(1)[:, None]
    B = unit(B - T * (B * T).sum(1)[:, None])
    return N.astype(f32), T.astype(f32), B.astype(f32)


# ==== painting ====================================================================================================================
_ship = _look = None


def _dots(job):
    """Paints some dots of the sheet: where each is, its corner's three ways, and what it is a part of."""
    kind, p, n, t, b, s, a, step = job
    ship, look = _ship, _look
    if kind >= 0:
        fn = ship.parts[kind]['paint']
        f = lambda q, s, a, full: fn(q, s, a, full)
        ds, da = s[1], a[1]
        s0, a0 = s[0], a[0]
        rel, col, gloss, glow = f(p, s0, a0, True)
        ht = f(p + t * step, s0 + ds[0], a0 + da[0], False)
        hb = f(p + b * step, s0 + ds[1], a0 + da[1], False)
        nn, shadow = n, np.ones(len(p), f32)
    else:
        body = ship.body
        for _ in range(2):
            p = p - np.clip(body(p), -ship.cell, ship.cell)[:, None] * n * 0.8
        g = unit(slope(body, p, max(step * 0.7, 0.35)))
        fit = (g * n).sum(1)
        nn = unit(mix(n, g, smooth(fit, 0.05, 0.4)))
        shadow = np.zeros(len(p), f32)
        reach = ship.reach
        for w, d in zip((0.30, 0.26, 0.22, 0.14, 0.08), (0.05, 0.12, 0.28, 0.6, 1.2)):
            d *= reach
            shadow += w * np.clip(1 - body(p + nn * d) / d, 0, 1.4)
        shadow = np.clip(1 - shadow * 1.15, 0, 1)
        t = unit(t - nn * (t * nn).sum(1)[:, None])
        b = unit(b - nn * (b * nn).sum(1)[:, None])
        rel, col, gloss, glow = look(p, nn, shadow, True)
        ht = look(p + t * step, nn, shadow, False)
        hb = look(p + b * step, nn, shadow, False)
    st, sb = np.clip((ht - rel) / step, -1.6, 1.6), np.clip((hb - rel) / step, -1.6, 1.6)
    out = unit(nn - t * st[:, None] - b * sb[:, None])
    return col.astype(f32), out.astype(f32), np.broadcast_to(gloss, rel.shape).astype(f32), glow.astype(f32)


def _begin(path, seats):
    """In a worker: the ship's own file is read again for its shapes and paints; nothing is built."""
    global _ship, _look
    import importlib.util, sys
    sys.path.insert(0, HERE)
    spec = importlib.util.spec_from_file_location('ship_', path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    import coral
    coral._ship = m.sketch(os.environ['CORAL_SHIP'])
    coral._ship.seats = seats
    coral._look = lambda *a: m.look(coral._ship, *a)
    np.seterr(all='ignore')


def _paint(job):
    import coral
    return coral._dots(job)


def paint_sheet(ship):
    N = ship.sheet
    face = np.full((N, N), -1, np.int32)
    lam = np.zeros((N, N, 2), f32)
    P, UV, F, G, S, A, base = [], [], [], [], [], [], 0
    for i, c in enumerate(ship.charts):
        P.append(c['P'])
        UV.append(c['UV'])
        F.append(c['F'] + base)
        G.append(np.full(len(c['P']), 0 if c['kind'] < 0 else i + 1))
        S.append(c.get('s', np.zeros(len(c['P']), f32)))
        A.append(c.get('a', np.zeros(len(c['P']), f32)))
        base += len(c['P'])
    kind = np.concatenate([np.full(len(c['F']), c['kind']) for c in ship.charts])
    P, UV, F, G, S, A = map(np.concatenate, (P, UV, F, G, S, A))
    Nn, Tt, Bb = shade(P, UV, F, G)
    ship.sheetmesh = (P, UV, F, G, Nn, Tt, Bb)
    tri = UV[F]
    for i, (a, b, c) in enumerate(tri):
        lo, hi = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)) - 1, 0).astype(int), np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)) + 1, N - 1).astype(int)
        det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(det) < 1e-9:
            continue
        X, Y = np.arange(lo[0], hi[0] + 1) + 0.5 - a[0], (np.arange(lo[1], hi[1] + 1) + 0.5 - a[1])[:, None]
        l1 = (X * (c[1] - a[1]) - Y * (c[0] - a[0])) / det
        l2 = (Y * (b[0] - a[0]) - X * (b[1] - a[1])) / det
        # a dot whose middle is just outside belongs to it too, unless another face has it
        size = max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b))
        near = 1.0 * size / abs(det)
        m = (l1 >= -near) & (l2 >= -near) & (l1 + l2 <= 1 + near)
        true = (l1 >= 0) & (l2 >= 0) & (l1 + l2 <= 1)
        f = face[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1]
        m = true | (m & (f < 0))
        f[m] = i
        lam[lo[1]:hi[1] + 1, lo[0]:hi[0] + 1][m] = np.stack([np.broadcast_to(l1, m.shape)[m], np.broadcast_to(l2, m.shape)[m]], -1)
    ys, xs = np.nonzero(face >= 0)
    fi, l = face[ys, xs], np.clip(lam[ys, xs], -0.6, 1.6)
    w = np.stack([1 - l.sum(1), l[:, 0], l[:, 1]], 1)
    at = lambda v: np.einsum('ij,ijk->ik', w, v[F[fi]]) if v.ndim > 1 else (w * v[F[fi]]).sum(1)
    p, n, t, b = at(P), unit(at(Nn)), unit(at(Tt)), unit(at(Bb))
    k = kind[fi]
    s, a = np.clip(at(S), 0, 1), at(A)
    order = np.lexsort((fi, k))  # what lies together on the ship is painted together
    jobs, where = [], []
    texel = np.array([1 / (ship.dense * q['texel']) for q in ship.parts] or [1])
    for kk in np.unique(k):
        ids = order[k[order] == kk]
        step = 1 / ship.dense if kk < 0 else float(texel[kk])
        part = ship.parts[kk] if kk >= 0 else None
        for ids in np.array_split(ids, max(1, len(ids) // 60000)):
            if part:  # how s and a change from dot to dot along t and b
                f_ = F[fi[ids]]
                uvd = UV[f_]
                e1, e2 = uvd[:, 1] - uvd[:, 0], uvd[:, 2] - uvd[:, 0]
                det = e1[:, 0] * e2[:, 1] - e2[:, 0] * e1[:, 1]
                det = np.where(np.abs(det) < 1e-9, 1e9, det)
                gx = lambda v: ((v[:, 1] - v[:, 0]) * e2[:, 1] - (v[:, 2] - v[:, 0]) * e1[:, 1]) / det
                gy = lambda v: ((v[:, 2] - v[:, 0]) * e1[:, 0] - (v[:, 1] - v[:, 0]) * e2[:, 0]) / det
                sv, av = S[f_], A[f_]
                sj, aj = (s[ids], (gx(sv), gy(sv))), (a[ids], (gx(av), gy(av)))
            else:
                sj = aj = None
            jobs.append((int(kk), p[ids], n[ids], t[ids], b[ids], sj, aj, step))
            where.append(ids)
    say(ship.name, len(ys), 'dots to paint,', round(100 * len(ys) / N / N), '% of the sheet')
    ship.reach = getattr(ship, 'reach', None) or float(np.linalg.norm(np.array(ship.hi) - np.array(ship.lo))) * 0.09
    os.environ['CORAL_SHIP'] = ship.key
    col, nrm, gl, glow = np.zeros((len(ys), 3), f32), np.zeros((len(ys), 3), f32), np.zeros(len(ys), f32), np.zeros((len(ys), 3), f32)
    with ProcessPoolExecutor(WORKERS, initializer=_begin, initargs=(ship.file, ship.seats)) as pool:
        for ids, (c_, n_, g_, l_) in zip(where, pool.map(_paint, jobs)):
            col[ids], nrm[ids], gl[ids], glow[ids] = c_, n_, g_, l_
    q = np.stack([(nrm * t).sum(1), (nrm * b).sum(1), np.maximum((nrm * n).sum(1), 0.05)], 1)
    q = unit(q)
    say(ship.name, 'painted; colour', col.mean(0).round(3), 'light', float(glow.mean().round(4)))
    colour, normal, light = np.zeros((N, N, 4), f32), np.zeros((N, N, 4), f32), np.zeros((N, N, 3), f32)
    colour[ys, xs, :3], light[ys, xs] = col, glow
    normal[ys, xs] = np.concatenate([q * 0.5 + 0.5, np.clip(gl, 0.02, 1)[:, None]], 1)
    have = face >= 0
    for _ in range(max(3, round(6 * N / 2048))):  # colours run on past a chart's edge, for the smaller pictures of it
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            h2 = np.roll(have, d, ax) & ~have
            for im in (colour, normal, light):
                im[h2] = np.roll(im, d, ax)[h2]
            have |= h2
    normal[~have] = (0.5, 0.5, 1, 0.1)
    colour[~have, :3] = col.mean(0)
    ship.light = light
    save_dds(ship.name, colour)
    save_dds(ship.name + '_B', normal, True)
    save_png(ship.name + '_L', halve(light))


# ==== files =======================================================================================================================
def halve(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


def bc3(a):
    """DXT5 blocks of an RGBA picture (floats from 0 to 1): the two colours along the block's longest spread, refined once."""
    h, w = a.shape[:2]
    b = a.reshape(h // 4, 4, w // 4, 4, 4).swapaxes(1, 2).reshape(-1, 16, 4)
    done = []
    for part in np.array_split(b, max(1, len(b) // 65536)):
        c = part[..., :3] * 255
        m = c.mean(1, keepdims=True)
        d_ = c - m
        ax = np.ptp(c, axis=1) + 1e-3
        cov = np.einsum('nij,nik->njk', d_, d_)
        for _ in range(4):
            ax = np.einsum('njk,nk->nj', cov, ax)
            ax /= np.maximum(np.linalg.norm(ax, axis=1, keepdims=True), 1e-6)
        t = np.einsum('nij,nj->ni', d_, ax)
        e0, e1 = m[:, 0] + ax * t.max(1)[:, None], m[:, 0] + ax * t.min(1)[:, None]

        def pack(e):
            q_ = np.clip(np.rint(e / 255 * np.array([31, 63, 31])), 0, [31, 63, 31]).astype(np.uint32)
            return q_, (q_[:, 0] << 11 | q_[:, 1] << 5 | q_[:, 2])

        def choose(p0, p1):
            u0, u1 = p0 * 255 / np.array([31, 63, 31]), p1 * 255 / np.array([31, 63, 31])
            pal = np.stack([u0, u1, (2 * u0 + u1) / 3, (u0 + 2 * u1) / 3], 1)
            return ((c[:, :, None] - pal[:, None]) ** 2).sum(-1).argmin(-1)

        p0, _ = pack(e0)
        p1, _ = pack(e1)
        ix = choose(p0, p1)
        wt = np.array([1, 0, 2 / 3, 1 / 3])[ix]
        aa, bb, ab = (wt**2).sum(1), ((1 - wt) ** 2).sum(1), (wt * (1 - wt)).sum(1)
        det = aa * bb - ab * ab
        ok = det > 1e-3
        ca, cb = (wt[..., None] * c).sum(1), ((1 - wt)[..., None] * c).sum(1)
        dd = np.where(ok, det, 1)[:, None]
        e0 = np.where(ok[:, None], (ca * bb[:, None] - cb * ab[:, None]) / dd, e0)
        e1 = np.where(ok[:, None], (cb * aa[:, None] - ca * ab[:, None]) / dd, e1)
        p0, c0 = pack(e0)
        p1, c1 = pack(e1)
        sw = c0 < c1
        p0, p1 = np.where(sw[:, None], p1, p0), np.where(sw[:, None], p0, p1)
        c0, c1 = np.where(sw, c1, c0), np.where(sw, c0, c1)
        ix = np.where((c0 == c1)[:, None], 0, choose(p0, p1)).astype(np.uint64)
        colour = c0.astype(np.uint64) | c1.astype(np.uint64) << np.uint64(16) | (ix << (np.arange(16, dtype=np.uint64) * np.uint64(2))).sum(1, dtype=np.uint64) << np.uint64(32)
        al = np.clip(np.rint(part[..., 3] * 255), 0, 255)
        a0, a1 = al.max(1), al.min(1)
        span = np.maximum(a0 - a1, 1)[:, None]
        s = np.rint((a0[:, None] - al) / span * 7).astype(int)  # 0 is the high end, 7 the low
        ai = np.where((a0 == a1)[:, None], 0, np.array([0, 2, 3, 4, 5, 6, 7, 1])[s]).astype(np.uint64)
        alpha = a0.astype(np.uint64) | a1.astype(np.uint64) << np.uint64(8) | (ai << (np.arange(16, dtype=np.uint64) * np.uint64(3))).sum(1, dtype=np.uint64) << np.uint64(16)
        done.append(np.stack([alpha, colour], 1))
    return np.concatenate(done).astype('<u8').tobytes()


def save_dds(name, a, normal=False):
    levels, n_, size = b'', 0, a.shape[0]
    while a.shape[0] >= 4:
        levels += bc3(np.clip(a, 0, 1))
        n_ += 1
        if a.shape[0] == 4:
            break
        a = halve(a)
        if normal:
            v = a[..., :3] * 2 - 1
            a = np.concatenate([v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6) * 0.5 + 0.5, a[..., 3:]], -1)
    head = struct.pack('<4s7I44x', b'DDS ', 124, 0xA1007, size, size, size * size, 0, n_) + struct.pack('<2I4s5I', 32, 4, b'DXT5', 0, 0, 0, 0, 0) + struct.pack('<5I', 0x401008, 0, 0, 0, 0)
    with open(os.path.join(OUT, name + '.DDS'), 'wb') as f:
        f.write(head + levels)
    say(name + '.DDS', size, n_, 'levels', (len(head) + len(levels)) // 1024, 'KB')


def save_png(name, rgb):
    a = np.rint(np.clip(rgb, 0, 1) * 255).astype(np.int16)
    h, w = a.shape[:2]
    up = np.diff(a, axis=0, prepend=np.zeros((1, w, 3), np.int16))
    rows = np.concatenate([np.full((h, 1), 2, np.uint8), (up & 255).astype(np.uint8).reshape(h, -1)], 1)
    part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
    data = b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress(rows.tobytes(), 9)) + part(b'IEND', b'')
    with open(os.path.join(OUT, name + '.PNG'), 'wb') as f:
        f.write(data)
    say(name + '.PNG', w, len(data) // 1024, 'KB')


def chunk(kind, data, box=False):
    return struct.pack('<II', kind, len(data) | (0x80000000 if box else 0)) + data


text = lambda s: s.encode('ascii') + b'\0'
mini = lambda kind, data: struct.pack('<BB', kind, len(data)) + data


def bone_chunk(name, parent, m):
    return chunk(0x202, chunk(0x203, text(name)) + chunk(0x206, struct.pack('<iII12f', parent, 1, 0, *[float(v) for row in m for v in row])), True)


def material(shader, params):
    out_ = chunk(0x10101, text(shader))
    for name, val in params:
        if isinstance(val, str):
            kind, data = 0x10105, text(val)
        elif isinstance(val, tuple):
            kind, data = 0x10106, struct.pack('<4f', *val)
        else:
            kind, data = 0x10103, struct.pack('<f', val)
        out_ += chunk(kind, mini(1, text(name)) + mini(2, data))
    return chunk(0x10100, out_, True)


def meshes_of(name, mat_, f, data, colour=None, lift=0.0, hidden=False, collision=False):
    """As many meshes as it takes to keep each under the format's limit of corners; near faces go together."""
    p, n, t, b, uv = data
    parts, done = [f], []
    while parts:
        q = parts.pop()
        use, idx = np.unique(q, return_inverse=True)
        if len(use) > 65000:
            c = p[q].mean(1)
            ax = int(np.argmax(np.ptp(c, axis=0)))
            half = c[:, ax] < np.median(c[:, ax])
            parts += [q[half], q[~half]]
            continue
        v = np.zeros((len(use), 32), '<f4')
        v[:, 0:3], v[:, 3:6], v[:, 6:8], v[:, 14:17], v[:, 17:20] = p[use] + n[use] * lift, n[use], uv[use], t[use], b[use]
        v[:, 20:24] = 1
        v[:, 28] = 1
        g_ = chunk(0x10001, struct.pack('<II', len(v), len(q)) + b'\0' * 120)
        g_ += chunk(0x10002, text('alD3dVertNU2U3U3' + ('C' if colour else ''))) + chunk(0x10005, v.tobytes()) + chunk(0x10004, idx.reshape(-1, 3).astype('<u2').tobytes())
        info = struct.pack('<I6fIII', 1, *v[:, :3].min(0), *v[:, :3].max(0), 0, int(hidden), int(collision)) + b'\0' * 88
        nm = name if not done else f'{name}_{len(done) + 1}'
        done.append(chunk(0x400, chunk(0x401, text(nm)) + chunk(0x402, info) + mat_ + chunk(0x10000, g_, True), True))
        say('  mesh', nm, len(v), 'corners', len(q), 'triangles')
    return done


def write(ship, coarse):
    """The hull with its small parts, what glows laid over it a second time, and the plain shape that shots and shadows meet."""
    P, UV, F, G, N, T, B = ship.sheetmesh
    hull = np.array([c['kind'] < 0 for c in ship.charts])
    sizes = [len(c['P']) for c in ship.charts]
    starts = np.concatenate([[0], np.cumsum(sizes)])
    fs = np.concatenate([[0], np.cumsum([len(c['F']) for c in ship.charts])])
    nh = int(hull.sum())
    out = [(P[:starts[nh]], UV[:starts[nh]], F[:fs[nh]], N[:starts[nh]], T[:starts[nh]], B[:starts[nh]])]
    base = starts[nh]
    for part, at, m in ship.placed:
        i = nh + part
        s = slice(starts[i], starts[i + 1])
        uv = UV[s]
        if m is None:  # a shape of its own in a part's skin
            shape = at
            src = ship.parts[part]
            q = shape['P']
            # the part's own s and a, looked up along its grid
            w, h = np.ptp(src['uv'], 0)
            corner = lambda s_, a_: uv[np.argmin((src['s'] - s_) ** 2 + (src['a'] - a_) ** 2)]
            o, du, dv = corner(0, 0), corner(0, 1) - corner(0, 0), corner(1, 0) - corner(0, 0)
            u2 = o + shape['a'][:, None] * du + shape['s'][:, None] * dv
            f = shape['F']
        else:
            q, u2, f = ship.parts[part]['P'] @ m.T + at, uv, ship.parts[part]['F']
        n, t, b = shade(q, u2, f, np.zeros(len(q)))
        out.append((q, u2, f + base, n, t, b))
        base += len(q)
    p, uv, f, n, t, b = (np.concatenate([o[k] for o in out]) for k in range(6))
    p = p * ship.scale
    for _, _, m in ship.bones:
        m[:, 3] *= ship.scale
    lo, hi = p.min(0), p.max(0)
    say(ship.name, 'size', (hi - lo).round(), 'from', lo.round(), 'to', hi.round())
    ship.box = lo, hi
    uv = uv / ship.sheet
    data = (p, n, t, b, uv)
    name = ship.name
    skin = material('MeshBumpColorize.fx', [
        ('Emissive', (0.0, 0.0, 0.0, 0.0)), ('Diffuse', (1.0, 1.0, 1.0, 0.0)), ('Specular', (1.0, 1.0, 1.0, 0.0)), ('Shininess', 32.0),
        ('Colorization', (1.0, 1.0, 1.0, 1.0)), ('UVOffset', (0.0, 0.0, 0.0, 0.0)), ('BaseTexture', name + '.DDS'), ('NormalTexture', name + '_B.DDS')])
    lamps = material('MeshAdditive.fx', [('BaseTexture', name + '_L.PNG'), ('UVScrollRate', (0.0, 0.0, 0.0, 0.0)), ('Color', (1.0, 1.0, 1.0, 0.0))])
    # which faces have light on them, in squares of 1/256 of the sheet
    s = max(1, ship.sheet // 256)
    sky = ship.light.max(-1)
    sky = np.maximum.reduceat(np.maximum.reduceat(sky, np.arange(0, ship.sheet, s), 0), np.arange(0, ship.sheet, s), 1)
    c3 = np.concatenate([uv[f], uv[f].mean(1, keepdims=True), (uv[f] + np.roll(uv[f], 1, 1)) / 2], 1)
    at = np.clip((c3 * len(sky)).astype(int), 0, len(sky) - 1)
    lit = f[sky[at[..., 1], at[..., 0]].max(1) > 0.10]
    lift = 0.0012 * float(np.linalg.norm(hi - lo)) * 0.35
    bare, bt = net(ship.body, coarse, np.array(ship.lo) - coarse, np.array(ship.hi) + coarse)
    bare, bt = simplify(bare, bt, getattr(ship, 'plain', 1800))
    bare = bare * ship.scale
    z0 = np.zeros((len(bare), 2))
    bn, _, _ = shade(bare, z0, bt, np.zeros(len(bare)))
    plain = (bare, bn, bn[:, [1, 2, 0]], bn[:, [2, 0, 1]], z0)
    MESH = [(1, m) for m in meshes_of('Hull', skin, f, data)]
    if len(lit):
        MESH += [(3, m) for m in meshes_of('Lights', lamps, lit, data, lift=lift)]
    MESH += [(2, m) for m in meshes_of('Collision', material('MeshCollision.fx', [('Color', (0.0, 0.0, 1.0, 0.5))]), bt, plain, hidden=True, collision=True)]
    # never drawn: that there is one tells the game the hull may shade itself (model.js), as the mod's ships do
    MESH += [(1, m) for m in meshes_of('Shadow', material('MeshShadowVolume.fx', [('DebugColor', (0.0, 1.0, 1.0, 1.0))]), bt, plain)]
    joins = chunk(0x601, mini(1, struct.pack('<I', len(MESH))) + mini(4, struct.pack('<I', 0)))
    for i, (b_, _) in enumerate(MESH):
        joins += chunk(0x602, mini(2, struct.pack('<I', i)) + mini(3, struct.pack('<I', b_)))
    d = chunk(0x200, chunk(0x201, struct.pack('<I', len(ship.bones)) + b'\0' * 124) + b''.join(bone_chunk(*b) for b in ship.bones), True)
    d += b''.join(m for _, m in MESH) + chunk(0x600, joins, True)
    with open(os.path.join(OUT, name + '.ALO'), 'wb') as o:
        o.write(d)
    say(name + '.ALO', len(d) // 1024, 'KB', len(f), 'triangles and', len(lit), 'of light')

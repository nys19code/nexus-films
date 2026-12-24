"""Dessine toutes les icônes de Nexus à partir de source.png (blanc sur noir).   python outils/icone/fabriquer.py
Donne app/public/assets/icone.png, app/public/assets/logo.png (repris pour l'icône Mac) et app/windows/icone.ico. Demande NumPy et FFmpeg."""
import struct, subprocess, sys, zlib
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SIDE = 1254 # côté de source.png

def read():
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(HERE / 'source.png'), '-vf', 'format=gray', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.uint8).reshape(SIDE, SIDE).astype(np.float64) / 255
    return np.clip((a - .5) * 3 + .5, 0, 1) # blanc et noir francs, bords lisses

def area(a, start, step, n):
    """Moyenne exacte de n bandes de largeur « step » : la réduction la plus nette, sans perdre de détail."""
    c = np.concatenate([np.zeros((1, a.shape[1])), np.cumsum(a, 0)])
    e = np.clip(start + step * np.arange(n + 1), 0, a.shape[0]); i = np.minimum(e.astype(int), a.shape[0] - 1); f = (e - i)[:, None]
    return np.diff(c[i] * (1 - f) + c[i + 1] * f, axis=0) / step

def glyph(a, n, share):
    """Le dessin centré dans n × n pixels, « share » étant la part occupée en hauteur."""
    ys, xs = np.where(a > .5); h = ys.max() + 1 - ys.min(); side = h / share
    top, left = (ys.max() + 1 + ys.min() - side) / 2, (xs.max() + 1 + xs.min() - side) / 2
    return area(area(a, top, side / n, n).T, left, side / n, n).T

def tile(a, n, share):
    """Carré noir arrondi avec un fin liseré gris, visible sur une barre sombre."""
    k = max(4, 1024 // n); N = n * k; r = .235 * N; line = max(N / 90, .7 * k)
    y, x = np.mgrid[0:N, 0:N] + .5 - N / 2
    q = np.hypot(np.maximum(abs(x) - N / 2 + r, 0), np.maximum(abs(y) - N / 2 + r, 0)) - r
    small = lambda v: v.reshape(n, k, n, k).mean((1, 3))
    alpha = small(np.clip(.5 - q, 0, 1)); inside = small(np.clip(.5 - q - line, 0, 1))
    g = glyph(a, n, share)[..., None]; edge = ((alpha - inside) / np.maximum(alpha, 1e-6))[..., None]
    rgb = np.maximum(edge * np.array([74, 76, 86]) / 255, g)
    return (np.dstack([rgb, alpha]).clip(0, 1) * 255).round().astype(np.uint8)

def png(a):
    h, w, d = a.shape; kind = {3: 2, 4: 6}[d]
    chunk = lambda k, v: struct.pack('>I', len(v)) + k + v + struct.pack('>I', zlib.crc32(k + v))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, kind, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(b''.join(b'\0' + a[y].tobytes() for y in range(h)), 9)) + chunk(b'IEND', b'')

def dib(a):
    n = len(a); mask = bytes(((n + 31) // 32) * 4 * n)
    return struct.pack('<IiiHHIIiiII', 40, n, n * 2, 1, 32, 0, n * n * 4 + len(mask), 0, 0, 0, 0) + a[::-1, :, [2, 1, 0, 3]].tobytes() + mask

def ico(a):
    sizes = (16, 20, 24, 32, 40, 48, 64, 256); share = lambda n: .84 if n <= 24 else .78 if n <= 48 else .7
    parts = [(png if n == 256 else dib)(tile(a, n, share(n))) for n in sizes]
    out, at = struct.pack('<HHH', 0, 1, len(sizes)), 6 + 16 * len(sizes)
    for n, p in zip(sizes, parts): out += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(p), at); at += len(p)
    return out + b''.join(parts)

if __name__ == '__main__':
    a = read()
    (ROOT / 'app/public/assets/icone.png').write_bytes(png(tile(a, 130, .72)))
    (ROOT / 'app/public/assets/logo.png').write_bytes(png(np.repeat((glyph(a, 640, .7) * 255).round().astype(np.uint8)[..., None], 3, 2)))
    (ROOT / 'app/windows/icone.ico').write_bytes(ico(a))
    print('Icônes refaites')

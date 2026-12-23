"""Fabrique « Nexus pour Mac.zip ».   python outils/installateur/mac/fabriquer.py
Seuls les fichiers de l'application sont pris : jamais le dossier « data ». La clé TMDB y est ajoutée à part."""
import json, os, struct, subprocess, tempfile, time, zipfile, zlib
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / 'Pour mes amis' / 'Nexus pour Mac.zip'
# Version et empreintes publiées sur https://nodejs.org/dist/v26.15.1/SHASUMS256.txt
NODE = {'@VERSION@': 'v26.15.1',
        '@ARM64@': '61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515',
        '@X64@': 'e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32'}

def png(a):
    h, w = a.shape[:2]
    chunk = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
    raw = b''.join(b'\0' + a[y].tobytes() for y in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')

def icon(n):
    """Le N sur un carré noir arrondi, avec la marge habituelle des icônes Mac. Dessiné 4 fois plus grand puis réduit."""
    k = 4; N = n * k; half = N * 412 / 1024; r = N * 185 / 1024
    src = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(ROOT / 'app/public/assets/logo.png'), '-vf', f'format=rgba,scale={int(half*2)}:{int(half*2)}:flags=lanczos', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    m = int(half * 2); s = np.frombuffer(src, np.uint8).reshape(m, m, 4).astype(np.float32) / 255
    light = np.clip(((s[..., :3].mean(2) * s[..., 3]) - .5) * 6 + .5, 0, 1)
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) + .5 - N / 2
    q = np.hypot(np.maximum(abs(x) - half + r, 0), np.maximum(abs(y) - half + r, 0)) - r
    mask = np.clip(.5 - q, 0, 1); edge = np.clip(1.6 * k * n / 256 + q, 0, 1) * mask
    rgb = np.zeros((N, N), np.float32); o = (N - m) // 2; rgb[o:o + m, o:o + m] = light
    rgb = np.maximum(rgb, edge * .22)
    small = lambda v: v.reshape(n, k, n, k).mean((1, 3))
    a = small(mask); c = small(rgb * mask) / np.maximum(a, 1e-4)
    return np.dstack([c, c, c, a]).clip(0, 1).__mul__(255).round().astype(np.uint8)

def icns():
    parts = b''.join(k + struct.pack('>I', len(d) + 8) + d for k, d in ((kind, png(icon(n))) for kind, n in ((b'ic11', 32), (b'ic12', 64), (b'ic07', 128), (b'ic08', 256), (b'ic09', 512))))
    return b'icns' + struct.pack('>I', len(parts) + 8) + parts

def build():
    files = {}
    app = 'Nexus Films.app/Contents/'
    script = (HERE / 'lanceur.sh').read_text('utf-8')
    for k, v in NODE.items():
        assert k in script; script = script.replace(k, v)
    files[app + 'Info.plist'] = (HERE / 'Info.plist').read_bytes()
    files[app + 'PkgInfo'] = b'APPL????'
    files[app + 'MacOS/nexus'] = script.replace('\r\n', '\n').encode()
    files[app + 'Resources/fenetre.js'] = (HERE / 'fenetre.js').read_bytes()
    files[app + 'Resources/icone.icns'] = icns()
    src = [ROOT / 'app/server.js', *(ROOT / 'app/lib').rglob('*'), *(ROOT / 'app/public').rglob('*')]
    for f in src:
        if f.is_file(): files[app + 'Resources/app/' + f.relative_to(ROOT / 'app').as_posix()] = f.read_bytes()
    # Avec un serveur Nexus (« serveur » dans data/config.json), la clé TMDB n'est pas livrée : seule l'adresse du serveur l'est.
    config = json.loads((ROOT / 'data/config.json').read_text('utf-8')); server = config.get('serveur')
    files[app + 'Resources/app/defaut.json'] = json.dumps({'serveur': server} if server else {'tmdbKey': config['tmdbKey']}).encode()
    print(f'Sans clé TMDB, avec le serveur {server}' if server else 'Avec la clé TMDB : à donner seulement à des amis')
    files['Lisez-moi.txt'] = (HERE / 'Lisez-moi.txt').read_bytes()
    now = time.localtime()[:6]
    OUT.parent.mkdir(exist_ok=True)
    tmp = OUT.with_suffix('.tmp')
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        dirs = sorted({p.as_posix() + '/' for f in files for p in Path(f).parents if p.as_posix() != '.'})
        for name in dirs + sorted(files):
            i = zipfile.ZipInfo(name, now); i.create_system = 3  # Unix : garde les droits d'exécution
            if name.endswith('/'): i.external_attr = (0o040755 << 16) | 0x10; z.writestr(i, b''); continue
            i.external_attr = (0o100755 if name.endswith('MacOS/nexus') else 0o100644) << 16
            i.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(i, files[name])
    os.replace(tmp, OUT)
    print(f'{OUT.name} : {len(files)} fichiers, {OUT.stat().st_size / 1048576:.1f} Mo')

if __name__ == '__main__': build()

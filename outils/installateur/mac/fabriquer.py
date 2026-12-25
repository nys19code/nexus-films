"""Fabrique « Nexus pour Mac.zip », et « Mettre à jour Nexus (Mac).zip » pour ceux qui ont déjà Nexus.   python outils/installateur/mac/fabriquer.py
Seuls les fichiers de l'application sont pris : jamais le dossier « data », ni la clé TMDB. Chacun met la sienne au premier lancement."""
import io, json, os, struct, subprocess, tempfile, time, zipfile, zlib
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / 'Pour mes amis' / 'Nexus pour Mac.zip'
UPDATE = OUT.with_name('Mettre à jour Nexus (Mac).zip')
# Version et empreintes publiées sur https://nodejs.org/dist/v26.15.1/SHASUMS256.txt
NODE = {'@VERSION@': 'v26.15.1',
        '@ARM64@': '61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515',
        '@X64@': 'e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32',
        # Empreintes publiées sur https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1 (fichiers .gz)
        '@FFVERSION@': 'b6.1.1',
        '@FFMPEG_ARM64@': '8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa',
        '@FFPROBE_ARM64@': 'd986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be',
        '@FFMPEG_X64@': '929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106',
        '@FFPROBE_X64@': 'd4da574d6e2e197bd259b47d69cf262df9e312af24ad960444f6d806d3d4c186'}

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
    version = json.loads((ROOT / 'app/lib/version.json').read_text('utf-8'))['version']
    info = (HERE / 'Info.plist').read_text('utf-8'); assert info.count('@NEXUS@') == 2; info = info.replace('@NEXUS@', version)
    files[app + 'Info.plist'] = info.encode()
    files[app + 'PkgInfo'] = b'APPL????'
    files[app + 'MacOS/nexus'] = script.replace('\r\n', '\n').encode()
    files[app + 'Resources/fenetre.js'] = (HERE / 'fenetre.js').read_bytes()
    files[app + 'Resources/icone.icns'] = drawn = icns()
    src = [ROOT / 'app/server.js', *(ROOT / 'app/lib').rglob('*'), *(ROOT / 'app/public').rglob('*')]
    for f in src:
        if f.is_file(): files[app + 'Resources/app/' + f.relative_to(ROOT / 'app').as_posix()] = f.read_bytes()
    config = json.loads((ROOT / 'data/config.json').read_text('utf-8'))
    files['Lisez-moi.txt'] = (HERE / 'Lisez-moi.txt').read_bytes()
    # Dernier contrôle : la clé de ce PC ne doit se trouver dans aucun fichier livré.
    if config.get('tmdbKey'):
        for name, data in files.items(): assert config['tmdbKey'].encode() not in data, f'Arrêt : la clé TMDB est dans {name}'
    print('Clé TMDB absente des fichiers livrés : chacun met la sienne')
    OUT.parent.mkdir(exist_ok=True)
    save(OUT, files)
    # La mise à jour : une petite application qui contient la nouvelle version de Nexus et l'échange avec l'ancienne.
    up = 'Mettre à jour Nexus.app/Contents/'
    plist = info
    for a, b in (('Nexus Films<', 'Mettre à jour Nexus<'), ('films.nexus.mac<', 'films.nexus.mac.maj<'), ('>nexus<', '>maj<')):
        assert a in plist; plist = plist.replace(a, b)
    save(UPDATE, {
        up + 'Info.plist': plist.encode(), up + 'PkgInfo': b'APPL????', up + 'Resources/icone.icns': drawn,
        up + 'MacOS/maj': (HERE / 'mise-a-jour.sh').read_text('utf-8').replace('\r\n', '\n').encode(),
        up + 'Resources/nexus.zip': pack({k: v for k, v in files.items() if k.startswith('Nexus Films.app/')}),
        'Lisez-moi.txt': (HERE / 'Lisez-moi-mise-a-jour.txt').read_bytes()})

def pack(files):
    now = time.localtime()[:6]; out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        dirs = sorted({p.as_posix() + '/' for f in files for p in Path(f).parents if p.as_posix() != '.'})
        for name in dirs + sorted(files):
            i = zipfile.ZipInfo(name, now); i.create_system = 3  # Unix : garde les droits d'exécution
            if name.endswith('/'): i.external_attr = (0o040755 << 16) | 0x10; z.writestr(i, b''); continue
            i.external_attr = (0o100755 if '/MacOS/' in name else 0o100644) << 16
            i.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(i, files[name])
    return out.getvalue()

def save(to, files):
    tmp = to.with_suffix('.tmp'); tmp.write_bytes(pack(files)); os.replace(tmp, to)
    print(f'{to.name} : {len(files)} fichiers, {to.stat().st_size / 1048576:.1f} Mo')

if __name__ == '__main__': build()

"""Le son de l'ouverture de Nexus, entièrement calculé ici (aucun son repris) : le clap claque, puis on plonge dans le N.
   python outils/ouverture/son.py    ->  app/public/assets/ouverture.mp3   (il faut NumPy et FFmpeg)
   Les instants CLAP et PLONGEE sont ceux de app/public/js/ouverture.js."""
import os, subprocess
import numpy as np
SR, CLAP, PLONGEE, DUREE = 48000, .585, .985, 3.3
rng = np.random.default_rng(11); N = int(DUREE * SR)
sec, salle = np.zeros((N, 2)), np.zeros((N, 2))
t_ = lambda d: np.arange(int(d * SR)) / SR
note = lambda m: 440 * 2 ** ((m - 69) / 12)

def bande(x, bas, haut):
    f, X = np.fft.rfftfreq(len(x), 1 / SR), np.fft.rfft(x, axis=0)
    g = 1 / np.sqrt(1 + (f / haut) ** 6) * (1 - 1 / np.sqrt(1 + (f / max(bas, 1)) ** 6))
    return np.fft.irfft(X * (g[:, None] if x.ndim == 2 else g), len(x), axis=0)
def bords(x, a=.001, r=.02):
    a, r = int(a * SR) + 1, int(r * SR) + 1; x = x.copy(); s = (-1, 1) if x.ndim == 2 else -1
    x[:a] *= np.linspace(0, 1, a).reshape(s); x[-r:] *= np.linspace(1, 0, r).reshape(s); return x
def pose(x, quand, vol=1., echo=0.):
    if x.ndim == 1: x = np.stack([x, x], 1)
    i = int(quand * SR); n = min(len(x), N - i); sec[i:i + n] += x[:n] * vol; salle[i:i + n] += x[:n] * vol * echo

def bois():                                            # deux lattes qui se touchent
    t = t_(.22); x = sum(a * np.sin(2 * np.pi * f * t + p) * np.exp(-t * k) for f, a, k, p in ((640, .8, 60, 0), (1130, 1, 75, 1), (1890, .7, 95, 2), (3150, .45, 130, 3)))
    return bords(x * .5 + bande(rng.normal(size=len(t)), 1200, 9000) * (np.exp(-t * 330) + .5 * np.exp(-abs(t - .009) * 420)) * .9, .0004)
def grave(f0, f1, d, k):
    t = t_(d); return bords(np.tanh(1.7 * np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t * 26)) / SR) * np.exp(-t * k)), .001, .2)
def souffle(d, f0, f1, forme):
    t = t_(d); k = t / d; n = rng.normal(size=(len(t), 2)); out = np.zeros_like(n)
    for i, f in enumerate(np.geomspace(f0, f1, 12)): out += bande(n, f * .6, f * 1.6) * np.clip(1 - abs(k * 11 - i) / 1.3, 0, 1)[:, None]
    return bords(out * forme(k)[:, None], .004, .02)
def accord(notes, d):
    t = t_(d); out = np.zeros((len(t), 2))
    for m in notes:
        for de, p in ((-.07, .2), (0, .5), (.07, .8)):
            f = note(m + de); s = sum(np.sin(2 * np.pi * f * h * t + rng.random() * 6) / h ** 1.5 * np.exp(-t * (.5 + .5 * h)) for h in range(1, 9)); out += np.stack([s * (1 - p), s * p], 1)
    return bords(out * (np.clip(t / .035, 0, 1) * np.exp(-t * 1.15))[:, None], .002, .4) / len(notes)

pose(souffle(.42, 500, 2600, lambda k: np.sin(np.pi * k) ** 2), .06, .10, .3)                 # le clap s'ouvre
pose(bois(), CLAP - .002, .85, .35); pose(grave(150, 55, .5, 9), CLAP, .6, .15)               # il claque
pose(souffle(PLONGEE - CLAP - .05, 300, 3800, lambda k: k ** 2.4), CLAP + .05, .22, .3)       # l'élan
pose(grave(120, 41, 1.9, 2.3), PLONGEE, .95, .2)                                              # la plongée
pose(accord([38, 50, 57, 62, 66, 69], 2.2), PLONGEE, .62, .7)
pose(souffle(1.05, 700, 9000, lambda k: np.where(k < .55, (k / .55) ** 1.4, ((1 - k) / .45) ** 1.7)), PLONGEE, .26, .5)
for i, m in enumerate((81, 86, 90, 93)):                                                      # des éclats, un par rayon de couleur
    t = t_(1.1); pose(bords(sum(a * np.sin(2 * np.pi * note(m) * r * t) * np.exp(-t * k) for r, a, k in ((1, 1, 5), (2.01, .4, 8), (3.02, .2, 12)))), PLONGEE + .09 * i + .04, .055, .9)

L = int(1.6 * SR); ir = bande(rng.normal(size=(L, 2)) * np.exp(-np.arange(L) / SR * 4.2)[:, None], 220, 6500); ir[:int(.012 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum(0))
F = 2 ** int(np.ceil(np.log2(N + L))); out = sec + .6 * np.fft.irfft(np.fft.rfft(salle, F, axis=0) * np.fft.rfft(ir, F, axis=0), F, axis=0)[:N]
out = np.tanh(bande(out, 30, 17000) * 1.25); out[-int(.9 * SR):] *= (np.linspace(1, 0, int(.9 * SR)) ** 1.6)[:, None]; out *= .7 / abs(out).max()
dest = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'app', 'public', 'assets', 'ouverture.mp3')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '160k', dest], input=(out * 32767).astype('<i2').tobytes(), check=True)
print(os.path.getsize(dest) // 1024, 'Ko ; niveau par dixième de seconde :', ' '.join(f'{20 * np.log10(np.sqrt((out[i:i + SR // 10] ** 2).mean()) + 1e-6):.0f}' for i in range(0, N, SR // 10)))

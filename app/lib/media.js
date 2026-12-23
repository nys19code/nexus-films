// Lecture des fichiers : direct quand Chrome sait lire le format, sinon conversion à la volée avec ffmpeg.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm' };
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'mov_text', 'webvtt', 'text']);
const LANG = { fre: 'Français', fra: 'Français', fr: 'Français', eng: 'Anglais', en: 'Anglais', dut: 'Néerlandais', nld: 'Néerlandais', nl: 'Néerlandais', ger: 'Allemand', deu: 'Allemand', de: 'Allemand', spa: 'Espagnol', es: 'Espagnol', ita: 'Italien', it: 'Italien', jpn: 'Japonais', ja: 'Japonais', kor: 'Coréen', ko: 'Coréen', por: 'Portugais', pt: 'Portugais' };

const helpers = new Set(); // ffmpeg et ffprobe en cours : arrêtés avec Nexus
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const p = execFile(cmd, args, { windowsHide: true, maxBuffer: 64 * 1048576, ...opts }, (e, out) => { helpers.delete(p); if (e) reject(e); else resolve(out); });
  helpers.add(p);
});

export class Media {
  constructor(cacheDir) {
    this.cacheDir = cacheDir;
    this.probes = new Map();
    this.jobs = new Map();
    this.active = new Set();
    this.ready = this.#detect();
  }

  async #detect() {
    this.ffmpeg = await run('ffmpeg', ['-version']).then(() => true, () => false);
    this.nvenc = this.ffmpeg && await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=640x360', '-frames:v', '2', '-c:v', 'h264_nvenc', '-f', 'null', '-']).then(() => true, () => false);
  }

  /** Lance une seule fois un travail identique demandé plusieurs fois. */
  #once(key, fn) {
    if (!this.jobs.has(key)) this.jobs.set(key, fn().finally(() => this.jobs.delete(key)));
    return this.jobs.get(key);
  }

  async probe(fid, file) {
    if (this.probes.has(fid)) return this.probes.get(fid);
    return this.#once('probe' + fid, async () => {
      const j = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
      const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
      if (!v) throw new Error('Ce fichier ne contient pas de vidéo.');
      const name = (s, i, kind) => {
        const l = LANG[s.tags?.language] || (s.tags?.language && s.tags.language !== 'und' ? s.tags.language.toUpperCase() : '');
        const t = s.tags?.title || '';
        return [l || `${kind} ${i + 1}`, t && t.toLowerCase() !== l.toLowerCase() ? t : ''].filter(Boolean).join(' · ');
      };
      const audio = j.streams.filter((s) => s.codec_type === 'audio').map((s, i) => ({ i, codec: s.codec_name, channels: s.channels, lang: s.tags?.language || '', def: !!s.disposition?.default, label: name(s, i, 'Piste') }));
      const subs = j.streams.filter((s) => s.codec_type === 'subtitle').map((s, i) => ({ id: 's' + i, i, codec: s.codec_name, label: name(s, i, 'Sous-titres'), forced: !!s.disposition?.forced }))
        .filter((s) => TEXT_SUBS.has(s.codec));
      const info = {
        duration: Number(j.format.duration) || 0,
        start: Number(j.format.start_time) || 0,
        video: { index: v.index, codec: v.codec_name, pix: v.pix_fmt || '', w: v.width, h: v.height, hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer), interlaced: !['progressive', 'unknown', undefined].includes(v.field_order) },
        audio, subs: [...await this.#sidecars(file), ...subs],
      };
      this.probes.set(fid, info);
      return info;
    });
  }

  async #sidecars(file) {
    const { dir, name } = path.parse(file);
    const list = await fsp.readdir(dir).catch(() => []);
    return list.filter((f) => /\.(srt|vtt)$/i.test(f) && f.toLowerCase().startsWith(name.toLowerCase()))
      .map((f, i) => {
        const tag = path.parse(f).name.slice(name.length).replace(/^[ ._-]+/, '').toLowerCase();
        return { id: 'x' + i, file: path.join(dir, f), label: (LANG[tag] || tag.toUpperCase() || 'Sous-titres') + ' · fichier' };
      });
  }

  /** Choisit la méthode : fichier tel quel, simple changement d'emballage, ou conversion vidéo. */
  plan(info, file, caps, audioIndex) {
    const ext = path.extname(file).toLowerCase();
    const { codec, pix } = info.video;
    const eightBit = /^yuvj?420p$/.test(pix);
    const videoOk = (codec === 'h264' && eightBit) || (codec === 'hevc' && caps.hevc && /420p/.test(pix)) || (codec === 'av1' && caps.av1) || (codec === 'vp9' && caps.vp9);
    const copy = videoOk && !info.video.interlaced;
    const a = info.audio[audioIndex];
    const audioOk = !a || ['aac', 'mp3', 'opus', 'flac'].includes(a.codec) || (a.codec === 'vorbis' && ext === '.webm');
    const direct = !!MIME[ext] && copy && audioOk && audioIndex === 0 && !(codec === 'hevc' && ext === '.webm');
    return { mode: direct ? 'direct' : copy ? 'copy' : 'convert' };
  }

  /** En copie, la vidéo ne peut démarrer que sur une image clé : on renvoie sa position exacte. */
  async startPoint(info, file, t, mode) {
    if (mode !== 'copy' || t <= 0) return Math.max(0, t);
    const out = await run('ffprobe', ['-v', 'error', '-select_streams', String(info.video.index), '-read_intervals', `${(t + info.start).toFixed(3)}%+#1`, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]).catch(() => '');
    const k = parseFloat(out);
    return Number.isFinite(k) && k - info.start <= t + 0.5 ? Math.max(0, k - info.start) : t;
  }

  serveFile(req, res, file) {
    let st;
    try { st = fs.statSync(file); } catch { res.writeHead(404).end(); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = st.size - 1, code = 200;
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
      code = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    }
    headers['Content-Length'] = end - start + 1;
    res.writeHead(code, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const s = fs.createReadStream(file, { start, end });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy());
    s.pipe(res);
  }

  convert(res, info, file, { t, audio, mode }) {
    const args = ['-v', 'error', '-nostdin'];
    if (t > 0) args.push('-ss', (t + (mode === 'copy' ? 0.002 : 0)).toFixed(3));
    args.push('-i', file, '-map', `0:${info.video.index}`);
    if (info.audio.length) args.push('-map', `0:a:${audio}`);
    if (mode === 'copy') {
      args.push('-c:v', 'copy');
      if (info.video.codec === 'hevc') args.push('-tag:v', 'hvc1');
    } else {
      const f = [];
      if (info.video.interlaced) f.push('yadif=deint=interlaced');
      if (info.video.w > 1920) f.push('scale=1920:-2');
      else f.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
      if (info.video.hdr) f.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
      f.push('format=yuv420p');
      args.push('-vf', f.join(','), '-g', '48');
      if (this.nvenc) args.push('-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '21', '-b:v', '0', '-maxrate', '20M', '-bufsize', '40M');
      else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21');
    }
    if (info.audio.length) {
      const a = info.audio[audio];
      if (a?.codec === 'aac' && a.channels <= 2 && mode === 'copy') args.push('-c:a', 'copy');
      else args.push('-c:a', 'aac', '-ac', '2', '-b:a', '224k');
    }
    args.push('-sn', '-dn', '-map_chapters', '-1', '-max_muxing_queue_size', '4096', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1');
    const p = spawn('ffmpeg', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.active.add(p);
    let err = '';
    p.stderr.on('data', (d) => { if (err.length < 2000) err += d; });
    p.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
    p.stdout.once('data', (first) => {
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'Accept-Ranges': 'none' });
      res.write(first);
      p.stdout.pipe(res);
    });
    p.on('close', (code) => {
      this.active.delete(p);
      if (code && !res.destroyed) console.error('ffmpeg :', err.trim().split('\n')[0]);
      if (!res.headersSent && !res.destroyed) res.writeHead(500).end();
    });
    res.on('close', () => p.kill());
  }

  /** Sous-titres sous forme de répliques [{ s, e, t }]. Le premier appel peut lire tout le fichier. */
  async subtitles(fid, info, file, id) {
    const sub = info.subs.find((s) => s.id === id);
    if (!sub) throw new Error('Sous-titres introuvables.');
    if (sub.file) return parseCues(decodeText(await fsp.readFile(sub.file)));
    const cache = path.join(this.cacheDir, 'subs', `${fid}-${id}.json`);
    try { return JSON.parse(await fsp.readFile(cache, 'utf8')); } catch { /* pas encore extrait */ }
    return this.#once(cache, async () => {
      const cues = parseCues(await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', `0:s:${sub.i}`, '-f', 'webvtt', 'pipe:1']));
      await fsp.mkdir(path.dirname(cache), { recursive: true });
      await fsp.writeFile(cache, JSON.stringify(cues));
      return cues;
    });
  }

  async thumb(fid, file) {
    const out = path.join(this.cacheDir, 'vignettes', fid + '.jpg');
    if (fs.existsSync(out)) return out;
    return this.#once(out, async () => {
      const { duration } = await this.probe(fid, file);
      await fsp.mkdir(path.dirname(out), { recursive: true });
      await run('ffmpeg', ['-v', 'error', '-nostdin', '-ss', String(Math.max(0, duration * 0.12)), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', '-y', out], { timeout: 30_000 });
      return out;
    });
  }

  stopAll() { for (const p of [...this.active, ...helpers]) p.kill(); }
}

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

export function parseCues(text) {
  const sec = (s) => s.replace(',', '.').split(':').reduce((a, x) => a * 60 + Number(x), 0);
  const cues = [];
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const m = /((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)[^\n]*\n([\s\S]+)/.exec(block);
    if (!m) continue;
    const t = m[3].replace(/<[^>]+>|\{\\[^}]*\}/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
    if (t) cues.push({ s: sec(m[1]), e: sec(m[2]), t });
  }
  return cues.sort((a, b) => a.s - b.s);
}

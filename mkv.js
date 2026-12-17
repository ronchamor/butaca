/* ============================================================
   Butaca — lector de MKV
   Lee un archivo Matroska (.mkv) por pedazos y lo reempaqueta al vuelo
   como MP4 fragmentado para Media Source Extensions. No recodifica nada:
   el video HEVC/H.264 pasa tal cual y lo decodifica el hardware del Mac.
   También extrae los subtítulos de texto integrados (SRT/ASS).
   ============================================================ */
(function (global) {
  'use strict';

  // ---------- IDs de elementos Matroska ----------
  const ID = {
    EBML: 0x1a45dfa3, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekID: 0x53ab, SeekPosition: 0x53ac,
    Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Duration: 0x4489,
    Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackType: 0x83, CodecID: 0x86, CodecPrivate: 0x63a2,
    DefaultDuration: 0x23e383, Language: 0x22b59c, LanguageBCP47: 0x22b59d, Name: 0x536e, FlagDefault: 0x88, FlagForced: 0x55aa,
    Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba, DisplayWidth: 0x54b0, DisplayHeight: 0x54ba,
    Audio: 0xe1, SamplingFrequency: 0xb5, OutputSamplingFrequency: 0x78b5, Channels: 0x9f, BitDepth: 0x6264,
    ContentEncodings: 0x6d80, ContentEncoding: 0x6240, ContentCompression: 0x5034, ContentCompAlgo: 0x4254, ContentCompSettings: 0x4255,
    Cues: 0x1c53bb6b, CuePoint: 0xbb, CueTime: 0xb3, CueTrackPositions: 0xb7, CueTrack: 0xf7, CueClusterPosition: 0xf1,
    Cluster: 0x1f43b675, Timecode: 0xe7, SimpleBlock: 0xa3, BlockGroup: 0xa0, Block: 0xa1, BlockDuration: 0x9b, ReferenceBlock: 0xfb,
  };

  // ---------- Lectura EBML ----------
  function readId(b, p) {
    const f = b[p];
    if (f === undefined) return null;
    let len = 1, mask = 0x80;
    while (len <= 4 && !(f & mask)) { len++; mask >>= 1; }
    if (len > 4) throw new Error('MKV: ID inválido');
    if (p + len > b.length) return null;
    let v = 0;
    for (let i = 0; i < len; i++) v = v * 256 + b[p + i];
    return { v, len };
  }
  function readVint(b, p) {
    const f = b[p];
    if (f === undefined) return null;
    let len = 1, mask = 0x80;
    while (len <= 8 && !(f & mask)) { len++; mask >>= 1; }
    if (len > 8) throw new Error('MKV: tamaño inválido');
    if (p + len > b.length) return null;
    let v = f & (mask - 1);
    let ones = v === mask - 1;
    for (let i = 1; i < len; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 0xff) ones = false; }
    return { v: ones ? -1 : v, len };
  }
  function header(b, p) {
    const id = readId(b, p);
    if (!id) return null;
    const sz = readVint(b, p + id.len);
    if (!sz) return null;
    return { id: id.v, size: sz.v, start: p, data: p + id.len + sz.len };
  }
  function* children(b, s, e) {
    let p = s;
    while (p < e) {
      const h = header(b, p);
      if (!h) return;
      const end = h.size < 0 ? e : Math.min(e, h.data + h.size);
      yield { ...h, end };
      p = end;
    }
  }
  const uint = (b, s, e) => { let v = 0; for (let i = s; i < e; i++) v = v * 256 + b[i]; return v; };
  const float = (b, s, e) => {
    const dv = new DataView(b.buffer, b.byteOffset + s, e - s);
    return e - s === 4 ? dv.getFloat32(0) : e - s === 8 ? dv.getFloat64(0) : 0;
  };
  const str = (b, s, e) => new TextDecoder().decode(b.subarray(s, e)).replace(/\0+$/, '');

  // ---------- Encabezado del archivo ----------
  function parseInfo(b, s, e) {
    const info = { timecodeScale: 1000000, duration: 0 };
    for (const c of children(b, s, e)) {
      if (c.id === ID.TimecodeScale) info.timecodeScale = uint(b, c.data, c.end);
      else if (c.id === ID.Duration) info.duration = float(b, c.data, c.end);
    }
    return info;
  }
  function parseTracks(b, s, e) {
    const tracks = [];
    for (const te of children(b, s, e)) {
      if (te.id !== ID.TrackEntry) continue;
      const t = { num: 0, type: 0, codec: '', priv: null, lang: 'und', name: '', isDefault: true, forced: false, defaultDuration: 0, video: null, audio: null, strip: null };
      for (const c of children(b, te.data, te.end)) {
        switch (c.id) {
          case ID.TrackNumber: t.num = uint(b, c.data, c.end); break;
          case ID.TrackType: t.type = uint(b, c.data, c.end); break;
          case ID.CodecID: t.codec = str(b, c.data, c.end); break;
          case ID.CodecPrivate: t.priv = b.slice(c.data, c.end); break;
          case ID.Language: if (t.lang === 'und') t.lang = str(b, c.data, c.end); break;
          case ID.LanguageBCP47: t.lang = str(b, c.data, c.end); break;
          case ID.Name: t.name = str(b, c.data, c.end); break;
          case ID.FlagDefault: t.isDefault = !!uint(b, c.data, c.end); break;
          case ID.FlagForced: t.forced = !!uint(b, c.data, c.end); break;
          case ID.DefaultDuration: t.defaultDuration = uint(b, c.data, c.end); break;
          case ID.Video: {
            const v = { w: 0, h: 0, dw: 0, dh: 0 };
            for (const x of children(b, c.data, c.end)) {
              if (x.id === ID.PixelWidth) v.w = uint(b, x.data, x.end);
              else if (x.id === ID.PixelHeight) v.h = uint(b, x.data, x.end);
              else if (x.id === ID.DisplayWidth) v.dw = uint(b, x.data, x.end);
              else if (x.id === ID.DisplayHeight) v.dh = uint(b, x.data, x.end);
            }
            t.video = v;
            break;
          }
          case ID.Audio: {
            const a = { sr: 8000, outSr: 0, ch: 1, bits: 16 };
            for (const x of children(b, c.data, c.end)) {
              if (x.id === ID.SamplingFrequency) a.sr = float(b, x.data, x.end);
              else if (x.id === ID.OutputSamplingFrequency) a.outSr = float(b, x.data, x.end);
              else if (x.id === ID.Channels) a.ch = uint(b, x.data, x.end);
              else if (x.id === ID.BitDepth) a.bits = uint(b, x.data, x.end);
            }
            t.audio = a;
            break;
          }
          case ID.ContentEncodings:
            for (const ce of children(b, c.data, c.end)) {
              if (ce.id !== ID.ContentEncoding) continue;
              for (const cc of children(b, ce.data, ce.end)) {
                if (cc.id !== ID.ContentCompression) continue;
                let algo = 0, settings = null;
                for (const x of children(b, cc.data, cc.end)) {
                  if (x.id === ID.ContentCompAlgo) algo = uint(b, x.data, x.end);
                  else if (x.id === ID.ContentCompSettings) settings = b.slice(x.data, x.end);
                }
                if (algo === 3 && settings) t.strip = settings; // "header stripping"
                else t.compressed = true;
              }
            }
            break;
        }
      }
      tracks.push(t);
    }
    return tracks;
  }
  function parseSeekHead(b, s, e) {
    const out = {};
    for (const sk of children(b, s, e)) {
      if (sk.id !== ID.Seek) continue;
      let id = 0, pos = 0;
      for (const c of children(b, sk.data, sk.end)) {
        if (c.id === ID.SeekID) id = uint(b, c.data, c.end);
        else if (c.id === ID.SeekPosition) pos = uint(b, c.data, c.end);
      }
      if (id) out[id] = pos;
    }
    return out;
  }
  function parseCues(b, s, e, videoTrack) {
    const cues = [];
    for (const cp of children(b, s, e)) {
      if (cp.id !== ID.CuePoint) continue;
      let t = 0;
      const pos = [];
      for (const c of children(b, cp.data, cp.end)) {
        if (c.id === ID.CueTime) t = uint(b, c.data, c.end);
        else if (c.id === ID.CueTrackPositions) {
          let tr = 0, cl = -1;
          for (const x of children(b, c.data, c.end)) {
            if (x.id === ID.CueTrack) tr = uint(b, x.data, x.end);
            else if (x.id === ID.CueClusterPosition) cl = uint(b, x.data, x.end);
          }
          if (cl >= 0) pos.push({ tr, cl });
        }
      }
      const pick = pos.find((x) => x.tr === videoTrack) || pos[0];
      if (pick) cues.push({ t, pos: pick.cl });
    }
    cues.sort((a, b2) => a.t - b2.t);
    return cues.filter((c, i) => i === 0 || c.pos !== cues[i - 1].pos);
  }

  // ---------- Bloques ----------
  function parseBlock(b, s, e, simple) {
    const tn = readVint(b, s);
    let p = s + tn.len;
    const rel = (b[p] << 8 | b[p + 1]) << 16 >> 16; // int16 con signo
    const flags = b[p + 2];
    p += 3;
    const lacing = (flags >> 1) & 3;
    let frames = [];
    if (!lacing) frames = [b.subarray(p, e)];
    else {
      const count = b[p] + 1;
      p++;
      const sizes = [];
      if (lacing === 1) { // Xiph
        for (let i = 0; i < count - 1; i++) {
          let sz = 0, x;
          do { x = b[p++]; sz += x; } while (x === 255);
          sizes.push(sz);
        }
      } else if (lacing === 3) { // EBML
        const first = readVint(b, p);
        p += first.len;
        sizes.push(first.v);
        for (let i = 1; i < count - 1; i++) {
          const d = readVint(b, p);
          p += d.len;
          const bias = Math.pow(2, 7 * d.len - 1) - 1;
          sizes.push(sizes[i - 1] + (d.v - bias));
        }
      } else { // tamaño fijo
        const each = (e - p) / count;
        for (let i = 0; i < count - 1; i++) sizes.push(each);
      }
      const used = sizes.reduce((a, c) => a + c, 0);
      sizes.push(e - p - used);
      for (const sz of sizes) { frames.push(b.subarray(p, p + sz)); p += sz; }
    }
    return { track: tn.v, rel, key: simple ? !!(flags & 0x80) : true, frames };
  }

  function parseCluster(b, s, e) {
    let time = 0;
    const blocks = [];
    for (const c of children(b, s, e)) {
      if (c.id === ID.Timecode) time = uint(b, c.data, c.end);
      else if (c.id === ID.SimpleBlock) blocks.push(parseBlock(b, c.data, c.end, true));
      else if (c.id === ID.BlockGroup) {
        let blk = null, dur = null, ref = false;
        for (const x of children(b, c.data, c.end)) {
          if (x.id === ID.Block) blk = parseBlock(b, x.data, x.end, false);
          else if (x.id === ID.BlockDuration) dur = uint(b, x.data, x.end);
          else if (x.id === ID.ReferenceBlock) ref = true;
        }
        if (blk) { blk.key = !ref; blk.dur = dur; blocks.push(blk); }
      }
    }
    for (const bl of blocks) bl.ts = time + bl.rel;
    return { time, blocks };
  }

  // ---------- Escritura MP4 ----------
  function cat(parts) {
    let len = 0;
    for (const p of parts) len += p.length;
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const u8 = (n) => Uint8Array.of(n & 255);
  const u16 = (n) => Uint8Array.of((n >> 8) & 255, n & 255);
  const u32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const u64 = (n) => cat([u32(Math.floor(n / 4294967296)), u32(n >>> 0)]);
  const zeros = (n) => new Uint8Array(n);
  const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  function box(type, ...parts) {
    const body = cat(parts.flat());
    return cat([u32(body.length + 8), ascii(type), body]);
  }
  const fullBox = (type, version, flags, ...parts) => box(type, u8(version), Uint8Array.of((flags >> 16) & 255, (flags >> 8) & 255, flags & 255), ...parts);
  const MATRIX = cat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

  class BitWriter {
    constructor() { this.bits = []; }
    put(v, n) { for (let i = n - 1; i >= 0; i--) this.bits.push((v >> i) & 1); }
    bytes() {
      const out = new Uint8Array(Math.ceil(this.bits.length / 8));
      this.bits.forEach((bit, i) => { if (bit) out[i >> 3] |= 0x80 >> (i & 7); });
      return out;
    }
  }
  class BitReader {
    constructor(b) { this.b = b; this.p = 0; }
    get(n) { let v = 0; for (let i = 0; i < n; i++) { v = (v << 1) | ((this.b[this.p >> 3] >> (7 - (this.p & 7))) & 1); this.p++; } return v; }
  }
  const hex2 = (n) => n.toString(16).padStart(2, '0');

  // ---------- Códecs ----------
  function hevcCodecString(c) {
    const space = c[1] >> 6, tier = (c[1] >> 5) & 1, profile = c[1] & 31;
    let compat = ((c[2] << 24) | (c[3] << 16) | (c[4] << 8) | c[5]) >>> 0;
    let rev = 0;
    for (let i = 0; i < 32; i++) { rev = (rev << 1) | (compat & 1); compat >>>= 1; }
    rev >>>= 0;
    const cons = [...c.subarray(6, 12)];
    while (cons.length && cons[cons.length - 1] === 0) cons.pop();
    return `${['', 'A', 'B', 'C'][space]}${profile}.${rev.toString(16).toUpperCase()}.${tier ? 'H' : 'L'}${c[12]}${cons.map((x) => '.' + x.toString(16).toUpperCase()).join('')}`;
  }
  function hevcDetail(c) {
    if (!c || c.length < 23) return 'HEVC';
    const profile = c[1] & 31;
    const chroma = c[16] & 3, depth = (c[17] & 7) + 8;
    const pname = { 1: 'Main', 2: 'Main 10', 3: 'Main Still', 4: 'Range Extensions' }[profile] || `perfil ${profile}`;
    return `HEVC ${pname}, ${depth} bits, ${['4:0:0', '4:2:0', '4:2:2', '4:4:4'][chroma]}`;
  }
  function av1CodecString(c) {
    const profile = c[1] >> 5, level = c[1] & 31, tier = c[2] >> 7, high = (c[2] >> 6) & 1, twelve = (c[2] >> 5) & 1;
    const depth = high ? (twelve ? 12 : 10) : 8;
    return `av01.${profile}.${String(level).padStart(2, '0')}${tier ? 'H' : 'M'}.${String(depth).padStart(2, '0')}`;
  }
  const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  function aacConfig(t) {
    if (t.priv && t.priv.length >= 2) return t.priv;
    const aot = /SBR/i.test(t.codec) ? 5 : /MAIN/i.test(t.codec) ? 1 : 2;
    let idx = AAC_RATES.indexOf(Math.round(t.audio.sr));
    if (idx < 0) idx = 4;
    const w = new BitWriter();
    w.put(aot, 5); w.put(idx, 4); w.put(t.audio.ch, 4); w.put(0, 3);
    return w.bytes();
  }
  function esds(objectType, dsi) {
    const desc = (tag, body) => cat([u8(tag), u8(body.length), body]);
    const dcd = desc(4, cat([u8(objectType), u8(0x15), zeros(3), u32(0), u32(0), dsi ? desc(5, dsi) : new Uint8Array(0)]));
    return fullBox('esds', 0, 0, desc(3, cat([u16(0), u8(0), dcd, desc(6, u8(2))])));
  }
  function dOps(head, ch) {
    // OpusHead (little endian) → dOps (big endian)
    const dv = new DataView(head.buffer, head.byteOffset, head.length);
    const family = head[18] || 0;
    const parts = [u8(0), u8(head[9] || ch), u16(dv.getUint16(10, true)), u32(dv.getUint32(12, true)), u16(dv.getInt16(16, true) & 0xffff), u8(family)];
    if (family) parts.push(head.subarray(19, 21 + (head[9] || ch)));
    return box('dOps', ...parts);
  }
  function dac3(frame) {
    const r = new BitReader(frame);
    r.get(32); // sync + crc
    const fscod = r.get(2), frmsizecod = r.get(6);
    const bsid = r.get(5), bsmod = r.get(3), acmod = r.get(3);
    if ((acmod & 1) && acmod !== 1) r.get(2);
    if (acmod & 4) r.get(2);
    if (acmod === 2) r.get(2);
    const lfeon = r.get(1);
    const w = new BitWriter();
    w.put(fscod, 2); w.put(bsid, 5); w.put(bsmod, 3); w.put(acmod, 3); w.put(lfeon, 1); w.put(frmsizecod >> 1, 5); w.put(0, 5);
    return box('dac3', w.bytes());
  }
  function dec3(frame) {
    const r = new BitReader(frame);
    r.get(16);
    r.get(2); r.get(3);
    const frmsiz = r.get(11), fscod = r.get(2);
    let blocks = 6, sr;
    if (fscod === 3) { const f2 = r.get(2); sr = [24000, 22050, 16000][f2] || 24000; }
    else { blocks = [1, 2, 3, 6][r.get(2)]; sr = [48000, 44100, 32000][fscod]; }
    const acmod = r.get(3), lfeon = r.get(1), bsid = r.get(5);
    const rate = Math.round(((frmsiz + 1) * 2 * 8 * (sr / (256 * blocks))) / 1000);
    const w = new BitWriter();
    w.put(rate, 13); w.put(0, 3);
    w.put(fscod === 3 ? 0 : fscod, 2); w.put(bsid, 5); w.put(0, 1); w.put(0, 1); w.put(0, 3); w.put(acmod, 3); w.put(lfeon, 1); w.put(0, 3); w.put(0, 4); w.put(0, 1);
    return box('dec3', w.bytes());
  }

  // Devuelve {kind, codec (para MSE), mime, entry (caja de descripción), timescale} o {unsupported}
  function mp4Config(t, firstAudioFrame) {
    if (t.compressed) return { unsupported: 'compresión zlib' };
    if (t.type === 1) {
      const v = t.video || { w: 0, h: 0 };
      const visual = (type, child) => {
        const extra = [child];
        if (v.dw && v.dh && v.w && v.h && v.dw * v.h !== v.dh * v.w) extra.push(box('pasp', u32(v.dw * v.h), u32(v.dh * v.w)));
        return box(type, zeros(6), u16(1), zeros(16), u16(v.w), u16(v.h), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), ...extra);
      };
      if (t.codec === 'V_MPEGH/ISO/HEVC' && t.priv) {
        const hasArrays = t.priv.length > 22 && t.priv[22] > 0;
        const fourcc = hasArrays ? 'hvc1' : 'hev1';
        return { kind: 'video', name: 'HEVC', codec: `${fourcc}.${hevcCodecString(t.priv)}`, entry: visual(fourcc, box('hvcC', t.priv)), timescale: 0 };
      }
      if (t.codec === 'V_MPEG4/ISO/AVC' && t.priv) {
        return { kind: 'video', name: 'H.264', codec: `avc1.${hex2(t.priv[1])}${hex2(t.priv[2])}${hex2(t.priv[3])}`, entry: visual('avc1', box('avcC', t.priv)), timescale: 0 };
      }
      if (t.codec === 'V_AV1' && t.priv) {
        return { kind: 'video', name: 'AV1', codec: av1CodecString(t.priv), entry: visual('av01', box('av1C', t.priv)), timescale: 0 };
      }
      return { unsupported: t.codec.replace(/^V_/, '') };
    }
    if (t.type === 2) {
      const a = t.audio || { sr: 48000, ch: 2 };
      const sr = Math.round(a.outSr || a.sr);
      const audio = (type, ...child) => box(type, zeros(6), u16(1), zeros(8), u16(a.ch), u16(16), u16(0), u16(0), u32((sr > 65535 ? 0 : sr) * 65536), ...child);
      if (t.codec.startsWith('A_AAC')) {
        const asc = aacConfig(t);
        let aot = asc[0] >> 3;
        if (aot === 31) aot = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5));
        return { kind: 'audio', name: 'AAC', codec: `mp4a.40.${aot}`, entry: audio('mp4a', esds(0x40, asc)), timescale: sr };
      }
      if (t.codec === 'A_OPUS' && t.priv) return { kind: 'audio', name: 'Opus', codec: 'opus', entry: audio('Opus', dOps(t.priv, a.ch)), timescale: 48000 };
      if (t.codec === 'A_FLAC' && t.priv) return { kind: 'audio', name: 'FLAC', codec: 'flac', entry: audio('fLaC', fullBox('dfLa', 0, 0, t.priv.subarray(4))), timescale: sr };
      if (t.codec === 'A_MPEG/L3') return { kind: 'audio', name: 'MP3', codec: 'mp4a.6B', entry: audio('mp4a', esds(0x6b, null)), timescale: sr };
      if (t.codec === 'A_AC3') {
        if (!firstAudioFrame) return { needsFrame: true, name: 'AC3' };
        return { kind: 'audio', name: 'AC3', codec: 'ac-3', entry: audio('ac-3', dac3(firstAudioFrame)), timescale: sr };
      }
      if (t.codec === 'A_EAC3') {
        if (!firstAudioFrame) return { needsFrame: true, name: 'E-AC3' };
        return { kind: 'audio', name: 'E-AC3', codec: 'ec-3', entry: audio('ec-3', dec3(firstAudioFrame)), timescale: sr };
      }
      return { unsupported: t.codec.replace(/^A_/, '') };
    }
    return { unsupported: t.codec };
  }

  function initSegment(cfg, timescale, durationTs, w, h) {
    const isVideo = cfg.kind === 'video';
    const trak = box('trak',
      fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durationTs), zeros(8), u16(0), u16(0), u16(isVideo ? 0 : 0x100), u16(0), MATRIX, u32((w || 0) * 65536), u32((h || 0) * 65536)),
      box('mdia',
        fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(durationTs), u16(0x55c4), u16(0)),
        fullBox('hdlr', 0, 0, u32(0), ascii(isVideo ? 'vide' : 'soun'), zeros(12), ascii('Butaca\0')),
        box('minf',
          isVideo ? fullBox('vmhd', 0, 1, zeros(8)) : fullBox('smhd', 0, 0, zeros(4)),
          box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
          box('stbl',
            fullBox('stsd', 0, 0, u32(1), cfg.entry),
            fullBox('stts', 0, 0, u32(0)), fullBox('stsc', 0, 0, u32(0)),
            fullBox('stsz', 0, 0, u32(0), u32(0)), fullBox('stco', 0, 0, u32(0))))));
    const moov = box('moov',
      fullBox('mvhd', 0, 0, u32(0), u32(0), u32(timescale), u32(durationTs), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2)),
      trak,
      box('mvex', fullBox('trex', 0, 0, u32(1), u32(1), u32(0), u32(0), u32(0))));
    return cat([box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso6mp41')), moov]);
  }

  function fragment(seq, samples) {
    // samples: [{dts, dur, cto, key, data}]
    const n = samples.length;
    const trunBody = [u32(n), u32(0)]; // data_offset se corrige abajo
    for (const s of samples) {
      trunBody.push(u32(s.dur), u32(s.data.length), u32(s.key ? 0x02000000 : 0x01010000), u32(s.cto | 0));
    }
    const build = () => box('moof',
      fullBox('mfhd', 0, 0, u32(seq)),
      box('traf',
        fullBox('tfhd', 0, 0x020000, u32(1)),
        fullBox('tfdt', 1, 0, u64(Math.max(0, samples[0].dts))),
        fullBox('trun', 1, 0x000f01, ...trunBody)));
    let moof = build();
    trunBody[1] = u32(moof.length + 8);
    moof = build();
    const mdat = box('mdat', ...samples.map((s) => s.data));
    return cat([moof, mdat]);
  }

  // ---------- Subtítulos integrados ----------
  function subText(codec, data) {
    let t = new TextDecoder().decode(data);
    if (codec === 'S_TEXT/ASS' || codec === 'S_TEXT/SSA' || codec === 'S_ASS' || codec === 'S_SSA') {
      const parts = t.split(',');
      t = parts.slice(8).join(',');
      t = t.replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\h/g, ' ');
    }
    return t.trim();
  }
  function insertCue(arr, cue) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].start <= cue.start) lo = mid + 1; else hi = mid; }
    const prev = arr[lo - 1];
    if (prev && Math.abs(prev.start - cue.start) < 0.001 && prev.text === cue.text) return;
    arr.splice(lo, 0, cue);
  }

  // ---------- De bloques Matroska a fragmentos MP4 ----------
  class Remuxer {
    constructor(info, vTrack, aTrack, vCfg, aCfg, subTracks) {
      this.unitSec = info.timecodeScale / 1e9; // segundos por unidad de tiempo del archivo
      this.v = vTrack; this.a = aTrack; this.vCfg = vCfg; this.aCfg = aCfg;
      this.vScale = Math.round(1 / this.unitSec); // normalmente 1000 (ms)
      this.aScale = aCfg ? aCfg.timescale : 0;
      this.subs = {};
      for (const s of subTracks) this.subs[s.num] = { codec: s.codec, cues: [] };
      this.seq = 1;
      this.reset();
    }
    reset() { this.pendV = null; this.pendA = null; this.lastVDur = 0; this.lastADur = 0; this.lastVDts = -Infinity; }
    withStrip(track, f) { return track.strip ? cat([track.strip, f]) : f; }

    cluster(cl) {
      const vSamples = [], aBlocks = [];
      const vBlocks = [];
      for (const bl of cl.blocks) {
        if (this.v && bl.track === this.v.num) vBlocks.push(bl);
        else if (this.a && bl.track === this.a.num) aBlocks.push(bl);
        else if (this.subs[bl.track]) {
          const s = this.subs[bl.track];
          const start = bl.ts * this.unitSec;
          const end = start + (bl.dur != null ? bl.dur * this.unitSec : 4);
          const text = subText(s.codec, bl.frames[0]);
          if (text) insertCue(s.cues, { start, end, text });
        }
      }
      // Video: DTS = PTS ordenados (los bloques vienen en orden de decodificación)
      if (vBlocks.length) {
        const sorted = vBlocks.map((b) => b.ts).sort((x, y) => x - y);
        vBlocks.forEach((b, i) => {
          let dts = sorted[i];
          if (dts <= this.lastVDts) dts = this.lastVDts + 1;
          this.lastVDts = dts;
          vSamples.push({ dts, cto: b.ts - dts, key: b.key, data: cat(b.frames.map((f) => this.withStrip(this.v, f))) });
        });
      }
      const out = {};
      if (vSamples.length) out.video = this.finish('V', vSamples, this.v.defaultDuration ? Math.round(this.v.defaultDuration / 1e9 * this.vScale) : 0);
      if (aBlocks.length && this.aCfg) {
        const toA = (ts) => Math.round(ts * this.unitSec * this.aScale);
        const aSamples = [];
        aBlocks.forEach((b, i) => {
          const t0 = toA(b.ts);
          const n = b.frames.length;
          const next = aBlocks[i + 1] ? toA(aBlocks[i + 1].ts) : null;
          b.frames.forEach((f, k) => {
            aSamples.push({ dts: t0, _k: k, _n: n, _next: next, cto: 0, key: true, data: this.withStrip(this.a, f) });
          });
        });
        // reparte el tiempo entre los cuadros de un mismo bloque con "lacing"
        for (let i = 0; i < aSamples.length; i++) {
          const s = aSamples[i];
          if (s._n > 1) {
            const span = (s._next != null ? s._next : s.dts + (this.lastADur || 1024) * s._n) - s.dts;
            s.dts = s.dts + Math.round((span * s._k) / s._n);
          }
        }
        out.audio = this.finish('A', aSamples, this.a.defaultDuration ? Math.round(this.a.defaultDuration / 1e9 * this.aScale) : 0);
      }
      return out;
    }

    // Calcula duraciones (cada muestra dura hasta la siguiente). La última queda pendiente
    // hasta que llegue el próximo cluster.
    finish(kind, samples, defDur) {
      const pendKey = 'pend' + kind, lastKey = 'last' + kind + 'Dur';
      const all = this[pendKey] ? [this[pendKey], ...samples] : samples;
      for (let i = 0; i < all.length - 1; i++) {
        const d = all[i + 1].dts - all[i].dts;
        all[i].dur = d > 0 ? d : (this[lastKey] || defDur || 1);
        if (d > 0) this[lastKey] = d;
      }
      this[pendKey] = all.pop();
      if (!all.length) return null;
      return fragment(this.seq++, all);
    }
    flush() {
      const out = {};
      if (this.pendV) { this.pendV.dur = this.lastVDur || 40; out.video = fragment(this.seq++, [this.pendV]); this.pendV = null; }
      if (this.pendA) { this.pendA.dur = this.lastADur || 1024; out.audio = fragment(this.seq++, [this.pendA]); this.pendA = null; }
      return out;
    }
  }

  // ============================================================
  //  Reproductor MSE
  // ============================================================
  const MOBILE = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
  const CHUNK = (MOBILE ? 2 : 4) * 1024 * 1024;
  const AHEAD = MOBILE ? 45 : 90;   // segundos a precargar
  const BEHIND = MOBILE ? 20 : 45;  // segundos a conservar detrás

  class MkvSource {
    constructor(video, url, size, opts = {}) {
      this.video = video; this.url = url; this.size = size; this.opts = opts;
      this.gen = 0; this.ctrl = null; this.destroyed = false;
      this.head = null;
      this.onSeeking = () => this.handleSeek();
      this.onTime = () => { this.wake(); this.checkHold(); };
      this.onWaitingEv = () => this.onWaiting();
      this.stats = { bytes: 0, t0: Date.now(), holds: [] };
    }

    async get(s, e) {
      e = Math.min(e, this.size - 1);
      if (this.head && e < this.head.length) return this.head.subarray(s, e + 1);
      const ctrl = this.ctrl;
      const r = await fetch(this.url, { headers: { Range: `bytes=${s}-${e}` }, signal: ctrl?.signal });
      if (!r.ok) throw new Error(`No se pudo leer el archivo (${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    }
    async elemAt(p) {
      const b = await this.get(p, p + 31);
      const h = header(b, 0);
      if (!h) throw new Error('MKV dañado');
      return { id: h.id, size: h.size, data: p + h.data, start: p };
    }

    // Lee el encabezado: pistas, duración y el índice para adelantar.
    async probe() {
      this.ctrl = new AbortController();
      this.head = await this.get(0, Math.min(this.size, 512 * 1024) - 1);
      const eb = header(this.head, 0);
      if (!eb || eb.id !== ID.EBML) throw Object.assign(new Error('No es un archivo MKV'), { code: 'not-mkv' });
      const seg = header(this.head, eb.data + eb.size);
      if (!seg || seg.id !== ID.Segment) throw new Error('MKV sin segmento');
      this.segData = seg.data;
      this.segEnd = seg.size < 0 ? this.size : Math.min(this.size, seg.data + seg.size);
      let p = seg.data, seek = {};
      while (p < this.segEnd) {
        const h = await this.elemAt(p);
        if (h.size < 0) break;
        if (h.id === ID.Cluster) { this.firstCluster = p; break; }
        if ([ID.Info, ID.Tracks, ID.SeekHead, ID.Cues].includes(h.id)) {
          const body = await this.get(h.data, h.data + h.size - 1);
          if (h.id === ID.Info) this.info = parseInfo(body, 0, body.length);
          else if (h.id === ID.Tracks) this.tracks = parseTracks(body, 0, body.length);
          else if (h.id === ID.SeekHead) seek = { ...seek, ...parseSeekHead(body, 0, body.length) };
          else this.cuesRaw = body;
        }
        p = h.data + h.size;
      }
      if (!this.info || !this.tracks) throw new Error('MKV sin información de pistas');
      if (!this.firstCluster) throw new Error('MKV sin video');
      this.vTrack = this.tracks.find((t) => t.type === 1);
      if (!this.cuesRaw && seek[ID.Cues]) {
        try {
          const h = await this.elemAt(this.segData + seek[ID.Cues]);
          if (h.id === ID.Cues && h.size > 0 && h.size < 16 * 1024 * 1024) this.cuesRaw = await this.get(h.data, h.data + h.size - 1);
        } catch { /* sin índice: se adelanta estimando */ }
      }
      this.cues = this.cuesRaw ? parseCues(this.cuesRaw, 0, this.cuesRaw.length, this.vTrack?.num) : [];
      this.unitSec = this.info.timecodeScale / 1e9;
      this.durationSec = this.info.duration * this.unitSec || (this.cues.length ? this.cues[this.cues.length - 1].t * this.unitSec + 10 : 0);

      this.audioTracks = this.tracks.filter((t) => t.type === 2).map((t) => ({ num: t.num, lang: t.lang, name: t.name, codec: t.codec.replace(/^A_/, ''), isDefault: t.isDefault }));
      this.subTracks = this.tracks.filter((t) => t.type === 17 && /^S_(TEXT\/(UTF8|ASS|SSA)|ASS|SSA)$/.test(t.codec))
        .map((t) => ({ num: t.num, lang: t.lang, name: t.name, codec: t.codec, forced: t.forced, isDefault: t.isDefault }));
      return this;
    }

    async firstFrameOf(trackNum) {
      const b = await this.get(this.firstCluster, this.firstCluster + 3 * 1024 * 1024);
      const h = header(b, 0);
      const end = Math.min(b.length, h.size < 0 ? b.length : h.data + h.size);
      try {
        const cl = parseCluster(b, h.data, end);
        const bl = cl.blocks.find((x) => x.track === trackNum);
        return bl ? bl.frames[0] : null;
      } catch { return null; }
    }

    // Abre el MediaSource. opts.audio = número de pista preferida, opts.lang = idioma preferido
    async open(opts = {}) {
      if (!this.tracks) await this.probe();
      const MS = global.ManagedMediaSource || global.MediaSource;
      if (!MS) throw Object.assign(new Error('Este navegador no soporta Media Source'), { code: 'no-mse' });
      const vt = this.vTrack;
      if (!vt) throw Object.assign(new Error('El archivo no tiene video'), { code: 'no-video' });
      if (/^V_VP[89]$/.test(vt.codec)) throw Object.assign(new Error('VP8/VP9: reproducción directa'), { code: 'native' });
      const vCfg = mp4Config(vt);
      if (vCfg.unsupported) throw Object.assign(new Error(`Códec de video no soportado: ${vCfg.unsupported}`), { code: 'video-codec', codec: vCfg.unsupported });
      vCfg.mime = `video/mp4; codecs="${vCfg.codec}"`;
      this.videoDetail = vCfg.name === 'HEVC' ? hevcDetail(vt.priv) + ` (${vCfg.codec})` : `${vCfg.name} (${vCfg.codec})`;
      if (!MS.isTypeSupported(vCfg.mime)) {
        // Algunos navegadores rechazan la descripción exacta pero sí decodifican el video:
        // probamos descripciones más genéricas del mismo códec.
        const alts = vCfg.name === 'HEVC'
          ? [vCfg.codec.replace(/^hev1/, 'hvc1'), vCfg.codec.replace(/^hvc1/, 'hev1'), 'hvc1.2.4.L153.B0', 'hvc1.1.6.L153.B0', 'hvc1.2.4.L120.B0', 'hvc1.1.6.L93.B0', 'hev1.2.4.L153.B0', 'hev1.1.6.L93.B0']
          : [];
        const ok = alts.map((c) => `video/mp4; codecs="${c}"`).find((m) => MS.isTypeSupported(m));
        if (ok) vCfg.mime = ok;
        else vCfg.tryAnyway = true;
      }

      // Elegir audio: el pedido, el del idioma preferido, el predeterminado, o cualquiera compatible
      const audios = this.tracks.filter((t) => t.type === 2);
      const order = [
        ...audios.filter((t) => t.num === opts.audio),
        ...audios.filter((t) => (opts.langs || []).some((l) => t.lang.toLowerCase().startsWith(l))),
        ...audios.filter((t) => t.isDefault), ...audios,
      ];
      let aTrack = null, aCfg = null;
      this.audioProblems = [];
      for (const t of [...new Set(order)]) {
        let cfg = mp4Config(t);
        if (cfg.needsFrame) cfg = mp4Config(t, await this.firstFrameOf(t.num));
        if (cfg.needsFrame || cfg.unsupported) { this.audioProblems.push(cfg.unsupported || cfg.name); continue; }
        cfg.mime = `audio/mp4; codecs="${cfg.codec}"`;
        if (!MS.isTypeSupported(cfg.mime)) { this.audioProblems.push(cfg.name); continue; }
        aTrack = t; aCfg = cfg;
        break;
      }
      this.aTrack = aTrack;
      this.audioCodecName = aCfg?.name || null;
      this.videoCodecName = vCfg.name;
      this.audioTracks.forEach((a) => { a.active = a.num === aTrack?.num; });

      this.remux = new Remuxer(this.info, vt, aTrack, vCfg, aCfg, this.subTracks);
      this.subCues = {};
      for (const s of this.subTracks) this.subCues[s.num] = this.remux.subs[s.num].cues;

      const ms = new MS();
      this.ms = ms;
      this.objUrl = URL.createObjectURL(ms);
      if (global.ManagedMediaSource && ms instanceof global.ManagedMediaSource) this.video.disableRemotePlayback = true;
      this.video.src = this.objUrl;
      await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
      // En iPhone (ManagedMediaSource) el sistema avisa cuándo quiere más datos
      ms.addEventListener('startstreaming', () => this.wake());
      if (this.durationSec) ms.duration = this.durationSec;

      const durV = Math.round(this.durationSec * this.remux.vScale);
      try {
        this.sbV = ms.addSourceBuffer(vCfg.mime);
      } catch (e) {
        throw Object.assign(new Error(`Tu navegador no puede decodificar este video: ${this.videoDetail}`), { code: 'video-codec', codec: this.videoDetail });
      }
      this.sbA = aCfg ? ms.addSourceBuffer(aCfg.mime) : null;
      await this.append(this.sbV, initSegment(vCfg, this.remux.vScale, durV, vt.video?.w, vt.video?.h));
      if (this.sbA) await this.append(this.sbA, initSegment(aCfg, aCfg.timescale, Math.round(this.durationSec * aCfg.timescale)));

      this.video.addEventListener('seeking', this.onSeeking);
      this.video.addEventListener('timeupdate', this.onTime);
      this.video.addEventListener('waiting', this.onWaitingEv);
      // Dejamos que el reproductor fije el minuto de "continuar" antes de empezar a cargar
      await new Promise((r) => setTimeout(r, 0));
      this.started = true;
      this.start(this.video.currentTime || 0);
      return this;
    }

    append(sb, data) {
      return new Promise((resolve, reject) => {
        const go = () => {
          const done = () => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', fail); resolve(); };
          const fail = () => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', fail); reject(new Error('Error al agregar video')); };
          sb.addEventListener('updateend', done);
          sb.addEventListener('error', fail);
          try { sb.appendBuffer(data); }
          catch (e) {
            sb.removeEventListener('updateend', done); sb.removeEventListener('error', fail);
            if (e.name === 'QuotaExceededError') {
              this.trim(true).then(() => setTimeout(() => this.append(sb, data).then(resolve, reject), 500), reject);
            } else reject(e);
          }
        };
        if (sb.updating) sb.addEventListener('updateend', go, { once: true }); else go();
      });
    }
    removeRange(sb, a, b) {
      return new Promise((resolve) => {
        if (!sb || b <= a) return resolve();
        const run = () => {
          try { sb.addEventListener('updateend', () => resolve(), { once: true }); sb.remove(a, b); } catch { resolve(); }
        };
        if (sb.updating) sb.addEventListener('updateend', run, { once: true }); else run();
      });
    }
    async trim(force) {
      const t = this.video.currentTime;
      for (const sb of [this.sbV, this.sbA]) {
        if (!sb || !sb.buffered.length) continue;
        const start = sb.buffered.start(0);
        const cut = t - (force ? 10 : BEHIND);
        if (cut - start > (force ? 1 : 20)) await this.removeRange(sb, 0, cut);
      }
    }

    bufferedAhead() {
      const t = this.video.currentTime;
      let ahead = Infinity;
      for (const sb of [this.sbV, this.sbA]) {
        if (!sb) continue;
        let a = 0;
        try {
          for (let i = 0; i < sb.buffered.length; i++) {
            if (sb.buffered.start(i) <= t + 0.3 && sb.buffered.end(i) > t) a = sb.buffered.end(i) - t;
          }
        } catch { a = 0; }
        ahead = Math.min(ahead, a);
      }
      return ahead === Infinity ? 0 : ahead;
    }
    isBuffered(t) {
      for (const sb of [this.sbV, this.sbA]) {
        if (!sb) continue;
        let ok = false;
        for (let i = 0; i < sb.buffered.length; i++) if (sb.buffered.start(i) <= t + 0.1 && sb.buffered.end(i) > t + 0.5) ok = true;
        if (!ok) return false;
      }
      return true;
    }

    wake() { if (this._wake) { const w = this._wake; this._wake = null; w(); } }
    wait(ms) { return new Promise((r) => { this._wake = r; setTimeout(r, ms); }); }

    handleSeek() {
      if (!this.started || this.destroyed) return;
      const t = this.video.currentTime;
      this.ended = false;
      if (this.isBuffered(t)) return this.wake();
      this.start(t);
    }

    async posForTime(t) {
      const units = t / this.unitSec;
      if (this.cues.length) {
        let lo = 0, hi = this.cues.length - 1, best = 0;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (this.cues[mid].t <= units) { best = mid; lo = mid + 1; } else hi = mid - 1; }
        return this.segData + this.cues[best].pos;
      }
      if (t < 1 || !this.durationSec) return this.firstCluster;
      // Sin índice: estimamos por tamaño y buscamos el siguiente cluster
      const ratio = Math.max(0, t / this.durationSec - 0.03);
      let p = Math.max(this.firstCluster, Math.floor(this.firstCluster + ratio * (this.segEnd - this.firstCluster)));
      const b = await this.get(p, p + 2 * 1024 * 1024);
      for (let i = 0; i < b.length - 4; i++) {
        if (b[i] === 0x1f && b[i + 1] === 0x43 && b[i + 2] === 0xb6 && b[i + 3] === 0x75) {
          const h = header(b, i);
          if (h && h.size > 0 && h.size < 64 * 1024 * 1024) return p + i;
        }
      }
      return this.firstCluster;
    }

    async start(t) {
      const gen = ++this.gen;
      try { this.ctrl?.abort(); } catch { /* nada */ }
      this.ctrl = new AbortController();
      this.remux.reset();
      this.ended = false;
      this.gapChecked = false;
      try {
        const pos = await this.posForTime(t);
        if (gen !== this.gen) return;
        this.pump(gen, pos);
      } catch (e) { if (e.name !== 'AbortError') this.fail(e); }
    }

    // Descarga continua: pide ventanas grandes (24 MB) y las va leyendo a medida que llegan,
    // así no hay pausas entre pedazo y pedazo. Si ya hay suficiente guardado, deja de leer.
    async pump(gen, pos) {
      const WINDOW = (MOBILE ? 12 : 24) * 1024 * 1024;
      let parts = [], partsLen = 0;
      let buf = new Uint8Array(0);
      let base = pos;        // posición en el archivo de buf[0]
      let fetchPos = pos;    // próximo byte a recibir
      let reader = null, readerEnd = 0;
      let sinceTrim = 0;
      const closeReader = () => { try { reader?.cancel(); } catch { /* nada */ } reader = null; };
      const readChunk = async () => {
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            if (!reader) {
              readerEnd = Math.min(this.segEnd, fetchPos + WINDOW) - 1;
              const r = await fetch(this.url, { headers: { Range: `bytes=${fetchPos}-${readerEnd}` }, signal: this.ctrl.signal });
              if (!r.ok) throw new Error(`Drive respondió ${r.status}`);
              reader = r.body.getReader();
            }
            const { value, done } = await reader.read();
            if (done) { reader = null; return fetchPos >= this.segEnd ? null : new Uint8Array(0); }
            fetchPos += value.length;
            this.stats.bytes += value.length;
            return value;
          } catch (e) {
            if (e.name === 'AbortError' || gen !== this.gen) throw e;
            closeReader();
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          }
        }
        throw new Error('Se perdió la conexión con Google Drive');
      };
      const flushParts = () => {
        if (!partsLen) return;
        const nb = new Uint8Array(buf.length + partsLen);
        nb.set(buf);
        let o = buf.length;
        for (const p of parts) { nb.set(p, o); o += p.length; }
        buf = nb; parts = []; partsLen = 0;
      };
      try {
        while (gen === this.gen && !this.destroyed) {
          flushParts();
          // 1) procesar clusters completos que ya tenemos
          let off = 0, progressed = false, need = 0;
          while (gen === this.gen) {
            const h = header(buf, off);
            if (!h) break;
            if (h.size < 0) { // tamaño desconocido: buscamos el siguiente cluster
              let n = -1;
              for (let i = h.data; i < buf.length - 4; i++) if (buf[i] === 0x1f && buf[i + 1] === 0x43 && buf[i + 2] === 0xb6 && buf[i + 3] === 0x75) { n = i; break; }
              if (n < 0 && fetchPos < this.segEnd) break;
              const end = n < 0 ? buf.length : n;
              if (h.id === ID.Cluster) await this.handleCluster(parseCluster(buf, h.data, end));
              off = end; progressed = true;
              continue;
            }
            const end = h.data + h.size;
            if (h.id !== ID.Cluster) {
              if (end > buf.length) { // elemento grande (índice, etiquetas): lo saltamos sin descargarlo
                closeReader();
                fetchPos = Math.max(fetchPos, base + end);
                base = base + end; buf = new Uint8Array(0); off = 0;
                break;
              }
              off = end; continue;
            }
            if (end > buf.length) { need = end - buf.length; break; }
            await this.handleCluster(parseCluster(buf, h.data, end));
            off = end; progressed = true;
          }
          if (gen !== this.gen) return;
          if (off) { buf = buf.slice(off); base += off; }
          if (progressed && ++sinceTrim > 5) { sinceTrim = 0; await this.trim(false); }
          this.checkHold();

          // 2) fin del archivo
          if (fetchPos >= this.segEnd && !reader && buf.length < 8) {
            const rest = this.remux.flush();
            if (rest.video) await this.append(this.sbV, rest.video);
            if (rest.audio && this.sbA) await this.append(this.sbA, rest.audio);
            this.ended = true;
            this.checkHold();
            try { if (this.ms.readyState === 'open' && !this.sbV.updating && !this.sbA?.updating) this.ms.endOfStream(); } catch { /* nada */ }
            return;
          }
          // 3) ¿hay suficiente guardado? entonces no leemos más por ahora
          const ahead = this.bufferedAhead();
          if (ahead > AHEAD || (this.ms.streaming === false && ahead > 8)) { await this.wait(1000); continue; }
          // 4) leer hasta completar el cluster que falta (o ~1 MB)
          const target = Math.max(need, 1024 * 1024);
          while (partsLen < target && gen === this.gen) {
            const chunk = await readChunk();
            if (chunk === null) break;
            if (chunk.length) { parts.push(chunk); partsLen += chunk.length; }
            else if (fetchPos >= this.segEnd) break;
          }
        }
      } catch (e) {
        closeReader();
        if (e.name === 'AbortError' || gen !== this.gen) return;
        this.fail(e);
      }
    }

    // ---- Evitar el "reproduce–para–reproduce": si se queda sin video, esperamos a tener
    // unos segundos guardados antes de seguir.
    onWaiting() {
      if (!this.started || this.destroyed || this.ended || this.video.paused) return;
      if (this.bufferedAhead() > 1) return;
      this.holding = true;
      this.holdStart = Date.now();
      this.stats.holds.push(Date.now());
      this.video.pause();
      this.opts.onBuffering?.(true);
      this.checkSpeed();
    }
    checkHold() {
      if (!this.holding) return;
      const goal = Math.min(MOBILE ? 6 : 10, 4 + (Date.now() - this.holdStart) / 1000);
      if (this.ended || this.bufferedAhead() >= goal) {
        this.holding = false;
        this.opts.onBuffering?.(false);
        this.video.play().catch(() => {});
      }
    }
    cancelHold() {
      if (!this.holding) return;
      this.holding = false;
      this.opts.onBuffering?.(false);
    }
    // Si se traba seguido, comparamos la velocidad de descarga con lo que pide el video
    checkSpeed() {
      const recent = this.stats.holds.filter((t) => Date.now() - t < 120000);
      if (recent.length < 3 || this.speedWarned) return;
      const secs = (Date.now() - this.stats.t0) / 1000;
      const speed = (this.stats.bytes * 8) / secs / 1e6;
      const need = this.durationSec ? (this.size * 8) / this.durationSec / 1e6 : 0;
      this.speedWarned = true;
      this.opts.onSlow?.({ speed, need });
    }

    async handleCluster(cl) {
      const out = this.remux.cluster(cl);
      if (out.video) await this.append(this.sbV, out.video);
      if (out.audio && this.sbA) await this.append(this.sbA, out.audio);
      if (!this.gapChecked) this.jumpSmallGap();
      this.opts.onProgress?.();
    }
    // Si el primer cuadro empieza un poquito después del punto pedido (p. ej. 0,08 s), saltamos ese hueco
    jumpSmallGap() {
      const v = this.video, t = v.currentTime;
      if (this.isBuffered(t)) { this.gapChecked = true; return; }
      const sb = this.sbV;
      for (let i = 0; i < sb.buffered.length; i++) {
        const st = sb.buffered.start(i);
        if (st > t && st - t < 2) { this.gapChecked = true; v.currentTime = st + 0.02; return; }
      }
    }

    fail(e) {
      console.error('MKV', e);
      this.opts.onError?.(e);
    }

    destroy() {
      this.destroyed = true;
      this.gen++;
      try { this.ctrl?.abort(); } catch { /* nada */ }
      this.video.removeEventListener('seeking', this.onSeeking);
      this.video.removeEventListener('timeupdate', this.onTime);
      this.video.removeEventListener('waiting', this.onWaitingEv);
      this.wake();
      if (this.objUrl) URL.revokeObjectURL(this.objUrl);
    }
  }

  const api = { MkvSource, Remuxer, parseCluster, parseTracks, parseInfo, parseCues, parseSeekHead, header, children, mp4Config, initSegment, fragment, ID };
  global.Mkv = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

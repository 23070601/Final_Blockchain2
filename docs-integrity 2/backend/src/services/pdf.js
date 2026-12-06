'use strict';
/**
 * Dependency-free PDF writer with full Unicode (Vietnamese-safe) text via an embedded TrueType font
 * (Type0 / CIDFontType2 / Identity-H). Only what the scan report needs: text, filled rectangles, lines, pages.
 */
const zlib = require('zlib');
const fs = require('fs');

class TrueTypeFont {
  constructor(file) {
    this.buf = fs.readFileSync(file);
    this.tables = {};
    const n = this.buf.readUInt16BE(4);
    for (let i = 0; i < n; i++) {
      const o = 12 + i * 16;
      this.tables[this.buf.toString('ascii', o, o + 4)] = { offset: this.buf.readUInt32BE(o + 8), length: this.buf.readUInt32BE(o + 12) };
    }
    const head = this.tables.head.offset;
    this.unitsPerEm = this.buf.readUInt16BE(head + 18);
    this.bbox = [this.buf.readInt16BE(head + 36), this.buf.readInt16BE(head + 38), this.buf.readInt16BE(head + 40), this.buf.readInt16BE(head + 42)];
    const hhea = this.tables.hhea.offset;
    this.ascent = this.buf.readInt16BE(hhea + 4);
    this.descent = this.buf.readInt16BE(hhea + 6);
    this.numHMetrics = this.buf.readUInt16BE(hhea + 34);
    this.cmap = this._readCmap();
  }

  _readCmap() {
    const base = this.tables.cmap.offset;
    const n = this.buf.readUInt16BE(base + 2);
    let off = null;
    for (let i = 0; i < n; i++) {
      const pid = this.buf.readUInt16BE(base + 4 + i * 8);
      const eid = this.buf.readUInt16BE(base + 6 + i * 8);
      const o = base + this.buf.readUInt32BE(base + 8 + i * 8);
      if (this.buf.readUInt16BE(o) === 4 && ((pid === 3 && eid === 1) || pid === 0)) { off = o; break; }
    }
    if (off === null) throw new Error('Font has no BMP cmap (format 4) subtable');
    const segX2 = this.buf.readUInt16BE(off + 6);
    const seg = segX2 / 2;
    const endO = off + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2;
    const map = new Map();
    for (let s = 0; s < seg; s++) {
      const end = this.buf.readUInt16BE(endO + s * 2), start = this.buf.readUInt16BE(startO + s * 2);
      const delta = this.buf.readInt16BE(deltaO + s * 2), ro = this.buf.readUInt16BE(rangeO + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g;
        if (ro === 0) g = (c + delta) & 0xffff;
        else {
          const gi = rangeO + s * 2 + ro + (c - start) * 2;
          g = this.buf.readUInt16BE(gi);
          if (g !== 0) g = (g + delta) & 0xffff;
        }
        if (g) map.set(c, g);
      }
    }
    return map;
  }

  glyph(cp) {
    return this.cmap.get(cp) || this.cmap.get(0x3f) || 0;
  }

  advance(gid) {
    const hm = this.tables.hmtx.offset;
    const i = Math.min(gid, this.numHMetrics - 1);
    return this.buf.readUInt16BE(hm + i * 4);
  }

  /** Width of a string in points at the given size. */
  width(str, size) {
    let w = 0;
    for (const ch of str) w += this.advance(this.glyph(ch.codePointAt(0)));
    return (w * size) / this.unitsPerEm;
  }
}

const esc = (s) => s.replace(/[\\()]/g, (m) => '\\' + m);
const hex4 = (n) => n.toString(16).padStart(4, '0');

class PdfDocument {
  constructor(fontFile, { title = 'Report', width = 595.28, height = 841.89 } = {}) {
    this.font = new TrueTypeFont(fontFile);
    this.title = title;
    this.W = width;
    this.H = height;
    this.pages = [];
    this.used = new Map(); // gid -> codepoint
    this.addPage();
  }

  addPage() {
    this.cur = [];
    this.pages.push(this.cur);
    return this;
  }

  _color(c) {
    return c.map((v) => (v / 255).toFixed(3)).join(' ');
  }

  rect(x, y, w, h, color) {
    this.cur.push(`${this._color(color)} rg ${x.toFixed(2)} ${(this.H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  hline(x1, x2, y, color = [200, 205, 215], lw = 0.5) {
    this.cur.push(`${this._color(color)} RG ${lw} w ${x1} ${(this.H - y).toFixed(2)} m ${x2} ${(this.H - y).toFixed(2)} l S`);
  }

  /** y is the text baseline measured from the top of the page. */
  text(x, y, str, size = 10, color = [31, 41, 55]) {
    let hexs = '';
    for (const ch of str) {
      const cp = ch.codePointAt(0);
      const gid = this.font.glyph(cp);
      this.used.set(gid, cp);
      hexs += hex4(gid);
    }
    this.cur.push(`BT /F1 ${size} Tf ${this._color(color)} rg ${x.toFixed(2)} ${(this.H - y).toFixed(2)} Td <${hexs}> Tj ET`);
  }

  width(str, size) {
    return this.font.width(str, size);
  }

  wrap(str, size, maxWidth) {
    const lines = [];
    for (const para of String(str).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        if (this.width(line + word, size) <= maxWidth || !line) {
          // break very long tokens (paths, hashes) character-wise
          if (this.width(word, size) > maxWidth) {
            for (const ch of word) {
              if (this.width(line + ch, size) > maxWidth) { lines.push(line); line = ''; }
              line += ch;
            }
          } else line += word;
        } else {
          lines.push(line.trimEnd());
          line = word.trimStart();
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  build() {
    const objs = [];
    const add = (body) => { objs.push(body); return objs.length; };
    const stream = (dict, data) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);

    const catalogId = add(null), pagesId = add(null);
    const fontFile = zlib.deflateSync(this.font.buf);
    const fontFileId = add(stream(`/Filter /FlateDecode /Length1 ${this.font.buf.length}`, fontFile));
    const f = this.font, s = 1000 / f.unitsPerEm;
    const descId = add(Buffer.from(`<< /Type /FontDescriptor /FontName /DocGuardSans /Flags 4 /FontBBox [${f.bbox.map((v) => Math.round(v * s)).join(' ')}] /ItalicAngle 0 /Ascent ${Math.round(f.ascent * s)} /Descent ${Math.round(f.descent * s)} /CapHeight ${Math.round(f.ascent * s * 0.7)} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`));
    const gids = [...this.used.keys()].sort((a, b) => a - b);
    const wArr = gids.map((g) => `${g} [${Math.round(f.advance(g) * s)}]`).join(' ');
    const cidId = add(Buffer.from(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /DocGuardSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descId} 0 R /CIDToGIDMap /Identity /DW 600 /W [${wArr}] >>`));
    const bf = gids.map((g) => `<${hex4(g)}> <${this.used.get(g) > 0xffff ? '' : hex4(this.used.get(g))}>`).filter((l) => !l.endsWith('<>')).join('\n');
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${gids.length} beginbfchar\n${bf}\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const tuId = add(stream('', Buffer.from(cmap)));
    const fontId = add(Buffer.from(`<< /Type /Font /Subtype /Type0 /BaseFont /DocGuardSans /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${tuId} 0 R >>`));

    const pageIds = [];
    for (const p of this.pages) {
      const content = zlib.deflateSync(Buffer.from(p.join('\n')));
      const cid = add(stream('/Filter /FlateDecode', content));
      pageIds.push(add(Buffer.from(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${cid} 0 R >>`)));
    }
    const infoId = add(Buffer.from(`<< /Title <FEFF${Buffer.from(this.title, 'utf16le').swap16().toString('hex')}> /Producer (DocGuard Chain) >>`));
    objs[catalogId - 1] = Buffer.from(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
    objs[pagesId - 1] = Buffer.from(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);

    const parts = [Buffer.from('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
    const offsets = [];
    let pos = parts[0].length;
    objs.forEach((body, i) => {
      offsets.push(pos);
      const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
      parts.push(chunk);
      pos += chunk.length;
    });
    let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
    parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
    return Buffer.concat(parts);
  }
}

module.exports = { PdfDocument, TrueTypeFont };

// Classify a dropped file or pasted text into one of a few broad kinds, from its content first and its
// name second, and list the tools that handle each kind. Pure, no DOM.
import { detectType } from './file-magic.js';

export const KINDS = {
  image: 'Image', pdf: 'PDF', csv: 'CSV', json: 'JSON', zip: 'ZIP', text: 'Text',
  audio: 'Audio', video: 'Video', svg: 'SVG', font: 'Font', other: 'Other',
};

/** Tool ids suggested for each kind, most useful first. Every kind also gets GENERIC_TOOLS. */
export const KIND_TOOLS = {
  image: ['image-convert', 'image-compress', 'image-resize', 'image-crop', 'image-rotate', 'image-adjust', 'image-metadata',
    'image-strip-metadata', 'image-to-base64', 'favicon', 'social-image', 'palette', 'images-to-pdf'],
  svg: ['image-convert', 'image-resize', 'image-to-base64', 'favicon', 'social-image'],
  pdf: ['pdf-merge', 'pdf-split', 'pdf-extract', 'pdf-delete', 'pdf-reorder', 'pdf-rotate', 'pdf-metadata'],
  csv: ['csv-view', 'csv-clean', 'csv-json', 'csv-markdown'],
  json: ['json-format', 'json-tree', 'json-path', 'json-yaml', 'csv-json'],
  zip: ['zip-extract'],
  text: ['word-count', 'case-convert', 'line-tools', 'find-replace', 'whitespace', 'extract', 'redact', 'text-transform', 'markdown', 'post-length'],
  audio: ['audio-inspect', 'audio-trim', 'audio-convert-wav'],
  video: ['video-frame', 'video-info'],
  font: [],
  other: [],
};
export const GENERIC_TOOLS = ['file-type', 'file-inspect', 'file-hash', 'base64-file', 'zip-create'];

const EXT_KIND = {
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', avif: 'image', bmp: 'image', ico: 'image', tif: 'image', tiff: 'image', heic: 'image', heif: 'image',
  svg: 'svg', pdf: 'pdf', csv: 'csv', tsv: 'csv', json: 'json', geojson: 'json', zip: 'zip',
  txt: 'text', md: 'text', markdown: 'text', log: 'text', yml: 'text', yaml: 'text', xml: 'text', html: 'text', htm: 'text', js: 'text', css: 'text', sql: 'text',
  mp3: 'audio', wav: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', flac: 'audio', m4a: 'audio', aac: 'audio', aiff: 'audio',
  mp4: 'video', m4v: 'video', webm: 'video', mov: 'video', mkv: 'video', ogv: 'video',
  ttf: 'font', otf: 'font', woff: 'font', woff2: 'font',
};

export const extOf = name => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';

/** Kind of a type from detectType (by MIME and name). */
function kindOfType(t) {
  const m = t.mime;
  if (m === 'image/svg+xml') return 'svg';
  if (m.startsWith('image/')) return 'image';
  if (m === 'application/pdf') return 'pdf';
  if (m === 'application/json') return 'json';
  if (m === 'application/zip') return 'zip';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('font/')) return 'font';
  if (m.startsWith('text/') || m === 'application/xml') return 'text';
  return 'other';
}

/** Does this text look like a delimited table? Needs 2+ rows with the same, non-zero delimiter count. */
export function looksLikeCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 20);
  if (lines.length < 2) return false;
  for (const d of [',', '\t', ';', '|']) {
    const counts = lines.map(l => l.replace(/"[^"]*"/g, '').split(d).length - 1);
    if (counts[0] > 0 && counts.every(c => c === counts[0])) return true;
  }
  return false;
}

/** Classify pasted text: { kind, label, ext, mime, detail } where detail names a sub-type (jwt, url). */
export function classifyText(text) {
  const s = text.trim();
  const out = (kind, label, ext, mime, detail = '') => ({ kind, label, ext, mime, detail });
  if (/^[\[{]/.test(s)) { try { JSON.parse(s); return out('json', 'JSON', 'json', 'application/json'); } catch { /* not JSON */ } }
  if (/^eyJ[\w-]*\.[\w-]+\.[\w-]*$/.test(s)) return out('text', 'JSON Web Token', 'txt', 'text/plain', 'jwt');
  if (/^https?:\/\/\S+$/i.test(s)) return out('text', 'URL', 'txt', 'text/plain', 'url');
  if (/^<svg[\s>]/i.test(s) || (/^<\?xml/i.test(s) && /<svg[\s>]/i.test(s.slice(0, 512)))) return out('svg', 'SVG image', 'svg', 'image/svg+xml');
  if (looksLikeCsv(s)) return out('csv', 'CSV table', 'csv', 'text/csv');
  return out('text', 'Plain text', 'txt', 'text/plain');
}

/**
 * Classify a file from its first bytes (4 KB or more) and its name.
 * Returns { kind, label, mime, ext, source: 'content'|'name'|'none', mismatch }, where mismatch is set when the
 * file's extension names a different type than its content (e.g. a JPEG saved as photo.png).
 */
export function classifyFile(bytes, name = '', size = bytes.length) {
  const ext = extOf(name);
  const t = detectType(bytes);
  let kind, label, mime, outExt, source;
  if (t) {
    ({ name: label, mime, ext: outExt } = t); kind = kindOfType(t); source = 'content';
    if (kind === 'text') {
      // Text formats are told apart by name and shape rather than signature.
      const sample = new TextDecoder().decode(bytes.subarray(0, 4096));
      const truncated = size > 4096;
      if (ext === 'json' || ext === 'geojson' || (truncated && /^\s*[\[{]/.test(sample) && ext !== 'txt')) { kind = 'json'; label = 'JSON'; mime = 'application/json'; outExt = 'json'; }
      else if (ext === 'csv' || ext === 'tsv' || looksLikeCsv(sample)) { kind = 'csv'; label = ext === 'tsv' ? 'TSV table' : 'CSV table'; mime = ext === 'tsv' ? 'text/tab-separated-values' : 'text/csv'; outExt = ext === 'tsv' ? 'tsv' : 'csv'; }
      else if (ext === 'md' || ext === 'markdown') { label = 'Markdown text'; mime = 'text/markdown'; outExt = ext; }
    }
  } else if (EXT_KIND[ext]) {
    kind = EXT_KIND[ext]; label = `${ext.toUpperCase()} file (by name)`; mime = ''; outExt = ext; source = 'name';
  } else {
    kind = 'other'; label = 'Unknown binary data'; mime = 'application/octet-stream'; outExt = ''; source = 'none';
  }
  const extKind = EXT_KIND[ext];
  const sameExt = !outExt || ext === outExt || (ext === 'jpeg' && outExt === 'jpg') || (ext === 'tiff' && outExt === 'tif') || (ext === 'htm' && outExt === 'html');
  const mismatch = source === 'content' && ext && extKind && !sameExt && extKind !== kind
    ? `The name says .${ext} but the content is ${label}` : '';
  return { kind, label, mime, ext: outExt, source, mismatch };
}

/** Tool ids for a kind, specific ones first, then the generic file tools (deduplicated). */
export function toolsForKind(kind, { text = false } = {}) {
  const ids = [...(KIND_TOOLS[kind] || []), ...(text ? [] : GENERIC_TOOLS)];
  return [...new Set(ids)];
}

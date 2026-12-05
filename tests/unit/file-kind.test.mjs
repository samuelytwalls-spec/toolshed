import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile, classifyText, looksLikeCsv, toolsForKind, KIND_TOOLS, GENERIC_TOOLS } from '../../tools/lib/file-kind.js';

const enc = s => new TextEncoder().encode(s);
const PNG = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]);
const JPEG = Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 16]);

test('classifies files by content into the ten kinds', () => {
  const cases = [
    [PNG, 'a.png', 'image'], [JPEG, 'a.jpg', 'image'], [enc('%PDF-1.7\n'), 'a.pdf', 'pdf'],
    [enc('a,b,c\n1,2,3\n4,5,6\n'), 'data.csv', 'csv'], [enc('a\tb\n1\t2\n'), 'data.tsv', 'csv'],
    [enc('{"a":[1,2]}'), 'x.json', 'json'], [Uint8Array.from([0x50, 0x4B, 0x03, 0x04, 0, 0]), 'a.zip', 'zip'],
    [enc('hello there\nplain words'), 'notes.txt', 'text'], [enc('RIFF\0\0\0\0WAVEfmt '), 'a.wav', 'audio'],
    [Uint8Array.from([0x1A, 0x45, 0xDF, 0xA3, ...enc('....webm')]), 'a.webm', 'video'],
    [enc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'a.svg', 'svg'], [enc('wOF2abcd'), 'a.woff2', 'font'],
  ];
  for (const [bytes, name, kind] of cases) assert.equal(classifyFile(bytes, name).kind, kind, name);
});

test('content wins over a wrong or missing extension, and the mismatch is reported', () => {
  const r = classifyFile(JPEG, 'photo.png');
  assert.equal(r.kind, 'image'); assert.equal(r.label, 'JPEG image'); assert.equal(r.mismatch, '');  // same kind: still an image
  const p = classifyFile(enc('%PDF-1.4'), 'invoice.jpg');
  assert.equal(p.kind, 'pdf'); assert.match(p.mismatch, /name says \.jpg but the content is PDF document/);
  assert.equal(classifyFile(enc('{"a":1}'), 'noext').kind, 'json');
  assert.equal(classifyFile(enc('x,y\n1,2\n3,4'), 'download').kind, 'csv');
});

test('falls back to the name, then to other', () => {
  assert.deepEqual([classifyFile(Uint8Array.from([0, 1, 2, 3, 0]), 'song.mp3').kind, classifyFile(Uint8Array.from([0, 1, 2, 3, 0]), 'song.mp3').source], ['audio', 'name']);
  assert.equal(classifyFile(Uint8Array.from([0, 1, 2, 3, 0]), 'blob.bin').kind, 'other');
});

test('large JSON whose 4 KB sample does not parse is still JSON', () => {
  const big = enc('[' + Array.from({ length: 2000 }, (_, i) => `{"i":${i}}`).join(',') + ']');
  assert.equal(classifyFile(big.subarray(0, 4096), 'data.json', big.length).kind, 'json');
  assert.equal(classifyFile(big.subarray(0, 4096), 'export', big.length).kind, 'json');
});

test('classifies pasted text', () => {
  assert.equal(classifyText('  {"a": 1}').kind, 'json');
  assert.equal(classifyText('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig').detail, 'jwt');
  assert.equal(classifyText('https://example.com/a?b=1').detail, 'url');
  assert.equal(classifyText('name,age\nann,3\nbob,4').kind, 'csv');
  assert.equal(classifyText('<svg viewBox="0 0 1 1"></svg>').kind, 'svg');
  assert.equal(classifyText('Just a sentence, with a comma.').kind, 'text');
});

test('csv sniffing needs a consistent delimiter', () => {
  assert.ok(looksLikeCsv('a;b\n1;2\n3;4'));
  assert.ok(!looksLikeCsv('Hello, world.\nNo table here at all'));
  assert.ok(looksLikeCsv('"x,y",z\n"1,2",3'));
});

test('tool lists put specific tools first and add generic file tools', () => {
  const t = toolsForKind('pdf');
  assert.equal(t[0], 'pdf-merge'); assert.ok(t.includes('file-hash'));
  assert.deepEqual(toolsForKind('font'), GENERIC_TOOLS);
  assert.ok(!toolsForKind('text', { text: true }).includes('file-hash'));
  assert.ok(Object.values(KIND_TOOLS).every(ids => new Set(ids).size === ids.length));
});

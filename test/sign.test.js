import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module'
import { api, open, report, plain } from './helpers.js'
const S = createRequire(import.meta.url)('../electron/sign.cjs'), F = createRequire(import.meta.url)('../electron/fonts.cjs')
test('sign, countersign, verify, detect tampering', () => {
  const p12 = S.createIdentity({ name: 'Žofie Test', email: 'a@b.co', password: 'pw' }); assert.equal(S.loadIdentity(p12, 'pw').name, 'Žofie Test'); assert.throws(() => S.loadIdentity(p12, 'bad'), /password/)
  const png = api.image({ doc: open().id, page: 0, dpi: 30 }), prep = b => api.prepareSignature({ bytes: b, page: 0, rect: [60, 700, 220, 760], png, name: 'Žofie Test', reason: 'Approval', time: Date.now() })
  const one = S.sign(prep(report()), p12, 'pw'), v = S.verify(one); assert.equal(v.length, 1); assert.ok(v[0].valid && v[0].coversAll, JSON.stringify(v)); assert.equal(v[0].name, 'Žofie Test')
  const d = open(new Uint8Array(one)); assert.equal(d.signatures, 1); assert.ok(plain(d.id).includes('Dana')); const two = S.verify(S.sign(prep(new Uint8Array(one)), p12, 'pw')); assert.deepEqual(two.map(x => [x.valid, x.coversAll]), [[true, false], [true, true]])
  const bad = Buffer.from(one); bad[bad.indexOf('/Heading') > 0 ? 200 : 300] ^= 1; const w = S.verify(bad); assert.equal(w[0].valid, false); assert.match(w[0].reason, /changed/)
})
test('system fonts resolve', { skip: process.platform === 'linux' && !F.families().includes('Liberation Sans') && 'needs ttf-liberation' }, () => { const win = process.platform === 'win32'; assert.match(F.find({ family: 'Arial-BoldMT', bold: true }), win ? /arialbd/i : /LiberationSans-Bold\.|arialbd/i); assert.match(F.find({ family: 'Times New Roman', italic: 'true' }), win ? /timesi\./i : /LiberationSerif-Italic|timesi/i); assert.equal(F.find({ family: 'NoSuchFontAtAll' }), null); assert.match(F.find({ family: 'Times New Roman', bold: true }), win ? /timesbd\./i : /LiberationSerif-Bold\.|timesbd/i); if (win) assert.ok(F.families().includes('Calibri')) })

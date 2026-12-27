// PKCS#7 detached signatures over PDF byte ranges.
const forge = require('node-forge'), crypto = require('crypto')
const A = forge.asn1, bin = b => Buffer.from(b).toString('latin1')

function createIdentity({ name, email, org, password, years = 5 }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } })
  const key = forge.pki.privateKeyFromPem(privateKey), c = forge.pki.createCertificate(); c.publicKey = forge.pki.publicKeyFromPem(publicKey)
  c.serialNumber = '00' + crypto.randomBytes(12).toString('hex'); c.validity.notBefore = new Date(Date.now() - 60000); c.validity.notAfter = new Date(Date.now() + years * 31557600000)
  const s = [{ name: 'commonName', value: name, valueTagClass: A.Type.UTF8 }]; if (org) s.push({ name: 'organizationName', value: org, valueTagClass: A.Type.UTF8 }); if (email) s.push({ name: 'emailAddress', value: email })
  c.setSubject(s); c.setIssuer(s); c.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, nonRepudiation: true, critical: true }, { name: 'subjectKeyIdentifier' }]); c.sign(key, forge.md.sha256.create())
  return Buffer.from(A.toDer(forge.pkcs12.toPkcs12Asn1(key, [c], password, { algorithm: 'aes256', friendlyName: name })).getBytes(), 'latin1')
}

function loadIdentity(p12, password) {
  let p; try { p = forge.pkcs12.pkcs12FromAsn1(A.fromDer(bin(p12)), false, password || '') } catch (e) { throw new Error(/password|MAC/i.test(e.message) ? 'That certificate password did not work.' : 'This certificate file could not be read. It needs to be an RSA .p12 or .pfx file.') }
  const O = forge.pki.oids, bags = t => p.getBags({ bagType: t })[t] || [], kb = [...bags(O.pkcs8ShroudedKeyBag), ...bags(O.keyBag)][0]; if (!kb?.key) throw new Error('This certificate file has no private key.')
  const certs = bags(O.certBag).map(b => b.cert).filter(Boolean), leaf = certs.find(c => c.publicKey.n && c.publicKey.n.equals(kb.key.n)) || certs[0]
  return { key: kb.key, cert: leaf, chain: certs }
}
const describe = id => ({ name: attr(id.cert.subject, 'commonName'), org: attr(id.cert.subject, 'organizationName'), expires: id.cert.validity.notAfter.getTime(), selfSigned: id.cert.isIssuer(id.cert) })
const attr = (s, n) => { const v = s.getField({ name: n })?.value || ''; try { return forge.util.decodeUtf8(v) } catch { return v } }

const SLOT = '/ByteRange'
function sign(bytes, p12, password) {
  const pdf = Buffer.from(bytes), id = loadIdentity(p12, password)
  if (id.cert.validity.notAfter < new Date()) throw new Error('This certificate has expired.')
  const br = pdf.lastIndexOf(SLOT), open = pdf.indexOf('[', br), close = pdf.indexOf(']', br); let cs = -1
  for (let k = pdf.indexOf('/Contents', Math.max(0, br - 40000)); k >= 0 && k < br + 40000; k = pdf.indexOf('/Contents', k + 5)) { let q = k + 9; while (pdf[q] === 32 || pdf[q] === 10) q++; if (pdf[q] === 60 && pdf.toString('latin1', q + 1, q + 41) === '0'.repeat(40)) { cs = q; break } }
  if (br < 0 || cs < 0) throw new Error('The signature placeholder is missing.')
  const ce = pdf.indexOf('>', cs) + 1, range = `[0 ${cs} ${ce} ${pdf.length - ce}]`; if (range.length > close - open + 1) throw new Error('The signature placeholder is too small.')
  pdf.write(range.padEnd(close - open + 1, ' '), open, 'latin1')
  const data = Buffer.concat([pdf.subarray(0, cs), pdf.subarray(ce)]), p7 = forge.pkcs7.createSignedData(); p7.content = forge.util.createBuffer(bin(data))
  id.chain.forEach(c => p7.addCertificate(c)); if (!id.chain.includes(id.cert)) p7.addCertificate(id.cert)
  p7.addSigner({ key: id.key, certificate: id.cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [{ type: forge.pki.oids.contentType, value: forge.pki.oids.data }, { type: forge.pki.oids.messageDigest }, { type: forge.pki.oids.signingTime, value: new Date() }] })
  p7.sign({ detached: true }); const hex = Buffer.from(A.toDer(p7.toAsn1()).getBytes(), 'latin1').toString('hex'), room = ce - cs - 2
  if (hex.length > room) throw new Error('This certificate chain is too large to embed.')
  pdf.write(hex.padEnd(room, '0'), cs + 1, 'latin1'); return pdf
}

// Finds every signature, checks it covers what it claims, and verifies the cryptography.
function verify(bytes) {
  const pdf = Buffer.from(bytes), out = [], text = pdf.toString('latin1')
  for (const m of text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
    const [a, b, c, d] = m.slice(1).map(Number), r = { valid: false, coversAll: c + d >= pdf.length - 2 }; out.push(r)
    try {
      if (a !== 0 || c <= b || c + d > pdf.length) throw new Error('The signed range is malformed.')
      const data = Buffer.concat([pdf.subarray(a, a + b), pdf.subarray(c, c + d)]), der = Buffer.from(text.slice(b + 1, c - 1).replace(/[^0-9a-f]/gi, ''), 'hex')
      const ci = A.fromDer(bin(der), { parseAllBytes: false }), sd = ci.value[1].value[0], certSet = sd.value.find(x => x.tagClass === 128 && x.type === 0), si = sd.value.at(-1).value[0]
      const certs = certSet.value.map(x => new crypto.X509Certificate(Buffer.from(A.toDer(x).getBytes(), 'latin1'))), serial = Buffer.from(si.value[1].value[1].value, 'latin1').toString('hex').replace(/^0+/, '').toUpperCase()
      const cert = certs.find(x => x.serialNumber.replace(/^0+/, '') === serial) || certs[0], hash = { '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512', '1.3.14.3.2.26': 'sha1' }[A.derToOid(si.value[2].value[0].value)]
      const attrs = si.value.find(x => x.tagClass === 128 && x.type === 0), sigv = si.value.filter(x => x.type === A.Type.OCTETSTRING && x.tagClass === 0).at(-1), sig = Buffer.from(sigv.value, 'latin1'); let signed = data
      if (attrs) {
        const get = oid => attrs.value.find(x => A.derToOid(x.value[0].value) === oid)?.value[1].value[0].value, md = get('1.2.840.113549.1.9.4'), t = get('1.2.840.113549.1.9.5')
        if (!crypto.createHash(hash).update(data).digest().equals(Buffer.from(md, 'latin1'))) r.reason = 'The document was changed after it was signed.'
        if (t) try { r.time = (/^\d{14}/.test(t) ? A.generalizedTimeToDate(t) : A.utcTimeToDate(t)).getTime() } catch { }
        signed = Buffer.from(A.toDer(A.create(A.Class.UNIVERSAL, A.Type.SET, true, attrs.value)).getBytes(), 'latin1')
      }
      const alg = A.derToOid(si.value[attrs ? 4 : 3].value[0].value), opts = alg === '1.2.840.113549.1.1.10' ? { key: cert.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_AUTO } : cert.publicKey
      const good = crypto.verify(hash, signed, opts, sig); if (!good) r.reason ??= 'The signature does not match its certificate.'
      const cn = s => s.split('\n').find(l => l.startsWith('CN='))?.slice(3) || s.split('\n')[0]
      Object.assign(r, { valid: good && !r.reason, name: cn(cert.subject), issuer: cn(cert.issuer), selfSigned: cert.subject === cert.issuer, expires: Date.parse(cert.validTo), expired: (r.time ?? Date.now()) > Date.parse(cert.validTo), algorithm: hash })
      if (r.valid && !r.coversAll) r.note = 'Content was added after this signature.'
    } catch (e) { r.reason ??= 'This signature could not be read. ' + e.message }
  }
  return out
}
module.exports = { createIdentity, loadIdentity: (b, p) => describe(loadIdentity(b, p)), sign, verify }

// Minimal NTLMv2 client for WinRM over HTTPS. No message sealing:
// transport confidentiality/integrity come from TLS. Basic auth is a
// separate explicit operator choice in server.js.
import crypto from "node:crypto";

const FLAGS = 0x00000001 | 0x00000004 | 0x00000200 | 0x00008000 |
  0x00080000 | 0x00800000 | 0x20000000;
const u16 = (v) => Buffer.from(String(v ?? ""), "utf16le");
const hmacMd5 = (key, data) =>
  crypto.createHmac("md5", key).update(data).digest();

// MD4 is required for the NT hash and is unavailable in OpenSSL 3.
export function md4(input) {
  const msg = Buffer.isBuffer(input) ? input : Buffer.from(String(input));
  const bitLen = BigInt(msg.length) * 8n;
  const paddedLen = Math.ceil((msg.length + 9) / 64) * 64;
  const buf = Buffer.alloc(paddedLen);
  msg.copy(buf); buf[msg.length] = 0x80;
  buf.writeBigUInt64LE(bitLen, paddedLen - 8);
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  const F = (x, y, z) => (x & y) | (~x & z);
  const G = (x, y, z) => (x & y) | (x & z) | (y & z);
  const H = (x, y, z) => x ^ y ^ z;
  const rol = (x, s) => ((x << s) | (x >>> (32 - s))) >>> 0;
  const add = (...xs) => xs.reduce((n, x) => (n + x) >>> 0, 0);
  for (let off = 0; off < paddedLen; off += 64) {
    const x = Array.from({ length: 16 }, (_, i) =>
      buf.readUInt32LE(off + i * 4));
    const aa = a, bb = b, cc = c, dd = d;
    const round = (fn, order, shifts, k = 0) => {
      const regs = [a, b, c, d];
      for (let i = 0; i < 16; i++) {
        const idx = (16 - i) % 4;
        const others = [regs[(idx + 1) % 4], regs[(idx + 2) % 4],
          regs[(idx + 3) % 4]];
        regs[idx] = rol(add(regs[idx], fn(...others), x[order[i]], k),
          shifts[i % 4]);
      }
      [a, b, c, d] = regs;
    };
    round(F, [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], [3,7,11,19]);
    round(G, [0,4,8,12,1,5,9,13,2,6,10,14,3,7,11,15],
      [3,5,9,13], 0x5a827999);
    round(H, [0,8,4,12,2,10,6,14,1,9,5,13,3,11,7,15],
      [3,9,11,15], 0x6ed9eba1);
    a = add(a, aa); b = add(b, bb); c = add(c, cc); d = add(d, dd);
  }
  const out = Buffer.alloc(16);
  [a, b, c, d].forEach((v, i) => out.writeUInt32LE(v >>> 0, i * 4));
  return out;
}

function securityBuffer(data, offset) {
  const b = Buffer.alloc(8);
  b.writeUInt16LE(data.length, 0);
  b.writeUInt16LE(data.length, 2);
  b.writeUInt32LE(offset, 4);
  return b;
}
export function parsePrincipal(username) {
  const raw = String(username || "").trim();
  if (raw.includes("\\")) {
    const [domain, user] = raw.split("\\", 2);
    return { domain: domain.toUpperCase(), user };
  }
  if (raw.includes("@")) {
    const [user, domain] = raw.split("@", 2);
    return { domain: domain.toUpperCase(), user };
  }
  return { domain: "", user: raw };
}
export function ntlmType1() {
  const head = Buffer.alloc(32);
  head.write("NTLMSSP\0", 0, "ascii");
  head.writeUInt32LE(1, 8);
  head.writeUInt32LE(FLAGS, 12);
  head.set(securityBuffer(Buffer.alloc(0), 32), 16);
  head.set(securityBuffer(Buffer.alloc(0), 32), 24);
  return head.toString("base64");
}
export function parseNtlmType2(token) {
  const buf = Buffer.from(String(token || ""), "base64");
  if (buf.length < 48 || buf.subarray(0, 8).toString("ascii") !== "NTLMSSP\0" ||
      buf.readUInt32LE(8) !== 2)
    throw Error("WinRM server returned an invalid NTLM Type 2 challenge");
  const targetLen = buf.readUInt16LE(40);
  const targetOff = buf.readUInt32LE(44);
  return { flags: buf.readUInt32LE(20),
    challenge: buf.subarray(24, 32),
    targetInfo: buf.subarray(targetOff, targetOff + targetLen) };
}
export function ntlmType3({ username, password, type2,
  clientChallenge = crypto.randomBytes(8), now = Date.now(),
  workstation = "VIRGO" }) {
  const { domain, user } = parsePrincipal(username);
  const ntHash = md4(u16(password));
  const ntowf = hmacMd5(ntHash, u16(user.toUpperCase() + domain));
  const filetime = BigInt(now) * 10000n + 116444736000000000n;
  const blob = Buffer.alloc(28 + type2.targetInfo.length + 4);
  blob[0] = 1; blob[1] = 1;
  blob.writeBigUInt64LE(filetime, 8);
  clientChallenge.copy(blob, 16);
  type2.targetInfo.copy(blob, 28);
  const proof = hmacMd5(ntowf, Buffer.concat([type2.challenge, blob]));
  const ntResponse = Buffer.concat([proof, blob]);
  const lmResponse = Buffer.concat([
    hmacMd5(ntowf, Buffer.concat([type2.challenge, clientChallenge])),
    clientChallenge]);
  const fields = [lmResponse, ntResponse, u16(domain), u16(user),
    u16(workstation), Buffer.alloc(0)];
  const head = Buffer.alloc(64);
  head.write("NTLMSSP\0", 0, "ascii");
  head.writeUInt32LE(3, 8);
  let offset = 64;
  fields.forEach((data, i) => {
    head.set(securityBuffer(data, offset), 12 + i * 8);
    offset += data.length;
  });
  head.writeUInt32LE(FLAGS, 60);
  return Buffer.concat([head, ...fields]).toString("base64");
}

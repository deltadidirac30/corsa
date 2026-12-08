// Cifra il file dati in chiaro per l'app.
// Uso: node tools/cifra.mjs <dati.json> <file-password> [uscita]
// Uscita predefinita: data/dati.enc.json (accanto a questo script, nel repo).
// Se l'uscita esiste già, riusa sale e iterazioni: così sul telefono la chiave
// già calcolata resta valida e l'app si apre subito.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const [, , inPath, pwPath, outArg] = process.argv;
if (!inPath || !pwPath) {
  console.error('Uso: node tools/cifra.mjs <dati.json> <file-password> [uscita]');
  process.exit(1);
}
const outPath = outArg || join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'dati.enc.json');
const ITER = 300000;
const { subtle } = globalThis.crypto;
const b64 = (u8) => Buffer.from(u8).toString('base64');

const text = readFileSync(inPath, 'utf8');
JSON.parse(text); // fallisce subito se il JSON non è valido
const password = readFileSync(pwPath, 'utf8').trim();
if (password.length < 12) throw new Error('Password troppo corta');

let salt = crypto.getRandomValues(new Uint8Array(16));
let iter = ITER;
if (existsSync(outPath)) {
  try {
    const old = JSON.parse(readFileSync(outPath, 'utf8'));
    salt = new Uint8Array(Buffer.from(old.salt, 'base64'));
    iter = old.iter;
  } catch { /* file non valido: nuovo sale */ }
}

const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text)));

// verifica: decifra di nuovo
const back = new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv }, key, ct));
if (back !== text) throw new Error('Verifica fallita');

writeFileSync(outPath, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), ct: b64(ct) }) + '\n');
console.log(`Cifrato ${text.length} caratteri in ${outPath}`);

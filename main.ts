import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Fastest log secret redactor.
//
// The input is valid UTF-8 and every character the three patterns can
// match is ASCII, so the whole job runs on the raw bytes held in a
// latin1 string: one char per byte, non-ASCII bytes pass through
// untouched, and writing latin1 reproduces every unmatched byte
// exactly. That skips a UTF-8 decode/encode round trip and keeps the
// string one-byte, which the regex engine scans faster.
//
// Pass order is the brief's: keys, then emails on the key-redacted
// text, then cards on the result. Each pass sees what the earlier
// passes wrote, exactly like the three reference replace calls.
//
// Keys and cards use regex replace with patterns that are the brief's
// written out longhand (twelve explicit tail characters instead of
// {12,}, four explicit digits instead of \d{4}); the language each
// pattern matches is unchanged, only the engine's bookkeeping is
// smaller.
//
// Emails are the expensive pass as a regex: the local-part and domain
// classes overlap the surrounding log text, so the engine backtracks
// through long word runs at almost every position. Instead this pass
// anchors on '@' with indexOf and works out the one match the regex
// could make around it:
//   - the local part is the maximal run of local characters ending
//     just before the '@', never reaching back past the end of the
//     previous match (the regex resumes there);
//   - the domain is the maximal run of domain characters after the
//     '@', and greedy backtracking picks the rightmost dot in that
//     run that has at least one domain character before it and at
//     least two letters after it; the match ends after the full
//     letter run following that dot.
// An '@' whose neighbourhood fits neither side makes no match, and
// the search moves to the next '@': no match can start earlier and
// use a later '@', because a local part cannot contain '@', and no
// match starting inside this local run can succeed where the whole
// run failed, since it would share the same '@' and domain.
// redact-begin
const T = new Uint8Array(256); // 1 = email local, 2 = email domain, 4 = letter
for (let c = 0; c < 256; c++) {
  const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const digit = c >= 48 && c <= 57;
  if (letter || digit || c === 46 || c === 95 || c === 37 || c === 43 || c === 45) T[c] |= 1;
  if (letter || digit || c === 46 || c === 45) T[c] |= 2;
  if (letter) T[c] |= 4;
}

function redact(s) {
  s = s.replace(/(?:[sp]k|mfk)_[-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w]*/g, '[KEY]');
  const n = s.length;
  let pos = 0, last = 0, parts = null;
  for (;;) {
    const a = s.indexOf('@', pos);
    if (a < 0) break;
    if (a === last || !(T[s.charCodeAt(a - 1)] & 1)) { pos = a + 1; continue; }
    let e = a + 1, dot = -1, c;
    while (e < n && (T[c = s.charCodeAt(e)] & 2)) {
      if (c === 46 && e > a + 1 && e + 2 < n &&
          (T[s.charCodeAt(e + 1)] & 4) && (T[s.charCodeAt(e + 2)] & 4)) dot = e;
      e++;
    }
    if (dot < 0) { pos = a + 1; continue; }
    let end = dot + 3;
    while (end < n && (T[s.charCodeAt(end)] & 4)) end++;
    let start = a - 1;
    while (start > last && (T[s.charCodeAt(start - 1)] & 1)) start--;
    (parts ??= []).push(s.slice(last, start), '[EMAIL]');
    last = end;
    pos = end;
  }
  if (parts) {
    parts.push(s.slice(last));
    s = parts.join('');
  }
  return s.replace(/\b\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d\b/g, '[CARD]');
}
// redact-end

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const text = readFileSync(inDir + '/' + name, 'latin1');
writeFileSync(outDir + '/' + name.slice(0, -3) + '.out', redact(text), 'latin1');

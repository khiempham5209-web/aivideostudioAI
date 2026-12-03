/**
 * Speech text preparation — the "bảng quy ước cách đọc" (pronunciation
 * convention table) applied to text BEFORE it reaches any TTS engine.
 *
 * Why this exists: every engine in this app (Piper, VieNeu, Edge, …) is
 * fed raw text and reads it with single-language Vietnamese phonetics.
 * None of them know that "TPCN" should be spelled out letter by letter,
 * that "AI" is said "ây ai", or that "sale" is English. This layer is the
 * one shared place that teaches them, so a fix here fixes the web build,
 * the desktop exe, and every voice at once. It is deliberately
 * conservative — it only rewrites clear-cut tokens:
 *
 *   1. A curated exception dictionary for all-caps tokens (expansions and
 *      agreed readings: TPHCM → "thành phố Hồ Chí Minh", AI → "ây ai").
 *   2. Any other all-caps ASCII token of 2+ letters is spelled out with
 *      Vietnamese letter names (TPCN → "tê pê cê nờ") — the owner's
 *      requested default for Vietnamese abbreviations.
 *   3. Dotted abbreviations are the owner's explicit marker: writing
 *      "C.A" (all-caps, dots between letters) means "read this as an
 *      abbreviation" and is spelled with ENGLISH letter names
 *      (C.A → "xi ây", A.I → "ây ai"). Only all-caps dotted forms count,
 *      so Vietnamese dotted abbreviations like "v.v" stay untouched.
 *   4. A tiny respell list for common English sales words in lowercase
 *      (sale → "seo"). Every entry was checked to NOT be a Vietnamese
 *      word, so normal Vietnamese text is never rewritten by this tier.
 *
 * Everything else — normal sentences, capitalized words, all-caps words
 * WITH Vietnamese diacritics ("GIẢM GIÁ"), numbers, punctuation — passes
 * through untouched. Subtitles/script files are unaffected: clients only
 * ever write empty placeholder .srt files, and script.txt is written
 * from the original scene text elsewhere.
 *
 * The owner can turn the whole layer off in Settings
 * (user_settings.speech_normalize); SPEECH_NORMALIZE=0 forces it off
 * server-wide.
 */

export const LETTER_NAMES: Record<string, string> = {
  A: "a", B: "bê", C: "cê", D: "đê", E: "e", F: "ép", G: "gờ", H: "hắt",
  I: "i", J: "giê", K: "ca", L: "lờ", M: "mờ", N: "nờ", O: "o", P: "pê",
  Q: "quy", R: "rờ", S: "ét", T: "tê", U: "u", V: "vê", W: "vê kép",
  X: "ích", Y: "i", Z: "dét",
};

/** All-caps token → how it should actually be spoken. Wins over spelling. */
export const SPEECH_EXCEPTIONS: Record<string, string> = {
  AI: "ây ai",
  CA: "ca",
  IT: "ai ti",
  TPHCM: "thành phố Hồ Chí Minh",
  "VNĐ": "việt nam đồng",
  VND: "việt nam đồng",
  USD: "đô la Mỹ",
  COD: "cốt",
  CSKH: "chăm sóc khách hàng",
  SALE: "seo",
  HOT: "hót",
  OK: "ô kê",
  NEW: "niu",
  SHIP: "síp",
  SIZE: "sai",
  FREE: "phờ ri",
  FREESHIP: "miễn phí giao hàng",
  TOPGIA: "tốp gia",
};

/** Lowercase English sales words → Vietnamese-style respelling. */
export const LOWERCASE_RESPELL: Record<string, string> = {
  sale: "seo",
  combo: "com bo",
  ship: "síp",
  free: "phờ ri",
  freeship: "miễn phí giao hàng",
  online: "on lai",
  hot: "hót",
  new: "niu",
  size: "sai",
  shop: "sốp",
};

export function spellAbbreviation(word: string): string {
  return [...word].map((ch) => LETTER_NAMES[ch] ?? ch.toLowerCase()).join(" ");
}

/** English letter names as Vietnamese speakers say them — used only for
 *  dotted abbreviations (C.A → "xi ây"), the owner's explicit marker. */
export const ENGLISH_LETTER_NAMES: Record<string, string> = {
  A: "ây", B: "bi", C: "xi", D: "đi", E: "i", F: "ép", G: "di", H: "ếch",
  I: "ai", J: "dây", K: "kây", L: "eo", M: "em", N: "en", O: "âu", P: "pi",
  Q: "kiu", R: "a", S: "ét", T: "ti", U: "iu", V: "vi", W: "đáp liu",
  X: "ếch xì", Y: "oai", Z: "di",
};

export function spellAbbreviationEnglish(word: string): string {
  return [...word].map((ch) => ENGLISH_LETTER_NAMES[ch] ?? ch.toLowerCase()).join(" ");
}

export function normalizeTextForSpeech(input: string): string {
  const text = input.normalize("NFC");
  return text.replace(/\b[A-Za-z](?:\.[A-Za-z])+\b|[\p{L}]+/gu, (token) => {
    if (token.includes(".")) {
      if (token !== token.toUpperCase()) return token;
      return spellAbbreviationEnglish(token.replace(/\./g, "").toUpperCase());
    }
    if (token.length >= 2 && token === token.toUpperCase()) {
      const exception = SPEECH_EXCEPTIONS[token];
      if (exception) return exception;
      if (/^[A-Z]+$/.test(token)) return spellAbbreviation(token);
      return token;
    }
    if (token === token.toLowerCase()) {
      const respell = LOWERCASE_RESPELL[token];
      if (respell) return respell;
    }
    return token;
  });
}

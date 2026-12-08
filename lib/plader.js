// Normalisering og udtræk af nummerplader fra fritekst.

/** "ej 80 002" -> "EJ80002" */
function normaliser(plade) {
  return String(plade || "")
    .toUpperCase()
    .replace(/[^A-Z0-9ÆØÅ]/g, "");
}

/** "EJ80002" -> "EJ 80 002" (dansk visning), ellers uændret */
function formater(plade) {
  const p = normaliser(plade);
  if (/^[A-ZÆØÅ]{2}\d{5}$/.test(p)) return `${p.slice(0, 2)} ${p.slice(2, 4)} ${p.slice(4)}`;
  if (/^[A-ZÆØÅ]{2}\d{4}$/.test(p)) return `${p.slice(0, 2)} ${p.slice(2)}`;
  return p;
}

/**
 * Finder plade-lignende ord i en tekst, fx
 * "Meilby transport ej80002-fa3601(10-24)" -> ["EJ80002", "FA3601"].
 * Dansk format er 2 bogstaver + 4-5 cifre (evt. med mellemrum).
 * Udenlandske plader (fx tyske/polske) fanges som 1-3 bogstaver + 3-5 cifre
 * eller blandede tokens på 5-8 tegn med både bogstaver og tal.
 */
function udtraek(tekst) {
  if (!tekst) return [];
  const s = String(tekst).toUpperCase();
  const fundet = new Set();
  // Dansk: to bogstaver efterfulgt af 4-5 cifre, mellemrum tilladt.
  const dk = /(?<![A-ZÆØÅ0-9])([A-ZÆØÅ]{2})\s?(\d{2})\s?(\d{2,3})(?![0-9])/g;
  let m;
  while ((m = dk.exec(s))) fundet.add(m[1] + m[2] + m[3]);
  // Generisk: tokens med både bogstaver og cifre, 5-8 tegn.
  for (const tok of s.split(/[^A-Z0-9ÆØÅ]+/)) {
    if (tok.length >= 5 && tok.length <= 8 && /[A-ZÆØÅ]/.test(tok) && /\d/.test(tok)) {
      // Undgå ordrenumre o.l. der kun har ét bogstav til sidst ("230596A") og datoer.
      if (/^\d+[A-Z]$/.test(tok)) continue;
      fundet.add(tok);
    }
  }
  return [...fundet];
}

module.exports = { normaliser, formater, udtraek };

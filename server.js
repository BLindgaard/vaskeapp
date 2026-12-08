// Pladescanner til vaskehallen: scan nummerplade -> find/opret kunde i Xena -> opret salgsordre.
// Kører på Node 18+ uden eksterne pakker.
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { lavXena } = require("./lib/xena");
const { lavIndeks } = require("./lib/pladeindeks");
const { lavAflaeser } = require("./lib/aflaes");
const { normaliser, formater } = require("./lib/plader");
const { startMockXena } = require("./lib/mock-xena");

const env = process.env;
const PORT = +env.PORT || 3000;
const VARER = JSON.parse(fs.readFileSync(path.join(__dirname, env.VARER_FIL || "varer.json"), "utf8"));
const OFFENTLIG = path.join(__dirname, "public");

async function start() {
  const demoXena = !env.XENA_API_KEY;
  const demoAflaes = !env.ANTHROPIC_API_KEY;
  let xenaUrl = env.XENA_URL || "https://my.xena.biz";
  let mock = null;
  if (demoXena) {
    mock = await startMockXena({ fiscalId: env.XENA_FISCAL_ID || "70661" });
    xenaUrl = mock.url;
    console.log(`DEMO: ingen XENA_API_KEY – bruger en falsk Xena med eksempeldata.`);
  }
  const pin = env.APP_PIN || (demoXena ? "1234" : null);
  if (!pin) throw new Error("APP_PIN skal være sat, når appen er koblet på Xena.");
  const hemmelighed = env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

  const xena = lavXena({
    baseUrl: xenaUrl,
    apiKey: env.XENA_API_KEY || "demo",
    fiscalId: env.XENA_FISCAL_ID || "70661",
    toerKoersel: env.XENA_TOERKOERSEL === "1",
  });
  const indeks = lavIndeks({ xena, maksOrdrer: +env.INDEKS_MAKS_ORDRER || 1500 });
  const aflaes = lavAflaeser({ apiKey: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL || "claude-sonnet-5-5", demo: demoAflaes });

  indeks.genopbyg();
  setInterval(() => indeks.genopbyg(), (+env.INDEKS_MINUTTER || 60) * 60 * 1000).unref();

  // ---------- varer: varenr -> Xena-id ----------
  const vareIdCache = new Map();
  async function vareId(v) {
    if (v.xenaId) return v.xenaId;
    if (vareIdCache.has(v.varenr)) return vareIdCache.get(v.varenr);
    const id = await xena.vareId(v.varenr);
    if (!id) throw new Error(`Varenummer ${v.varenr} blev ikke fundet i Xena. Ret varer.json.`);
    vareIdCache.set(v.varenr, id);
    return id;
  }

  // ---------- login ----------
  const sign = (s) => crypto.createHmac("sha256", hemmelighed).update(s).digest("base64url");
  const lavCookie = () => { const udl = String(Date.now() + 1000 * 60 * 60 * 24 * 30); return `${udl}.${sign(udl)}`; };
  function erLoggetInd(req) {
    const c = (req.headers.cookie || "").split(/;\s*/).find((x) => x.startsWith("vh="));
    if (!c) return false;
    const [udl, sig] = c.slice(3).split(".");
    if (!udl || !sig || +udl < Date.now()) return false;
    const a = Buffer.from(sig), b = Buffer.from(sign(udl));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const forsoeg = new Map();

  // ---------- hjælpere ----------
  const json = (res, kode, data, ekstra = {}) => {
    res.writeHead(kode, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...ekstra });
    res.end(JSON.stringify(data));
  };
  async function laesBody(req, maks = 12 * 1024 * 1024) {
    let n = 0; const dele = [];
    for await (const c of req) { n += c.length; if (n > maks) throw Object.assign(new Error("For stor forespørgsel"), { kode: 413 }); dele.push(c); }
    const s = Buffer.concat(dele).toString("utf8");
    return s ? JSON.parse(s) : {};
  }
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

  function kundeUdsnit(p) {
    const a = p.Address || p.InvoiceAddress || {};
    return {
      id: p.Id, navn: p.Name || p.DisplayName || "",
      nummer: p.PartnerNumber || p.Number || p.Id,
      adresse: [a.Street, [a.Zip, a.City].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      note: [p.Note, p.Attention].filter(Boolean).join(" · "),
    };
  }

  // ---------- ruter ----------
  async function api(req, res, url) {
    const r = `${req.method} ${url.pathname}`;

    if (r === "POST /api/login") {
      const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress;
      const f = forsoeg.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - f.t > 15 * 60 * 1000) { f.n = 0; f.t = Date.now(); }
      if (f.n >= 10) return json(res, 429, { fejl: "For mange forsøg. Vent 15 minutter." });
      const { pin: p } = await laesBody(req);
      const ok = typeof p === "string" && p.length === pin.length && crypto.timingSafeEqual(Buffer.from(p), Buffer.from(pin));
      if (!ok) { f.n++; forsoeg.set(ip, f); return json(res, 401, { fejl: "Forkert kode." }); }
      forsoeg.delete(ip);
      const sikker = (req.headers["x-forwarded-proto"] || "").includes("https") ? "; Secure" : "";
      return json(res, 200, { ok: true }, { "Set-Cookie": `vh=${lavCookie()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${sikker}` });
    }

    if (r === "GET /api/session") {
      return json(res, 200, {
        loggetInd: erLoggetInd(req), demo: demoXena, demoAflaes, toerKoersel: env.XENA_TOERKOERSEL === "1",
        varer: VARER, indeks: indeks.status(),
      });
    }

    if (!erLoggetInd(req)) return json(res, 401, { fejl: "Log ind først." });

    if (r === "POST /api/aflaes") {
      const { billede } = await laesBody(req);
      const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(billede || "");
      if (!m) return json(res, 400, { fejl: "Billedet mangler eller har et ukendt format." });
      const svar = await aflaes(m[2], m[1]);
      const plader = svar.plader.map((p) => ({
        plade: normaliser(p.plade), visning: formater(p.plade), land: p.land || "DK", sikkerhed: p.sikkerhed || "middel",
        kunder: indeks.find(p.plade),
      }));
      return json(res, 200, { plader, note: svar.note, indeks: indeks.status() });
    }

    if (r === "GET /api/plade") {
      const p = url.searchParams.get("p") || "";
      return json(res, 200, { plade: normaliser(p), visning: formater(p), kunder: indeks.find(p) });
    }

    if (r === "GET /api/soeg") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2) return json(res, 200, { kunder: [] });
      let liste = await xena.soegPartnere(q);
      if (liste === null) liste = indeks.soegNavn(q);
      return json(res, 200, { kunder: liste.slice(0, 25).map(kundeUdsnit) });
    }

    let m;
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/kunde\/(\d+)$/))) {
      return json(res, 200, kundeUdsnit(await xena.partner(+m[1])));
    }

    if (r === "POST /api/kunde") {
      const k = await laesBody(req);
      if (!k.navn || !k.navn.trim()) return json(res, 400, { fejl: "Kunden skal have et navn." });
      const p = await xena.opretKunde(k);
      if (!p?.Id) return json(res, 502, { fejl: "Xena oprettede kunden, men returnerede intet kundenummer." });
      return json(res, 200, kundeUdsnit({ Name: k.navn, Address: { Street: k.adresse, Zip: k.postnr, City: k.by }, ...p }));
    }

    if (r === "POST /api/ordre") {
      const o = await laesBody(req);
      const vask = VARER.vask.find((v) => v.varenr === o.vask);
      if (!o.partnerId) return json(res, 400, { fejl: "Vælg en kunde først." });
      if (!vask) return json(res, 400, { fejl: "Vælg en vasketype." });
      const plader = (o.plader || []).map(normaliser).filter(Boolean);
      const antal = Math.max(1, Math.min(99, +o.antal || 1));
      const tilvalg = VARER.tilvalg.filter((v) => (o.tilvalg || []).includes(v.varenr));
      const linjer = [vask, ...VARER.altid, ...tilvalg];

      // Slå alle varer op FØR ordren oprettes, så vi ikke efterlader en halv ordre.
      const ider = await Promise.all(linjer.map(vareId));

      const dato = new Date().toLocaleDateString("da-DK", { timeZone: "Europe/Copenhagen", day: "2-digit", month: "2-digit", year: "numeric" });
      const pladetekst = plader.map((p) => p.toLowerCase()).join("-");
      const internNote = [`Pladescanner ${dato}`, plader.length ? `plader: ${plader.map(formater).join(", ")}` : null, o.note || null].filter(Boolean).join(" · ");

      const ordre = await xena.opretOrdre({ partnerId: +o.partnerId, internNote });
      const ordreId = ordre.Id;
      const advarsler = [];
      try {
        const opgaver = ordre._toerkoersel ? [{ Id: ordreId + 1 }] : await xena.opgaver(ordreId);
        const opgave = opgaver[0];
        if (!opgave) throw new Error("Ordren blev oprettet uden opgave.");
        try {
          await xena.saetOpgaveTekst(opgave, [`Vask ${dato}`, o.partnerNavn, pladetekst].filter(Boolean).join(" "));
        } catch (e) {
          advarsler.push(`Opgaveteksten kunne ikke sættes (${e.message}). Pladerne står i ordrens interne note.`);
        }
        for (let i = 0; i < linjer.length; i++) {
          await xena.tilfoejLinje({ opgaveId: opgave.Id, vareId: ider[i], antal });
        }
      } catch (e) {
        return json(res, 502, { fejl: `Ordren blev oprettet i Xena, men ikke færdig: ${e.message}. Åbn ordren i Xena og ret den.`, ordreId, ordrenummer: ordre.OrderNumber });
      }
      if (plader.length) indeks.laer(+o.partnerId, o.partnerNavn, plader);
      return json(res, 200, {
        ok: true, ordreId, ordrenummer: ordre.OrderNumber || ordreId, toerKoersel: !!ordre._toerkoersel, advarsler,
        linjer: linjer.map((v) => ({ varenr: v.varenr, tekst: v.tekst, antal })),
      });
    }

    if (r === "POST /api/indeks") return json(res, 200, await indeks.genopbyg());

    if (r === "GET /api/diagnose") {
      const test = async (navn, fn) => { try { return { navn, ok: true, svar: await fn() }; } catch (e) { return { navn, ok: false, fejl: e.message }; } };
      const resultat = [];
      let foersteOrdre = null;
      resultat.push(await test("Hent ordreliste (GET /Order)", async () => { const l = await xena.ordrer(0, 5); foersteOrdre = l[0]; return { antal: l.length, eksempelFelter: l[0] ? Object.keys(l[0]) : [] }; }));
      if (foersteOrdre) resultat.push(await test("Hent opgaver på ordre", async () => { const l = await xena.opgaver(foersteOrdre.Id); return { antal: l.length, eksempelFelter: l[0] ? Object.keys(l[0]) : [] }; }));
      if (foersteOrdre?.PartnerId) resultat.push(await test("Hent kunde (GET /Partner/{id})", async () => kundeUdsnit(await xena.partner(foersteOrdre.PartnerId))));
      resultat.push(await test("Søg kunde på navn (GET /Partner?Search=)", async () => { const l = await xena.soegPartnere("a"); return l === null ? "Ikke understøttet – appen søger i stedet blandt kunder fra tidligere ordrer" : { antal: l.length }; }));
      for (const v of [...VARER.vask, ...VARER.altid, ...VARER.tilvalg]) {
        resultat.push(await test(`Find vare ${v.varenr}`, async () => ({ xenaId: await vareId(v) })));
      }
      return json(res, 200, { xena: xena.rod.replace(/\/Api\/.*/, ""), demo: demoXena, indeks: indeks.status(), resultat, bemaerk: "Skrive-kald (opret ordre, opgavetekst, linjer) testes ikke her. Prøv med XENA_TOERKOERSEL=1 og derefter én rigtig testordre." });
    }

    return json(res, 404, { fejl: "Ukendt adresse." });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://lokal");
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      let fil = path.normalize(path.join(OFFENTLIG, url.pathname === "/" ? "index.html" : url.pathname));
      if (!fil.startsWith(OFFENTLIG) || !fs.existsSync(fil) || fs.statSync(fil).isDirectory()) fil = path.join(OFFENTLIG, "index.html");
      res.writeHead(200, { "Content-Type": MIME[path.extname(fil)] || "application/octet-stream", "Cache-Control": "no-cache" });
      fs.createReadStream(fil).pipe(res);
    } catch (e) {
      console.error(e);
      json(res, e.kode || 500, { fejl: e.message || "Ukendt fejl" });
    }
  });
  server.listen(PORT, () => console.log(`Pladescanner kører på http://localhost:${PORT}${demoXena ? "  (demo, kode 1234)" : ""}`));
  return { server, mock, indeks };
}

if (require.main === module) start().catch((e) => { console.error(e.message); process.exit(1); });
module.exports = { start };

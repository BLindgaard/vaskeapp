// Holder styr på hvilke plader der hører til hvilke kunder,
// ved at læse plader ud af teksten på tidligere ordrer i Xena.
const { normaliser, udtraek } = require("./plader");

function alleTekster(obj, ud = [], dybde = 0) {
  if (obj == null || dybde > 4) return ud;
  if (typeof obj === "string") ud.push(obj);
  else if (Array.isArray(obj)) obj.forEach((v) => alleTekster(v, ud, dybde + 1));
  else if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      // Adresser, mails og id'er indeholder aldrig plader og giver kun støj.
      if (/address|street|zip|city|email|phone|url|guid|key|token/i.test(k)) continue;
      alleTekster(v, ud, dybde + 1);
    }
  }
  return ud;
}

const partnerIdFra = (o) => o.PartnerId ?? o.Partner?.Id ?? o.CustomerId ?? null;
const partnerNavnFra = (o) => o.PartnerName ?? o.Partner?.Name ?? o.PartnerDisplayName ?? o.CustomerName ?? null;
const datoFra = (o) => o.Date ?? o.OrderDate ?? o.CreatedDate ?? o.Created ?? null;

function lavIndeks({ xena, maksOrdrer = 1500, samtidige = 5, log = console }) {
  let plader = new Map();   // plade -> Map(partnerId -> { antal, senest })
  let partnere = new Map(); // partnerId -> navn
  let status = { klar: false, ordrer: 0, plader: 0, sidst: null, fejl: null, igang: false };

  function registrer(pMap, partnerId, plade, dato) {
    if (!pMap.has(plade)) pMap.set(plade, new Map());
    const m = pMap.get(plade);
    const e = m.get(partnerId) || { antal: 0, senest: null };
    e.antal++;
    if (dato && (!e.senest || String(dato) > String(e.senest))) e.senest = dato;
    m.set(partnerId, e);
  }

  async function genopbyg() {
    if (status.igang) return status;
    status.igang = true;
    const nyePlader = new Map();
    const nyePartnere = new Map(partnere);
    let antalOrdrer = 0;
    try {
      const ordrer = [];
      for (let side = 0; ordrer.length < maksOrdrer; side++) {
        const s = await xena.ordrer(side, 100);
        ordrer.push(...s);
        if (s.length < 100) break;
      }
      const koe = ordrer.slice(0, maksOrdrer);
      antalOrdrer = koe.length;

      async function behandl(o) {
        const pid = partnerIdFra(o);
        if (pid == null) return;
        const navn = partnerNavnFra(o);
        if (navn) nyePartnere.set(pid, navn);
        const tekster = alleTekster(o);
        try {
          for (const t of await xena.opgaver(o.Id)) tekster.push(...alleTekster(t));
        } catch (e) {
          log.warn?.(`Kunne ikke hente opgaver for ordre ${o.Id}: ${e.message}`);
        }
        const fundne = new Set(tekster.flatMap(udtraek));
        for (const p of fundne) registrer(nyePlader, pid, p, datoFra(o));
      }

      for (let i = 0; i < koe.length; i += samtidige) {
        await Promise.all(koe.slice(i, i + samtidige).map(behandl));
      }
      // Behold plader lært siden sidste opbygning, som Xena endnu ikke har givet os.
      for (const [p, m] of plader) for (const [pid, e] of m) {
        if (!nyePlader.get(p)?.has(pid)) {
          if (!nyePlader.has(p)) nyePlader.set(p, new Map());
          nyePlader.get(p).set(pid, e);
        }
      }
      plader = nyePlader;
      partnere = nyePartnere;
      status = { klar: true, ordrer: antalOrdrer, plader: plader.size, sidst: new Date().toISOString(), fejl: null, igang: false };
      log.info?.(`Pladeindeks: ${plader.size} plader fra ${antalOrdrer} ordrer`);
    } catch (e) {
      status = { ...status, fejl: e.message, igang: false };
      log.error?.(`Pladeindeks fejlede: ${e.message}`);
    }
    return status;
  }

  /** Kunder der har haft denne plade, mest brugte først. */
  function find(plade) {
    const p = normaliser(plade);
    const m = plader.get(p);
    if (!m) return [];
    return [...m.entries()]
      .map(([partnerId, e]) => ({ partnerId, navn: partnere.get(partnerId) || null, antal: e.antal, senest: e.senest }))
      .sort((a, b) => b.antal - a.antal || String(b.senest).localeCompare(String(a.senest)));
  }

  function laer(partnerId, navn, pladeliste) {
    if (navn) partnere.set(partnerId, navn);
    const nu = new Date().toISOString().slice(0, 10);
    for (const p of pladeliste) registrer(plader, partnerId, normaliser(p), nu);
    status.plader = plader.size;
  }

  /** Navnesøgning i de kunder vi kender fra ordrerne (bruges hvis Xena-søgning ikke findes). */
  function soegNavn(q) {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return [...partnere.entries()]
      .filter(([, n]) => n && n.toLowerCase().includes(s))
      .slice(0, 25)
      .map(([id, navn]) => ({ Id: id, Name: navn }));
  }

  return { genopbyg, find, laer, soegNavn, status: () => ({ ...status }) };
}

module.exports = { lavIndeks, alleTekster };

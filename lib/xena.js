// Al kommunikation med Xena samlet ét sted.
//
// Dokumenteret af Xena (dev.xena.biz):
//   Header  XenaApiKey: <nøgle>
//   Base    https://my.xena.biz/Api/Fiscal/{fiscalId}
//   POST /Partner/Search              opret/find kunde i ét kald
//   GET  /Partner/{id}
//   POST /Order                       { PartnerId, ContextType, InternalNote, CreateTask }
//   GET  /Order/{id}/OrderTask?...    -> { Entities: [...] }
//   POST /OrderLine                   { OrderTaskId }
//   PUT  /OrderLine/{id}              { ArticleId, Quantity, Description, ... }
//
// IKKE dokumenteret offentligt (gættet ud fra Xenas mønster og markeret "UVERIFICERET").
// Kør  GET /api/diagnose  efter opsætning for at se, om de virker med jeres nøgle:
//   GET  /Order?Page=&PageSize=       liste over ordrer
//   GET  /Partner?Search=             søg kunde på navn
//   GET  /Article?Search=             søg vare på varenummer
//   PUT  /OrderTask/{id}              opdatér opgavetekst

const STI = {
  ordreListe: (side, antal) => `/Order?ForceNoPaging=false&Page=${side}&PageSize=${antal}&ShowDeactivated=false`, // UVERIFICERET
  opgaver: (ordreId) => `/Order/${ordreId}/OrderTask?ForceNoPaging=true&Page=0&PageSize=100&ShowDeactivated=false`,
  partner: (id) => `/Partner/${id}`,
  partnerSoeg: (q) => `/Partner?ForceNoPaging=false&Page=0&PageSize=25&ShowDeactivated=false&Search=${encodeURIComponent(q)}`, // UVERIFICERET
  vareSoeg: (q) => `/Article?ForceNoPaging=false&Page=0&PageSize=50&ShowDeactivated=false&Search=${encodeURIComponent(q)}`, // UVERIFICERET
  opgave: (id) => `/OrderTask/${id}`, // UVERIFICERET
};

class XenaFejl extends Error {
  constructor(status, besked, sti) {
    super(besked);
    this.status = status;
    this.sti = sti;
  }
}

function lavXena({ baseUrl, apiKey, fiscalId, toerKoersel = false, log = console }) {
  const rod = `${baseUrl.replace(/\/$/, "")}/Api/Fiscal/${fiscalId}`;

  async function kald(metode, sti, body) {
    const res = await fetch(rod + sti, {
      method: metode,
      headers: {
        XenaApiKey: apiKey,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const tekst = await res.text();
    let data = null;
    try { data = tekst ? JSON.parse(tekst) : null; } catch { data = tekst; }
    if (!res.ok) {
      const besked = (data && (data.Message || data.message || data.error)) || `HTTP ${res.status}`;
      throw new XenaFejl(res.status, `Xena svarede ${res.status} på ${metode} ${sti}: ${besked}`, sti);
    }
    return data;
  }

  // Skriv-kald går gennem denne, så tørkørsel kan slå dem fra.
  let falskId = 900000;
  async function skriv(metode, sti, body) {
    if (toerKoersel) {
      log.info?.(`[tørkørsel] ${metode} ${sti} ${JSON.stringify(body)}`);
      return { Id: ++falskId, Entities: [], _toerkoersel: true };
    }
    return kald(metode, sti, body);
  }

  const entiteter = (d) => (Array.isArray(d) ? d : d?.Entities || d?.entities || []);

  return {
    rod,
    kald,

    async ordrer(side = 0, antal = 100) {
      return entiteter(await kald("GET", STI.ordreListe(side, antal)));
    },

    async opgaver(ordreId) {
      return entiteter(await kald("GET", STI.opgaver(ordreId)));
    },

    async partner(id) {
      return kald("GET", STI.partner(id));
    },

    /** Returnerer liste, eller null hvis Xena ikke understøtter søgningen. */
    async soegPartnere(q) {
      try {
        return entiteter(await kald("GET", STI.partnerSoeg(q)));
      } catch (e) {
        if (e.status === 404 || e.status === 405 || e.status === 400) return null;
        throw e;
      }
    },

    /** Find en vares interne id ud fra varenummeret. */
    async vareId(varenr) {
      const liste = entiteter(await kald("GET", STI.vareSoeg(varenr)));
      const lig = (v) => String(v.ArticleNumber ?? v.Number ?? v.Code ?? "").toLowerCase() === String(varenr).toLowerCase();
      const hit = liste.find(lig);
      return hit ? hit.Id : null;
    },

    /** Opret kunde. Felterne følger Xenas dokumenterede /Partner/Search. */
    async opretKunde(k) {
      return skriv("POST", "/Partner/Search", {
        Name: k.navn,
        PartnerType: "xena_partnertype_company",
        Email: k.email || null,
        OrgNumber: k.cvr || null,
        Street: k.adresse || null,
        Zip: k.postnr || null,
        City: k.by || null,
        CountryName: k.land || "DK",
        IsCustomer: true,
        SendInvite: false,
      });
    },

    async opretOrdre({ partnerId, internNote }) {
      return skriv("POST", "/Order", {
        PartnerId: partnerId,
        ContextType: "ContextType_Customer",
        InternalNote: internNote || null,
        CreateTask: true,
        OrderNumber: null,
        ProjectId: null,
      });
    },

    /** Sæt tekst på opgaven. Henter hele opgaven, ændrer feltet og sender den tilbage. */
    async saetOpgaveTekst(opgave, tekst) {
      return skriv("PUT", STI.opgave(opgave.Id), { ...opgave, Description: tekst });
    },

    async tilfoejLinje({ opgaveId, vareId, antal, tekst }) {
      const linje = await skriv("POST", "/OrderLine", { OrderTaskId: opgaveId });
      const body = { ...(linje && typeof linje === "object" ? linje : {}), ArticleId: vareId, Quantity: antal };
      if (tekst) body.Description = tekst;
      return skriv("PUT", `/OrderLine/${linje.Id}`, body);
    },
  };
}

module.exports = { lavXena, XenaFejl, STI };

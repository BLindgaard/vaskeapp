// En lille falsk Xena til demo og test. Svarer på de samme stier som lib/xena.js bruger.
const http = require("http");

function startMockXena({ port = 0, fiscalId = "70661" } = {}) {
  let naesteId = 1000;
  const partnere = [
    { Id: 10866, Name: "MEILBY TRANSPORT ApS", Note: "Att. 50% pris på alt af TruckCare Rental biler", Address: { Street: "Romdrupvej 97", Zip: "9270", City: "Klarup" } },
    { Id: 10412, Name: "Nordjysk Fragt A/S", Note: "", Address: { Street: "Havnevej 4", Zip: "9000", City: "Aalborg" } },
  ];
  const varer = [
    { Id: 501, ArticleNumber: "10", Description: "10 Vask af Trækker + Trailer", Price: 759 },
    { Id: 502, ArticleNumber: "53", Description: "Miljø Tillæg", Price: 85 },
    { Id: 503, ArticleNumber: "53b", Description: "EnergiTillæg", Price: 40 },
    { Id: 504, ArticleNumber: "24", Description: "24 Kemi tillæg B - (Norges Rens/Stål ALU)", Price: 295 },
  ];
  const ordrer = [
    { Id: 230596, OrderNumber: "230596", PartnerId: 10866, PartnerName: "MEILBY TRANSPORT ApS", Date: "2026-11-02", InternalNote: null },
    { Id: 230601, OrderNumber: "230601", PartnerId: 10412, PartnerName: "Nordjysk Fragt A/S", Date: "2026-11-04", InternalNote: null },
  ];
  const opgaver = [
    { Id: 7001, OrderId: 230596, Description: "Vask uge 45", Note: "Meilby transport ej80002-fa3601(10-24)" },
    { Id: 7002, OrderId: 230601, Description: "Vask CX 41 288 + trailer", Note: "" },
  ];
  const linjer = [];
  const log = [];

  const svar = (res, kode, data) => {
    res.writeHead(kode, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };

  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const data = body ? JSON.parse(body) : null;
    const url = new URL(req.url, "http://x");
    const rod = `/Api/Fiscal/${fiscalId}`;
    if (!url.pathname.startsWith(rod)) return svar(res, 404, { Message: "Ukendt fiscal" });
    if (!req.headers.xenaapikey) return svar(res, 401, { Message: "Mangler XenaApiKey" });
    const sti = url.pathname.slice(rod.length);
    const q = (url.searchParams.get("Search") || "").toLowerCase();
    log.push(`${req.method} ${sti}`);
    let m;

    if (req.method === "GET" && sti === "/Order") {
      const side = +url.searchParams.get("Page") || 0, antal = +url.searchParams.get("PageSize") || 100;
      return svar(res, 200, { Entities: ordrer.slice(side * antal, side * antal + antal) });
    }
    if (req.method === "GET" && (m = sti.match(/^\/Order\/(\d+)\/OrderTask$/)))
      return svar(res, 200, { Entities: opgaver.filter((o) => o.OrderId === +m[1]) });
    if (req.method === "GET" && sti === "/Partner")
      return svar(res, 200, { Entities: partnere.filter((p) => p.Name.toLowerCase().includes(q)) });
    if (req.method === "GET" && (m = sti.match(/^\/Partner\/(\d+)$/))) {
      const p = partnere.find((x) => x.Id === +m[1]);
      return p ? svar(res, 200, p) : svar(res, 404, { Message: "Findes ikke" });
    }
    if (req.method === "POST" && sti === "/Partner/Search") {
      const p = { Id: ++naesteId, Name: data.Name, Note: "", Address: { Street: data.Street, Zip: data.Zip, City: data.City } };
      partnere.push(p);
      return svar(res, 200, p);
    }
    if (req.method === "GET" && sti === "/Article")
      return svar(res, 200, { Entities: varer.filter((v) => v.ArticleNumber.toLowerCase().includes(q) || v.Description.toLowerCase().includes(q)) });
    if (req.method === "POST" && sti === "/Order") {
      const p = partnere.find((x) => x.Id === data.PartnerId);
      if (!p) return svar(res, 400, { Message: "Ukendt partner" });
      const o = { Id: ++naesteId, OrderNumber: String(230700 + naesteId % 100), PartnerId: p.Id, PartnerName: p.Name, Date: new Date().toISOString().slice(0, 10), InternalNote: data.InternalNote };
      ordrer.unshift(o);
      if (data.CreateTask) opgaver.push({ Id: ++naesteId, OrderId: o.Id, Description: "", Note: "" });
      return svar(res, 200, o);
    }
    if (req.method === "PUT" && (m = sti.match(/^\/OrderTask\/(\d+)$/))) {
      const t = opgaver.find((x) => x.Id === +m[1]);
      if (!t) return svar(res, 404, { Message: "Findes ikke" });
      Object.assign(t, data);
      return svar(res, 200, t);
    }
    if (req.method === "POST" && sti === "/OrderLine") {
      const l = { Id: ++naesteId, OrderTaskId: data.OrderTaskId };
      linjer.push(l);
      return svar(res, 200, l);
    }
    if (req.method === "PUT" && (m = sti.match(/^\/OrderLine\/(\d+)$/))) {
      const l = linjer.find((x) => x.Id === +m[1]);
      const v = varer.find((x) => x.Id === data.ArticleId);
      if (!l || !v) return svar(res, 400, { Message: "Ukendt linje eller vare" });
      Object.assign(l, data, { ArticleNumber: v.ArticleNumber, PriceEach: v.Price });
      return svar(res, 200, l);
    }
    svar(res, 404, { Message: `Mock kender ikke ${req.method} ${sti}` });
  });

  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({
    url: `http://127.0.0.1:${server.address().port}`,
    luk: () => server.close(),
    data: { partnere, ordrer, opgaver, linjer, log },
  })));
}

module.exports = { startMockXena };

// Kør: npm test   (starter appen i demo-tilstand mod den falske Xena)
const assert = require("assert");
const { udtraek, normaliser, formater } = require("../lib/plader");
const { fortolk } = require("../lib/aflaes");

(async () => {
  // Pladeudtræk fra rigtig ordretekst
  assert.deepStrictEqual(udtraek("Meilby transport ej80002-fa3601(10-24)").sort(), ["EJ80002", "FA3601"]);
  assert.deepStrictEqual(udtraek("Vask CX 41 288 + trailer"), ["CX41288"]);
  assert.deepStrictEqual(udtraek("Vask uge 45"), []);
  assert.deepStrictEqual(udtraek("230596-1 Vask uge 45"), []);
  assert.strictEqual(normaliser("ej 80 002"), "EJ80002");
  assert.strictEqual(formater("ej80002"), "EJ 80 002");
  assert.deepStrictEqual(fortolk('```json\n{"plader":[{"plade":"AB12345","land":"DK","sikkerhed":"høj"}],"note":""}\n```').plader[0].plade, "AB12345");

  // Hele flowet mod den falske Xena
  process.env.PORT = "0";
  delete process.env.XENA_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.APP_PIN;
  const { start } = require("../server");
  const { server, mock, indeks } = await start();
  await new Promise((r) => setTimeout(r, 300));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = "";
  const kald = async (metode, sti, body) => {
    const res = await fetch(base + sti, { method: metode, headers: { "Content-Type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: res.status, data: await res.json() };
  };

  assert.strictEqual((await kald("POST", "/api/aflaes", { billede: "x" })).status, 401, "kræver login");
  assert.strictEqual((await kald("POST", "/api/login", { pin: "0000" })).status, 401);
  assert.strictEqual((await kald("POST", "/api/login", { pin: "1234" })).status, 200);

  const tiny = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  const a = await kald("POST", "/api/aflaes", { billede: tiny });
  assert.strictEqual(a.status, 200);
  assert.strictEqual(a.data.plader[0].plade, "EJ80002");
  assert.strictEqual(a.data.plader[0].kunder[0].partnerId, 10866, "Meilby fundet ud fra pladen");
  assert.strictEqual(a.data.plader[0].kunder[0].navn, "MEILBY TRANSPORT ApS");

  const trailer = await kald("GET", "/api/plade?p=fa 3601");
  assert.strictEqual(trailer.data.kunder[0].partnerId, 10866);

  const k = await kald("GET", "/api/kunde/10866");
  assert.match(k.data.note, /50%/);
  assert.match(k.data.adresse, /Klarup/);

  const soeg = await kald("GET", "/api/soeg?q=nord");
  assert.strictEqual(soeg.data.kunder[0].navn, "Nordjysk Fragt A/S");

  const ny = await kald("POST", "/api/kunde", { navn: "Test Vognmand ApS", adresse: "Vej 1", postnr: "4600", by: "Køge" });
  assert.strictEqual(ny.status, 200); assert.ok(ny.data.id);

  const o = await kald("POST", "/api/ordre", { partnerId: ny.data.id, partnerNavn: "Test Vognmand ApS", plader: ["AB12345", "TR9988"], vask: "10", tilvalg: ["24"], antal: 1, note: "Chauffør Jens" });
  assert.strictEqual(o.status, 200, JSON.stringify(o.data));
  assert.deepStrictEqual(o.data.linjer.map((l) => l.varenr), ["10", "53", "53b", "24"]);
  assert.deepStrictEqual(o.data.advarsler, []);
  const ordre = mock.data.ordrer.find((x) => x.Id === o.data.ordreId);
  assert.match(ordre.InternalNote, /AB 12 345/);
  const opg = mock.data.opgaver.find((x) => x.OrderId === ordre.Id);
  assert.match(opg.Description, /ab12345-tr9988/);
  const lin = mock.data.linjer.filter((l) => l.OrderTaskId === opg.Id);
  assert.deepStrictEqual(lin.map((l) => l.ArticleNumber), ["10", "53", "53b", "24"]);

  // Pladen er lært med det samme, og overlever en genopbygning fra Xena
  assert.strictEqual((await kald("GET", "/api/plade?p=AB12345")).data.kunder[0].partnerId, ny.data.id);
  await kald("POST", "/api/indeks");
  assert.strictEqual((await kald("GET", "/api/plade?p=TR9988")).data.kunder[0].partnerId, ny.data.id);

  const fejl = await kald("POST", "/api/ordre", { partnerId: 10866, vask: "999" });
  assert.strictEqual(fejl.status, 400);

  const d = await kald("GET", "/api/diagnose");
  assert.ok(d.data.resultat.every((r) => r.ok), JSON.stringify(d.data.resultat, null, 1));

  console.log("Alle tests bestået. Indeks:", indeks.status());
  server.close(); mock.luk(); process.exit(0);
})().catch((e) => { console.error("TEST FEJLEDE:", e); process.exit(1); });

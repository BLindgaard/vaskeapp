# Pladescanner til vaskehallen

Medarbejderen tager et billede af lastbilens nummerplade med telefonen. Appen finder kunden i Xena ud fra pladen (eller opretter en ny kunde) og opretter en salgsordre med vask og tillæg.

## Sådan virker den

1. **Scan plade.** Billedet sendes til serveren, som aflæser pladen med Claude (billedgenkendelse). Trailerens plade kan scannes bagefter.
2. **Find kunde.** Serveren læser jævnligt jeres tidligere ordrer i Xena og finder plader i teksten, fx `Meilby transport ej80002-fa3601`. Har pladen været på en ordre før, foreslås den kunde. Ellers kan man søge kunden frem eller oprette en ny.
3. **Opret ordre.** Der oprettes én ny salgsordre pr. vask med:
   - den valgte vasketype (fx 10 Vask af Trækker + Trailer)
   - Miljø Tillæg (53) og EnergiTillæg (53b), som altid kommer med
   - eventuelle tilvalg (fx 24 Kemi tillæg B)

   Pladerne skrives i opgaveteksten og i ordrens interne note, så pladen genkendes næste gang.

Priser og rabatter sættes af Xena ud fra varen og kundens aftaler. Kundens note, fx "Att. 50% pris på alt af TruckCare Rental biler", vises i appen, så medarbejderen kan se den.

## Opsætning (ca. 30 minutter)

Appen er én Node-server uden eksterne pakker. Forslaget herunder bruger **Render.com** (server i Frankfurt, ca. 7 USD/md.). Alle andre steder, der kan køre Node 18 eller nyere, virker også.

### 1. Hent nøglerne

- **Xena API-nøgle:** I Xena: *Opsætning → Import/eksport af data → API-nøgler* (my.xena.biz/Fiscal/70661/FiscalSetup/ApiKeys). Opret en nøgle til "Pladescanner".
- **Claude API-nøgle** til pladeaflæsning: Opret en konto på console.anthropic.com og lav en API-nøgle. Hver aflæsning koster under 10 øre.
- **Kode til appen:** Find på en kode, fx 6 cifre, som medarbejderne skal bruge for at logge ind.

Del aldrig nøglerne på mail eller i chat. De skal kun ind i Render.

### 2. Læg koden på Render

1. Læg denne mappe i et (privat) GitHub-repository.
2. På render.com: *New → Blueprint*, og vælg repository'et. `render.yaml` sætter resten op.
3. Udfyld de hemmelige værdier, når Render spørger:

| Navn | Værdi |
|---|---|
| `XENA_API_KEY` | Nøglen fra Xena |
| `ANTHROPIC_API_KEY` | Claude-nøglen |
| `APP_PIN` | Koden til appen |

Render giver en adresse som `https://pladescanner.onrender.com`.

### 3. Tjek forbindelsen til Xena

Appen starter i **tørkørsel** (`XENA_TOERKOERSEL=1`). Den læser fra Xena, men skriver ikke noget.

1. Åbn adressen på telefonen, og log ind med koden.
2. Gå til `https://<jeres-adresse>/api/diagnose`. Siden viser, hvilke Xena-kald der virker med jeres nøgle (se "Hvad er ikke testet" herunder).
3. Scan en plade, du ved har været på en ordre før, og tjek at den rigtige kunde kommer frem.
4. Prøv at oprette en ordre. I tørkørsel skrives der ikke i Xena.

### 4. Gå i drift

Sæt `XENA_TOERKOERSEL` til `0` i Render, og opret én rigtig testordre. Tjek den i Xena: kunde, linjer, priser og opgavetekst. Slet den bagefter, hvis den ikke skal faktureres.

### 5. Læg appen på telefonens hjemmeskærm

- **iPhone:** Åbn adressen i Safari → Del → *Føj til hjemmeskærm*.
- **Android:** Åbn i Chrome → menu → *Føj til startskærm*.

## Varer

Varerne står i `varer.json`. Indtil videre er der kun én vasketype (10). Tilføj jeres andre vasketyper sådan her:

```json
"vask": [
  { "varenr": "10", "tekst": "Vask af Trækker + Trailer" },
  { "varenr": "11", "tekst": "Vask af Trækker solo" }
]
```

Varenummeret skal være det samme som i Xena. Appen finder selv varens interne id.

## Hvad er ikke testet mod den rigtige Xena

Appen er testet mod en kopi af Xena, der svarer som Xenas dokumentation beskriver. Nogle kald er ikke beskrevet i Xenas offentlige dokumentation og skal bekræftes med jeres nøgle:

| Funktion | Kald | Hvis det ikke virker |
|---|---|---|
| Læse tidligere ordrer (til pladesøgning) | `GET /Order` | Pladesøgningen virker ikke. Skal rettes |
| Søge kunde på navn | `GET /Partner?Search=` | Appen søger i stedet blandt kunder fra tidligere ordrer |
| Finde vare ud fra varenummer | `GET /Article?Search=` | Skriv varens id i `varer.json` som `"xenaId": 123456` |
| Skrive tekst på opgaven | `PUT /OrderTask/{id}` | Pladerne står stadig i ordrens interne note |

Alle Xena-kald ligger i `lib/xena.js` øverst i filen (`STI`), så de er nemme at rette. Det præcise kald kan findes ved at åbne siden i Xena, trykke F12 → *Network* → *Fetch/XHR* og se, hvad Xena selv sender.

Bemærk også: Xena har meddelt, at API-nøgler på sigt erstattes af OAuth. Når det sker, skal login-delen i `lib/xena.js` opdateres.

## Øvrige indstillinger

| Navn | Standard | Betydning |
|---|---|---|
| `XENA_FISCAL_ID` | `70661` | Jeres regnskabs-id i Xena |
| `XENA_TOERKOERSEL` | `0` | `1` = skriv intet i Xena |
| `INDEKS_MAKS_ORDRER` | `1500` | Antal tidligere ordrer, der læses for plader |
| `INDEKS_MINUTTER` | `60` | Hvor ofte plader læses fra Xena igen |
| `CLAUDE_MODEL` | `claude-sonnet-5-5` | Model til pladeaflæsning |
| `SESSION_SECRET` | tilfældig | Bruges til login-cookien. Sæt den fast, så folk ikke logges ud ved genstart |

## Prøv den lokalt

```
node server.js
```

Uden nøgler kører appen i **demo**. Den bruger en falsk Xena med eksempeldata (bl.a. MEILBY TRANSPORT og pladen EJ 80 002), og koden er `1234`. `npm test` kører alle tests.

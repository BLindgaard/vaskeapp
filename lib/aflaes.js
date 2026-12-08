// Aflæser nummerplader på et foto via Claude API (billedgenkendelse).

const PROMPT = `Billedet er taget med en telefon i en vaskehal for lastbiler. Find nummerpladen/nummerpladerne.
Læs registreringsnummeret præcis som det står. Danske plader har typisk 2 bogstaver og 5 cifre (fx AB 12 345); trailere kan have andre formater, og udenlandske plader forekommer.
Gæt ikke tegn du ikke kan se: skriv dem som "?".
Svar KUN med JSON i denne form:
{"plader":[{"plade":"AB12345","land":"DK","sikkerhed":"høj"|"middel"|"lav"}],"note":""}
"land" er landekoden på pladens felt, eller dit bedste gæt. Største/tydeligste plade først.
Er der ingen læsbar plade, så svar {"plader":[],"note":"kort forklaring på dansk"}.`;

function lavAflaeser({ apiKey, model = "claude-sonnet-5-5", demo = false }) {
  return async function aflaes(billedeBase64, mediaType = "image/jpeg") {
    if (demo) {
      return { plader: [{ plade: "EJ80002", land: "DK", sikkerhed: "høj" }], note: "Demo: ingen Claude-nøgle sat op, så der vises en eksempelplade." };
    }
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 400,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: billedeBase64 } },
            { type: "text", text: PROMPT },
          ],
        }],
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const besked = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Aflæsning fejlede: ${besked}`);
    }
    const tekst = (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    return fortolk(tekst);
  };
}

function fortolk(tekst) {
  let s = tekst.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1];
  const start = s.indexOf("{"), slut = s.lastIndexOf("}");
  if (start < 0 || slut < start) throw new Error("Aflæsningen gav et svar, der ikke kunne læses.");
  const j = JSON.parse(s.slice(start, slut + 1));
  const plader = Array.isArray(j.plader) ? j.plader.filter((p) => p && p.plade) : [];
  return { plader, note: j.note || "" };
}

module.exports = { lavAflaeser, fortolk };

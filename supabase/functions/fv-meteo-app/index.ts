// Lettura mensile meteo e produzione, separata dai dati in tempo reale.
// Non espone chiavi server e non modifica alcun dato.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

function dayMadrid(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const piece = (type: string) => parts.find(p => p.type === type)?.value || "";
  return piece("year") + "-" + piece("month") + "-" + piece("day");
}
function isoShift(day: string, delta: number): string {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || (typeof value !== "number" && typeof value !== "string") || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
async function queryRows(table: string, fields: string, first: string, last: string): Promise<Record<string, unknown>[]> {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !secret) throw new Error("Configurazione non disponibile");
  const endpoint = new URL("/rest/v1/" + table, url);
  endpoint.searchParams.set("select", fields);
  endpoint.searchParams.append("data", "gte." + first);
  endpoint.searchParams.append("data", "lte." + last);
  endpoint.searchParams.set("order", "data.asc");
  endpoint.searchParams.set("limit", "31");
  const response = await fetch(endpoint, { headers: { apikey: secret, Authorization: "Bearer " + secret, Accept: "application/json" } });
  if (!response.ok) throw new Error("Lettura non riuscita");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Risposta non valida");
  return rows;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ ok: false, error: "Metodo non consentito" }, 405);
  const now = dayMadrid();
  const raw = new URL(req.url).searchParams.get("mese");
  const month = raw || now.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < "2026-01" || month > now.slice(0, 7)) {
    return json({ ok: false, error: "Mese non valido" }, 400);
  }
  const first = month + "-01";
  const [year, mon] = month.split("-").map(Number);
  const lastOfMonth = new Date(Date.UTC(year, mon, 0, 12)).toISOString().slice(0, 10);
  const yesterday = isoShift(now, -1);
  const last = lastOfMonth < yesterday ? lastOfMonth : yesterday;
  if (first > last) return json({ ok: true, mese: month, dati: [], produzione_disponibile: true });
  try {
    const [weatherResult, productionResult] = await Promise.allSettled([
      queryRows("fv_meteo_integrato", "data,condizioni,temp_min_c,temp_max_c,ore_sole,irradiazione_kwh_m2,fonte_misure,vento_medio_kmh,vento_max_kmh,vento_direzione_gradi", first, last),
      queryRows("fv_produzione_storica_app", "data,produzione_fv_kwh", first, last)
    ]);
    if (weatherResult.status !== "fulfilled") return json({ ok: false, error: "Archivio meteo non disponibile" }, 503);
    const weather = new Map(weatherResult.value.map(r => [String(r.data), r]));
    const production = new Map((productionResult.status === "fulfilled" ? productionResult.value : []).map(r => [String(r.data), r.produzione_fv_kwh]));
    const rows = [];
    for (let date = first; date <= last; date = isoShift(date, 1)) {
      const w = weather.get(date);
      rows.push({
        data: date,
        condizioni: typeof w?.condizioni === "string" ? w.condizioni : null,
        temp_min_c: numberOrNull(w?.temp_min_c),
        temp_max_c: numberOrNull(w?.temp_max_c),
        ore_sole: numberOrNull(w?.ore_sole),
        irradiazione_kwh_m2: numberOrNull(w?.irradiazione_kwh_m2),
        vento_medio_kmh: numberOrNull(w?.vento_medio_kmh),
        vento_max_kmh: numberOrNull(w?.vento_max_kmh),
        vento_direzione_gradi: numberOrNull(w?.vento_direzione_gradi),
        produzione_fv_kwh: numberOrNull(production.get(date)),
        fonte_misure: typeof w?.fonte_misure === "string" ? w.fonte_misure : null,
      });
    }
    return json({ ok: true, mese: month, dati: rows, produzione_disponibile: productionResult.status === "fulfilled" });
  } catch (e) {
    console.error("Errore lettura meteo mensile", e instanceof Error ? e.message : "errore");
    return json({ ok: false, error: "Archivio non disponibile" }, 503);
  }
});

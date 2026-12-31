// Daily FX refresh for currencies in the A2 hotel catalogue.
// The request is authenticated against the private Vault secret via a
// service-role-only RPC; the secret itself is never exposed to the function.
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supplied = req.headers.get("x-cron-secret") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey || !supplied) {
    return json({ error: "Server configuration incomplete" }, 500);
  }
  const authResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/verify_fx_cron_secret`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_secret: supplied }),
  });
  if (!authResponse.ok || await authResponse.json() !== true) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: "application/json",
    };

    const a2CurrencyResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/fx_catalog_currencies`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!a2CurrencyResponse.ok) throw new Error(`A2 currency RPC failed: ${a2CurrencyResponse.status} ${(await a2CurrencyResponse.text()).slice(0, 250)}`);
    const a2CurrencyRows = await a2CurrencyResponse.json();
    const configuredCurrencies = [
      "EUR","USD","GBP","INR","CHF","CAD","AUD","SGD","JPY","CNY","HKD",
      "THB","MYR","IDR","PHP","KRW","NZD","SAR","QAR","KWD","BHD","OMR",
      "ZAR","TRY","EGP","MAD","TND","BRL","MXN","LKR","MUR","SCR",
    ];
    const currencies = [...new Set([
      ...configuredCurrencies,
      ...(a2CurrencyRows as Array<{ currency?: string }>)
        .map(row => String(row.currency ?? "").trim().toUpperCase()),
    ].filter(code => /^[A-Z]{3}$/.test(code) && code !== "AED"))].sort();

    if (!currencies.length) return json({ ok: true, inserted: 0, skipped: 0, reason: "No non-AED tariff currencies" });

    const sourceUrl = "https://open.er-api.com/v6/latest/USD";
    const sourceResponse = await fetch(sourceUrl, { headers: { Accept: "application/json" } });
    if (!sourceResponse.ok) throw new Error(`FX provider failed: ${sourceResponse.status}`);
    const feed = await sourceResponse.json();
    if (feed.result !== "success" || !feed.rates || !Number.isFinite(Number(feed.time_last_update_unix))) {
      throw new Error("FX provider returned an invalid payload");
    }

    const rateDate = new Date(Number(feed.time_last_update_unix) * 1000).toISOString().slice(0, 10);
    const usdToAed = Number(feed.rates.AED);
    if (!(usdToAed > 0)) throw new Error("USD/AED reference rate is missing");

    const rows = currencies.flatMap(currency => {
      const usdToCurrency = Number(feed.rates[currency]);
      if (!(usdToCurrency > 0)) return [];
      const crossRate = usdToAed / usdToCurrency;
      if (!(crossRate > 0) || !Number.isFinite(crossRate)) return [];
      return [{
        base_currency: currency,
        quote_currency: "AED",
        rate_date: rateDate,
        rate: crossRate,
        provider: "ExchangeRate-API Open Access",
        source_reference: sourceUrl,
      }];
    });

    let inserted = 0;
    if (rows.length) {
      const insertResponse = await fetch(
        `${supabaseUrl}/rest/v1/rpc/fx_upsert_exchange_rates`,
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ p_rows: rows }),
        },
      );
      if (!insertResponse.ok) {
        const detail = await insertResponse.text();
        throw new Error(`FX persistence RPC failed: ${insertResponse.status} ${detail.slice(0, 300)}`);
      }
      inserted = Number(await insertResponse.json()) || 0;
    }


    return json({
      ok: true,
      rate_date: rateDate,
      provider: "ExchangeRate-API Open Access",
      inserted,
      skipped_unsupported: currencies.length - rows.length,
      currencies: rows.map(row => row.base_currency),
      attribution: "Rates By Exchange Rate API",
    });
  } catch (error) {
    console.error("daily-fx-rates failed", error);
    return json({ error: "Daily FX refresh failed" }, 500);
  }
});

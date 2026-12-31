// Daily FX refresh for currencies actually present in meal tariffs.
// Uses the free daily USD reference feed and derives currency -> AED cross rates.
// The function is protected by a private cron secret; Supabase service-role
// credentials remain server-side and are never returned to the caller.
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

  const expected = Deno.env.get("FX_CRON_SECRET") ?? "";
  const supplied = req.headers.get("x-cron-secret") ?? "";
  if (!expected || !supplied || !constantTimeEqual(expected, supplied)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Server configuration incomplete" }, 500);
  }

  try {
    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: "application/json",
    };

    const [currencyResponse, a2CurrencyResponse] = await Promise.all([
      fetch(`${supabaseUrl}/rest/v1/destination_meal_rates?select=currency&currency=not.is.null`, { headers }),
      fetch(`${supabaseUrl}/rest/v1/a2_hotel_catalog?select=currency`, { headers }),
    ]);
    if (!currencyResponse.ok) throw new Error(`Meal currency list query failed: ${currencyResponse.status}`);
    if (!a2CurrencyResponse.ok) throw new Error(`A2 currency list query failed: ${a2CurrencyResponse.status}`);
    const tariffRows = await currencyResponse.json();
    const a2CurrencyRows = await a2CurrencyResponse.json();
    const configuredCurrencies = [
      "EUR","USD","GBP","INR","CHF","CAD","AUD","SGD","JPY","CNY","HKD",
      "THB","MYR","IDR","PHP","KRW","NZD","SAR","QAR","KWD","BHD","OMR",
      "ZAR","TRY","EGP","MAD","TND","BRL","MXN","LKR","MUR","SCR",
    ];
    const currencies = [...new Set([
      ...configuredCurrencies,
      ...(tariffRows as Array<{ currency?: string }>)
        .map(row => String(row.currency ?? "").trim().toUpperCase()),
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

    if (rows.length) {
      const insertResponse = await fetch(
        `${supabaseUrl}/rest/v1/exchange_rates?on_conflict=base_currency,quote_currency,rate_date,provider`,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
            Prefer: "resolution=ignore-duplicates,return=minimal",
          },
          body: JSON.stringify(rows),
        },
      );
      if (!insertResponse.ok) {
        const detail = await insertResponse.text();
        throw new Error(`FX persistence failed: ${insertResponse.status} ${detail.slice(0, 300)}`);
      }
    }

    return json({
      ok: true,
      rate_date: rateDate,
      provider: "ExchangeRate-API Open Access",
      inserted_or_already_present: rows.length,
      skipped_unsupported: currencies.length - rows.length,
      currencies: rows.map(row => row.base_currency),
      attribution: "Rates By Exchange Rate API",
    });
  } catch (error) {
    console.error("daily-fx-rates failed", error);
    return json({ error: "Daily FX refresh failed" }, 500);
  }
});

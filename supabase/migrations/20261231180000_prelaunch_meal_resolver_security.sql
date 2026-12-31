-- Prelaunch hardening: meal-rate RPC must be roster-scoped and the legacy
-- airport-only resolver must not remain callable through the exposed API.
CREATE OR REPLACE FUNCTION public.resolve_destination_meal_rate(
  p_roster_id uuid,
  p_hotel_profile_id uuid,
  p_meal_type text,
  p_service_date date
)
RETURNS TABLE(
  meal_rate_id uuid,
  local_amount numeric,
  local_currency character,
  fx_id uuid,
  fx_rate numeric,
  amount_aed numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT mr.id, mr.amount_local, mr.currency, fx.id,
         CASE WHEN mr.currency = 'AED' THEN 1::numeric ELSE fx.rate END,
         CASE WHEN mr.currency = 'AED' THEN mr.amount_local
              WHEN fx.rate IS NOT NULL THEN round(mr.amount_local * fx.rate, 2)
              ELSE NULL END
  FROM public.destination_meal_rates mr
  LEFT JOIN LATERAL (
    SELECT er.id, er.rate
    FROM public.exchange_rates er
    WHERE er.base_currency = mr.currency
      AND er.quote_currency = 'AED'
      AND er.rate_date <= p_service_date
    ORDER BY er.rate_date DESC
    LIMIT 1
  ) fx ON true
  WHERE auth.uid() IS NOT NULL
    AND public.can_read_roster(p_roster_id)
    AND mr.roster_id = p_roster_id
    AND mr.hotel_profile_id = p_hotel_profile_id
    AND mr.meal_type = p_meal_type
    AND mr.effective_from <= p_service_date
    AND (mr.effective_to IS NULL OR mr.effective_to > p_service_date)
  ORDER BY mr.effective_from DESC
  LIMIT 1
$function$;

-- The airport-only overload is obsolete after hotel-scoped tariffs.
REVOKE ALL ON FUNCTION public.resolve_destination_meal_rate(uuid, text, text, date)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  TO authenticated;

-- Event-trigger function is internal infrastructure, never an API RPC.
REVOKE ALL ON FUNCTION public.rls_auto_enable()
  FROM PUBLIC, anon, authenticated;

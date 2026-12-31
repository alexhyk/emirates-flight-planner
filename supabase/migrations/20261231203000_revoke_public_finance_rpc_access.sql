REVOKE ALL ON FUNCTION public.resolve_destination_meal_rate(uuid, text, text, date)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_destination_meal_rate(uuid, uuid, text, date)
  TO authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable()
  FROM PUBLIC, anon, authenticated;

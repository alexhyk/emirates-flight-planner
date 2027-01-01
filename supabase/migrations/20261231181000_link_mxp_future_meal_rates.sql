-- Attach the three legacy airport-level MXP tariffs to the matching
-- EK101 / 101 TRIBE profile. They are future-effective rows dated 2027-01-01.
UPDATE public.destination_meal_rates
SET hotel_profile_id = '8a930382-bded-4a62-890e-0bf4699c5f07'
WHERE id IN (
  '2c3bb9aa-ac16-42e5-87fa-d19c520ed68b',
  '01d25b60-3de5-41b6-be83-5411b4ae3fa3',
  '8ad62439-52f8-46d9-a1da-1c3f6f880b08'
)
AND roster_id = '4703f245-1873-4e9d-8642-4f1dd8b3c549'
AND hotel_profile_id IS NULL;

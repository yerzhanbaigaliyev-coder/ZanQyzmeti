-- 025: normalized city field for consultant and advocate directory grouping.
ALTER TABLE consultant_profiles
  ADD COLUMN IF NOT EXISTS city VARCHAR(120);

-- Keep existing regional information intact. The client can still see older profiles
-- under their existing region until the professional chooses a precise city.
CREATE INDEX IF NOT EXISTS consultant_profiles_city_idx
  ON consultant_profiles (LOWER(city))
  WHERE city IS NOT NULL AND BTRIM(city) <> '';

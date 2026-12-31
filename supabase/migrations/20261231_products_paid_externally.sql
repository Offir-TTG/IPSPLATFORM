-- Products: a product can be "paid outside the portal" (payment_model
-- 'external'), e.g. clients who started in Keap and keep paying there.
-- The portal asks for no price and collects nothing; the price stays empty.
--
-- 1. The payment-model rule is rewritten from its own definition, keeping
--    the other values (same approach as 20261124_per_session_custom_product).
-- 2. valid_price: an empty price is allowed for 'free' and 'external'.
-- Safe to rerun.
DO $$
DECLARE
  c record;
  def text;
BEGIN
  FOR c IN
    SELECT con.conname, pg_get_constraintdef(con.oid) AS def
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public' AND rel.relname = 'products' AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%payment_model%'
      AND pg_get_constraintdef(con.oid) LIKE '%ARRAY[%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%CASE%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%external%'
      AND con.conname <> 'valid_price'
  LOOP
    def := replace(c.def, '''free''::text', '''free''::text, ''external''::text');
    IF def <> c.def THEN
      EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', c.conname);
      EXECUTE format('ALTER TABLE public.products ADD CONSTRAINT %I %s', c.conname, def);
      RAISE NOTICE 'Rule % on products: widened', c.conname;
    ELSE
      RAISE NOTICE 'Rule % on products left as is (unexpected shape): %', c.conname, c.def;
    END IF;
  END LOOP;
END $$;

-- One block, so the old rule is only dropped if the new one is added.
DO $$
BEGIN
  ALTER TABLE public.products DROP CONSTRAINT IF EXISTS valid_price;
  ALTER TABLE public.products ADD CONSTRAINT valid_price CHECK (
    (payment_model IN ('free', 'external') AND price IS NULL) OR
    (payment_model NOT IN ('free', 'external') AND price IS NOT NULL AND price > 0)
  );
END $$;

NOTIFY pgrst, 'reload schema';

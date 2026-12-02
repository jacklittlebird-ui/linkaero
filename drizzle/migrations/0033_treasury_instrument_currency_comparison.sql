DO $$ DECLARE d text; BEGIN
 SELECT pg_get_functiondef('public.guard_treasury_instrument()'::regprocedure) INTO d;
 d:=replace(d,'NEW.currency IS DISTINCT FROM c','NEW.currency::text IS DISTINCT FROM c'); EXECUTE d;
 SELECT pg_get_functiondef('public.guard_meeza_expenses_and_funding()'::regprocedure) INTO d;
 d:=replace(d,'currency=NEW.currency','currency=NEW.currency::text'); EXECUTE d;
END $$;
-- RLS does not protect tables from TRUNCATE. Public client roles should not
-- receive TRUNCATE, REFERENCES, or TRIGGER privileges on public tables.
-- Existing SELECT/INSERT/UPDATE/DELETE grants remain governed by each table's
-- RLS policies and application-specific permissions.
REVOKE TRUNCATE, REFERENCES, TRIGGER
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;

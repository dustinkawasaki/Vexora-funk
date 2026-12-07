-- These tables are accessed by VEXORA server-side code with service_role.
-- Public client roles do not need table-level privileges. RLS alone does not
-- protect TRUNCATE, REFERENCES, or TRIGGER privileges.
REVOKE ALL PRIVILEGES
ON TABLE
  public.vexora_bank_accounts,
  public.vexora_bank_transfers,
  public.vexora_dashboard_consents
FROM anon, authenticated;

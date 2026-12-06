-- HADIR Phase 1D — E5 fixture control (disposable project only).
-- A SECURITY DEFINER function letting the PoC script (service-role, PostgREST)
-- flip the is_active flag that the poc_notes RLS policy checks. This mirrors
-- the PRODUCTION pattern: trusted server components act via SECURITY DEFINER
-- functions, never direct client table writes.
--
-- Run in the Hadir-Auth-PoC project SQL editor:

create or replace function public.poc_set_active(target uuid, active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.poc_notes
     set is_active = active
   where owner = target;
end;
$$;

revoke all on function public.poc_set_active(uuid, boolean) from public, anon, authenticated;
grant execute on function public.poc_set_active(uuid, boolean) to service_role;

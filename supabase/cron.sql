-- Run once per Supabase project (already applied by the setup). Creates the cron secret in Vault,
-- a checker the scheduled function calls, and the hourly job. No secret value ever appears in the repo.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'ktip_cron_secret')
 where not exists (select 1 from vault.decrypted_secrets where name = 'ktip_cron_secret');

create or replace function public.check_cron_secret(p text) returns boolean
language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'ktip_cron_secret' and decrypted_secret = p);
$$;
revoke execute on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;

-- replace <project-ref> with your project ref
select cron.schedule('ktip-hourly', '0 * * * *', $job$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/scheduled',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ktip_cron_secret')))
$job$);

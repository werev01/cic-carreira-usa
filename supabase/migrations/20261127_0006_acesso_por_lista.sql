-- CIC Carreira USA · migration 0006: acesso igual ao CIC da Martha.
-- Ter login não basta: o e-mail precisa estar liberado em cic_acessos.
create table public.cic_acessos (
  email text primary key check (email = lower(btrim(email))),
  nome text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.cic_acessos enable row level security;

-- security definer de propósito: devolve só true/false para o próprio usuário
create or replace function public.cic_tem_acesso() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cic_acessos a
    where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;
revoke all on function public.cic_tem_acesso() from public, anon;
grant execute on function public.cic_tem_acesso() to authenticated;

create policy "propria linha" on public.cic_acessos for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')));

do $$
declare t text;
begin
  foreach t in array array['cic_config','funis','funil_apelidos','funil_campanhas','pipedrive_importados',
                           'pipedrive_negocios','pipedrive_eventos','meta_insights_diario']
  loop
    execute format('drop policy if exists "leitura autenticado" on public.%I', t);
    execute format('create policy "leitura liberada" on public.%I for select to authenticated using (public.cic_tem_acesso())', t);
  end loop;
end $$;

revoke select on all tables in schema public from anon;

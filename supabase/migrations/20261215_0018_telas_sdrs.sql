-- 0018 · Telas dos SDRs (pré-vendas): agendamentos feitos e realização de call, sem meta (doc 34)
-- Fonte: vw_negocios (espelho do Pipedrive no Supabase). Campo "Pré Vendas da Reunião" = pre_vendas_reuniao.

-- 1) Cadastro dos SDRs (opcao_id = id da opção no campo do Pipedrive). Para outra operação: só preencher.
create table if not exists public.sdrs (
  opcao_id  integer primary key,
  nome      text    not null,
  entrou_em date,
  ativo     boolean not null default true
);
alter table public.sdrs enable row level security;
drop policy if exists "leitura gestor" on public.sdrs;
create policy "leitura gestor" on public.sdrs for select to authenticated using (public.cic_tem_acesso());
revoke all on public.sdrs from anon;
revoke insert, update, delete, truncate on public.sdrs from authenticated;

insert into public.sdrs (opcao_id, nome, entrou_em) values
  (120, 'Juliana', null),
  (339, 'Raul', '2026-12-01')
on conflict (opcao_id) do nothing;

-- 2) Papel "sdr" no acesso
alter table public.cic_acessos add column if not exists sdr_opcao integer references public.sdrs(opcao_id);
alter table public.cic_acessos drop constraint if exists cic_acessos_papel_chk;
alter table public.cic_acessos add constraint cic_acessos_papel_chk check (papel in ('gestor','closer','sdr'));
alter table public.cic_acessos drop constraint if exists cic_acessos_sdr_chk;
alter table public.cic_acessos add constraint cic_acessos_sdr_chk check (papel <> 'sdr' or sdr_opcao is not null);

-- 3) closer_mes só atende gestor e closer (SDR nunca enxerga a tela de closer)
create or replace function public.closer_mes(p_mes date default null)
returns setof public.closer_mes_linha
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel  text;
  v_closer int;
begin
  select a.papel, a.closer_opcao into v_papel, v_closer
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is null or v_papel not in ('gestor','closer') then return; end if;

  return query
  select * from public.closer_mes_core(
    p_mes, v_papel, v_closer,
    v_papel = 'gestor' or coalesce(public.cfg_text('mostrar_remuneracao_closer'), 'false')::boolean
  );
end
$$;

-- 4) Agendamentos por SDR e por dia do agendamento (o portal soma por mês e total)
--    realizadas = Reunião Realizada = Sim (72) ; noshow = 74 ; a_realizar = reunião com data depois de hoje
create or replace function public.sdr_dia()
returns table (opcao_id integer, nome text, entrou_em date, dia date,
               agendamentos integer, realizadas integer, noshow integer, a_realizar integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel text;
  v_sdr   int;
  v_hoje  date;
begin
  select a.papel, a.sdr_opcao into v_papel, v_sdr
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is null or v_papel not in ('gestor','sdr') then return; end if;

  v_hoje := (now() at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date;

  return query
  select s.opcao_id, s.nome, s.entrou_em, n.data_agendamento,
         count(*)::int,
         (count(*) filter (where n.reuniao_realizada = 72))::int,
         (count(*) filter (where n.reuniao_realizada = 74))::int,
         (count(*) filter (where n.data_reuniao > v_hoje))::int
  from public.sdrs s
  join public.vw_negocios n
    on n.pre_vendas_reuniao = s.opcao_id::text and n.data_agendamento is not null
  where s.ativo and (v_papel = 'gestor' or s.opcao_id = v_sdr)
  group by s.opcao_id, s.nome, s.entrou_em, n.data_agendamento
  order by s.nome, n.data_agendamento;
end
$$;

revoke all on function public.sdr_dia() from public, anon;
grant execute on function public.sdr_dia() to authenticated;

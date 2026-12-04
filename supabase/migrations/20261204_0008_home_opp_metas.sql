-- CIC Carreira USA · migration 0008: Home do CIC (doc 17).
-- 1) OPP na vw_kpi_dia: dia em que a Qualificação passou a OPP (63) pela primeira vez (evento no histórico).
-- 2) Tabelas vazias para referências do semáforo e metas mensais (preenchidas depois pelo Matheus).
-- A coluna nova vai no fim da view para o "create or replace" funcionar sem derrubar nada.

create or replace view public.vw_kpi_dia with (security_invoker = on) as
with p as (
  select coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo') as tz,
         coalesce(public.cfg_text('data_inicio'), '2026-11-20')::date as d0
),
opp as (
  select e.negocio_id, min(e.ocorrido_em) as opp_em
  from public.pipedrive_eventos e
  where e.tipo = 'qualificacao' and e.valor_novo = '63'
  group by e.negocio_id
),
linhas as (
  -- Optin: criação do negócio (importados fora)
  select (n.add_time at time zone p.tz)::date as dia, n.funil_id, n.tipo,
         1 as optin, 0 as mql, 0 as sql, 0 as agendadas, 0 as realizadas, 0 as vendas,
         0::numeric as faturamento, 0::numeric as cash, 0::numeric as verba,
         0::bigint as impressoes, 0::bigint as cliques, null::bigint as page_views, 0 as opp
  from public.vw_negocios n, p where n.add_time is not null and not n.importado
  union all
  -- MQL: primeira vez que virou MQL (importados fora)
  select (n.mql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,1,0,0,0,0,0,0,0,0,0,null,0
  from public.vw_negocios n, p where n.mql_em is not null and not n.importado
  union all
  -- SQL: primeira vez que virou SQL
  select (n.sql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,1,0,0,0,0,0,0,0,0,null,0
  from public.vw_negocios n, p where n.sql_em is not null and not (n.importado and n.sql_na_criacao)
  union all
  -- Call agendada: Data do Agendamento, uma vez por negócio
  select n.data_agendamento, n.funil_id, n.tipo, 0,0,0,1,0,0,0,0,0,0,0,null,0
  from public.vw_negocios n where n.data_agendamento is not null
  union all
  -- Call realizada: Data da Reunião com Reunião Realizada = Sim (72)
  select n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,1,0,0,0,0,0,0,null,0
  from public.vw_negocios n where n.data_reuniao is not null and n.reuniao_realizada = 72
  union all
  -- Venda, faturamento e cash: dia do ganho
  select (n.won_time at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,1,
         coalesce(n.valor, 0), coalesce(n.cash_collected, 0), 0,0,0,null,0
  from public.vw_negocios n, p where n.status = 'won' and n.won_time is not null
  union all
  -- Mídia da Meta, ligada ao funil pela campanha
  select m.dia, coalesce(fc.funil_id, 'sem-funil'), 'trafego', 0,0,0,0,0,0,0,0,
         m.verba, m.impressoes, m.cliques_link, m.page_views, 0
  from public.meta_insights_diario m
  left join public.funil_campanhas fc on fc.campanha_norm = public.norm(m.campanha_nome)
  union all
  -- OPP: primeira vez que a Qualificação virou OPP (o Pipedrive preenche sozinho)
  select (o.opp_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,0,0,0,0,0,0,null,1
  from public.vw_negocios n join opp o on o.negocio_id = n.id, p
)
select l.dia, l.funil_id, l.tipo,
       sum(l.verba) as verba, sum(l.impressoes) as impressoes, sum(l.cliques) as cliques,
       sum(l.page_views) as page_views,
       sum(l.optin) as optin, sum(l.mql) as mql, sum(l.sql) as sql,
       sum(l.agendadas) as agendadas, sum(l.realizadas) as realizadas, sum(l.vendas) as vendas,
       sum(l.faturamento) as faturamento, sum(l.cash) as cash,
       sum(l.opp) as opp
from linhas l, p
where l.dia >= p.d0
group by l.dia, l.funil_id, l.tipo;

-- Referências do semáforo (bom / aceitável). Sem linha = sem cor. funil_id null vale para todos.
create table public.kpi_referencias (
  id bigint generated always as identity primary key,
  kpi text not null,                 -- ex.: cpl, custo_mql, ctr, show_up, optin
  funil_id text,                     -- null = operação toda
  sentido text not null check (sentido in ('menor_melhor', 'maior_melhor')),
  bom numeric not null,
  aceitavel numeric not null,
  atualizado_em timestamptz not null default now(),
  unique nulls not distinct (kpi, funil_id)
);

-- Metas mensais por KPI (e opcionalmente por funil). Sem linha = "meta não definida".
create table public.metas (
  id bigint generated always as identity primary key,
  mes date not null check (extract(day from mes) = 1),  -- primeiro dia do mês
  kpi text not null,                                     -- ex.: verba, optin, vendas, faturamento, cpl, roas
  funil_id text,                                         -- null = operação toda
  valor numeric not null,
  atualizado_em timestamptz not null default now(),
  unique nulls not distinct (mes, kpi, funil_id)
);

alter table public.kpi_referencias enable row level security;
alter table public.metas enable row level security;
create policy "leitura liberada" on public.kpi_referencias for select to authenticated using (public.cic_tem_acesso());
create policy "leitura liberada" on public.metas for select to authenticated using (public.cic_tem_acesso());
revoke all on public.kpi_referencias, public.metas from anon;

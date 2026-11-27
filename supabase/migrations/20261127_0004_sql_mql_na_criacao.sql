-- CIC Carreira USA · migration 0004: marca MQL/SQL que já nasceram assim (importados do Clint nasceram SQL e não contam SQL)
drop view public.vw_kpi_dia;
drop view public.vw_negocios;

alter table public.pipedrive_negocios
  add column mql_na_criacao boolean not null default false,
  add column sql_na_criacao boolean not null default false;

-- Negócio já resolvido: funil, tipo (trafego/organico), importado. Exclui testes e pipelines fora do escopo.
create view public.vw_negocios with (security_invoker = on) as
select
  n.*,
  case
    when n.pipeline_id = public.cfg_text('pipeline_eventos_de_pico')::int then 'eventos-de-pico'
    when public.norm(n.origem_marketing) is null then 'sem-origem'
    else coalesce(a.funil_id, 'outras-origens')
  end as funil_id,
  case
    when exists (
      select 1 from public.meta_insights_diario m
      where public.norm(m.campanha_nome) = public.norm(n.utm_campaign) and m.verba > 0
    ) then 'trafego'
    else 'organico'
  end as tipo,
  (i.negocio_id is not null) as importado
from public.pipedrive_negocios n
left join public.funil_apelidos a on a.valor_norm = public.norm(n.origem_marketing)
left join public.pipedrive_importados i on i.negocio_id = n.id
where n.pipeline_id in (
        select jsonb_array_elements_text(valor)::int from public.cic_config where chave = 'pipelines_incluidos')
  and coalesce(n.lost_reason, '') <> coalesce(public.cfg_text('motivo_perda_teste'), '[aut] Teste');

-- Métricas aditivas por dia local, funil e tipo. Semana e mês são agregados no front a partir desta view.
create view public.vw_kpi_dia with (security_invoker = on) as
with p as (
  select coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo') as tz,
         coalesce(public.cfg_text('data_inicio'), '2026-11-20')::date as d0
),
linhas as (
  -- Optin: criação do negócio (importados fora)
  select (n.add_time at time zone p.tz)::date as dia, n.funil_id, n.tipo,
         1 as optin, 0 as mql, 0 as sql, 0 as agendadas, 0 as realizadas, 0 as vendas,
         0::numeric as faturamento, 0::numeric as cash, 0::numeric as verba,
         0::bigint as impressoes, 0::bigint as cliques, null::bigint as page_views
  from public.vw_negocios n, p where n.add_time is not null and not n.importado
  union all
  -- MQL: primeira vez que virou MQL (importados fora)
  select (n.mql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,1,0,0,0,0,0,0,0,0,0,null
  from public.vw_negocios n, p where n.mql_em is not null and not n.importado
  union all
  -- SQL: primeira vez que virou SQL
  select (n.sql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,1,0,0,0,0,0,0,0,0,null
  from public.vw_negocios n, p where n.sql_em is not null and not (n.importado and n.sql_na_criacao)
  union all
  -- Call agendada: Data do Agendamento, uma vez por negócio
  select n.data_agendamento, n.funil_id, n.tipo, 0,0,0,1,0,0,0,0,0,0,0,null
  from public.vw_negocios n where n.data_agendamento is not null
  union all
  -- Call realizada: Data da Reunião com Reunião Realizada = Sim (72)
  select n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,1,0,0,0,0,0,0,null
  from public.vw_negocios n where n.data_reuniao is not null and n.reuniao_realizada = 72
  union all
  -- Venda, faturamento e cash: dia do ganho
  select (n.won_time at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,1,
         coalesce(n.valor, 0), coalesce(n.cash_collected, 0), 0,0,0,null
  from public.vw_negocios n, p where n.status = 'won' and n.won_time is not null
  union all
  -- Mídia da Meta, ligada ao funil pela campanha
  select m.dia, coalesce(fc.funil_id, 'sem-funil'), 'trafego', 0,0,0,0,0,0,0,0,
         m.verba, m.impressoes, m.cliques_link, m.page_views
  from public.meta_insights_diario m
  left join public.funil_campanhas fc on fc.campanha_norm = public.norm(m.campanha_nome)
)
select l.dia, l.funil_id, l.tipo,
       sum(l.verba) as verba, sum(l.impressoes) as impressoes, sum(l.cliques) as cliques,
       sum(l.page_views) as page_views,
       sum(l.optin) as optin, sum(l.mql) as mql, sum(l.sql) as sql,
       sum(l.agendadas) as agendadas, sum(l.realizadas) as realizadas, sum(l.vendas) as vendas,
       sum(l.faturamento) as faturamento, sum(l.cash) as cash
from linhas l, p
where l.dia >= p.d0
group by l.dia, l.funil_id, l.tipo;

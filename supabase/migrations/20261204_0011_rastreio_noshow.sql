-- CIC Carreira USA · migration 0011 (revisão de dezembro, itens B, C e D; aprovados pelo Matheus em 04/12).
-- B) Histórico automático de nomes de campanha: toda gravação em meta_insights_diario registra o nome da
--    campanha por ID. Se o marketing renomear a campanha, a UTM com o nome antigo continua batendo (pelo ID).
-- C) Alertas de rastreio: "lead sem dado de rastreio" (funil que deveria trazer UTM e chegou sem nada) e
--    "UTM de anúncio sem campanha" só para o que tem cara de anúncio (tira o falso positivo do orgânico).
-- D) No-show na vw_kpi_dia (Reunião Realizada = Noshow, no dia da reunião) e alerta de reunião passada sem marcação.

-- ---------- B) nomes de campanha por ID ----------
create table if not exists public.meta_campanha_nomes (
  campanha_id   text not null,
  nome          text not null,
  nome_norm     text not null,
  origem        text not null default 'automatico',   -- automatico (workflow da Meta) ou manual
  primeiro_visto timestamptz not null default now(),
  ultimo_visto   timestamptz not null default now(),
  primary key (campanha_id, nome_norm)
);
alter table public.meta_campanha_nomes enable row level security;
drop policy if exists "leitura liberada" on public.meta_campanha_nomes;
create policy "leitura liberada" on public.meta_campanha_nomes for select to authenticated using (public.cic_tem_acesso());
revoke all on public.meta_campanha_nomes from anon;

create or replace function public.registrar_nome_campanha() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.campanha_id is not null and public.norm(new.campanha_nome) is not null then
    insert into public.meta_campanha_nomes (campanha_id, nome, nome_norm)
    values (new.campanha_id, new.campanha_nome, public.norm(new.campanha_nome))
    on conflict (campanha_id, nome_norm) do update set ultimo_visto = now(), nome = excluded.nome;
  end if;
  return new;
end $$;
drop trigger if exists trg_registrar_nome_campanha on public.meta_insights_diario;
create trigger trg_registrar_nome_campanha after insert or update of campanha_nome on public.meta_insights_diario
  for each row execute function public.registrar_nome_campanha();

-- carga com o que já existe + o nome antigo do PASS (a Meta já devolve só o nome novo)
insert into public.meta_campanha_nomes (campanha_id, nome, nome_norm, primeiro_visto, ultimo_visto)
select campanha_id, max(campanha_nome), public.norm(campanha_nome), min(atualizado_em), max(atualizado_em)
from public.meta_insights_diario where campanha_id is not null and public.norm(campanha_nome) is not null
group by campanha_id, public.norm(campanha_nome)
on conflict (campanha_id, nome_norm) do nothing;
insert into public.meta_campanha_nomes (campanha_id, nome, nome_norm, origem)
select distinct m.campanha_id, 'GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE', 'gd_se_captacao_leads_igfb_q_novo_type', 'manual'
from public.meta_insights_diario m where public.norm(m.campanha_nome) = 'gd_ad_captacao_leads_igfb_q_novo_type'
on conflict (campanha_id, nome_norm) do nothing;

-- mapa campanha -> funil passa a guardar o ID (renomear não quebra mais a verba por funil)
update public.funil_campanhas fc set campanha_id = m.campanha_id, atualizado_em = now()
from (select distinct campanha_id, public.norm(campanha_nome) n from public.meta_insights_diario) m
where fc.campanha_id is null and m.n = fc.campanha_norm;

-- ---------- C) configuração dos alertas (por operação) ----------
alter table public.funis add column if not exists espera_utm boolean not null default true;
update public.funis set espera_utm = false
 where id in ('isca-clint', 'social-selling', 'sdr', 'ativacao-de-base', 'linkedin', 'sem-origem', 'outras-origens', 'sem-funil');
insert into public.cic_config (chave, valor) values
  ('utm_source_anuncio', '["ig","fb","an","msg","meta","metaads","meta ads","facebook ads","instagram ads"]'::jsonb),
  ('utm_medium_anuncio', '["paid","cpc","pago","ads","paid_social"]'::jsonb)
on conflict (chave) do nothing;

-- ---------- vw_negocios: pago considera apelido e histórico de nomes ----------
create or replace view public.vw_negocios with (security_invoker = on) as
select n.id, n.titulo, n.pipeline_id, n.stage_id, n.status, n.valor, n.moeda, n.add_time, n.won_time,
       n.lost_time, n.lost_reason, n.owner_id, n.origin, n.origem_marketing, n.qualificacao, n.mql_em,
       n.sql_em, n.reuniao_agendada, n.reuniao_realizada, n.data_agendamento, n.data_reuniao,
       n.vendedor_reuniao, n.pre_vendas_reuniao, n.cash_collected, n.utm_source, n.utm_medium,
       n.utm_campaign, n.utm_content, n.utm_term, n.bruto, n.atualizado_em, n.mql_na_criacao, n.sql_na_criacao,
       case
         when n.pipeline_id = public.cfg_text('pipeline_eventos_de_pico')::integer then 'eventos-de-pico'
         when public.norm(n.origem_marketing) is null then 'sem-origem'
         else coalesce(a.funil_id, 'outras-origens')
       end as funil_id,
       case
         when exists (
           select 1 from public.meta_insights_diario m
           where m.verba > 0
             and (public.norm(m.campanha_nome) = coalesce(ca.campanha_norm, public.norm(n.utm_campaign))
                  or m.campanha_id in (select cn.campanha_id from public.meta_campanha_nomes cn
                                       where cn.nome_norm = coalesce(ca.campanha_norm, public.norm(n.utm_campaign))))
         ) then 'trafego'
         else 'organico'
       end as tipo,
       i.negocio_id is not null as importado
from public.pipedrive_negocios n
left join public.funil_apelidos a on a.valor_norm = public.norm(n.origem_marketing)
left join public.campanha_apelidos ca on ca.apelido_norm = public.norm(n.utm_campaign)
left join public.pipedrive_importados i on i.negocio_id = n.id
where n.pipeline_id in (
        select jsonb_array_elements_text(c.valor)::integer from public.cic_config c
        where c.chave = 'pipelines_incluidos')
  and coalesce(n.lost_reason, '') <> coalesce(public.cfg_text('motivo_perda_teste'), '[aut] Teste');

-- ---------- D) vw_kpi_dia com no-show (coluna nova no fim) e verba ligada ao funil pelo ID ----------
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
  select (n.add_time at time zone p.tz)::date as dia, n.funil_id, n.tipo,
         1 as optin, 0 as mql, 0 as sql, 0 as agendadas, 0 as realizadas, 0 as vendas,
         0::numeric as faturamento, 0::numeric as cash, 0::numeric as verba,
         0::bigint as impressoes, 0::bigint as cliques, null::bigint as page_views, 0 as opp, 0 as noshow
  from public.vw_negocios n, p where n.add_time is not null and not n.importado
  union all
  select (n.mql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,1,0,0,0,0,0,0,0,0,0,null,0,0
  from public.vw_negocios n, p where n.mql_em is not null and not n.importado
  union all
  select (n.sql_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,1,0,0,0,0,0,0,0,0,null,0,0
  from public.vw_negocios n, p where n.sql_em is not null and not (n.importado and n.sql_na_criacao)
  union all
  select n.data_agendamento, n.funil_id, n.tipo, 0,0,0,1,0,0,0,0,0,0,0,null,0,0
  from public.vw_negocios n where n.data_agendamento is not null
  union all
  select n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,1,0,0,0,0,0,0,null,0,0
  from public.vw_negocios n where n.data_reuniao is not null and n.reuniao_realizada = 72
  union all
  select (n.won_time at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,1,
         coalesce(n.valor, 0), coalesce(n.cash_collected, 0), 0,0,0,null,0,0
  from public.vw_negocios n, p where n.status = 'won' and n.won_time is not null
  union all
  select m.dia,
         coalesce((select fc.funil_id from public.funil_campanhas fc
                   where fc.campanha_id = m.campanha_id or fc.campanha_norm = public.norm(m.campanha_nome)
                   order by (fc.campanha_id = m.campanha_id) desc nulls last limit 1), 'sem-funil'),
         'trafego', 0,0,0,0,0,0,0,0, m.verba, m.impressoes, m.cliques_link, m.page_views, 0, 0
  from public.meta_insights_diario m
  union all
  select (o.opp_em at time zone p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,0,0,0,0,0,0,null,1,0
  from public.vw_negocios n join opp o on o.negocio_id = n.id, p
  union all
  -- No-show: Reunião Realizada = Noshow (74), no dia da reunião
  select n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,0,0,0,0,0,0,0,null,0,1
  from public.vw_negocios n where n.data_reuniao is not null and n.reuniao_realizada = 74
)
select l.dia, l.funil_id, l.tipo,
       sum(l.verba) as verba, sum(l.impressoes) as impressoes, sum(l.cliques) as cliques, sum(l.page_views) as page_views,
       sum(l.optin) as optin, sum(l.mql) as mql, sum(l.sql) as sql, sum(l.agendadas) as agendadas,
       sum(l.realizadas) as realizadas, sum(l.vendas) as vendas, sum(l.faturamento) as faturamento, sum(l.cash) as cash,
       sum(l.opp) as opp, sum(l.noshow) as noshow
from linhas l, p
where l.dia >= p.d0
group by l.dia, l.funil_id, l.tipo;

-- ---------- C e D) vw_qualidade ----------
drop view if exists public.vw_qualidade;
create view public.vw_qualidade with (security_invoker = on) as
with p as (
  select coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo') as tz,
         coalesce(public.cfg_text('data_inicio'), '2026-11-20')::date as d0
),
src_anuncio as (select jsonb_array_elements_text(valor) as v from public.cic_config where chave = 'utm_source_anuncio'),
med_anuncio as (select jsonb_array_elements_text(valor) as v from public.cic_config where chave = 'utm_medium_anuncio'),
campanha_funil as (
  select m.campanha_nome, m.dia, m.verba,
         (select fc.funil_id from public.funil_campanhas fc
          where fc.campanha_id = m.campanha_id or fc.campanha_norm = public.norm(m.campanha_nome)
          order by (fc.campanha_id = m.campanha_id) desc nulls last limit 1) as funil_id
  from public.meta_insights_diario m
)
select 'sem_origem'::text as alerta, 'Negócio sem Origem Marketing'::text as titulo_alerta,
       n.id as negocio_id, n.titulo, n.funil_id, n.add_time as quando, null::text as detalhe
from public.vw_negocios n where n.funil_id = 'sem-origem'
union all
select 'origem_desconhecida', 'Origem fora dos funis conhecidos', n.id, n.titulo, n.funil_id, n.add_time, n.origem_marketing
from public.vw_negocios n where n.funil_id = 'outras-origens'
union all
select 'moeda', 'Negócio em moeda diferente de USD (tratado como USD)', n.id, n.titulo, n.funil_id, n.add_time, n.moeda
from public.vw_negocios n where coalesce(n.moeda, 'USD') <> coalesce(public.cfg_text('moeda'), 'USD')
union all
select 'venda_sem_valor', 'Venda sem Valor', n.id, n.titulo, n.funil_id, n.won_time, null
from public.vw_negocios n where n.status = 'won' and coalesce(n.valor, 0) = 0
union all
select 'ganho_sem_cash', 'Ganho sem Cash Collected', n.id, n.titulo, n.funil_id, n.won_time, null
from public.vw_negocios n where n.status = 'won' and n.cash_collected is null
union all
-- C) lead de funil que deveria trazer UTM e chegou sem nenhum dado de rastreio
select 'sem_rastreio', 'Lead sem dado de rastreio (chegou sem UTM)', n.id, n.titulo, n.funil_id, n.add_time,
       coalesce(n.origin, '') || case when n.importado then ' · importado' else '' end
from public.vw_negocios n
join public.funis f on f.id = n.funil_id and f.espera_utm
, p
where not n.importado and (n.add_time at time zone p.tz)::date >= p.d0
  and public.norm(n.utm_source) is null and public.norm(n.utm_campaign) is null
union all
-- C) UTM com cara de anúncio que não bate com nenhuma campanha da Meta (só fonte ou meio de anúncio)
select 'utm_sem_campanha', 'UTM de anúncio sem campanha da Meta correspondente', n.id, n.titulo, n.funil_id, n.add_time,
       n.utm_campaign || ' · ' || coalesce(n.utm_source, '') || ' / ' || coalesce(n.utm_medium, '')
from public.vw_negocios n
where n.tipo = 'organico' and n.utm_campaign is not null
  and (public.norm(n.utm_source) in (select v from src_anuncio) or public.norm(n.utm_medium) in (select v from med_anuncio))
  and exists (select 1 from public.meta_insights_diario)
union all
select 'email_como_pass', 'Origem de e-mail entrando como Aplicação PASS (não é tráfego pago)', n.id, n.titulo, n.funil_id, n.add_time, n.utm_source
from public.vw_negocios n
where n.funil_id = 'aplicacao-pass-bio' and (n.utm_source ilike '%activecampaign%' or n.utm_source ilike '%monday%')
union all
select 'campanha_sem_funil', 'Campanha com verba sem funil ligado', null::bigint, c.campanha_nome, 'sem-funil',
       max(c.dia)::timestamptz, 'US$ ' || sum(c.verba)::text
from campanha_funil c where c.funil_id is null and c.verba > 0 group by c.campanha_nome
union all
select 'funil_sem_verba', 'Funil que roda tráfego sem verba ligada', null::bigint, f.nome, f.id, null::timestamptz,
       'sem verba e sem UTM: corrigir'
from public.funis f
where f.roda_trafego and f.ativo and not exists (select 1 from campanha_funil c where c.funil_id = f.id and c.verba > 0)
union all
-- D) reunião que já passou e o closer ainda não marcou (Realizada vazia ou "Não")
select 'reuniao_sem_marcacao', 'Reunião que já passou sem marcação (Realizada vazia ou Não)', n.id, n.titulo, n.funil_id,
       n.data_reuniao::timestamptz,
       'reunião em ' || to_char(n.data_reuniao, 'DD/MM') || ' · Realizada: ' || case when n.reuniao_realizada = 73 then 'Não' else 'vazia' end
from public.vw_negocios n, p
where n.data_reuniao is not null and n.data_reuniao >= p.d0
  and n.data_reuniao < (now() at time zone p.tz)::date
  and (n.reuniao_realizada is null or n.reuniao_realizada = 73);

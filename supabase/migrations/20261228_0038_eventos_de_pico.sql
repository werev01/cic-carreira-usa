-- CIC Carreira USA · 0038 (28/12): base dos eventos de pico (doc 49).
-- 1) Cadastro de eventos (template: evento novo = linha nova). 2) Cada evento vira um funil filho de "Eventos de pico".
-- 3) Verba por campanha: mapa manual primeiro, depois o padrão de nome do evento. 4) Marcos do evento (pesquisa,
-- ao vivo, aplicação, sinal) pelo campo "Sim" do Pipedrive, com data. 5) vw_kpi_dia ganha as colunas dos marcos.

-- 1. eventos
create table if not exists public.eventos (
  id               text primary key,
  funil_id         text not null unique,
  nome             text not null,
  origem_marketing text not null unique,          -- Origem Marketing do negócio no pipeline de eventos
  tipo             text,
  datas            date[] not null,               -- dias do evento (O Grande Plano tem 2 aulas)
  inicio_captacao  date not null,
  fim_captacao     date not null,                 -- último dia que conta para a meta de inscritos
  campanha_padroes text[] not null default '{}',  -- padrões (LIKE) sobre o nome normalizado da campanha da Meta
  metas            jsonb not null default '{}',
  ordem            int not null default 0,
  ativo            boolean not null default true,
  criado_em        timestamptz not null default now()
);
alter table public.eventos enable row level security;

create policy "leitura liberada" on public.eventos for select to authenticated using ((select public.cic_tem_acesso()));

create policy "leitura colaborador" on public.eventos for select to authenticated using ((select public.cic_colab()));

-- Metas (Japa, 28/12): inscritos em número; o resto em % (base dita em cada chave).
insert into public.eventos (id, funil_id, nome, origem_marketing, tipo, datas, inicio_captacao, fim_captacao, campanha_padroes, metas, ordem) values
 ('boom-de-janeiro-091226', 'evt-boom-de-janeiro-091226', 'Boom de Janeiro', 'Boom de Janeiro 091226', 'Webinar',
  array['2026-12-09']::date[], '2026-11-25', '2026-12-09', array['gd_wb_0912%'],
  '{"inscritos":400,"pesquisa_inscritos":0.6,"ao_vivo_inscritos":0.5,"aplicacao_ao_vivo":0.2,"mql_inscritos":0.6,"vendas_aplicacao":0.25}', 10),
 ('o-grande-plano-180127', 'evt-o-grande-plano-180127', 'O Grande Plano', 'O Grande Plano 180127', 'Aulas',
  array['2027-01-18','2027-01-19']::date[], '2026-12-23', '2027-01-18', array['%gp2027%'],
  '{"inscritos":600,"pesquisa_inscritos":0.6,"ao_vivo_inscritos":0.5,"aplicacao_ao_vivo":0.2,"mql_inscritos":0.6,"vendas_aplicacao":0.25}', 20)
on conflict (id) do update set nome = excluded.nome, datas = excluded.datas, inicio_captacao = excluded.inicio_captacao,
  fim_captacao = excluded.fim_captacao, campanha_padroes = excluded.campanha_padroes, metas = excluded.metas;

-- 2. funis filhos
alter table public.funis add column if not exists grupo text;
insert into public.funis (id, nome, pipeline_id, roda_trafego, ativo, ordem, espera_utm, grupo) values
 ('evt-boom-de-janeiro-091226', 'Evento · Boom de Janeiro 09/12', 4, true, true, 131, true, 'eventos-de-pico'),
 ('evt-o-grande-plano-180127', 'Evento · O Grande Plano 18/01', 4, true, true, 132, true, 'eventos-de-pico')
on conflict (id) do update set nome = excluded.nome, grupo = excluded.grupo;
-- O funil pai fica só para negócio do pipeline de eventos sem evento cadastrado; a verba agora cai nos filhos.
update public.funis set nome = 'Eventos de pico (sem evento cadastrado)', roda_trafego = false, grupo = 'eventos-de-pico' where id = 'eventos-de-pico';
update public.funil_campanhas set funil_id = 'evt-boom-de-janeiro-091226', atualizado_em = now() where funil_id = 'eventos-de-pico' and campanha_norm like 'gd_wb_0912%';
update public.funil_campanhas set funil_id = 'evt-o-grande-plano-180127', atualizado_em = now() where funil_id = 'eventos-de-pico' and campanha_norm like '%gp2027%';

-- 3. funil da campanha: mapa manual, depois padrão do evento; null = sem funil
create or replace function public.funil_da_campanha(p_id text, p_nome text)
 returns text language sql stable set search_path to '' as $$
  select coalesce(
    (select fc.funil_id from public.funil_campanhas fc
      where fc.campanha_id = p_id or fc.campanha_norm = public.norm(p_nome)
      order by (fc.campanha_id = p_id) desc nulls last limit 1),
    (select e.funil_id from public.eventos e
      where e.ativo and public.norm(p_nome) like any (e.campanha_padroes)
      order by e.inicio_captacao desc limit 1)) $$;

-- 4. vw_negocios: negócio do pipeline de eventos vai para o funil do evento (pela Origem Marketing)
create or replace view public.vw_negocios with (security_invoker = on) as
 SELECT n.id, n.titulo, n.pipeline_id, n.stage_id, n.status, n.valor, n.moeda, n.add_time, n.won_time, n.lost_time,
    n.lost_reason, n.owner_id, n.origin, n.origem_marketing, n.qualificacao, n.mql_em, n.sql_em, n.reuniao_agendada,
    n.reuniao_realizada, n.data_agendamento, n.data_reuniao, n.vendedor_reuniao, n.pre_vendas_reuniao, n.cash_collected,
    n.utm_source, n.utm_medium, n.utm_campaign, n.utm_content, n.utm_term, n.bruto, n.atualizado_em, n.mql_na_criacao, n.sql_na_criacao,
    CASE
      WHEN n.pipeline_id = public.cfg_text('pipeline_eventos_de_pico')::integer THEN
        COALESCE((SELECT e.funil_id FROM public.eventos e WHERE public.norm(e.origem_marketing) = public.norm(n.origem_marketing) LIMIT 1), 'eventos-de-pico')
      WHEN public.norm(n.origem_marketing) IS NULL THEN 'sem-origem'
      ELSE COALESCE(a.funil_id, 'outras-origens')
    END AS funil_id,
    CASE
      WHEN EXISTS (SELECT 1 FROM public.meta_insights_diario m
                    WHERE m.verba > 0 AND (public.norm(m.campanha_nome) = COALESCE(ca.campanha_norm, public.norm(n.utm_campaign))
                       OR m.campanha_id IN (SELECT cn.campanha_id FROM public.meta_campanha_nomes cn
                                             WHERE cn.nome_norm = COALESCE(ca.campanha_norm, public.norm(n.utm_campaign))))) THEN 'trafego'
      ELSE 'organico'
    END AS tipo,
    (i.negocio_id IS NOT NULL) AS importado
   FROM public.pipedrive_negocios n
     LEFT JOIN public.funil_apelidos a ON a.valor_norm = public.norm(n.origem_marketing)
     LEFT JOIN public.campanha_apelidos ca ON ca.apelido_norm = public.norm(n.utm_campaign)
     LEFT JOIN public.pipedrive_importados i ON i.negocio_id = n.id
  WHERE n.pipeline_id IN (SELECT jsonb_array_elements_text(c.valor)::integer FROM public.cic_config c WHERE c.chave = 'pipelines_incluidos')
    AND COALESCE(n.lost_reason, '') <> COALESCE(public.cfg_text('motivo_perda_teste'), '[aut] Teste');

-- 5. marcos do evento: o campo "Sim" do Pipedrive é a regra (Japa, 28/12); a data é quando o campo virou Sim
insert into public.cic_config (chave, valor) values ('marcos_evento', '{
  "pesquisa":  {"campo": "de0fe47b8c52a43622dcb19c43c0fefc24549090", "sim": "64",  "etapa": "27"},
  "ao_vivo":   {"campo": "1481f9ffd6b54d211dc8b418bc4e1d288b89ff2f", "sim": "68",  "etapa": "19"},
  "aplicacao": {"campo": "88f934a67ca6fd5468707eca991983ad002d9c77", "sim": "66",  "etapa": "20"},
  "sinal":     {"campo": "379189e4d3d8899f7065d91d69533e9c1e3037a3", "sim": "271", "etapa": "33"}}')
on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();

create table if not exists public.negocio_marcos (
  negocio_id bigint not null,
  marco      text not null,
  em         timestamptz not null,
  fonte      text not null,            -- campo (trigger), etapa ou estimado (carga de 28/12)
  primary key (negocio_id, marco)
);
alter table public.negocio_marcos enable row level security;

create policy "leitura liberada" on public.negocio_marcos for select to authenticated using ((select public.cic_tem_acesso()));

create or replace function public.trg_negocio_marcos()
 returns trigger language plpgsql security definer set search_path to '' as $$
declare k text; c jsonb;
begin
  for k, c in select key, value from jsonb_each(coalesce((select valor from public.cic_config where chave = 'marcos_evento'), '{}'::jsonb)) loop
    if new.bruto ->> (c->>'campo') = c->>'sim' then
      insert into public.negocio_marcos (negocio_id, marco, em, fonte)
      values (new.id, k, case when tg_op = 'INSERT' then coalesce(new.add_time, now()) else now() end, 'campo')
      on conflict (negocio_id, marco) do nothing;
    elsif new.bruto ? (c->>'campo') then
      delete from public.negocio_marcos where negocio_id = new.id and marco = k;   -- campo voltou para Não ou vazio
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.trg_negocio_marcos() from public, anon, authenticated;

-- carga do que já está Sim: data da etapa correspondente; sem etapa, dia do evento (ao vivo, aplicação, sinal) ou entrada
insert into public.negocio_marcos (negocio_id, marco, em, fonte)
select n.id, k.key,
       coalesce(et.em, case when k.key <> 'pesquisa' then greatest(n.add_time, ev.inicio) end, n.add_time),
       case when et.em is not null then 'etapa' else 'estimado' end
from public.pipedrive_negocios n
cross join lateral jsonb_each((select valor from public.cic_config where chave = 'marcos_evento')) k
left join lateral (select min(e.ocorrido_em) em from public.pipedrive_eventos e
                    where e.negocio_id = n.id and e.tipo = 'etapa' and e.valor_novo = k.value->>'etapa') et on true
left join lateral (select ((ev.datas[1] + time '22:00') at time zone 'America/Sao_Paulo') inicio from public.eventos ev
                    where public.norm(ev.origem_marketing) = public.norm(n.origem_marketing)) ev on true
where n.bruto ->> (k.value->>'campo') = k.value->>'sim' and n.add_time is not null
on conflict (negocio_id, marco) do nothing;


create trigger negocio_marcos after insert or update of bruto on public.pipedrive_negocios
  for each row execute function public.trg_negocio_marcos();

-- 6. vw_kpi_dia: verba pelo funil_da_campanha e 4 colunas novas no fim (pesquisa, ao_vivo, aplicacao, sinal)
create or replace view public.vw_kpi_dia with (security_invoker = on) as
 WITH p AS (
   SELECT COALESCE(public.cfg_text('fuso'), 'America/Sao_Paulo') AS tz,
          COALESCE(public.cfg_text('data_inicio'), '2026-11-20')::date AS d0
 ), opp AS (
   SELECT e.negocio_id, min(e.ocorrido_em) AS opp_em FROM public.pipedrive_eventos e
    WHERE e.tipo = 'qualificacao' AND e.valor_novo = '63' GROUP BY e.negocio_id
 ), linhas AS (
   SELECT (n.add_time AT TIME ZONE p.tz)::date AS dia, n.funil_id, n.tipo, 1 AS optin, 0 AS mql, 0 AS sql, 0 AS agendadas, 0 AS realizadas, 0 AS vendas,
          0::numeric AS faturamento, 0::numeric AS cash, 0::numeric AS verba, 0::bigint AS impressoes, 0::bigint AS cliques, NULL::bigint AS page_views,
          0 AS opp, 0 AS noshow, 0 AS pesquisa, 0 AS ao_vivo, 0 AS aplicacao, 0 AS sinal
     FROM public.vw_negocios n, p WHERE n.add_time IS NOT NULL AND NOT n.importado
   UNION ALL
   SELECT (n.mql_em AT TIME ZONE p.tz)::date, n.funil_id, n.tipo, 0,1,0,0,0,0, 0,0,0, 0,0,NULL, 0,0, 0,0,0,0
     FROM public.vw_negocios n, p WHERE n.mql_em IS NOT NULL AND NOT n.importado
   UNION ALL
   SELECT (n.sql_em AT TIME ZONE p.tz)::date, n.funil_id, n.tipo, 0,0,1,0,0,0, 0,0,0, 0,0,NULL, 0,0, 0,0,0,0
     FROM public.vw_negocios n, p WHERE n.sql_em IS NOT NULL AND NOT (n.importado AND n.sql_na_criacao)
   UNION ALL
   SELECT n.data_agendamento, n.funil_id, n.tipo, 0,0,0,1,0,0, 0,0,0, 0,0,NULL, 0,0, 0,0,0,0
     FROM public.vw_negocios n WHERE n.data_agendamento IS NOT NULL
   UNION ALL
   SELECT n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,1,0, 0,0,0, 0,0,NULL, 0,0, 0,0,0,0
     FROM public.vw_negocios n WHERE n.data_reuniao IS NOT NULL AND n.reuniao_realizada = 72
   UNION ALL
   SELECT (n.won_time AT TIME ZONE p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,1, COALESCE(n.valor, 0), COALESCE(n.cash_collected, 0), 0, 0,0,NULL, 0,0, 0,0,0,0
     FROM public.vw_negocios n, p WHERE n.status = 'won' AND n.won_time IS NOT NULL
   UNION ALL
   SELECT m.dia, COALESCE(public.funil_da_campanha(m.campanha_id, m.campanha_nome), 'sem-funil'), 'trafego', 0,0,0,0,0,0, 0,0, m.verba, m.impressoes, m.cliques_link, m.page_views, 0,0, 0,0,0,0
     FROM public.meta_insights_diario m
   UNION ALL
   SELECT (o.opp_em AT TIME ZONE p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,0, 0,0,0, 0,0,NULL, 1,0, 0,0,0,0
     FROM public.vw_negocios n JOIN opp o ON o.negocio_id = n.id, p
   UNION ALL
   SELECT n.data_reuniao, n.funil_id, n.tipo, 0,0,0,0,0,0, 0,0,0, 0,0,NULL, 0,1, 0,0,0,0
     FROM public.vw_negocios n WHERE n.data_reuniao IS NOT NULL AND n.reuniao_realizada = 74
   UNION ALL
   SELECT (mk.em AT TIME ZONE p.tz)::date, n.funil_id, n.tipo, 0,0,0,0,0,0, 0,0,0, 0,0,NULL, 0,0,
          (mk.marco = 'pesquisa')::int, (mk.marco = 'ao_vivo')::int, (mk.marco = 'aplicacao')::int, (mk.marco = 'sinal')::int
     FROM public.negocio_marcos mk JOIN public.vw_negocios n ON n.id = mk.negocio_id, p
    WHERE NOT n.importado
 )
 SELECT l.dia, l.funil_id, l.tipo, sum(l.verba) AS verba, sum(l.impressoes) AS impressoes, sum(l.cliques) AS cliques,
        sum(l.page_views) AS page_views, sum(l.optin) AS optin, sum(l.mql) AS mql, sum(l.sql) AS sql, sum(l.agendadas) AS agendadas,
        sum(l.realizadas) AS realizadas, sum(l.vendas) AS vendas, sum(l.faturamento) AS faturamento, sum(l.cash) AS cash,
        sum(l.opp) AS opp, sum(l.noshow) AS noshow,
        sum(l.pesquisa) AS pesquisa, sum(l.ao_vivo) AS ao_vivo, sum(l.aplicacao) AS aplicacao, sum(l.sinal) AS sinal
   FROM linhas l, p
  WHERE l.dia >= p.d0
  GROUP BY l.dia, l.funil_id, l.tipo;

-- 7. vw_qualidade e mkt_verba passam a usar o funil_da_campanha (troca só a subconsulta do funil)
do $$
declare d text;
begin
  d := pg_get_viewdef('public.vw_qualidade'::regclass);
  d := regexp_replace(d, '\(\s*SELECT fc\.funil_id\s+FROM funil_campanhas fc.*?LIMIT 1\)', 'funil_da_campanha(m.campanha_id, m.campanha_nome)');
  if d !~ 'funil_da_campanha' then raise exception 'vw_qualidade: subconsulta do funil não encontrada'; end if;
  execute 'create or replace view public.vw_qualidade with (security_invoker = on) as ' || d;
end $$;

create or replace function public.mkt_verba(p_ini date, p_fim date)
 returns table(campanha text, campanha_nome text, funil_id text, verba numeric)
 language sql stable security definer set search_path to '' as $$
  select public.norm(m.campanha_nome), max(m.campanha_nome),
         coalesce(public.funil_da_campanha(max(m.campanha_id), max(m.campanha_nome)), 'sem-funil'),
         sum(m.verba)
  from public.meta_insights_diario m
  where public.cic_tem_acesso() and m.dia between p_ini and p_fim
  group by public.norm(m.campanha_nome)
  having sum(m.verba) > 0 $$;

-- CIC Carreira USA · 0039 (28/12): dados da tela Eventos de pico (doc 49). Só gestor.
-- evento_leads: um negócio do evento por linha, com marcos, comercial, rastreio e respostas da pesquisa (ids das opções).
-- evento_verba: verba da Meta por dia e campanha das campanhas do evento (funil_da_campanha = funil do evento).
create or replace function public.evento_leads(p_evento text)
 returns table(negocio_id bigint, entrada timestamptz, dia date, pos_evento boolean, tipo text,
               utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
               pesquisa_em timestamptz, ao_vivo_em timestamptz, aplicacao_em timestamptz, sinal_em timestamptz, tempo_live numeric,
               mql boolean, sql boolean, agendado boolean, realizado boolean, venda boolean, valor numeric, cash numeric,
               perdido boolean, aberto boolean, stage_id int, qualificacao int,
               permissao text, ingles text, situacao text, problema text, bloqueio text)
 language sql stable security definer set search_path to '' as $$
  with ev as (select e.* from public.eventos e where e.id = p_evento),
       tz as (select coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo') z)
  select n.id, n.add_time, (n.add_time at time zone tz.z)::date, (n.add_time at time zone tz.z)::date > ev.fim_captacao, n.tipo,
         n.utm_source, n.utm_medium, n.utm_campaign, n.utm_content, n.utm_term,
         (select m.em from public.negocio_marcos m where m.negocio_id = n.id and m.marco = 'pesquisa'),
         (select m.em from public.negocio_marcos m where m.negocio_id = n.id and m.marco = 'ao_vivo'),
         (select m.em from public.negocio_marcos m where m.negocio_id = n.id and m.marco = 'aplicacao'),
         (select m.em from public.negocio_marcos m where m.negocio_id = n.id and m.marco = 'sinal'),
         nullif(n.bruto->>'b93c74ac6a037589fc12f5598a62f2d2039100f0', '')::numeric,
         n.mql_em is not null, n.sql_em is not null, n.data_agendamento is not null, n.reuniao_realizada = 72,
         n.status = 'won', case when n.status = 'won' then n.valor end, case when n.status = 'won' then n.cash_collected end,
         n.status = 'lost', n.status = 'open', n.stage_id, n.qualificacao,
         n.bruto->>'75d8243d145154658bc08d169836098a154bd04a', n.bruto->>'02154c05b0d9bdbfe275576dedaae740dcaa22bc',
         n.bruto->>'002abfacf99bdb9824c83742625f373d22a4cf1c', n.bruto->>'e49d0f8878bdd6d173cc6213308fa058d66c10a4',
         n.bruto->>'226e44bd040faa39c51e056a972fba5a0374822a'
  from public.vw_negocios n, ev, tz
  where public.cic_tem_acesso() and n.funil_id = ev.funil_id and not n.importado $$;

create or replace function public.evento_verba(p_evento text)
 returns table(dia date, campanha text, campanha_nome text, verba numeric, impressoes bigint, cliques bigint)
 language sql stable security definer set search_path to '' as $$
  select m.dia, public.norm(m.campanha_nome), max(m.campanha_nome), sum(m.verba), sum(m.impressoes)::bigint, sum(m.cliques_link)::bigint
  from public.meta_insights_diario m, public.eventos e
  where public.cic_tem_acesso() and e.id = p_evento
    and public.funil_da_campanha(m.campanha_id, m.campanha_nome) = e.funil_id
  group by m.dia, public.norm(m.campanha_nome)
  having sum(m.verba) > 0 $$;

revoke all on function public.evento_leads(text) from public, anon;
revoke all on function public.evento_verba(text) from public, anon;
grant execute on function public.evento_leads(text) to authenticated;
grant execute on function public.evento_verba(text) to authenticated;

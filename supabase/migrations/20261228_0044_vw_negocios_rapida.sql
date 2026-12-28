-- CIC Carreira USA · 0044 (28/12): vw_negocios mais rápida (tela Desempenho estourava o tempo).
-- O que pesava: para cada negócio a view varria a tabela da Meta (norm em cada linha) para saber se é tráfego.
-- Agora a lista de campanhas pagas é montada uma vez por consulta (IN sem correlação, vira hash).
-- Ajuste de MQL e evento continuam como subconsulta por linha (são leituras por chave, baratas) para não
-- atrapalhar as consultas que buscam um negócio só. Mesmas colunas, mesmo resultado (conferido com EXCEPT).
create or replace view public.vw_negocios with (security_invoker = true) as
SELECT n.id, n.titulo, n.pipeline_id, n.stage_id, n.status, n.valor, n.moeda, n.add_time, n.won_time, n.lost_time, n.lost_reason,
    n.owner_id, n.origin, n.origem_marketing, n.qualificacao,
    CASE WHEN n.qualificacao = 60 THEN NULL::timestamptz
         ELSE COALESCE((SELECT (c.valor ->> n.id::text)::timestamptz FROM public.cic_config c WHERE c.chave = 'mql_em_ajuste'), n.mql_em) END AS mql_em,
    n.sql_em, n.reuniao_agendada, n.reuniao_realizada, n.data_agendamento, n.data_reuniao, n.vendedor_reuniao, n.pre_vendas_reuniao,
    n.cash_collected, n.utm_source, n.utm_medium, n.utm_campaign, n.utm_content, n.utm_term, n.bruto, n.atualizado_em,
    n.mql_na_criacao, n.sql_na_criacao,
    CASE
      WHEN n.pipeline_id = public.cfg_text('pipeline_eventos_de_pico')::integer THEN COALESCE((SELECT e.funil_id FROM public.eventos e WHERE public.norm(e.origem_marketing) = public.norm(n.origem_marketing) LIMIT 1), 'eventos-de-pico')
      WHEN public.norm(n.origem_marketing) IS NULL THEN 'sem-origem'
      ELSE COALESCE(a.funil_id, 'outras-origens')
    END AS funil_id,
    CASE WHEN COALESCE(ca.campanha_norm, public.norm(n.utm_campaign)) IN (
           SELECT public.norm(m.campanha_nome) FROM public.meta_insights_diario m WHERE m.verba > 0
           UNION
           SELECT cn.nome_norm FROM public.meta_campanha_nomes cn WHERE cn.campanha_id IN (SELECT m2.campanha_id FROM public.meta_insights_diario m2 WHERE m2.verba > 0))
         THEN 'trafego' ELSE 'organico' END AS tipo,
    i.negocio_id IS NOT NULL AS importado
FROM public.pipedrive_negocios n
  LEFT JOIN public.funil_apelidos a ON a.valor_norm = public.norm(n.origem_marketing)
  LEFT JOIN public.campanha_apelidos ca ON ca.apelido_norm = public.norm(n.utm_campaign)
  LEFT JOIN public.pipedrive_importados i ON i.negocio_id = n.id
WHERE n.pipeline_id IN (SELECT jsonb_array_elements_text(c.valor)::integer FROM public.cic_config c WHERE c.chave = 'pipelines_incluidos')
  AND COALESCE(n.lost_reason, '') <> COALESCE(public.cfg_text('motivo_perda_teste'), '[aut] Teste');

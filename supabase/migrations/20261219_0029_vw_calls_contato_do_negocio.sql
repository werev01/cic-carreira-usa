-- 0029 · vw_calls volta a ler o contato do lead (e-mail, telefone, pessoa) direto do negócio (19/12/2026)
-- Outro chat tinha mudado a vw_calls em 19/12 para ler o contato do registro do negócio no Pipedrive
-- (bruto->person_id), e a 0028 recriou a view a partir de uma leitura anterior, apagando isso.
-- Aqui volta a regra, mantendo tudo da 0028 (security_invoker, uma linha por call, motivo da persona).
-- Valores gravados na própria análise têm prioridade; o resto vem do negócio.

create or replace view public.vw_calls with (security_invoker = on) as
 SELECT a.id,
    a.negocio_id,
    a.activity_id,
    COALESCE(a.lead, n.titulo) AS lead,
    a.closer_nome,
    a.closer_opcao,
    COALESCE(a.data_call, n.data_reuniao) AS data_call,
    a.duracao_min,
    a.nota_final,
    a.pesos_avaliados,
    a.resultado,
    a.tipo,
    n.status AS status_negocio,
    n.valor AS valor_negocio,
    n.moeda,
    p.persona,
    p.nivel_consciencia,
    a.citacoes_total,
    a.citacoes_nao_encontradas,
        CASE
            WHEN (COALESCE(a.citacoes_total, 0) = 0) THEN NULL::numeric
            ELSE round(((a.citacoes_nao_encontradas)::numeric / (a.citacoes_total)::numeric), 2)
        END AS taxa_sem_lastro,
    ( SELECT count(*) AS count FROM call_pendencias pe WHERE ((pe.analise_id = a.id) AND (pe.severidade = 'alta'::text))) AS pendencias_altas,
    ( SELECT count(*) AS count FROM call_pendencias pe WHERE (pe.analise_id = a.id)) AS pendencias,
    a.prompt_versao,
    a.modelo,
    a.custo_usd,
    a.criado_em,
    a.gravacao_url AS link_gravacao,
        CASE WHEN (a.arquivo_id IS NULL) THEN NULL::text ELSE ('https://drive.google.com/open?id='::text || a.arquivo_id) END AS link_transcricao,
        CASE WHEN (a.negocio_id IS NULL) THEN NULL::text ELSE ('https://carreirausa.pipedrive.com/deal/'::text || a.negocio_id) END AS link_negocio,
    COALESCE(a.pessoa_id, NULLIF(n.bruto->'person_id'->>'value','')::bigint) AS pessoa_id,
    COALESCE(a.email, (SELECT e->>'value' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n.bruto->'person_id'->'email') = 'array' THEN n.bruto->'person_id'->'email' ELSE '[]'::jsonb END) e
                       ORDER BY (e->>'primary')::boolean DESC NULLS LAST LIMIT 1)) AS email,
    COALESCE(a.telefone, (SELECT e->>'value' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n.bruto->'person_id'->'phone') = 'array' THEN n.bruto->'person_id'->'phone' ELSE '[]'::jsonb END) e
                       ORDER BY (e->>'primary')::boolean DESC NULLS LAST LIMIT 1)) AS telefone,
    a.resumo,
    p.persona_motivo,
    p.persona_gap,
    COALESCE(cp.rubrica_nota, a.prompt_versao) AS rubrica_nota
   FROM call_analises a
     LEFT JOIN pipedrive_negocios n ON n.id = a.negocio_id
     LEFT JOIN call_perfis p ON p.analise_id = a.id
     LEFT JOIN call_prompts cp ON cp.versao = a.prompt_versao
  WHERE NOT EXISTS (SELECT 1 FROM call_analises b WHERE b.activity_id = a.activity_id AND b.id > a.id);
revoke all on public.vw_calls from anon;

-- 0034 · Rubrica V05: nota técnica + condução da call, perguntas do closer e fala na call (22/12/2026)
-- A V05 (Gabi com o Mata) separa a nota em duas: a nota técnica (etapas, pesos novos, vai em nota_final)
-- e a condução (média de quatro critérios, fora da nota técnica). E traz dois indicadores: perguntas do
-- closer e proporção de fala lead x closer, estimada pelo volume de texto.
-- O texto da rubrica fica só em call_prompts (o repositório é público). A V05 entrou desativada e com
-- régua própria (rubrica_nota = 'V05'): as notas dela não se comparam com as da V03/V04.
--
-- 1) colunas novas em call_analises
-- 2) gravar_analise_call preenche as colunas (o JSON inteiro continua em bruto)
-- 3) vw_calls ganha as colunas no fim e regua_ativa, para a tela abrir na régua da rubrica ativa

-- ---------- 1) colunas ----------
alter table public.call_analises
  add column if not exists nota_conducao   numeric(4,2),
  add column if not exists conducao        jsonb,
  add column if not exists perguntas_closer integer,
  add column if not exists fala_lead_pct   integer,
  add column if not exists fala_closer_pct integer;

comment on column public.call_analises.nota_conducao is 'V05: condução da call, média simples de diálogo, linguagem, aprofundamento e controle (0 a 10). Não entra em nota_final.';
comment on column public.call_analises.conducao is 'V05: [{criterio, nota, comentario}] dos quatro critérios da condução.';
comment on column public.call_analises.perguntas_closer is 'V05: perguntas do closer que pedem resposta do lead, contadas pela IA.';
comment on column public.call_analises.fala_lead_pct is 'V05: % das palavras da transcrição ditas pelo lado do lead. Estimativa por volume de texto, não por tempo.';
comment on column public.call_analises.fala_closer_pct is 'V05: % das palavras da transcrição ditas pelo closer.';

-- ---------- 2) gravação ----------
create or replace function public.gravar_analise_call(p jsonb)
 returns bigint
 language plpgsql
 set search_path to 'public'
as $function$
declare
  d jsonb := coalesce(p->'dados', '{}'::jsonb);
  v_id bigint;
  v_perfil bigint;
  v_negocio bigint := nullif(p->>'negocio_id','')::bigint;
  v_closer integer;
  v_closer_nome text;
  v_vend text;
  x jsonb;
  -- V05: números vindos da IA só entram se forem números de verdade
  v_cond numeric := case when d->>'nota_conducao' ~ '^-?[0-9]+(\.[0-9]+)?$' then (d->>'nota_conducao')::numeric end;
  v_perg integer := case when d->>'perguntas_closer' ~ '^[0-9]+(\.0+)?$' then round((d->>'perguntas_closer')::numeric)::integer end;
  v_flead integer := case when d->>'fala_lead_pct' ~ '^[0-9]+(\.[0-9]+)?$' then round((d->>'fala_lead_pct')::numeric)::integer end;
  v_fclos integer := case when d->>'fala_closer_pct' ~ '^[0-9]+(\.[0-9]+)?$' then round((d->>'fala_closer_pct')::numeric)::integer end;
  v_crit jsonb := case when jsonb_typeof(d->'conducao') = 'array' then d->'conducao' end;
begin
  if v_negocio is not null and not exists (select 1 from pipedrive_negocios where id = v_negocio) then
    v_negocio := null;
  end if;
  -- closer (0028): o dono é o "Vendedor da Reunião" do negócio no Pipedrive (fonte da verdade).
  -- A lista de participantes só vale quando o campo está vazio.
  select n.vendedor_reuniao into v_vend from pipedrive_negocios n where n.id = v_negocio;
  if v_vend ~ '^[0-9]+$' and exists (select 1 from closers where opcao_id = v_vend::integer) then
    v_closer := v_vend::integer;
    select a.closer_nome into v_closer_nome from call_analises a
     where a.closer_opcao = v_closer and a.closer_nome is not null
     group by a.closer_nome order by count(*) desc limit 1;
    if v_closer_nome is null then select nome into v_closer_nome from closers where opcao_id = v_closer; end if;
  else
    select opcao_id into v_closer from closers
     where p->>'closer_nome' is not null
       and lower(split_part(nome,' ',1)) = lower(split_part(trim(p->>'closer_nome'),' ',1))
     order by ativo desc limit 1;
    v_closer_nome := p->>'closer_nome';
  end if;

  insert into call_analises (activity_id, negocio_id, pessoa_id, closer_opcao, closer_nome, data_call, duracao_min,
    resultado, nota_final, pesos_avaliados, resumo, feedback_closer, prompt_versao, modelo, tokens_entrada, tokens_saida,
    custo_usd, arquivo_id, gravacao_url, bruto, relatorio_md, tipo, lead, manter, citacoes_total, citacoes_nao_encontradas,
    conferencia, atualizado_em,
    nota_conducao, conducao, perguntas_closer, fala_lead_pct, fala_closer_pct)
  values ((p->>'activity_id')::bigint, v_negocio, nullif(p->>'pessoa_id','')::bigint, v_closer, v_closer_nome,
    nullif(p->>'data_call','')::date, nullif(p->>'duracao_min','')::integer,
    d->>'resultado', nullif(d->>'nota_final','')::numeric, nullif(d->>'pesos_avaliados','')::numeric,
    d->>'resumo', d->>'feedback_closer', p->>'prompt_versao', p->>'modelo',
    nullif(p->>'tokens_entrada','')::integer, nullif(p->>'tokens_saida','')::integer, nullif(p->>'custo_usd','')::numeric,
    p->>'arquivo_id', p->>'gravacao_url', d, p->>'relatorio_md', d->>'tipo', d->>'lead', d->>'manter',
    nullif(p->>'citacoes_total','')::integer, nullif(p->>'citacoes_nao_encontradas','')::integer, p->'conferencia', now(),
    v_cond, v_crit, v_perg, v_flead, v_fclos)
  on conflict (activity_id, prompt_versao) do update set
    negocio_id = excluded.negocio_id, pessoa_id = excluded.pessoa_id, closer_opcao = excluded.closer_opcao,
    closer_nome = excluded.closer_nome, data_call = excluded.data_call, duracao_min = excluded.duracao_min,
    resultado = excluded.resultado, nota_final = excluded.nota_final, pesos_avaliados = excluded.pesos_avaliados,
    resumo = excluded.resumo, feedback_closer = excluded.feedback_closer, modelo = excluded.modelo,
    tokens_entrada = excluded.tokens_entrada, tokens_saida = excluded.tokens_saida, custo_usd = excluded.custo_usd,
    arquivo_id = excluded.arquivo_id, gravacao_url = excluded.gravacao_url, bruto = excluded.bruto,
    relatorio_md = excluded.relatorio_md, tipo = excluded.tipo, lead = excluded.lead, manter = excluded.manter,
    citacoes_total = excluded.citacoes_total, citacoes_nao_encontradas = excluded.citacoes_nao_encontradas,
    conferencia = excluded.conferencia, atualizado_em = now(),
    nota_conducao = excluded.nota_conducao, conducao = excluded.conducao, perguntas_closer = excluded.perguntas_closer,
    fala_lead_pct = excluded.fala_lead_pct, fala_closer_pct = excluded.fala_closer_pct
  returning id into v_id;

  -- refaz os filhos
  delete from call_notas where analise_id = v_id;
  delete from call_pontos where analise_id = v_id;
  delete from call_objecoes where analise_id = v_id;
  delete from call_pendencias where analise_id = v_id;
  delete from call_treinos where analise_id = v_id;
  delete from call_perfis where analise_id = v_id;

  for x in select * from jsonb_array_elements(coalesce(d->'notas','[]'::jsonb)) loop
    insert into call_notas (analise_id, item, etapa, nota, peso, avaliado, comentario)
    values (v_id, coalesce(x->>'item','outro'), x->>'etapa', nullif(x->>'nota','')::numeric,
            nullif(x->>'peso','')::integer, coalesce((x->>'avaliado')::boolean, true), x->>'comentario')
    on conflict (analise_id, item) do nothing;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(d->'pontos','[]'::jsonb)) loop
    if x->>'tipo' in ('forte','fraco') then
      insert into call_pontos (analise_id, tipo, etapa, citacao, minuto, o_que_faltou, pergunta_sugerida, citacao_status, citacao_taxa)
      values (v_id, x->>'tipo', x->>'etapa', x->>'citacao', x->>'minuto', x->>'o_que_faltou', x->>'pergunta_sugerida',
              x->>'citacao_status', nullif(x->>'citacao_taxa','')::numeric);
    end if;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(d->'objecoes','[]'::jsonb)) loop
    insert into call_objecoes (analise_id, tipo_matriz, mapeada, onde_nasceu, conducao, citacao, minuto, citacao_status, citacao_taxa)
    values (v_id, x->>'tipo_matriz', (x->>'mapeada')::boolean, x->>'onde_nasceu', x->>'conducao', x->>'citacao', x->>'minuto',
            x->>'citacao_status', nullif(x->>'citacao_taxa','')::numeric);
  end loop;

  for x in select * from jsonb_array_elements(coalesce(d->'pendencias','[]'::jsonb)) loop
    insert into call_pendencias (analise_id, tipo, severidade, texto, evidencia_status)
    values (v_id, coalesce(x->>'tipo','outro'),
            case when x->>'severidade' in ('alta','media','baixa') then x->>'severidade' else null end,
            x->>'texto', x->>'evidencia_status');
  end loop;

  for x in select * from jsonb_array_elements(coalesce(d->'treinos','[]'::jsonb)) loop
    insert into call_treinos (analise_id, prioridade, habilidade, etapa, aula, exercicio)
    values (v_id, nullif(x->>'prioridade','')::integer, x->>'habilidade', x->>'etapa', x->>'aula', x->>'exercicio');
  end loop;

  if jsonb_typeof(d->'perfil') = 'object' then
    insert into call_perfis (analise_id, negocio_id, pessoa_id, persona, nivel_consciencia, persona_motivo, persona_gap, bruto)
    values (v_id, v_negocio, nullif(p->>'pessoa_id','')::bigint, d->'perfil'->>'persona', d->'perfil'->>'nivel_consciencia',
            nullif(trim(d->'perfil'->>'persona_motivo'),''), nullif(trim(d->'perfil'->>'persona_gap'),''), d->'perfil')
    returning id into v_perfil;
    for x in select * from jsonb_array_elements(coalesce(d->'perfil'->'dores','[]'::jsonb)) loop
      insert into call_dores (perfil_id, especie, categoria, texto, origem)
      values (v_perfil,
              case when x->>'especie' in ('dor','desejo') then x->>'especie' else null end,
              x->>'categoria', x->>'texto',
              case when x->>'origem' in ('dito','deduzido','ausente') then x->>'origem' else null end);
    end loop;
  end if;

  perform registrar_tentativa_call(jsonb_build_object('activity_id', p->>'activity_id', 'prompt_versao', p->>'prompt_versao',
    'negocio_id', p->>'negocio_id', 'situacao', 'gravado', 'erro', null));
  return v_id;
end;
$function$;

-- ---------- 3) vw_calls: mesmas 36 colunas da 0029, mais as da V05 no fim ----------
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
    COALESCE(cp.rubrica_nota, a.prompt_versao) AS rubrica_nota,
    a.nota_conducao,
    a.conducao,
    a.perguntas_closer,
    a.fala_lead_pct,
    a.fala_closer_pct,
    -- a régua da rubrica que está rodando agora: a tela abre nela, e não na versão mais nova que existir
    COALESCE(cp.rubrica_nota, a.prompt_versao) = (SELECT COALESCE(x.rubrica_nota, x.versao) FROM call_prompts x WHERE x.ativo LIMIT 1) AS regua_ativa
   FROM call_analises a
     LEFT JOIN pipedrive_negocios n ON n.id = a.negocio_id
     LEFT JOIN call_perfis p ON p.analise_id = a.id
     LEFT JOIN call_prompts cp ON cp.versao = a.prompt_versao
  WHERE NOT EXISTS (SELECT 1 FROM call_analises b WHERE b.activity_id = a.activity_id AND b.id > a.id);
revoke all on public.vw_calls from anon;

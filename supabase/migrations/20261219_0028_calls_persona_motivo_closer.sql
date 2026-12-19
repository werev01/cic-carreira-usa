-- 0028 · Análise de Call: motivo do "não se encaixa", closer pelo Pipedrive e régua de nota (19/12/2026)
-- Decisões do Japa em 19/12 (doc 33). O texto da rubrica V04 NÃO fica aqui (repositório público):
-- ele é gravado direto em call_prompts.

-- 1. SEGURANÇA: vw_calls rodava como dono da view e ignorava as regras de acesso.
--    Sem login, só com a chave pública, dava para ler todas as análises (com e-mail e telefone).
--    Agora segue as regras das tabelas (security_invoker) e anon não lê mais.

-- 2. Persona: motivo e perfil que faltou, preenchidos pela rubrica V04 quando a persona é nao_se_encaixa.
alter table public.call_perfis add column if not exists persona_motivo text;
alter table public.call_perfis add column if not exists persona_gap text;
comment on column public.call_perfis.persona_motivo is 'Só com persona nao_se_encaixa: por que nenhuma persona cobre o lead (rubrica V04+).';
comment on column public.call_perfis.persona_gap is 'Só com persona nao_se_encaixa: o perfil que faltou, em 2 a 5 palavras, para agrupar e decidir persona nova.';

-- 3. Régua de nota: versões da rubrica que dão nota do mesmo jeito têm a mesma rubrica_nota.
--    A tela compara notas dentro da mesma régua, e a fila não reanalisa uma call que já tem
--    análise na mesma régua (a não ser que ela esteja em call_reprocessar).
alter table public.call_prompts add column if not exists rubrica_nota text;
update public.call_prompts set rubrica_nota = versao where rubrica_nota is null;
comment on column public.call_prompts.rubrica_nota is 'Versão cuja régua de nota esta rubrica segue. V04 = V03 (só acrescenta o motivo da persona).';

create table if not exists public.call_reprocessar (
  activity_id bigint primary key,
  motivo text,
  pedido_em timestamptz not null default now()
);
comment on table public.call_reprocessar is 'Calls que a fila deve reanalisar na rubrica ativa mesmo já tendo análise na mesma régua de nota.';
alter table public.call_reprocessar enable row level security;
drop policy if exists "leitura gestor" on public.call_reprocessar;
create policy "leitura gestor" on public.call_reprocessar for select using ((select public.cic_tem_acesso()));
revoke all on public.call_reprocessar from anon;

-- O que a fila considera já analisado, já traduzido para a versão ativa.
-- A fila compara prompt_versao com a versão ativa; esta view devolve a versão ativa
-- para toda call que já tem análise na mesma régua e não está marcada para reprocessar.
create or replace view public.vw_call_analisadas with (security_invoker = on) as
  with ativa as (select versao, coalesce(rubrica_nota, versao) as regua from public.call_prompts where ativo limit 1)
  select distinct a.activity_id,
         case when a.prompt_versao = (select versao from ativa) then a.prompt_versao
              when coalesce(p.rubrica_nota, p.versao) = (select regua from ativa)
                   and not exists (select 1 from public.call_reprocessar r where r.activity_id = a.activity_id)
              then (select versao from ativa)
              else a.prompt_versao end as prompt_versao
    from public.call_analises a
    join public.call_prompts p on p.versao = a.prompt_versao;
revoke all on public.vw_call_analisadas from anon;

-- 4. vw_calls: só a análise mais recente de cada call (reprocessar cria uma linha nova e
--    a antiga fica como histórico), mais persona_motivo, persona_gap e rubrica_nota no fim.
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
    a.pessoa_id,
    a.email,
    a.telefone,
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

-- 5. Gravação: closer pelo "Vendedor da Reunião" do Pipedrive e motivo da persona.
CREATE OR REPLACE FUNCTION public.gravar_analise_call(p jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  d jsonb := coalesce(p->'dados', '{}'::jsonb);
  v_id bigint;
  v_perfil bigint;
  v_negocio bigint := nullif(p->>'negocio_id','')::bigint;
  v_closer integer;
  v_closer_nome text;
  v_vend text;
  x jsonb;
begin
  if v_negocio is not null and not exists (select 1 from pipedrive_negocios where id = v_negocio) then
    v_negocio := null;
  end if;
  -- closer (0028): o dono é o "Vendedor da Reunião" do negócio no Pipedrive (fonte da verdade).
  -- A lista de participantes só vale quando o campo está vazio. Caso de origem: call da
  -- Daniela Fonseca, em que o Matheus entrou primeiro só para avisar do atraso da Paloma.
  select n.vendedor_reuniao into v_vend from pipedrive_negocios n where n.id = v_negocio;
  if v_vend ~ '^[0-9]+$' and exists (select 1 from closers where opcao_id = v_vend::integer) then
    v_closer := v_vend::integer;
    -- mesmo jeito de escrever o nome que as outras análises desse closer, para o filtro juntar tudo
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
    conferencia, atualizado_em)
  values ((p->>'activity_id')::bigint, v_negocio, nullif(p->>'pessoa_id','')::bigint, v_closer, v_closer_nome,
    nullif(p->>'data_call','')::date, nullif(p->>'duracao_min','')::integer,
    d->>'resultado', nullif(d->>'nota_final','')::numeric, nullif(d->>'pesos_avaliados','')::numeric,
    d->>'resumo', d->>'feedback_closer', p->>'prompt_versao', p->>'modelo',
    nullif(p->>'tokens_entrada','')::integer, nullif(p->>'tokens_saida','')::integer, nullif(p->>'custo_usd','')::numeric,
    p->>'arquivo_id', p->>'gravacao_url', d, p->>'relatorio_md', d->>'tipo', d->>'lead', d->>'manter',
    nullif(p->>'citacoes_total','')::integer, nullif(p->>'citacoes_nao_encontradas','')::integer, p->'conferencia', now())
  on conflict (activity_id, prompt_versao) do update set
    negocio_id = excluded.negocio_id, pessoa_id = excluded.pessoa_id, closer_opcao = excluded.closer_opcao,
    closer_nome = excluded.closer_nome, data_call = excluded.data_call, duracao_min = excluded.duracao_min,
    resultado = excluded.resultado, nota_final = excluded.nota_final, pesos_avaliados = excluded.pesos_avaliados,
    resumo = excluded.resumo, feedback_closer = excluded.feedback_closer, modelo = excluded.modelo,
    tokens_entrada = excluded.tokens_entrada, tokens_saida = excluded.tokens_saida, custo_usd = excluded.custo_usd,
    arquivo_id = excluded.arquivo_id, gravacao_url = excluded.gravacao_url, bruto = excluded.bruto,
    relatorio_md = excluded.relatorio_md, tipo = excluded.tipo, lead = excluded.lead, manter = excluded.manter,
    citacoes_total = excluded.citacoes_total, citacoes_nao_encontradas = excluded.citacoes_nao_encontradas,
    conferencia = excluded.conferencia, atualizado_em = now()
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

-- 6. Correção pontual: call da Daniela Fonseca (negócio 1112) é da Paloma, não do Matheus.
update public.call_analises set closer_opcao = 257, closer_nome = 'Paloma', atualizado_em = now()
 where id = 84 and negocio_id = 1112 and closer_nome = 'Matheus';

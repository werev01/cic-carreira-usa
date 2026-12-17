-- CIC Carreira USA | Analise de calls
-- Acrescenta os links da call (gravacao, transcricao e negocio no Pipedrive)
-- na lista e no detalhe, para a tela montar os botoes do topo.
--
-- A transcricao e o negocio ja existem no banco desde a primeira gravacao:
-- arquivo_id guarda o documento do Google e negocio_id o numero do Pipedrive.
-- A gravacao (gravacao_url) so passa a ser preenchida pelo workflow de analise.
--
-- Os links sao montados aqui, e nao na tela, para que o endereco do Pipedrive
-- fique num lugar so quando este CIC virar template de outra operacao.

-- as colunas no fim, para o "create or replace" aceitar
drop view if exists public.vw_calls cascade;

create or replace view public.vw_calls as
select
  a.id,
  a.negocio_id,
  a.activity_id,
  coalesce(a.lead, n.titulo)                      as lead,
  a.closer_nome,
  a.closer_opcao,
  coalesce(a.data_call, n.data_reuniao)           as data_call,
  a.duracao_min,
  a.nota_final,
  a.pesos_avaliados,
  a.resultado,
  a.tipo,
  n.status                                        as status_negocio,
  n.valor                                         as valor_negocio,
  n.moeda,
  p.persona,
  p.nivel_consciencia,
  a.citacoes_total,
  a.citacoes_nao_encontradas,
  -- quanto da análise não tem trecho comprovado na transcrição
  case when coalesce(a.citacoes_total, 0) = 0 then null
       else round(a.citacoes_nao_encontradas::numeric / a.citacoes_total, 2) end as taxa_sem_lastro,
  (select count(*) from public.call_pendencias pe
    where pe.analise_id = a.id and pe.severidade = 'alta')                        as pendencias_altas,
  (select count(*) from public.call_pendencias pe where pe.analise_id = a.id)     as pendencias,
  a.prompt_versao,
  a.modelo,
  a.custo_usd,
  a.criado_em,
  -- os tres links do topo da call
  a.gravacao_url                                                                  as link_gravacao,
  case when a.arquivo_id is null then null
       else 'https://drive.google.com/open?id=' || a.arquivo_id end                as link_transcricao,
  case when a.negocio_id is null then null
       else 'https://carreirausa.pipedrive.com/deal/' || a.negocio_id end         as link_negocio
from public.call_analises a
left join public.pipedrive_negocios n on n.id = a.negocio_id
left join public.call_perfis p on p.analise_id = a.id;

-- recriada junto porque o cascade acima derruba a funcao
create or replace function public.call_detalhe(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not public.cic_tem_acesso() then null else (
    select jsonb_build_object(
      'call', to_jsonb(v),
      'relatorio_md', a.relatorio_md,
      'feedback_closer', a.feedback_closer,
      'resumo', a.resumo,
      'manter', a.manter,
      'conferencia', a.conferencia,
      'notas', coalesce((select jsonb_agg(to_jsonb(x) order by x.peso desc, x.item)
                           from public.call_notas x where x.analise_id = a.id), '[]'::jsonb),
      'pontos', coalesce((select jsonb_agg(to_jsonb(x) order by x.tipo, x.id)
                           from public.call_pontos x where x.analise_id = a.id), '[]'::jsonb),
      'objecoes', coalesce((select jsonb_agg(to_jsonb(x) order by x.id)
                             from public.call_objecoes x where x.analise_id = a.id), '[]'::jsonb),
      'pendencias', coalesce((select jsonb_agg(to_jsonb(x) order by
                               case x.severidade when 'alta' then 1 when 'media' then 2 else 3 end, x.id)
                               from public.call_pendencias x where x.analise_id = a.id), '[]'::jsonb),
      'treinos', coalesce((select jsonb_agg(to_jsonb(x) order by x.prioridade)
                            from public.call_treinos x where x.analise_id = a.id), '[]'::jsonb),
      'dores', coalesce((select jsonb_agg(to_jsonb(d) order by d.especie, d.id)
                          from public.call_dores d
                          join public.call_perfis pf on pf.id = d.perfil_id
                         where pf.analise_id = a.id), '[]'::jsonb)
    )
    from public.call_analises a
    join public.vw_calls v on v.id = a.id
    where a.id = p_id
  ) end;
$$;

revoke all on function public.call_detalhe(bigint) from public, anon;
grant execute on function public.call_detalhe(bigint) to authenticated;

-- a leitura da view segue a policy das tabelas por baixo
grant select on public.vw_calls to authenticated;

-- conferencia
select id, lead, link_transcricao is not null as tem_transcricao,
       link_negocio is not null as tem_negocio,
       link_gravacao is not null as tem_gravacao
from public.vw_calls order by id;

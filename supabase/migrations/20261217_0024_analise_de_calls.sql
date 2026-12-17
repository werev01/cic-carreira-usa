-- 0024 · Análise de calls no portal (doc 33)
-- Projeto Supabase: cic-carreira-usa
-- O que faz:
--   1) libera a leitura das tabelas call_* para quem tem acesso ao CIC (hoje, só gestor)
--   2) vw_calls: uma linha por call analisada, para a lista da tela
--   3) call_detalhe(): tudo de uma call (relatório, notas, pontos, objeções, pendências, treino e perfil)
-- As tabelas e a função de gravação já existiam; aqui só entra o que o portal precisa para ler.
-- O n8n continua gravando pelo service role, que não passa por RLS.

-- 1) Leitura pelo portal. Mesmo critério das outras telas de gestão.
create policy "leitura gestor" on public.call_analises   for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_notas      for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_pontos     for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_objecoes   for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_pendencias for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_treinos    for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_perfis     for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_dores      for select using (public.cic_tem_acesso());
create policy "leitura gestor" on public.call_prompts    for select using (public.cic_tem_acesso());

-- 2) Lista da tela. Nota e resultado sempre juntos: call que fechou pode ter nota baixa (doc 33).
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
  a.criado_em
from public.call_analises a
left join public.pipedrive_negocios n on n.id = a.negocio_id
left join public.call_perfis p on p.analise_id = a.id;

-- 3) Uma call inteira, em um objeto só. Evita seis idas ao banco para abrir uma call.
create or replace function public.call_detalhe(p_id bigint)
returns jsonb
language sql
stable
security definer
set search_path to ''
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

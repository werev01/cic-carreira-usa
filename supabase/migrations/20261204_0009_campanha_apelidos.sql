-- CIC Carreira USA · migration 0009: apelidos de campanha (revisão de dezembro, item 1).
-- Problema: a campanha GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE foi renomeada na Meta para
-- GD_AD_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE, mas os anúncios continuam mandando o nome antigo na utm_campaign.
-- Como o vínculo lead x campanha é pelo nome, os leads pagos do PASS viraram orgânicos e a verba ficou "Sem funil".
-- Solução: tabela de apelidos (utm_campaign que chega -> nome atual da campanha na Meta), usada na regra de pago.
-- Template: cada operação preenche a sua; origem 'manual' agora, 'automatico' quando o workflow da Meta
-- passar a registrar nomes antigos sozinho.

create table if not exists public.campanha_apelidos (
  apelido_norm  text primary key,          -- norm(utm_campaign) como chega no CRM
  campanha_norm text not null,             -- norm(nome atual da campanha na Meta)
  origem        text not null default 'manual',
  observacao    text,
  criado_em     timestamptz not null default now()
);
alter table public.campanha_apelidos enable row level security;
drop policy if exists "leitura liberada" on public.campanha_apelidos;
create policy "leitura liberada" on public.campanha_apelidos
  for select to authenticated using (public.cic_tem_acesso());
revoke all on public.campanha_apelidos from anon;

insert into public.campanha_apelidos (apelido_norm, campanha_norm, origem, observacao) values
  ('gd_se_captacao_leads_igfb_q_novo_type', 'gd_ad_captacao_leads_igfb_q_novo_type', 'manual',
   'Renomeada na Meta (SE para AD); anúncios seguem com o nome antigo na UTM. Revisão de 04/12/2026.')
on conflict (apelido_norm) do update set campanha_norm = excluded.campanha_norm, observacao = excluded.observacao;

-- Mapa campanha -> funil passa a usar o nome atual (aprovado pelo Matheus em 04/12).
update public.funil_campanhas
   set campanha_norm = 'gd_ad_captacao_leads_igfb_q_novo_type',
       campanha_nome = 'GD_AD_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE',
       proposta_auto = false, aprovado = true, atualizado_em = now()
 where campanha_norm = 'gd_se_captacao_leads_igfb_q_novo_type';

-- vw_negocios: regra de pago considera o apelido (mesmas colunas, mesma ordem).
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
           where public.norm(m.campanha_nome) = coalesce(ca.campanha_norm, public.norm(n.utm_campaign))
             and m.verba > 0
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

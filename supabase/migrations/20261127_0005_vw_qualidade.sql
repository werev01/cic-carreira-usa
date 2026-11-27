-- CIC Carreira USA · migration 0005: painel de qualidade dos dados (doc 13, seção 13). Uma linha por problema.
create view public.vw_qualidade with (security_invoker = on) as
select 'sem_origem'::text as alerta, 'Negócio sem Origem Marketing'::text as titulo_alerta, n.id as negocio_id, n.titulo, n.funil_id, n.add_time as quando, null::text as detalhe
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
select 'utm_sem_campanha', 'UTM de anúncio sem campanha da Meta correspondente', n.id, n.titulo, n.funil_id, n.add_time, n.utm_campaign
from public.vw_negocios n
where n.tipo = 'organico' and n.utm_campaign is not null
  and public.norm(n.utm_source) in ('ig', 'instagram', 'fb', 'facebook', 'metaads', 'meta', 'meta ads')
  and exists (select 1 from public.meta_insights_diario)
union all
select 'email_como_pass', 'Origem de e-mail entrando como Aplicação PASS (não é tráfego pago)', n.id, n.titulo, n.funil_id, n.add_time, n.utm_source
from public.vw_negocios n
where n.funil_id = 'aplicacao-pass-bio' and (n.utm_source ilike '%activecampaign%' or n.utm_source ilike '%monday%')
union all
select 'campanha_sem_funil', 'Campanha com verba sem funil ligado', null, m.campanha_nome, 'sem-funil', max(m.dia)::timestamptz, 'US$ ' || sum(m.verba)::text
from public.meta_insights_diario m
left join public.funil_campanhas fc on fc.campanha_norm = public.norm(m.campanha_nome)
where fc.funil_id is null and m.verba > 0
group by m.campanha_nome
union all
select 'funil_sem_verba', 'Funil que roda tráfego sem verba ligada', null, f.nome, f.id, null, 'sem verba e sem UTM: corrigir'
from public.funis f
where f.roda_trafego and f.ativo
  and not exists (
    select 1 from public.meta_insights_diario m
    join public.funil_campanhas fc on fc.campanha_norm = public.norm(m.campanha_nome)
    where fc.funil_id = f.id and m.verba > 0);

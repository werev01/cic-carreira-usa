-- CIC Carreira USA · 0042 (28/12): evento_verba passa a devolver o conjunto de anúncios (aba Canais e campanhas, doc 49).
-- A Meta grava por conjunto; os leads de janeiro trazem o conjunto em utm_term ({{adset.name}}).
drop function if exists public.evento_verba(text);
create function public.evento_verba(p_evento text)
 returns table(dia date, campanha text, campanha_nome text, conjunto text, conjunto_nome text, verba numeric, impressoes bigint, cliques bigint)
 language sql stable security definer set search_path to '' as $$
  select m.dia, public.norm(m.campanha_nome), max(m.campanha_nome), public.norm(m.conjunto_nome), max(m.conjunto_nome),
         sum(m.verba), sum(m.impressoes)::bigint, sum(m.cliques_link)::bigint
  from public.meta_insights_diario m, public.eventos e
  where public.cic_tem_acesso() and e.id = p_evento
    and public.funil_da_campanha(m.campanha_id, m.campanha_nome) = e.funil_id
  group by m.dia, public.norm(m.campanha_nome), public.norm(m.conjunto_nome)
  having sum(m.verba) > 0 $$;
revoke all on function public.evento_verba(text) from public, anon;
grant execute on function public.evento_verba(text) to authenticated;

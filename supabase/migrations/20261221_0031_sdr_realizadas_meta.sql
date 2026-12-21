-- 0031 · Tela SDRs (21/12, decisões do Japa)
-- 1. realizadas_periodo(p_ini, p_fim): calls realizadas da empresa por dia e por quem agendou (SDR, IA SDR ou
--    "Closers e outros"), para o gráfico de meta de calls realizadas da tela SDRs (meta = soma das metas dos closers).
-- 2. reativacao_periodo perde a coluna "voltaram" (lead antigo que voltou saiu da tela).

create or replace function public.realizadas_periodo(p_ini date, p_fim date)
 returns table(dia date, quem text, ordem int, realizadas int)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text;
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is distinct from 'gestor' or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

  return query
  select n.data_reuniao,
         coalesce(s.nome, 'Closers e outros'),
         case when s.tipo = 'ia' then 2 when s.opcao_id is not null then 1 else 3 end,
         count(*)::int
  from public.vw_negocios n
  left join public.sdrs s on s.opcao_id::text = n.pre_vendas_reuniao
  where n.reuniao_realizada = 72 and n.data_reuniao between p_ini and p_fim
  group by 1, 2, 3
  order by 1, 3, 2;
end
$function$;

revoke all on function public.realizadas_periodo(date, date) from public, anon;
grant execute on function public.realizadas_periodo(date, date) to authenticated;

drop function if exists public.reativacao_periodo(date, date);
create function public.reativacao_periodo(p_ini date, p_fim date)
 returns table(pre_vendas text, nome text, papel text, agendamentos int, realizadas int, vendas int, faturamento numeric)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text; v_tz text; v_funil text;
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is distinct from 'gestor' or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

  v_tz    := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_funil := coalesce(public.cfg_text('funil_reativacao'), 'ativacao-de-base');

  return query
  with quem as (
    select x.opcao_id::text as pv, x.nome, case when x.tipo = 'ia' then 'ia' else 'sdr' end as papel from public.sdrs x
    union all
    select c.pre_vendas_opcao::text, c.nome, 'closer' from public.closers c where c.pre_vendas_opcao is not null
  ), n as (
    select coalesce(y.pre_vendas_reuniao, '-') as pv, y.status, y.valor, y.won_time,
           y.data_agendamento, y.data_reuniao, y.reuniao_realizada
    from public.vw_negocios y
    where y.funil_id = v_funil
  ), ev as (
    select n.pv, 'ag'::text as k, 0::numeric as v from n where n.data_agendamento between p_ini and p_fim
    union all
    select n.pv, 're', 0 from n where n.reuniao_realizada = 72 and n.data_reuniao between p_ini and p_fim
    union all
    select n.pv, 'vd', coalesce(n.valor, 0) from n where n.status = 'won' and (n.won_time at time zone v_tz)::date between p_ini and p_fim
  )
  select ev.pv, coalesce(q.nome, case when ev.pv = '-' then 'Sem pré-vendas' else 'Outros' end), coalesce(q.papel, 'outros'),
         (count(*) filter (where ev.k = 'ag'))::int, (count(*) filter (where ev.k = 're'))::int,
         (count(*) filter (where ev.k = 'vd'))::int, coalesce(sum(ev.v) filter (where ev.k = 'vd'), 0)
  from ev left join quem q on q.pv = ev.pv
  group by ev.pv, q.nome, q.papel;
end
$function$;

revoke all on function public.reativacao_periodo(date, date) from public, anon;
grant execute on function public.reativacao_periodo(date, date) to authenticated;

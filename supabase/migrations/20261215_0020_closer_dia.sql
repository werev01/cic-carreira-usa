-- 0020 · closer_dia(p_mes): uma linha por closer e por dia do mês (util, calls realizadas, vendas, faturamento, cash)
-- Alimenta os gráficos de ritmo (ideal x real x projeção). Mesmas regras do closer_mes: calls = Realizada Sim por data_reuniao;
-- vendas = ganhos por won_time no fuso do CIC. Gestor vê todos, closer só o próprio. SDR não acessa.
create or replace function public.closer_dia(p_mes date default null)
returns table (opcao_id integer, nome text, dia date, util boolean,
               calls integer, vendas integer, faturamento numeric, cash numeric)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_papel  text;
  v_closer int;
  v_tz     text := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_hoje   date;
  v_m      date;
  v_fim    date;
  v_nao    date[];
begin
  select a.papel, a.closer_opcao into v_papel, v_closer
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is null or v_papel not in ('gestor','closer') then return; end if;

  v_hoje := (now() at time zone v_tz)::date;
  v_m    := date_trunc('month', coalesce(p_mes, v_hoje)::timestamp)::date;
  v_fim  := (date_trunc('month', coalesce(p_mes, v_hoje)::timestamp) + interval '1 month - 1 day')::date;
  v_nao  := coalesce((select array(select jsonb_array_elements_text(c.valor)::date
                                   from public.cic_config c where c.chave = 'dias_nao_uteis')), '{}'::date[]);

  return query
  with dias as (
    select g::date as d from generate_series(v_m::timestamp, v_fim::timestamp, interval '1 day') g
  ), cl as (
    select c.opcao_id, c.nome from public.closers c
    where c.ativo and (v_papel = 'gestor' or c.opcao_id = v_closer)
  ), calls as (
    select c.opcao_id, n.data_reuniao as d, count(*)::int as n
    from public.vw_negocios n
    join public.closers c on c.opcao_id::text = n.vendedor_reuniao
    where n.reuniao_realizada = 72 and n.data_reuniao between v_m and v_fim
    group by c.opcao_id, n.data_reuniao
  ), vend as (
    select c.opcao_id, (n.won_time at time zone v_tz)::date as d, count(*)::int as n,
           coalesce(sum(n.valor), 0) as fat, coalesce(sum(n.cash_collected), 0) as cash
    from public.vw_negocios n
    join public.closers c on c.opcao_id::text = n.vendedor_reuniao
    where n.status = 'won' and (n.won_time at time zone v_tz)::date between v_m and v_fim
    group by c.opcao_id, (n.won_time at time zone v_tz)::date
  )
  select cl.opcao_id, cl.nome, d.d,
         (extract(isodow from d.d) < 6 and d.d <> all(v_nao)),
         coalesce(ca.n, 0), coalesce(ve.n, 0), coalesce(ve.fat, 0), coalesce(ve.cash, 0)
  from cl cross join dias d
  left join calls ca on ca.opcao_id = cl.opcao_id and ca.d = d.d
  left join vend  ve on ve.opcao_id = cl.opcao_id and ve.d = d.d
  order by cl.nome, d.d;
end
$$;

revoke all on function public.closer_dia(date) from public, anon;
grant execute on function public.closer_dia(date) to authenticated;

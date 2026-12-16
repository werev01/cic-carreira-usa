-- 0021 · telas dos closers e SDRs por período (hoje, ontem, semana, mês, personalizado)
-- Antes tudo era por mês. Agora o núcleo recebe data inicial e final. Meta de calls e de faturamento = meta do mês
-- proporcional aos dias úteis do período (meta do mês x dias úteis do período no mês / dias úteis do mês; período que
-- atravessa meses soma as partes). Conversão e ticket mantêm a meta do mês do fim do período.
-- Remuneração só vem preenchida quando o período é um mês inteiro. closer_mes(p_mes) continua existindo (mês cheio).

create or replace function public.closer_mes_core(p_ini date, p_fim date, p_papel text, p_closer int, p_ver_remuneracao boolean)
returns setof public.closer_mes_linha
language plpgsql stable security definer set search_path to ''
as $$
#variable_conflict use_column
declare
  v_tz     text := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_hoje   date;
  v_m      date;
  v_fim    date;
  v_nao    date[];
  v_cambio numeric := coalesce(public.cfg_text('cambio_brl')::numeric, 5.5);
  v_cash   numeric := coalesce(public.cfg_text('cash_mes_pct')::numeric, 0.65);
  v_fixo   numeric := coalesce(public.cfg_text('fixo_closer_brl')::numeric, 2500);
  v_bonus  numeric := coalesce(public.cfg_text('bonus_max_pct')::numeric, 0.015);
  v_piso   numeric := coalesce(public.cfg_text('piso_calls_bonus')::numeric, 80);
  v_tot    int;
  v_cheio  boolean;
  v_rem    boolean;
  v_dec    int;
  v_rest   int;
begin
  v_hoje := (now() at time zone v_tz)::date;
  v_m    := p_ini;
  v_fim  := p_fim;
  -- remuneração só faz sentido com o mês fechado inteiro selecionado
  v_cheio := (p_ini = date_trunc('month', p_ini::timestamp)::date
              and p_fim = (date_trunc('month', p_ini::timestamp) + interval '1 month - 1 day')::date);
  v_rem   := p_ver_remuneracao and v_cheio;
  v_nao  := coalesce((select array(select jsonb_array_elements_text(c.valor)::date)
                      from public.cic_config c where c.chave = 'dias_nao_uteis'), '{}'::date[]);

  -- Ritmo: dias úteis decorridos incluem hoje; dias restantes são os depois de hoje.
  select count(*), count(*) filter (where d <= v_hoje), count(*) filter (where d > v_hoje)
    into v_tot, v_dec, v_rest
  from (select g::date as d
        from generate_series(v_m::timestamp, v_fim::timestamp, interval '1 day') g
        where extract(isodow from g) < 6 and g::date <> all(v_nao)) x;

  return query
  with meses as (
    select m.mes_ini,
      (select count(*) from generate_series(m.mes_ini::timestamp, (m.mes_ini + interval '1 month - 1 day')::timestamp, interval '1 day') g
        where extract(isodow from g) < 6 and g::date <> all(v_nao)) as uteis_mes,
      (select count(*) from generate_series(greatest(m.mes_ini, v_m)::timestamp, least((m.mes_ini + interval '1 month - 1 day')::date, v_fim)::timestamp, interval '1 day') g
        where extract(isodow from g) < 6 and g::date <> all(v_nao)) as uteis_per
    from (select g::date as mes_ini from generate_series(date_trunc('month', v_m::timestamp), date_trunc('month', v_fim::timestamp), interval '1 month') g) m
  ), agg as (
    select c.opcao_id,
      count(*) filter (where n.reuniao_realizada = 72 and n.data_reuniao between v_m and v_fim) as realizadas,
      count(*) filter (where n.status = 'won' and (n.won_time at time zone v_tz)::date between v_m and v_fim) as vendas,
      coalesce(sum(n.valor) filter (where n.status = 'won' and (n.won_time at time zone v_tz)::date between v_m and v_fim), 0) as fat,
      coalesce(sum(n.cash_collected) filter (where n.status = 'won' and (n.won_time at time zone v_tz)::date between v_m and v_fim), 0) as cash
    from public.vw_negocios n
    left join public.closers c on c.opcao_id::text = n.vendedor_reuniao
    group by c.opcao_id
  ), base as (
    select cl.opcao_id, cl.nome from public.closers cl
     where cl.ativo and (p_papel = 'gestor' or cl.opcao_id = p_closer)
    union all
    select null::int, 'Sem closer'::text where p_papel = 'gestor'
  ), y as (
    select b.opcao_id, b.nome,
      coalesce(a.realizadas, 0) as realizadas, coalesce(a.vendas, 0) as vendas,
      coalesce(a.fat, 0) as fat, coalesce(a.cash, 0) as cash,
      (select nullif(round(sum(mc.valor * me.uteis_per / nullif(me.uteis_mes, 0)), 2), 0) from public.metas_closer mc join meses me on me.mes_ini = mc.mes
        where mc.opcao_id = b.opcao_id and mc.kpi = 'calls_realizadas') as m_calls,
      (select mc.valor from public.metas_closer mc where mc.mes = date_trunc('month', v_fim::timestamp)::date and mc.opcao_id = b.opcao_id and mc.kpi = 'conversao') as m_conv,
      (select mc.valor from public.metas_closer mc where mc.mes = date_trunc('month', v_fim::timestamp)::date and mc.opcao_id = b.opcao_id and mc.kpi = 'ticket_medio') as m_ticket,
      (select nullif(round(sum(mc.valor * me.uteis_per / nullif(me.uteis_mes, 0)), 2), 0) from public.metas_closer mc join meses me on me.mes_ini = mc.mes
        where mc.opcao_id = b.opcao_id and mc.kpi = 'faturamento') as m_fat
    from base b
    left join agg a on a.opcao_id is not distinct from b.opcao_id
  ), z as (
    select y.*,
      case when v_dec > 0 then y.realizadas::numeric / v_dec * v_tot end as pc,
      case when v_dec > 0 then y.fat / v_dec * v_tot end as pf,
      (select f.degrau from public.faixas_comissao f where f.faturamento_min <= y.fat order by f.ordem desc limit 1) as deg,
      (select f.libera_bonus from public.faixas_comissao f where f.faturamento_min <= y.fat order by f.ordem desc limit 1) as libera,
      coalesce((select f.comissao_pct from public.faixas_comissao f where f.faturamento_min <= y.fat order by f.ordem desc limit 1),
               (select f.comissao_pct from public.faixas_comissao f order by f.ordem limit 1)) as pct,
      (select f.degrau from public.faixas_comissao f
        where f.faturamento_min <= coalesce(case when v_dec > 0 then y.fat / v_dec * v_tot end, 0)
        order by f.ordem desc limit 1) as deg_proj,
      (select f.degrau from public.faixas_comissao f where f.faturamento_min > y.fat order by f.ordem limit 1) as deg_prox,
      (select f.faturamento_min - y.fat from public.faixas_comissao f where f.faturamento_min > y.fat order by f.ordem limit 1) as falta
    from y
  )
  select z.opcao_id, z.nome, v_m,
    v_tot, v_dec, v_rest,
    z.realizadas, z.vendas, z.fat, z.cash,
    round(z.vendas::numeric / nullif(z.realizadas, 0), 4),
    round(z.fat / nullif(z.vendas, 0), 2),
    z.m_calls, z.m_conv, z.m_ticket, z.m_fat,
    round(z.pc), round(z.pf),
    case when z.m_calls is not null and v_rest > 0 then round(greatest(z.m_calls - z.realizadas, 0) / v_rest, 1) end,
    case when z.m_fat   is not null and v_rest > 0 then round(greatest(z.m_fat - z.fat, 0) / v_rest, 0) end,
    case when v_rem and z.opcao_id is not null then coalesce(z.deg, 'Abaixo do piso') end,
    case when v_rem and z.opcao_id is not null then z.pct end,
    -- comissão sobre o cash collected já registrado no CRM (regra da planilha), em reais
    case when v_rem and z.opcao_id is not null then round(z.cash * z.pct * v_cambio, 2) end,
    case when v_rem and z.opcao_id is not null then v_fixo end,
    -- bônus máximo (todas as metas batidas): só de Prata para cima e com o piso de calls
    case when v_rem and z.opcao_id is not null
         then case when coalesce(z.libera, false) and z.realizadas >= v_piso then round(v_bonus * z.fat * v_cambio, 2) else 0 end end,
    case when v_rem and z.opcao_id is not null then (coalesce(z.libera, false) and z.realizadas >= v_piso) end,
    case when v_rem and z.opcao_id is not null then coalesce(z.deg_proj, 'Abaixo do piso') end,
    case when v_rem and z.opcao_id is not null then z.deg_prox end,
    case when v_rem and z.opcao_id is not null then z.falta end
  from z
  order by z.fat desc, z.nome;
end
$$;


create or replace function public.closer_mes(p_mes date default null)
returns setof public.closer_mes_linha
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_papel  text;
  v_closer int;
  v_m      date := date_trunc('month', coalesce(p_mes, (now() at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date)::timestamp)::date;
begin
  select a.papel, a.closer_opcao into v_papel, v_closer
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is null then return; end if;
  return query
  select * from public.closer_mes_core(
    v_m, (v_m + interval '1 month - 1 day')::date, v_papel, v_closer,
    v_papel = 'gestor' or coalesce(public.cfg_text('mostrar_remuneracao_closer'), 'false')::boolean
  );
end
$$;

create or replace function public.closer_periodo(p_ini date, p_fim date)
returns setof public.closer_mes_linha
language plpgsql stable security definer set search_path to ''
as $$
declare
  v_papel  text;
  v_closer int;
begin
  select a.papel, a.closer_opcao into v_papel, v_closer
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is null or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;
  return query
  select * from public.closer_mes_core(
    p_ini, p_fim, v_papel, v_closer,
    v_papel = 'gestor' or coalesce(public.cfg_text('mostrar_remuneracao_closer'), 'false')::boolean
  );
end
$$;

-- closer_dia passa a receber o período
drop function if exists public.closer_dia(date);
create or replace function public.closer_dia(p_ini date, p_fim date)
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
  if p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;
  v_m    := p_ini;
  v_fim  := p_fim;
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


drop function if exists public.closer_mes_core(date, text, int, boolean);
revoke all on function public.closer_mes_core(date, date, text, int, boolean) from public, anon, authenticated;
revoke all on function public.closer_mes(date) from public, anon;
grant execute on function public.closer_mes(date) to authenticated;
revoke all on function public.closer_periodo(date, date) from public, anon;
grant execute on function public.closer_periodo(date, date) to authenticated;
revoke all on function public.closer_dia(date, date) from public, anon;
grant execute on function public.closer_dia(date, date) to authenticated;

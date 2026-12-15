-- 0017 · Telas individuais dos closers (MVP) e acesso por papel
-- Projeto Supabase: cic-carreira-usa
-- O que faz:
--   1) closers: quem é closer (id da opção em "Vendedor da Reunião" no Pipedrive)
--   2) metas_closer: meta mensal por closer e por indicador
--   3) faixas_comissao: degraus da política (Humilhação até Lendário)
--   4) cic_acessos ganha papel (gestor ou closer) e vínculo com o closer
--   5) cic_tem_acesso() passa a valer só para gestor (closer não enxerga as telas gerais)
--   6) closer_mes(): única porta de leitura da tela do closer. Closer só recebe a própria linha.
-- Nada disso envia convite nem muda o que os acessos atuais já veem (todos viram gestor).

-- 1) Closers
create table if not exists public.closers (
  opcao_id          int primary key,   -- opção de "Vendedor da Reunião" no Pipedrive
  nome              text not null,
  usuario_pipedrive bigint,
  entrou_em         date,
  ativo             boolean not null default true
);
alter table public.closers enable row level security;
create policy "leitura gestor" on public.closers for select using (public.cic_tem_acesso());

insert into public.closers (opcao_id, nome, usuario_pipedrive, entrou_em) values
  (118, 'Guilherme Trinchão', 29009785, null),
  (257, 'Paloma Franca',      29031015, '2026-12-01'),
  (262, 'Israel Araujo',      29038627, '2026-12-04'),
  (263, 'Maria Carolina',     29038616, '2026-12-04')
on conflict (opcao_id) do nothing;

-- 2) Metas por closer (começam iguais; ajuste fino depois)
create table if not exists public.metas_closer (
  mes           date not null,   -- primeiro dia do mês
  opcao_id      int  not null references public.closers(opcao_id),
  kpi           text not null check (kpi in ('calls_realizadas','conversao','ticket_medio','faturamento')),
  valor         numeric not null,
  atualizado_em timestamptz not null default now(),
  primary key (mes, opcao_id, kpi)
);
alter table public.metas_closer enable row level security;
create policy "leitura gestor" on public.metas_closer for select using (public.cic_tem_acesso());

insert into public.metas_closer (mes, opcao_id, kpi, valor)
select '2026-12-01'::date, c.opcao_id, k.kpi, k.valor
from public.closers c
cross join (values ('calls_realizadas', 110), ('conversao', 0.20), ('ticket_medio', 2000), ('faturamento', 44000)) as k(kpi, valor)
on conflict (mes, opcao_id, kpi) do nothing;

-- 3) Degraus (planilha "Comissionamento Closer por Faturamento"): o faturamento mínimo do mês desbloqueia a taxa
create table if not exists public.faixas_comissao (
  degrau          text primary key,
  ordem           int not null unique,
  faturamento_min numeric not null,   -- US$
  vendas_min      int not null,
  comissao_pct    numeric not null,
  libera_bonus    boolean not null
);
alter table public.faixas_comissao enable row level security;
create policy "leitura gestor" on public.faixas_comissao for select using (public.cic_tem_acesso());

insert into public.faixas_comissao (degrau, ordem, faturamento_min, vendas_min, comissao_pct, libera_bonus) values
  ('Humilhação', 1, 24000, 12, 0.005,  false),
  ('Bronze',     2, 32000, 16, 0.0075, false),
  ('Prata',      3, 40000, 20, 0.01,   true),
  ('Ouro',       4, 48000, 24, 0.02,   true),
  ('Platina',    5, 56000, 28, 0.025,  true),
  ('TOP',        6, 66000, 33, 0.03,   true),
  ('Lendário',   7, 88000, 44, 0.035,  true)
on conflict (degrau) do nothing;

-- Parâmetros (cic_config)
insert into public.cic_config (chave, valor) values
  ('cambio_brl',                   '5.5'::jsonb),
  ('cash_mes_pct',                 '0.65'::jsonb),
  ('fixo_closer_brl',              '2500'::jsonb),
  ('bonus_max_pct',                '0.015'::jsonb),
  ('piso_calls_bonus',             '80'::jsonb),
  ('dias_nao_uteis',               '["2026-12-25","2027-01-01"]'::jsonb),
  ('mostrar_remuneracao_closer',   'false'::jsonb)   -- interruptor: gestor sempre vê; closer só quando true
on conflict (chave) do nothing;

-- 4) Papel no acesso
alter table public.cic_acessos
  add column if not exists papel text not null default 'gestor',
  add column if not exists closer_opcao int references public.closers(opcao_id);
alter table public.cic_acessos
  add constraint cic_acessos_papel_chk check (papel in ('gestor','closer')),
  add constraint cic_acessos_closer_chk check (papel <> 'closer' or closer_opcao is not null);

-- 5) As telas gerais (Início, Funil etc.) ficam só para gestor
create or replace function public.cic_tem_acesso()
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.cic_acessos a
    where a.ativo and a.papel = 'gestor'
      and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
$$;

-- 6) Leitura da tela do closer
create type public.closer_mes_linha as (
  opcao_id int, nome text, mes date,
  dias_uteis int, dias_decorridos int, dias_restantes int,
  realizadas bigint, vendas bigint, faturamento numeric, cash numeric,
  conversao numeric, ticket_medio numeric,
  meta_calls numeric, meta_conversao numeric, meta_ticket numeric, meta_faturamento numeric,
  proj_calls numeric, proj_faturamento numeric,
  precisa_calls_dia numeric, precisa_faturamento_dia numeric,
  degrau text, comissao_pct numeric, comissao_estimada_brl numeric, fixo_brl numeric,
  bonus_max_brl numeric, bonus_liberado boolean,
  proj_degrau text, prox_degrau text, falta_prox_usd numeric
);

-- Miolo do cálculo, sem checar login (para teste e para a função pública). Ninguém de fora chama.
create or replace function public.closer_mes_core(p_mes date, p_papel text, p_closer int, p_ver_remuneracao boolean)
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
  v_dec    int;
  v_rest   int;
begin
  v_hoje := (now() at time zone v_tz)::date;
  v_m    := date_trunc('month', coalesce(p_mes, v_hoje)::timestamp)::date;
  v_fim  := (date_trunc('month', coalesce(p_mes, v_hoje)::timestamp) + interval '1 month - 1 day')::date;
  v_nao  := coalesce((select array(select jsonb_array_elements_text(c.valor)::date)
                      from public.cic_config c where c.chave = 'dias_nao_uteis'), '{}'::date[]);

  -- Ritmo: dias úteis decorridos incluem hoje; dias restantes são os depois de hoje.
  select count(*), count(*) filter (where d <= v_hoje), count(*) filter (where d > v_hoje)
    into v_tot, v_dec, v_rest
  from (select g::date as d
        from generate_series(v_m::timestamp, v_fim::timestamp, interval '1 day') g
        where extract(isodow from g) < 6 and g::date <> all(v_nao)) x;

  return query
  with agg as (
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
      (select mc.valor from public.metas_closer mc where mc.mes = v_m and mc.opcao_id = b.opcao_id and mc.kpi = 'calls_realizadas') as m_calls,
      (select mc.valor from public.metas_closer mc where mc.mes = v_m and mc.opcao_id = b.opcao_id and mc.kpi = 'conversao') as m_conv,
      (select mc.valor from public.metas_closer mc where mc.mes = v_m and mc.opcao_id = b.opcao_id and mc.kpi = 'ticket_medio') as m_ticket,
      (select mc.valor from public.metas_closer mc where mc.mes = v_m and mc.opcao_id = b.opcao_id and mc.kpi = 'faturamento') as m_fat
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
    case when p_ver_remuneracao and z.opcao_id is not null then coalesce(z.deg, 'Abaixo do piso') end,
    case when p_ver_remuneracao and z.opcao_id is not null then z.pct end,
    -- comissão sobre o cash collected já registrado no CRM (regra da planilha), em reais
    case when p_ver_remuneracao and z.opcao_id is not null then round(z.cash * z.pct * v_cambio, 2) end,
    case when p_ver_remuneracao and z.opcao_id is not null then v_fixo end,
    -- bônus máximo (todas as metas batidas): só de Prata para cima e com o piso de calls
    case when p_ver_remuneracao and z.opcao_id is not null
         then case when coalesce(z.libera, false) and z.realizadas >= v_piso then round(v_bonus * z.fat * v_cambio, 2) else 0 end end,
    case when p_ver_remuneracao and z.opcao_id is not null then (coalesce(z.libera, false) and z.realizadas >= v_piso) end,
    case when p_ver_remuneracao and z.opcao_id is not null then coalesce(z.deg_proj, 'Abaixo do piso') end,
    case when p_ver_remuneracao and z.opcao_id is not null then z.deg_prox end,
    case when p_ver_remuneracao and z.opcao_id is not null then z.falta end
  from z
  order by z.fat desc, z.nome;
end
$$;

-- Porta pública: confere quem está logado. Gestor recebe todos; closer, só a própria linha.
create or replace function public.closer_mes(p_mes date default null)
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

  if v_papel is null then return; end if;

  return query
  select * from public.closer_mes_core(
    p_mes, v_papel, v_closer,
    v_papel = 'gestor' or coalesce(public.cfg_text('mostrar_remuneracao_closer'), 'false')::boolean
  );
end
$$;

revoke all on function public.closer_mes_core(date, text, int, boolean) from public, anon, authenticated;
revoke all on function public.closer_mes(date) from public, anon;
grant execute on function public.closer_mes(date) to authenticated;

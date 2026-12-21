-- 0030 · Tela de SDRs refeita (doc 37, decisões do Japa em 21/12)
-- 1. Cortes de ligação em todo o CIC: atendida = 10 s ou mais de conversa; conversa = 60 s ou mais.
-- 2. sdr_funil(p_ini, p_fim): funil por SDR, base por evento, contando leads diferentes.
-- 3. sdr_atividades(p_ini, p_fim): atividades concluídas no Pipedrive por tipo, sem as fechadas pela limpeza automática.
-- 4. reativacao_periodo(p_ini, p_fim): agendamentos da origem "Ativação de Base" por pré-vendas (SDRs e closers)
--    e o lead antigo (telefone na base do Clint) que voltou por outro funil.
-- Tudo só para o papel gestor.

-- ---------- de-para de pessoas ----------
alter table public.sdrs    add column if not exists usuario_pipedrive bigint;
alter table public.closers add column if not exists pre_vendas_opcao int;
comment on column public.sdrs.usuario_pipedrive is 'Usuário do Pipedrive do SDR (dono dos leads e das atividades).';
comment on column public.closers.pre_vendas_opcao is 'Opção do closer no campo Pré Vendas da Reunião (quando o próprio closer agenda).';

update public.sdrs set usuario_pipedrive = 29053334 where opcao_id = 339;  -- Raul
update public.sdrs set usuario_pipedrive = 29018607 where opcao_id = 120;  -- Juliana
update public.closers set pre_vendas_opcao = 123 where opcao_id = 118;     -- Guilherme
update public.closers set pre_vendas_opcao = 258 where opcao_id = 257;     -- Paloma
update public.closers set pre_vendas_opcao = 264 where opcao_id = 262;     -- Israel
update public.closers set pre_vendas_opcao = 265 where opcao_id = 263;     -- Maria Carolina

-- ---------- configuração ----------
insert into public.cic_config (chave, valor) values
  ('justcall_conversa_min_s', '60'::jsonb),
  ('justcall_atendida_min_s', '10'::jsonb),
  ('etapa_reuniao_agendada', '9'::jsonb),
  ('funil_reativacao', '"ativacao-de-base"'::jsonb),
  ('atividade_tipos', '{"call":"Ligação","deadline":"WhatsApp","investigacao_de_perfil":"Investigação de perfil","task":"Tarefa","lunch":"Follow-up","meeting":"Reunião agendada","reuniao_realizada":"Reunião realizada","2_call":"2ª reunião agendada","prazo":"2ª reunião realizada","social_selling":"Social Selling","ligacao_wpp":"Ligação WhatsApp","justcall_sms":"SMS","pagar":"Pagamento"}'::jsonb),
  ('atividade_tipos_registro', '["call","meeting","justcall_sms","reuniao_realizada","2_call","prazo"]'::jsonb)
on conflict (chave) do update set valor = excluded.valor;

-- ---------- ligações: atendida passa a ser 10 s ou mais ----------
create or replace function public.sdr_ligacoes_dia()
 returns table(opcao_id integer, nome text, dia date, feitas integer, atendidas integer, com_conversa integer, conversa_total_s integer, sincronizado_em timestamp with time zone)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text;
  v_min   int;
  v_at    int;
  v_sync  timestamptz;
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is distinct from 'gestor' then return; end if;

  v_min  := coalesce(public.cfg_text('justcall_conversa_min_s'), '60')::int;
  v_at   := coalesce(public.cfg_text('justcall_atendida_min_s'), '10')::int;
  v_sync := (select max(l.atualizado_em) from public.justcall_ligacoes l);

  return query
  select s.opcao_id, s.nome, l.dia_brt,
         count(*)::int,
         (count(*) filter (where l.tipo = 'answered' and coalesce(l.conversa_s, 0) >= v_at))::int,
         (count(*) filter (where l.tipo = 'answered' and coalesce(l.conversa_s, 0) >= v_min))::int,
         (coalesce(sum(l.conversa_s) filter (where l.tipo = 'answered' and coalesce(l.conversa_s, 0) >= v_min), 0))::int,
         v_sync
  from public.sdrs s
  join public.justcall_ligacoes l
    on lower(l.agent_email) = lower(s.justcall_email) and l.direcao = 'Outgoing'
  where s.ativo and s.justcall_email is not null
    and (s.entrou_em is null or l.dia_brt >= s.entrou_em)
  group by s.opcao_id, s.nome, l.dia_brt
  order by s.nome, l.dia_brt;
end
$function$;

-- ---------- funil do SDR ----------
-- Uma linha por SDR com dia = null (total do período, leads diferentes no período) e uma por SDR e dia.
-- Lead do SDR: negócio cujo dono atual é o SDR ou com o SDR em Pré Vendas da Reunião (o dono passa para o closer no agendamento).
-- Ligações: de saída no JustCall; o lead é o telefone (10 últimos dígitos).
create or replace function public.sdr_funil(p_ini date, p_fim date)
 returns table(opcao_id int, nome text, tipo text, dia date,
               leads int, mqls int, ligacoes int, ligados int, atendidos int, conversados int, conversa_s int,
               agendamentos int, a_realizar int, realizadas int, noshow int, sincronizado_em timestamptz)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text; v_tz text; v_at int; v_co int; v_hoje date; v_sync timestamptz;
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is distinct from 'gestor' or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

  v_tz   := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_at   := coalesce(public.cfg_text('justcall_atendida_min_s'), '10')::int;
  v_co   := coalesce(public.cfg_text('justcall_conversa_min_s'), '60')::int;
  v_hoje := (now() at time zone v_tz)::date;
  v_sync := (select max(l.atualizado_em) from public.justcall_ligacoes l);

  return query
  with s as (
    select x.opcao_id, x.nome, x.tipo, x.usuario_pipedrive, x.justcall_email, greatest(p_ini, coalesce(x.entrou_em, p_ini)) as d0
    from public.sdrs x where x.ativo
  ), n as (
    select y.id, y.owner_id, y.pre_vendas_reuniao, y.importado, y.add_time, y.mql_em, y.data_agendamento, y.data_reuniao, y.reuniao_realizada
    from public.vw_negocios y
    where (y.add_time at time zone v_tz)::date between p_ini - 1 and p_fim
       or (y.mql_em at time zone v_tz)::date between p_ini - 1 and p_fim
       or y.data_agendamento between p_ini and p_fim
       or y.data_reuniao between p_ini and p_fim
  ), ev as (
    select s.opcao_id, (n.add_time at time zone v_tz)::date as d, 'lead'::text as k, n.id::text as chave, 0 as seg, false as fut
    from s join n on s.tipo <> 'ia' and not n.importado and n.add_time is not null
      and (n.owner_id = s.usuario_pipedrive or n.pre_vendas_reuniao = s.opcao_id::text)
    union all
    select s.opcao_id, (n.mql_em at time zone v_tz)::date, 'mql', n.id::text, 0, false
    from s join n on s.tipo <> 'ia' and not n.importado and n.mql_em is not null
      and (n.owner_id = s.usuario_pipedrive or n.pre_vendas_reuniao = s.opcao_id::text)
    union all
    select s.opcao_id, n.data_agendamento, 'ag', n.id::text, 0, coalesce(n.data_reuniao > v_hoje, false)
    from s join n on n.pre_vendas_reuniao = s.opcao_id::text and n.data_agendamento is not null
    union all
    select s.opcao_id, n.data_reuniao, case n.reuniao_realizada when 72 then 're' else 'ns' end, n.id::text, 0, false
    from s join n on n.pre_vendas_reuniao = s.opcao_id::text and n.data_reuniao is not null and n.reuniao_realizada in (72, 74)
    union all
    select s.opcao_id, l.dia_brt, 'lig',
           coalesce(nullif(right(regexp_replace(coalesce(l.contato_numero, ''), '\D', '', 'g'), 10), ''), l.id::text),
           case when l.tipo = 'answered' then coalesce(l.conversa_s, 0) else -1 end, false
    from s join public.justcall_ligacoes l
      on s.justcall_email is not null and lower(l.agent_email) = lower(s.justcall_email) and l.direcao = 'Outgoing'
     and l.dia_brt between p_ini and p_fim
  )
  select s.opcao_id, s.nome, s.tipo, ev.d,
         case when s.tipo = 'ia' then null else (count(distinct ev.chave) filter (where ev.k = 'lead'))::int end,
         case when s.tipo = 'ia' then null else (count(distinct ev.chave) filter (where ev.k = 'mql'))::int end,
         (count(*) filter (where ev.k = 'lig'))::int,
         (count(distinct ev.chave) filter (where ev.k = 'lig'))::int,
         (count(distinct ev.chave) filter (where ev.k = 'lig' and ev.seg >= v_at))::int,
         (count(distinct ev.chave) filter (where ev.k = 'lig' and ev.seg >= v_co))::int,
         (coalesce(sum(ev.seg) filter (where ev.k = 'lig' and ev.seg >= v_co), 0))::int,
         (count(*) filter (where ev.k = 'ag'))::int,
         (count(*) filter (where ev.k = 'ag' and ev.fut))::int,
         (count(*) filter (where ev.k = 're'))::int,
         (count(*) filter (where ev.k = 'ns'))::int,
         v_sync
  from s join ev on ev.opcao_id = s.opcao_id and ev.d between s.d0 and p_fim
  group by grouping sets ((s.opcao_id, s.nome, s.tipo, ev.d), (s.opcao_id, s.nome, s.tipo))
  order by s.tipo, s.nome, ev.d nulls first;
end
$function$;

-- ---------- atividades concluídas por tipo ----------
-- Conta a atividade do dono = SDR, pelo dia em que foi concluída. "pelo_sistema" = concluída até 2 min do negócio
-- ser perdido, ganho ou agendado (limpeza automática, doc 10), fora os tipos que já nascem concluídos (registro).
create or replace function public.sdr_atividades(p_ini date, p_fim date)
 returns table(opcao_id int, nome text, dia date, tipo_atividade text, rotulo text, feitas int, pelo_sistema int)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text; v_tz text; v_et text; v_rot jsonb; v_reg text[];
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is distinct from 'gestor' or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

  v_tz  := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_et  := coalesce(public.cfg_text('etapa_reuniao_agendada'), '9');
  v_rot := coalesce((select c.valor from public.cic_config c where c.chave = 'atividade_tipos'), '{}'::jsonb);
  v_reg := coalesce((select array_agg(x) from public.cic_config c, jsonb_array_elements_text(c.valor) x where c.chave = 'atividade_tipos_registro'), '{}');

  return query
  with s as (
    select x.opcao_id, x.nome, x.usuario_pipedrive, greatest(p_ini, coalesce(x.entrou_em, p_ini)) as d0
    from public.sdrs x where x.ativo and x.tipo <> 'ia' and x.usuario_pipedrive is not null
  ), a as (
    select s.opcao_id, s.nome, (t.feita_em at time zone v_tz)::date as d, t.tipo,
           (not (t.tipo = any (v_reg)) and t.negocio_id is not null and exists (
              select 1 from public.pipedrive_eventos e
              where e.negocio_id = t.negocio_id
                and (e.tipo in ('perdido', 'ganho', 'agendada') or (e.tipo = 'etapa' and e.valor_novo = v_et))
                and abs(extract(epoch from (t.feita_em - e.ocorrido_em))) <= 120)) as auto
    from s join public.pipedrive_atividades t
      on t.owner_id = s.usuario_pipedrive and t.feita and not coalesce(t.apagada, false) and t.feita_em is not null
     and (t.feita_em at time zone v_tz)::date between s.d0 and p_fim
  )
  select a.opcao_id, a.nome, a.d, a.tipo, coalesce(v_rot ->> a.tipo, a.tipo),
         (count(*) filter (where not a.auto))::int, (count(*) filter (where a.auto))::int
  from a
  group by grouping sets ((a.opcao_id, a.nome, a.d, a.tipo), (a.opcao_id, a.nome, a.tipo))
  order by a.nome, a.d nulls first, a.tipo;
end
$function$;

-- ---------- reativação de base ----------
-- Por opção de Pré Vendas da Reunião. Reativação = negócio do funil de reativação (origem "Ativação de Base"):
-- agendamentos e realizadas pelo dia do evento, vendas e faturamento pelo dia do ganho.
-- voltaram = agendamento de outro funil cujo telefone já estava na base antiga (clint_arquivo.contatos).
create or replace function public.reativacao_periodo(p_ini date, p_fim date)
 returns table(pre_vendas text, nome text, papel text, agendamentos int, realizadas int, vendas int, faturamento numeric, voltaram int)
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
  ), base as (
    select distinct right(regexp_replace(c.telefone_completo, '\D', '', 'g'), 10) as f
    from clint_arquivo.contatos c
    where length(regexp_replace(coalesce(c.telefone_completo, ''), '\D', '', 'g')) >= 10
  ), n as (
    select y.id, coalesce(y.pre_vendas_reuniao, '-') as pv, y.funil_id, y.status, y.valor, y.won_time,
           y.data_agendamento, y.data_reuniao, y.reuniao_realizada, y.bruto
    from public.vw_negocios y
    where y.data_agendamento between p_ini and p_fim
       or y.data_reuniao between p_ini and p_fim
       or (y.won_time at time zone v_tz)::date between p_ini and p_fim
  ), ev as (
    select n.pv, 'ag'::text as k, 0::numeric as v from n where n.funil_id = v_funil and n.data_agendamento between p_ini and p_fim
    union all
    select n.pv, 're', 0 from n where n.funil_id = v_funil and n.reuniao_realizada = 72 and n.data_reuniao between p_ini and p_fim
    union all
    select n.pv, 'vd', coalesce(n.valor, 0) from n where n.funil_id = v_funil and n.status = 'won' and (n.won_time at time zone v_tz)::date between p_ini and p_fim
    union all
    select n.pv, 'vt', 0 from n
    where coalesce(n.funil_id, '') <> v_funil and n.data_agendamento between p_ini and p_fim
      and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(n.bruto -> 'person_id' -> 'phone') = 'array' then n.bruto -> 'person_id' -> 'phone' else '[]'::jsonb end) p
                  join base b on b.f = right(regexp_replace(coalesce(p ->> 'value', ''), '\D', '', 'g'), 10))
  )
  select ev.pv, coalesce(q.nome, case when ev.pv = '-' then 'Sem pré-vendas' else 'Outros' end), coalesce(q.papel, 'outros'),
         (count(*) filter (where ev.k = 'ag'))::int, (count(*) filter (where ev.k = 're'))::int,
         (count(*) filter (where ev.k = 'vd'))::int, coalesce(sum(ev.v) filter (where ev.k = 'vd'), 0),
         (count(*) filter (where ev.k = 'vt'))::int
  from ev left join quem q on q.pv = ev.pv
  group by ev.pv, q.nome, q.papel;
end
$function$;

revoke all on function public.sdr_funil(date, date) from public, anon;
revoke all on function public.sdr_atividades(date, date) from public, anon;
revoke all on function public.reativacao_periodo(date, date) from public, anon;
grant execute on function public.sdr_funil(date, date) to authenticated;
grant execute on function public.sdr_atividades(date, date) to authenticated;
grant execute on function public.reativacao_periodo(date, date) to authenticated;

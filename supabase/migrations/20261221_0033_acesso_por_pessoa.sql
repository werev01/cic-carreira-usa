-- 0033 · Acesso por pessoa (Japa, 21/12): closer e SDR entram no CIC e veem só a própria "Minha tela"
-- (a Visão do colaborador, presa na pessoa logada). A trava fica no banco:
--   1) funções que dizem quem é a pessoa logada (papel, closer, SDR, usuário do Pipedrive);
--   2) regras de leitura por pessoa nas tabelas que a tela lê (negócios, atividades, eventos, calls, checklist, combinados)
--      e leitura das tabelas de configuração (sem dado de lead);
--   3) funções do time abertas só com totais (agenda de reuniões, meta de calls, realizadas por origem);
--   4) funções dos SDRs abertas para o SDR ver o que é dele (e o total do time, para comparar);
--   5) call_detalhe aberta para o closer dono da call;
--   6) remuneração liberada para o closer (decisão do Japa, 21/12) e cadastro dos 6 acessos.
-- Gestor continua vendo tudo (cic_tem_acesso). Anônimo não vê nada.

-- ---------- 1) quem é a pessoa logada ----------
create or replace function public.cic_eu_papel() returns text
 language sql stable security definer set search_path to '' as $$
  select a.papel from public.cic_acessos a where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1 $$;
create or replace function public.cic_colab() returns boolean
 language sql stable security definer set search_path to '' as $$
  select coalesce(public.cic_eu_papel() in ('closer', 'sdr'), false) $$;
create or replace function public.cic_meu_closer() returns int
 language sql stable security definer set search_path to '' as $$
  select a.closer_opcao from public.cic_acessos a where a.ativo and a.papel = 'closer' and a.email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1 $$;
create or replace function public.cic_meu_sdr() returns int
 language sql stable security definer set search_path to '' as $$
  select a.sdr_opcao from public.cic_acessos a where a.ativo and a.papel = 'sdr' and a.email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1 $$;
create or replace function public.cic_meu_usuario() returns bigint
 language sql stable security definer set search_path to '' as $$
  select coalesce((select c.usuario_pipedrive from public.closers c where c.opcao_id = public.cic_meu_closer()),
                  (select s.usuario_pipedrive from public.sdrs s where s.opcao_id = public.cic_meu_sdr())) $$;
create or replace function public.cic_ia_opcoes() returns text[]
 language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(s.opcao_id::text), '{}') from public.sdrs s where s.tipo = 'ia' $$;
do $$ declare f text; begin
  foreach f in array array['cic_eu_papel()','cic_colab()','cic_meu_closer()','cic_meu_sdr()','cic_meu_usuario()','cic_ia_opcoes()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;

-- ---------- 2) leitura por pessoa ----------
-- configuração (sem dado de lead): o colaborador lê
do $$ declare t text; begin
  foreach t in array array['cic_config','closers','sdrs','faixas_comissao','metas_closer','call_prompts','funil_apelidos','pipedrive_importados'] loop
    execute format('drop policy if exists "leitura colaborador" on public.%I', t);
    execute format('create policy "leitura colaborador" on public.%I for select to authenticated using ((select public.cic_colab()))', t);
  end loop; end $$;

-- negócios: closer = Vendedor da Reunião ou dono; SDR = Pré Vendas da Reunião ou dono, mais os papos da IA SDR (o SDR confirma presença)
drop policy if exists "leitura colaborador" on public.pipedrive_negocios;
create policy "leitura colaborador" on public.pipedrive_negocios for select to authenticated using (
  (select public.cic_colab()) and (
       vendedor_reuniao = (select public.cic_meu_closer())::text
    or pre_vendas_reuniao = (select public.cic_meu_sdr())::text
    or owner_id = (select public.cic_meu_usuario())
    or ((select public.cic_meu_sdr()) is not null and pre_vendas_reuniao = any (public.cic_ia_opcoes()))
  ));

-- atividades: as da pessoa e as dos negócios que ela enxerga
drop policy if exists "leitura colaborador" on public.pipedrive_atividades;
create policy "leitura colaborador" on public.pipedrive_atividades for select to authenticated using (
  (select public.cic_colab()) and (
       owner_id = (select public.cic_meu_usuario())
    or exists (select 1 from public.pipedrive_negocios n where n.id = pipedrive_atividades.negocio_id)
  ));

-- eventos dos negócios que a pessoa enxerga (dias na etapa)
drop policy if exists "leitura colaborador" on public.pipedrive_eventos;
create policy "leitura colaborador" on public.pipedrive_eventos for select to authenticated using (
  (select public.cic_colab()) and exists (select 1 from public.pipedrive_negocios n where n.id = pipedrive_eventos.negocio_id));

-- análises de call: só as do próprio closer
drop policy if exists "leitura colaborador" on public.call_analises;
create policy "leitura colaborador" on public.call_analises for select to authenticated using (
  (select public.cic_colab()) and closer_opcao = (select public.cic_meu_closer()));
do $$ declare t text; begin
  foreach t in array array['call_notas','call_treinos','call_pontos','call_objecoes','call_pendencias','call_perfis'] loop
    execute format('drop policy if exists "leitura colaborador" on public.%I', t);
    execute format('create policy "leitura colaborador" on public.%I for select to authenticated using ((select public.cic_colab()) and exists (select 1 from public.call_analises a where a.id = %I.analise_id))', t, t);
  end loop; end $$;

-- checklist e combinados: só os da própria pessoa, só leitura (quem marca e cria é o gestor)
do $$ declare t text; begin
  foreach t in array array['pessoas_checklist','pessoas_combinados'] loop
    execute format('drop policy if exists "leitura colaborador" on public.%I', t);
    execute format('create policy "leitura colaborador" on public.%I for select to authenticated using ((select public.cic_colab()) and pessoa_opcao = coalesce((select public.cic_meu_closer()), (select public.cic_meu_sdr())))', t);
  end loop; end $$;

-- ---------- 3) totais do time ----------
-- reuniões na agenda dos closers por dia: só a 1ª reunião, uma por lead (mesma regra da Visão do colaborador)
create or replace function public.agenda_reunioes(p_ini date, p_fim date)
 returns table(dia date, reunioes int)
 language sql stable security definer set search_path to '' as $$
  select (a.inicio_em at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date,
         count(distinct coalesce('p' || a.pessoa_id, 'n' || a.negocio_id))::int
  from public.pipedrive_atividades a
  where (public.cic_tem_acesso() or public.cic_colab())
    and a.tipo = 'reuniao_realizada' and not coalesce(a.apagada, false) and a.inicio_em is not null
    and (a.inicio_em at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date between p_ini and p_fim
    and p_fim - p_ini <= 60
  group by 1 order by 1 $$;
-- meta de calls realizadas do time no período (soma das metas dos closers, proporcional aos dias úteis)
create or replace function public.meta_calls_time(p_ini date, p_fim date)
 returns numeric
 language sql stable security definer set search_path to '' as $$
  select case when public.cic_tem_acesso() or public.cic_colab() then
    (select sum(x.meta_calls) from public.closer_mes_core(p_ini, p_fim, 'gestor', null, false) x where x.opcao_id is not null) end $$;
revoke all on function public.agenda_reunioes(date, date) from public, anon;
revoke all on function public.meta_calls_time(date, date) from public, anon;
grant execute on function public.agenda_reunioes(date, date) to authenticated;
grant execute on function public.meta_calls_time(date, date) to authenticated;

-- realizadas por origem: aberta também para o colaborador (só contagens)
create or replace function public.realizadas_periodo(p_ini date, p_fim date)
 returns table(dia date, quem text, ordem int, realizadas int)
 language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not (public.cic_tem_acesso() or public.cic_colab()) or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;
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

-- ---------- 4) funções dos SDRs: o SDR vê o que é dele ----------
create or replace function public.sdr_ligacoes_dia()
 returns table(opcao_id integer, nome text, dia date, feitas integer, atendidas integer, com_conversa integer, conversa_total_s integer, sincronizado_em timestamp with time zone)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text;
  v_sdr   int;
  v_min   int;
  v_at    int;
  v_sync  timestamptz;
begin
  select a.papel, a.sdr_opcao into v_papel, v_sdr
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is null or v_papel not in ('gestor', 'sdr') then return; end if;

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
  where s.ativo and s.justcall_email is not null and (v_papel = 'gestor' or s.opcao_id = v_sdr)
    and (s.entrou_em is null or l.dia_brt >= s.entrou_em)
  group by s.opcao_id, s.nome, l.dia_brt
  order by s.nome, l.dia_brt;
end
$function$;


create or replace function public.sdr_funil(p_ini date, p_fim date)
 returns table(opcao_id int, nome text, tipo text, dia date,
               leads int, mqls int, ligacoes int, ligados int, atendidos int, conversados int, conversa_s int,
               agendamentos int, a_realizar int, realizadas int, noshow int, sincronizado_em timestamptz)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text; v_sdr int; v_tz text; v_at int; v_co int; v_hoje date; v_sync timestamptz;
begin
  select a.papel, a.sdr_opcao into v_papel, v_sdr
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is null or v_papel not in ('gestor', 'sdr') or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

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
  , r (opcao_id, nome, tipo, dia, leads, mqls, ligacoes, ligados, atendidos, conversados, conversa_s, agendamentos, a_realizar, realizadas, noshow, sincronizado_em) as (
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
  )
  select r.* from r where v_papel = 'gestor' or r.opcao_id = v_sdr
  union all
  select null::int, 'Time'::text, 'time'::text, null::date,
         sum(r.leads)::int, sum(r.mqls)::int, sum(r.ligacoes)::int, sum(r.ligados)::int, sum(r.atendidos)::int, sum(r.conversados)::int,
         sum(r.conversa_s)::int, sum(r.agendamentos)::int, sum(r.a_realizar)::int, sum(r.realizadas)::int, sum(r.noshow)::int, max(r.sincronizado_em)
  from r where v_papel = 'sdr' and r.dia is null and r.tipo <> 'ia'
  order by 3, 2, 4 nulls first;
end
$function$;

create or replace function public.sdr_atividades(p_ini date, p_fim date)
 returns table(opcao_id int, nome text, dia date, tipo_atividade text, rotulo text, feitas int, pelo_sistema int)
 language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_papel text; v_sdr int; v_tz text; v_et text; v_rot jsonb; v_reg text[];
begin
  select a.papel, a.sdr_opcao into v_papel, v_sdr
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if v_papel is null or v_papel not in ('gestor', 'sdr') or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;

  v_tz  := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_et  := coalesce(public.cfg_text('etapa_reuniao_agendada'), '9');
  v_rot := coalesce((select c.valor from public.cic_config c where c.chave = 'atividade_tipos'), '{}'::jsonb);
  v_reg := coalesce((select array_agg(x) from public.cic_config c, jsonb_array_elements_text(c.valor) x where c.chave = 'atividade_tipos_registro'), '{}');

  return query
  with s as (
    select x.opcao_id, x.nome, x.usuario_pipedrive, greatest(p_ini, coalesce(x.entrou_em, p_ini)) as d0
    from public.sdrs x where x.ativo and x.tipo <> 'ia' and x.usuario_pipedrive is not null and (v_papel = 'gestor' or x.opcao_id = v_sdr)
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


-- ---------- 5) análise de call: o closer dono também abre ----------
CREATE OR REPLACE FUNCTION public.call_detalhe(p_id bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when not (public.cic_tem_acesso() or exists (select 1 from public.call_analises x where x.id = p_id and x.closer_opcao = public.cic_meu_closer())) then null else (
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
$function$;

-- ---------- 6) remuneração liberada para o closer e cadastro dos acessos ----------
update public.cic_config set valor = 'true'::jsonb where chave = 'mostrar_remuneracao_closer';
insert into public.cic_acessos (email, nome, ativo, papel, closer_opcao, sdr_opcao) values
  ('guilherme.trinchao@carreirausa.com', 'Guilherme Trinchão', true, 'closer', 118, null),
  ('paloma.franca@carreirausa.com',      'Paloma Franca',      true, 'closer', 257, null),
  ('maria.carolina@carreirausa.com',     'Maria Carolina',     true, 'closer', 263, null),
  ('israel.araujo@carreirausa.com',      'Israel Araujo',      true, 'closer', 262, null),
  ('sdr@carreirausa.com',                'Raul',               true, 'sdr',    null, 339),
  ('juliana@carreirausa.com',            'Juliana',            true, 'sdr',    null, 120)
on conflict (email) do update set nome = excluded.nome, ativo = excluded.ativo, papel = excluded.papel,
  closer_opcao = excluded.closer_opcao, sdr_opcao = excluded.sdr_opcao;

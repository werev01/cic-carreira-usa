-- Roleplay com IA (doc 47). Aplicada em 28/12/2026 (roleplay_base e roleplay_gasto).
-- Sem a carga: texto do agente, planilha e regras de tradução ficam só no banco, porque este repositório é público.
-- 0044 · Roleplay com IA V1.13 (Japa, 28/12): base do treino dos closers.
-- Segredo do treino (texto do agente, opções, sorteio, histórico cru) só o servidor lê. Closer lê só os próprios treinos; gestor lê todos.
create table public.roleplay_agentes (
  versao text primary key, nome text not null, texto text not null,
  modelo text not null default 'claude-sonnet-5-6', esforco text not null default 'medium',
  ativo boolean not null default false, observacao text, criado_em timestamptz not null default now());
create unique index roleplay_agentes_um_ativo on public.roleplay_agentes (ativo) where ativo;
create table public.roleplay_config (chave text primary key, valor jsonb not null, descricao text, atualizado_em timestamptz not null default now());
create table public.roleplay_opcoes (
  variavel text not null, codigo text not null, opcao text not null, texto text not null,
  grupo int, letra text, perfis int[], peso_inteira int not null default 1, peso_parte int not null default 1,
  ordem int not null default 0, ativo boolean not null default true, primary key (variavel, codigo));
create table public.roleplay_treinos (
  id uuid primary key default gen_random_uuid(), email text not null, autor text not null, closer_opcao int,
  modo text not null check (modo in ('aleatorio','escolho','calls')), parte_codigo int not null, parte text not null, lead text not null,
  dificuldade text, analise_id bigint, agente_versao text not null references public.roleplay_agentes(versao), modelo text not null, esforco text not null,
  status text not null default 'montando' check (status in ('montando','aberto','reflexao','fim','erro')),
  autoavaliacao text, falas int not null default 0, ocupado_desde timestamptz,
  criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now(), encerrado_em timestamptz);
create index roleplay_treinos_email on public.roleplay_treinos (email, criado_em desc);
create index roleplay_treinos_closer on public.roleplay_treinos (closer_opcao, criado_em desc);
create table public.roleplay_sorteios (treino_id uuid primary key references public.roleplay_treinos(id) on delete cascade, codigos jsonb not null);
create table public.roleplay_historico (treino_id uuid not null references public.roleplay_treinos(id) on delete cascade, ordem int not null, papel text not null check (papel in ('user','assistant')), conteudo jsonb not null, primary key (treino_id, ordem));
create table public.roleplay_mensagens (treino_id uuid not null references public.roleplay_treinos(id) on delete cascade, ordem int not null, quem text not null check (quem in ('sistema','lead','closer')), texto text not null, criado_em timestamptz not null default now(), primary key (treino_id, ordem));
create table public.roleplay_chamadas (
  id bigint generated always as identity primary key, treino_id uuid not null references public.roleplay_treinos(id) on delete cascade, criado_em timestamptz not null default now(),
  modelo text, ok boolean not null, motivo text, entrada int, saida int, cache_escrita int, cache_leitura int, custo_usd numeric(12,6), duracao_ms int);
create index roleplay_chamadas_treino on public.roleplay_chamadas (treino_id);

do $$ declare t text; begin
  foreach t in array array['roleplay_agentes','roleplay_config','roleplay_opcoes','roleplay_treinos','roleplay_sorteios','roleplay_historico','roleplay_mensagens','roleplay_chamadas'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop; end $$;
grant select on public.roleplay_treinos, public.roleplay_mensagens, public.roleplay_chamadas to authenticated;
create policy "leitura gestor" on public.roleplay_treinos for select to authenticated using ((select public.cic_tem_acesso()));
create policy "leitura colaborador" on public.roleplay_treinos for select to authenticated using ((select public.cic_colab()) and closer_opcao = (select public.cic_meu_closer()));
create policy "leitura gestor" on public.roleplay_mensagens for select to authenticated using ((select public.cic_tem_acesso()));
create policy "leitura colaborador" on public.roleplay_mensagens for select to authenticated using ((select public.cic_colab()) and exists (select 1 from public.roleplay_treinos t where t.id = roleplay_mensagens.treino_id));
create policy "leitura gestor" on public.roleplay_chamadas for select to authenticated using ((select public.cic_tem_acesso()));

-- quem está logado (a função do servidor chama com o login da pessoa)
create function public.roleplay_quem() returns table(email text, nome text, papel text, closer_opcao int)
 language sql stable security definer set search_path to '' as $$
  select a.email, coalesce(nullif(a.nome, ''), split_part(a.email, '@', 1)), a.papel, a.closer_opcao
  from public.cic_acessos a where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1 $$;

-- calls do closer que viram treino: análise mais recente de cada call, só venda, sem "não se encaixa"; 3 piores de 7 dias, completando até 14
create function public.roleplay_calls_core(p_closer int)
 returns table(analise_id bigint, lead text, dia date, nota numeric, perfil int, consciencia int, categorias text[], sugerida boolean, recente boolean)
 language sql stable security definer set search_path to '' as $$
  with c as (select (select valor from public.roleplay_config where chave = 'traducao') tr,
                    (select (valor #>> '{}')::int from public.roleplay_config where chave = 'dias_sugestao') d1,
                    (select (valor #>> '{}')::int from public.roleplay_config where chave = 'dias_calls') d2),
  u as (select distinct on (coalesce(a.activity_id, -a.id)) a.id, a.lead, a.data_call::date dia, a.nota_final, a.tipo, a.closer_opcao
        from public.call_analises a where a.nota_final is not null order by coalesce(a.activity_id, -a.id), a.criado_em desc),
  x as (select u.id, u.lead, u.dia, round(u.nota_final::numeric, 1) nota,
          case when p.persona = 'jovem_ou_filho' and exists (select 1 from public.call_pendencias q where q.analise_id = u.id and q.tipo = 'permissao_trabalho_ausente') then (c.tr -> 'perfil' ->> 'sem_status')::int
               else (c.tr -> 'perfil' ->> p.persona)::int end perfil,
          (c.tr -> 'consciencia' ->> p.nivel_consciencia)::int consciencia,
          coalesce((select array_agg(distinct o.tipo_matriz order by o.tipo_matriz) from public.call_objecoes o where o.analise_id = u.id and c.tr -> 'objecao' ? o.tipo_matriz), '{}') cat,
          u.dia >= (now() at time zone 'America/Sao_Paulo')::date - c.d1 rec
        from u cross join c join lateral (select k.persona, k.nivel_consciencia from public.call_perfis k where k.analise_id = u.id limit 1) p on true
        where u.closer_opcao = p_closer and u.tipo = 'closer' and u.dia >= (now() at time zone 'America/Sao_Paulo')::date - c.d2)
  select x.id::bigint, x.lead, x.dia, x.nota, x.perfil, x.consciencia, x.cat, row_number() over (order by x.rec desc, x.nota, x.dia desc) <= 3, x.rec
  from x where x.perfil is not null order by x.dia desc, x.nota $$;

-- a mesma lista para a tela, sem entregar o perfil que é surpresa
create function public.roleplay_calls(p_closer int default null)
 returns table(analise_id bigint, lead text, dia date, nota numeric, perfil text, categorias text[], sugerida boolean, recente boolean)
 language sql stable security definer set search_path to '' as $$
  select k.analise_id, k.lead, k.dia, k.nota,
    case when (select valor -> 'perfil_so_sorteio' from public.roleplay_config where chave = 'regras') @> to_jsonb(k.perfil) then 'Perfil surpresa'
         else (select o.opcao from public.roleplay_opcoes o where o.variavel = 'perfil' and o.grupo = k.perfil limit 1) end,
    k.categorias, k.sugerida, k.recente
  from public.roleplay_calls_core(case when public.cic_tem_acesso() then p_closer else public.cic_meu_closer() end) k
  where public.cic_tem_acesso() or public.cic_colab() $$;

create function public.roleplay_usados_hoje(p_email text) returns int language sql stable set search_path to '' as $$
  select count(*)::int from public.roleplay_treinos t where t.email = p_email and t.status <> 'erro'
   and (t.criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date $$;
create function public.roleplay_ultimo(p_email text) returns jsonb language sql stable set search_path to '' as $$
  select jsonb_build_object('perfil', s.codigos -> 'perfil_num', 'objecao', s.codigos -> 'objecao_num')
  from public.roleplay_treinos t join public.roleplay_sorteios s on s.treino_id = t.id where t.email = p_email and t.status <> 'erro' order by t.criado_em desc limit 1 $$;

-- cria o treino se ainda couber no limite do dia (devolve nulo se não couber). Falha não conta, mas tem teto para não virar gasto
create function public.roleplay_criar(p_treino jsonb, p_codigos jsonb, p_mensagem text, p_limite int) returns uuid
 language plpgsql set search_path to '' as $$
declare v uuid; v_total int;
begin
  perform pg_advisory_xact_lock(hashtext('roleplay:' || (p_treino ->> 'email')));
  select count(*) into v_total from public.roleplay_treinos t where t.email = p_treino ->> 'email'
    and (t.criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date;
  if public.roleplay_usados_hoje(p_treino ->> 'email') >= p_limite or v_total >= p_limite * 4 then return null; end if;
  insert into public.roleplay_treinos (email, autor, closer_opcao, modo, parte_codigo, parte, lead, dificuldade, analise_id, agente_versao, modelo, esforco, ocupado_desde)
  select r.email, r.autor, r.closer_opcao, r.modo, r.parte_codigo, r.parte, r.lead, r.dificuldade, r.analise_id, r.agente_versao, r.modelo, r.esforco, now()
  from jsonb_populate_record(null::public.roleplay_treinos, p_treino) r returning id into v;
  insert into public.roleplay_sorteios values (v, p_codigos);
  insert into public.roleplay_historico values (v, 1, 'user', to_jsonb(p_mensagem));
  return v;
end $$;

-- trava o treino enquanto o lead responde: só o dono, um envio por vez
create function public.roleplay_travar(p_id uuid, p_email text) returns setof public.roleplay_treinos language sql set search_path to '' as $$
  update public.roleplay_treinos t set ocupado_desde = now() where t.id = p_id and t.email = p_email and t.status in ('aberto','reflexao')
   and (t.ocupado_desde is null or t.ocupado_desde < now() - interval '3 minutes') returning t.* $$;

create function public.roleplay_gravar(p_id uuid, p_historico jsonb, p_mensagens jsonb, p_status text, p_chamada jsonb, p_autoavaliacao text, p_falas int) returns void
 language plpgsql set search_path to '' as $$
begin
  insert into public.roleplay_historico (treino_id, ordem, papel, conteudo)
  select p_id, (select coalesce(max(h.ordem), 0) from public.roleplay_historico h where h.treino_id = p_id) + x.n::int, x.v ->> 'papel', x.v -> 'conteudo'
  from jsonb_array_elements(p_historico) with ordinality x(v, n);
  insert into public.roleplay_mensagens (treino_id, ordem, quem, texto)
  select p_id, (select coalesce(max(m.ordem), 0) from public.roleplay_mensagens m where m.treino_id = p_id) + x.n::int, x.v ->> 'quem', x.v ->> 'texto'
  from jsonb_array_elements(p_mensagens) with ordinality x(v, n);
  if p_chamada is not null then
    insert into public.roleplay_chamadas (treino_id, modelo, ok, motivo, entrada, saida, cache_escrita, cache_leitura, custo_usd, duracao_ms)
    select p_id, c.modelo, c.ok, c.motivo, c.entrada, c.saida, c.cache_escrita, c.cache_leitura, c.custo_usd, c.duracao_ms from jsonb_populate_record(null::public.roleplay_chamadas, p_chamada) c;
  end if;
  update public.roleplay_treinos t set status = coalesce(p_status, t.status), autoavaliacao = coalesce(p_autoavaliacao, t.autoavaliacao), falas = t.falas + p_falas,
    ocupado_desde = null, atualizado_em = now(), encerrado_em = case when p_status in ('reflexao','fim') then coalesce(t.encerrado_em, now()) else t.encerrado_em end where t.id = p_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['roleplay_quem()','roleplay_calls(int)','roleplay_calls_core(int)','roleplay_usados_hoje(text)','roleplay_ultimo(text)','roleplay_criar(jsonb,jsonb,text,int)','roleplay_travar(uuid,text)','roleplay_gravar(uuid,jsonb,jsonb,text,jsonb,text,int)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop; end $$;
grant execute on function public.roleplay_quem() to authenticated;
grant execute on function public.roleplay_calls(int) to authenticated;

-- Gasto com IA no mês corrente (só gestor)
create function public.roleplay_gasto() returns table(usd numeric, respostas int, falhas int, segundos numeric)
 language sql stable security definer set search_path to '' as $$
  select coalesce(sum(c.custo_usd), 0), (count(*) filter (where c.ok))::int, (count(*) filter (where not c.ok))::int, round((avg(c.duracao_ms) filter (where c.ok) / 1000)::numeric, 1)
  from public.roleplay_chamadas c
  where public.cic_tem_acesso() and c.criado_em >= (date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') $$;
revoke all on function public.roleplay_gasto() from public, anon, authenticated;
grant execute on function public.roleplay_gasto() to authenticated, service_role;

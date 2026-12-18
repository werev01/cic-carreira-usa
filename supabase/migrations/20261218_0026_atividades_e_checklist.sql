-- CIC Carreira USA | Pilar Pessoas, fase 2
-- 1) pipedrive_atividades: copia das atividades do Pipedrive (hora da call, link do Meet,
--    follow-ups). Gravada pelo workflow "[USA] Pipedrive · Atividades" a cada 10 min.
--    So o gestor le; ninguem grava pelo portal.
-- 2) pessoas_checklist e pessoas_combinados: o que o gestor marca no portal
--    (checklist do dia da RCF e combinados da 1:1). Gravados pelo proprio portal.
-- Nada existente e alterado: so tabelas, view e funcao novas.

-- ---------------------------------------------------------------- atividades
create table if not exists public.pipedrive_atividades (
  id            bigint primary key,              -- id da atividade no Pipedrive
  tipo          text,                            -- codigo do tipo (reuniao_realizada, lunch, task...)
  assunto       text,
  negocio_id    bigint,
  pessoa_id     bigint,
  owner_id      bigint,                          -- usuario do Pipedrive dono da atividade
  data          date,                            -- due_date
  hora          time,                            -- due_time (UTC, como vem do Pipedrive)
  inicio_em     timestamptz,                     -- data + hora em UTC (null quando nao tem hora)
  duracao_min   integer,
  feita         boolean not null default false,
  feita_em      timestamptz,
  meet_url      text,                            -- link do Meet (campo de conferencia ou anotacao)
  apagada       boolean not null default false,  -- some do Pipedrive: deixa de contar
  add_time      timestamptz,
  update_time   timestamptz,
  atualizado_em timestamptz not null default now()
);
create index if not exists pipedrive_atividades_data_idx  on public.pipedrive_atividades (data);
create index if not exists pipedrive_atividades_neg_idx   on public.pipedrive_atividades (negocio_id);
create index if not exists pipedrive_atividades_owner_idx on public.pipedrive_atividades (owner_id, data);
create index if not exists pipedrive_atividades_abertas_idx on public.pipedrive_atividades (feita, apagada);

alter table public.pipedrive_atividades enable row level security;
drop policy if exists "leitura gestor" on public.pipedrive_atividades;
create policy "leitura gestor" on public.pipedrive_atividades for select using (public.cic_tem_acesso());

-- Atividades abertas que sumiram da lista do Pipedrive (apagadas la) deixam de contar.
-- O workflow chama com a lista completa de abertas; lista vazia nao faz nada (protege contra falha de leitura).
create or replace function public.pipedrive_atividades_conciliar(p_abertas bigint[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  if p_abertas is null or array_length(p_abertas, 1) is null then return 0; end if;
  update public.pipedrive_atividades
     set apagada = true, atualizado_em = now()
   where feita = false and apagada = false and not (id = any(p_abertas));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.pipedrive_atividades_conciliar(bigint[]) from public, anon, authenticated;

-- Leitura pronta para as telas: hora em Brasilia, lead, closer e link do negocio.
create or replace view public.vw_atividades
with (security_invoker = true) as
select
  a.id,
  a.tipo,
  a.assunto,
  a.negocio_id,
  a.owner_id,
  c.opcao_id                                                    as closer_opcao,
  a.data,
  a.inicio_em,
  to_char(a.inicio_em at time zone 'America/Sao_Paulo', 'HH24:MI') as hora_brt,
  (a.inicio_em at time zone 'America/Sao_Paulo')::date          as data_brt,
  a.duracao_min,
  a.feita,
  a.feita_em,
  a.meet_url,
  n.titulo                                                      as lead,
  n.stage_id,
  n.status                                                      as status_negocio,
  case when a.negocio_id is null then null
       else 'https://carreirausa.pipedrive.com/deal/' || a.negocio_id end as link_negocio
from public.pipedrive_atividades a
left join public.closers c on c.usuario_pipedrive = a.owner_id
left join public.pipedrive_negocios n on n.id = a.negocio_id
where a.apagada = false;

-- ---------------------------------------------------------------- checklist do dia
create table if not exists public.pessoas_checklist (
  id           bigserial primary key,
  cadeira      text not null check (cadeira in ('closer', 'sdr', 'social')),
  pessoa_opcao integer not null,                 -- opcao_id do closer ou do SDR
  dia          date not null,                    -- dia em Brasilia
  item         text not null,                    -- texto da atividade diaria da RCF
  marcado_por  text default lower(coalesce(auth.jwt() ->> 'email', '')),
  marcado_em   timestamptz not null default now(),
  unique (pessoa_opcao, dia, item)
);
alter table public.pessoas_checklist enable row level security;
drop policy if exists "gestor le"     on public.pessoas_checklist;
drop policy if exists "gestor marca"  on public.pessoas_checklist;
drop policy if exists "gestor desmarca" on public.pessoas_checklist;
create policy "gestor le"       on public.pessoas_checklist for select using (public.cic_tem_acesso());
create policy "gestor marca"    on public.pessoas_checklist for insert with check (public.cic_tem_acesso());
create policy "gestor desmarca" on public.pessoas_checklist for delete using (public.cic_tem_acesso());
grant select, insert, delete on public.pessoas_checklist to authenticated;
grant usage, select on sequence public.pessoas_checklist_id_seq to authenticated;

-- ---------------------------------------------------------------- combinados da 1:1
create table if not exists public.pessoas_combinados (
  id           bigserial primary key,
  pessoa_opcao integer not null,
  texto        text not null check (length(trim(texto)) > 0),
  feito        boolean not null default false,
  feito_em     timestamptz,
  excluido_em  timestamptz,                      -- exclusao sem apagar a linha (historico)
  criado_por   text default lower(coalesce(auth.jwt() ->> 'email', '')),
  criado_em    timestamptz not null default now()
);
create index if not exists pessoas_combinados_pessoa_idx on public.pessoas_combinados (pessoa_opcao, criado_em desc);
alter table public.pessoas_combinados enable row level security;
drop policy if exists "gestor le"      on public.pessoas_combinados;
drop policy if exists "gestor cria"    on public.pessoas_combinados;
drop policy if exists "gestor atualiza" on public.pessoas_combinados;
create policy "gestor le"       on public.pessoas_combinados for select using (public.cic_tem_acesso());
create policy "gestor cria"     on public.pessoas_combinados for insert with check (public.cic_tem_acesso());
create policy "gestor atualiza" on public.pessoas_combinados for update using (public.cic_tem_acesso()) with check (public.cic_tem_acesso());
grant select, insert, update on public.pessoas_combinados to authenticated;
grant usage, select on sequence public.pessoas_combinados_id_seq to authenticated;

-- ninguem sem login le ou grava nada disso (a RLS ja barra; isto e a segunda tranca)
revoke all on public.pipedrive_atividades, public.vw_atividades, public.pessoas_checklist, public.pessoas_combinados from anon;
revoke insert, update, delete, truncate on public.pipedrive_atividades, public.vw_atividades from authenticated;

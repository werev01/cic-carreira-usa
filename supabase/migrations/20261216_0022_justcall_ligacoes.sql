-- 0022 · Ligações do JustCall (doc 37). Dado bruto da fonte, 1 linha por ligação.
-- Gravado pelo n8n (service role) por upsert na chave id. Portal lê só por função (security definer).
create table if not exists public.justcall_ligacoes (
  id               bigint primary key,            -- id da ligação no JustCall
  call_sid         text,
  agent_id         bigint,
  agent_email      text,
  agent_name       text,
  direcao          text,                          -- Outgoing | Incoming
  tipo             text,                          -- answered | unanswered | busy | failed | missed ...
  motivo_perdida   text,
  contato_numero   text,
  contato_nome     text,
  contato_email    text,
  numero_justcall  text,
  ocorrida_em      timestamptz not null,          -- call_date + call_time (UTC)
  dia_brt          date generated always as ((ocorrida_em at time zone 'America/Sao_Paulo')::date) stored,
  conversa_s       integer,                       -- call_duration.conversation_time
  toque_s          integer,                       -- call_duration.ring_time
  total_s          integer,
  atendimento_s    integer,                       -- call_duration.handle_time
  disposicao       text,
  custo            numeric,
  gravacao_url     text,
  bruto            jsonb,
  atualizado_em    timestamptz not null default now()
);

create index if not exists justcall_ligacoes_agente_dia on public.justcall_ligacoes (agent_email, dia_brt);
create index if not exists justcall_ligacoes_dia on public.justcall_ligacoes (dia_brt);

alter table public.justcall_ligacoes enable row level security;
-- sem política: só o service role (n8n) e funções security definer acessam.

comment on table public.justcall_ligacoes is 'Ligações do JustCall (API v2.1 /calls). Upsert por id. Doc 37.';

-- De-para do SDR com o JustCall (pelo e-mail do usuário no JustCall)
alter table public.sdrs add column if not exists justcall_email text;
update public.sdrs set justcall_email = 'sdr@carreirausa.com' where opcao_id = 339 and justcall_email is null;

-- Corte de "ligação com conversa" (aprovado pelo Japa em 16/12): 30 segundos
insert into public.cic_config (chave, valor)
values ('justcall_conversa_min_s', '30'::jsonb)
on conflict (chave) do nothing;

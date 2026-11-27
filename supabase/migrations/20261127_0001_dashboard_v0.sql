-- CIC Carreira USA · Dashboard de funis V1 · migration 0001 (schema base)
-- Doc de referência: 13-dashboard-funis. Gravação só pelo n8n (service role). Leitura só autenticado.

-- Configuração da operação (template: só esta tabela e as de funis mudam entre operações)
create table public.cic_config (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now()
);

-- Funis
create table public.funis (
  id text primary key,                 -- slug estável
  nome text not null unique,           -- nome exibido
  pipeline_id int,                     -- pipeline principal do funil (informativo)
  roda_trafego boolean not null default false,
  ativo boolean not null default true,
  ordem int not null default 100,
  criado_em timestamptz not null default now()
);

-- Valor bruto do campo Origem Marketing (normalizado: minúsculo e sem espaço nas pontas) para funil
create table public.funil_apelidos (
  valor_norm text primary key,
  funil_id text not null references public.funis(id),
  criado_em timestamptz not null default now()
);

-- Campanha da Meta para funil (G4: proposta automática, aprovada pelo Matheus)
create table public.funil_campanhas (
  campanha_norm text primary key,      -- nome da campanha normalizado
  campanha_id text,
  campanha_nome text,
  funil_id text references public.funis(id),
  proposta_auto boolean not null default true,
  aprovado boolean not null default false,
  atualizado_em timestamptz not null default now()
);

-- Negócios importados do Clint: fora de Optin e MQL
create table public.pipedrive_importados (
  negocio_id bigint primary key,
  origem_sistema text not null default 'clint',
  importado_em timestamptz,
  criado_em timestamptz not null default now()
);

-- Bruto do Pipedrive: um registro por negócio
create table public.pipedrive_negocios (
  id bigint primary key,
  titulo text,
  pipeline_id int,
  stage_id int,
  status text,
  valor numeric(14,2),
  moeda text,
  add_time timestamptz,
  won_time timestamptz,
  lost_time timestamptz,
  lost_reason text,
  owner_id bigint,
  origin text,
  origem_marketing text,
  qualificacao int,                    -- 60 LEAD, 61 MQL, 62 SQL, 63 OPP
  mql_em timestamptz,                  -- primeira vez que virou MQL (eventos ou criação)
  sql_em timestamptz,                  -- primeira vez que virou SQL
  reuniao_agendada int,                -- 70 Sim, 71 Não
  reuniao_realizada int,               -- 72 Sim, 73 Não, 74 Noshow, 75 Remarcada, 76 Cancelada
  data_agendamento date,
  data_reuniao date,
  vendedor_reuniao text,
  pre_vendas_reuniao text,
  cash_collected numeric(14,2),
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  bruto jsonb,
  atualizado_em timestamptz not null default now()
);
create index on public.pipedrive_negocios (add_time);
create index on public.pipedrive_negocios (won_time);
create index on public.pipedrive_negocios (pipeline_id);

-- Log de eventos do Pipedrive (webhook daqui para frente + recuperação)
create table public.pipedrive_eventos (
  chave_unica text primary key,        -- ex.: qualificacao:123:61:2026-11-27T10:00:00Z
  negocio_id bigint not null,
  tipo text not null check (tipo in ('criado','qualificacao','etapa','agendada','realizada','ganho','perdido')),
  valor_anterior text,
  valor_novo text,
  ocorrido_em timestamptz not null,
  payload jsonb,
  criado_em timestamptz not null default now()
);
create index on public.pipedrive_eventos (negocio_id, tipo, ocorrido_em);

-- Bruto da Meta: um registro por dia e conjunto de anúncios
create table public.meta_insights_diario (
  dia date not null,
  conjunto_id text not null,
  conta_id text,
  campanha_id text,
  campanha_nome text,
  conjunto_nome text,
  moeda text,
  verba numeric(14,2) not null default 0,
  impressoes bigint not null default 0,
  cliques_link bigint not null default 0,
  page_views bigint,                   -- null = Meta não devolveu landing_page_view
  atualizado_em timestamptz not null default now(),
  primary key (dia, conjunto_id)
);

-- Normalização usada nas ligações por nome
create or replace function public.norm(t text) returns text
language sql immutable set search_path = '' as $$ select nullif(lower(btrim(t)), '') $$;

-- Segurança: RLS ligado em tudo, leitura só para autenticado. Escrita só pelo service role (ignora RLS).
do $$
declare t text;
begin
  foreach t in array array['cic_config','funis','funil_apelidos','funil_campanhas','pipedrive_importados',
                           'pipedrive_negocios','pipedrive_eventos','meta_insights_diario']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "leitura autenticado" on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

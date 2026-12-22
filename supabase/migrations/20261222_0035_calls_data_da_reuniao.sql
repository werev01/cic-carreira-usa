-- 0035 · Data da call gravada na própria análise (22/12/2026)
--
-- Problema: o analisador não manda a data da call, e a vw_calls usava a data de
-- reunião do negócio no Pipedrive. Se o negócio ganha uma reunião nova, a call
-- antiga muda de data e de semana na lista (aconteceu com o negócio 1134).
--
-- Solução: a data sai da própria reunião analisada (pipedrive_atividades), no
-- horário de Brasília, e fica gravada em call_analises.data_call. Um gatilho
-- preenche quando a análise chega sem data, então não precisa mexer no n8n.
-- Depois de gravada, a data não muda mais, mesmo que a atividade seja editada.

create or replace function public.call_analise_data_da_reuniao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.data_call is null and new.activity_id is not null then
    select coalesce((a.inicio_em at time zone 'America/Sao_Paulo')::date, a.data)
      into new.data_call
      from pipedrive_atividades a
     where a.id = new.activity_id;
  end if;
  return new;
end;
$$;

revoke all on function public.call_analise_data_da_reuniao() from public, anon, authenticated;

drop trigger if exists trg_call_analise_data on public.call_analises;
create trigger trg_call_analise_data
  before insert or update on public.call_analises
  for each row execute function public.call_analise_data_da_reuniao();

-- preenche as análises que já existem (o gatilho roda no update)
update public.call_analises set data_call = data_call where data_call is null;

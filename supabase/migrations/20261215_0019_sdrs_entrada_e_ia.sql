-- 0019 · SDRs: tipo (humano/ia), entrada da Juliana em 01/12/2026, IA SDR (256) só para comparação do gestor.
-- sdr_dia() passa a devolver `tipo` e a contar só agendamentos a partir de entrou_em.
alter table public.sdrs add column if not exists tipo text not null default 'humano';
alter table public.sdrs drop constraint if exists sdrs_tipo_chk;
alter table public.sdrs add constraint sdrs_tipo_chk check (tipo in ('humano','ia'));
update public.sdrs set entrou_em = '2026-12-01' where opcao_id = 120;
insert into public.sdrs (opcao_id, nome, entrou_em, tipo) values (256, 'IA SDR', null, 'ia')
on conflict (opcao_id) do update set tipo = 'ia';

drop function if exists public.sdr_dia();
create function public.sdr_dia()
returns table (opcao_id integer, nome text, entrou_em date, tipo text, dia date,
               agendamentos integer, realizadas integer, noshow integer, a_realizar integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel text;
  v_sdr   int;
  v_hoje  date;
begin
  select a.papel, a.sdr_opcao into v_papel, v_sdr
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is null or v_papel not in ('gestor','sdr') then return; end if;

  v_hoje := (now() at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date;

  return query
  select s.opcao_id, s.nome, s.entrou_em, s.tipo, n.data_agendamento,
         count(*)::int,
         (count(*) filter (where n.reuniao_realizada = 72))::int,
         (count(*) filter (where n.reuniao_realizada = 74))::int,
         (count(*) filter (where n.data_reuniao > v_hoje))::int
  from public.sdrs s
  join public.vw_negocios n
    on n.pre_vendas_reuniao = s.opcao_id::text and n.data_agendamento is not null
   and (s.entrou_em is null or n.data_agendamento >= s.entrou_em)
  where s.ativo and (v_papel = 'gestor' or s.opcao_id = v_sdr)
  group by s.opcao_id, s.nome, s.entrou_em, s.tipo, n.data_agendamento
  order by s.tipo, s.nome, n.data_agendamento;
end
$$;

revoke all on function public.sdr_dia() from public, anon;
grant execute on function public.sdr_dia() to authenticated;

-- 0019 · SDRs: tipo (humano/ia), entrada da Juliana em 01/12/2026, IA SDR (256) só para comparação do gestor.
-- sdr_dia() passa a devolver `tipo` e a contar só agendamentos a partir de entrou_em.
-- (SQL completo aplicado no Supabase como migration 0019_sdrs_entrada_e_ia; ver função sdr_dia no banco.)
alter table public.sdrs add column if not exists tipo text not null default 'humano';
alter table public.sdrs drop constraint if exists sdrs_tipo_chk;
alter table public.sdrs add constraint sdrs_tipo_chk check (tipo in ('humano','ia'));
update public.sdrs set entrou_em = '2026-12-01' where opcao_id = 120;
insert into public.sdrs (opcao_id, nome, entrou_em, tipo) values (256, 'IA SDR', null, 'ia')
on conflict (opcao_id) do update set tipo = 'ia';

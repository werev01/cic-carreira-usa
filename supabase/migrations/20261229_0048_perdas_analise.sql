-- CIC Carreira USA · 0048 (29/12): check de "já analisei" dos leads perdidos do dia (Meu dia do SDR, pedido do Japa).
-- O SDR confere todos os negócios perdidos do dia em que ele é o dono no Pipedrive (o que ele e a IA SDR perderam) e marca os que já analisou.
create table if not exists public.perdas_analise (
  negocio_id   bigint primary key,
  analisado_por text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  analisado_em timestamptz not null default now()
);
alter table public.perdas_analise enable row level security;
create policy "gestor tudo" on public.perdas_analise for all to authenticated
  using ((select public.cic_tem_acesso())) with check ((select public.cic_tem_acesso()));
create policy "sdr le" on public.perdas_analise for select to authenticated
  using ((select public.cic_colab()) and (select public.cic_meu_sdr()) is not null);
create policy "sdr marca" on public.perdas_analise for insert to authenticated
  with check ((select public.cic_colab()) and (select public.cic_meu_sdr()) is not null);
create policy "sdr desmarca" on public.perdas_analise for delete to authenticated
  using ((select public.cic_colab()) and (select public.cic_meu_sdr()) is not null);
grant select, insert, delete on public.perdas_analise to authenticated;

-- CIC Carreira USA · 0047 (29/12): o próprio SDR ou closer marca o checklist do dia dele (pedido do Japa).
-- Só a própria linha (pessoa_opcao = a pessoa do login) e só o dia de hoje no fuso da operação. O gestor continua marcando de todos.
create policy "colaborador marca" on public.pessoas_checklist for insert to authenticated
  with check ((select public.cic_colab()) and pessoa_opcao = coalesce((select public.cic_meu_closer()), (select public.cic_meu_sdr()))
              and dia = (now() at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date);
create policy "colaborador desmarca" on public.pessoas_checklist for delete to authenticated
  using ((select public.cic_colab()) and pessoa_opcao = coalesce((select public.cic_meu_closer()), (select public.cic_meu_sdr()))
         and dia = (now() at time zone coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo'))::date);

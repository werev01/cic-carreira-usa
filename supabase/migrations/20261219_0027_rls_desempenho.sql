-- 0027 · Regras de acesso mais rápidas (19/12/2026)
--
-- Problema: a tela Início estourava o limite de 8 s do banco ("statement timeout").
-- Causa: toda regra de acesso chamava cic_tem_acesso() direto, e o Postgres
-- executava a checagem em cada linha lida, em cada tabela da view vw_kpi_dia.
-- Correção: envolver a chamada em (select ...). Assim o Postgres checa uma vez
-- por consulta. Quem tem e quem não tem acesso continua exatamente igual.
-- Medido com login de gestor: vw_kpi_dia desde 20/11 caiu de 5,9 s para 2,6 s.
--
-- Genérico de propósito (serve para o template): pega toda regra do schema
-- public que usa cic_tem_acesso() sem o select, inclusive as que chegarem depois
-- se esta migration for rodada de novo.

do $$
declare r record;
begin
  for r in
    select tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual = 'cic_tem_acesso()' or with_check = 'cic_tem_acesso()')
  loop
    if r.qual = 'cic_tem_acesso()' then
      execute format('alter policy %I on public.%I using ((select public.cic_tem_acesso()))', r.policyname, r.tablename);
    end if;
    if r.with_check = 'cic_tem_acesso()' then
      execute format('alter policy %I on public.%I with check ((select public.cic_tem_acesso()))', r.policyname, r.tablename);
    end if;
  end loop;
end $$;

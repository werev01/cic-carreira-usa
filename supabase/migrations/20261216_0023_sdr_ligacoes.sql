-- 0023 · Ligações dos SDRs por dia (doc 37). Só o GESTOR enxerga (decisão de 16/12: não liberar para o SDR por enquanto).
-- Fonte: justcall_ligacoes (n8n copia do JustCall de hora em hora). De-para: sdrs.justcall_email = agent_email.
-- Ligação com conversa = de saída, atendida e com conversa >= cic_config.justcall_conversa_min_s (30 s).
-- O portal filtra o período e soma (igual ao sdr_dia).
create or replace function public.sdr_ligacoes_dia()
returns table (opcao_id integer, nome text, dia date,
               feitas integer, atendidas integer, com_conversa integer, conversa_total_s integer,
               sincronizado_em timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel text;
  v_min   int;
  v_sync  timestamptz;
begin
  select a.papel into v_papel
  from public.cic_acessos a
  where a.ativo and a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;

  if v_papel is distinct from 'gestor' then return; end if;

  v_min  := coalesce(public.cfg_text('justcall_conversa_min_s'), '30')::int;
  v_sync := (select max(l.atualizado_em) from public.justcall_ligacoes l);

  return query
  select s.opcao_id, s.nome, l.dia_brt,
         count(*)::int,
         (count(*) filter (where l.tipo = 'answered'))::int,
         (count(*) filter (where l.tipo = 'answered' and coalesce(l.conversa_s, 0) >= v_min))::int,
         (coalesce(sum(l.conversa_s) filter (where l.tipo = 'answered' and coalesce(l.conversa_s, 0) >= v_min), 0))::int,
         v_sync
  from public.sdrs s
  join public.justcall_ligacoes l
    on lower(l.agent_email) = lower(s.justcall_email) and l.direcao = 'Outgoing'
  where s.ativo and s.justcall_email is not null
    and (s.entrou_em is null or l.dia_brt >= s.entrou_em)
  group by s.opcao_id, s.nome, l.dia_brt
  order by s.nome, l.dia_brt;
end
$$;

revoke all on function public.sdr_ligacoes_dia() from public, anon;
grant execute on function public.sdr_ligacoes_dia() to authenticated;

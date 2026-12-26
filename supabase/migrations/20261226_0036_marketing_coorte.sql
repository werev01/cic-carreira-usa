-- 0036 · Tela Marketing (Japa, 26/12). Base em coorte: os leads que entraram no período e o que aconteceu com eles depois.
-- mkt_coorte: uma linha por lead (negócio não importado), sem nome, e-mail ou telefone, para a tela calcular taxas e
--   medianas em qualquer filtro (funil, visão, campanha). Oportunidade = call realizada (Reunião Realizada = Sim).
--   horas_contato = horas até o 1º contato humano: 1ª ligação de saída no JustCall para o telefone do lead, ou 1ª atividade
--   concluída no negócio (ligação, WhatsApp, Ligação WhatsApp, Social Selling, SMS); WhatsApp fechado pela limpeza automática
--   (até 2 min do negócio ser perdido, ganho ou agendado) não conta. Mensagem da IA SDR não é contato humano.
-- mkt_verba: verba da Meta no período por campanha, com o funil ligado (mesma regra da vw_kpi_dia).
-- Só gestor.

create or replace function public.mkt_coorte(p_ini date, p_fim date)
 returns table(negocio_id bigint, dia date, funil_id text, tipo text, campanha text,
               mql boolean, agendado boolean, realizado boolean, venda boolean, valor numeric, cash numeric,
               perdido boolean, aberto boolean, dias_reuniao numeric, dias_venda numeric, dias_perda numeric, horas_contato numeric)
 language plpgsql stable security definer set search_path to ''
as $function$
declare v_tz text; v_et text;
begin
  if not public.cic_tem_acesso() or p_ini is null or p_fim is null or p_fim < p_ini or p_fim - p_ini > 400 then return; end if;
  v_tz := coalesce(public.cfg_text('fuso'), 'America/Sao_Paulo');
  v_et := coalesce(public.cfg_text('etapa_reuniao_agendada'), '9');
  return query
  with n as (
    select y.id, y.add_time, (y.add_time at time zone v_tz)::date as d, y.funil_id, y.tipo, y.utm_campaign, y.mql_em, y.data_agendamento,
           y.data_reuniao, y.reuniao_realizada, y.status, y.valor, y.cash_collected, y.won_time, y.lost_time,
           (select string_agg(right(regexp_replace(coalesce(p ->> 'value', ''), '\D', '', 'g'), 10), ',')
              from jsonb_array_elements(case when jsonb_typeof(y.bruto -> 'person_id' -> 'phone') = 'array' then y.bruto -> 'person_id' -> 'phone' else '[]'::jsonb end) p
             where length(regexp_replace(coalesce(p ->> 'value', ''), '\D', '', 'g')) >= 10) as fones
    from public.vw_negocios y
    where not y.importado and (y.add_time at time zone v_tz)::date between p_ini and p_fim
  ), lig as (
    select right(regexp_replace(coalesce(l.contato_numero, ''), '\D', '', 'g'), 10) as f, l.ocorrida_em
    from public.justcall_ligacoes l
    where l.direcao = 'Outgoing' and l.ocorrida_em >= (p_ini::timestamp at time zone v_tz)
  )
  select n.id, n.d, n.funil_id, n.tipo,
         case when n.tipo = 'trafego' then coalesce(ca.campanha_norm, public.norm(n.utm_campaign)) end,
         n.mql_em is not null, n.data_agendamento is not null, n.reuniao_realizada = 72, n.status = 'won',
         case when n.status = 'won' then coalesce(n.valor, 0) else 0 end, case when n.status = 'won' then coalesce(n.cash_collected, 0) else 0 end,
         n.status = 'lost', n.status = 'open',
         case when n.reuniao_realizada = 72 and n.data_reuniao is not null then greatest(0, n.data_reuniao - n.d)::numeric end,
         case when n.status = 'won' and n.won_time is not null then round(greatest(0, extract(epoch from (n.won_time - n.add_time)) / 86400)::numeric, 2) end,
         case when n.status = 'lost' and n.lost_time is not null then round(greatest(0, extract(epoch from (n.lost_time - n.add_time)) / 86400)::numeric, 2) end,
         round((extract(epoch from (least(
           (select min(l.ocorrida_em) from lig l where n.fones is not null and l.f = any (string_to_array(n.fones, ',')) and l.ocorrida_em >= n.add_time),
           (select min(t.feita_em) from public.pipedrive_atividades t
             where t.negocio_id = n.id and t.feita and not coalesce(t.apagada, false) and t.feita_em >= n.add_time
               and t.tipo in ('call', 'deadline', 'ligacao_wpp', 'social_selling', 'justcall_sms')
               and not (t.tipo = 'deadline' and exists (select 1 from public.pipedrive_eventos e where e.negocio_id = t.negocio_id
                          and (e.tipo in ('perdido', 'ganho', 'agendada') or (e.tipo = 'etapa' and e.valor_novo = v_et))
                          and abs(extract(epoch from (t.feita_em - e.ocorrido_em))) <= 120)))
         ) - n.add_time)) / 3600)::numeric, 1)
  from n
  left join public.campanha_apelidos ca on ca.apelido_norm = public.norm(n.utm_campaign)
  order by n.d, n.id;
end
$function$;

create or replace function public.mkt_verba(p_ini date, p_fim date)
 returns table(campanha text, campanha_nome text, funil_id text, verba numeric)
 language sql stable security definer set search_path to '' as $$
  select public.norm(m.campanha_nome), max(m.campanha_nome),
         coalesce((select fc.funil_id from public.funil_campanhas fc
                    where fc.campanha_id = max(m.campanha_id) or fc.campanha_norm = public.norm(max(m.campanha_nome))
                    order by (fc.campanha_id = max(m.campanha_id)) desc nulls last limit 1), 'sem-funil'),
         sum(m.verba)
  from public.meta_insights_diario m
  where public.cic_tem_acesso() and m.dia between p_ini and p_fim
  group by public.norm(m.campanha_nome)
  having sum(m.verba) > 0 $$;

revoke all on function public.mkt_coorte(date, date) from public, anon;
revoke all on function public.mkt_verba(date, date) from public, anon;
grant execute on function public.mkt_coorte(date, date) to authenticated;
grant execute on function public.mkt_verba(date, date) to authenticated;

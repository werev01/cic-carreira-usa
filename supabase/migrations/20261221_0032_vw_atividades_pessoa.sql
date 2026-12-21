-- 0032 · vw_atividades ganha pessoa_id no fim (21/12): a meta de reuniões do dia conta uma 1ª reunião por lead,
-- para o mesmo lead com negócios duplicados não contar duas vezes. Mesma definição de antes, só a coluna nova.
create or replace view public.vw_atividades with (security_invoker = true) as
 SELECT a.id,
    a.tipo,
    a.assunto,
    a.negocio_id,
    a.owner_id,
    c.opcao_id AS closer_opcao,
    a.data,
    a.inicio_em,
    to_char((a.inicio_em AT TIME ZONE 'America/Sao_Paulo'::text), 'HH24:MI'::text) AS hora_brt,
    (a.inicio_em AT TIME ZONE 'America/Sao_Paulo'::text)::date AS data_brt,
    a.duracao_min,
    a.feita,
    a.feita_em,
    a.meet_url,
    n.titulo AS lead,
    n.stage_id,
    n.status AS status_negocio,
        CASE
            WHEN a.negocio_id IS NULL THEN NULL::text
            ELSE 'https://carreirausa.pipedrive.com/deal/'::text || a.negocio_id
        END AS link_negocio,
    a.pessoa_id
   FROM pipedrive_atividades a
     LEFT JOIN closers c ON c.usuario_pipedrive = a.owner_id
     LEFT JOIN pipedrive_negocios n ON n.id = a.negocio_id
  WHERE a.apagada = false;

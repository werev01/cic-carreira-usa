-- CIC Carreira USA · migration 0010: vendas retroativas de novembro (revisão de dezembro, item 3).
-- Os negócios 294 a 300 são vendas de 04 a 17/11/2026 lançadas no Pipedrive em 29/11 (pelo conector do Claude).
-- Sem esta marca, contavam como 7 leads (optin) do dia 29/11. Continuam contando como venda normalmente.
-- Mesma regra dos importados do Clint: fora de Optin e MQL. Aprovado pelo Matheus em 04/12.

insert into public.pipedrive_importados (negocio_id, origem_sistema, importado_em)
select id, 'retroativo', add_time
from public.pipedrive_negocios
where id in (294, 295, 296, 297, 298, 299, 300)
on conflict (negocio_id) do nothing;

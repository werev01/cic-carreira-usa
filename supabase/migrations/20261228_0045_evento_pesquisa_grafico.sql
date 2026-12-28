-- CIC Carreira USA · 0045 (28/12): tipo de gráfico por pergunta na aba Pesquisa (pedido do Japa: variar além da barra deitada).
-- grafico: rosca (poucas opções, mostra a fatia), colunas (escala em ordem, como o inglês) ou barras (padrão).
update public.cic_config c set valor = (
  select jsonb_agg(case q->>'chave'
                     when 'permissao' then q || '{"grafico":"rosca"}'
                     when 'ingles' then q || '{"grafico":"colunas"}'
                     when 'bloqueio' then q || '{"grafico":"rosca"}'
                     else q || '{"grafico":"barras"}' end order by o)
  from jsonb_array_elements(c.valor) with ordinality as e(q, o)), atualizado_em = now()
where c.chave = 'evento_pesquisa';

-- CIC Carreira USA · migration 0002 (dados iniciais da operação). Aprovado pelo Matheus em 27/11 (G5).
insert into public.cic_config (chave, valor) values
  ('operacao', '"Carreira USA"'),
  ('moeda', '"USD"'),
  ('fuso', '"America/Sao_Paulo"'),
  ('data_inicio', '"2026-11-20"'),
  ('meta_data_inicio', '"2026-11-20"'),
  ('pipelines_incluidos', '[2, 4]'),
  ('pipeline_eventos_de_pico', '4'),
  ('motivo_perda_teste', '"[aut] Teste"'),
  ('email_alertas', '"ferramentas@werev.com.br"');

insert into public.funis (id, nome, pipeline_id, roda_trafego, ordem) values
  ('se-sessao-estrategica', 'SE Sessão Estratégica', 2, true, 10),
  ('aplicacao-pass-bio', 'Aplicação PASS (Bio)', 2, true, 20),
  ('black-2026', 'Black 2026', 2, false, 30),
  ('isca-metodo-carl', 'Isca Método CARL', 2, true, 40),
  ('isca-de-resume', 'Isca de Resume', 2, false, 50),
  ('isca-clint', 'Isca (Clint)', 2, false, 60),
  ('grupo-de-vagas', 'Grupo de Vagas', 2, false, 70),
  ('carreira-usa-class', 'Carreira USA Class', 2, false, 80),
  ('social-selling', 'Social Selling', 2, false, 90),
  ('sdr', 'SDR', 2, false, 100),
  ('ativacao-de-base', 'Ativação de Base', 2, false, 110),
  ('linkedin', 'LinkedIn', 2, false, 120),
  ('eventos-de-pico', 'Eventos de pico', 4, false, 130),
  ('sem-origem', 'Sem origem', null, false, 900),
  ('outras-origens', 'Outras origens', null, false, 910),
  ('sem-funil', 'Sem funil (campanha sem ligação)', null, false, 920);

-- apelidos: o nome de cada funil aponta para ele mesmo, mais as variações conhecidas
insert into public.funil_apelidos (valor_norm, funil_id)
select public.norm(nome), id from public.funis where id not in ('sem-origem','outras-origens','sem-funil','eventos-de-pico');
insert into public.funil_apelidos (valor_norm, funil_id) values
  ('se - sessão estratégica', 'se-sessao-estrategica'),
  ('black', 'black-2026'),
  ('isca', 'isca-clint');

-- 68 negócios importados do Clint em 20/11/2026 (origin Marketplace, 17h08 a 17h28 de Brasília)
insert into public.pipedrive_importados (negocio_id, importado_em)
select x, '2026-11-20T20:08:00Z'::timestamptz from unnest(array[11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 72, 73, 74, 75, 76, 77, 78, 79]::bigint[]) as x;

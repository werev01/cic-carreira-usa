-- CIC Carreira USA · 0007 (dados, 30/11): mapa campanha da Meta para funil (G4) e config da conta de anúncios.
insert into public.funil_campanhas (campanha_norm, campanha_id, campanha_nome, funil_id, proposta_auto, aprovado) values
 (public.norm('_SE_[Maq03] - [Captação TYPE] - [Análise Gratuita] - [Lead] - [06] - [CBO] - [Melhores Públicos]_BID_6'), '120236679895690592', '_SE_[Maq03] - [Captação TYPE] - [Análise Gratuita] - [Lead] - [06] - [CBO] - [Melhores Públicos]_BID_6', 'se-sessao-estrategica', true, true),
 (public.norm('GD_WB_0912_CAPTACAO_LEADS_AUTO_FQ_TESTE_PUBLICO'), '120253687749360592', 'GD_WB_0912_CAPTACAO_LEADS_AUTO_FQ_TESTE_PUBLICO', 'eventos-de-pico', true, true),
 (public.norm('GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE'), '120253652096240592', 'GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE', 'aplicacao-pass-bio', false, true),
 (public.norm('GNB_ISCA_LEADS_AUTO_Q_MIX_QUENTES'), '120252117807770592', 'GNB_ISCA_LEADS_AUTO_Q_MIX_QUENTES', 'isca-de-resume', true, true)
on conflict (campanha_norm) do update set funil_id = excluded.funil_id, aprovado = true, atualizado_em = now();
update public.funis set roda_trafego = true where id in ('eventos-de-pico', 'isca-de-resume');
insert into public.cic_config (chave, valor) values ('fuso_meta', '"America/New_York"'), ('meta_conta', '"act_370047989114292"')
on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();

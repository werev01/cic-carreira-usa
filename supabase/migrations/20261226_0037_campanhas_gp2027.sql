-- CIC Carreira USA · 0037 (dados, 26/12): liga as campanhas que estavam em "Sem funil" ao funil certo.
-- GP2027 é a captação do webinar de janeiro (Japa, 26/12): Eventos de pico.
-- As outras duas seguem o funil onde 100% dos leads delas caíram.
insert into public.funil_campanhas (campanha_norm, campanha_nome, funil_id, proposta_auto, aprovado) values
 (public.norm('GP2027_CAPT_LEADS_FRIO_META_ADVPLUS_CBO_DEZ'), 'GP2027_CAPT_LEADS_FRIO_META_ADVPLUS_CBO_DEZ', 'eventos-de-pico', false, true),
 (public.norm('GP2027_CAPT_LEADS_HOT_META_MIXQUENTE_CBO_DEZ'), 'GP2027_CAPT_LEADS_HOT_META_MIXQUENTE_CBO_DEZ', 'eventos-de-pico', false, true),
 (public.norm('GNB_GP2027_CAPT_LEADS_HOT_META_MIXQUENTE'), 'GNB_GP2027_CAPT_LEADS_HOT_META_MIXQUENTE', 'eventos-de-pico', false, true),
 (public.norm('GNB_GP2027_CAPT_LEADS_FRIO_META_ADVPLUS'), 'GNB_GP2027_CAPT_LEADS_FRIO_META_ADVPLUS', 'eventos-de-pico', false, true),
 (public.norm('_SE_[Maq03] - [Captação TYPE] - [Análise Gratuita] - [Lead] - [06] - [CBO] - [Melhores Públicos]_'), '_SE_[Maq03] - [Captação TYPE] - [Análise Gratuita] - [Lead] - [06] - [CBO] - [Melhores Públicos]_', 'se-sessao-estrategica', true, true),
 (public.norm('GD_ISCA_LEADS_AUTO_F_ADVANTAGE_ADS_VALIDADOS'), 'GD_ISCA_LEADS_AUTO_F_ADVANTAGE_ADS_VALIDADOS', 'isca-de-resume', true, true)
on conflict (campanha_norm) do update set funil_id = excluded.funil_id, aprovado = true, atualizado_em = now();

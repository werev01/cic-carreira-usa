-- CIC Carreira USA · 0043 (28/12): de-para de UTM para canal da aba Canais e campanhas (doc 49, validado pelo Japa em 28/12).
-- Regras em ordem; vale a primeira que bater. "trafego" = lead de campanha da Meta com verba (vw_negocios.tipo).
-- Detalhe do canal: utm_medium quando ele diz algo (bio, stories, direct) e senão utm_content, sem a data no fim (stories_2312 = stories).
insert into public.cic_config (chave, valor) values ('evento_canais', '{
 "regras": [
  {"canal": "Meta Ads", "pago": true, "se": {"trafego": true}},
  {"canal": "Meta Ads", "pago": true, "se": {"medium": ["paid", "cpc", "pago", "ads"]}},
  {"canal": "WhatsApp comercial", "se": {"source": ["whatsapp"], "content_prefixo": ["sdr_"]}},
  {"canal": "WhatsApp comercial", "se": {"source": ["whatsapp"], "term": ["comercial"]}},
  {"canal": "WhatsApp grupo", "se": {"source": ["whatsapp"], "medium": ["grupo"]}},
  {"canal": "WhatsApp disparo", "se": {"source": ["whatsapp"], "medium": ["lista-transmissao", "lista_transmissao", "disparo_api", "disparo", "lista"]}},
  {"canal": "WhatsApp disparo", "se": {"source": ["whatsapp"], "content_prefixo": ["disparo"]}},
  {"canal": "WhatsApp (outros)", "se": {"source": ["whatsapp"]}},
  {"canal": "E-mail", "se": {"source": ["email", "activecampaign", "monday"]}},
  {"canal": "E-mail", "se": {"medium": ["email", "activecampaign"]}},
  {"canal": "Instagram orgânico", "se": {"source": ["instagram", "ig"]}},
  {"canal": "YouTube", "se": {"source": ["youtube"]}},
  {"canal": "Facebook orgânico", "se": {"source": ["facebook", "fb"]}},
  {"canal": "TikTok", "se": {"source": ["tiktok"]}},
  {"canal": "LinkedIn", "se": {"source": ["linkedin"]}},
  {"canal": "Parceria", "se": {"source": ["parceiro"]}},
  {"canal": "Replay", "se": {"source": ["replay"]}},
  {"canal": "Sem UTM", "se": {"vazio": true}}
 ],
 "outros": "Outros",
 "medium_generico": ["organico", "orgânico", "paid", "email", "grupo", "lista-transmissao", "lista_transmissao", "disparo_api", "activecampaign", "social", "video"]
}') on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();

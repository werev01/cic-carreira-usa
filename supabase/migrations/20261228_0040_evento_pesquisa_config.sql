-- CIC Carreira USA · 0040 (28/12): perguntas da pesquisa dos eventos para a aba Pesquisa (doc 49). Template: texto curto
-- de cada opção do Pipedrive. "grupos" junta opções parecidas (a inscrição, a pesquisa e a aplicação usam opções diferentes);
-- "circular" = a aplicação também grava essa resposta, então a coluna Aplicou não vale para comparar. "base" = de onde vem a resposta (inscricao_pesquisa: popup e pesquisa; pesquisa: só pesquisa).
insert into public.cic_config (chave, valor) values ('evento_pesquisa', '[
 {
  "chave": "permissao",
  "titulo": "Permissão de trabalho",
  "base": "inscricao_pesquisa",
  "opcoes": {
   "152": "Cidadão americano",
   "151": "Green Card",
   "153": "Green Card ou cidadão",
   "178": "Green Card ou Work Permit",
   "154": "Work Permit (EAD)",
   "235": "Visto de trabalho (L1, H1B, O1)",
   "155": "OPT ou visto de estudante",
   "156": "Em processo de imigração",
   "159": "Visto aprovado",
   "157": "Nos EUA sem permissão",
   "158": "No Brasil, sem permissão",
   "160": "Fora de status",
   "161": "Outro",
   "179": "Não tem permissão"
  },
  "circular": true,
  "grupos": {
   "Cidadão ou Green Card": [
    152,
    151,
    153
   ],
   "Green Card ou Work Permit": [
    178
   ],
   "Work Permit (EAD)": [
    154
   ],
   "Visto de trabalho ou de estudante": [
    235,
    155
   ],
   "Em processo ou visto aprovado": [
    156,
    159
   ],
   "Sem permissão de trabalho": [
    157,
    158,
    160,
    179
   ],
   "Outro": [
    161
   ]
  }
 },
 {
  "chave": "ingles",
  "titulo": "Nível de inglês",
  "base": "inscricao_pesquisa",
  "opcoes": {
   "175": "1 a 2",
   "180": "0 a 2",
   "176": "Básico (3 a 4)",
   "142": "1 a 3",
   "146": "1 a 5",
   "177": "Intermediário (5 a 6)",
   "143": "4 a 6",
   "147": "6 a 7",
   "144": "Avançado (7 a 8)",
   "148": "8 a 10",
   "145": "Fluente (9 a 10)"
  },
  "circular": true,
  "grupos": {
   "Básico ou menos": [
    131,
    132,
    133,
    134,
    135,
    142,
    146,
    175,
    176,
    180
   ],
   "Intermediário": [
    136,
    137,
    143,
    147,
    177
   ],
   "Avançado": [
    138,
    139,
    144,
    148
   ],
   "Fluente": [
    140,
    141,
    145
   ]
  }
 },
 {
  "chave": "situacao",
  "titulo": "Situação profissional hoje",
  "base": "pesquisa",
  "opcoes": {
   "216": "Survival job, com formação no Brasil",
   "217": "Empresa americana, cargo entry-level",
   "218": "Na área, mas estagnado ou ganhando mal",
   "219": "Sem trabalho, buscando",
   "220": "Estudante",
   "221": "Negócio próprio, quer voltar ao corporativo"
  }
 },
 {
  "chave": "problema",
  "titulo": "Problema prioritário",
  "base": "pesquisa",
  "opcoes": {
   "236": "Vender a experiência do Brasil",
   "237": "Travar no inglês na entrevista",
   "238": "Onde achar as vagas certas",
   "239": "Imigrante não chega a liderança",
   "240": "Currículo e LinkedIn sem convites"
  }
 },
 {
  "chave": "bloqueio",
  "titulo": "Maior bloqueio",
  "base": "pesquisa",
  "opcoes": {
   "222": "Não entender o que falam",
   "223": "Síndrome do impostor",
   "224": "Ser julgado pelo sotaque",
   "225": "Largar o certo pelo duvidoso"
  }
 }
]') on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();

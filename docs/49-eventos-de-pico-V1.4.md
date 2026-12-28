# 49 · Eventos de pico (tela e base) V1.4

Pedido do Japa em 28/12. Tela exclusiva de análise dos eventos de pico, quebra dos eventos em todas as telas e ajustes em Funis e Desempenho. Este doc registra o que foi ou não implementado.

**V1.1 (28/12, tarde):**
- MQL na inscrição implementado.
- Aviso de MQL no Slack ajustado.
- Aba Pesquisa pronta.
- Desempenho em 2º no menu.

**V1.2 (28/12, 15h35):**
- Carga de MQL gravada: 299 negócios (82 do Grande Plano e 217 do Boom de Janeiro).
- MQL passa a contar só quem é MQL hoje.
- A carga conta o MQL na data da inscrição.

**V1.3 (28/12, 15h45):**
- Aba Canais e campanhas pronta (build 2026-12-28d).
- De-para de canal validado pelo Japa e guardado em `cic_config.evento_canais`.
- `evento_verba` passa a trazer o conjunto de anúncios (migration 0042).

**V1.4 (28/12, 16h15), pedidos do Japa:**
- Desempenho dava "statement timeout": a `vw_negocios` foi reescrita (migration 0044) e caiu de ~5,5 s para ~1,3 s na consulta mais pesada, com o mesmo resultado linha a linha.
- Metas: a coluna "taxa" virou "Conversão hoje (contra a conversão da meta)", com cabeçalho e explicação no botão i.
- Pesquisa: sem coluna de MQL. O MQL fica dentro da barra (parte escura, verde ou vermelha quando foge da média) e o detalhe aparece ao passar o mouse. Gráficos variados por pergunta (rosca, colunas e barras) em `cic_config.evento_pesquisa.grafico`, e colunas comparando quem respondeu e quem não respondeu.
- Canais: insights de verdade em cards (Destaque, Acelerar, Corrigir), bloco Tráfego e orgânico com CPL e custo por MQL só do tráfego e da verba dividida por todos, quantidade junto do % em todas as colunas, detalhe da UTM só ao clicar no canal, "Inscritos na semana" explicado e gráfico de custo por MQL por conjunto.
- Aba Comparar eventos pronta, com o parecer escrito do Boom de Janeiro (`cic_config.evento_parecer`, migration 0046).

## Decisões (Japa, 28/12)

1. **Cada evento vira um funil filho** de Eventos de pico, no banco. Aparece sozinho em todas as telas e filtros.
2. **Inscrito da meta = só até o último dia de captação.** Quem entra depois (replay) aparece à parte.
3. **Pesquisa, ao vivo, aplicação e sinal contam pelo campo "Sim" do Pipedrive.** As etapas não são fiéis e não entram na conta. A data é quando o campo virou Sim.
4. **Venda do evento = só a do negócio do evento** (sem "vendas influenciadas" de outros funis).
5. **Insights:** regras automáticas na tela e um parecer escrito pelo Claude para o pós-evento (dezembro já passou, então começa por ele).
6. **Canal:** tabela de-para de UTM para canal. Montar e validar com o Japa antes de ir para a tela.
7. **Metas:** iguais para os dois eventos, mudando só os inscritos.
8. **MQL do evento:** nasce das respostas do popup de inscrição e se ajusta depois com a pesquisa e a aplicação (seção "MQL dos eventos").
   - Vale a resposta mais recente, que pode subir ou descer entre LEAD e MQL. SQL e OPP nunca mudam.
   - Resposta diferente da anterior entra na nota do negócio.
9. **Aviso de MQL no Slack (funil Webinar):** só quando o MQL vem da pesquisa ou da aplicação. Inscrito que já nasce MQL e a carga não avisam.
10. **O Grande Plano tem 2 aulas:** separar quem viu só 1 dia, quem viu os 2 e qual dia.
11. **Comercial:** só números, sem meta para SQL, agendadas, realizadas e faturamento.
12. **Faixa etária e gênero:** continuam só na nota, sem gráfico.
13. **Carga dos inscritos atuais:** simular com gravar=false, mostrar a lista e só gravar com OK (feito em 28/12).
14. **Data do MQL da carga = data da inscrição, sem tabela nova.** Só vale uma lista provisória (feito com `cic_config.mql_em_ajuste`).
15. **MQL no CIC = quem é MQL hoje.** Quem foi rebaixado para LEAD deixa de contar.
16. **Boom de Janeiro: MQL para quem tem permissão de trabalho, mesmo sem inglês respondido.** O popup de dezembro não perguntava inglês. Os perdidos entram também.

## Metas

| Meta | Base | Boom de Janeiro | O Grande Plano |
|---|---|---|---|
| Inscritos | número | 400 | 600 |
| Pesquisa | 60% dos inscritos | 240 | 360 |
| Ao vivo | 50% dos inscritos | 200 | 300 |
| Aplicação | 20% de quem foi ao vivo | 40 | 60 |
| MQL | 60% dos inscritos | 240 | 360 |
| Vendas | 25% das aplicações | 10 | 15 |

O número de cada meta sai da cadeia a partir da meta de inscritos. As metas ficam na coluna `metas` da tabela `eventos` (editável por evento).

## Base no Supabase (implementado em 28/12)

Migrations `20261228_0038_eventos_de_pico.sql`, `20261228_0039_evento_leads.sql`, `20261228_0040_evento_pesquisa_config.sql` e `20261228_0041_mql_atual.sql`.

- **`eventos`**: um evento por linha. Leitura para o gestor e para o colaborador.
  - Campos: id, funil_id, nome, origem_marketing (a Origem Marketing do negócio), tipo, datas (dias do evento), inicio_captacao, fim_captacao, campanha_padroes (padrões LIKE sobre o nome normalizado da campanha da Meta), metas, ordem, ativo.
  - Boom de Janeiro: Origem "Boom de Janeiro 091226", evento 09/12, captação 25/11 a 09/12, campanhas `gd_wb_0912%`.
  - O Grande Plano: Origem "O Grande Plano 180127", aulas 18 e 19/01, captação 23/12 a 18/01, campanhas `%gp2027%`.
- **`funis.grupo`**: os eventos entram como funis filhos (`evt-boom-de-janeiro-091226`, `evt-o-grande-plano-180127`) com grupo `eventos-de-pico`. O funil antigo `eventos-de-pico` fica só para negócio do pipeline de eventos sem evento cadastrado (hoje 1 negócio criado à mão).
- **`vw_negocios`**:
  - negócio do pipeline de eventos vai para o funil do evento pela Origem Marketing;
  - **`mql_em` só existe se o negócio não está LEAD hoje** (0041);
  - quando o negócio está na lista `cic_config.mql_em_ajuste`, `mql_em` usa a data dessa lista.
- **`cic_config.mql_em_ajuste`** (provisório, sem tabela nova): { "negocio_id": data } dos 299 negócios da carga de 28/12, com a data de entrada de cada um. Nada novo entra aí, porque inscrição nova já nasce MQL na criação.
- **`funil_da_campanha(id, nome)`**: funil de uma campanha da Meta. Primeiro o mapa `funil_campanhas`, depois o padrão do evento. Campanha nova com "gp2027" no nome já cai no Grande Plano sem cadastro. Usada na `vw_kpi_dia`, na `vw_qualidade` e na `mkt_verba`.
- **`negocio_marcos`** (negocio_id, marco, em, fonte): pesquisa, ao_vivo, aplicacao, sinal.
  - Gatilho `negocio_marcos` em `pipedrive_negocios`: quando o campo vira Sim, grava a data da sincronização. Se o campo voltar para Não ou vazio, apaga o marco.
  - Campos e opções em `cic_config.marcos_evento` (template): Pesquisa Respondida = 64, Participou do Evento = 68, Aplicação Respondida = 66, Sinal pago = 271.
  - Carga de 28/12 para o que já era Sim: data da etapa correspondente (fonte `etapa`); sem etapa, dia do evento às 22h para ao vivo, aplicação e sinal, ou a entrada (fonte `estimado`).
- **`vw_kpi_dia`**: ganhou as colunas pesquisa, ao_vivo, aplicacao e sinal.
- **`evento_leads(evento)`** e **`evento_verba(evento)`**, só gestor:
  - evento_leads: os negócios do evento, com marcos, tempo na live, comercial, UTMs e respostas da pesquisa (ids);
  - evento_verba: verba por dia e campanha.
- **`cic_config.evento_pesquisa`**: as perguntas da aba Pesquisa (template). Cada uma tem:
  - texto curto de cada opção do Pipedrive;
  - `base`: inscrição e pesquisa, ou só pesquisa;
  - `grupos`: junta opções que dizem a mesma coisa em fontes diferentes;
  - `circular`: a aplicação também grava a resposta, então a coluna Aplicou é escondida.

Conferência de 28/12, depois da carga:

| Evento | Negócios | MQL | Outros números |
|---|---|---|---|
| Boom de Janeiro | 461 (408 na captação, 53 depois) | **321** (era 104) | 112 pesquisas, 133 ao vivo, 52 aplicações, 8 sinais, 7 vendas, US$ 14.172, US$ 1.097 de verba |
| O Grande Plano | 127 | **84** | — |

## Telas

Build 2026-12-28a: base, renomes e Visão geral. 2026-12-28b: menu. 2026-12-28c: Pesquisa. 2026-12-28d: Canais e campanhas. 2026-12-28e: ajustes do Japa e Comparar eventos.

- **Menu:** Início, Desempenho, Funis, Eventos de pico, Closers...
- **Funil → Funis.** **Marketing → Desempenho**, com ícone de gráfico.
- **Filtro Eventos de pico:** Somar no total, Tirar do total, **Só eventos de pico**. Com "Só", o filtro de funil lista só os eventos ("Todos os eventos").
- **KPIs de evento no Funis** (só aparecem com evento no filtro):
  - Pesquisa respondida, Participou ao vivo, Aplicação e Sinal pago, depois do Optin;
  - taxas: Pesquisa / Optin, Ao vivo / Optin, Aplicação / Ao vivo, Sinal pago / Aplicação.
- **Quebra por evento** em todas as telas (Início, Funis, Desempenho), porque o evento é um funil.
- **Tela "Eventos de pico"** (só gestor), com filtro por evento e abas:
  - **Visão geral (pronta):**
    - Captação e investimento: inscritos até o fim da captação contra a meta, depois da captação, ritmo (média dos últimos 7 dias completos), projeção até o fim da captação, quanto precisa por dia, investimento, CPL, custo por MQL e ROAS.
    - Gráfico de inscritos acumulados contra o ritmo da meta e a projeção.
    - Metas com número, barra, % e taxa real contra a taxa da meta.
    - Funil do evento: marketing (inscritos, pesquisa, ao vivo com mediana de minutos na live, aplicações, sinal pago) e comercial (MQL, SQL, agendadas, realizadas, vendas, faturamento, cash e ticket), com as taxas.
  - **Pesquisa (pronta):**
    - No topo: quantos responderam contra a meta, e quem respondeu contra quem não respondeu (MQL, foi ao vivo, aplicou, comprou).
    - Um bloco por pergunta (permissão, inglês, situação profissional, problema prioritário, maior bloqueio): distribuição das respostas e, para cada resposta, % MQL, % ao vivo, % aplicou e vendas.
    - Verde ou vermelho quando um grupo de 10 ou mais pessoas fica 50% acima ou abaixo da média da pergunta.
    - Destaque da resposta que mais aplicou.
    - Ao vivo, aplicação e vendas só aparecem depois do evento.
  - **Canais e campanhas (pronta):**
    - Topo: inscritos pagos e orgânicos, % MQL do tráfego contra o orgânico, custo por MQL do tráfego e quantos chegaram sem UTM.
    - Insights automáticos em duas cores: **Corrigir** (vermelho) e **Acelerar** (verde). Regras abaixo.
    - Por canal: leads (com % do total), MQL, pesquisa, ao vivo e aplicou (depois do evento), vendas, faturamento e, durante a captação, os últimos 7 dias contra os 7 anteriores. Abaixo de cada canal, até 6 linhas de detalhe.
    - Tráfego pago por campanha e por conjunto: verba, leads, CPL, MQL, custo por MQL, vendas e ROAS, com selo (verde até 80% do custo médio por MQL, vermelho a partir de 125% ou sem MQL).
    - Por anúncio (utm_content): leads, MQL, pesquisa, aplicou e vendas, sem verba, porque a Meta grava custo só por campanha e conjunto.
  - **Comparar eventos (pronta):**
    - Filtros: comparar com (outro evento) e alinhar por dia de captação ou por dias até o evento.
    - Cards de leitura: captação à frente ou atrás no mesmo ponto, qualidade (MQL), custo, pesquisa e projeção do final pelo formato da curva do outro evento.
    - Quatro curvas acumuladas (inscritos, MQL, investimento e pesquisas), com dica ao passar o mouse.
    - Tabela no mesmo ponto (evento atual, o outro no mesmo dia, diferença e onde o outro fechou a captação).
    - Funil completo dos dois até hoje e o parecer escrito de cada evento que tiver um.

### De-para de canal (cic_config.evento_canais)

Regras em ordem; vale a primeira que bater. Serve de template: outra operação troca só a config.

| Canal | Como reconhece |
|---|---|
| Meta Ads | lead de campanha com verba (tipo tráfego) ou utm_medium paid/cpc |
| WhatsApp comercial | utm_source whatsapp e utm_content começando com sdr_, ou utm_term comercial |
| WhatsApp grupo | utm_source whatsapp e utm_medium grupo |
| WhatsApp disparo | utm_source whatsapp e utm_medium lista-transmissao, disparo_api ou disparo |
| WhatsApp (outros) | qualquer outro utm_source whatsapp |
| E-mail | utm_source email, activecampaign ou monday (ou medium email) |
| Instagram orgânico | utm_source instagram ou ig |
| YouTube, Facebook orgânico, TikTok, LinkedIn, Parceria, Replay | pelo utm_source |
| Sem UTM | sem utm_source e sem utm_campaign |
| Outros | o resto |

Detalhe do canal: o utm_medium quando ele diz algo (bio, stories, direct) e senão o utm_content sem a data do fim (stories_2312 vira stories). No Meta Ads o detalhe fica nas tabelas de tráfego.

Casamento da verba: utm_campaign com a campanha da Meta pelo nome; se a Meta tiver prefixo novo (LMTGP2027_... na Meta, GP2027_... na UTM), casa pelo fim do nome. utm_term com o conjunto. Conjunto com o mesmo nome em duas campanhas soma numa linha.

### Regras dos insights

- **Corrigir rastreio:** 8% ou mais dos inscritos sem UTM.
- **Campanha ou conjunto sem MQL:** gastou US$ 50 (conjunto US$ 30) e trouxe 5 inscritos ou mais sem MQL.
- **Campanha ou conjunto caro:** 10 leads ou mais e custo por MQL 50% acima da média do tráfego.
- **Campanha barata (acelerar):** custo por MQL 30% abaixo da média; conjunto, 40% abaixo.
- **Canal orgânico promissor (acelerar):** 10 leads ou mais, MQL 30% acima da média e menos de 25% dos inscritos.
- **Canal com volume sem qualidade:** 15 leads ou mais e MQL 40% abaixo da média.
- **Canal desacelerando:** durante a captação, últimos 7 dias 40% abaixo dos 7 anteriores (com 10 ou mais no período anterior).
- **Anúncio:** 10 leads ou mais e nenhum MQL, ou MQL abaixo da metade do tráfego (corrigir); 15 leads ou mais e MQL 30% acima do tráfego (acelerar).
- **Depois do evento:** o canal que mais aplicou, para começar por ele no próximo.

## MQL dos eventos (implementado em 28/12)

Regra única: **MQL = tem permissão de trabalho e inglês intermediário ou mais**.
- Com permissão: 151, 152, 153, 154, 155, 178 e 235.
- Inglês intermediário ou mais: 136 a 141, 143, 144, 145, 147, 148 e 177.

Fluxos alterados e publicados (n8n):
- **[USA] Eventos Planilha · Captura** (1gosY41XA6tNtYmp): o inscrito nasce MQL ou LEAD pelo popup (permissão e nível de inglês). A nota diz "Qualificação na inscrição".
- **[USA] Eventos Pesquisa · Captura** (iyqEODpIAzndvMDO) e **[USA] Eventos Aplicação · Captura** (nKqaxUQCZdei7Akc): mandam `qualificacao_regra` para o Core no lugar de `qualificacao_minima`. O mesmo bloco `QREGRA` está nos três fluxos.
- **[USA] Core · Pessoa e Negócio** (XE5tqQRKCLxKytuv), nó Planejar, com o parâmetro opcional `qualificacao_regra` lido da Entrada. Sem o parâmetro, nada muda.
  - Para cada pergunta vale a resposta nova; sem resposta nova, fica a anterior.
  - LEAD e MQL podem trocar; SQL e OPP ficam.
  - Se a resposta muda o resultado de uma pergunta (com ou sem permissão; inglês abaixo ou acima de intermediário), a nota diz "Atenção: resposta diferente da anterior", com o antes e o agora. A troca também aparece: "Qualificação: MQL → LEAD".
  - Testado localmente: rebaixa, sobe, confirma, trava em SQL, cria MQL ou LEAD, e mantém o inglês anterior quando a pesquisa não traz inglês.
- **[USA] Pipedrive · Avisos no Slack** (0opSjm50XnQueavT), nó Classificar evento: no funil Webinar, o aviso de MQL só sai quando o negócio é MQL **e** Pesquisa Respondida ou Aplicação Respondida = Sim. Continua um aviso por negócio. Os outros funis não mudaram.

## Carga de MQL (gravada em 28/12, 15h26 a 15h33)

Fluxo **[USA] Util · MQL dos eventos (carga 28/12)** (UZ4VWbrmQ7sWOCMd, pasta cic-carreira-usa, só manual, de volta a gravar=false).
- Simulação: execução 238752. Gravação: execução 238791.
- Antes de mudar, confere cada negócio no Pipedrive: só mexe se ainda está LEAD, sem pesquisa e sem aplicação, e se atende a regra do evento.
- Resultado: **299 negócios para MQL, 299 notas, nenhum pulado**.
  - O Grande Plano: 82 abertos, com permissão e inglês intermediário ou mais.
  - Boom de Janeiro: 217 (148 abertos e 69 perdidos), com permissão e sem inglês respondido. A nota explica que o popup não perguntava inglês.
- Sem aviso no Slack (regra do Webinar).
- Datas: os 299 ids estão em `cic_config.mql_em_ajuste` com a data de entrada. Conferido: nenhum MQL desses aparece em 28/12 por causa da carga.

## Próximas etapas

1. Conferir a primeira inscrição nova que passar pelo fluxo novo (MQL ou LEAD certo, sem aviso no Slack).
2. **Presença por aula** do Grande Plano: os fluxos do Zoom gravam o dia de cada presença no Supabase. Precisa ficar pronto antes de 18/01.
3. Mapear no fluxo de aplicação o Typebot de aplicação do Grande Plano quando ele existir (hoje só o do Boom está no mapa `APLICACOES`).

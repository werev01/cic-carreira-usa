# 13 · Dashboard de funis (V1): Meta Ads + Pipedrive

Status: aprovado pelo Matheus em 27/11/2026, execução liberada com meta de subir a V1 em cerca de 2h. G5 aprovado em 27/11 às 16h24 (ver seção 2, itens 13 a 17, e seção 7).
Quem lê isto: o chat de implementação. Antes de começar, leia também 00-contexto-e-decisoes, 01-arquitetura, 03-convencoes e 11-eventos-de-pico.
Regra geral: o Matheus valida cada etapa. Nada que gere custo ou altere algo ativo acontece sem a confirmação dele (ver seção 4).

## 1. Objetivo
Um portal novo e independente (link próprio, domínio próprio, mesma identidade visual do CIC da Martha) que mostra, para cada funil e origem que recebe lead, a visão de dias, semanas e mês do funil de marketing até o comercial. Fontes da V1: Meta Ads (gasto e mídia) e Pipedrive (negócio). Nada além disso.

Modelo de referência: planilha "[INFUZION] Métricas Funil Pós Med Reg" (aba Set/25). A ordem das linhas e o jeito de ler (dias, semanas agrupadas, total do mês) ficam iguais. O que muda está na seção 2.

## 2. Decisões fechadas (27/11/2026)
1. Só base por evento. Cada número cai no dia em que o evento aconteceu. Não existe base por coorte na V1.
2. Moeda: tudo em USD (empresa americana). Em 27/11 os 61 negócios cadastrados em BRL foram trocados para USD no próprio Pipedrive, sem conversão (valor mantido). Daqui para frente, negócio em outra moeda continua sendo tratado como USD e entra no painel de qualidade.
3. Faturamento tem duas linhas: valor da venda (campo Valor) e Cash Collected, mais o % coletado (cash dividido por valor). Os dois contam no dia da venda.
4. Semana é a semana ISO do ano (segunda a domingo), rotulada "Sem 45", como no calendário. Com o painel começando em 20/11, novembro/2026 mostra as semanas 47 (só 20 a 22, parcial), 48 (23 a 29) e 49 (só o dia 30, parcial). Total do mês soma só os dias do mês exibidos.
5. Período: Meta Ads e Pipedrive só de 20/11/2026 em diante (decisão de 27/11, substitui o "01/11"). Motivo: o Pipedrive só tem negócios a partir de 19/11 à noite, e mídia sem CRM distorce CPL e CAC.
6. "Realizada" é marcada pelos closers (campo Reunião Realizada).
7. Todos os funis e origens entram. Origem sem verba entra sem verba e gera alerta para corrigir (caso da Isca Método CARL, seção 8).
8. Acesso: todos no mesmo nível por enquanto. Na hora de liberar acessos, perguntar ao Matheus quem recebe (nomes e e-mails).
9. Painel de qualidade dos dados entra na V1, já mostrando onde estão os gaps.
10. CAC e ROAS só consideram vendas de origem paga. Nunca dividir verba paga por venda orgânica.
11. Layout em 3 visões: Tráfego, Orgânico e Geral (como no Dashboard Geral da planilha).
12. Portal parte do repositório `cic-template`, sem gastar energia no que não for necessário para a V1.
13. Importados do Clint (68 negócios, origin "Marketplace", criados em 20/11 entre 17h08 e 17h28 de Brasília, IDs 11 a 79, exceto o 71): NÃO contam em Optin nem em MQL (a data de criação é a da importação). Entram normalmente em Call Agendada, Call Realizada, Venda e faturamento quando esses eventos acontecerem. A lista de IDs fica na tabela `pipedrive_importados` (não usar só o origin, porque o conector de IA também cria negócios como Marketplace).
14. Nomes sem padrão vieram da importação e foram corrigidos no Pipedrive em 27/11: "SE - Sessão Estratégica" virou "SE Sessão Estratégica" (18) e "Black" virou "Black 2026" (31). Workflow usado: `[USA] Util · Pipedrive ajuste origem e moeda (27/11)` (execução única, não rodar de novo). Backup dos valores antigos guardado pelo chat de implementação (vai para o repositório em /docs).
15. Isca Método CARL e Isca de Resume são funis diferentes e ficam separados.
16. Negócios de teste: excluídos por motivo de perda "[aut] Teste". Em 27/11 foram marcados assim também o 180 (LinkedIn | Testinho) e o 187 (Isca de Resume | John Doe).
17. Tabela de apelidos (`funil_apelidos`: valor bruto da Origem para funil) existe mesmo com os dados já corrigidos, para o template aguentar variações futuras sem mexer em código.

## 3. Fora da V1 (backlog ou standby)
- Base por coorte (descartada por agora).
- Metas por KPI, cores por meta e comparativo com período anterior (standby).
- Drill-down por criativo. A aba Campanhas só entra se sobrar tempo (seção 14).
- Desempenho por closer e por SDR.
- Conversão de moeda.

## 4. Como o chat de implementação deve trabalhar (validar com o Matheus)
Princípios do projeto continuam valendo: Pipedrive é a fonte da verdade de negócio, Supabase guarda dados e eventos, tudo reutilizável como template, sem gambiarra. Padrões em 03-convencoes.

Pare e peça confirmação antes de cada um destes pontos:
- G1: criar o projeto Supabase `cic-carreira-usa`. Mostrar plano e custo antes. Conferir se já existe projeto com esse nome.
- G2: criar o repositório novo, publicar e ligar domínio. DNS só com confirmação e depois de ler a nota do domínio da WeRev (domínio comprado no Registro.br, DNS gerenciado na TurboCloud). Se o domínio não estiver pronto, publicar primeiro no endereço padrão do GitHub Pages e ligar o domínio depois.
- G3: criar ou alterar webhooks no Pipedrive e ativar qualquer workflow no n8n. Todo workflow de carga nasce inativo e com `gravar=false`. Mostrar o resultado do teste, esperar o OK e só então gravar de verdade.
- G4: mapa campanha para funil (seção 8). Mostrar a proposta e esperar aprovação.
- G5: lista final de funis e regra de pago x orgânico (seções 7 e 8). Lista de funis aprovada em 27/11; regra de pago x orgânico ainda a validar com as combinações reais quando a Meta entrar.
- G6: conferência de números (seção 12). Sem passar por ela, a V1 não é considerada pronta.
- G7: criar usuários e enviar acessos.

Regras de execução:
- Nunca pedir nem escrever token, senha ou chave em chat ou documento. Citar só o nome da credencial. Nome da credencial da Meta: `[USA] Meta Ads`. Conferir com `list_credentials` o que já existe no n8n (Pipedrive, Webhook) antes de criar.
- n8n: pasta `cic-carreira-usa`, nomes `[USA] Fonte · Ação` (padrão real dos 26 workflows existentes; o `[CARREIRAUSA]` das versões anteriores deste doc não é usado), tags `carreirausa`, `tipo:...`, `fonte:...`, workflow de erros `[USA] Erros`, descrição preenchida. Erros avisam por e-mail para ferramentas@werev.com.br (é um grupo do Google, não uma conta de login).
- Supabase: um projeto por operação, tabelas em snake_case, brutos com prefixo da fonte (`pipedrive_*`, `meta_*`), todo schema por migration versionada, gravação por upsert com chave natural.
- Portal independente: Supabase próprio, domínio próprio e login próprio. Não colocar a Carreira USA na lista de clientes de login espelhado dos outros CICs (`app/config/clientes.js` do repositório da Martha), a menos que o Matheus peça.
- Identidade visual: pegar do CIC da Martha (repositório `werev01/cic-martha-guterres`, arquivos `docs/marca.md`, `app/assets/estilo.css` e `app/assets/marca/`). Resumo: Navy #1f2b38, Whiskey #844420 (só com função), Taupe #8e6e59, Grey #c6c6c6, Linen #e6dfdd, fundo claro derivado do Linen. Fontes Arsenal (títulos) e Inter Tight (texto), números em fonte tabular. Ícones Lucide de traço fino, sem emoji. Símbolo Ampulheta v2 em SVG no repositório. Para padrões de n8n e contrato de dados, ler `docs/padroes-n8n.md` e `docs/contrato-dados.md` do mesmo repositório.
- Ao final de cada etapa: dizer o que mudou, o que foi gravado e onde, e qual é o próximo passo.

## 5. Layout da grade (linhas, na ordem da planilha)
Colunas: um dia por coluna, semanas ISO agrupáveis (recolher e expandir os dias) e a coluna "Total do mês". Seletores: funil, visão (Tráfego, Orgânico, Geral) e mês.
Moeda no formato `US$ 1.234,56`. Divisão por zero mostra "-", nunca 0.

Mídia (vem da Meta, só na visão Tráfego e Geral):
- Verba = spend
- Impressões = impressions
- Cliques = inline_link_clicks (cliques no link)
- Page Views = landing_page_view

Funil (vem do Pipedrive, regra de data na seção 6):
- Optin, MQL, SQL, Call Agendada, Call Realizada, Vendas
- Faturamento (valor da venda), Cash Collected, % coletado

% de passagem:
- CTR = cliques / impressões
- Connect Rate = page views / cliques
- Conversão Pg = optin / page views
- MQL / Optin, SQL / Optin
- Agendamentos / MQL
- Show up = realizadas / agendadas
- Conversão de venda = vendas / realizadas
Na base por evento essas taxas podem passar de 100% em algum dia (a reunião do dia não é do lead do dia). É esperado, não é erro. Mostrar como está, com uma dica na tela explicando. Nos primeiros dias isso fica mais forte por causa dos importados do Clint (agendam e vendem sem ter optin no período).

Custos:
- CPC = verba / cliques
- CPL = verba / optin
- Custo por MQL, Custo por SQL, Custo Call Agendada, Custo Call Realizada
- CAC Ads = verba / vendas de origem paga
- Ticket médio = faturamento / vendas
- ROAS = faturamento de origem paga / verba
Na visão Geral, os custos usam verba dividida pelo total da linha (como na planilha), exceto CAC Ads e ROAS, que sempre usam só o pago (rotular isso na tela). Na visão Orgânico não há custo.

Semana e mês: somar os dias das linhas aditivas e recalcular as taxas e custos a partir das somas. Nunca somar taxas nem somar células de outras semanas.

## 6. Regra de data de cada KPI (base por evento)
Dia local = America/Sao_Paulo (fuso da conta do Pipedrive). Conferir o fuso da conta de anúncios da Meta; se for diferente, avisar o Matheus.
- Optin: negócio criado (add_time) nos funis incluídos, exceto importados do Clint (seção 2, item 13).
- MQL: dia em que o campo Qualificação passou a MQL (no Typebot nasce MQL, então coincide com o optin). Importados do Clint não contam.
- SQL: primeiro dia em que a Qualificação passou a SQL. Alternativa a validar: entrada na etapa 3 (Aguardando Agendar). Perguntar ao Matheus qual é a verdade antes de fixar.
- Call Agendada: dia do Data do Agendamento (campo), contando uma vez por negócio. Remarcar não conta de novo.
- Call Realizada: dia da Data da Reunião, em negócios com Reunião Realizada = Sim.
- Venda: dia em que o negócio foi ganho (won_time), status ganho.
- Faturamento e Cash Collected: no dia da venda, com os valores do negócio.
Contar negócios, não pessoas: cada aplicação abre um negócio novo.
Excluir negócios de teste (motivo de perda "[aut] Teste") e pipelines fora do escopo (ver seção 7).

Histórico das datas: o Pipedrive guarda só a última mudança de etapa. Por isso: (a) webhooks gravam cada mudança daqui para frente em `pipedrive_eventos`; (b) um workflow manual "Recuperar" reconstrói o período desde 20/11 a partir dos campos de data e do histórico de cada negócio (fluxo do negócio). Antes de gravar, comparar com o que já existe.

## 7. Funis e origens
Funil = valor do campo Origem Marketing. Levantamento completo de 27/11 (219 negócios, todos criados a partir de 19/11, já com os nomes padronizados):

| Funil | Negócios em 27/11 | Pipeline |
|---|---|---|
| SE Sessão Estratégica | 62 | 2 |
| Aplicação PASS (Bio) | 40 | 2 |
| Black 2026 | 32 | 2 |
| Isca Método CARL | 23 | 2 |
| Isca de Resume | 14 | 2 |
| Isca (Clint) | 10 | 2 |
| Social Selling | 1 | 2 |
| SDR | 1 | 2 |
| Ativação de Base | 1 | 2 |
| LinkedIn | 1 | 2 |
| Eventos de pico (Webinar Boom de Janeiro 091226) | 10 | 4 |
| Sem origem | 24 | 2 |

- Grupo de Vagas e Carreira USA Class ficam cadastrados na tabela `funis` (ativos, sem negócio ainda), porque os Typebots deles estão ligados.
- "Isca (Clint)": 10 importados com origem genérica "Isca". Pendente com o Matheus: qual isca é. Observação: 5 deles têm utm_content AD_SE0042 (anúncio de Sessão Estratégica). Enquanto não houver resposta, aparecem como funil próprio "Isca (Clint)".
- "Sem origem": 24 negócios (13 criados à mão, 9 importados, 2 via API). Aparecem como funil "Sem origem" e entram no painel de qualidade.
- Tabela `funis` com os campos `roda_trafego` e `ativo`.
- Pipeline 2 "[COMERCIAL] Aplicação" entra. Pipeline 4 "[COMERCIAL] Webinar" entra como um funil único "Eventos de pico" (detalhar por evento fica para depois). Pipeline 3 "Base - ML2" fica fora (sem negócios em 27/11).
- Etapas do pipeline 2: 6 Entrada, 13 Conexão, 7 Triagem, 8 Aguardando Agendar (SQL), 9 Reunião Agendada, 10 Reunião Realizada, 11 Negociação, 12 Contrato.

## 8. Pago x orgânico e ligação campanha com funil
- O Pipedrive guarda o nome da campanha em utm_campaign, o conjunto de anúncios costuma vir em utm_medium e a utm_source vem escrita de vários jeitos (ig, instagram, Instagram, fb, MetaAds). Por isso a regra de "pago" não olha o texto da source.
- Negócio é pago quando o utm_campaign bate (ignorando maiúsculas e espaços nas pontas) com o nome de uma campanha da Meta que tem verba. Caso contrário é orgânico. Propor a regra com a lista de combinações reais e validar com o Matheus (G5).
- Tabela `funil_campanhas`: liga campanha da Meta a funil. Proposta automática = funil mais frequente entre os negócios que chegaram com aquele utm_campaign. Mostrar a tabela inteira ao Matheus antes de usar (G4). Campanha com verba e sem funil aparece como "Sem funil" e gera alerta.
- Caso para confirmar: a campanha "GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE" aparece em negócios de Aplicação PASS (Bio), mas o nome sugere Sessão Estratégica.
- Isca Método CARL entra na lista de funis sem verba e com alerta ("sem verba e sem UTM: corrigir"). O alerta some quando houver campanha ligada.
- O vínculo é por nome. Renomear a campanha na Meta quebra o vínculo. Recomendação ao Matheus: o marketing passar a mandar também o ID da campanha na UTM.

## 9. Dados da Meta
- Conta de anúncios: o Matheus informa o ID e confirma moeda e fuso. Se a moeda não for USD, parar e perguntar.
- Chamada: insights da conta, nível conjunto de anúncios (traz campanha e conjunto na mesma linha, deixa o drill-down pronto), `time_increment=1`, de 20/11/2026 até hoje.
- Campos: spend, impressions, inline_link_clicks, actions (o tipo landing_page_view dentro de actions), campaign_id, campaign_name, adset_id, adset_name.
- Page Views e Connect Rate dependem de a Meta devolver landing_page_view (pixel nas páginas ou no Typebot). Se não devolver, deixar essas linhas como "sem dado" e avisar o Matheus. Não travar a entrega por isso.
- Rotina: a cada hora, relendo os últimos 7 dias (os números do dia podem mudar). Upsert por (dia, conjunto).
- Se o token da Meta atrasar, plano B: exportação do Gerenciador de Anúncios (dia, campanha, conjunto, valor usado, impressões, cliques no link, visualizações da página de destino) carregada uma vez no banco.

## 10. Dados do Pipedrive (de-para de campos)
Chaves dos campos de negócio (a chave é um hash e varia por conta):
- Qualificação `0107993c5eaafaeec61b239912e130dcee2cf27b` (60 LEAD, 61 MQL, 62 SQL, 63 OPP)
- Origem Marketing `f61b34e47cfb0db6659f441883467b25890ea5e1` (campo de texto livre)
- Reunião Agendada `6d6a1ce01f0310bebda76e25a1a698928db3be94` (70 Sim, 71 Não)
- Reunião Realizada `346e70f5f510bdc1c45a1a59bd03ab8d0743087b` (72 Sim, 73 Não, 74 Noshow, 75 Remarcada, 76 Cancelada)
- Data da Reunião `7ce1c8ac016423714c344565aa8e76066ce89d79`
- Data do Agendamento `3abe08d1c88955855295c68d00ba047ce9465605`
- Vendedor da Reunião `1d3fe1e2f5f94d9b88889ebd8d3ea353ee64db36`
- Pré Vendas da Reunião `b193b2e0868db63fdbb0c4207b29e9211d01faff`
- Cash Collected `22b2910b82aa5d850c71620d9a1e668ef2373257`
- utm_source `48ecb1a3288b5a344ba49c3f57e84f537ce16645`, utm_medium `ee08f9446f7851a08be5d7de3a17168f8af8b132`, utm_campaign `642370f15615b258508af78c5965afbce2178faa`, utm_content `e497c46e5a9b5091c7edde9c55cc1a4c2f57cc4f`, utm_term `d0cbdcc1baa6da4e0f50b75944934122957d8510`
Campos nativos usados: add_time, won_time, lost_time, status, value, currency, pipeline_id, stage_id, lost_reason, owner_id, origin.
Reconferir as chaves com a ferramenta de contexto da conta antes de usar. Manter o de-para no repositório.
Workflows ativos que já ouvem webhook de negócio (não duplicar, não quebrar): `[USA] Pipedrive · Avisos no Slack` e `[USA] Pipedrive · Limpeza de atividades`. Os dois só agem quando mudam Qualificação, status ou etapa.

## 11. Modelo de dados no Supabase (esboço)
- `meta_insights_diario` (dia, conta_id, campanha_id, campanha_nome, conjunto_id, conjunto_nome, moeda, verba, impressoes, cliques_link, page_views, atualizado_em). Chave: dia e conjunto.
- `pipedrive_negocios` (um registro por negócio com os campos da seção 10, mais o JSON bruto).
- `pipedrive_eventos` (chave_unica, negocio_id, tipo, valor_anterior, valor_novo, ocorrido_em, payload). Tipos: criado, qualificacao, etapa, agendada, realizada, ganho, perdido. Idempotente pela chave única.
- `pipedrive_importados` (negocio_id, origem_sistema = 'clint', importado_em). Usada para tirar os importados do Optin e do MQL.
- `funis`, `funil_apelidos` e `funil_campanhas` (seções 2, 7 e 8). `cic_config` (moeda, fuso, data inicial do painel = 2026-11-20, data inicial da Meta = 2026-11-20, e-mail de alertas).
- View `vw_kpi_dia` com as métricas aditivas por dia, funil e tipo (trafego ou organico). Semana e mês agregados a partir dela, taxas recalculadas.
- RLS: leitura só para usuário autenticado. Gravação só pelo n8n, com a chave de serviço guardada na credencial do n8n, nunca no front nem no repositório.

## 12. Conferência de números (G6)
Antes de dar como pronto, mostrar ao Matheus e conferir juntos, com 2 dias do período:
- Optin do dia no painel igual ao número de negócios criados no dia no Pipedrive (mesmo filtro de pipeline, sem importados e sem testes).
- Vendas e valor do dia iguais ao filtro de negócios ganhos no Pipedrive.
- Agendadas e realizadas do dia conferidas por amostra de 3 negócios.
- Verba do dia igual ao Gerenciador de Anúncios (diferença pequena é aceitável, explicar a causa).
- Soma dos dias de uma semana igual ao total da semana, e soma das semanas (parciais incluídas) igual ao total do mês.

## 13. Painel de qualidade e alertas
Aba "Qualidade dos dados" no portal e resumo diário por e-mail para ferramentas@werev.com.br (confirmar o canal com o Matheus). Verificações:
- Negócios sem Origem Marketing (24 em 219 em 27/11).
- Negócios em moeda diferente de USD (zerado em 27/11; alerta continua para novos casos).
- Negócios de tráfego com UTM que não bate com nenhuma campanha da Meta.
- Campanha com verba sem funil ligado.
- Funil que deveria ter verba e está sem (Isca Método CARL).
- Venda sem Valor, ganho sem Cash Collected (já existe caso: negócio 73, ganho com valor 0).
- Origens fora dos funis conhecidos e e-mails (ActiveCampaign, monday) entrando como Aplicação PASS (não são tráfego pago).
Cada alerta mostra a contagem e um link ou lista dos negócios para corrigir.

## 14. Portal
- Repositório novo `werev01/cic-carreira-usa` a partir de `werev01/cic-template` (privado: pedir acesso de escrita ao anexar). Estático, publicado no GitHub Pages, só chave pública do Supabase no front.
- Telas, em ordem de prioridade: Acesso (login), Visão geral (uma linha por funil com os KPIs do mês), Funil (a grade da seção 5), Qualidade dos dados, e por último Campanhas (lista de campanhas do funil com os mesmos KPIs, se sobrar tempo).
- Login por Supabase Auth, um nível de acesso para todos.

## 15. Passo a passo da Meta (enviar ao Matheus no minuto 0, porque é o que mais atrasa)
Confirmado na documentação da Meta: o token de usuário do sistema é o indicado para automação contínua, o app precisa estar no mesmo Business Manager do usuário do sistema, e para ler relatórios o app precisa de acesso padrão a Ads Management com a permissão ads_read. Os nomes de menu mudam de vez em quando: se não achar algo, mandar print.
1. Conferir quem é admin do Business Manager dono da conta de anúncios da Carreira USA. Se for da Thais, ela precisa te dar acesso de admin ou fazer os passos junto com você. Anotar o ID da conta (act_...), a moeda e o fuso (Gerenciador de Anúncios, configurações da conta).
2. Configurações da empresa, Usuários, Usuários do sistema, Adicionar. Nome "CIC Carreira USA", função Funcionário (se o Meta exigir, Admin).
3. Ter um app Meta do tipo Empresa, ligado a esse Business Manager e com o produto API de Marketing. Pode reaproveitar um app existente. Se não houver, criar em developers.facebook.com.
4. Configurações da empresa, Contas, Apps: dar ao usuário do sistema uma função no app (sem isso o Meta não deixa gerar o token).
5. Configurações da empresa, Contas, Contas de anúncios: selecionar a conta, Adicionar pessoas, escolher o usuário do sistema com a permissão de ver desempenho.
6. Usuários do sistema, selecionar o usuário, Gerar novo token: escolher o app, validade "Nunca" (ou 60 dias, se preferir renovar), marcar só `ads_read`, gerar.
7. Não colar o token no chat nem em documento. Cadastrar como credencial `[USA] Meta Ads` no n8n (você ou quem cuida da infra).
8. Teste: o chat de implementação roda uma consulta de 1 dia e confirma que voltam gasto, impressões, cliques no link e landing_page_view.
Aviso da Meta: ler contas de terceiros pode exigir revisão do app (dias). Se travar, usar o plano B da seção 9 e seguir.
Enviado ao Matheus em 27/11 às 16h11.

## 16. Plano de 2h com pontos de parada
Sugestão de ordem. A etapa da Meta corre em paralelo desde o início.
- 0:00 a 0:10: ler 00, 01, 03 e este doc. Levantar os valores distintos de Origem Marketing. Confirmar funis e pipelines (G5). Enviar o passo a passo da Meta ao Matheus. (Feito em 27/11.)
- 0:10 a 0:25: Supabase (G1) e migrations v0.
- 0:25 a 0:55: carga do Pipedrive desde 20/11 (teste com gravar=false, depois gravar) e webhooks (G3). Conferir um dia de optin e vendas.
- 0:55 a 1:20: portal (visual da Martha, login, grade e seletores) já com dados reais do Pipedrive.
- 1:20 a 1:40: Meta (token, workflow de insights, mapa campanha e funil em G4) entrando na grade.
- 1:40 a 2:00: conferência (G6), painel de qualidade e acessos (G7). Domínio só se der tempo (G2).
Se o tempo apertar, cortar nesta ordem: domínio próprio (usar o endereço padrão do GitHub Pages), aba Campanhas, e-mail de alertas (manter o painel), Visão geral. O que não se corta é a conferência de números.

## 16b. O que já existe (27/11, 17h45)
- Portal no ar: https://cic-carreirausa.werev.com.br (GitHub Pages do repositório público `werev01/cic-carreira-usa`, HTTPS). DNS: CNAME `cic-carreirausa` para `werev01.github.io` na zona werev.com.br (WHM da TurboCloud), criado pelo Matheus em 27/11 (G2).
- Supabase: projeto `cic-carreira-usa` (ref rbduqzutjhwysctlqwlp, sa-east-1, Micro), criado em 27/11 com OK do Matheus (G1). Migrations 0001 a 0006 no repositório (schema, dados iniciais, views, sql_na_criacao, vw_qualidade, acesso por lista). Cadastro público desligado e Site URL apontando para o portal.
- Acesso igual ao CIC da Martha: login sozinho não vê nada; o e-mail precisa estar ativo em `cic_acessos`. Liberado em 27/11: nirla@werev.com.br (Matheus). Para liberar alguém: inserir o e-mail em `cic_acessos` e convidar pelo Supabase Auth.
- Regra extra de SQL: `sql_na_criacao` marca quem já nasceu SQL (caso dos importados do Clint). Importado que nasceu SQL não conta SQL; só conta se mudar depois.
- n8n (todos na pasta cic-carreira-usa, credenciais `[USA] Pipedrive` e `[USA] Supabase service role`):
  - `[USA] Pipedrive · Negócio em tempo real`: ATIVO desde 27/11 (G3, decisões A1 B1 C1). O próprio nó registra o webhook de negócio no Pipedrive ao ativar e remove ao desativar. Busca o negócio e o histórico (`all_changes=1`) e grava; excluído no Pipedrive sai do banco.
  - `[USA] Pipedrive · Sincronizar Supabase`: ATIVO, de hora em hora, olha os negócios alterados nas últimas 3h (rede de segurança).
  - `[USA] Recuperar · Pipedrive para Supabase`: manual, gravar=false. Carga inicial gravada em 27/11 (219 negócios, 699 eventos).
- Conferência (G6, parcial): 23/11 painel 26 optins, 2 vendas, US$ 3.150; Pipedrive 26 criados, 2 ganhos (900 + 2.250). 25/11 painel 17 optins, 3 vendas, US$ 997; Pipedrive 17 criados, 3 ganhos (997 + dois com valor 0). Falta: amostra de agendadas e realizadas com o Matheus e a verba (quando a Meta entrar).
- Meta (30/11): app integrado e credencial `[USA] Meta Ads` (token só com ads_read, API v27.0, nível de acesso de desenvolvimento, suficiente para 1 leitura por hora). Conta act_370047989114292 "01 - CA CARREIRA USA", USD, fuso America/New_York. Pixel devolve landing_page_view (Page Views e Connect Rate funcionam).
  - `[USA] Meta · Insights diário`: ATIVO de hora em hora (G3), relê os últimos 7 dias por conjunto e dia, upsert em meta_insights_diario. Carga inicial de 20 a 30/11 gravada (US$ 949,83 até a manhã de 30/11).
  - G4 aprovado em 30/11 (opção 1A): SE Maq03 (Análise Gratuita) para SE Sessão Estratégica; GD_WB_0912 para Eventos de pico; GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE para Aplicação PASS (Bio), porque os leads caem no formulário do PASS; GNB_ISCA_LEADS_AUTO_Q_MIX_QUENTES para Isca de Resume. Eventos de pico e Isca de Resume passaram a roda_trafego=true. Isca Método CARL segue sem campanha (24 negócios sem UTM) e com alerta.
  - G5 aprovado em 30/11 (2A): pago = utm_campaign igual a uma campanha da Meta com verba; o resto é orgânico.
  - Fuso (3A): mídia fica no fuso da conta (NY, 2h atrás de Brasília); o Pipedrive segue Brasília. Aviso na tela do Funil. cic_config ganhou fuso_meta e meta_conta.
  - Falta da conferência (G6): verba de 2 dias igual ao Gerenciador de Anúncios (25/11 = US$ 93,58; 29/11 = US$ 142,77 pela API).

## 17. Pendências para validar depois
- Qual isca é a "Isca" dos 10 importados do Clint (hoje "Isca (Clint)").
- Marketing: o nome da campanha GD_SE_CAPTACAO_LEADS_IGFB_Q_NOVO_TYPE diz SE, mas o link leva ao PASS (ligada ao PASS em 30/11).
- Se a Isca Método CARL roda tráfego pago e qual campanha (hoje 24 negócios sem UTM).
- Definição final de SQL (Qualificação ou etapa 3).
- Pipeline Webinar: detalhar por evento (origem com nome e data DDMMAA) em fase posterior.
- Negócio excluído antes de 27/11 que ainda esteja no banco (só some via webhook daqui para frente).
- Acessos do time (G7): nomes e e-mails a liberar.

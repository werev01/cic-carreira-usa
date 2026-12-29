/*
 * CIC Carreira USA · Pilar Pessoas (telas do gestor): Daily, Weekly, 1:1, RCF e Visão do colaborador.
 * Desenho aprovado no protótipo v48 (doc 41). Só o gestor vê estas telas.
 *
 * Este arquivo só ACRESCENTA telas: não altera nenhuma tela, função ou tabela que já existia.
 * Os números vêm das mesmas funções do banco que alimentam as telas Closers e SDRs
 * (closer_dia, closer_periodo, sdr_dia, sdr_ligacoes_dia, vw_calls, call_detalhe), então batem com elas.
 * O resto é leitura direta (vw_negocios, vw_qualidade, pipedrive_eventos, vw_kpi_dia), liberada só para o gestor.
 *
 * Template: o que muda de uma operação para outra está em OPC, logo abaixo.
 */
(function () {
  'use strict';

  /* ---------- configuração da operação (template) ---------- */
  var OPC = {
    linkNegocio: 'https://carreirausa.pipedrive.com/deal/',
    // cadeira de cada SDR humano (opcao_id do campo Pré Vendas da Reunião): sdr ou social
    cadeiraSdr: { 120: 'social', 339: 'sdr' },
    // etapas do Pipedrive (pipelines 2 e 4)
    etapas: { realizada: [10, 24], negociacao: [11, 25], contrato: [12, 26], entrada: [6] },
    nomeEtapa: { 10: 'Reunião Realizada', 24: 'Reunião Realizada', 11: 'Negociação', 25: 'Negociação', 12: 'Contrato', 26: 'Contrato', 6: 'Entrada' },
    nomeEtapaSdr: { 7: 'Triagem', 8: 'Aguardando Agendar', 9: 'Reunião Agendada', 13: 'Em Contato', 21: 'Em Contato', 22: 'Aguardando Agendamento', 23: 'Reunião Agendada' },
    realizada: { sim: 72, nao: 73, noshow: 74, remarcada: 75, cancelada: 76 },
    checagemLembreteMin: 150,
    // nome de todas as etapas (funis 2 Aplicação, 4 Webinar e 6 Lançamento), para dizer em que etapa o lead foi perdido
    etapaNome: { 6: '0. Entrada', 13: '1. Conexão/Em Contato', 7: '2. Triagem/Qualificação', 8: '3. Aguardando Agendar', 9: '4. Reunião Agendada', 10: '5. Reunião Realizada', 11: '6. Negociação', 12: '7. Contrato',
      18: '0. Inscritos', 27: '1. Responderam Pesquisa', 19: '2. Participantes', 20: '3. Aplicaram', 33: '4. Sinal Pago', 34: '5. Entrada Wpp', 35: 'Triagem/Qualificação', 21: '6. Conexão/Em Contato', 22: '7. Aguardando Agendamento', 23: '8. Reunião Agendada', 24: '9. Reunião Realizada', 25: '10. Negociação', 26: '11. Contrato',
      36: '0. Inscritos', 37: '1. Responderam Pesquisa', 38: '2. Participantes', 40: '3. Aplicaram', 41: '4. Carrinho Abandonado', 42: '5. Compra Recusada', 43: '6. Compra Aprovada', 49: '7. Conexão/Em Contato', 44: '8. Aguardando Agendamento', 45: '9. Reunião Agendada', 46: '10. Reunião Realizada', 47: '11. Negociação', 48: '12. Contrato' },
    nomeFunil: { 2: 'Aplicação', 3: 'Base ML2', 4: 'Webinar', 5: 'CS', 6: 'Lançamento' },   // fluxo dos lembretes: checa a resposta 3 h antes da call, em rodadas de 30 min (horas_aviso_sem_confirmacao, janela_min)
    diasParado: 5,                   // dias úteis na etapa para contar como parado
    metaAgendamentosDiaTime: 20,     // meta do time (report do Slack, doc 36); SDR ainda sem meta individual
    metaReunioesDia: { util: 20, sabado: 8 },   // reuniões na agenda dos closers por dia (placar do Slack, doc 36); domingo e feriado sem meta
    // dias sem movimento por etapa (os mesmos do "apodrecimento" do Pipedrive): só entram etapas listadas; o momento exato vem do rotten_time
    diasEstagnado: { 7: 2, 8: 2, 9: 4, 10: 2, 11: 3, 12: 2, 13: 2, 21: 2, 22: 2, 23: 4, 24: 2, 25: 3, 26: 7 },
    iaPrefixo: '[IA SDR]', iaConfirmar: '[IA SDR] Confirmar papo',   // tarefas que a IA SDR cria para o SDR
    campoEtapaIA: '1c7d8a16f6267b7dee880d91cc7e36e3d2865f8f', etapaIASemResposta: ['350', '349'],   // "Perder: não respondeu" e "não conseguimos agendar"
    perdaCloser: '[closer]',         // prefixo do motivo de perda das perdas depois da call
    // atividades do Pipedrive (tabela pipedrive_atividades, sincronizada a cada 10 min)
    usuarioSdr: { 339: 29053334, 120: 29018607 },   // opcao_id do SDR -> usuário do Pipedrive (closers vêm da tabela closers)
    tiposReuniao: ['reuniao_realizada', 'meeting', '2_call', 'prazo', 'noshow'],   // não são follow-up
    tiposCall: ['reuniao_realizada', '2_call'],
    tipoPrimeiraCall: 'reuniao_realizada',   // meta de reuniões do dia: só a 1ª reunião   // dão o horário da call ("Reunião Agendada" é só o registro do momento do agendamento)
    rotAtividade: { task: 'Tarefa', investigacao_de_perfil: 'Investigação de perfil', call: 'Ligação', ligacao_wpp: 'Ligação WhatsApp', ligacao_atendida__qualific: 'Ligação atendida', deadline: 'WhatsApp', social_selling: 'Social Selling', email: 'E-mail', lunch: 'Follow-up', pagar: 'Pagar', justcall_sms: 'SMS' },
    minSessoesDia: 4                 // RCF do closer: mínimo de sessões estratégicas por dia
  };

  var TELAS_PP = {
    p_daily:  { rotulo: 'Daily',                desc: '', ic: 'alvo' },
    p_weekly: { rotulo: 'Weekly',               desc: '', ic: 'visao' },
    p_um:     { rotulo: '1:1',                  desc: '', ic: 'closers' },
    p_rcf:    { rotulo: 'RCF',                  desc: '', ic: 'info' },
    p_colab:  { rotulo: 'Visão do colaborador', desc: '', ic: 'closers', papeis: ['gestor', 'closer', 'sdr'], rotuloColab: 'Minha tela', descColab: '' }
  };

  /* ---------- formatos (iguais ao portal) ---------- */
  var nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }), nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }), nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function icone(nome) { var m = (window.CIC_ICONES || {})[nome] || ''; return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + m + '</svg>'; }
  function N(v) { return v == null || isNaN(v) ? 0 : Number(v); }
  function int(v) { return v == null || isNaN(v) ? '-' : nf0.format(v); }
  function usd0(v) { return v == null || isNaN(v) ? '-' : 'US$ ' + nf0.format(v); }
  function brl(v) { return v == null || isNaN(v) ? '-' : 'R$ ' + nf2.format(v); }
  function pct(v) { return v == null || isNaN(v) ? '-' : nf1.format(v * 100) + '%'; }
  function pct2(v) { return v == null ? '-' : nf2.format(v * 100) + '%'; }
  function nota1(v) { return v == null ? '-' : Number(v).toFixed(1).replace('.', ','); }
  function corNota(v) { return v == null ? '' : (v >= 7 ? 's-bom' : (v >= 5 ? 's-ok' : 's-ruim')); }
  function compacto(v, moeda, sim) { if (!moeda) return nf0.format(v); var t = Math.abs(v) >= 1000 ? (v / 1000 % 1 === 0 ? nf0.format(v / 1000) : nf1.format(v / 1000)) + ' mil' : nf0.format(v); return (sim ? 'US$ ' : '') + t; }
  function passoBonito(x) { if (!(x > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log(x) / Math.LN10)), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  function estado(ref, meta) { if (meta == null || ref == null || !meta) return ''; return ref >= meta ? 's-bom' : (ref >= meta * 0.8 ? 's-ok' : 's-ruim'); }
  function hvar(d, fmt, inverso) { if (d == null || isNaN(d)) return ''; if (Math.abs(d) < 1e-9) return '<span class="p-var igual">= 0</span>'; var bom = inverso ? d < 0 : d > 0; return '<span class="p-var ' + (bom ? 'up' : 'down') + '"><i>' + (d > 0 ? '▲' : '▼') + '</i>' + (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + '</span>'; }
  var RESULTADO_ROT = { pago_na_call: 'Pago na call', compromisso_verbal: 'Compromisso verbal', follow_up_marcado: 'Follow-up marcado', sem_proximo_passo: 'Sem próximo passo', recusou: 'Recusou' };
  var PERSONA_ROT = { conjuge_de_americano: 'Cônjuge de americano', conjuge_que_acompanhou: 'Cônjuge que acompanhou', estudante_opt: 'Estudante com OPT', estudante_cpt: 'Estudante com CPT', funcionario_corporativo: 'Funcionário corporativo', subemprego: 'Subemprego', jovem_ou_filho: 'Jovem ou filho', sem_status: 'Sem status', nao_se_encaixa: 'Não se encaixa' };
  var ITEM_ROT = { conexao: 'Conexão', situacao: 'Situação', problema: 'Problema', solucao: 'Solução', consequencia: 'Consequência', transicao: 'Transição', pitch: 'Pitch', comprometimento: 'Comprometimento', objecoes: 'Objeções', conducao: 'Condução', toda_a_call: 'toda a call' };
  function rot(mapa, v) { if (!v) return '-'; if (mapa[v]) return mapa[v]; var t = String(v).replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); }
  function mdLeve(t) { return String(t || '').split(/\n\s*\n/).map(function (par) { par = par.trim(); if (!par) return ''; var linhas = par.split('\n'); if (linhas.every(function (l) { return /^\s*[-*] /.test(l); })) return '<ul class="p-lista">' + linhas.map(function (l) { return '<li><span class="p-txt">' + negrito(l.replace(/^\s*[-*] /, '')) + '</span></li>'; }).join('') + '</ul>'; return '<p class="md-p">' + linhas.map(function (l) { return negrito(l.replace(/^#+\s*/, '')); }).join('<br>') + '</p>'; }).join(''); }
  function negrito(l) { return esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); }
  function lk(id, nome) { return id ? '<a class="lk" href="' + OPC.linkNegocio + encodeURIComponent(id) + '" target="_blank" rel="noopener" title="Abre o negócio no Pipedrive">' + esc(nome || ('#' + id)) + '</a>' : esc(nome || '-'); }

  /* ---------- datas (fuso da operação) ---------- */
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dataDe(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function soma(s, n) { var d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); }
  function ddmm(s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '-'; }
  function hojeOp() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: (D && D.cfg.fuso) || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch (e) { return iso(new Date()); } }
  function diaLocal(ts) { if (!ts) return null; try { return new Intl.DateTimeFormat('en-CA', { timeZone: D.cfg.fuso || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)); } catch (e) { return String(ts).slice(0, 10); } }
  function util(s) { var w = dataDe(s).getDay(); return w > 0 && w < 6 && D.naoUteis.indexOf(s) < 0; }
  function uteis(ini, fim) { var o = []; for (var s = ini; s <= fim; s = soma(s, 1)) if (util(s)) o.push(s); return o; }
  function utilAntes(s) { var x = soma(s, -1); for (var i = 0; i < 10 && !util(x); i++) x = soma(x, -1); return x; }
  function fimDoMes(s) { var d = dataDe(s.slice(0, 8) + '01'); d.setMonth(d.getMonth() + 1); d.setDate(0); return iso(d); }
  function semanaDe(s) { var off = (dataDe(s).getDay() + 6) % 7, ini = soma(s, -off); return [ini, soma(ini, 6)]; }
  function numSemana(s) { var d = dataDe(s); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); var j = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - j) / 864e5 - 3 + ((j.getDay() + 6) % 7)) / 7); }
  function mesRot(s) { var m = MESES[+s.slice(5, 7) - 1]; return m.charAt(0).toUpperCase() + m.slice(1) + ' de ' + s.slice(0, 4); }

  /* ---------- peças do portal ---------- */
  function kpi(rot, val, sub) { return '<div class="kpi"><div class="kpi-rotulo">' + rot + '</div><div class="kpi-valor">' + val + '</div>' + (sub ? '<div class="kpi-sub">' + sub + '</div>' : '') + '</div>'; }
  function banner(txt, ic, bom) { return '<div class="c-banner' + (bom ? ' bom' : '') + '"><span>' + icone(ic || 'alvo') + '</span><div>' + txt + '</div></div>'; }
  function secao(tit, sub, miolo) { return '<details class="bloco c-bloco p-sec" open><summary><header class="h-sec"><h2>' + tit + '</h2>' + (sub ? '<p>' + sub + '</p>' : '') + '</header><span class="p-seta">›</span></summary>' + miolo + '</details>'; }
  function subsecao(tit, miolo) { return '<details class="p-sub" open><summary><h3 class="c-sub">' + tit + '</h3><span class="p-seta">›</span></summary>' + miolo + '</details>'; }
  function botoes(lista, ativo, fn) { return '<div class="filtros per-filtro"><div class="per-botoes" role="group">' + lista.map(function (o) { return '<button type="button" class="per-btn' + (o[0] === ativo ? ' ativo' : '') + '" onclick="PP.' + fn + '(\'' + o[0] + '\')">' + o[1] + '</button>'; }).join('') + '</div></div>'; }
  function seletor(rot, opcoes, atual, fn) { return '<div class="filtros"><label class="seletor">' + rot + ' <select onchange="PP.' + fn + '(this.value)">' + opcoes.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(atual) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label></div>'; }
  function tabela(cls, cab, linhas) { return '<div class="tabela-rolagem"><table class="tabela ' + cls + '"><thead><tr>' + cab.map(function (c) { return '<th' + (c[1] ? ' class="' + c[1] + '"' : '') + '>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + linhas.join('') + '</tbody></table></div>'; }
  function C(l) { return l.map(function (x) { return typeof x === 'string' ? [x] : x; }); }
  function vazio(t, s) { return '<div class="painel-vazio"><h2>' + esc(t) + '</h2>' + (s ? '<p>' + esc(s) + '</p>' : '') + '</div>'; }
  function graf(tit, sit, miolo) { return '<div class="c-graf"><div class="c-graf-topo"><h4>' + tit + '</h4>' + (sit ? '<span class="c-graf-sit">' + sit + '</span>' : '') + '</div>' + miolo + '</div>'; }

  /* cartão de meta: mesma marcação e mesmas frases do metaHtml do portal */
  function metaHtml(m) {
    var feito = m.meta ? Math.min(100, Math.round(100 * (m.atual || 0) / m.meta)) : 0;
    var h = '<div class="c-meta ' + (m.estado || '') + '"><div class="c-meta-topo"><span class="c-meta-rot">' + esc(m.rot) + '</span><span class="c-meta-val">' + esc(m.atual == null ? '-' : m.fmt(m.atual)) + (m.meta == null ? '' : ' <small>de ' + esc(m.fmt(m.meta)) + '</small>') + '</span></div>';
    h += '<div class="regua-trilho"><div class="regua-feito" style="width:' + feito + '%"></div>' + (m.marco != null && m.meta ? '<div class="regua-marco" style="left:' + Math.round(m.marco * 100) + '%" title="Onde deveria estar hoje"></div>' : '') + '</div>';
    return h + '<ul class="c-linhas">' + m.linhas.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>';
  }
  /* metas do closer (faturamento, ticket, calls, conversão) com as contas de ritmo do portal */
  function metasCloser(r, du, dd, ant, antRot, encerrado) {
    var fim = encerrado == null ? dd >= du : encerrado, esp = du ? dd / du : 0, rest = du - dd, out = [];
    function cumul(k, rot, atual, meta, fmt, un, fmtP) {
      var proj = dd ? atual / dd * du : null, ref = fim ? atual : proj, l = [];
      if (meta == null) l.push('Sem meta definida para este período.');
      else if (atual >= meta) l.push('<b>Meta batida.</b>');
      else {
        if (fim) l.push('Fechou <b>' + fmt(meta - atual) + '</b> abaixo da meta (' + nf0.format(100 * atual / meta) + '% da meta)');
        else l.push('Faltam <b>' + fmt(meta - atual) + '</b>');
        if (!fim && proj != null) { l.push('No ritmo atual termina em <b>' + fmt(Math.round(proj)) + '</b> (' + nf0.format(100 * proj / meta) + '% da meta)'); if (rest > 0) l.push('Precisa de <b>' + fmtP((meta - atual) / rest) + '</b> ' + un + ' por dia útil daqui para frente'); }
      }
      if (ant && ant[k] != null) l.push(hvar(atual - ant[k], fmt) + ' ' + antRot);
      return { rot: rot, atual: atual, meta: meta, fmt: fmt, marco: fim ? null : esp, estado: estado(ref, meta), linhas: l };
    }
    out.push(cumul('calls', 'Calls realizadas', r.calls, r.mcalls, int, 'calls', function (v) { return String(Math.ceil(v)); }));
    var conv = r.calls ? r.vendas / r.calls : null, lc = [];
    if (conv == null) lc.push('Ainda sem call realizada no período.');
    else if (r.mconv == null) lc.push('Sem meta definida para este período.');
    else {
      var dif = (conv - r.mconv) * 100; lc.push(dif >= 0 ? 'Acima da meta em <b>' + nf1.format(dif) + ' p.p.</b>' : 'Abaixo da meta em <b>' + nf1.format(-dif) + ' p.p.</b>');
      var pv = Math.ceil(r.mconv * r.calls - 1e-9); if (r.vendas < pv) lc.push((fim ? 'Com as calls realizadas, faltaram <b>' : 'Com as calls já realizadas, faltam <b>') + (pv - r.vendas) + '</b> venda' + (pv - r.vendas > 1 ? 's' : '') + ' para chegar na meta');
    }
    if (conv != null && ant && ant.calls) lc.push(hvar((conv - ant.vendas / ant.calls) * 100, function (v) { return nf1.format(v) + ' p.p.'; }) + ' ' + antRot);
    out.push({ rot: 'Conversão (venda ÷ call realizada)', atual: conv, meta: r.mconv, fmt: pct, estado: estado(conv, r.mconv), linhas: lc });
    var tk = r.vendas ? r.fat / r.vendas : null, lt = [];
    if (tk == null) lt.push('Ainda sem venda no período.');
    else { if (r.mticket != null) lt.push(tk >= r.mticket ? 'Acima do mínimo em <b>' + usd0(tk - r.mticket) + '</b>' : 'Abaixo do mínimo em <b>' + usd0(r.mticket - tk) + '</b>'); else lt.push('Sem meta definida para este período.'); if (ant && ant.vendas) lt.push(hvar(tk - ant.fat / ant.vendas, usd0) + ' ' + antRot); }
    out.push({ rot: 'Ticket médio', atual: tk, meta: r.mticket, fmt: usd0, estado: estado(tk, r.mticket), linhas: lt });
    out.push(cumul('fat', 'Faturamento', r.fat, r.mfat, usd0, 'de faturamento', usd0));
    return [out[3], out[2], out[0], out[1]];
  }
  function resumoRitmo(ms, fim) {
    var com = ms.filter(function (m) { return m.meta != null; }); if (!com.length) return '';
    var atr = com.filter(function (m) { return m.estado === 's-ruim' || m.estado === 's-ok'; });
    if (!atr.length) return banner('<b>' + (fim ? 'Metas do período batidas.' : 'No ritmo para bater as metas do período.') + '</b>', 'alvo', true);
    return banner('<b>' + (fim ? 'Período encerrado com ' : 'Atenção: ') + atr.length + ' de ' + com.length + ' metas ' + (fim ? 'abaixo do esperado' : 'abaixo do ritmo') + '.</b> ' + atr.map(function (m) { return esc(m.rot.split(' (')[0]); }).join(', ') + '.', 'alvo');
  }
  /* gráfico de ritmo: cópia do graficoRitmo do portal, com "Ver em tabela" (real = acumulado, índice 0 = antes do 1º dia útil) */
  function graficoRitmo(titulo, real, dias, meta, moeda, tam) {
    var N2 = dias.length, k = real.length - 1, temMeta = meta != null && meta > 0;
    var proj = k > 0 && k < N2 ? real[k] / k * N2 : null, ideal = []; for (var i = 0; i <= N2; i++) ideal.push(temMeta ? meta * i / N2 : null);
    var W = (tam && tam.W) || 560, H = (tam && tam.H) || 250, ml = 44, mr = 96, mt = 16, mb = 30, pw = W - ml - mr, ph = H - mt - mb;
    var topo = Math.max(temMeta ? meta : 0, proj || 0, real[k] || 0, 1) * 1.04, passo = passoBonito(topo / 4); if (!moeda) passo = Math.max(1, Math.ceil(passo)); var ymax = passo * Math.ceil(topo / passo);
    var X = function (j) { return ml + pw * j / N2; }, Y = function (v) { return mt + ph * (1 - v / ymax); }, f = function (v) { return compacto(v, moeda); }, fs = function (v) { return compacto(v, moeda, moeda); };
    var g = '', t;
    for (t = 0; t <= ymax + 1e-9; t += passo) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" class="g-grade"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="g-eixo">' + f(t) + '</text>';
    var dm = function (j) { return ddmm(dias[j - 1]); };
    for (i = 1; i <= N2; i++) if (i === 1 || i === N2 || (i % 5 === 0 && N2 - i >= 2.5)) g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="g-eixo">' + dm(i) + '</text>';
    if (temMeta) g += '<polyline points="' + X(0) + ',' + Y(0) + ' ' + X(N2) + ',' + Y(meta).toFixed(1) + '" class="g-ideal"/>';
    if (proj != null) g += '<polyline points="' + X(k).toFixed(1) + ',' + Y(real[k]).toFixed(1) + ' ' + X(N2).toFixed(1) + ',' + Y(proj).toFixed(1) + '" class="g-proj"/>';
    g += '<polyline points="' + real.map(function (v, j) { return X(j).toFixed(1) + ',' + Y(v).toFixed(1); }).join(' ') + '" class="g-real"/>';
    var yM = temMeta ? Y(meta) : null, yP = proj != null ? Y(proj) : null; if (yP != null && yM != null && Math.abs(yP - yM) < 14) yP = yM + (yP >= yM ? 14 : -14);
    if (temMeta) g += '<text x="' + (W - mr + 6) + '" y="' + (yM + 4).toFixed(1) + '" class="g-rot">Meta ' + f(meta) + '</text>';
    if (proj != null) g += '<text x="' + (W - mr + 6) + '" y="' + (yP + 4).toFixed(1) + '" class="g-rot g-rot-proj">Ritmo ' + f(proj) + '</text>';
    if (k > 0 && k < N2) g += '<circle cx="' + X(k).toFixed(1) + '" cy="' + Y(real[k]).toFixed(1) + '" r="5" class="g-hoje"/>';
    var situ = '';
    if (temMeta) { var dif = real[k] - Math.round(ideal[k]); situ = k >= N2 ? (dif >= 0 ? 'Fechou <b>' + fs(dif) + '</b> acima da meta' : 'Fechou <b>' + fs(-dif) + '</b> abaixo da meta') : (dif >= 0 ? 'Adiantado em <b>' + fs(dif) + '</b> sobre o ideal de hoje' : 'Faltam <b>' + fs(-dif) + '</b> para o ideal de hoje'); }
    var fmV = function (v) { return moeda ? usd0(v) : int(v); }, tab = '<thead><tr><th>Dia útil</th><th>Real</th><th>Ideal</th><th>Diferença</th></tr></thead><tbody>';
    for (i = 1; i <= N2; i++) { var tr = i <= k, idl = temMeta ? Math.round(ideal[i]) : null, d = tr && idl != null ? real[i] - idl : null; tab += '<tr><th>' + dm(i) + '</th><td>' + (tr ? fmV(real[i]) : '') + '</td><td>' + (idl == null ? '-' : fmV(idl)) + '</td><td class="' + (d == null ? '' : (d >= 0 ? 'dif-pos' : 'dif-neg')) + '">' + (d == null ? '' : (d >= 0 ? '+' : '-') + fmV(Math.abs(d))) + '</td></tr>'; }
    return '<div class="c-graf"><div class="c-graf-topo"><h4>' + esc(titulo) + '</h4><span class="c-graf-sit">' + situ + '</span></div><div class="c-graf-leg"><span><i class="l-real"></i>Real</span>' + (temMeta ? '<span><i class="l-ideal"></i>Ideal (reta até a meta)</span>' : '') + (proj != null ? '<span><i class="l-proj"></i>Se mantiver o ritmo</span>' : '') + '</div><svg viewBox="0 0 ' + W + ' ' + H + '" role="img">' + g + '</svg><details class="c-graf-tab"><summary>Ver em tabela</summary><table class="tabela c-tabela c-tab-graf">' + tab + '</tbody></table></details></div>';
  }
  /* barras por semana (a última pode vir com projeção) */
  function semanasHtml(vals, rots, meta, moeda, proj) {
    var W = 560, H = 190, ml = 44, mr = 16, mt = 16, mb = 30, pw = W - ml - mr, ph = H - mt - mb, n = vals.length;
    var top = Math.max(meta || 0, proj || 0, Math.max.apply(null, vals.map(function (v) { return v || 0; }))) * 1.12 || 1, passo = passoBonito(top / 3); if (!moeda) passo = Math.max(1, Math.ceil(passo)); var ymax = passo * Math.ceil(top / passo);
    var Y = function (v) { return mt + ph * (1 - v / ymax); }, f = function (v) { return compacto(v, moeda); }, g = '', t, bw = pw / n * 0.56;
    for (t = 0; t <= ymax + 1e-9; t += passo) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" class="g-grade"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="g-eixo">' + f(t) + '</text>';
    vals.forEach(function (v, i) {
      var cx = ml + pw * (i + .5) / n, ult = i === n - 1 && proj != null && proj > v, fv = function (x) { return moeda ? compacto(x, true, true) : int(x); };
      g += '<text x="' + cx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="g-eixo">' + esc(rots[i]) + '</text>';
      if (v == null) { g += '<text x="' + cx.toFixed(1) + '" y="' + (Y(0) - 6) + '" text-anchor="middle" class="g-eixo">sem dado</text>'; return; }
      var cls = meta ? estado(i === n - 1 && proj != null ? proj : v, meta) : 's-neutro';
      if (ult) g += '<rect class="p-projbar" x="' + (cx - bw / 2).toFixed(1) + '" y="' + Y(proj).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(v) - Y(proj)).toFixed(1) + '" rx="3"/><text x="' + cx.toFixed(1) + '" y="' + (Y(proj) - 6).toFixed(1) + '" text-anchor="middle" class="g-eixo">ritmo ' + fv(Math.round(proj)) + '</text>';
      g += '<rect class="' + cls + '" x="' + (cx - bw / 2).toFixed(1) + '" y="' + Y(v).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, Y(0) - Y(v)).toFixed(1) + '" rx="3"/><text x="' + cx.toFixed(1) + '" y="' + (Y(v) - 6).toFixed(1) + '" text-anchor="middle" class="p-val">' + (ult ? '' : fv(v)) + '</text>' + (ult ? '<text x="' + cx.toFixed(1) + '" y="' + (Y(v) + 14).toFixed(1) + '" text-anchor="middle" class="p-val p-val-in">' + fv(v) + '</text>' : '');
    });
    if (meta) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(meta).toFixed(1) + '" y2="' + Y(meta).toFixed(1) + '" class="p-meta"/><text x="' + (W - mr) + '" y="' + (Y(meta) - 6).toFixed(1) + '" text-anchor="end" class="g-rot g-rot-proj">Meta ' + f(meta) + '</text>';
    return '<svg class="p-sem" viewBox="0 0 ' + W + ' ' + H + '" role="img">' + g + '</svg>';
  }
  /* linhas que abrem e fecham (tabela-camp do portal) */
  var campN = 0;
  function camp(cab, grupos, extra) {
    var h = '';
    grupos.forEach(function (g) {
      var id = 'ppc' + (++campN);
      h += (g.filhos.length ? '<tr class="camp" aria-expanded="false" onclick="PP.abreCamp(this,\'' + id + '\')">' : '<tr class="camp p-semfilho">') + '<td><span class="camp-nome"><span class="seta">' + (g.filhos.length ? '›' : '') + '</span><span>' + g.titulo + '</span></span></td>' + g.cels.map(function (c, i) { var k = cab[i + 1] && cab[i + 1][1]; return '<td' + (k ? ' class="' + k + '"' : '') + '>' + c + '</td>'; }).join('') + '</tr>';
      g.filhos.forEach(function (f) { h += '<tr class="lote ' + id + '" hidden>' + f.map(function (c, i) { var k = i && cab[i] && cab[i][1]; return '<td' + (k ? ' class="' + k + '"' : '') + '>' + c + '</td>'; }).join('') + '</tr>'; });
    });
    return '<div class="tabela-rolagem"><table class="tabela lista tabela-camp ' + (extra || '') + '"><thead><tr>' + cab.map(function (c) { return '<th' + (c[1] ? ' class="' + c[1] + '"' : '') + '>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + h + '</tbody></table></div>';
  }

  /* ======================================================================
     DADOS: carregados uma vez (e de novo depois de 5 minutos)
     ====================================================================== */
  var D = null, carregando = null, sb = null, ctx = null;
  // colaborador logado (closer ou SDR): a tela fica presa na própria pessoa e o que é do gestor fica só para leitura
  function colab() { return !!(ctx && ctx.papel && ctx.papel !== 'gestor'); }
  function minhaPessoa() { return ctx && ctx.eu ? String(ctx.eu.closer || ctx.eu.sdr || '') : ''; }
  function q(p) { return p.then(function (r) { if (r.error) throw r.error; return r.data || []; }); }
  function carregar(forcar) {
    if (D && !forcar && Date.now() - D.em < 5 * 60 * 1000) return Promise.resolve(D);
    if (carregando) return carregando;
    var hoje0 = hojeOp(), mesIni = hoje0.slice(0, 8) + '01', ini = soma(mesIni, -1).slice(0, 8) + '01', fim = fimDoMes(hoje0), ini5 = soma(semanaDe(hoje0)[0], -35);
    if (ini5 < ini) ini = ini5;
    carregando = Promise.all([
      q(sb.from('cic_config').select('chave,valor')),
      q(sb.from('closers').select('opcao_id,nome,ativo,entrou_em')),
      q(sb.from('sdrs').select('opcao_id,nome,ativo,entrou_em,tipo')),
      q(sb.from('faixas_comissao').select('degrau,ordem,faturamento_min,comissao_pct,libera_bonus').order('ordem')),
      q(sb.rpc('closer_dia', { p_ini: ini, p_fim: fim })),
      q(sb.rpc('sdr_dia')),
      q(sb.rpc('sdr_ligacoes_dia')).catch(function () { return []; }),
      q(sb.from('vw_negocios').select('id,titulo,pipeline_id,stage_id,status,valor,add_time,won_time,lost_time,lost_reason,reuniao_realizada,data_agendamento,data_reuniao,vendedor_reuniao,pre_vendas_reuniao,owner_id,rot:bruto->>rotten_time,upd:bruto->>update_time,etapa_ia:bruto->>' + OPC.campoEtapaIA).limit(20000)),
      q(sb.from('vw_qualidade').select('negocio_id,titulo,quando,detalhe').eq('alerta', 'reuniao_sem_marcacao').limit(2000)).catch(function () { return []; }),
      q(sb.from('vw_calls').select('*').gte('data_call', ini).order('data_call', { ascending: false }).limit(2000)).catch(function () { return []; }),
      Promise.all(periodosBase(hoje0).map(function (p) { return q(sb.rpc('closer_periodo', { p_ini: p[0], p_fim: p[1] })).then(function (rows) { return [p[0] + '|' + p[1], rows]; }); })),
      q(sb.from('vw_atividades').select('id,tipo,assunto,negocio_id,owner_id,closer_opcao,data,inicio_em,hora_brt,data_brt,feita,meet_url,lead,pessoa_id').or('feita.eq.false,data.gte.' + soma(hoje0, -3)).limit(10000)).catch(function () { return []; }),
      q(sb.from('pessoas_checklist').select('pessoa_opcao,item').eq('dia', hoje0)).catch(function () { return []; }),
      q(sb.from('pessoas_combinados').select('id,pessoa_opcao,texto,feito,feito_em,criado_em').is('excluido_em', null).order('criado_em')).catch(function () { return []; }),
      q(sb.rpc('agenda_reunioes', { p_ini: hoje0, p_fim: soma(hoje0, 10) })).catch(function () { return []; }),
      q(sb.from('perdas_analise').select('negocio_id,analisado_por,analisado_em').limit(20000)).catch(function () { return []; })
    ]).then(function (rr) {
      var d = { em: Date.now(), cfg: { fuso: 'America/Sao_Paulo' }, naoUteis: [], ini: ini, fim: fim };
      rr[0].forEach(function (c) { d.cfg[c.chave] = c.valor; });
      d.naoUteis = (Array.isArray(d.cfg.dias_nao_uteis) ? d.cfg.dias_nao_uteis : []).map(String);
      D = d;   // util() já pode ser usado daqui para baixo
      d.hoje = hojeOp();
      d.closers = rr[1].filter(function (c) { return c.ativo; }).map(function (c) { return { id: String(c.opcao_id), nome: c.nome, curto: c.nome.split(' ')[0] === 'Maria' ? c.nome : c.nome.split(' ')[0], entrou: c.entrou_em }; }).sort(function (a, b) { return a.nome < b.nome ? -1 : 1; });
      d.sdrs = rr[2].filter(function (s) { return s.ativo && s.tipo !== 'ia'; }).map(function (s) { return { id: String(s.opcao_id), nome: s.nome, curto: s.nome, entrou: s.entrou_em, cad: OPC.cadeiraSdr[s.opcao_id] || 'sdr' }; }).sort(function (a, b) { return a.nome < b.nome ? -1 : 1; });
      d.nomeSdr = {}; rr[2].forEach(function (s) { d.nomeSdr[String(s.opcao_id)] = s.nome; });
      d.iaIds = rr[2].filter(function (s) { return s.tipo === 'ia'; }).map(function (s) { return String(s.opcao_id); });
      d.faixas = rr[3];
      d.cd = {}; rr[4].forEach(function (r) { var k = String(r.opcao_id); (d.cd[k] = d.cd[k] || {})[r.dia] = { calls: N(r.calls), vendas: N(r.vendas), fat: N(r.faturamento), cash: N(r.cash) }; });
      d.sd = {}; rr[5].forEach(function (r) { var k = String(r.opcao_id); (d.sd[k] = d.sd[k] || {})[r.dia] = { ag: N(r.agendamentos), re: N(r.realizadas), ns: N(r.noshow), fu: N(r.a_realizar) }; });
      d.lig = {}; rr[6].forEach(function (r) { var k = String(r.opcao_id); (d.lig[k] = d.lig[k] || []).push(r); });
      d.neg = rr[7];
      d.qual = rr[8];
      d.kpi = null; d.perRows = rr[10];
      d.ativ = rr[11]; d.agendaNeg = {};
      d.ativ.forEach(function (a) { if (OPC.tiposCall.indexOf(a.tipo) < 0 || !a.negocio_id || (a.data_brt || a.data) !== hoje0) return; var x = d.agendaNeg[a.negocio_id]; if (!x || (a.inicio_em || '9') < (x.inicio_em || '9')) d.agendaNeg[a.negocio_id] = a; });
      d.check = {}; rr[12].forEach(function (c) { d.check[c.pessoa_opcao + '|' + c.item] = true; });
      d.comb = rr[13];
      d.agenda = {}; (rr[14] || []).forEach(function (x) { d.agenda[String(x.dia).slice(0, 10)] = N(x.reunioes); });
      d.analise = {}; (rr[15] || []).forEach(function (x) { d.analise[String(x.negocio_id)] = x; });
      // mesma régua de nota (rubrica_nota, migration 0028): V04 segue a régua da V03 e entra junto
      var regua = function (c) { return c.rubrica_nota || c.prompt_versao; };
      var versoes = rr[9].map(regua).filter(Boolean).sort().reverse();
      // a régua da rubrica que está rodando (regua_ativa, migration 0034): uma versão em teste
      // não pode aparecer para o closer antes de ser validada
      var naAtiva = rr[9].filter(function (c) { return c.regua_ativa; })[0];
      var alvo = naAtiva ? regua(naAtiva) : versoes[0];
      d.calls = rr[9].filter(function (c) { return !alvo || regua(c) === alvo; });
      d.ehCloser = {}; d.closers.forEach(function (c) { d.ehCloser[c.id] = c; });
      d.ehSdr = {}; d.sdrs.forEach(function (s) { d.ehSdr[s.id] = s; });
      // dias na etapa dos negócios abertos nas etapas finais
      var finais = OPC.etapas.realizada.concat(OPC.etapas.negociacao, OPC.etapas.contrato);
      d.abertosFinais = d.neg.filter(function (n) { return n.status === 'open' && finais.indexOf(n.stage_id) >= 0; });
      var ids = d.abertosFinais.map(function (n) { return n.id; });
      var notasP = d.calls.length ? q(sb.from('call_notas').select('analise_id,item,etapa,nota,peso,avaliado').in('analise_id', d.calls.map(function (c) { return c.id; })).limit(20000)) : Promise.resolve([]);
      var treinosP = d.calls.length ? q(sb.from('call_treinos').select('analise_id,prioridade,habilidade,etapa,aula').in('analise_id', d.calls.map(function (c) { return c.id; })).limit(20000)) : Promise.resolve([]);
      var evP = ids.length ? q(sb.from('pipedrive_eventos').select('negocio_id,valor_novo,ocorrido_em').eq('tipo', 'etapa').in('negocio_id', ids).limit(20000)) : Promise.resolve([]);
      return Promise.all([notasP, treinosP, evP]).then(function (r2) {
        d.notas = r2[0]; d.treinos = r2[1];
        var ult = {}; r2[2].forEach(function (e) { var k = e.negocio_id; if (String(e.valor_novo) !== String((d.abertosFinais.filter(function (n) { return n.id === k; })[0] || {}).stage_id)) return; if (!ult[k] || e.ocorrido_em > ult[k]) ult[k] = e.ocorrido_em; });
        d.abertosFinais.forEach(function (n) { var desde = diaLocal(ult[n.id] || n.add_time); n.dias_etapa = desde ? Math.max(0, uteis(soma(desde, 1), d.hoje).length) : null; });
        d.per = {}; d.perRows.forEach(function (x) { var m = {}; x[1].forEach(function (r) { if (r.opcao_id != null) m[String(r.opcao_id)] = r; }); d.per[x[0]] = m; });
        carregando = null;
        return d;
      });
    }).catch(function (e) { carregando = null; throw e; });
    return carregando;
  }
  // períodos que as telas usam: mês atual e anterior, semana atual e as 3 anteriores
  function periodosBase(hoje) {
    var m0 = hoje.slice(0, 8) + '01', m1 = soma(m0, -1).slice(0, 8) + '01', s = semanaDe(hoje), out = [[m0, fimDoMes(m0)], [m1, fimDoMes(m1)]];
    for (var i = 0; i < 3; i++) out.push([soma(s[0], -7 * i), soma(s[1], -7 * i)]);
    return out;
  }

  /* ---------- somas pela base (mesmas funções do portal) ---------- */
  function clPer(id, ini, fim) {
    var r = { calls: 0, vendas: 0, fat: 0, cash: 0 }, m = D.cd[id] || {};
    Object.keys(m).forEach(function (d) { if (d >= ini && d <= fim) { r.calls += m[d].calls; r.vendas += m[d].vendas; r.fat += m[d].fat; r.cash += m[d].cash; } });
    return r;
  }
  function timePer(ini, fim) { var t = { calls: 0, vendas: 0, fat: 0, cash: 0 }; D.closers.forEach(function (c) { var x = clPer(c.id, ini, fim); t.calls += x.calls; t.vendas += x.vendas; t.fat += x.fat; t.cash += x.cash; }); return t; }
  function sdPer(id, ini, fim) { var t = { ag: 0, re: 0, ns: 0, fu: 0 }, m = D.sd[id] || {}; Object.keys(m).forEach(function (d) { if (d >= ini && d <= fim) { t.ag += m[d].ag; t.re += m[d].re; t.ns += m[d].ns; t.fu += m[d].fu; } }); return t; }
  function sdTime(ini, fim) { var t = { ag: 0, re: 0, ns: 0, fu: 0 }; D.sdrs.forEach(function (s) { var x = sdPer(s.id, ini, fim); t.ag += x.ag; t.re += x.re; t.ns += x.ns; t.fu += x.fu; }); return t; }
  function acum(f, dias, campo) { var a = [0], x = 0; dias.forEach(function (d) { x += f(d, d)[campo]; a.push(x); }); return a; }
  function per(ini, fim) { return D.per[ini + '|' + fim] || null; }
  function linhaPer(id, ini, fim) { var p = per(ini, fim); return p ? p[id] || null : null; }
  // período escolhido: semana ou mês, atual ou passado
  function periodo(tipo, ini) {
    var fim = tipo === 'semana' ? soma(ini, 6) : fimDoMes(ini), du = uteis(ini, fim), dd = du.filter(function (d) { return d <= D.hoje; }).length, atual = D.hoje >= ini && D.hoje <= fim;
    var p = { tipo: tipo, ini: ini, fim: fim, ate: atual ? D.hoje : fim, du: du.length, dd: atual ? dd : du.length, atual: atual, dias: du };
    if (tipo === 'semana') { p.num = numSemana(ini); p.rot = 'Semana ' + p.num + ' · ' + ddmm(ini) + ' a ' + ddmm(fim) + (atual ? ' (atual)' : ''); p.cab = 'Semana ' + p.num + ' · ' + ddmm(ini) + ' a ' + ddmm(fim) + '/' + fim.slice(0, 4); }
    else { p.rot = mesRot(ini) + (atual ? ' (atual)' : ''); p.cab = mesRot(ini); }
    p.cab += atual ? ' · dia útil ' + p.dd + ' de ' + p.du + ' · ' + (p.du - p.dd) + (p.du - p.dd === 1 ? ' restante' : ' restantes') : ' · período encerrado';
    return p;
  }
  function anterior(p) {   // período anterior; se o atual está em andamento, o mesmo trecho
    var ini = p.tipo === 'semana' ? soma(p.ini, -7) : soma(p.ini, -1).slice(0, 8) + '01';
    var fim = p.tipo === 'semana' ? soma(ini, 6) : fimDoMes(ini);
    if (p.atual) { var corr = Math.round((dataDe(D.hoje) - dataDe(p.ini)) / 864e5); fim = soma(ini, corr); if (p.tipo === 'mes' && fim > fimDoMes(ini)) fim = fimDoMes(ini); }
    return [ini, fim];
  }
  function antDentro(aa) { var d0 = String(D.cfg.data_inicio || '2026-11-20'); return aa[0] >= d0; }
  function semanasOp() { var s = semanaDe(D.hoje)[0]; return [0, 1, 2].map(function (i) { var p = periodo('semana', soma(s, -7 * i)); return [p.ini, p.rot]; }); }
  function mesesOp() { var m0 = D.hoje.slice(0, 8) + '01', m1 = soma(m0, -1).slice(0, 8) + '01'; return [[m0, mesRot(m0) + ' (atual)'], [m1, mesRot(m1)]]; }
  function filtroVer(tipo, ini, fT, fQ, soMes) {
    var sem = tipo === 'semana', ops = sem ? semanasOp() : mesesOp();
    return '<div class="filtros"><label class="seletor">Ver ' + (soMes ? '' : '<select class="p-curto" onchange="PP.' + fT + '(this.value)"><option value="semana"' + (sem ? ' selected' : '') + '>Semana</option><option value="mes"' + (sem ? '' : ' selected') + '>Mês</option></select>') +
      '<select onchange="PP.' + fQ + '(this.value)">' + ops.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === ini ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></label></div>';
  }
  function iniPadrao(tipo) { return tipo === 'semana' ? semanaDe(D.hoje)[0] : D.hoje.slice(0, 8) + '01'; }
  // linha de metas no formato do metasCloser a partir da closer_periodo (meta proporcional aos dias úteis do período)
  function rDe(id, p) {
    var x = clPer(id, p.ini, p.ate), l = linhaPer(id, p.ini, p.fim) || {};
    return { calls: x.calls, vendas: x.vendas, fat: x.fat, mcalls: l.meta_calls == null ? null : N(l.meta_calls), mconv: l.meta_conversao == null ? null : N(l.meta_conversao), mticket: l.meta_ticket == null ? null : N(l.meta_ticket), mfat: l.meta_faturamento == null ? null : N(l.meta_faturamento) };
  }
  function rTime(p) {
    var t = timePer(p.ini, p.ate), m = { mcalls: null, mfat: null, mconv: null, mticket: null };
    D.closers.forEach(function (c) { var l = linhaPer(c.id, p.ini, p.fim); if (!l) return; if (l.meta_calls != null) m.mcalls = (m.mcalls || 0) + N(l.meta_calls); if (l.meta_faturamento != null) m.mfat = (m.mfat || 0) + N(l.meta_faturamento); if (l.meta_conversao != null) m.mconv = N(l.meta_conversao); if (l.meta_ticket != null) m.mticket = N(l.meta_ticket); });
    t.mcalls = m.mcalls; t.mfat = m.mfat; t.mconv = m.mconv; t.mticket = m.mticket; return t;
  }
  function metaSemanalCloser(id) { var m0 = D.hoje.slice(0, 8) + '01', l = linhaPer(id, m0, fimDoMes(m0)); if (!l) return { calls: null, fat: null }; var du = N(l.dias_uteis) || uteis(m0, fimDoMes(m0)).length; return { calls: l.meta_calls == null ? null : N(l.meta_calls) / du * 5, fat: l.meta_faturamento == null ? null : N(l.meta_faturamento) / du * 5 }; }

  /* ---------- pendências e pipeline (Pipedrive, pelo espelho do banco) ---------- */
  var PEND_CAT = { marcar: ['Reuniões passadas sem marcação de realizada', 's-ruim'], semcloser: ['Vendas sem closer válido', 's-ruim'], parado: ['Negócios parados depois da call', 's-ok'], noshow: ['No-show para reagendar', 's-ok'], entrada: ['Leads de dias anteriores ainda na Entrada', 's-ok'], fup: ['Follow-ups vencidos no Pipedrive', 's-ok'] };
  function pendencias() {
    if (D.pend) return D.pend;
    var out = [], negPor = {}; D.neg.forEach(function (n) { negPor[n.id] = n; });
    D.qual.forEach(function (a) { var n = negPor[a.negocio_id] || {}; out.push(['marcar', n.vendedor_reuniao || '', a.negocio_id, a.titulo || n.titulo, a.detalhe || ('reunião em ' + ddmm(n.data_reuniao))]); });
    var m0 = D.hoje.slice(0, 8) + '01';
    D.neg.forEach(function (n) {
      if (n.status === 'won') { var dw = diaLocal(n.won_time); if (dw >= m0 && dw <= D.hoje && !D.ehCloser[n.vendedor_reuniao]) out.push(['semcloser', '', n.id, n.titulo, n.vendedor_reuniao ? 'Vendedor da Reunião fora da lista de closers' : 'Vendedor da Reunião vazio']); }
      if (n.status === 'open' && n.reuniao_realizada === OPC.realizada.noshow && n.data_reuniao && n.data_reuniao >= soma(D.hoje, -7) && n.data_reuniao < D.hoje) out.push(['noshow', D.ehSdr[n.pre_vendas_reuniao] ? n.pre_vendas_reuniao : (n.vendedor_reuniao || ''), n.id, n.titulo, 'call de ' + ddmm(n.data_reuniao)]);
      // (29/12, Japa) todos os leads de dias anteriores ainda na Entrada, não só os do último dia útil
      if (n.status === 'open' && OPC.etapas.entrada.indexOf(n.stage_id) >= 0) { var da = diaLocal(n.add_time); if (da && da < D.hoje) out.push(['entrada', 'cad:sdr', n.id, n.titulo, 'entrou ' + ddmm(da)]); }
    });
    D.abertosFinais.forEach(function (n) { if (OPC.etapas.contrato.indexOf(n.stage_id) < 0 && n.dias_etapa != null && n.dias_etapa > OPC.diasParado) out.push(['parado', n.vendedor_reuniao || '', n.id, n.titulo, n.dias_etapa + ' dias úteis em ' + (OPC.nomeEtapa[n.stage_id] || 'etapa')]); });
    // atividades abertas com data passada (tudo que não é reunião), de closers e SDRs
    var sdrDoUsuario = {}; Object.keys(OPC.usuarioSdr).forEach(function (k) { sdrDoUsuario[OPC.usuarioSdr[k]] = k; });
    (D.ativ || []).forEach(function (a) {
      if (a.feita || OPC.tiposReuniao.indexOf(a.tipo) >= 0) return;
      var dia = a.data_brt || a.data, dono = a.closer_opcao != null ? String(a.closer_opcao) : sdrDoUsuario[a.owner_id];
      if (!dia || dia >= D.hoje || !dono || !(D.ehCloser[dono] || D.ehSdr[dono])) return;
      out.push(['fup', dono, a.negocio_id, a.lead || a.assunto, (OPC.rotAtividade[a.tipo] || rot({}, a.tipo)) + ' · venceu ' + ddmm(dia), a.assunto || '', a.id]);
    });
    D.pend = out; return out;
  }
  function donoDe(p) { if (p[1] === 'cad:sdr') return 'SDR'; return D.ehCloser[p[1]] ? D.ehCloser[p[1]].curto : (D.ehSdr[p[1]] ? D.ehSdr[p[1]].curto : (D.nomeSdr[p[1]] || '')); }
  function daPessoa(p, id) { if (p[1] === 'cad:sdr') return D.ehSdr[id] && D.ehSdr[id].cad === 'sdr'; return p[1] === id; }
  function pendGrupos(filtro, comQuem) {
    return ['marcar', 'semcloser', 'parado', 'fup', 'noshow', 'entrada'].map(function (cat) {
      var its = pendencias().filter(function (p) { return p[0] === cat && filtro(p); });
      if (!its.length) return null;
      var por = {}; its.forEach(function (p) { var k = donoDe(p) || 'Sem dono'; por[k] = (por[k] || 0) + 1; });
      var cels = ['<span class="c-badge ' + PEND_CAT[cat][1] + '">' + its.length + '</span>'];
      if (comQuem) cels.push(cat === 'semcloser' ? 'gestor' : Object.keys(por).map(function (k) { return esc(k) + ' ' + por[k]; }).join(' · '));
      return { titulo: PEND_CAT[cat][0], cels: cels, filhos: its.map(function (p) { var f = [lk(p[2], p[3]) + ' <small style="color:var(--texto-2)">' + (comQuem && donoDe(p) && cat !== 'semcloser' ? esc(donoDe(p)) + ' · ' : '') + esc(p[4]) + '</small>', '']; if (comQuem) f.push(''); return f; }) };
    }).filter(Boolean);
  }
  function agCall(n) { return (D.agendaNeg || {})[n.id] || null; }
  function horaCall(n) { var a = agCall(n); return a && a.hora_brt ? a.hora_brt : null; }
  function porHora(a, b) { var x = horaCall(a) || '99', y = horaCall(b) || '99'; return x < y ? -1 : (x > y ? 1 : 0); }
  function celHora(n) { var h = horaCall(n); return '<td class="n">' + (h ? '<b style="font-weight:500">' + h + '</b>' : '<span style="color:var(--texto-2)">-</span>') + '</td>'; }
  function celMeet(n) { var a = agCall(n); return '<td>' + (a && a.meet_url ? '<a class="lk" href="' + esc(a.meet_url) + '" target="_blank" rel="noopener" title="Abre a sala do Meet">Entrar</a>' : '<span style="color:var(--texto-2)">-</span>') + '</td>'; }
  function callsDoDia(dia, filtro) { return D.neg.filter(function (n) { return n.data_reuniao === dia && filtro(n); }); }
  /* ---------- SDR e Social Seller (Japa, 21/12): agenda do time, tarefas da IA, estagnados ---------- */
  function metaDoDia(d) { if (D.naoUteis.indexOf(d) >= 0) return 0; var w = dataDe(d).getDay(); return w === 0 ? 0 : (w === 6 ? OPC.metaReunioesDia.sabado : OPC.metaReunioesDia.util); }
  function proxDiaMeta(d) { var x = soma(d, 1); for (var i = 0; i < 10 && !metaDoDia(x); i++) x = soma(x, 1); return x; }
  // reuniões na agenda dos closers no dia (Japa, 21/12): só a 1ª reunião (atividade "Reunião Realizada", que os fluxos do
  // TidyCal e da IA SDR criam junto com o evento da agenda Google), feita ou não, uma por lead (o mesmo lead com negócios
  // duplicados conta uma vez). No-show conta: a reunião ocupou a agenda.
  function agendaDoDia(d) { if (D.agenda && D.agenda[d] != null) return D.agenda[d]; if (colab()) return 0; var s = {}; (D.ativ || []).forEach(function (a) { if (a.tipo === OPC.tipoPrimeiraCall && (a.data_brt || a.data) === d && (a.pessoa_id || a.negocio_id)) s[a.pessoa_id ? 'p' + a.pessoa_id : 'n' + a.negocio_id] = 1; }); return Object.keys(s).length; }
  function tarefasIA(id) {
    // (29/12, Japa) as concluídas hoje continuam na lista, com check e sem destaque (confFeita, espFeita)
    var u = OPC.usuarioSdr[id], conf = [], esp = [], confFeita = [], espFeita = [];
    (D.ativ || []).forEach(function (a) {
      if (a.owner_id !== u || String(a.assunto || '').indexOf(OPC.iaPrefixo) !== 0) return;
      var dia = a.data_brt || a.data, ehConf = String(a.assunto).indexOf(OPC.iaConfirmar) === 0;
      if (a.feita) { if (dia === D.hoje) (ehConf ? confFeita : espFeita).push(a); return; }
      if (ehConf) { if (dia === D.hoje) conf.push(a); return; }   // confirmação de outro dia fica em Atividades vencidas (pendencias, fup)
      esp.push(a);
    });
    return { conf: conf, esp: esp, confFeita: confFeita, espFeita: espFeita };
  }
  function utcDe(s) { if (!s) return null; var t = String(s).replace(' ', 'T'); return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : t + 'Z'); }
  function estagnados(id) {
    var u = OPC.usuarioSdr[id], agora = Date.now();
    return D.neg.filter(function (n) {
      // rotten_time do Pipedrive = momento em que o negócio apodrece (última atualização + dias da etapa); sem ele, conta pela config
      var lim = OPC.diasEstagnado[n.stage_id]; if (n.status !== 'open' || n.owner_id !== u || !lim) return false;
      var upd = utcDe(n.upd), rot = utcDe(n.rot) || (upd ? new Date(upd.getTime() + lim * 864e5) : null); if (!rot || !upd) return false;
      n.dias_parado = Math.floor((agora - upd) / 864e5); return agora > rot.getTime();
    }).sort(function (a, b) { return b.dias_parado - a.dias_parado; });
  }
  function pararamResponder(id) { var u = OPC.usuarioSdr[id]; return D.neg.filter(function (n) { return n.status === 'open' && n.owner_id === u && OPC.etapaIASemResposta.indexOf(String(n.etapa_ia)) >= 0; }); }
  function assuntoIA(a) { return String(a.assunto || '').replace(OPC.iaPrefixo, '').trim(); }
  // situação da reunião pelo campo "Reunião realizada" (Japa, 29/12). O status do negócio não entra: ele pode estar perdido com a reunião realizada.
  function sitCall(n) {
    var r = n.reuniao_realizada, R = OPC.realizada;
    if (r === R.sim) return '<span class="c-badge s-bom">realizada</span>';
    if (r === R.noshow) return '<span class="c-badge s-ruim">no-show</span>';
    if (r === R.remarcada) return '<span class="c-badge s-ok">remarcada</span>';
    if (r === R.cancelada) return '<span class="tag p-cancelada">cancelada</span>';
    return '<span class="tag">aguardando</span>';
  }

  /* ======================================================================
     DAILY
     ====================================================================== */
  function vDaily() {
    var h = '', pp = function (v) { return nf1.format(v) + ' p.p.'; }, ontem = utilAntes(D.hoje), ante = utilAntes(ontem);
    var gp = pendGrupos(function () { return true; }, true), tot = pendencias().length;
    h += secao('Precisa de ação hoje <span class="p-conta">' + tot + ' ' + (tot === 1 ? 'item' : 'itens') + '</span>', '', gp.length ? camp(C([['O quê'], ['Itens', 'n'], ['Quem']]), gp, 'p-fixa p-acao') : '<p class="p-par" style="margin:0">Nada pendente no Pipedrive agora.</p>');
    var m0 = D.hoje.slice(0, 8) + '01', mm = rTime(periodo('mes', m0)), duM = uteis(m0, fimDoMes(m0)).length;
    var mdF = mm.mfat != null ? mm.mfat / duM : null, mdC = mm.mcalls != null ? mm.mcalls / duM : null, mdS = OPC.metaAgendamentosDiaTime;
    var o = timePer(ontem, ontem), a = timePer(ante, ante), so = sdTime(ontem, ontem).ag, sa = sdTime(ante, ante).ag;
    var cvO = o.calls ? o.vendas / o.calls : null, cvA = a.calls ? a.vendas / a.calls : null;
    var deX = function (v, m, fmt) { return m ? ' <small>de ' + fmt(Math.round(m)) + ' (' + nf0.format(100 * v / m) + '%)</small>' : ''; };
    var kp = '<div class="kpis">' +
      kpi('Faturamento', usd0(o.fat) + deX(o.fat, mdF, int), hvar(o.fat - a.fat, usd0)) +
      kpi('Calls realizadas', int(o.calls) + deX(o.calls, mdC, int), hvar(o.calls - a.calls, int)) +
      kpi('Agendamentos', int(so) + deX(so, mdS, int), hvar(so - sa, int)) +
      kpi('Conversão', pct(cvO) + (cvO != null ? ' <small>(' + o.vendas + ' venda' + (o.vendas === 1 ? '' : 's') + ' em ' + o.calls + ')</small>' : ''), cvO != null && cvA != null ? hvar((cvO - cvA) * 100, pp) : '') + '</div>';
    var ps = periodo('semana', semanaDe(D.hoje)[0]);
    var lc = D.closers.map(function (c) {
      var x = clPer(c.id, ontem, ontem), y = clPer(c.id, ante, ante), w = clPer(c.id, ps.ini, ps.ate), l = linhaPer(c.id, ps.ini, ps.fim) || {}, mw = l.meta_calls == null ? null : N(l.meta_calls), md = mw != null ? mw / ps.du : null, pj = ps.dd ? Math.round(w.calls / ps.dd * ps.du) : null;
      return '<tr><th>' + esc(c.nome) + '</th><td>' + x.calls + (md ? ' <small>de ' + nf0.format(md) + '</small>' : '') + '</td><td>' + hvar(x.calls - y.calls, int) + '</td><td>' + w.calls + (md ? ' <small>de ' + nf0.format(md * ps.dd) + '</small>' : '') + '</td><td>' + (pj == null ? '-' : pj + (mw ? ' <small>de ' + nf0.format(mw) + '</small> <span class="c-badge ' + estado(pj, mw) + '">' + nf0.format(pj / mw * 100) + '%</span>' : '')) + '</td><td>' + x.vendas + '</td><td>' + usd0(x.fat) + '</td><td>' + (md ? '<span class="c-badge ' + estado(x.calls, md) + '">' + nf0.format(100 * x.calls / md) + '%</span>' : '-') + '</td></tr>';
    });
    var ls = D.sdrs.map(function (s) {
      var x = sdPer(s.id, ontem, ontem).ag, y = sdPer(s.id, ante, ante).ag, w = sdPer(s.id, ps.ini, ps.ate).ag, pj = ps.dd ? Math.round(w / ps.dd * ps.du) : null;
      return '<tr><th>' + esc(s.nome) + '</th><td>' + x + '</td><td>' + hvar(x - y, int) + '</td><td>' + w + '</td><td>' + (pj == null ? '-' : pj) + '</td></tr>';
    });
    var dO = dataDe(ontem);
    h += secao('Resultado de ontem', DIAS[dO.getDay()] + ', ' + ddmm(ontem), kp +
      subsecao('Closers', tabela('matriz c-tabela p-fixa', C(['Closer', 'Calls ontem', 'Dia anterior', 'Calls na semana', 'Semana no ritmo', 'Vendas ontem', 'Faturamento ontem', 'Meta do dia']), lc)) +
      subsecao('SDR e Social Seller', tabela('matriz c-tabela p-fixa', C(['Pessoa', 'Agendamentos ontem', 'Dia anterior', 'Agendamentos na semana', 'Semana no ritmo']), ls)));
    var enc = D.neg.filter(function (n) { return D.ehCloser[n.vendedor_reuniao] && ((n.status === 'won' && diaLocal(n.won_time) === ontem) || (n.status === 'lost' && diaLocal(n.lost_time) === ontem && String(n.lost_reason || '').indexOf(OPC.perdaCloser) === 0)); });
    h += secao('Negócios encerrados ontem', '', enc.length ? tabela('lista p-fixa', C(['Closer', 'Lead', 'Resultado', 'Valor ou motivo']), enc.map(function (n) {
      var v = n.status === 'won';
      return '<tr><td>' + esc(D.ehCloser[n.vendedor_reuniao].nome) + '</td><td>' + lk(n.id, n.titulo) + '</td><td><span class="c-badge ' + (v ? 's-bom' : 's-ruim') + '">' + (v ? 'Venda' : 'Perdido') + '</span></td><td>' + (v ? usd0(N(n.valor)) : esc(String(n.lost_reason).replace(OPC.perdaCloser, '').trim())) + '</td></tr>';
    })) : '<p class="p-par" style="margin:0">Nenhum negócio de closer encerrado ontem.</p>');
    var hj = callsDoDia(D.hoje, function (n) { return D.ehCloser[n.vendedor_reuniao]; }), feitas = hj.filter(function (n) { return n.reuniao_realizada === OPC.realizada.sim; }).length;
    var mdCt = mdC != null ? Math.round(mdC) : null;
    h += secao('Calls de hoje', hj.length + (hj.length === 1 ? ' call na agenda' : ' calls na agenda') + ' · ' + feitas + (feitas === 1 ? ' realizada' : ' realizadas') + (mdCt ? ' · meta do dia do time: ' + mdCt : ''), hj.length ? tabela('lista p-fixa', C([['Horário', 'n'], 'Closer', 'Lead', 'Situação', 'Agendado por']), hj.sort(function (x, y) { return porHora(x, y) || (D.ehCloser[x.vendedor_reuniao].nome < D.ehCloser[y.vendedor_reuniao].nome ? -1 : 1); }).map(function (n) {
      return '<tr>' + celHora(n) + '<td>' + esc(D.ehCloser[n.vendedor_reuniao].nome) + '</td><td>' + lk(n.id, n.titulo) + '</td><td>' + sitCall(n) + '</td><td>' + esc(D.nomeSdr[n.pre_vendas_reuniao] || '-') + '</td></tr>';
    })) : '<p class="p-par" style="margin:0">Nenhuma call marcada para hoje.</p>');
    return h;
  }

  /* ======================================================================
     WEEKLY
     ====================================================================== */
  var kpiCarregando = null;
  function carregarKpi() {
    if (D.kpi || kpiCarregando) return;
    kpiCarregando = q(sb.from('vw_kpi_dia').select('dia,agendadas,opp').gte('dia', D.ini).lte('dia', D.fim).limit(20000))
      .then(function (r) { D.kpi = r; kpiCarregando = null; desenhar(); }, function () { D.kpi = []; kpiCarregando = null; desenhar(); });
  }
  function vWeekly() {
    var tipo = ST.wtipo, p = periodo(tipo, ST.wini || iniPadrao(tipo));
    var h = '<div class="painel-cabeca">' + filtroVer(tipo, p.ini, 'setWT', 'setWQ') + '<p class="periodo">' + p.cab + '</p></div>';
    var T = rTime(p), aa = anterior(p), A = antDentro(aa) ? timePer(aa[0], aa[1]) : null;
    var ms = metasCloser(T, p.du, p.dd, A, tipo === 'semana' ? 'vs. semana anterior' : 'vs. mês anterior', !p.atual);
    h += resumoRitmo(ms, !p.atual) + '<div class="c-metas p-2">' + ms.map(metaHtml).join('') + '</div>';
    if (tipo === 'mes') return h + weeklyMes(p);
    if (!D.kpi) carregarKpi();
    var kp = function (i0, i1) { var r = { ag: 0, opp: 0 }; if (!D.kpi) return { ag: null, opp: null }; D.kpi.forEach(function (k) { if (k.dia >= i0 && k.dia <= i1) { r.ag += N(k.agendadas); r.opp += N(k.opp); } }); return r; };
    var ka = kp(p.ini, p.ate), kb = kp(aa[0], aa[1]);
    var A2 = A || timePer(aa[0], aa[1]), FU = [['Calls agendadas', ka.ag, kb.ag], ['Calls realizadas', T.calls, A2.calls], ['Oportunidades (OPP)', ka.opp, kb.opp], ['Vendas', T.vendas, A2.vendas]];
    var fl = FU.map(function (r, i) { var pa = i && FU[i - 1][1] && r[1] != null ? r[1] / FU[i - 1][1] : null, pb = i && FU[i - 1][2] && r[2] != null ? r[2] / FU[i - 1][2] : null; return '<tr><th>' + r[0] + '</th><td>' + int(r[1]) + '</td><td>' + int(r[2]) + '</td><td>' + (pa == null ? '-' : pct(pa) + (pb != null ? ' ' + hvar((pa - pb) * 100, function (v) { return nf1.format(v) + ' p.p.'; }) : '')) + '</td></tr>'; });
    var perd = {}, nperd = 0;
    D.neg.forEach(function (n) { var dl = n.status === 'lost' ? diaLocal(n.lost_time) : null; if (dl && dl >= p.ini && dl <= p.ate && String(n.lost_reason || '').indexOf(OPC.perdaCloser) === 0) { var k = String(n.lost_reason).replace(OPC.perdaCloser, '').trim(); perd[k] = (perd[k] || 0) + 1; nperd++; } });
    var MP = Object.keys(perd).map(function (k) { return [k, perd[k]]; }).sort(function (x, y) { return y[1] - x[1]; });
    if (MP.length > 4) { var resto = MP.slice(3).reduce(function (s, x) { return s + x[1]; }, 0); MP = MP.slice(0, 3).concat([['Outros', resto]]); }
    var cores = ['#1f2b38', '#8e6e59', '#c6c6c6', '#b9aea6'], Cc = 2 * Math.PI * 40, off = 0, sv = '';
    MP.forEach(function (m, i) { var dd = m[1] / nperd * Cc; sv += '<circle cx="60" cy="60" r="40" fill="none" stroke="' + cores[i] + '" stroke-width="16" stroke-dasharray="' + dd.toFixed(2) + ' ' + (Cc - dd).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 60 60)"/>'; off += dd; });
    var rosca = nperd ? '<div class="p-rosca"><svg viewBox="0 0 120 120">' + sv + '<text x="60" y="58" text-anchor="middle" style="font:500 20px \'Inter Tight\',sans-serif;fill:#1f2b38">' + nperd + '</text><text x="60" y="74" text-anchor="middle" style="font:400 10px \'Inter Tight\',sans-serif;fill:#5b6672">' + (nperd === 1 ? 'perdido' : 'perdidos') + '</text></svg><div class="p-rosca-leg">' +
      MP.map(function (m, i) { return '<div><i style="background:' + cores[i] + '"></i><span>' + esc(m[0]) + ' <small>(' + nf0.format(100 * m[1] / nperd) + '%)</small></span><b style="font-weight:500">' + m[1] + '</b></div>'; }).join('') + '</div></div>' : '<p class="p-par" style="margin:0">Nenhuma perda de closer no período.</p>';
    h += '<div class="c-graficos">' + graf('Funil da semana', 'anterior = semana ' + numSemana(aa[0]) + (p.atual ? ', mesmo trecho' : ''), tabela('matriz c-tabela', C(['Etapa', 'Semana', 'Anterior', 'Passagem']), fl)) + graf('Motivos de perda', 'perdas depois da call', rosca) + '</div>';
    var lc = D.closers.map(function (c) {
      var x = clPer(c.id, p.ini, p.ate), l = linhaPer(c.id, p.ini, p.fim) || {}, mc = l.meta_calls == null ? null : N(l.meta_calls), mf = l.meta_faturamento == null ? null : N(l.meta_faturamento), mcv = l.meta_conversao == null ? null : N(l.meta_conversao);
      var cv = x.calls ? x.vendas / x.calls : null, proj = p.atual && p.dd ? x.fat / p.dd * p.du : x.fat, pc = p.atual && p.dd ? Math.round(x.calls / p.dd * p.du) : null;
      return '<tr><th>' + esc(c.nome) + '</th><td>' + x.calls + (mc ? ' <small>de ' + nf0.format(mc) + '</small>' : '') + '</td>' + (p.atual ? '<td>' + (pc == null ? '-' : pc + (mc ? ' <small>de ' + nf0.format(mc) + '</small> <span class="c-badge ' + estado(pc, mc) + '">' + nf0.format(pc / mc * 100) + '%</span>' : '')) + '</td>' : '') + '<td>' + pct(cv) + (mcv ? ' <small>de ' + pct(mcv) + '</small>' : '') + '</td><td>' + x.vendas + '</td><td>' + usd0(x.fat) + '</td><td>' + (p.atual ? usd0(Math.round(proj)) + ' ' : '') + (mf ? '<span class="c-badge ' + estado(proj, mf) + '">' + nf0.format(100 * proj / mf) + '%</span>' : '') + '</td></tr>';
    });
    var ls = D.sdrs.map(function (s) {
      var t = sdPer(s.id, p.ini, p.ate), ja = t.ag - t.fu, pa = p.atual && p.dd ? Math.round(t.ag / p.dd * p.du) : null;
      return '<tr><th>' + esc(s.nome) + '</th><td>' + t.ag + '</td>' + (p.atual ? '<td>' + (pa == null ? '-' : pa) + '</td>' : '') + '<td>' + t.re + '</td><td>' + t.ns + '</td><td>' + t.fu + '</td><td>' + (ja ? pct(t.re / ja) : '-') + '</td></tr>';
    });
    h += secao('Desempenho do time na semana', '', subsecao('Closers', tabela('matriz c-tabela p-fixa', C(p.atual ? ['Closer', 'Calls realizadas', 'Calls no ritmo', 'Conversão', 'Vendas', 'Faturamento', 'Faturamento no ritmo'] : ['Closer', 'Calls realizadas', 'Conversão', 'Vendas', 'Faturamento', 'Meta atingida']), lc)) +
      subsecao('SDR e Social Seller', tabela('matriz c-tabela p-fixa', C(p.atual ? ['Pessoa', 'Agendamentos', 'Agendamentos no ritmo', 'Show', 'No-show', 'A acontecer', 'Show-up'] : ['Pessoa', 'Agendamentos', 'Show', 'No-show', 'A acontecer', 'Show-up']), ls)));
    return h;
  }
  function weeklyMes(p) {
    var T = rTime(p), dias = p.dias.filter(function (d) { return d <= p.ate; });
    var h = '<div class="c-graficos">' + graficoRitmo('Faturamento do time, acumulado (US$)', acum(timePer, dias, 'fat'), p.dias, T.mfat, true) + graficoRitmo('Calls do time (acumuladas)', acum(timePer, dias, 'calls'), p.dias, T.mcalls, false) + '</div>';
    if (!p.atual) return h;
    var grupos = [['Contrato', OPC.etapas.contrato], ['Negociação', OPC.etapas.negociacao], ['Reunião Realizada', OPC.etapas.realizada]].map(function (et) {
      var d = D.abertosFinais.filter(function (n) { return et[1].indexOf(n.stage_id) >= 0; }), val = d.reduce(function (a, n) { return a + N(n.valor); }, 0), par = d.filter(function (n) { return n.dias_etapa > OPC.diasParado; }).length, by = {};
      d.forEach(function (n) { var k = D.ehCloser[n.vendedor_reuniao] ? D.ehCloser[n.vendedor_reuniao].curto : 'Sem closer'; by[k] = (by[k] || 0) + 1; });
      var med = d.filter(function (n) { return n.dias_etapa != null; });
      return { titulo: '<b style="font-weight:500">' + et[0] + '</b>', cels: [String(d.length), usd0(val), med.length ? nf1.format(med.reduce(function (a, n) { return a + n.dias_etapa; }, 0) / med.length) : '-', par && et[0] !== 'Contrato' ? '<span class="c-badge s-ok">' + par + ' parado' + (par > 1 ? 's' : '') + '</span>' : '-', Object.keys(by).map(function (k) { return esc(k) + ' ' + by[k]; }).join(' · ')],
        filhos: d.slice().sort(function (a, b) { return N(b.dias_etapa) - N(a.dias_etapa); }).map(function (n) { return [lk(n.id, n.titulo), '', usd0(N(n.valor)), n.dias_etapa == null ? '-' : String(n.dias_etapa), n.dias_etapa > OPC.diasParado && et[0] !== 'Contrato' ? '<span class="c-badge s-ok">parado</span>' : '', D.ehCloser[n.vendedor_reuniao] ? esc(D.ehCloser[n.vendedor_reuniao].curto) : 'Sem closer']; }) };
    });
    var tot = D.abertosFinais.reduce(function (a, n) { return a + N(n.valor); }, 0);
    h += secao('Onde está o dinheiro', usd0(tot) + ' em ' + D.abertosFinais.length + ' negócios abertos nas três etapas finais', camp(C([['Etapa'], ['Negócios', 'n'], ['Valor'], ['Dias úteis na etapa (média)'], ['Parados'], ['Por closer']]), grupos, 'p-fixa'));
    return h;
  }

  /* ======================================================================
     1:1
     ====================================================================== */
  function pessoasOp() { return D.closers.map(function (c) { return [c.id, c.nome + ' (Closer)']; }).concat(D.sdrs.map(function (s) { return [s.id, s.nome + ' (' + (s.cad === 'social' ? 'Social Seller' : 'SDR') + ')']; })); }
  function pessoaPadrao() { var ops = pessoasOp(); if (!ST.pessoa || !ops.some(function (o) { return o[0] === ST.pessoa; })) ST.pessoa = ops.length ? ops[0][0] : null; return ST.pessoa; }
  function cabPessoa(id, extra) { var c = D.ehCloser[id], s = D.ehSdr[id]; return '<div class="p-pessoa p-pessoa-in"><b>' + esc(c ? c.nome : s.nome) + '</b><span>' + (c ? 'Closer' : (s.cad === 'social' ? 'Social Seller' : 'SDR (pré-vendas)')) + '</span>' + (extra ? '<p class="periodo">' + extra + '</p>' : '') + '</div>'; }
  function ultSemanas(n) { var s = semanaDe(D.hoje)[0], o = []; for (var i = n - 1; i >= 0; i--) { var ini = soma(s, -7 * i); o.push([ini, soma(ini, 6)]); } return o; }
  function barrasCloser(id, campo, titulo, metaSem) {
    var ws = ultSemanas(4), ps = periodo('semana', ws[3][0]), vals = ws.map(function (w) { return clPer(id, w[0], w[1] < D.hoje ? w[1] : D.hoje)[campo]; });
    var proj = ps.dd ? vals[3] / ps.dd * ps.du : null, rots = ws.map(function (w) { return 'S' + numSemana(w[0]); });
    var nok = metaSem ? vals.filter(function (v, i) { return (i === 3 && proj != null ? proj : v) >= metaSem; }).length : null;
    return graf(titulo, nok == null ? '' : '<b>' + nok + ' de 4</b> semanas na meta', semanasHtml(vals, rots, metaSem, campo === 'fat', proj));
  }
  function analiseCalls(id, ini, fim) {
    var cs = D.calls.filter(function (c) { return String(c.closer_opcao) === id && c.data_call >= ini && c.data_call <= fim; });
    if (!cs.length) return { cs: cs };
    var idsA = cs.map(function (c) { return c.id; }), por = {};
    D.notas.filter(function (x) { return idsA.indexOf(x.analise_id) >= 0 && x.avaliado !== false && x.nota != null; }).forEach(function (x) { var k = x.item + '|' + x.etapa; (por[k] = por[k] || { item: x.item, etapa: x.etapa, peso: x.peso, s: 0, n: 0 }); por[k].s += N(x.nota); por[k].n++; });
    var it = Object.keys(por).map(function (k) { var x = por[k]; return [rot(ITEM_ROT, x.item), rot(ITEM_ROT, x.etapa), x.peso, x.s / x.n]; }).sort(function (a, b) { return b[3] - a[3] || b[2] - a[2]; });
    var tr = {}; D.treinos.filter(function (x) { return idsA.indexOf(x.analise_id) >= 0; }).forEach(function (x) { var k = x.habilidade; (tr[k] = tr[k] || { h: x.habilidade, etapa: x.etapa, aula: x.aula, n: 0, pr: 99 }); tr[k].n++; tr[k].pr = Math.min(tr[k].pr, N(x.prioridade) || 99); });
    var treinos = Object.keys(tr).map(function (k) { return tr[k]; }).sort(function (a, b) { return b.n - a.n || a.pr - b.pr; });
    var ult = cs[0], tr1 = D.treinos.filter(function (x) { return x.analise_id === ult.id; }).sort(function (a, b) { return N(a.prioridade) - N(b.prioridade); })[0];
    var media = cs.filter(function (c) { return c.nota_final != null; }), med = media.length ? media.reduce(function (a, c) { return a + N(c.nota_final); }, 0) / media.length : null;
    return { cs: cs, it: it, treinos: treinos, med: med, graves: cs.reduce(function (a, c) { return a + N(c.pendencias_altas); }, 0), manter: ult.manter || (it.length ? 'Etapa com a nota mais alta: ' + it[0][0] + ' (' + nota1(it[0][3]) + ').' : null), ajustar: tr1 ? tr1.habilidade : null };
  }
  function linhaCall(c, comPend) {
    var pend = comPend ? '<td>' + (N(c.pendencias_altas) ? '<span class="c-badge s-ruim">' + c.pendencias_altas + ' grave' + (c.pendencias_altas > 1 ? 's' : '') + '</span>' : '<span style="color:var(--texto-2)">nenhuma grave</span>') + '</td>' : '';
    return '<tr class="call-linha"><td>' + ddmm(c.data_call) + '</td><td>' + lk(c.negocio_id, c.lead) + (c.persona ? '<small>' + esc(rot(PERSONA_ROT, c.persona)) + '</small>' : '') + '</td><td>' + (c.nota_final == null ? '-' : '<span class="c-badge ' + corNota(N(c.nota_final)) + '">' + nota1(N(c.nota_final)) + '</span>') + '</td><td>' + esc(rot(RESULTADO_ROT, c.resultado)) + '</td>' + pend + '<td class="n"><button type="button" class="btn-secundario p-auto" onclick="PP.abreCall(' + c.id + ',\'' + c.closer_opcao + '\')">Abrir</button></td></tr>';
  }
  function vUm() {
    var id = pessoaPadrao(); if (!id) return vazio('Nenhuma pessoa ativa', '');
    var m0 = D.hoje.slice(0, 8) + '01', p = periodo('mes', m0);
    var h = '<div class="painel-cabeca">' + seletor('Pessoa', pessoasOp(), id, 'setPessoa') + cabPessoa(id, p.cab) + '</div>';
    if (D.ehCloser[id]) {
      var r = rDe(id, p), aa = anterior(p), ms = metasCloser(r, p.du, p.dd, antDentro(aa) ? clPer(id, aa[0], aa[1]) : null, 'vs. mês anterior', !p.atual), ws = metaSemanalCloser(id);
      h += resumoRitmo(ms) + '<div class="c-metas p-2">' + ms.map(metaHtml).join('') + '</div>';
      h += '<div class="c-graficos">' + barrasCloser(id, 'fat', 'Faturamento nas últimas 4 semanas', ws.fat) + barrasCloser(id, 'calls', 'Calls realizadas nas últimas 4 semanas', ws.calls) + '</div>';
      var an = analiseCalls(id, m0, fimDoMes(m0)), mi;
      if (!an.cs.length) mi = '<p class="p-par" style="margin:0">Nenhuma call analisada neste mês.</p>';
      else {
        var cabIt = C([['Item'], ['Etapa'], ['Peso', 'n'], ['Nota média', 'n']]), linhaIt = function (x) { return '<tr><td>' + esc(x[0]) + '</td><td>' + esc(x[1]) + '</td><td class="n">' + int(x[2]) + '</td><td class="n"><span class="c-badge ' + corNota(x[3]) + '">' + nota1(x[3]) + '</span></td></tr>'; };
        mi = '<div class="kpis">' + kpi('Calls analisadas', int(an.cs.length) + ' <small>de ' + r.calls + '</small>', 'calls realizadas no mês') + kpi('Nota média', nota1(an.med) + ' <small>de 10</small>', 'pela rubrica de avaliação') + kpi('Pendências graves', int(an.graves), 'precisam de ação do gestor') + '</div>';
        if (an.it.length) mi += '<div class="c-graficos">' + graf('Pontos fortes', 'etapas com nota mais alta', tabela('lista', cabIt, an.it.slice(0, 3).map(linhaIt)) + (an.manter ? '<p class="nota"><b style="font-weight:500;color:var(--navy)">Manter:</b> ' + esc(an.manter) + '</p>' : '')) +
          graf('Pontos fracos', 'etapas com nota mais baixa', tabela('lista', cabIt, an.it.slice(-3).reverse().map(linhaIt)) + (an.ajustar ? '<p class="nota"><b style="font-weight:500;color:var(--navy)">Ajustar:</b> ' + esc(an.ajustar) + '</p>' : '')) + '</div>';
        if (an.treinos.length) mi += '<h3 class="c-sub">O que treinar</h3>' + tabela('lista', C([['#', 'n'], ['Habilidade', 'call-txt'], ['Etapa'], ['Aula'], ['Calls em que apareceu', 'n']]), an.treinos.slice(0, 5).map(function (x, i) { return '<tr><td class="n">' + (i + 1) + '</td><td class="call-txt"><b style="font-weight:500">' + esc(x.h) + '</b></td><td>' + esc(rot(ITEM_ROT, x.etapa)) + '</td><td>' + esc(x.aula || '-') + '</td><td class="n">' + x.n + '</td></tr>'; }));
        mi += '<h3 class="c-sub">Calls analisadas no mês</h3>' + tabela('lista p-fixa p-calls', C([['Data'], ['Lead'], ['Nota'], ['Resultado'], ['Pendências'], ['']]), an.cs.map(function (c) { return linhaCall(c, true); }));
      }
      return h + combinadosHtml(id) + secao('Análise das calls', '', mi);
    }
    var s = D.ehSdr[id], soc = s.cad === 'social', t = sdPer(id, p.ini, p.ate), ja = t.ag - t.fu, nomeAg = soc ? 'Oportunidades' : 'Agendamentos';
    h += '<div class="kpis">' + kpi(nomeAg + ' no mês', int(t.ag), 'sem meta individual definida') + kpi('Show', int(t.re) + (ja ? ' <small>de ' + ja + '</small>' : ''), 'das reuniões que já deviam ter acontecido') + kpi('No-show', int(t.ns), int(t.fu) + ' ainda a acontecer') + kpi('Show-up', ja ? pct(t.re / ja) : '-', 'show ÷ reuniões que já deviam ter acontecido') + '</div>';
    var lg = (D.lig[id] || []).filter(function (x) { return x.dia >= p.ini && x.dia <= p.ate; });
    if (lg.length) {
      var fe = 0, co = 0, ts = 0; lg.forEach(function (x) { fe += N(x.feitas); co += N(x.com_conversa); ts += N(x.conversa_total_s); });
      var tm = co ? Math.round(ts / co) : null;
      h += secao('Ligações pelo JustCall', '', '<div class="kpis">' + kpi('Ligações feitas', int(fe), int(Math.round(fe / Math.max(1, p.dd))) + ' por dia útil') + kpi('Com conversa', int(co) + ' <small>de ' + int(fe) + (fe ? ' (' + pct(co / fe) + ')' : '') + '</small>', 'atendidas com conversa') + kpi('Tempo médio de conversa', tm == null ? '-' : Math.floor(tm / 60) + 'min' + String(tm % 60).padStart(2, '0'), 'nas ligações com conversa') + kpi('Ligações por agendamento', t.ag ? nf1.format(fe / t.ag) : '-', int(fe) + ' ligações para ' + t.ag + ' agendamentos') + '</div>');
    }
    var ws4 = ultSemanas(4), ps4 = periodo('semana', ws4[3][0]), vals = ws4.map(function (w) { return s.entrou && w[1] < s.entrou ? null : sdPer(id, w[0], w[1] < D.hoje ? w[1] : D.hoje).ag; });
    h += '<div class="c-graficos">' + graf(nomeAg + ' nas últimas 4 semanas', '', semanasHtml(vals, ws4.map(function (w) { return 'S' + numSemana(w[0]); }), null, false, ps4.dd ? vals[3] / ps4.dd * ps4.du : null)) +
      graf(nomeAg + ' por semana', '', tabela('matriz c-tabela p-fixa', C(['Semana', nomeAg, 'Show', 'No-show', 'A acontecer']), ws4.map(function (w) { var x = sdPer(id, w[0], w[1]); return '<tr><th>S' + numSemana(w[0]) + '</th><td>' + x.ag + '</td><td>' + x.re + '</td><td>' + x.ns + '</td><td>' + x.fu + '</td></tr>'; }))) + '</div>';
    return h + combinadosHtml(id);
  }

  /* ======================================================================
     RCF (responsabilidades-chave da função)
     ====================================================================== */
  var CAD = {
 closer:{nome:'Closer comercial',ocup:['Guilherme Trinchão','Paloma Franca','Israel Araujo','Maria Carolina'],
  existe:'Converter oportunidades qualificadas em vendas, garantindo faturamento, ticket médio definido e clareza nas condições acordadas no fechamento.',
  cobrada:[
   ['Faturamento individual','Atingir a meta mensal de faturamento acordada para a sua posição, considerando senioridade e fase de rampagem.',['Meta de faturamento mensal']],
   ['Conversão','Transformar em venda as oportunidades qualificadas que chegam à agenda, mantendo a taxa mínima de conversão definida pela operação.',['Conversão de oportunidades qualificadas']],
   ['Ticket médio','Vender dentro do ticket médio definido pela estratégia comercial, sem condições que fujam do padrão.',['Ticket médio definido pela estratégia']],
   ['Expectativa alinhada','Alinhar com o cliente, antes de fechar, todos os pontos críticos da negociação, para que ele receba de fato o resultado prometido e a venda não gere cancelamento ou retrabalho.',[]]],
  indNota:'Indicadores de volume ou esforço não substituem esses critérios.',
  nao:['Prospecção e qualificação inicial de leads','Definir preços ou condições fora do padrão','Suporte ou pós-venda operacional','Ajustar o funil ou o processo comercial'],
  rotina:[
   ['Participar da daily do time','Diária',null],
   ['Preparar as calls do dia: agenda, lead, histórico e hipótese de dor','Diária',null],
   ['Conduzir as sessões estratégicas do dia (mínimo de 4)','Diária','Reunião Realizada marcada no Pipedrive'],
   ['Atualizar o CRM e fazer os follow-ups','Diária','Negócios e follow-ups concluídos no Pipedrive'],
   ['Buscar indicações nas calls e com alunos','Diária',null],
   ['Enviar o report do dia','Diária',null],
   ['Analisar calls e estudar com o líder, incluindo roleplay das objeções reais','Semanal',null],
   ['Revisar o pipeline e a taxa de passagem: forecast, deals travados e plano de destrave','Semanal',null],
   ['Fazer o 1:1 com o líder e planejar metas individuais e melhoria de performance','Mensal',null]],
  hard:[['CRM de vendas','Pipedrive'],['Vendas consultivas','SPIN, NEPQ, BANT'],['Negociação','Fechamento de high-ticket']],
  soft:[['Clareza','Comunicação clara, persuasiva e colaborativa'],['Equilíbrio','Inteligência emocional em negociações'],['Comprometimento','Senso de responsabilidade'],['Proatividade','Fazer o que precisa ser feito, sem esperar que peçam'],['Evolução','Mentalidade de melhoria contínua'],['Discernimento','Escuta ativa e pensamento estratégico'],['Resiliência','Lidar com pressão e metas'],['Consistência','Entregar resultado e seguir o processo de forma constante']]},
 sdr:{nome:'SDR (pré-vendas)',ocup:['Raul Modesto'],
  existe:'Contatar, qualificar e organizar oportunidades comerciais, entregando ao time de vendas leads com perfil adequado e contexto claro.',
  cobrada:[
   ['Agendamento','Agendar reuniões com oportunidades qualificadas, no volume esperado e com leads que de fato comparecem.',['Número de agendamentos','Show-up das reuniões agendadas']],
   ['Qualificação adequada','Avaliar cada lead pelos critérios de qualificação da operação, agendando só quem tem perfil e interesse reais.',['Taxa de passagem de leads para agendamento','Percentual de reuniões qualificadas (OPP)']],
   ['Passagem de bastão','Entregar ao closer cada oportunidade com contexto e histórico claros, para que a conversa continue de onde o SDR parou.',[]],
   ['Atualização do CRM','Manter o CRM atualizado com etapa, notas e próximos passos de cada lead, para que o time enxergue o funil real.',['Atividades concluídas no CRM']],
   ['Eficiência do funil','Responder rápido e trabalhar os leads sem avançar quem não tem potencial real, protegendo a agenda dos closers.',['Leads trabalhados','Velocidade de resposta ao lead (LRT)']]],
  indNota:'Indicadores de volume isolados não substituem critérios de qualidade.',
  nao:['Fechar vendas ou negociar condições','Definir preço, proposta ou condições comerciais','Suporte ou pós-venda','Alterar critérios de qualificação sem alinhamento'],
  rotina:[
   ['Participar da daily do time','Diária',null],
   ['Confirmar as calls do dia','Diária',null],
   ['Atender os leads novos e as conversas ativas (mensagens e ligações)','Diária',null],
   ['Fazer o LRT, o follow-up e a cadência','Diária','Atividades de follow-up concluídas no Pipedrive'],
   ['Reativar a base conforme a segmentação e programar as mensagens de nutrição','Diária',null],
   ['Manter o CRM em dia: zerar a etapa 0, conferir os leads do dia anterior (LRT e FHC) e registrar nota em cada lead agendado','Diária','Etapa Entrada zerada e nota nos agendados, vistas no Pipedrive'],
   ['Enviar o report no grupo','Diária',null],
   ['Estudar com o líder e fazer roleplay das objeções reais (inclui a aula quinzenal de sexta)','Semanal',null],
   ['Analisar as métricas da semana anterior','Semanal',null],
   ['Fazer o 1:1 com o líder, analisar as métricas do mês e planejar metas e melhoria de performance','Mensal',null]],
  hard:[['Experiência em pré-vendas','Desejável'],['CRM de vendas','Pipedrive'],['Metodologias de qualificação','SPIN, NEPQ, BANT, AIDA']],
  soft:[['Proatividade','Energia comercial e iniciativa'],['Clareza','Comunicação clara, com escuta ativa'],['Consistência','Organização e disciplina na rotina'],['Resiliência','Lidar com rejeição e com volume'],['Evolução','Vontade de aprender e evoluir para vendas']]},
 social:{nome:'Social Seller',ocup:['Juliana Caramel'],
  existe:'Iniciar e conduzir conversas comerciais em redes sociais, identificando interesse e momento do lead e encaminhando oportunidades qualificadas ao time de vendas.',
  cobrada:[
   ['Geração de oportunidades','Gerar oportunidades comerciais a partir das redes sociais, transformando engajamento em conversas com intenção de compra.',['Oportunidades geradas']],
   ['Condução estruturada das conversas','Conduzir cada conversa com método, respondendo rápido e descobrindo dor, momento e urgência do lead antes de avançar.',['SLA de resposta em DM','Conversão de DM em avanço (agendamento ou WhatsApp)']],
   ['Qualificação adequada','Avançar apenas leads dentro dos critérios de qualificação da operação, evitando encaminhar curiosos ao time de vendas.',['Taxa de qualificação']],
   ['Encaminhamento correto','Levar o lead à etapa certa (sessão estratégica ou WhatsApp), com informação clara para quem assume.',[]],
   ['Organização e registro','Registrar no CRM cada interação e o status do lead, para que qualquer pessoa do time possa retomar a conversa.',[]]],
  indNota:'Indicadores de volume isolados não substituem a avaliação da qualidade das oportunidades.',
  nao:['Prospecção fora das redes sociais','Conduzir negociações comerciais','Definir preço, proposta ou condições comerciais','Suporte ou pós-venda'],
  rotina:[
   ['Participar da daily do time','Diária',null],
   ['Monitorar e responder as DMs em tempo real','Diária',null],
   ['Iniciar conversas com leads engajados: stories, comentários, curtidas e salvamentos','Diária',null],
   ['Identificar a intenção de compra e conduzir para sessão estratégica ou WhatsApp','Diária',null],
   ['Registrar interações e status do lead no CRM','Diária','Negócios atualizados no Pipedrive'],
   ['Enviar o report no grupo','Diária',null],
   ['Alinhar com marketing (conteúdos que mais convertem) e com vendas (qualidade dos leads)','Semanal',null],
   ['Analisar conversas e participar de treinamentos de copy, persuasão e negociação curta','Semanal',null],
   ['Fazer o 1:1 com o líder e planejar metas e melhoria de performance','Mensal',null],
   ['Revisar motivos de perda e ajustar scripts, follow-ups, CTA, ofertas e criativos','Mensal',null]],
  hard:[['Atendimento por mensagem','WhatsApp e telefone'],['Escrita persuasiva','Comunicação objetiva'],['Abordagem consultiva em texto','SPIN, NEPQ, BANT, AIDA'],['CRM de vendas','Pipedrive']],
  soft:[['Proatividade','Energia comercial e iniciativa'],['Clareza','Boa comunicação e escuta ativa'],['Consistência','Organização e disciplina na rotina'],['Resiliência','Lidar com pressão e metas'],['Evolução','Vontade de aprender e evoluir para vendas'],['Responsabilidade','Comprometimento com o resultado']]}
};
  function vRCF(cadFixa, idFixo) {
    var cad = cadFixa || ST.cad, c = CAD[cad], h = '';
    if (!cadFixa) {
      var ocup = cad === 'closer' ? D.closers : D.sdrs.filter(function (s) { return s.cad === cad; });
      h += '<div class="painel-cabeca">' + botoes([['closer', 'Closer'], ['sdr', 'SDR'], ['social', 'Social Seller']], cad, 'setCad') + '</div>';
      h += '<div class="p-ocup"><span class="periodo">' + esc(c.nome) + ' · ocupantes</span>' + (ocup.length ? ocup.map(function (o) { return '<a href="#" onclick="PP.abrir1a1(\'' + o.id + '\');return false" title="Abre o 1:1">' + esc(o.nome) + '</a>'; }).join('') : '<span>ninguém ativo</span>') + '</div>';
    }
    h += secao('Para que essa cadeira existe', '', '<p class="p-par" style="margin:0">' + esc(c.existe) + '</p>');
    h += secao('Pelo que essa cadeira é cobrada', '', tabela('lista', C([['Responsabilidade'], ['O que significa', 'call-txt'], ['Como é medida', 'call-txt']]), c.cobrada.map(function (x) {
      return '<tr><td><b style="font-weight:500">' + esc(x[0]) + '</b></td><td class="call-txt">' + esc(x[1]) + '</td><td class="call-txt">' + (x[2].length ? esc(x[2].join('; ')) : '<span style="color:var(--texto-2)">Avaliada na conversa do 1:1</span>') + '</td></tr>';
    })) + (c.indNota ? '<p class="nota">' + esc(c.indNota) + '</p>' : ''));
    h += secao('O que não é responsabilidade dessa cadeira', '', '<ul class="p-lista">' + c.nao.map(function (x) { return '<li><span class="p-txt">' + esc(x) + '</span></li>'; }).join('') + '</ul>');
    h += secao('Atividades e rotinas esperadas', '', '<div class="p-cols p-cols-3">' + [['Diária', 'Todo dia'], ['Semanal', 'Toda semana'], ['Mensal', 'Todo mês']].map(function (f) {
      return '<div><h3 class="sub-h">' + f[1] + '</h3><ul class="p-lista">' + c.rotina.filter(function (x) { return x[1] === f[0]; }).map(function (x) { return '<li><span class="p-txt">' + esc(x[0]) + '</span></li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>');
    h += secao('Competências', '', '<div class="p-cols p-cols-2">' + [['Técnicas', c.hard], ['Comportamentais', c.soft]].map(function (g) {
      return '<div><h3 class="sub-h">' + g[0] + '</h3><ul class="p-lista p-comp">' + g[1].map(function (x) { return '<li><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ul></div>';
    }).join('') + '</div>');
    return h;
  }

  /* ======================================================================
     VISÃO DO COLABORADOR (o que cada pessoa veria; por enquanto só o gestor)
     ====================================================================== */
  function fazerHtml(id) {
    var g = [], cl = D.ehCloser[id], minhas = function (cat) { return pendencias().filter(function (p) { return p[0] === cat && daPessoa(p, id); }); };
    var item = function (rot, frase, sev, its, num) { var n = num != null ? num : (its && its.length); g.push({ titulo: '<span class="p-faz"><b>' + rot + '</b>' + frase + '</span>', cels: [n ? '<span class="c-badge ' + sev + '">' + n + '</span>' : (num === 0 ? '<span class="c-badge s-bom">✓</span>' : '')], filhos: (its || []).map(function (p) { var h = lk(p[0], p[1]) + ' <small style="color:var(--texto-2)">' + esc(p[2]) + '</small>'; return [p[3] ? '<span class="p-resolvido"><span class="p-resolvido-ck">✓</span>' + h + '</span>' : h, '']; }) }); };
    var pe = function (l) { return l.map(function (p) { return [p[2], p[3], p[4]]; }); }, pl = function (n, s, p2) { return n === 1 ? s : p2; };
    if (cl) {
      var ct = D.abertosFinais.filter(function (n) { return n.vendedor_reuniao === id && OPC.etapas.contrato.indexOf(n.stage_id) >= 0; });
      if (ct.length) item('Dinheiro perto de fechar', ct.length + pl(ct.length, ' negócio', ' negócios') + ' em Contrato, somando ' + usd0(ct.reduce(function (a, n) { return a + N(n.valor); }, 0)) + '.', 's-bom', ct.map(function (n) { return [n.id, n.titulo, 'Contrato há ' + (n.dias_etapa == null ? '-' : n.dias_etapa) + ' dias úteis · ' + usd0(N(n.valor))]; }));
      var mc = minhas('marcar'); if (mc.length) item('Marcar como realizada', mc.length + pl(mc.length, ' reunião', ' reuniões') + ' sem marcação. Sem isso, não conta na sua meta.', 's-ruim', pe(mc));
      var pa = minhas('parado'); if (pa.length) item('Negócios parados', pa.length + pl(pa.length, ' negócio', ' negócios') + ' há mais de ' + OPC.diasParado + ' dias úteis na mesma etapa depois da call.', 's-ok', pe(pa));
      var fu = minhas('fup'); if (fu.length) item('Follow-ups vencidos', fu.length + pl(fu.length, ' atividade', ' atividades') + ' com data passada e ainda não ' + pl(fu.length, 'concluída', 'concluídas') + ' no Pipedrive.', 's-ok', pe(fu));
      var ns = minhas('noshow'); if (ns.length) item('Reagendar no-show', ns.length + pl(ns.length, ' lead não apareceu', ' leads não apareceram') + ' na última semana.', 's-ok', pe(ns));
      // (21/12) o item "Comissão" saiu daqui: o Meu dia fica só com tarefas do dia; a comissão virou alavanca em Minha comissão
    } else {
      // SDR e Social Seller (Japa, 21/12): meta de reuniões do time, tarefas da IA, sem retorno, vencidas e estagnados
      var mh = metaDoDia(D.hoje), agH = agendaDoDia(D.hoje), fh = Math.max(0, mh - agH);
      if (mh) item('Agendar para fechar hoje', fh ? 'A agenda dos closers tem ' + agH + pl(agH, ' reunião', ' reuniões') + ' hoje. ' + pl(fh, 'Falta ', 'Faltam ') + fh + ' para as ' + mh + ' do dia (meta do time).' : 'Meta do dia batida: ' + agH + ' reuniões na agenda dos closers hoje (meta ' + mh + ').', fh ? 's-ruim' : 's-bom', null, fh);
      var dA = proxDiaMeta(D.hoje), mA = metaDoDia(dA), agA = agendaDoDia(dA), fA = Math.max(0, mA - agA), rotA = dA === soma(D.hoje, 1) ? 'amanhã' : DIAS[dataDe(dA).getDay()].split('-')[0].toLowerCase();
      item('Agendar para ' + rotA + ' (' + ddmm(dA) + ')', fA ? 'Já ' + pl(agA, 'tem ', 'são ') + agA + pl(agA, ' reunião', ' reuniões') + ' na agenda. ' + pl(fA, 'Falta ', 'Faltam ') + fA + ' para as ' + mA + '.' : 'Agenda já cheia: ' + agA + ' reuniões para ' + mA + ' de meta.', fA ? 's-ok' : 's-bom', null, fA);
      var tia = tarefasIA(id);
      var feitaIt = function (a, txt) { return [a.negocio_id, a.lead || 'Lead sem negócio vinculado', txt, true]; };
      if (tia.conf.length || tia.confFeita.length) item('Confirmar presença', (tia.conf.length ? tia.conf.length + pl(tia.conf.length, ' lead não respondeu', ' leads não responderam') + ' aos lembretes da IA. Liga e confirma antes da call.' : 'Tudo confirmado.') + (tia.confFeita.length ? ' ' + tia.confFeita.length + pl(tia.confFeita.length, ' já confirmada hoje.', ' já confirmadas hoje.') : ''), 's-ruim',
        tia.conf.map(function (a) { return [a.negocio_id, a.lead || 'Lead sem negócio vinculado', assuntoIA(a).replace(/\s*\(.*$/, '')]; }).concat(tia.confFeita.map(function (a) { return feitaIt(a, 'confirmada · ' + assuntoIA(a).replace(/\s*\(.*$/, '')); })), tia.conf.length);
      if (tia.esp.length || tia.espFeita.length) item('Lead esperando você', (tia.esp.length ? tia.esp.length + pl(tia.esp.length, ' conversa que a IA', ' conversas que a IA') + ' passou para um humano. O lead está esperando resposta.' : 'Nenhum lead esperando.') + (tia.espFeita.length ? ' ' + tia.espFeita.length + pl(tia.espFeita.length, ' resolvida hoje.', ' resolvidas hoje.') : ''), 's-ruim',
        tia.esp.map(function (a) { return [a.negocio_id, a.lead || 'Lead sem negócio vinculado', assuntoIA(a)]; }).concat(tia.espFeita.map(function (a) { return feitaIt(a, 'resolvida · ' + assuntoIA(a)); })), tia.esp.length);
      var pr = pararamResponder(id); if (pr.length) item('Lead parou de responder', pr.length + pl(pr.length, ' lead que a IA marcou', ' leads que a IA marcou') + ' como sem resposta. Faz a última tentativa por ligação ou perde o negócio.', 's-ok', pr.map(function (n) { return [n.id, n.titulo, OPC.nomeEtapa[n.stage_id] || 'em aberto']; }));
      var jaListadas = {}; tia.conf.concat(tia.esp).forEach(function (a) { jaListadas[a.id] = 1; }); var fu2 = minhas('fup').filter(function (p) { return !jaListadas[p[6]]; }); if (fu2.length) item('Atividades vencidas', fu2.length + pl(fu2.length, ' atividade', ' atividades') + ' com data passada e ainda não ' + pl(fu2.length, 'concluída', 'concluídas') + ' no Pipedrive.', 's-ok', pe(fu2));
      var eg = estagnados(id); if (eg.length) item('Negócios estagnados', eg.length + pl(eg.length, ' negócio', ' negócios') + ' sem movimento além do prazo da etapa no Pipedrive.', 's-ok', eg.map(function (n) { return [n.id, n.titulo, n.dias_parado + ' dias sem movimento em ' + (OPC.nomeEtapaSdr[n.stage_id] || OPC.nomeEtapa[n.stage_id] || 'etapa') + ' (limite ' + OPC.diasEstagnado[n.stage_id] + ')']; }));
      var en = minhas('entrada'); if (en.length) item('Zerar a Entrada', en.length + pl(en.length, ' lead de dias anteriores ainda na Entrada', ' leads de dias anteriores ainda na Entrada') + '. Quem responde primeiro agenda mais.', 's-ok', pe(en));
      var ns2 = minhas('noshow'); if (ns2.length) item('Reagendar no-show', ns2.length + pl(ns2.length, ' lead não apareceu', ' leads não apareceram') + ' e ainda não ' + pl(ns2.length, 'foi reagendado', 'foram reagendados') + '.', 's-ok', pe(ns2));
    }
    if (!g.length) return secao('O que fazer hoje', '', '<p class="p-par" style="margin:0">Nada pendente no Pipedrive agora.</p>');
    return secao('O que fazer hoje', '', camp(C([['O quê'], ['Itens', 'n']]), g, 'p-fixa p-acao p-fazer'));
  }
  /* checklist do dia (rotina diária da RCF): itens com fonte no Pipedrive se marcam sozinhos; os demais o gestor marca e fica gravado (pessoas_checklist) */
  function autoCheck(id, fonte) {
    var minhas = function (cat) { return pendencias().filter(function (p) { return p[0] === cat && daPessoa(p, id); }).length; };
    if (fonte === 'Reunião Realizada marcada no Pipedrive') { var c = clPer(id, D.hoje, D.hoje).calls; return { ok: c >= OPC.minSessoesDia, txt: c + ' de ' + OPC.minSessoesDia + ' realizadas' }; }
    if (fonte === 'Negócios e follow-ups concluídos no Pipedrive') { var a = minhas('fup'), b = minhas('marcar'); return { ok: !a && !b, txt: a || b ? (a ? a + ' follow-up' + (a > 1 ? 's' : '') + ' vencido' + (a > 1 ? 's' : '') : '') + (a && b ? ' · ' : '') + (b ? b + ' sem marcação' : '') : 'nada vencido' }; }
    if (fonte === 'Atividades de follow-up concluídas no Pipedrive') { var f = minhas('fup'); return { ok: !f, txt: f ? f + ' vencido' + (f > 1 ? 's' : '') : 'nada vencido' }; }
    if (fonte === 'Etapa Entrada zerada e nota nos agendados, vistas no Pipedrive') { var e = minhas('entrada'); return { ok: !e, txt: e ? e + ' na Entrada' : 'Entrada zerada' }; }
    return null;   // sem regra automática: vira item manual
  }
  function checklistHtml(id, cad) {
    var rotina = (CAD[cad] || { rotina: [] }).rotina.filter(function (x) { return x[1] === 'Diária'; }), feitos = 0;
    var li = rotina.map(function (x) {
      var au = x[2] ? autoCheck(id, x[2]) : null;
      if (au) { if (au.ok) feitos++; return '<li><span class="p-check' + (au.ok ? '' : ' nao') + '">' + (au.ok ? '✓' : '○') + '</span><span class="p-txt">' + esc(x[0]) + ' <small style="color:var(--texto-2)">' + esc(au.txt) + '</small></span><span class="tag" title="' + esc(x[2]) + '">Automático</span></li>'; }
      var ok = !!D.check[id + '|' + x[0]]; if (ok) feitos++;
      // (29/12, Japa) o próprio SDR ou closer marca o checklist dele; o gestor marca de todos
      return '<li><input type="checkbox"' + (ok ? ' checked' : '') + ' onchange="PP.marca(this,\'' + id + '\',\'' + cad + '\',' + JSON.stringify(x[0]).replace(/"/g, '&quot;') + ')"><span class="p-txt">' + esc(x[0]) + '</span></li>';
    }).join('');
    return secao('Checklist do dia <span class="p-conta p-conta-n">feitas ' + feitos + ' de ' + rotina.length + '</span>', '', '<ul class="p-lista">' + li + '</ul>');
  }
  function combinadosHtml(id) {
    var lim = soma(D.hoje, -14), its = (D.comb || []).filter(function (c) { return String(c.pessoa_opcao) === id && (!c.feito || (diaLocal(c.feito_em) || D.hoje) >= lim); });
    its.sort(function (a, b) { return (a.feito === b.feito ? 0 : (a.feito ? 1 : -1)) || (a.criado_em < b.criado_em ? -1 : 1); });
    var abertos = its.filter(function (c) { return !c.feito; }).length;
    var lista = its.length ? '<ul class="p-lista">' + its.map(function (c) {
      if (colab()) return '<li><span class="p-check' + (c.feito ? '' : ' nao') + '">' + (c.feito ? '✓' : '○') + '</span><span class="p-txt"' + (c.feito ? ' style="color:var(--texto-2);text-decoration:line-through"' : '') + '>' + esc(c.texto) + ' <small style="color:var(--texto-2);text-decoration:none">combinado em ' + ddmm(diaLocal(c.criado_em)) + '</small></span></li>';
      return '<li><input type="checkbox"' + (c.feito ? ' checked' : '') + ' onchange="PP.combFeito(' + c.id + ',this.checked)"><span class="p-txt"' + (c.feito ? ' style="color:var(--texto-2);text-decoration:line-through"' : '') + '>' + esc(c.texto) + ' <small style="color:var(--texto-2);text-decoration:none">combinado em ' + ddmm(diaLocal(c.criado_em)) + '</small></span><button type="button" class="p-x" title="Excluir combinado" onclick="PP.combExcluir(' + c.id + ')">×</button></li>';
    }).join('') + '</ul>' : '<p class="p-par" style="margin:0">Nenhum combinado em aberto.</p>';
    return secao('Combinados' + (abertos ? ' <span class="p-conta p-conta-n">' + abertos + ' em aberto</span>' : ''), colab() ? 'combinados com o seu gestor' : '', lista + (colab() ? '' :
      '<div class="p-novo"><input type="text" id="pp-comb-novo" placeholder="Novo combinado" onkeydown="if(event.key===\'Enter\')PP.combNovo(\'' + id + '\')"><button type="button" class="btn-secundario" onclick="PP.combNovo(\'' + id + '\')">Adicionar</button></div>'));
  }
  function vDia(id) {
    var h = '', cl = D.ehCloser[id], m0 = D.hoje.slice(0, 8) + '01';
    if (cl) {
      var l = linhaPer(id, m0, fimDoMes(m0)) || {}, du = N(l.dias_uteis) || uteis(m0, fimDoMes(m0)).length, x = clPer(id, D.hoje, D.hoje);
      var mdC = l.meta_calls != null ? N(l.meta_calls) / du : null, mdF = l.meta_faturamento != null ? N(l.meta_faturamento) / du : null, mdV = mdC != null && l.meta_conversao != null ? mdC * N(l.meta_conversao) : null;
      var ag = callsDoDia(D.hoje, function (n) { return n.vendedor_reuniao === id; });
      var ult = D.calls.filter(function (c) { return String(c.closer_opcao) === id; })[0];
      if (ult) h += banner('<b>Última call analisada: ' + ddmm(ult.data_call) + ' com ' + esc(ult.lead || '-') + '.</b> <a href="#" class="lk" onclick="PP.abreCall(' + ult.id + ',\'' + id + '\');return false">Abrir</a>', 'info', true);
      h += '<div class="kpis">' +
        kpi('Calls hoje', int(x.calls) + (mdC ? ' <small>de ' + nf0.format(mdC) + '</small>' : ''), ag.length + (ag.length === 1 ? ' call na agenda de hoje' : ' calls na agenda de hoje')) +
        kpi('Vendas hoje', int(x.vendas) + (mdV ? ' <small>de ' + nf0.format(Math.max(1, Math.round(mdV))) + '</small>' : ''), mdV ? 'conversão da meta sobre as calls do dia' : '') +
        kpi('Faturamento hoje', usd0(x.fat) + (mdF ? ' <small>de ' + nf0.format(mdF) + '</small>' : ''), mdF ? 'meta do mês ÷ ' + du + ' dias úteis' : '') + '</div>';
      h += fazerHtml(id);
      h += secao('Calls de hoje', '', ag.length ? tabela('lista p-fixa', C([['Horário', 'n'], 'Lead', 'Situação', 'Meet', 'Agendado por']), ag.slice().sort(porHora).map(function (n) { return '<tr>' + celHora(n) + '<td>' + lk(n.id, n.titulo) + '</td><td>' + sitCall(n) + '</td>' + celMeet(n) + '<td>' + esc(D.nomeSdr[n.pre_vendas_reuniao] || '-') + '</td></tr>'; })) : '<p class="p-par" style="margin:0">Nenhuma call marcada para hoje.</p>');
      return h + checklistHtml(id, 'closer');
    }
    var s = D.ehSdr[id], soc = s.cad === 'social', nomeAg = soc ? 'Oportunidades' : 'Agendamentos', ps = periodo('semana', semanaDe(D.hoje)[0]);
    var agh = sdPer(id, D.hoje, D.hoje).ag, w = sdPer(id, ps.ini, ps.ate).ag, pj = ps.dd ? Math.round(w / ps.dd * ps.du) : null;
    // reuniões de hoje: as que a pessoa marcou e as da IA SDR (o SDR confirma a presença dessas também)
    var ehIA = function (n) { return (D.iaIds || []).indexOf(n.pre_vendas_reuniao) >= 0; };
    var mq = callsDoDia(D.hoje, function (n) { return n.pre_vendas_reuniao === id || ehIA(n); }), mqIA = mq.filter(ehIA).length;
    // presença (Japa, 29/12): tarefa "[IA SDR] Confirmar papo" de hoje no negócio, de qualquer dono. Aberta = confirmar; concluída = confirmado.
    var confPor = {}; (D.ativ || []).forEach(function (a) {
      if (!a.negocio_id || (a.data_brt || a.data) !== D.hoje || String(a.assunto || '').indexOf(OPC.iaConfirmar) !== 0) return;
      confPor[a.negocio_id] = confPor[a.negocio_id] === 'abre' || !a.feita ? 'abre' : 'feita';
    });
    // opção B (Japa, 29/12): sem tarefa e já passou a checagem dos lembretes (3 h antes, com 30 min de folga da rodada) = o lead respondeu
    var agoraBR = new Date().getTime(), passouChecagem = function (n) { var hh = horaCall(n); if (!hh) return false; var ini = new Date(D.hoje + 'T' + hh + ':00-03:00').getTime(); return agoraBR >= ini - OPC.checagemLembreteMin * 6e4; };
    var mh2 = metaDoDia(D.hoje), agH2 = agendaDoDia(D.hoje);
    // realizadas (29/12): reuniões que a pessoa agendou e as da IA SDR (Pré-vendas da reunião), contadas pelo dia da reunião
    var pl2 = function (n, a, b) { return n === 1 ? a : b; };
    var realiz = function (ini, fim) { var t = { ag: 0, re: 0, ns: 0, ia: 0 }; D.neg.forEach(function (n) { if ((n.pre_vendas_reuniao !== id && !ehIA(n)) || !n.data_reuniao || n.data_reuniao < ini || n.data_reuniao > fim) return; t.ag++; if (n.reuniao_realizada === OPC.realizada.sim) { t.re++; if (ehIA(n)) t.ia++; } if (n.reuniao_realizada === OPC.realizada.noshow) t.ns++; }); return t; };
    var rHoje = realiz(D.hoje, D.hoje), rSem = realiz(ps.ini, D.hoje);
    h += '<div class="kpis">' + kpi(nomeAg + ' hoje', int(agh), 'feitos por você hoje') + kpi(nomeAg + ' na semana', int(w), pj == null ? '' : 'no ritmo atual termina em <b>' + pj + '</b>') +
      kpi('Agenda dos closers hoje', int(agH2) + (mh2 ? ' <small>de ' + mh2 + '</small>' : ''), mh2 ? (agH2 >= mh2 ? 'meta do dia batida' : 'faltam ' + (mh2 - agH2) + ' para a meta do time') : 'dia sem meta') +
      kpi('Reuniões de hoje para acompanhar', int(mq.length), int(mq.length - mqIA) + ' suas · ' + int(mqIA) + ' da IA') +
      kpi('Realizadas hoje', int(rHoje.re), int(rHoje.re - rHoje.ia) + ' suas · ' + int(rHoje.ia) + ' da IA, de ' + int(rHoje.ag) + pl2(rHoje.ag, ' marcada', ' marcadas') + (rHoje.ns ? ' · ' + int(rHoje.ns) + ' no-show' : '')) +
      kpi('Realizadas na semana', int(rSem.re), int(rSem.re - rSem.ia) + ' suas · ' + int(rSem.ia) + ' da IA, de ' + int(rSem.ag) + pl2(rSem.ag, ' marcada', ' marcadas') + ' desde ' + ddmm(ps.ini) + (rSem.ns ? ' · ' + int(rSem.ns) + ' no-show' : '')) + '</div>';
    h += fazerHtml(id);
    h += secao('Reuniões de hoje para acompanhar', 'as que você marcou e as da IA SDR', mq.length ? tabela('lista p-fixa', C([['Horário', 'n'], 'Lead', 'Closer', 'Agendado por', 'Presença', 'Situação']), mq.slice().sort(porHora).map(function (n) {
      var cf = confPor[n.id] || (passouChecagem(n) ? 'lead' : '');
      var resolvida = cf === 'feita' || cf === 'lead' || n.reuniao_realizada === OPC.realizada.sim || n.reuniao_realizada === OPC.realizada.cancelada;
      return '<tr' + (resolvida ? ' class="p-linha-feita"' : '') + '>' + celHora(n) + '<td>' + lk(n.id, n.titulo) + '</td><td>' + esc(D.ehCloser[n.vendedor_reuniao] ? D.ehCloser[n.vendedor_reuniao].nome : '-') + '</td><td>' + (ehIA(n) ? 'IA SDR' : 'Você') + '</td><td>' +
        (cf === 'abre' ? '<span class="c-badge s-ruim">confirmar</span>' : cf === 'feita' ? '<span class="c-badge s-bom" title="Tarefa de confirmação concluída no Pipedrive">✓ confirmado</span>' : cf === 'lead' ? '<span class="c-badge s-bom" title="O lead respondeu aos lembretes (nenhuma tarefa de confirmação foi criada)">✓ confirmado</span>' : '<span style="color:var(--texto-2)">-</span>') + '</td><td>' + sitCall(n) + '</td></tr>'; })) +
      '<p class="nota">Presença: "confirmar" quando a IA criou a tarefa de confirmação (o lead não respondeu aos lembretes) e ela está aberta. "Confirmado" quando essa tarefa foi concluída no Pipedrive ou quando já passou a checagem de 3 horas antes da call sem a IA criar tarefa (o lead respondeu aos lembretes). Reuniões confirmadas, realizadas ou canceladas ficam sem destaque. A tela atualiza a cada 10 minutos.</p>' : '<p class="p-par" style="margin:0">Nenhuma reunião sua ou da IA para hoje.</p>');
    h += perdidosHtml(id);
    return h + checklistHtml(id, s.cad);
  }
  /* LEADS PERDIDOS PARA ANALISAR (Japa, 29/12): todos os negócios perdidos no dia em que o SDR é o dono no Pipedrive
     (os que ele perdeu e os que a IA SDR perdeu), com etapa e motivo, filtro de dia e de motivo e o check de "já analisei" (perdas_analise) */
  function perdidosHtml(id) {
    var u = OPC.usuarioSdr[id]; if (!u) return '';
    // filtro de dia (29/12): Hoje, Ontem ou Personalizado (com o campo de data)
    var modo = ST.perdaModo || 'hoje', ontem = soma(D.hoje, -1);
    var dia = modo === 'ontem' ? ontem : (modo === 'outro' ? (ST.perdaDia || ontem) : D.hoje), mot = ST.perdaMotivo || '';
    var doDia = D.neg.filter(function (n) { return n.status === 'lost' && n.owner_id === u && diaLocal(n.lost_time) === dia && n.lost_reason !== '[aut] Teste'; })
      .sort(function (a, b) { return a.lost_time < b.lost_time ? 1 : -1; });
    var cont = {}; doDia.forEach(function (n) { var m = n.lost_reason || 'Sem motivo'; cont[m] = (cont[m] || 0) + 1; });
    var lista = doDia.filter(function (n) { return !mot || (n.lost_reason || 'Sem motivo') === mot; });
    var feitos = lista.filter(function (n) { return D.analise[String(n.id)]; }).length;
    var hora = function (ts) { try { return new Intl.DateTimeFormat('pt-BR', { timeZone: D.cfg.fuso || 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(ts)); } catch (e) { return '-'; } };
    var bt = function (v, rot) { return '<button type="button" class="p-perdas-bt' + (modo === v ? ' ativo' : '') + '" onclick="PP.setPerdaModo(\'' + v + '\')">' + rot + '</button>'; };
    var filtros = '<div class="p-perdas-filtros"><div class="p-perdas-dias">' + bt('hoje', 'Hoje') + bt('ontem', 'Ontem') + bt('outro', 'Personalizado') + '</div>' +
      (modo === 'outro' ? '<input type="date" value="' + dia + '" max="' + D.hoje + '" onchange="PP.setPerdaDia(this.value)">' : '<span class="p-perdas-data">' + ddmm(dia) + '</span>') +
      '<label>Motivo <select onchange="PP.setPerdaMotivo(this.value)"><option value="">Todos (' + doDia.length + ')</option>' +
      Object.keys(cont).sort(function (a, b) { return cont[b] - cont[a]; }).map(function (m) { return '<option value="' + esc(m) + '"' + (m === mot ? ' selected' : '') + '>' + esc(m) + ' (' + cont[m] + ')</option>'; }).join('') + '</select></label></div>';
    var corpo = lista.length ? '<div class="tabela-rolagem"><table class="tabela lista p-perdas"><colgroup><col class="c-ck"><col class="c-hora"><col class="c-lead"><col class="c-funil"><col class="c-etapa"><col class="c-motivo"></colgroup>' +
      '<thead><tr><th title="Analisado">✓</th><th>Hora</th><th>Lead</th><th>Funil</th><th>Etapa em que perdeu</th><th>Motivo</th></tr></thead><tbody>' + lista.map(function (n) {
      var an = D.analise[String(n.id)];
      return '<tr' + (an ? ' class="p-linha-feita"' : '') + '><td class="c-ck"><input type="checkbox"' + (an ? ' checked' : '') + ' title="' + (an ? esc('Analisado por ' + an.analisado_por) : 'Marcar como analisado') + '" onchange="PP.analisa(this,' + n.id + ')"></td><td class="c-hora">' + hora(n.lost_time) + '</td><td>' + lk(n.id, n.titulo) + '</td><td>' + esc(OPC.nomeFunil[n.pipeline_id] || '-') + '</td><td>' + esc(OPC.etapaNome[n.stage_id] || ('etapa ' + n.stage_id)) + '</td><td>' + esc(n.lost_reason || 'Sem motivo') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="p-par" style="margin:0">Nenhum lead perdido ' + (dia === D.hoje ? 'hoje' : dia === ontem ? 'ontem' : 'em ' + ddmm(dia)) + (mot ? ' com esse motivo' : '') + '.</p>';
    return '<div id="pp-perdas">' + secao('Leads perdidos para analisar' + (lista.length ? ' <span class="p-conta p-conta-n">analisados ' + feitos + ' de ' + lista.length + '</span>' : ''), 'todos os negócios seus perdidos no dia, por você ou pela IA SDR', filtros + corpo) + '</div>';
  }
  // redesenha sem a tela pular: mantém o elemento âncora no mesmo lugar da tela (29/12)
  function desenharNoLugar(ancora) {
    var el = document.getElementById(ancora), antes = el ? el.getBoundingClientRect().top : null;
    desenhar();
    var novo = document.getElementById(ancora); if (antes == null || !novo) return;
    var dif = novo.getBoundingClientRect().top - antes; if (!dif) return;
    var sc = novo.parentElement; while (sc && sc !== document.body && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (sc && sc !== document.body) sc.scrollTop += dif; else window.scrollBy(0, dif);
  }
  function vDesemp(id) {
    var tipo = ST.dtipo, cl = D.ehCloser[id];
    var p = periodo(tipo, ST.dini || iniPadrao(tipo)), aa = anterior(p);
    var h = '<div class="painel-cabeca">' + filtroVer(tipo, p.ini, 'setDT', 'setDQ') + '<p class="periodo">' + p.cab + '</p></div>';
    if (cl) {
      var ms = metasCloser(rDe(id, p), p.du, p.dd, antDentro(aa) ? clPer(id, aa[0], aa[1]) : null, tipo === 'semana' ? 'vs. semana anterior' : 'vs. mês anterior', !p.atual);
      h += '<div class="c-metas p-2">' + ms.map(metaHtml).join('') + '</div>';
      if (tipo === 'semana') {
        var ws = metaSemanalCloser(id), w4 = [3, 2, 1, 0].map(function (i) { return [soma(p.ini, -7 * i), soma(p.ini, -7 * i + 6)]; });
        var vf = w4.map(function (w) { return clPer(id, w[0], w[1] < D.hoje ? w[1] : D.hoje).fat; }), vc = w4.map(function (w) { return clPer(id, w[0], w[1] < D.hoje ? w[1] : D.hoje).calls; }), rots = w4.map(function (w) { return 'S' + numSemana(w[0]); });
        var pf = p.atual && p.dd ? vf[3] / p.dd * p.du : null, pc = p.atual && p.dd ? vc[3] / p.dd * p.du : null;
        var naMeta = function (v, m, pr) { return m ? '<b>' + v.filter(function (x, j) { return (j === 3 && pr != null ? pr : x) >= m; }).length + ' de 4</b> semanas na meta' : ''; };
        return h + '<div class="c-graficos">' + graf('Faturamento nas últimas 4 semanas', naMeta(vf, ws.fat, pf), semanasHtml(vf, rots, ws.fat, true, pf)) + graf('Calls realizadas nas últimas 4 semanas', naMeta(vc, ws.calls, pc), semanasHtml(vc, rots, ws.calls, false, pc)) + '</div>';
      }
      var dias = p.dias.filter(function (d) { return d <= p.ate; }), fpe = function (a, b) { return clPer(id, a, b); }, r = rDe(id, p);
      return h + '<div class="c-graficos">' + graficoRitmo('Faturamento acumulado (US$)', acum(fpe, dias, 'fat'), p.dias, r.mfat, true) + graficoRitmo('Calls realizadas acumuladas', acum(fpe, dias, 'calls'), p.dias, r.mcalls, false) + '</div>';
    }
    return vDesempSdr(id, p, aa, h);
  }
  /* MEU DESEMPENHO do SDR (Japa, 21/12): foco na meta de calls realizadas da empresa e no funil da pessoa.
     Fontes (só gestor): sdr_funil, realizadas_periodo e sdr_atividades (migrations 0030 e 0031); meta = soma das metas
     de calls dos closers no período (closer_periodo), a mesma da tela SDRs. */
  var SF = {}, SF_LOAD = {};
  function dadosSdr(p, aa) {
    var k = p.ini + '|' + p.ate; if (SF[k]) return SF[k];
    if (!SF_LOAD[k]) {
      var rpc = function (nome, a, b) { return q(sb.rpc(nome, { p_ini: a, p_fim: b })); };
      SF_LOAD[k] = Promise.all([rpc('sdr_funil', p.ini, p.ate), rpc('realizadas_periodo', p.ini, p.ate), rpc('sdr_atividades', p.ini, p.ate),
        antDentro(aa) ? rpc('sdr_funil', aa[0], aa[1]) : Promise.resolve([]),
        sb.rpc('meta_calls_time', { p_ini: p.ini, p_fim: p.fim }).then(function (r) { return r.error ? null : r.data; })]).then(function (r) {
        SF[k] = { fun: r[0].filter(function (x) { return x.dia == null; }), real: r[1], atv: r[2].filter(function (x) { return x.dia == null; }), ant: r[3].filter(function (x) { return x.dia == null; }), meta: r[4] == null ? null : N(r[4]) }; desenhar();
      }, function (e) { SF[k] = { erro: (e && e.message) || String(e) }; desenhar(); });
    }
    return null;
  }
  var ETAPAS_SDR = [
    { k: 'mqls', de: 'leads', rot: 'MQL sobre leads', dica: '' },
    { k: 'ligados', de: 'mqls', rot: 'ligar para os MQLs', dica: 'Todo MQL precisa receber ligação no mesmo dia. Quem liga primeiro agenda mais.' },
    { k: 'atendidos', de: 'ligados', rot: 'fazer o lead atender', dica: 'Varie o horário das ligações e mande WhatsApp antes de ligar, avisando que vai ligar.' },
    { k: 'conversados', de: 'atendidos', rot: 'segurar a conversa (+1 min)', dica: 'Nos primeiros 30 segundos, diga quem é, por que está ligando e faça uma pergunta sobre o objetivo dele nos EUA.' },
    { k: 'agendamentos', de: 'mqls', rot: 'transformar MQL em agendamento', dica: 'Mais tentativas por lead: ligação, WhatsApp e nova ligação no dia seguinte antes de desistir.' },
    { k: 'realizadas', de: 'agendamentos', rot: 'fazer o lead aparecer na call', dica: 'Confirme a presença de cada reunião no dia e reagende o no-show na hora. Agendamento que não acontece não conta na meta.' }
  ];
  function somaF(rows) { var t = {}; ['leads', 'mqls', 'ligacoes', 'ligados', 'atendidos', 'conversados', 'agendamentos', 'realizadas', 'noshow'].forEach(function (c) { t[c] = rows.reduce(function (a, x) { return a + N(x[c]); }, 0); }); return t; }
  function vDesempSdr(id, p, aa, h) {
    var s = D.ehSdr[id], soc = s.cad === 'social', dd = dadosSdr(p, aa), vsRot = p.tipo === 'semana' ? 'vs. semana anterior' : 'vs. mês anterior';
    if (!dd) return h + '<p class="painel-msg">Carregando...</p>';
    if (dd.erro) return h + '<p class="painel-msg painel-erro">Erro ao carregar: ' + esc(dd.erro) + '</p>';
    // 1. meta de calls realizadas da empresa
    var mt = dd.meta != null ? dd.meta : rTime(p).mcalls, tot = dd.real.reduce(function (a, x) { return a + x.realizadas; }, 0);
    var minhas = dd.real.filter(function (x) { return x.quem === s.nome; }).reduce(function (a, x) { return a + x.realizadas; }, 0);
    var porDia = {}; dd.real.forEach(function (x) { var d = String(x.dia).slice(0, 10), u = d; if (!util(u)) { u = p.dias.filter(function (z) { return z <= d; }).pop() || p.dias[0]; } porDia[u] = (porDia[u] || 0) + x.realizadas; });
    var cum = [0], ac = 0; p.dias.filter(function (d) { return d <= p.ate; }).forEach(function (d) { ac += porDia[d] || 0; cum.push(ac); });
    var meta = '';
    if (mt) {
      var idl = p.atual ? mt * p.dd / p.du : null, pj = p.atual ? (p.dd ? tot / p.dd * p.du : null) : tot;
      meta = '<div class="c-graficos">' + graficoRitmo('Calls realizadas da empresa (acumuladas)', cum, p.dias, mt, false, { W: 1000, H: 280 }) + '</div>' +
        '<div class="h-metas"><div class="h-meta-item"><span class="h-item-rot">Calls realizadas da empresa</span><span class="h-item-val">' + int(tot) + ' <small>de ' + int(Math.round(mt)) + '</small></span>' +
        '<div class="regua-trilho"><div class="regua-feito" style="width:' + Math.min(100, Math.round(tot / mt * 100)) + '%"></div>' +
        (idl != null ? '<div class="regua-ideal" style="left:' + Math.min(100, Math.round(idl / mt * 100)) + '%" title="Ideal até hoje (dias úteis)"></div>' : '') +
        (pj != null && p.atual ? '<div class="regua-marco" style="left:' + Math.min(100, Math.round(pj / mt * 100)) + '%" title="Onde fecha no ritmo atual"></div>' : '') + '</div>' +
        '<span class="h-item-sub">' + nf0.format(tot / mt * 100) + '% da meta' + (idl != null ? ' · traço tracejado: ideal até hoje (' + int(Math.round(idl)) + ')' : '') + (pj != null && p.atual ? ' · traço cheio: onde fecha no ritmo atual (' + int(Math.round(pj)) + ')' : '') + '</span>' +
        '<span class="h-item-sub p-sua-parte">Suas realizadas: <b>' + int(minhas) + '</b>' + (tot ? ' (' + pct(minhas / tot) + ' das ' + int(tot) + ' da empresa)' : '') + '</span></div></div>';
    } else meta = '<p class="p-par" style="margin:0">Sem meta de calls dos closers cadastrada neste período.</p>';
    h += secao('Meta de calls realizadas', 'a meta é da empresa: cada call que você coloca na agenda e acontece conta aqui', meta);
    // 2. seu funil no período
    var eu = somaF(dd.fun.filter(function (x) { return String(x.opcao_id) === id; })), ant = somaF(dd.ant.filter(function (x) { return String(x.opcao_id) === id; }));
    var temAnt = dd.ant.length > 0 && !(s.entrou && aa[0] < s.entrou), liga = eu.ligacoes > 0 || ant.ligacoes > 0;
    // uma linha só, na ordem do funil, com a taxa de passagem sobre a etapa anterior e a comparação com o período anterior
    var cmp = function (c) { return temAnt ? '<span class="p-fk-cmp">' + hvar(eu[c] - ant[c], int) + '</span>' : ''; };
    var tx = function (a, b, rot) { return '<span class="p-fk-tx">' + (eu[b] ? pct(eu[a] / eu[b]) : '-') + ' ' + rot + '</span>'; };
    var cards = [kpi('Leads', int(eu.leads), '<span class="p-fk-tx">&nbsp;</span>' + cmp('leads')), kpi('MQLs', int(eu.mqls), tx('mqls', 'leads', 'dos leads') + cmp('mqls'))];
    if (liga) cards.push(kpi('Leads ligados', int(eu.ligados), tx('ligados', 'mqls', 'dos MQLs') + '<span class="p-fk-cmp">' + int(eu.ligacoes) + ' ligações</span>'),
      kpi('Atendidos', int(eu.atendidos), tx('atendidos', 'ligados', 'dos ligados') + cmp('atendidos')),
      kpi('Conversa +1 min', int(eu.conversados), tx('conversados', 'atendidos', 'dos atendidos') + cmp('conversados')));
    cards.push(kpi(soc ? 'Oportunidades' : 'Agendamentos', int(eu.agendamentos), tx('agendamentos', 'mqls', 'dos MQLs') + cmp('agendamentos')),
      kpi('Realizadas', int(eu.realizadas), tx('realizadas', 'agendamentos', 'show-up') + '<span class="p-fk-cmp">' + int(eu.noshow) + ' no-show' + (temAnt ? ' · ' + hvar(eu.realizadas - ant.realizadas, int) : '') + '</span>'));
    // gargalo: a etapa em que a pessoa está mais abaixo do time (mínimo de 5 na base)
    // comparação com os SDRs humanos (a IA não tem leads nem ligações); etapas de ligação só para quem liga
    var linhaTime = dd.fun.filter(function (x) { return x.tipo === 'time'; });   // para o SDR logado o banco devolve só a soma do time
    var time = somaF(linhaTime.length ? linhaTime : dd.fun.filter(function (x) { return x.tipo !== 'ia'; })), pior = null;
    ETAPAS_SDR.forEach(function (e) {
      if (!e.dica || eu[e.de] < 5 || !time[e.de] || !time[e.k]) return;
      if (!liga && (e.k === 'ligados' || e.k === 'atendidos' || e.k === 'conversados')) return;
      var meu = eu[e.k] / eu[e.de], dele = time[e.k] / time[e.de], r = meu / dele;
      if (r < 0.9 && (!pior || r < pior.r)) pior = { e: e, meu: meu, time: dele, r: r };
    });
    var trava = pior ? banner('<b>Onde você mais perde: ' + esc(pior.e.rot) + '.</b> Você está em ' + pct(pior.meu) + ', o time está em ' + pct(pior.time) + '. ' + esc(pior.e.dica), 'alvo') : '';
    h += secao('Seu funil', 'mesmos números da tela SDRs, contando leads diferentes no dia de cada evento' + (temAnt ? '; a seta compara com o ' + (p.tipo === 'semana' ? 'mesmo trecho da semana anterior' : 'mesmo trecho do mês anterior') : ''), '<div class="kpis p-funil-kpis" style="--n:' + cards.length + '">' + cards.join('') + '</div>' + trava);
    // 3. suas atividades no Pipedrive
    var at = dd.atv.filter(function (x) { return String(x.opcao_id) === id && x.feitas > 0; }).sort(function (a, b) { return b.feitas - a.feitas; });
    var max = at.length ? at[0].feitas : 0, tA = at.reduce(function (a, x) { return a + x.feitas; }, 0), sis = dd.atv.filter(function (x) { return String(x.opcao_id) === id; }).reduce(function (a, x) { return a + x.pelo_sistema; }, 0);
    h += secao('Suas atividades no Pipedrive <span class="p-conta p-conta-n">' + int(tA) + '</span>', 'concluídas no período, por tipo', at.length ? '<div class="atv-grupo">' + at.map(function (x) {
      return '<div class="atv-linha atv-larga"><span class="atv-nome">' + esc(x.rotulo) + '</span><span class="atv-trilho"><span class="atv-barra" style="width:' + (x.feitas / max * 100).toFixed(1) + '%;background:var(--navy)"></span></span><span class="atv-val">' + int(x.feitas) + '</span></div>';
    }).join('') + '</div>' + (sis ? '<p class="nota">Mais ' + int(sis) + ' fechadas pelo sistema (limpeza automática), que não contam.</p>' : '') : '<p class="p-par" style="margin:0">Nenhuma atividade concluída no período.</p>');
    // 4. realizadas nas últimas 4 semanas (pelo dia da reunião, do que você agendou)
    var w4 = [3, 2, 1, 0].map(function (i) { var w = semanaDe(D.hoje)[0]; return [soma(w, -7 * i), soma(w, -7 * i + 6)]; });
    var vv = w4.map(function (w) { return s.entrou && w[1] < s.entrou ? null : D.neg.filter(function (n) { return n.pre_vendas_reuniao === id && n.reuniao_realizada === OPC.realizada.sim && n.data_reuniao >= w[0] && n.data_reuniao <= w[1]; }).length; });
    var pw = periodo('semana', w4[3][0]);
    h += '<div class="c-graficos">' + graf('Suas calls realizadas nas últimas 4 semanas', '', semanasHtml(vv, w4.map(function (w) { return 'S' + numSemana(w[0]); }), null, false, pw.dd && vv[3] != null ? vv[3] / pw.dd * pw.du : null)) + '</div>';
    return h;
  }
  /* comissão: cartões + barra única com os degraus dentro (closer_periodo e faixas_comissao) */
  function vComissao(id) {
    if (!D.ehCloser[id]) return '<div class="painel-vazio"><h2>Minha comissão: em construção</h2><p>A regra de comissão do SDR e da Social Seller ainda está sendo definida. Quando estiver pronta, aparece aqui no mesmo formato da comissão dos closers.</p></div>';
    var m0 = D.hoje.slice(0, 8) + '01', ini = ST.cmes || m0, p = periodo('mes', ini), l = linhaPer(id, p.ini, p.fim);
    var h = '<div class="painel-cabeca">' + filtroVer('mes', p.ini, '', 'setCM', true) + '<p class="periodo">' + p.cab + '</p></div>';
    if (!l) return h + vazio('Sem dados de comissão para este mês', '');
    return h + '<div class="bloco c-bloco p-rem">' + comissaoBloco(l, D.faixas, D.cfg, !p.atual, null) + '</div>' + (p.atual ? alavancasHtml(id, l, p) : '');
  }
  /* ALAVANCAS (Japa, 21/12): cruza KPIs, degraus, bônus, pendências do Pipedrive e análises de call e
     mostra o que mais mexe na comissão do closer, em tom de coach (cobrança com incentivo).
     Regras daqui, números exatos, sem IA. Ordem: abertura pelo momento do mês, depois até 5 alavancas. */
  function alavancasHtml(id, l, p) {
    var c = D.ehCloser[id]; if (!c || !l) return '';
    var nome = c.curto, cfg = D.cfg, cb = N(cfg.cambio_brl) || 5.5, cashP = N(cfg.cash_mes_pct) || 0.65, pisoCalls = N(cfg.piso_calls_bonus) || 80, bonusP = N(cfg.bonus_max_pct) || 0.015;
    var f = N(l.faturamento) || 0, calls = N(l.realizadas) || 0, vendas = N(l.vendas) || 0, conv = N(l.conversao), tk = N(l.ticket_medio);
    var mt = N(l.meta_ticket) || 2000, mv = N(l.meta_conversao), mc = N(l.meta_calls), dr = p.du - p.dd, proj = N(l.proj_faturamento);
    var pl = function (n, a, b) { return n === 1 ? a : b; }, vend = function (usd) { return Math.max(1, Math.ceil(usd / mt)); };
    var DG = [{ nome: 'Abaixo do piso', min: 0, pct: D.faixas.length ? N(D.faixas[0].comissao_pct) : 0, bonus: false }].concat(D.faixas.map(function (x) { return { nome: x.degrau, min: N(x.faturamento_min), pct: N(x.comissao_pct), bonus: !!x.libera_bonus }; }));
    var ix = function (v) { var k = 0; DG.forEach(function (d, i) { if (v >= d.min) k = i; }); return k; };
    var ia = ix(f), atual = DG[ia], prox = DG[ia + 1], ip = ix(proj || f);
    var minhas = function (cat) { return pendencias().filter(function (x) { return x[0] === cat && daPessoa(x, id); }); };
    var cards = [];
    var add = function (tit, corpo, hoje) { cards.push('<div class="p-alav"><b>' + tit + '</b><p>' + corpo + '</p>' + (hoje ? '<p class="p-alav-hoje">' + hoje + '</p>' : '') + '</div>'); };

    // abertura: o momento do mês
    var lider = !colab() && D.closers.every(function (o) { var r = linhaPer(o.id, p.ini, p.fim); return o.id === id || !r || N(r.faturamento) <= f; }) && f > 0;
    var restam = dr ? dr + pl(dr, ' dia útil', ' dias úteis') : '';
    var fatos = [int(vendas) + pl(vendas, ' venda', ' vendas'), usd0(f) + ' no mês', ia === 0 ? 'abaixo do piso' : 'degrau ' + atual.nome].concat(restam ? ['faltam ' + restam] : []);
    var titulo, sub;
    if (!vendas) { titulo = nome + ', o mês ainda não tem venda sua.'; sub = 'Uma venda muda o clima. A primeira é a mais difícil: vai buscar hoje.'; }
    else if (ia === 0) {
      titulo = lider ? nome + ', maior faturamento do time e ainda abaixo do piso.' : nome + ', você ainda está abaixo do piso.';
      sub = (restam ? 'Dá para virar, mas não no ritmo de hoje. ' : '') + 'Ninguém fica abaixo do piso por falta de oportunidade: escolhe uma alavanca, faz hoje e vê o número mexer.';
    } else if (ip > ia) { titulo = nome + ', você está em ' + atual.nome + ' e, no ritmo atual, termina em ' + DG[ip].nome + '.'; sub = 'Bom. Agora acelera, porque dá para ir além: escolhe uma alavanca e não larga até o fim do mês.'; }
    else { titulo = nome + ', você está em ' + atual.nome + ' e, no ritmo atual, fica aí.'; sub = 'Você já provou que sabe vender. Escolhe uma alavanca e não larga até o fim do mês.'; }

    // 1. próximo degrau e o degrau em que a taxa sobe
    if (prox) {
      var falta = prox.min - f, nv = vend(falta);
      var sobe = DG.filter(function (d, i) { return i > ia && d.pct > atual.pct; })[0];
      var txt = 'Faltam <strong>' + usd0(falta) + '</strong> para ' + esc(prox.nome) + ': ' + nv + pl(nv, ' venda', ' vendas') + ' no ticket de ' + usd0(mt) + (dr ? ', ' + (nv / dr).toFixed(1).replace('.', ',') + ' por dia útil.' : '.');
      // em reais, na mesma conta da barra de degraus acima: taxa × (65% do faturamento em cash) × câmbio
      var rs = function (fat, taxa) { return brl(Math.round(taxa * fat * cashP * cb)).replace(/,\d\d$/, ''); };
      var cPx = prox.pct * prox.min * cashP * cb;
      txt += ' Chegando em ' + esc(prox.nome) + ', sua comissão vai a cerca de <strong>' + rs(prox.min, prox.pct) + '</strong>.';
      if (sobe && sobe !== prox) {
        var nb = vend(sobe.min - f), cSb = sobe.pct * sobe.min * cashP * cb;
        txt += ' Em ' + esc(sobe.nome) + ' (' + usd0(sobe.min) + ', faltam ' + nb + pl(nb, ' venda', ' vendas') + ') a taxa sobe de ' + pct2(atual.pct) + ' para ' + pct2(sobe.pct) + ' sobre o mês inteiro e ela vai a <strong>' + rs(sobe.min, sobe.pct) + '</strong>: <strong>' + brl(Math.round(cSb - cPx)).replace(/,\d\d$/, '') + ' a mais no seu bolso</strong>.';
      } else if (sobe === prox && atual.pct) {
        txt += ' A taxa sobe de ' + pct2(atual.pct) + ' para ' + pct2(prox.pct) + ' sobre o mês inteiro.';
      }
      txt += ' <span class="p-alav-nota">Comissão na mesma conta da barra acima: ' + Math.round(cashP * 100) + '% do faturamento em cash, câmbio de R$ ' + cb.toFixed(2).replace('.', ',') + '.</span>';
      add('O próximo degrau está a ' + nv + pl(nv, ' venda', ' vendas'), txt, 'Cada venda conta. Quem decide o degrau é você, não o calendário.');
    }

    // 2. dinheiro perto de fechar (negócios em Contrato)
    var ct = D.abertosFinais.filter(function (n) { return n.vendedor_reuniao === id && OPC.etapas.contrato.indexOf(n.stage_id) >= 0; });
    if (ct.length) {
      var vct = ct.reduce(function (a, n) { return a + N(n.valor); }, 0), ic = ix(f + vct);
      add('Tem ' + usd0(vct) + ' em Contrato', ct.length + pl(ct.length, ' negócio', ' negócios') + ' em Contrato, a um passo do sim. Fechando, você vai para ' + usd0(f + vct) + (ic > ia ? ' e sobe para <strong>' + esc(DG[ic].nome) + '</strong>' : '') + '.', 'Liga hoje. Contrato que esfria vira desconto ou vira perda.');
    }

    // 3. calls que não estão contando
    var mk = minhas('marcar');
    if (mk.length) {
      var novo = calls + mk.length;
      add(mk.length + pl(mk.length, ' call feita que não conta', ' calls feitas que não contam'),
        'Tem ' + mk.length + pl(mk.length, ' reunião passada', ' reuniões passadas') + ' sem a marcação de Realizada. Se aconteceram, marcando você sai de ' + int(calls) + ' para <strong>' + int(novo) + ' calls</strong>' +
        (calls < pisoCalls ? (novo >= pisoCalls ? ' e já passa das ' + pisoCalls + ' do bônus.' : '; o bônus pede ' + pisoCalls + '.') : '.'),
        'São 10 minutos no Pipedrive. Trabalho feito e não registrado é trabalho que não existe.');
    }

    // 4. o ponto fraco das calls (análise de calls do mês)
    var an = analiseCalls(id, p.ini, p.fim);
    if (an.it && an.it.length) {
      var fracos = an.it.slice().sort(function (a, b) { return a[3] - b[3] || b[2] - a[2]; }).slice(0, 2);
      var aula = an.treinos && an.treinos[0] ? an.treinos[0].aula : null;
      add('Onde a venda escapa nas suas calls',
        'Nas ' + an.cs.length + ' calls analisadas do mês, <strong>' + fracos.map(function (x) { return esc(x[0]) + ' tem média ' + nota1(x[3]); }).join(' e ') + '</strong> de 10. É nesse ponto que o lead esfria e a venda escorrega.' +
        (aula ? ' A aula mais indicada para você: ' + esc(aula) + '.' : ''),
        'Revê a aula hoje e entra na próxima call decidido a fazer essa etapa direito.');
    }

    // 5. conversão e ticket contra a meta
    var deveria = conv != null && mv ? Math.round(mv * calls) : 0;
    if (conv != null && mv && conv < mv && calls >= 10 && deveria - vendas >= 1) {
      add('Conversão abaixo da meta', 'Você converte ' + pct(conv) + ' e a meta é ' + pct(mv) + '. Com as suas ' + int(calls) + ' calls, na meta seriam <strong>' + deveria + pl(deveria, ' venda', ' vendas') + '</strong>; você fez ' + int(vendas) + '. Cada venda que fica na call é ' + usd0(mt) + ' a menos no degrau.', 'Antes do preço, garante que o lead disse por que precisa e por que agora.');
    } else if (conv != null && mv && conv >= mv && mc && calls < mc) {
      add('Sua conversão é boa. Falta volume', 'Você converte ' + pct(conv) + ', acima da meta de ' + pct(mv) + '. Cada call a mais vale, em média, <strong>' + usd0(conv * (tk || mt)) + '</strong> de faturamento. Você está em ' + int(calls) + ' de ' + int(mc) + ' calls.', 'Agenda cheia é o seu melhor atalho. Cobra o pré-vendas e puxa follow-up para virar call.');
    }
    if (tk != null && tk < mt * 0.95 && vendas) {
      add('Ticket abaixo do mínimo', 'Seu ticket médio é ' + usd0(tk) + ', ' + usd0(mt - tk) + ' abaixo de ' + usd0(mt) + '. Nas suas ' + int(vendas) + ' vendas, isso é <strong>' + usd0((mt - tk) * vendas) + '</strong> que ficou na mesa.', 'Desconto não fecha venda, valor fecha. Segura o preço cheio.');
    }

    // 6. bônus
    var degBonus = DG.filter(function (d) { return d.bonus; })[0];
    if (degBonus && !l.bonus_liberado) {
      var fFalta = Math.max(0, degBonus.min - f), cFalta = Math.max(0, pisoCalls - calls);
      add('O bônus está na mesa', 'Libera em ' + esc(degBonus.nome) + ' (' + usd0(degBonus.min) + ') com ' + pisoCalls + ' calls ou mais. Faltam ' + (fFalta ? usd0(fFalta) : 'só as calls') + (cFalta ? (fFalta ? ' e ' : ': ') + cFalta + ' calls' : '') + '. Batendo, o bônus pode chegar a <strong>' + brl(Math.round(bonusP * Math.max(f, degBonus.min) * cb)).replace(/,\d\d$/, '') + '</strong>.', '');
    }

    // 7. pendências que travam dinheiro
    var pa = minhas('parado'), fu = minhas('fup');
    if (pa.length || fu.length) {
      add('Dinheiro parado no funil', (pa.length ? pa.length + pl(pa.length, ' negócio parado', ' negócios parados') + ' há mais de ' + OPC.diasParado + ' dias úteis depois da call' : '') + (pa.length && fu.length ? ' e ' : '') + (fu.length ? fu.length + pl(fu.length, ' follow-up vencido', ' follow-ups vencidos') : '') + '. Lead que não recebe contato esquece de você.', 'Abre o Meu dia e zera essa lista antes do fim do dia.');
    }

    if (!cards.length) return '';
    return secao('Suas alavancas', 'O que mais mexe na sua comissão agora',
      '<div class="p-alav-topo"><p class="p-alav-tit">' + esc(titulo) + '</p><p class="p-alav-fatos">' + fatos.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</p>' +
      '<p class="p-alav-sub">' + esc(sub) + '</p></div><div class="p-alavs">' + cards.slice(0, 6).join('') + '</div>');
  }

  /* Bloco da comissão, reutilizado pela tela Closers do gestor (Japa, 21/12): cartões + barra dos degraus.
     l = linha de closer_periodo/closer_mes; faixas = faixas_comissao; cfg = cic_config (cambio_brl,
     cash_mes_pct, piso_calls_bonus); fim = mês encerrado; quem = primeiro nome (null = "Você"). */
  function comissaoBloco(l, faixas, cfg, fim, quem) {
    faixas = faixas || []; cfg = cfg || {};
    var f = N(l.faturamento), proj = fim ? f : N(l.proj_faturamento), cb = N(cfg.cambio_brl) || 5.5, cash = N(cfg.cash_mes_pct) || 0.65;
    var DG = [['Abaixo do piso', 0, faixas.length ? N(faixas[0].comissao_pct) : 0]].concat(faixas.map(function (x) { return [x.degrau, N(x.faturamento_min), N(x.comissao_pct)]; })), n = DG.length;
    function idx(v) { var k = 0; DG.forEach(function (d, i) { if (v >= d[1]) k = i; }); return k; }
    function pos(v) { var i = idx(v), a = DG[i][1], b = i + 1 < n ? DG[i + 1][1] : a * 1.25; return (i + Math.max(0, Math.min(1, (v - a) / (b - a)))) / n * 100; }
    var ia = idx(f), ip = idx(proj), abaixo = ia === 0, tk = N(l.meta_ticket) || 2000;
    var Q = quem || 'Você';
    var h = '<div class="c-rem-grid ' + (fim ? 'p-rem3' : 'p-rem4') + '">' +
      '<div class="c-rem-item' + (abaixo ? ' p-alerta' : '') + '"><span>' + (fim ? esc(Q) + ' fechou o mês em' : esc(Q) + ' hoje') + '</span><b>' + usd0(f) + '</b><em>' + esc(l.degrau || DG[ia][0]) + '</em></div>' +
      '<div class="c-rem-item"><span>' + (fim ? 'Comissão do mês' : 'Comissão estimada até agora') + '</span><b>' + brl(l.comissao_estimada_brl) + '</b><em>taxa de ' + pct2(N(l.comissao_pct)) + ' sobre o cash collected</em></div>' +
      '<div class="c-rem-item"><span>Bônus máximo liberado</span><b>' + brl(l.bonus_max_brl) + '</b><em>' + (l.bonus_liberado ? 'liberado neste mês' : 'libera de Prata para cima e com ' + int(N(cfg.piso_calls_bonus) || 80) + ' calls ou mais') + '</em></div>' +
      (fim ? '' : '<div class="c-rem-item"><span>No ritmo atual termina em</span><b>' + usd0(Math.round(proj)) + '</b><em>' + esc(l.proj_degrau || DG[ip][0]) + '</em></div>') + '</div>';
    var pf = pos(f), pp = fim ? pf : pos(proj), nomes = '<div class="p-barra-nomes">' + DG.map(function (d) { return '<span>' + esc(d[0]) + '</span>'; }).join('') + '</div>', al = pf < 7 ? ' esq' : (pf > 93 ? ' dir' : '');
    var aqui = quem ? (fim ? esc(quem) + ' fechou aqui' : esc(quem) + ' está aqui') : (fim ? 'Você fechou aqui' : 'Você está aqui');
    h += '<div class="p-degraus"><div class="p-marca' + al + '" style="left:' + pf.toFixed(1) + '%"><span>' + aqui + '</span><i></i></div><div class="p-barra">' + nomes +
      (pp > pf ? '<div class="p-barra-cam p-c-proj" style="clip-path:inset(0 ' + (100 - pp).toFixed(1) + '% 0 ' + pf.toFixed(1) + '%)" aria-hidden="true">' + nomes + '</div>' : '') +
      '<div class="p-barra-cam p-c-feito" style="clip-path:inset(0 ' + (100 - pf).toFixed(1) + '% 0 0)" aria-hidden="true">' + nomes + '</div><div class="p-barra-pino" style="left:' + pf.toFixed(1) + '%"></div></div>';
    h += '<div class="p-dgs">' + DG.map(function (d, i) {
      var lim = i === 0 ? 'até ' + compacto(DG[1] ? DG[1][1] : 0, true, true) : compacto(d[1], true, true), topo = i + 1 < n ? DG[i + 1][1] - 1 : null, ganho = (topo || d[1]) * cash * d[2] * cb;
      var st = i > ia ? (fim ? 'faltaram ' : 'faltam ') + Math.ceil((d[1] - f) / tk) + ' vendas' : '';
      return '<div class="p-dgc' + (i === ia ? ' atual' : '') + '"><span>' + lim + '</span><span>taxa ' + pct2(d[2]) + '</span><b>' + (topo ? '<small>até </small>' : '') + brl(Math.round(ganho)).replace(/,\d\d$/, '') + (topo ? '' : '+') + '</b>' + (topo ? '' : '<span>sem teto</span>') + (st ? '<em>' + st + '</em>' : '') + '</div>';
    }).join('') + '</div></div>';
    return h;
  }
  function periodoCalls() {
    var hoje = D.hoje, s = semanaDe(hoje), m0 = hoje.slice(0, 8) + '01', ma = soma(m0, -1).slice(0, 8) + '01', P = ST.cper;
    var de = ST.cde || m0, ate = ST.cate || hoje; if (ate < de) { var x = de; de = ate; ate = x; }
    return { semana: [s[0], s[1], 'Semana ' + numSemana(s[0]) + ' · ' + ddmm(s[0]) + ' a ' + ddmm(s[1]), [soma(s[0], -7), soma(s[1], -7), 'semana passada']], semana_ant: [soma(s[0], -7), soma(s[1], -7), 'Semana ' + numSemana(soma(s[0], -7)) + ' · ' + ddmm(soma(s[0], -7)) + ' a ' + ddmm(soma(s[1], -7)), [soma(s[0], -14), soma(s[1], -14), 'semana anterior']], mes: [m0, fimDoMes(m0), mesRot(m0), [ma, fimDoMes(ma), MESES[+ma.slice(5, 7) - 1]]], mes_ant: [ma, fimDoMes(ma), mesRot(ma), null], custom: [de, ate, ddmm(de) + ' a ' + ddmm(ate), null] }[P];
  }
  function vMinhasCalls(id) {
    if (ST.callAberta) return vCallDetalhe();
    var FX = periodoCalls(), P = ST.cper;
    var todas = D.calls.filter(function (c) { return String(c.closer_opcao) === id; });
    var noPer = function (a, b) { return todas.filter(function (c) { return c.data_call >= a && c.data_call <= b; }); }, media = function (l) { var v = l.filter(function (c) { return c.nota_final != null; }); return v.length ? v.reduce(function (a, c) { return a + N(c.nota_final); }, 0) / v.length : null; };
    var ls = noPer(FX[0], FX[1]), med = media(ls), mAnt = FX[3] ? media(noPer(FX[3][0], FX[3][1])) : null, real = clPer(id, FX[0], FX[1] < D.hoje ? FX[1] : D.hoje).calls;
    var h = '<div class="painel-cabeca"><div class="filtros per-filtro">' + botoes([['semana', 'Semana atual'], ['semana_ant', 'Semana passada'], ['mes', 'Mês atual'], ['mes_ant', 'Mês passado'], ['custom', 'Personalizado']], P, 'setCP').replace('<div class="filtros per-filtro">', '').replace(/<\/div>$/, '') +
      (P === 'custom' ? '<div class="per-datas"><label class="seletor">De <input type="date" value="' + FX[0] + '" onchange="PP.setCData(\'de\',this.value)"></label><label class="seletor">Até <input type="date" value="' + FX[1] + '" onchange="PP.setCData(\'ate\',this.value)"></label></div>' : '') +
      '</div><p class="periodo">' + FX[2] + '</p></div>';
    var ult = todas[0]; if (ult) h += banner('<b>Última call analisada: ' + ddmm(ult.data_call) + ' com ' + esc(ult.lead || '-') + '.</b> <a href="#" class="lk" onclick="PP.abreCall(' + ult.id + ',\'' + id + '\');return false">Abrir</a>', 'info', true);
    h += '<div class="kpis">' + kpi('Calls analisadas', int(ls.length) + ' <small>de ' + real + '</small>', 'calls realizadas no período') + kpi('Nota média', nota1(med) + ' <small>de 10</small>', mAnt != null && med != null ? hvar(med - mAnt, nota1) + ' vs. ' + FX[3][2] + ' (' + nota1(mAnt) + ')' : 'pela rubrica de avaliação') + '</div>';
    if (!ls.length) return h + vazio('Nenhuma call analisada neste período', 'Escolha outro período acima.');
    var an = analiseCalls(id, FX[0], FX[1]);
    if (an.manter || an.ajustar) h += secao('Análise das calls', '', '<div class="p-cols p-cols-2"><div><h3 class="sub-h">Manter</h3><p class="p-par">' + esc(an.manter || '-') + '</p></div><div><h3 class="sub-h">Ajustar</h3><p class="p-par">' + esc(an.ajustar || '-') + '</p></div></div>');
    h += secao('Minhas calls', '', tabela('lista p-fixa p-calls', C([['Data'], ['Lead'], ['Nota'], ['Resultado'], ['']]), ls.map(function (c) { return linhaCall(c, false); })));
    return h;
  }
  function vCallDetalhe() {
    var d = ST.callDet;
    var topo = '<div class="painel-cabeca"><button type="button" class="btn-secundario p-auto" onclick="PP.fechaCall()">← Voltar para a lista</button>';
    if (!d) return topo + '</div><p class="painel-msg">Carregando...</p>';
    if (d.erro) return topo + '</div><p class="painel-msg painel-erro">Erro ao carregar: ' + esc(d.erro) + '</p>';
    var c = d.call || {}, bt = function (url, rot) { return url ? '<a class="btn-secundario p-auto" href="' + esc(url) + '" target="_blank" rel="noopener">' + rot + '</a>' : ''; };
    var h = topo + '<div class="p-botoes">' + bt(c.link_gravacao, 'Ver gravação') + bt(c.link_transcricao, 'Ver transcrição') + bt(c.link_negocio, 'Abrir no Pipedrive') + '</div></div>';
    h += '<div class="kpis">' + kpi('Nota', nota1(c.nota_final == null ? null : N(c.nota_final)), 'de 0 a 10, pela rubrica') + kpi('Resultado', '<span style="font-size:17px">' + esc(rot(RESULTADO_ROT, c.resultado)) + '</span>', 'a nota mede a condução, não o resultado') + kpi('Lead', '<span style="font-size:17px">' + esc(c.lead || '-') + '</span>', c.persona ? esc(rot(PERSONA_ROT, c.persona)) : '') + kpi('Data', ddmm(c.data_call), c.data_call ? mesRot(c.data_call).toLowerCase() : '') + '</div>';
    if (d.feedback_closer) h += secao('Feedback para você', '', '<div class="md">' + mdLeve(d.feedback_closer) + '</div>');
    var tr = d.treinos || [];
    if (tr.length || d.manter) h += secao('O que treinar', '', (tr.length ? tabela('lista p-fixa p-treino', C([['#'], ['Habilidade'], ['Etapa'], ['Aula']]), tr.map(function (x, i) { return '<tr><td>' + (i + 1) + '</td><td class="call-txt"><b style="font-weight:500">' + esc(x.habilidade) + '</b>' + (x.exercicio ? '<small>' + esc(x.exercicio) + '</small>' : '') + '</td><td>' + esc(rot(ITEM_ROT, x.etapa)) + '</td><td>' + esc(x.aula || '-') + '</td></tr>'; })) : '') + (d.manter ? '<p class="nota"><b style="font-weight:500;color:var(--navy)">Manter:</b> ' + esc(d.manter) + '</p>' : ''));
    var nt = (d.notas || []).filter(function (x) { return x.avaliado !== false; });
    if (nt.length) h += secao('Notas por etapa', '', tabela('lista p-fixa', C([['Etapa'], ['Item'], ['Peso', 'n'], ['Nota', 'n']]), nt.slice().sort(function (a, b) { return String(a.etapa) < String(b.etapa) ? -1 : 1; }).map(function (x) { return '<tr><td>' + esc(rot(ITEM_ROT, x.etapa)) + '</td><td>' + esc(rot(ITEM_ROT, x.item)) + '</td><td class="n">' + int(x.peso) + '</td><td class="n"><span class="c-badge ' + corNota(N(x.nota)) + '">' + nota1(N(x.nota)) + '</span></td></tr>'; })));
    return h;
  }
  function vColab() {
    if (colab()) ST.pessoa = minhaPessoa();
    var id = pessoaPadrao(); if (!id) return vazio('Nenhuma pessoa ativa', '');
    if (colab() && id !== minhaPessoa()) return vazio('Seu acesso ainda não está ligado a uma pessoa do time', 'Fale com o gestor.');
    var cl = D.ehCloser[id], s = D.ehSdr[id];
    var abas = [['dia', 'Meu dia'], ['desemp', 'Meu desempenho'], ['comissao', 'Minha comissão']].concat(cl ? [['mcalls', 'Minhas calls']] : []).concat([['rcf', 'RCF']]);
    if (!cl && ST.aba === 'mcalls') ST.aba = 'dia';
    var h = '<div class="painel-cabeca">' + (colab() ? '<div></div>' : seletor('Pessoa', pessoasOp(), id, 'setPessoa')) + cabPessoa(id, DIAS[dataDe(D.hoje).getDay()] + ', ' + ddmm(D.hoje) + '/' + D.hoje.slice(0, 4)) + '</div>';
    h += '<div class="p-abas">' + botoes(abas, ST.aba, 'setAba') + '</div>';
    if (ST.aba === 'desemp') return h + vDesemp(id);
    if (ST.aba === 'comissao') return h + vComissao(id);
    if (ST.aba === 'mcalls') return h + vMinhasCalls(id);
    if (ST.aba === 'rcf') return h + vRCF(cl ? 'closer' : s.cad, id);
    return h + vDia(id);
  }

  /* ======================================================================
     ESTADO, DESENHO E LIGAÇÃO COM O PORTAL
     ====================================================================== */
  var ST = { tela: null, cad: 'closer', pessoa: null, aba: 'dia', wtipo: 'semana', wini: null, dtipo: 'semana', dini: null, cmes: null, cper: 'mes', cde: null, cate: null, callAberta: null, callDet: null };
  function titulo() {
    var t = ctx.titulo, x = TELAS_PP[ST.tela].rotulo;
    if (ST.tela === 'p_daily') { var d = dataDe(D.hoje), m0 = D.hoje.slice(0, 8) + '01', du = uteis(m0, fimDoMes(m0)), dd = du.filter(function (s) { return s <= D.hoje; }).length; t.innerHTML = esc(x) + ' <span class="p-data">' + DIAS[d.getDay()] + ', ' + ddmm(D.hoje) + '/' + D.hoje.slice(0, 4) + (util(D.hoje) ? ' · dia útil ' + dd + ' de ' + du.length : '') + '</span>'; }
    else t.textContent = colab() && TELAS_PP[ST.tela].rotuloColab ? TELAS_PP[ST.tela].rotuloColab : x;
  }
  function desenhar() {
    if (!ctx || !D || !TELAS_PP[ST.tela]) return;
    if (location.hash.replace(/^#\/?/, '') !== ST.tela) return;   // o usuário já foi para outra tela
    campN = 0;
    var f = { p_daily: vDaily, p_weekly: vWeekly, p_um: vUm, p_rcf: function () { return vRCF(); }, p_colab: vColab }[ST.tela], html;
    try { html = f(); } catch (e) { html = '<p class="painel-msg painel-erro">Erro ao montar a tela: ' + esc(e && e.message || e) + '</p>'; if (window.console) console.error(e); }
    titulo();
    ctx.painel.innerHTML = '<div class="pp">' + html + '</div>';
  }
  function abrir(tela, c) {
    ctx = c; sb = c.sb; ST.tela = tela;
    if (tela !== 'p_colab') { ST.callAberta = null; ST.callDet = null; }
    if (!D) c.painel.innerHTML = '<p class="painel-msg">Carregando...</p>';
    carregar().then(desenhar, function (e) { c.painel.innerHTML = '<p class="painel-msg painel-erro">Erro ao carregar: ' + esc((e && e.message) || e) + '</p>'; });
  }
  function irPara(tela) { if (location.hash.replace(/^#\/?/, '') === tela) desenhar(); else location.hash = '#/' + tela; }

  window.PP = {
    abreCamp: function (tr, id) { var ab = tr.getAttribute('aria-expanded') !== 'true'; tr.setAttribute('aria-expanded', ab); Array.prototype.forEach.call(document.querySelectorAll('tr.' + id), function (x) { x.hidden = !ab; }); },
    setWT: function (v) { ST.wtipo = v; ST.wini = null; desenhar(); },
    setWQ: function (v) { ST.wini = v; desenhar(); },
    setDT: function (v) { ST.dtipo = v; ST.dini = null; desenhar(); },
    setPerdaModo: function (v) { ST.perdaModo = v; ST.perdaMotivo = ''; desenharNoLugar('pp-perdas'); },
    setPerdaDia: function (v) { ST.perdaDia = v || null; ST.perdaMotivo = ''; desenharNoLugar('pp-perdas'); },
    setPerdaMotivo: function (v) { ST.perdaMotivo = v; desenharNoLugar('pp-perdas'); },
    analisa: function (el, negId) {
      var liga = el.checked; el.disabled = true;
      var req = liga ? sb.from('perdas_analise').insert({ negocio_id: negId }).select('negocio_id,analisado_por,analisado_em')
                     : sb.from('perdas_analise').delete().eq('negocio_id', negId);
      req.then(function (r) {
        if (r.error && !(liga && r.error.code === '23505')) { el.checked = !liga; el.disabled = false; falhou(r.error); return; }
        if (liga) D.analise[String(negId)] = (r.data && r.data[0]) || { negocio_id: negId, analisado_por: '' }; else delete D.analise[String(negId)];
        desenharNoLugar('pp-perdas');
      });
    },
    setDQ: function (v) { ST.dini = v; desenhar(); },
    setCM: function (v) { ST.cmes = v; desenhar(); },
    setCP: function (v) { ST.cper = v; desenhar(); },
    setCData: function (k, v) { if (k === 'de') ST.cde = v; else ST.cate = v; desenhar(); },
    setCad: function (v) { ST.cad = v; desenhar(); },
    setPessoa: function (v) { ST.pessoa = v; ST.callAberta = null; ST.callDet = null; desenhar(); },
    setAba: function (v) { if (v !== 'mcalls') { ST.callAberta = null; ST.callDet = null; } ST.aba = v; desenhar(); window.scrollTo(0, 0); },
    abrir1a1: function (id) { ST.pessoa = id; irPara('p_um'); },
    abreCall: function (aid, closer) {
      ST.pessoa = String(closer); ST.aba = 'mcalls'; ST.callAberta = aid; ST.callDet = null;
      irPara('p_colab'); window.scrollTo(0, 0);
      sb.rpc('call_detalhe', { p_id: aid }).then(function (r) { if (ST.callAberta !== aid) return; ST.callDet = r.error ? { erro: r.error.message } : (r.data || { erro: 'call não encontrada' }); desenhar(); });
    },
    fechaCall: function () { ST.callAberta = null; ST.callDet = null; desenhar(); },
    // checklist do dia: marcar grava uma linha, desmarcar apaga a linha do dia
    marca: function (el, id, cad, item) {
      var k = id + '|' + item, liga = el.checked; el.disabled = true;
      var req = liga ? sb.from('pessoas_checklist').insert({ cadeira: cad, pessoa_opcao: +id, dia: D.hoje, item: item })
                     : sb.from('pessoas_checklist').delete().eq('pessoa_opcao', +id).eq('dia', D.hoje).eq('item', item);
      req.then(function (r) {
        if (r.error && !(liga && r.error.code === '23505')) { el.checked = !liga; el.disabled = false; falhou(r.error); return; }
        if (liga) D.check[k] = true; else delete D.check[k];
        desenhar();
      });
    },
    combNovo: function (id) {
      var el = document.getElementById('pp-comb-novo'), t = el ? el.value.trim() : ''; if (!t) return;
      el.disabled = true;
      sb.from('pessoas_combinados').insert({ pessoa_opcao: +id, texto: t }).select('id,pessoa_opcao,texto,feito,feito_em,criado_em').then(function (r) {
        if (r.error) { el.disabled = false; falhou(r.error); return; }
        D.comb.push(r.data[0]); desenhar();
        var n = document.getElementById('pp-comb-novo'); if (n) n.focus();
      });
    },
    combFeito: function (cid, feito) {
      var em = feito ? new Date().toISOString() : null;
      sb.from('pessoas_combinados').update({ feito: feito, feito_em: em }).eq('id', cid).then(function (r) {
        if (r.error) { falhou(r.error); desenhar(); return; }
        D.comb.forEach(function (c) { if (c.id === cid) { c.feito = feito; c.feito_em = em; } }); desenhar();
      });
    },
    combExcluir: function (cid) {
      sb.from('pessoas_combinados').update({ excluido_em: new Date().toISOString() }).eq('id', cid).then(function (r) {
        if (r.error) { falhou(r.error); return; }
        D.comb = D.comb.filter(function (c) { return c.id !== cid; }); desenhar();
      });
    }
  };
  function falhou(e) { window.alert('Não consegui gravar: ' + ((e && e.message) || e) + '. Tente de novo.'); }

  // usado pelo app.js (linhas acrescentadas): registra as telas e abre quando a rota for de uma delas
  window.CIC_PESSOAS = {
    telas: function (T) { Object.keys(TELAS_PP).forEach(function (k) { if (!T[k]) T[k] = TELAS_PP[k]; }); },
    tem: function (tela) { return !!TELAS_PP[tela]; },
    limpar: function () { D = null; carregando = null; SF = {}; SF_LOAD = {}; ST.pessoa = null; ST.aba = 'dia'; ST.callAberta = null; ST.callDet = null; },
    abrir: abrir,
    comissaoBloco: comissaoBloco
  };

  // rótulo do grupo "Pilar Pessoas" no menu, antes da primeira tela nova (o app.js monta o menu)
  function rotuloMenu() {
    var menu = document.getElementById('menu'); if (!menu) return;
    var a = menu.querySelector('a[data-tela^="p_"]');
    if (a && !menu.querySelector('.p-grupo')) { var g = document.createElement('div'); g.className = 'p-grupo'; g.textContent = 'Pilar Pessoas'; menu.insertBefore(g, a); }
  }
  function observarMenu() { var menu = document.getElementById('menu'); if (!menu || !window.MutationObserver) return; new MutationObserver(rotuloMenu).observe(menu, { childList: true }); rotuloMenu(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observarMenu); else observarMenu();
})();

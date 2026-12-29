/*
 * CIC Carreira USA · Dashboard de funis (V1)
 * Regras em docs/13-dashboard-funis.md. Base por evento: cada número cai no dia do evento.
 * Fonte: view vw_kpi_dia (dia, funil, tipo) e vw_qualidade no Supabase da operação.
 * Semana e mês: soma dos dias das métricas aditivas; taxas e custos recalculados das somas.
 */
(function () {
  'use strict';

  var BUILD = '2026-12-29c';
  var OP = window.CIC_OPERACAO || {};
  var SIMBOLO = 'M590 0 L0 0 L168 460 L4 920 L595 920 L425 460 Z M550 16 L392 460 L555 904 L106 904 L263 460 L100 16 Z';
  var TELAS = {
    inicio:    { rotulo: 'Início',             desc: 'Meta do mês e ritmo por dia útil, investimento e retorno, funil, evolução e comparativo.', ic: 'inicio' },
    mkt:       { rotulo: 'Desempenho',         desc: 'Equação da receita, custos, qualidade de funis e campanhas, ranking e ciclo, pelos leads que entraram no período.', ic: 'grafico' },
    funil:     { rotulo: 'Funis',              desc: 'Dia a dia, semanas e mês, do marketing ao comercial, e todos os funis lado a lado.', ic: 'funil' },
    eventos:   { rotulo: 'Eventos de pico',    desc: 'Cada evento: captação, metas, funil do evento, pesquisa, canais e comparação entre eventos.', ic: 'evento' },
    // Telas dos closers (doc 34). papeis: quem vê a tela (padrão: só gestor).
    closers:   { rotulo: 'Closers',            desc: 'Metas de cada closer no mês, ritmo atual e o que falta para bater.', ic: 'closers' },
    sdrs:      { rotulo: 'SDRs',               desc: 'Funil de cada SDR (leads, ligações, conversas e agendamentos), atividades no Pipedrive e reativação de base.', ic: 'closers' },
    calls:     { rotulo: 'Análise de Call',              desc: 'Cada call de closer avaliada pela rubrica: nota, pontos fortes e fracos, objeções e o que treinar.', ic: 'alvo' },
    qualidade: { rotulo: 'Qualidade dos dados', desc: 'O que precisa ser corrigido no Pipedrive ou na Meta para os números ficarem certos.', ic: 'qualidade' }
  };
  // Roleplay com IA (doc 47): registrada por assets/roleplay.js
  if (window.CIC_ROLEPLAY) window.CIC_ROLEPLAY.telas(TELAS);
  // Pilar Pessoas (Daily, Weekly, 1:1, RCF e Visão do colaborador): telas novas, só do gestor, registradas por assets/pessoas.js
  if (window.CIC_PESSOAS) window.CIC_PESSOAS.telas(TELAS);
  function rotTela(k) { return papel !== 'gestor' && TELAS[k].rotuloColab ? TELAS[k].rotuloColab : TELAS[k].rotulo; }
  function telasDoPapel() {
    var l = Object.keys(TELAS).filter(function (k) { return (TELAS[k].papeis || ['gestor']).indexOf(papel) >= 0; });
    // Closer e SDR entram pela "Minha tela": ela vem primeiro no menu
    return papel === 'gestor' ? l : l.filter(function (k) { return k === 'p_colab'; }).concat(l.filter(function (k) { return k !== 'p_colab'; }));
  }
  var VISOES = { trafego: 'Tráfego', organico: 'Orgânico', geral: 'Geral' };
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  var $ = function (id) { return document.getElementById(id); };
  var sb = null, usuario = null;
  var papel = 'gestor';       // gestor, closer ou sdr (cic_acessos.papel). Closer e SDR só veem a "Minha tela" (Visão do colaborador da própria pessoa).
  var eu = { closer: null, sdr: null };   // vínculo da pessoa logada (cic_acessos.closer_opcao / sdr_opcao)
  var cfg = { data_inicio: '2026-11-20', fuso: 'America/Sao_Paulo' };
  var funis = [];
  var cache = {};             // mes -> linhas da vw_kpi_dia
  var filtro = { funil: 'todos', visao: 'geral', mes: null };
  // Eventos de pico em "Todos os funis": 'com' soma no total (padrão, doc 17 decisão 6), 'sem' tira do total.
  // O id vem da vw_negocios (pipeline de eventos de pico vira o funil 'eventos-de-pico').
  var FUNIL_EVENTOS = 'eventos-de-pico';
  // 'so' = só eventos de pico (Japa, 28/12): o filtro de funil passa a listar só os eventos. Cada evento é um funil filho
  // (funis.grupo = 'eventos-de-pico', tabela eventos, migration 0038, doc 49).
  var eventosTotal = (function (v) { return v === 'sem' || v === 'so' ? v : 'com'; })(ler('cic-usa-eventos'));
  function ehEvento(id) {
    if (id === FUNIL_EVENTOS) return true;
    for (var i = 0; i < funis.length; i++) if (funis[i].id === id) return funis[i].grupo === FUNIL_EVENTOS;
    return false;
  }
  // Funil fica fora do "Todos os funis" pelo filtro de eventos de pico
  function foraDoTotal(id) { return eventosTotal === 'sem' ? ehEvento(id) : eventosTotal === 'so' ? !ehEvento(id) : false; }
  function modoEvento() { return eventosTotal === 'so' || (filtro.funil !== 'todos' && ehEvento(filtro.funil)); }
  function rotuloTotal() { return eventosTotal === 'sem' ? 'Total (sem eventos de pico)' : eventosTotal === 'so' ? 'Total dos eventos de pico' : 'Total'; }
  var semanasFechadas = {};

  $('build-acesso').textContent = 'build ' + BUILD;
  $('build-cic').textContent = 'build ' + BUILD;
  $('acesso-cliente').textContent = OP.nome || '';
  $('lateral-cliente').textContent = OP.nome || '';

  // ---------- utilidades ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Dica flutuante: qualquer elemento com data-tip (HTML já escapado) mostra o detalhe ao passar o mouse.
  (function () {
    var tip = null;
    document.addEventListener('mouseover', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (!el) { if (tip) tip.style.display = 'none'; return; }
      if (!tip) { tip = document.createElement('div'); tip.className = 'cic-tip'; document.body.appendChild(tip); }
      tip.innerHTML = el.getAttribute('data-tip'); tip.style.display = 'block';
    });
    document.addEventListener('mousemove', function (e) {
      if (!tip || tip.style.display !== 'block') return;
      var x = e.clientX + 14, y = e.clientY + 16;
      if (x + tip.offsetWidth > window.innerWidth - 8) x = e.clientX - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > window.innerHeight - 8) y = e.clientY - tip.offsetHeight - 12;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
  })();
  // Linhas que abrem e fecham: clique em [data-abre="x"] mostra ou esconde as linhas [data-de="x"].
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-abre]') : null;
    if (!el) return;
    var id = el.getAttribute('data-abre'), aberto = !el.classList.contains('aberto');
    el.classList.toggle('aberto', aberto);
    Array.prototype.forEach.call(document.querySelectorAll('[data-de="' + id + '"]'), function (r) { r.classList.toggle('mostra', aberto); });
  });
  function icone(nome) {
    var miolo = (window.CIC_ICONES || {})[nome] || '';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + miolo + '</svg>';
  }
  function ler(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function guardar(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  function usd(v) { return v == null || isNaN(v) ? '-' : 'US$ ' + nf2.format(v); }
  function int(v) { return v == null || isNaN(v) ? '-' : nf0.format(v); }
  function div(a, b) { return (b == null || b === 0 || a == null) ? null : a / b; }
  function pct(v) { return v == null ? '-' : nf1.format(v * 100) + '%'; }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dataDe(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function hojeLocal() {
    // dia de hoje no fuso da operação
    var s = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return s;
  }
  function semanaIso(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var dia = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dia);
    var ini = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - ini) / 86400000 + 1) / 7);
  }
  function nomeFunil(id) {
    if (id === 'todos') return eventosTotal === 'so' ? 'Todos os eventos de pico' : 'Todos os funis';
    var f = funis.filter(function (x) { return x.id === id; })[0];
    return f ? f.nome : id;
  }

  // ---------- acesso ----------
  function mostrarAcesso(view, texto) {
    $('cic').hidden = true;
    $('acesso').hidden = false;
    ['v-login', 'v-esqueci', 'v-senha', 'v-sem-acesso'].forEach(function (v) { $(v).hidden = v !== view; });
    if (view === 'v-login') msg('login-msg', texto || '');
    var foco = $(view).querySelector('input');
    if (foco) setTimeout(function () { foco.focus(); }, 30);
  }
  function msg(id, texto, ok) { var el = $(id); el.textContent = texto || ''; el.classList.toggle('ok', !!ok); }
  function ocupado(id, sim, txt) {
    var b = $(id);
    if (sim) { b.dataset.txt = b.textContent; b.textContent = txt; b.disabled = true; }
    else { b.textContent = b.dataset.txt || b.textContent; b.disabled = false; }
  }
  function traduzErro(e) {
    var m = (e && e.message) || '';
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas. Aguarde alguns minutos.';
    if (/should be different/i.test(m)) return 'A nova senha precisa ser diferente da atual.';
    if (/password should be at least/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
    if (/failed to fetch|network/i.test(m)) return 'Sem conexão com o servidor. Tente de novo.';
    return 'Não deu certo: ' + m;
  }

  $('v-login').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('login-email').value.trim().toLowerCase(), senha = $('login-senha').value;
    if (!email || !senha) { msg('login-msg', 'Preencha e-mail e senha.'); return; }
    ocupado('login-btn', true, 'Entrando...');
    sb.auth.signInWithPassword({ email: email, password: senha }).then(function (r) {
      ocupado('login-btn', false);
      if (r.error) { msg('login-msg', traduzErro(r.error)); return; }
      $('login-senha').value = '';
      entrar(r.data.session);
    });
  });
  $('ir-esqueci').addEventListener('click', function () { $('esqueci-email').value = $('login-email').value; msg('esqueci-msg', ''); mostrarAcesso('v-esqueci'); });
  $('voltar-login').addEventListener('click', function () { mostrarAcesso('v-login'); });
  $('v-esqueci').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = $('esqueci-email').value.trim().toLowerCase();
    if (!email) { msg('esqueci-msg', 'Informe o e-mail.'); return; }
    ocupado('esqueci-btn', true, 'Enviando...');
    sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }).then(function (r) {
      ocupado('esqueci-btn', false);
      if (r.error && /rate limit|too many/i.test(r.error.message || '')) { msg('esqueci-msg', traduzErro(r.error)); return; }
      msg('esqueci-msg', 'Se o e-mail tiver acesso, o link chega em alguns minutos. Confira o spam.', true);
    });
  });
  $('v-senha').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var s1 = $('senha-1').value, s2 = $('senha-2').value;
    if (s1.length < 8) { msg('senha-msg', 'A senha precisa ter pelo menos 8 caracteres.'); return; }
    if (s1 !== s2) { msg('senha-msg', 'As senhas não conferem.'); return; }
    ocupado('senha-btn', true, 'Salvando...');
    sb.auth.updateUser({ password: s1 }).then(function (r) {
      ocupado('senha-btn', false);
      if (r.error) { msg('senha-msg', traduzErro(r.error)); return; }
      sb.auth.getSession().then(function (s) { entrar(s.data.session); });
    });
  });
  function sair() { sb.auth.signOut().then(function () { cache = {}; tudo = null; homeExtra = null; usuario = null; papel = 'gestor'; eu = { closer: null, sdr: null }; if (window.CIC_PESSOAS && window.CIC_PESSOAS.limpar) window.CIC_PESSOAS.limpar(); if (window.CIC_ROLEPLAY) window.CIC_ROLEPLAY.limpar(); mostrarAcesso('v-login'); }); }
  $('btn-sair').addEventListener('click', sair);
  $('sair-sem-acesso').addEventListener('click', sair);

  // ---------- casca ----------
  function montarMenu() {
    $('menu').innerHTML = telasDoPapel().map(function (k) {
      return '<a href="#/' + k + '" data-tela="' + k + '"><span class="ic">' + icone(TELAS[k].ic) + '</span><span class="menu-txt">' + esc(rotTela(k)) + '</span></a>';
    }).join('');
  }
  function aplicaRecolhido(sim) {
    $('lateral').classList.toggle('recolhida', sim);
    $('lat-recolher').textContent = sim ? '›' : '‹';
  }
  $('lat-recolher').addEventListener('click', function () {
    var sim = !$('lateral').classList.contains('recolhida');
    aplicaRecolhido(sim); guardar('cic-usa-menu-recolhido', sim ? '1' : '0');
  });
  $('btn-menu').addEventListener('click', function () {
    var a = $('lateral').classList.toggle('aberta');
    $('btn-menu').setAttribute('aria-expanded', a ? 'true' : 'false');
  });

  function entrar(sessao) {
    usuario = sessao && sessao.user;
    if (!usuario) { mostrarAcesso('v-login'); return; }
    // ter login não basta: o e-mail precisa estar liberado em cic_acessos (igual ao CIC da Martha)
    // gestor: vê tudo (cic_tem_acesso). closer: só a própria tela, pela função closer_mes (migration 0017).
    sb.rpc('cic_tem_acesso').then(function (r) {
      if (!r.error && r.data === true) { papel = 'gestor'; abrirCic(); return; }
      sb.from('cic_acessos').select('papel,ativo,closer_opcao,sdr_opcao').maybeSingle().then(function (a) {
        if (a.error || !a.data || !a.data.ativo || (a.data.papel !== 'closer' && a.data.papel !== 'sdr')) { mostrarAcesso('v-sem-acesso'); return; }
        papel = a.data.papel; eu = { closer: a.data.closer_opcao, sdr: a.data.sdr_opcao };
        abrirCic();
      }, function () { mostrarAcesso('v-sem-acesso'); });
    });
  }

  function abrirCic() {
    $('acesso').hidden = true;
    $('cic').hidden = false;
    $('usuario-nome').textContent = usuario.email || '';
    montarMenu();
    aplicaRecolhido(ler('cic-usa-menu-recolhido') === '1');
    if (papel === 'closer' || papel === 'sdr') {
      // closer e SDR não leem funis nem cic_config (RLS só para gestor): usa os padrões e vai direto para a própria tela
      filtro.mes = hojeLocal().slice(0, 7);
      rota();
      return;
    }
    carregarBase().then(rota, function (e) { painelErro(e); });
  }

  function carregarBase() {
    return Promise.all([
      sb.from('funis').select('id,nome,roda_trafego,ativo,ordem,grupo').order('ordem'),
      sb.from('cic_config').select('chave,valor')
    ]).then(function (rr) {
      if (rr[0].error) throw rr[0].error;
      if (rr[1].error) throw rr[1].error;
      funis = rr[0].data || [];
      (rr[1].data || []).forEach(function (c) { cfg[c.chave] = c.valor; });
      if (!filtro.mes) filtro.mes = hojeLocal().slice(0, 7);
      var f = ler('cic-usa-filtro');
      if (f) { try { var o = JSON.parse(f); filtro.funil = o.funil || filtro.funil; filtro.visao = o.visao || filtro.visao; } catch (e) {} }
    });
  }

  function rota() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    if (/access_token|error_description|type=/.test(h)) h = '';
    if (h === 'visao') { h = 'funil'; history.replaceState(null, '', '#/funil'); }   // Visão geral virou bloco do Funil (19/12)
    var liberadas = telasDoPapel();
    var tela = liberadas.indexOf(h) >= 0 ? h : liberadas[0];
    if (h !== tela) history.replaceState(null, '', '#/' + tela);   // a tela aberta fica no endereço (as telas do Pilar Pessoas conferem o endereço antes de desenhar)
    Array.prototype.forEach.call(document.querySelectorAll('#menu a'), function (a) { a.classList.toggle('ativo', a.dataset.tela === tela); });
    $('tela-titulo').textContent = rotTela(tela);
    $('tela-titulo').classList.remove('ct-call');
    $('tela-desc').textContent = papel !== 'gestor' && TELAS[tela].descColab != null ? TELAS[tela].descColab : TELAS[tela].desc;
    $('lateral').classList.remove('aberta');
    if (tela !== 'calls') callAberta = null;
    if (tela === 'inicio') telaInicio();
    else if (tela === 'funil') telaFunil();
    else if (tela === 'closers') telaClosers();
    else if (tela === 'sdrs') telaSdrs();
    else if (tela === 'mkt') telaMkt();
    else if (tela === 'eventos') telaEventos();
    else if (tela === 'calls') telaCalls();
    else if (window.CIC_ROLEPLAY && window.CIC_ROLEPLAY.tem(tela)) window.CIC_ROLEPLAY.abrir(tela, { sb: sb, painel: $('painel'), papel: papel, eu: eu });
    else if (window.CIC_PESSOAS && window.CIC_PESSOAS.tem(tela)) window.CIC_PESSOAS.abrir(tela, { sb: sb, painel: $('painel'), titulo: $('tela-titulo'), papel: papel, eu: eu });
    else telaQualidade();
  }
  window.addEventListener('hashchange', function () { if (usuario) rota(); });

  function painelMsg(t) { $('painel').innerHTML = '<p class="painel-msg">' + esc(t) + '</p>'; }
  function painelErro(e) { $('painel').innerHTML = '<p class="painel-msg painel-erro">Erro ao carregar: ' + esc((e && e.message) || e) + '</p>'; }

  // ---------- dados ----------
  function limitesMes(mes) {
    var p = mes.split('-'), y = +p[0], m = +p[1];
    var ini = iso(new Date(y, m - 1, 1)), fim = iso(new Date(y, m, 0));
    var d0 = String(cfg.data_inicio || ini), hoje = hojeLocal();
    return { ini: ini > d0 ? ini : d0, fim: fim < hoje ? fim : hoje, iniMes: ini, fimMes: fim };
  }
  function carregarMes(mes) {
    if (cache[mes]) return Promise.resolve(cache[mes]);
    var l = limitesMes(mes);
    return sb.from('vw_kpi_dia').select('*').gte('dia', l.iniMes).lte('dia', l.fimMes).limit(10000).then(function (r) {
      if (r.error) throw r.error;
      cache[mes] = r.data || [];
      return cache[mes];
    });
  }
  var ADITIVOS = ['verba', 'impressoes', 'cliques', 'page_views', 'optin', 'mql', 'sql', 'agendadas', 'realizadas', 'vendas', 'faturamento', 'cash', 'opp', 'noshow', 'pesquisa', 'ao_vivo', 'aplicacao', 'sinal'];
  function zerado() {
    var b = { pv_tem: false, vendas_pago: 0, fat_pago: 0 };
    ADITIVOS.forEach(function (k) { b[k] = 0; });
    return b;
  }
  // Soma as linhas de um conjunto de dias, respeitando funil e visão
  function somar(linhas, dias, funil, visao) {
    var b = zerado(), set = {};
    dias.forEach(function (d) { set[d] = 1; });
    linhas.forEach(function (r) {
      if (!set[r.dia]) return;
      if (funil !== 'todos' && r.funil_id !== funil) return;
      if (funil === 'todos' && foraDoTotal(r.funil_id)) return;
      var pago = r.tipo === 'trafego';
      if (pago) {
        b.verba += +r.verba || 0; b.impressoes += +r.impressoes || 0; b.cliques += +r.cliques || 0;
        if (r.page_views != null) { b.page_views += +r.page_views; b.pv_tem = true; }
        b.vendas_pago += +r.vendas || 0; b.fat_pago += +r.faturamento || 0;
      }
      if (visao === 'trafego' && !pago) return;
      if (visao === 'organico' && pago) return;
      ['optin', 'mql', 'sql', 'agendadas', 'realizadas', 'vendas', 'faturamento', 'cash', 'opp', 'noshow', 'pesquisa', 'ao_vivo', 'aplicacao', 'sinal'].forEach(function (k) { b[k] += +r[k] || 0; });
      if (r.noshow != null) b.noshow_tem = true;
      if (r.opp != null) b.opp_tem = true;
    });
    if (visao === 'organico') { b.verba = b.impressoes = b.cliques = b.page_views = 0; b.pv_tem = false; }
    return b;
  }

  // Linhas da grade, na ordem da planilha de referência. tipo: midia (some no Orgânico), custo (some no Orgânico)
  var LINHAS = [
    { sec: 'Mídia' },
    { rot: 'Verba', tipo: 'midia', v: function (b) { return usd(b.verba); } },
    { rot: 'Impressões', tipo: 'midia', v: function (b) { return int(b.impressoes); } },
    { rot: 'Cliques no link', tipo: 'midia', v: function (b) { return int(b.cliques); } },
    { rot: 'Page Views', tipo: 'midia', v: function (b) { return b.pv_tem ? int(b.page_views) : 'sem dado'; } },
    { sec: 'Funil' },
    { rot: 'Optin', v: function (b) { return int(b.optin); }, forte: true },
    // Só com evento de pico no filtro (Japa, 28/12). Conta pelo campo "Sim" do Pipedrive, no dia em que virou Sim (doc 49).
    { rot: 'Pesquisa respondida', ev: true, v: function (b) { return int(b.pesquisa); } },
    { rot: 'Participou ao vivo', ev: true, v: function (b) { return int(b.ao_vivo); } },
    { rot: 'Aplicação', ev: true, v: function (b) { return int(b.aplicacao); } },
    { rot: 'Sinal pago', ev: true, v: function (b) { return int(b.sinal); } },
    { rot: 'MQL', v: function (b) { return int(b.mql); } },
    { rot: 'SQL', v: function (b) { return int(b.sql); } },
    { rot: 'Call Agendada', v: function (b) { return int(b.agendadas); } },
    { rot: 'Call Realizada', v: function (b) { return int(b.realizadas); } },
    { rot: 'No-show', v: function (b) { return b.noshow_tem ? int(b.noshow) : 'sem dado'; } },
    { rot: 'Vendas', v: function (b) { return int(b.vendas); }, forte: true },
    { rot: 'Faturamento', v: function (b) { return usd(b.faturamento); } },
    { rot: 'Cash Collected', v: function (b) { return usd(b.cash); } },
    { rot: '% coletado', v: function (b) { return pct(div(b.cash, b.faturamento)); } },
    { sec: '% de passagem', dica: true },
    { rot: 'CTR', tipo: 'midia', v: function (b) { return pct(div(b.cliques, b.impressoes)); } },
    { rot: 'Connect Rate', tipo: 'midia', v: function (b) { return b.pv_tem ? pct(div(b.page_views, b.cliques)) : 'sem dado'; } },
    { rot: 'Conversão da página', tipo: 'midia', v: function (b) { return b.pv_tem ? pct(div(b.optin, b.page_views)) : 'sem dado'; } },
    { rot: 'Pesquisa / Optin', ev: true, v: function (b) { return pct(div(b.pesquisa, b.optin)); } },
    { rot: 'Ao vivo / Optin', ev: true, v: function (b) { return pct(div(b.ao_vivo, b.optin)); } },
    { rot: 'Aplicação / Ao vivo', ev: true, v: function (b) { return pct(div(b.aplicacao, b.ao_vivo)); } },
    { rot: 'Sinal pago / Aplicação', ev: true, v: function (b) { return pct(div(b.sinal, b.aplicacao)); } },
    { rot: 'MQL / Optin', v: function (b) { return pct(div(b.mql, b.optin)); } },
    { rot: 'SQL / Optin', v: function (b) { return pct(div(b.sql, b.optin)); } },
    { rot: 'Agendamentos / MQL', v: function (b) { return pct(div(b.agendadas, b.mql)); } },
    { rot: 'Show up', v: function (b) { return pct(div(b.realizadas, b.agendadas)); } },
    { rot: 'No-show / Agendadas', v: function (b) { return b.noshow_tem ? pct(div(b.noshow, b.agendadas)) : 'sem dado'; } },
    { rot: 'Conversão de venda', v: function (b) { return pct(div(b.vendas, b.realizadas)); } },
    { sec: 'Custos' },
    { rot: 'CPC', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.cliques)); } },
    { rot: 'CPL', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.optin)); } },
    { rot: 'Custo por MQL', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.mql)); } },
    { rot: 'Custo por SQL', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.sql)); } },
    { rot: 'Custo Call Agendada', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.agendadas)); } },
    { rot: 'Custo Call Realizada', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.realizadas)); } },
    { rot: 'CAC Ads (só vendas pagas)', tipo: 'custo', v: function (b) { return usd(div(b.verba, b.vendas_pago)); } },
    { rot: 'Ticket médio', v: function (b) { return usd(div(b.faturamento, b.vendas)); } },
    { rot: 'ROAS (só faturamento pago)', tipo: 'custo', v: function (b) { return b.verba ? nf2.format(b.fat_pago / b.verba) + 'x' : '-'; } },
    { rot: 'CAC geral (todas as vendas)', tipo: 'custo', soGeral: true, v: function (b) { return usd(div(b.verba, b.vendas)); } },
    { rot: 'ROAS geral (todo o faturamento)', tipo: 'custo', soGeral: true, v: function (b) { return b.verba ? nf2.format(b.faturamento / b.verba) + 'x' : '-'; } }
  ];

  // ---------- seletores ----------
  function opcoesMes() {
    var d0 = String(cfg.data_inicio || '2026-11-20').slice(0, 7), hoje = hojeLocal().slice(0, 7), out = [];
    var p = d0.split('-'), y = +p[0], m = +p[1];
    while ((y + '-' + String(m).padStart(2, '0')) <= hoje) {
      out.push(y + '-' + String(m).padStart(2, '0'));
      m++; if (m > 12) { m = 1; y++; }
    }
    return out.reverse();
  }
  function rotuloMes(mes) { var p = mes.split('-'); return MESES[+p[1] - 1] + ' de ' + p[0]; }
  function seletorEventos(sempre) {
    if ((!sempre && filtro.funil !== 'todos' && !ehEvento(filtro.funil)) || !funis.some(function (f) { return ehEvento(f.id); })) return '';
    return '<label class="seletor">Eventos de pico <select id="f-eventos">' +
      '<option value="com"' + (eventosTotal === 'com' ? ' selected' : '') + '>Somar no total</option>' +
      '<option value="sem"' + (eventosTotal === 'sem' ? ' selected' : '') + '>Tirar do total</option>' +
      '<option value="so"' + (eventosTotal === 'so' ? ' selected' : '') + '>Só eventos de pico</option></select></label>';
  }
  // Filtro de funil em ordem alfabética (Japa, 19/12). Os baldes técnicos (ordem >= 900: Sem origem,
  // Outras origens, Sem funil) não são funis de verdade e ficam no fim, na ordem do cadastro.
  // Com "Só eventos de pico", lista só os eventos. O funil pai (negócio de evento sem evento cadastrado) é balde.
  function funisAZ() {
    if (eventosTotal === 'so') return funis.filter(function (f) { return f.grupo === FUNIL_EVENTOS && f.id !== FUNIL_EVENTOS; });
    var reais = funis.filter(function (f) { return (+f.ordem || 0) < 900 && f.id !== FUNIL_EVENTOS; });
    var baldes = funis.filter(function (f) { return (+f.ordem || 0) >= 900 || f.id === FUNIL_EVENTOS; });
    reais = reais.slice().sort(function (a, b) { return String(a.nome).localeCompare(String(b.nome), 'pt-BR', { sensitivity: 'base' }); });
    return reais.concat(baldes);
  }
  function selectFunil() {
    return '<label class="seletor">Funil <select id="f-funil"><option value="todos">' + (eventosTotal === 'so' ? 'Todos os eventos' : 'Todos os funis') + '</option>' +
      funisAZ().map(function (f) { return '<option value="' + esc(f.id) + '"' + (filtro.funil === f.id ? ' selected' : '') + '>' + esc(f.nome) + '</option>'; }).join('') + '</select></label>';
  }
  function selects(comFunil, eventosSempre) {
    var h = '<div class="filtros">';
    if (comFunil) {
      h += selectFunil();
    }
    h += seletorEventos(eventosSempre || !comFunil);
    h += '<label class="seletor">Visão <select id="f-visao">' + Object.keys(VISOES).map(function (k) {
      return '<option value="' + k + '"' + (filtro.visao === k ? ' selected' : '') + '>' + VISOES[k] + '</option>'; }).join('') + '</select></label>';
    h += '<label class="seletor">Mês <select id="f-mes">' + opcoesMes().map(function (m) {
      return '<option value="' + m + '"' + (filtro.mes === m ? ' selected' : '') + '>' + rotuloMes(m) + '</option>'; }).join('') + '</select></label>';
    return h + '</div>';
  }
  function ligarSelects(render) {
    var fe = $('f-eventos');
    if (fe) fe.addEventListener('change', function () {
      eventosTotal = fe.value; guardar('cic-usa-eventos', eventosTotal);
      if (eventosTotal === 'so' && filtro.funil !== 'todos' && !ehEvento(filtro.funil)) { filtro.funil = 'todos'; guardar('cic-usa-filtro', JSON.stringify({ funil: filtro.funil, visao: filtro.visao })); }
      render();
    });
    ['f-funil', 'f-visao', 'f-mes'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.addEventListener('change', function () {
        if (id === 'f-funil') filtro.funil = el.value;
        if (id === 'f-visao') filtro.visao = el.value;
        if (id === 'f-mes') filtro.mes = el.value;
        guardar('cic-usa-filtro', JSON.stringify({ funil: filtro.funil, visao: filtro.visao }));
        render();
      });
    });
  }

  function diasDoPeriodo(mes) {
    var l = limitesMes(mes), out = [];
    if (l.ini > l.fim) return out;
    for (var d = dataDe(l.ini); iso(d) <= l.fim; d.setDate(d.getDate() + 1)) out.push(iso(d));
    return out;
  }

  // ---------- tela Início (Home) · doc 17 ----------
  // Indicadores da Home: um lugar só, usado nos cards, no comparativo e (quando existir) nas referências e metas.
  // sentido: 'menor' = quanto menor melhor (custos); 'maior' = quanto maior melhor; 'neutro' = sem juízo (verba).
  // fmt: usd | int | pct | x. midia/custo: some na visão Orgânico.
  var KPIS = {
    verba:      { rot: 'Verba', fmt: 'usd', sentido: 'neutro', midia: true, v: function (b) { return b.verba; } },
    cpl:        { rot: 'CPL', fmt: 'usd', sentido: 'menor', custo: true, v: function (b) { return div(b.verba, b.optin); } },
    custo_mql:  { rot: 'Custo por MQL', fmt: 'usd', sentido: 'menor', custo: true, v: function (b) { return div(b.verba, b.mql); } },
    custo_sql:  { rot: 'Custo por SQL', fmt: 'usd', sentido: 'menor', custo: true, v: function (b) { return div(b.verba, b.sql); } },
    custo_real: { rot: 'Custo por Call Realizada', fmt: 'usd', sentido: 'menor', custo: true, v: function (b) { return div(b.verba, b.realizadas); } },
    cac:        { rot: 'CAC Ads', fmt: 'usd', sentido: 'menor', custo: true, dica: 'só vendas de origem paga', v: function (b) { return div(b.verba, b.vendas_pago); } },
    roas:       { rot: 'ROAS Ads', fmt: 'x', sentido: 'maior', custo: true, dica: 'só faturamento de origem paga', v: function (b) { return div(b.fat_pago, b.verba); } },
    // 04/12 (Matheus): na visão Geral também aparecem CAC e ROAS gerais (verba contra todas as vendas, pagas e orgânicas)
    cac_geral:  { rot: 'CAC geral', fmt: 'usd', sentido: 'menor', custo: true, soGeral: true, dica: 'verba ÷ todas as vendas', v: function (b) { return div(b.verba, b.vendas); } },
    roas_geral: { rot: 'ROAS geral', fmt: 'x', sentido: 'maior', custo: true, soGeral: true, dica: 'todo o faturamento ÷ verba', v: function (b) { return div(b.faturamento, b.verba); } },
    ctr:        { rot: 'CTR', fmt: 'pct', sentido: 'maior', midia: true, v: function (b) { return div(b.cliques, b.impressoes); } },
    connect:    { rot: 'Connect Rate', fmt: 'pct', sentido: 'maior', midia: true, v: function (b) { return b.pv_tem ? div(b.page_views, b.cliques) : null; } },
    conv_pg:    { rot: 'Conversão da página', fmt: 'pct', sentido: 'maior', midia: true, v: function (b) { return b.pv_tem ? div(b.optin, b.page_views) : null; } },
    mql_optin:  { rot: 'MQL / Optin', fmt: 'pct', sentido: 'maior', v: function (b) { return div(b.mql, b.optin); } },
    sql_optin:  { rot: 'SQL / Optin', fmt: 'pct', sentido: 'maior', v: function (b) { return div(b.sql, b.optin); } },
    show_up:    { rot: 'Show up', fmt: 'pct', sentido: 'maior', v: function (b) { return div(b.realizadas, b.agendadas); } },
    conv_venda: { rot: 'Conversão de venda', fmt: 'pct', sentido: 'maior', v: function (b) { return div(b.vendas, b.realizadas); } },
    optin:      { rot: 'Lead (optin)', fmt: 'int', sentido: 'maior', v: function (b) { return b.optin; } },
    mql:        { rot: 'MQL', fmt: 'int', sentido: 'maior', v: function (b) { return b.mql; } },
    sql:        { rot: 'SQL', fmt: 'int', sentido: 'maior', v: function (b) { return b.sql; } },
    agendadas:  { rot: 'Call Agendada', fmt: 'int', sentido: 'maior', v: function (b) { return b.agendadas; } },
    realizadas: { rot: 'Call Realizada', fmt: 'int', sentido: 'maior', v: function (b) { return b.realizadas; } },
    // 04/12 (Matheus): no-show pelo campo Reunião Realizada = Noshow, no dia da reunião
    noshow:     { rot: 'No-show', fmt: 'int', sentido: 'menor', v: function (b) { return b.noshow_tem ? b.noshow : null; } },
    noshow_tx:  { rot: 'No-show / Agendadas', fmt: 'pct', sentido: 'menor', v: function (b) { return b.noshow_tem ? div(b.noshow, b.agendadas) : null; } },
    opp:        { rot: 'OPP', fmt: 'int', sentido: 'maior', v: function (b) { return b.opp_tem ? b.opp : null; } },
    vendas:     { rot: 'Vendas', fmt: 'int', sentido: 'maior', v: function (b) { return b.vendas; } },
    faturamento:{ rot: 'Faturamento', fmt: 'usd', sentido: 'maior', v: function (b) { return b.faturamento; } },
    cash:       { rot: 'Cash Collected', fmt: 'usd', sentido: 'maior', v: function (b) { return b.cash; } },
    ticket:     { rot: 'Ticket médio', fmt: 'usd', sentido: 'maior', v: function (b) { return div(b.faturamento, b.vendas); } }
  };
  var HOME_COLUNAS = [
    { titulo: 'Custo por etapa', sub: 'Quanto custou cada passo do funil', kpis: ['cpl', 'custo_mql', 'custo_sql', 'custo_real', 'cac', 'cac_geral'], soMidia: true },
    { titulo: 'Taxa de passagem', sub: 'Conversão entre as etapas', kpis: ['ctr', 'connect', 'conv_pg', 'mql_optin', 'sql_optin', 'show_up', 'noshow_tx', 'conv_venda'] },
    { titulo: 'Volume comercial', sub: 'Quantidade em cada etapa', kpis: ['optin', 'mql', 'sql', 'agendadas', 'realizadas', 'noshow', 'opp', 'vendas'] }
  ];
  var HOME_COMPARATIVO = ['verba', 'optin', 'mql', 'sql', 'agendadas', 'realizadas', 'noshow', 'opp', 'vendas', 'faturamento', 'cash', 'show_up', 'conv_venda', 'cpl', 'cac', 'cac_geral', 'roas', 'roas_geral'];
  var HOME_SERIES = [
    { kpi: 'vendas', rot: 'Vendas' }, { kpi: 'optin', rot: 'Leads (optin)' }, { kpi: 'faturamento', rot: 'Faturamento' }
  ];
  var homeExtra = null;    // { refs, metas, qualidade }
  var tudo = null;         // { chave, linhas }: vw_kpi_dia na janela da Início
  var comparar = ler('cic-usa-comparar') || 'mes';

  function fmtKpi(k, v) {
    if (v == null || (typeof v === 'number' && !isFinite(v))) return '-';
    var f = KPIS[k].fmt;
    if (f === 'usd') return usd(v);
    if (f === 'pct') return pct(v);
    if (f === 'x') return nf2.format(v) + 'x';
    return int(v);
  }
  // variação: % para números e custos; pontos percentuais para taxas
  function variacao(k, atual, ant) {
    if (atual == null || ant == null) return null;
    var f = KPIS[k].fmt;
    if (f === 'pct') return { txt: (atual - ant >= 0 ? '+' : '') + nf1.format((atual - ant) * 100) + ' p.p.', d: atual - ant };
    if (!ant) return null;
    var d = (atual - ant) / Math.abs(ant);
    return { txt: (d >= 0 ? '+' : '') + nf0.format(d * 100) + '%', d: d };
  }
  function classeVar(k, d) {
    if (d == null || Math.abs(d) < 0.0005) return 'v-igual';
    var s = KPIS[k].sentido;
    if (s === 'neutro') return 'v-neutro';
    return ((d > 0) === (s === 'maior')) ? 'v-bom' : 'v-ruim';
  }
  // semáforo: só existe se houver referência cadastrada (tabela kpi_referencias)
  function semaforo(k, v, funil) {
    if (v == null || !homeExtra || !homeExtra.refs.length) return '';
    var r = homeExtra.refs.filter(function (x) { return x.kpi === k && x.funil_id === funil; })[0] ||
            homeExtra.refs.filter(function (x) { return x.kpi === k && x.funil_id == null; })[0];
    if (!r) return '';
    var menor = r.sentido === 'menor_melhor';
    if (menor ? v <= +r.bom : v >= +r.bom) return 's-bom';
    if (menor ? v <= +r.aceitavel : v >= +r.aceitavel) return 's-ok';
    return 's-ruim';
  }
  function refTexto(k, funil) {
    if (!homeExtra || !homeExtra.refs.length) return '';
    var r = homeExtra.refs.filter(function (x) { return x.kpi === k && (x.funil_id === funil || x.funil_id == null); })[0];
    if (!r) return '';
    return 'Ref.: ' + (r.sentido === 'menor_melhor' ? '< ' : '> ') + fmtKpi(k, +r.bom);
  }

  // A Início só usa o mês escolhido, o mês anterior e as últimas 8 semanas (ou os últimos 14 dias).
  // Carregar só essa janela mantém a consulta rápida conforme o histórico cresce (19/12: o histórico
  // inteiro estourava o limite de 8 s do banco).
  function janelaInicio() {
    var d0 = String(cfg.data_inicio || '2026-11-20'), hoje = hojeLocal();
    var semanas = dataDe(hoje); semanas.setDate(semanas.getDate() - 7 * 8);
    var ini = mesAnterior(filtro.mes) + '-01';
    if (iso(semanas) < ini) ini = iso(semanas);
    if (ini < d0) ini = d0;
    var fim = limitesMes(filtro.mes).fimMes;
    if (fim < hoje) fim = hoje;
    return { ini: ini, fim: fim };
  }
  function carregarTudo() {
    var j = janelaInicio(), chave = j.ini + '|' + j.fim;
    if (tudo && tudo.chave === chave) return Promise.resolve(tudo.linhas);
    return sb.from('vw_kpi_dia').select('*').gte('dia', j.ini).lte('dia', j.fim).limit(50000).then(function (r) {
      if (r.error) throw r.error;
      tudo = { chave: chave, linhas: r.data || [] };
      return tudo.linhas;
    });
  }
  function carregarExtra() {
    if (homeExtra) return Promise.resolve(homeExtra);
    // tabelas novas (migration 0008): se ainda não existirem, a Home funciona sem elas
    var seguro = function (q) { return q.then(function (r) { return r.error ? [] : (r.data || []); }, function () { return []; }); };
    return Promise.all([
      seguro(sb.from('kpi_referencias').select('kpi,funil_id,sentido,bom,aceitavel')),
      seguro(sb.from('metas').select('mes,kpi,funil_id,valor')),
      sb.from('vw_qualidade').select('alerta', { count: 'exact', head: true }).then(function (r) { return r.error ? null : r.count; }, function () { return null; })
    ]).then(function (rr) { homeExtra = { refs: rr[0], metas: rr[1], qualidade: rr[2] }; return homeExtra; });
  }

  function diasEntre(ini, fim) {
    var out = [];
    if (ini > fim) return out;
    for (var d = dataDe(ini); iso(d) <= fim; d.setDate(d.getDate() + 1)) out.push(iso(d));
    return out;
  }
  function mesAnterior(mes) { var p = mes.split('-'), y = +p[0], m = +p[1] - 1; if (m < 1) { m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); }
  function dm(s) { var p = s.split('-'); return p[2] + '/' + p[1]; }
  // período atual e de comparação
  function periodos() {
    var d0 = String(cfg.data_inicio || '2026-11-20'), hoje = hojeLocal();
    if (comparar === '7d') {
      var h = dataDe(hoje), a = new Date(h); a.setDate(a.getDate() - 6);
      var b = new Date(a); b.setDate(b.getDate() - 1); var c = new Date(b); c.setDate(c.getDate() - 6);
      var atual = diasEntre(iso(a) < d0 ? d0 : iso(a), hoje);
      var ant = diasEntre(iso(c) < d0 ? d0 : iso(c), iso(b));
      return { atual: atual, ant: ant, rotAtual: 'Últimos 7 dias', rotAnt: '7 dias anteriores',
               curto: ['7 dias ant.', 'últ. 7 dias'], parcial: ant.length < 7 };
    }
    var mes = filtro.mes, ma = mesAnterior(mes);
    var atualM = diasDoPeriodo(mes), antM = ma.slice(0, 7) >= d0.slice(0, 7) ? diasDoPeriodo(ma) : [];
    var lm = limitesMes(mes), la = limitesMes(ma);
    var parcialAtual = lm.fim < lm.fimMes || lm.ini > lm.iniMes, parcialAnt = !antM.length || la.ini > la.iniMes;
    return { atual: atualM, ant: antM, rotAtual: rotuloMes(mes), rotAnt: rotuloMes(ma),
             curto: [rotuloMes(ma).split(' ')[0].slice(0, 3).toUpperCase() + '/' + ma.slice(2, 4), rotuloMes(mes).split(' ')[0].slice(0, 3).toUpperCase() + '/' + mes.slice(2, 4)],
             parcial: parcialAtual || parcialAnt, parcialAtual: parcialAtual, parcialAnt: parcialAnt, mesAnt: ma };
  }

  function seletoresInicio() {
    var h = '<div class="filtros">';
    h += selectFunil();
    h += seletorEventos();
    h += '<label class="seletor">Visão <select id="f-visao">' + Object.keys(VISOES).map(function (k) {
      return '<option value="' + k + '"' + (filtro.visao === k ? ' selected' : '') + '>' + VISOES[k] + '</option>'; }).join('') + '</select></label>';
    h += '<label class="seletor">Período <select id="f-comparar">' +
      '<option value="mes"' + (comparar === 'mes' ? ' selected' : '') + '>Mês, contra o mês anterior</option>' +
      '<option value="7d"' + (comparar === '7d' ? ' selected' : '') + '>Últimos 7 dias, contra os 7 anteriores</option></select></label>';
    if (comparar === 'mes') h += '<label class="seletor">Mês <select id="f-mes">' + opcoesMes().map(function (m) {
      return '<option value="' + m + '"' + (filtro.mes === m ? ' selected' : '') + '>' + rotuloMes(m) + '</option>'; }).join('') + '</select></label>';
    return h + '</div>';
  }

  // gráfico de linha simples (SVG) para a evolução semanal
  function graficoSemanal(pontos, k, meta) {
    var W = 360, H = 150, pe = 28, pd = 34, pt = 24, pb = 24;
    var vals = pontos.map(function (p) { return p.v || 0; });
    var metas = Array.isArray(meta) ? meta : pontos.map(function () { return meta || null; });
    var max = Math.max.apply(null, vals.concat(metas.filter(function (v) { return v != null; })).concat([1]));
    var x = function (i) { return pontos.length === 1 ? (W / 2) : pe + i * (W - pe - pd) / (pontos.length - 1); };
    var y = function (v) { return pt + (H - pt - pb) * (1 - v / max); };
    var linha = pontos.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v || 0).toFixed(1); }).join(' ');
    var area = linha + ' L' + x(pontos.length - 1).toFixed(1) + ' ' + (H - pb) + ' L' + x(0).toFixed(1) + ' ' + (H - pb) + ' Z';
    var g = '<svg class="grafico h-graf" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(KPIS[k].rot) + ' por semana">';
    g += '<line class="g-grade" x1="' + pe + '" x2="' + (W - pd) + '" y1="' + (H - pb) + '" y2="' + (H - pb) + '"/>';
    // meta semana a semana: degrau centrado em cada ponto (semanas sem meta ficam sem linha)
    var passo = pontos.length > 1 ? (W - pe - pd) / (pontos.length - 1) : (W - pe - pd);
    var ultMeta = null;
    metas.forEach(function (mv, i) {
      if (mv == null) return;
      var x1 = Math.max(pe, x(i) - passo / 2), x2 = Math.min(W - pd, x(i) + passo / 2);
      g += '<line class="h-meta" x1="' + x1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y1="' + y(mv).toFixed(1) + '" y2="' + y(mv).toFixed(1) + '"/>';
      ultMeta = i;
    });
    if (ultMeta != null) g += '<text class="g-eixo" x="' + (W - pd + 4) + '" y="' + (y(metas[ultMeta]) + 4) + '">meta</text>';
    g += '<path class="h-area" d="' + area + '"/><path class="h-linha" d="' + linha + '"/>';
    pontos.forEach(function (p, i) {
      g += '<circle class="h-ponto' + (p.parcial ? ' parcial' : '') + '" cx="' + x(i) + '" cy="' + y(p.v || 0) + '" r="4"/>';
      g += '<text class="h-rot" x="' + x(i) + '" y="' + (y(p.v || 0) - 9) + '" text-anchor="middle">' + esc(k === 'faturamento' ? 'US$ ' + nf0.format(p.v || 0) : int(p.v || 0)) + '</text>';
      g += '<text class="g-eixo" x="' + x(i) + '" y="' + (H - 7) + '" text-anchor="middle">S' + p.n + (p.parcial ? '*' : '') + '</text>';
    });
    return g + '</svg>';
  }

  // Dias úteis (19/12): mesma regra da tela Closers (closer_mes_core): segunda a sexta, menos os dias de
  // cic_config.dias_nao_uteis (hoje 25/12 e 01/01). A meta do mês é dividida pelos dias úteis do mês.
  function diaUtil(d) {
    var dow = dataDe(d).getDay();
    if (dow === 0 || dow === 6) return false;
    var nao = Array.isArray(cfg.dias_nao_uteis) ? cfg.dias_nao_uteis.map(String) : [];
    return nao.indexOf(d) < 0;
  }
  function uteisEntre(ini, fim) { return ini > fim ? [] : diasEntre(ini, fim).filter(diaUtil); }
  // meta de um kpi para uma lista de dias: soma, dia útil a dia útil, a meta do mês daquele dia ÷ dias úteis do mês.
  // null quando nenhum dos dias tem meta.
  function metaDosDias(metas, kpi, funil, dias) {
    var total = 0, achou = false, cache = {};
    dias.forEach(function (d) {
      var m = d.slice(0, 7);
      if (!(m in cache)) {
        var mt = metas.filter(function (x) { return x.kpi === kpi && x.mes === m + '-01' && (x.funil_id || 'todos') === funil; })[0];
        var lm = limitesMes(m);
        cache[m] = mt ? +mt.valor / (uteisEntre(m + '-01', lm.fimMes).length || 1) : null;
      }
      if (cache[m] != null) { achou = true; if (diaUtil(d)) total += cache[m]; }
    });
    return achou ? total : null;
  }

  // Bloco da meta no topo da Início (Japa, 19/12). Sempre a meta do total da empresa: todos os funis,
  // visão Geral e com eventos de pico, qualquer que seja o filtro. Ordem: painel azul (faturamento,
  // meta, falta, ideal, ritmos, projeção e cash), gráfico de linhas por dia útil (igual ao da tela
  // Closers), régua de progresso e funil reverso. Dias úteis: diaUtil() (mesma regra da tela Closers).
  function blocoMetaHtml(linhas, ex, mesMeta, visao, funil) {
    var evGuard = eventosTotal; eventosTotal = 'com';
    try {
      var mesM = mesMeta.slice(0, 7), lmM = limitesMes(mesM);
      var hojeM = hojeLocal(), fimFeito = hojeM < lmM.fimMes ? hojeM : lmM.fimMes;
      var diasFeitos = uteisEntre(lmM.ini, fimFeito).length;
      var diasTotal = uteisEntre(lmM.ini, lmM.fimMes).length;
      var diasRest = Math.max(0, diasTotal - diasFeitos);
      var metasMes = ex.metas.filter(function (m) { return m.mes === mesMeta && !m.funil_id; });
      var metaFat = metasMes.filter(function (m) { return m.kpi === 'faturamento'; })[0];
      var Mm = somar(linhas, diasDoPeriodo(mesM), 'todos', 'geral');
      var real = Mm.faturamento, alvo = metaFat ? +metaFat.valor : null;
      var filtrado = funil !== 'todos' || visao !== 'geral' || evGuard === 'sem';
      var h = '<section class="h-meta-sec">';

      // painel azul
      var cab = 'Faturamento de ' + rotuloMes(mesM).split(' de ')[0];
      var subDias = diasTotal ? 'dia útil ' + Math.min(diasFeitos, diasTotal) + ' de ' + diasTotal + (diasRest ? ', faltam ' + diasRest : '') : '';
      var minis = [];
      if (alvo) {
        var at = real / alvo, ideal = diasTotal ? alvo * diasFeitos / diasTotal : null;
        var proj = diasRest && diasFeitos ? real / diasFeitos * diasTotal : null;
        var ritmo = diasFeitos ? real / diasFeitos : null, precisa = diasRest && alvo > real ? (alvo - real) / diasRest : null;
        minis.push(['Falta para a meta', alvo > real ? usd(alvo - real) : 'Meta batida', nf0.format(at * 100) + '% atingido']);
        if (ideal != null && diasRest) minis.push(['Ideal até hoje', usd(ideal), real >= ideal ? 'adiantado em ' + usd(real - ideal) : 'atrasado em ' + usd(ideal - real), real >= ideal ? 'bom' : 'ruim']);
        if (ritmo != null && diasRest) minis.push(['Ritmo atual', usd(ritmo) + ' <small>/ dia útil</small>', 'meta: ' + usd(alvo / diasTotal) + ' por dia útil']);
        if (precisa != null) minis.push(['Precisa até o fim', usd(precisa) + ' <small>/ dia útil</small>', diasRest + ' dia' + (diasRest > 1 ? 's' : '') + ' úte' + (diasRest > 1 ? 'is' : 'il') + ' restante' + (diasRest > 1 ? 's' : '')]);
        if (proj != null) minis.push(['Projeção do mês', usd(proj), nf0.format(proj / alvo * 100) + '% da meta no ritmo atual']);
      }
      minis.push(['Cash Collected', usd(Mm.cash), Mm.faturamento ? pct(div(Mm.cash, Mm.faturamento)) + ' do faturamento' : '']);
      h += '<div class="h-destaque h-meta-painel"><div class="h-dest-esq"><div class="h-dest-rot">' + esc(cab) + '</div><div class="h-dest-val">' + esc(usd(real)) + '</div>' +
        '<div class="h-dest-sub">' + (alvo ? 'de ' + esc(usd(alvo)) + ' de meta · ' : 'Meta do mês não definida · ') + esc(subDias) + '</div>' +
        (alvo ? '<div class="regua-trilho h-meta-trilho"><div class="regua-feito" style="width:' + Math.min(100, Math.round(real / alvo * 100)) + '%"></div></div>' : '') + '</div>' +
        '<div class="h-dest-dir">' + minis.map(function (m) {
          return '<div class="h-mini"><span class="h-mini-rot">' + esc(m[0]) + '</span><span class="h-mini-val">' + m[1] + '</span>' + (m[2] ? '<span class="h-mini-sub' + (m[3] ? ' ' + m[3] : '') + '">' + esc(m[2]) + '</span>' : '') + '</div>';
        }).join('') + '</div></div>';
      if (filtrado) h += '<p class="nota h-meta-aviso">A meta é sempre do total da empresa (todos os funis, visão Geral, com eventos de pico). Os filtros valem do bloco "Investimento e retorno" para baixo.</p>';

      if (alvo) {
        // gráfico de linhas por dia útil: o que entra em sábado, domingo ou feriado conta no dia útil anterior
        var rows = [], ultimoUtil = null, porDia = {};
        diasEntre(lmM.ini, lmM.fimMes).forEach(function (d) { porDia[d] = 0; });
        diasDoPeriodo(mesM).forEach(function (d) { porDia[d] = somar(linhas, [d], 'todos', 'geral').faturamento; });
        Object.keys(porDia).sort().forEach(function (d) {
          if (diaUtil(d)) { ultimoUtil = { dia: d, util: true, faturamento: porDia[d] }; rows.push(ultimoUtil); }
          else if (ultimoUtil) ultimoUtil.faturamento += porDia[d];
          else rows.push({ dia: d, util: false, faturamento: porDia[d] });   // fim de semana antes do 1º dia útil: soma no 1º
        });
        h += '<div class="bloco h-bloco h-meta-graf"><div class="c-graficos">' + graficoRitmo('Faturamento acumulado do mês (US$)', rows, 'faturamento', alvo, diasTotal, true, { W: 1000, H: 280 }) + '</div>';
        // régua de progresso (todas as metas do mês) e funil reverso
        h += '<div class="h-metas">' + metasMes.filter(function (m) { return KPIS[m.kpi]; }).map(function (m) {
          var rv = KPIS[m.kpi].v(Mm), av = +m.valor, menor = KPIS[m.kpi].sentido === 'menor';
          var atv = rv == null || !av ? null : (menor ? av / rv : rv / av);
          var adit = ADITIVOS.indexOf(m.kpi) >= 0;
          var pj = adit && rv != null && diasRest && diasFeitos ? rv / diasFeitos * diasTotal : null;
          var idl = adit && diasTotal && diasRest ? av * diasFeitos / diasTotal : null;
          var sb = (atv == null ? '-' : nf0.format(atv * 100) + '% da meta') +
            (idl != null ? ' · traço tracejado: ideal até hoje (' + fmtKpi(m.kpi, idl) + ')' : '') +
            (pj != null ? ' · traço cheio: onde fecha no ritmo atual (' + fmtKpi(m.kpi, pj) + ')' : '');
          return '<div class="h-meta-item"><span class="h-item-rot">' + esc(KPIS[m.kpi].rot) + '</span><span class="h-item-val">' + esc(fmtKpi(m.kpi, rv)) + ' <small>de ' + esc(fmtKpi(m.kpi, av)) + '</small></span>' +
            '<div class="regua-trilho"><div class="regua-feito" style="width:' + Math.min(100, Math.round((atv || 0) * 100)) + '%"></div>' +
            (idl != null && av ? '<div class="regua-ideal" style="left:' + Math.min(100, Math.round(idl / av * 100)) + '%" title="Ideal até hoje (dias úteis)"></div>' : '') +
            (pj != null && av ? '<div class="regua-marco" style="left:' + Math.min(100, Math.round(pj / av * 100)) + '%" title="Onde fecha no ritmo atual"></div>' : '') + '</div>' +
            '<span class="h-item-sub">' + esc(sb) + '</span></div>';
        }).join('') + '</div>';
        h += funilReversoHtml(alvo, Mm, diasFeitos, diasRest) + '</div>';
      } else {
        h += '<div class="bloco h-bloco"><div class="h-vazio">' + icone('alvo') + '<div><b>Meta de ' + esc(rotuloMes(mesM)) + ' não definida</b><p>Com a meta de faturamento do mês cadastrada, aqui aparecem o gráfico de ritmo (real, ideal e projeção por dia útil), a régua de progresso e o funil reverso.</p></div></div></div>';
      }
      return h + '</section>';
    } finally { eventosTotal = evGuard; }
  }

  // Funil reverso: da meta de faturamento até o optin, com as taxas etapa a etapa do próprio mês.
  // Sem SQL (Social Selling e Ativação de Base agendam sem passar por SQL, e Agendadas ÷ SQL passa
  // de 100%), por isso agendadas ligam direto ao MQL. Sem verba (o custo por lead pago e o geral
  // são muito diferentes). Base por evento: é referência de volume, não plano dia a dia.
  function funilReversoHtml(meta, b, diasFeitos, diasRest) {
    var ticket = div(b.faturamento, b.vendas), cv = div(b.vendas, b.realizadas), su = div(b.realizadas, b.agendadas),
        am = div(b.agendadas, b.mql), mo = div(b.mql, b.optin);
    var precisa = {};
    precisa.faturamento = meta;
    precisa.vendas = ticket ? meta / ticket : null;
    precisa.realizadas = precisa.vendas != null && cv ? precisa.vendas / cv : null;
    precisa.agendadas = precisa.realizadas != null && su ? precisa.realizadas / su : null;
    precisa.mql = precisa.agendadas != null && am ? precisa.agendadas / am : null;
    precisa.optin = precisa.mql != null && mo ? precisa.mql / mo : null;
    var etapas = [
      ['faturamento', 'Faturamento', ticket != null ? 'ticket médio ' + usd(ticket) : 'sem vendas no mês', true],
      ['vendas', 'Vendas', cv != null ? pct(cv) + ' das realizadas' : '-'],
      ['realizadas', 'Calls realizadas', su != null ? pct(su) + ' das agendadas' : '-'],
      ['agendadas', 'Calls agendadas', am != null ? pct(am) + ' dos MQL' : '-'],
      ['mql', 'MQL', mo != null ? pct(mo) + ' dos optins' : '-'],
      ['optin', 'Optin', '']
    ];
    var f = function (k, v, dec) { if (v == null) return '-'; if (k === 'faturamento') return usd(v); return dec ? nf1.format(v) : nf0.format(Math.ceil(v - 1e-9)); };
    var corpo = etapas.map(function (e) {
      var k = e[0], need = precisa[k], feito = b[k], falta = need == null ? null : Math.max(0, need - feito);
      return '<tr' + (e[3] ? ' class="fr-topo"' : '') + '><th>' + esc(e[1]) + '</th><td class="fr-taxa">' + esc(e[2]) + '</td>' +
        '<td>' + esc(f(k, need)) + '</td><td>' + esc(f(k, feito)) + '</td><td class="fr-falta">' + esc(f(k, falta)) + '</td>' +
        (diasRest ? '<td class="fr-dia">' + esc(falta == null ? '-' : (k === 'faturamento' ? usd(falta / diasRest) : nf1.format(falta / diasRest))) + '</td>' +
          '<td>' + esc(diasFeitos ? (k === 'faturamento' ? usd(feito / diasFeitos) : nf1.format(feito / diasFeitos)) : '-') + '</td>' : '') + '</tr>';
    }).join('');
    INFOS.reverso = '<b>Funil reverso</b>' +
      '<p>Parte da meta de faturamento e volta etapa a etapa até o optin, usando as taxas reais do próprio mês (visão Geral e funil do filtro). Os números mudam todo dia, conforme as taxas mudam.</p>' +
      '<p>"Por dia útil" divide o que falta pelos dias úteis que restam; "ritmo atual" divide o feito pelos dias úteis que já passaram (segunda a sexta, sem feriados cadastrados, como na tela Closers). Venda de sábado ou domingo conta no feito.</p>' +
      '<p>Faturamento ÷ ticket médio = vendas; vendas ÷ conversão = calls realizadas; realizadas ÷ comparecimento = agendadas; agendadas ÷ (agendadas sobre MQL) = MQL; MQL ÷ (MQL sobre optin) = optin. Os volumes sobem para o número inteiro de cima.</p>' +
      '<p><b>Sem SQL:</b> Social Selling e Ativação de Base agendam sem passar por SQL, e agendadas sobre SQL passa de 100%. Por isso as agendadas ligam direto ao MQL.</p>' +
      '<p><b>Sem verba:</b> parte dos optins é orgânica e o custo por lead pago é bem diferente do geral, então a verba depende de quanto do volume vem do tráfego.</p>' +
      '<p><b>Cuidado na leitura:</b> cada número conta no dia do próprio evento. Lead que entra hoje costuma comprar dias depois, então perto do fim do mês a venda vem mais das calls já agendadas do que de optin novo. É referência de volume, não plano dia a dia.</p>';
    return '<div class="fr-bloco"><h3 class="c-sub">Funil reverso da meta de faturamento ' + botaoInfo('reverso', 'Como o funil reverso é calculado') + '</h3>' +
      '<div class="tabela-rolagem"><table class="tabela matriz fr-tabela"><thead><tr><th>Etapa</th><th class="fr-taxa">Taxa usada</th><th>Precisa no mês</th><th>Feito</th><th>Falta</th>' +
      (diasRest ? '<th>Por dia útil até o fim</th><th>Ritmo atual por dia útil</th>' : '') + '</tr></thead><tbody>' + corpo + '</tbody></table></div></div>';
  }

  function telaInicio() {
    painelMsg('Carregando...');
    Promise.all([carregarTudo(), carregarExtra()]).then(function (rr) {
      var linhas = rr[0], ex = rr[1], visao = filtro.visao, funil = filtro.funil;
      var per = periodos();
      var A = somar(linhas, per.atual, funil, visao), B = somar(linhas, per.ant, funil, visao);
      var semMidia = visao === 'organico';
      var h = '<div class="painel-cabeca">' + seletoresInicio() + '</div>';

      var mesMeta = comparar === 'mes' ? filtro.mes + '-01' : hojeLocal().slice(0, 8) + '01';
      h += blocoMetaHtml(linhas, ex, mesMeta, visao, funil);

      // Investimento e retorno (era o destaque azul; desde 19/12 fica abaixo da meta, sem destaque).
      // Segue os filtros de funil, visão e período.
      var vv = variacao('verba', A.verba, B.verba);
      var sub = esc(per.rotAtual) + (per.atual.length ? ' · ' + dm(per.atual[0]) + ' a ' + dm(per.atual[per.atual.length - 1]) + ' · ' + per.atual.length + ' dia' + (per.atual.length > 1 ? 's' : '') : '') + ' · ' + esc(nomeFunil(funil)) + (funil === 'todos' && eventosTotal === 'sem' ? ' (sem eventos de pico)' : funil === 'todos' && eventosTotal === 'so' ? ' (só eventos de pico)' : '') + ' · ' + VISOES[visao];
      var invKs = (semMidia ? [] : ['verba']).concat(['vendas', 'faturamento', 'cash']).concat(semMidia ? ['ticket'] : (visao === 'geral' ? ['roas', 'roas_geral', 'ticket'] : ['roas', 'ticket']));
      h += '<section class="bloco h-bloco h-invest"><header class="h-sec"><h2>' + (semMidia ? 'Resultado no período' : 'Investimento e retorno') + '</h2><p>' + sub + ' · variação contra ' + esc(per.rotAnt) + '</p></header><div class="h-inv-grade">' +
        invKs.map(function (k) {
          var a = KPIS[k].v(A), vr = variacao(k, a, KPIS[k].v(B));
          var extra = k === 'cash' && A.faturamento ? '<span class="h-mini-sub">' + pct(div(A.cash, A.faturamento)) + ' coletado</span>' : '';
          return '<div class="h-inv"><span class="h-inv-rot">' + esc(KPIS[k].rot) + '</span><span class="h-inv-val">' + esc(fmtKpi(k, a)) + '</span>' + extra +
            (vr ? '<span class="h-var ' + classeVar(k, vr.d) + '">' + esc(vr.txt) + '</span>' : '') + '</div>';
        }).join('') + '</div></section>';

      // 3 colunas
      h += '<div class="h-colunas' + (semMidia ? ' h-colunas-2' : '') + '">' + HOME_COLUNAS.map(function (col) {
        var ks = col.kpis.filter(function (k) { return !(semMidia && (KPIS[k].midia || KPIS[k].custo)) && !(KPIS[k].soGeral && visao !== 'geral'); });
        if (!ks.length) return '';
        return '<section class="h-col"><header class="h-col-topo"><h2>' + esc(col.titulo) + '</h2><p>' + esc(col.sub) + '</p></header>' + ks.map(function (k) {
          var a = KPIS[k].v(A), vr = variacao(k, a, KPIS[k].v(B));
          var ref = refTexto(k, funil);
          return '<div class="h-item ' + semaforo(k, a, funil) + '"><div class="h-item-esq"><span class="h-item-rot">' + esc(KPIS[k].rot) + '</span>' +
            '<span class="h-item-sub">' + esc(ref || (KPIS[k].dica || 'referência não definida')) + '</span></div>' +
            '<div class="h-item-dir"><span class="h-item-val">' + esc(fmtKpi(k, a)) + '</span>' +
            (vr ? '<span class="h-var ' + classeVar(k, vr.d) + '">' + esc(vr.txt) + '</span>' : '<span class="h-var v-igual">sem comparação</span>') + '</div></div>';
        }).join('') + '</section>';
      }).join('') + '</div>';

      // por funil (quando está em "todos")
      if (funil === 'todos') {
        var comDados = {};
        linhas.forEach(function (r) { if (per.atual.indexOf(r.dia) >= 0) comDados[r.funil_id] = 1; });
        var lista = funis.filter(function (f) { return comDados[f.id] && !(foraDoTotal(f.id)); }).map(function (f) { return { f: f, b: somar(linhas, per.atual, f.id, visao) }; })
          .filter(function (x) { return ADITIVOS.some(function (k) { return x.b[k]; }); })
          .sort(function (a, b) { return (b.b.optin - a.b.optin) || (b.b.vendas - a.b.vendas); });
        var maxL = Math.max.apply(null, lista.map(function (x) { return x.b.optin; }).concat([1]));
        var cols = ['optin', 'mql', 'sql', 'agendadas', 'realizadas', 'opp', 'vendas', 'faturamento'];
        h += '<section class="bloco h-bloco"><header class="h-sec"><h2>Por funil</h2><p>O total de cima, separado por funil. Clique para ver o dia a dia.</p></header>' +
          '<div class="tabela-rolagem"><table class="tabela matriz h-funis"><thead><tr><th>Funil</th>' + cols.map(function (k) { return '<th>' + esc(KPIS[k].rot) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          lista.map(function (x) {
            return '<tr data-funil="' + esc(x.f.id) + '"><th><span class="h-barra"><i style="width:' + Math.round(100 * x.b.optin / maxL) + '%"></i></span>' + esc(x.f.nome) + '</th>' +
              cols.map(function (k) { return '<td>' + esc(fmtKpi(k, KPIS[k].v(x.b))) + '</td>'; }).join('') + '</tr>';
          }).join('') + '<tr class="vg-total"><th>Total</th>' + cols.map(function (k) { return '<td>' + esc(fmtKpi(k, KPIS[k].v(A))) + '</td>'; }).join('') + '</tr></tbody></table></div></section>';
      }

      // evolução semanal (semanas ISO desde o início do painel, até 8)
      var todosDias = diasEntre(String(cfg.data_inicio || '2026-11-20'), hojeLocal()), sems = [];
      todosDias.forEach(function (d) {
        var n = semanaIso(dataDe(d)), s = sems[sems.length - 1];
        if (!s || s.n !== n) { s = { n: n, dias: [] }; sems.push(s); }
        s.dias.push(d);
      });
      sems = sems.slice(-8);
      h += '<section class="bloco h-bloco"><header class="h-sec"><h2>Evolução semanal</h2><p>Semanas de segunda a domingo. * = semana incompleta.</p></header><div class="h-graficos">' +
        HOME_SERIES.map(function (s) {
          var pts = sems.map(function (w) { var b = somar(linhas, w.dias, funil, visao); return { n: w.n, v: KPIS[s.kpi].v(b), parcial: w.dias.length < 7 }; });
          // meta de cada semana = meta do mês ÷ dias úteis do mês × dias úteis da semana (semana cheia, seg a dom)
          var metasSem = sems.map(function (w) { var ini = w.dias[0], off = (dataDe(ini).getDay() + 6) % 7, seg = dataDe(ini); seg.setDate(seg.getDate() - off);
            var dom = new Date(seg); dom.setDate(dom.getDate() + 6); return metaDosDias(ex.metas, s.kpi, funil, diasEntre(iso(seg), iso(dom))); });
          var metaSem = metasSem[metasSem.length - 1];
          var ult = pts.length ? pts[pts.length - 1].v : null;
          return '<div class="h-graf-card"><div class="h-graf-topo"><span class="h-graf-rot">' + esc(s.rot) + '</span><span class="h-graf-val">' + esc(fmtKpi(s.kpi, ult)) + '</span></div>' +
            '<div class="h-graf-sub">' + (metaSem != null ? 'Meta desta semana: ' + esc(fmtKpi(s.kpi, metaSem)) + ' (dias úteis)' : 'Meta não definida') + ' · última semana' + (pts.length && pts[pts.length - 1].parcial ? ' (incompleta)' : '') + '</div>' +
            graficoSemanal(pts, s.kpi, metasSem) + '</div>';
        }).join('') + '</div></section>';

      // comparativo
      var compKs = HOME_COMPARATIVO.filter(function (k) { return !(semMidia && (KPIS[k].midia || KPIS[k].custo)) && !(KPIS[k].soGeral && visao !== 'geral'); });
      h += '<section class="bloco h-bloco"><header class="h-sec"><h2>Comparativo · ' + esc(per.rotAtual) + ' contra ' + esc(per.rotAnt) + '</h2><p>' +
        (comparar === 'mes' ? 'Mês selecionado contra o mês anterior.' : 'Últimos 7 dias (com hoje) contra os 7 dias antes deles.') + '</p></header>' +
        '<div class="tabela-rolagem"><table class="tabela h-comp"><thead><tr><th>Indicador</th><th>' + esc(per.curto[0]) + '<span class="h-dias">' + per.ant.length + ' dia' + (per.ant.length === 1 ? '' : 's') + '</span></th><th>' + esc(per.curto[1]) + '<span class="h-dias">' + per.atual.length + ' dia' + (per.atual.length === 1 ? '' : 's') + '</span></th><th>Variação</th></tr></thead><tbody>' +
        compKs.map(function (k) {
          var a = KPIS[k].v(A), b = KPIS[k].v(B), vr = variacao(k, a, b);
          return '<tr><th>' + esc(KPIS[k].rot) + (KPIS[k].dica ? ' <span class="h-mini-sub">(' + esc(KPIS[k].dica) + ')</span>' : '') + '</th><td>' + esc(fmtKpi(k, b)) + '</td><td>' + esc(fmtKpi(k, a)) + '</td><td>' +
            (vr ? '<span class="h-var ' + classeVar(k, vr.d) + '">' + esc(vr.txt) + '</span>' : '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (per.parcial ? '<p class="nota">' + esc(comparar === 'mes'
          ? 'Atenção: ' + (per.parcialAnt ? rotuloMes(per.mesAnt) + (per.ant.length ? ' só tem dados a partir de ' + dm(per.ant[0]) + ' (início do painel)' : ' não tem dados') : '') + (per.parcialAnt && per.parcialAtual ? ', e ' : '') + (per.parcialAtual ? rotuloMes(filtro.mes) + ' ainda está em andamento' : '') + '. A comparação vale como tendência, não como resultado fechado.'
          : 'Atenção: o período anterior começa no início do painel e tem menos de 7 dias.') + '</p>' : '') + '</section>';

      var notas = [];
      if (visao === 'geral' && !semMidia) notas.push('Na visão Geral, os custos dividem a verba pelo total (pago e orgânico). CAC Ads e ROAS Ads usam só as vendas de origem paga; CAC geral e ROAS geral usam todas as vendas.');
      if (visao !== 'organico' && cfg.fuso_meta && cfg.fuso_meta !== cfg.fuso) notas.push('A mídia da Meta segue o fuso de Nova York (2 horas atrás de Brasília). O Pipedrive segue Brasília.');
      if (!linhas.some(function (r) { return r.opp != null; })) notas.push('OPP ainda não aparece: falta atualizar o banco (migration 0008).');
      h += notas.map(function (n) { return '<p class="nota">' + esc(n) + '</p>'; }).join('');

      // faixa de qualidade dos dados (no fim da tela desde 19/12, para a Início abrir na meta)
      if (ex.qualidade) h += '<a class="h-faixa" href="#/qualidade">' + icone('qualidade') + '<span><b>' + int(ex.qualidade) + ' pendência' + (ex.qualidade > 1 ? 's' : '') + ' nos dados</b> (negócio sem origem, venda sem valor, campanha sem funil...). Corrigir deixa os números desta tela certos.</span><span class="h-faixa-ir">Ver →</span></a>';


      $('painel').innerHTML = h;
      ligarSelects(telaInicio);
      ligarGraficos();
      var fc = $('f-comparar');
      if (fc) fc.addEventListener('change', function () { comparar = fc.value; guardar('cic-usa-comparar', comparar); telaInicio(); });
      Array.prototype.forEach.call(document.querySelectorAll('.h-funis tr[data-funil]'), function (tr) {
        tr.addEventListener('click', function () { filtro.funil = tr.dataset.funil; guardar('cic-usa-filtro', JSON.stringify({ funil: filtro.funil, visao: filtro.visao })); location.hash = '#/funil'; });
      });
    }, painelErro);
  }

  // ---------- tela Funil ----------
  function telaFunil() {
    painelMsg('Carregando...');
    carregarMes(filtro.mes).then(function (linhas) {
      var dias = diasDoPeriodo(filtro.mes);
      var hoje = hojeLocal();
      // semanas ISO
      var semanas = [];
      dias.forEach(function (d) {
        var n = semanaIso(dataDe(d)), s = semanas[semanas.length - 1];
        if (!s || s.n !== n) { s = { n: n, dias: [] }; semanas.push(s); }
        s.dias.push(d);
      });
      var visao = filtro.visao, funil = filtro.funil;
      var linhasVis = LINHAS.filter(function (l) { return !(visao === 'organico' && (l.tipo === 'midia' || l.tipo === 'custo')) && !(l.soGeral && visao !== 'geral') && !(l.ev && !modoEvento()); });
      // colunas: total do mês primeiro (Japa, 22/12); depois dias (se a semana estiver aberta) + total da semana
      var cols = [{ tipo: 'mes', dias: dias }];
      semanas.forEach(function (s) {
        var chave = filtro.mes + ':' + s.n;
        var fechada = !!semanasFechadas[chave];
        if (!fechada) s.dias.forEach(function (d) { cols.push({ tipo: 'dia', dias: [d], d: d }); });
        cols.push({ tipo: 'semana', dias: s.dias, s: s, chave: chave, fechada: fechada, parcial: s.dias.length < 7 });
      });
      cols.forEach(function (c) { c.b = somar(linhas, c.dias, funil, visao); });

      var cab = '<tr><th class="g-rot"><div class="g-rot-topo">' + esc(nomeFunil(funil)) + ' ' + botaoInfo('grade', 'Como ler esta tabela') + '</div><span>' + VISOES[visao] + '</span></th>' + cols.map(function (c) {
        if (c.tipo === 'dia') {
          var dt = dataDe(c.d), fds = dt.getDay() === 0 || dt.getDay() === 6;
          return '<th class="' + (fds ? 'fds' : '') + (c.d === hoje ? ' hoje' : '') + '">' + String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0') + '<span>' + DIAS_SEM[dt.getDay()] + '</span></th>';
        }
        if (c.tipo === 'semana') {
          return '<th class="g-sem"><button type="button" class="g-sem-btn" data-sem="' + esc(c.chave) + '" title="' + (c.fechada ? 'Mostrar os dias' : 'Esconder os dias') + '">' +
            (c.fechada ? '+ ' : '− ') + 'Sem ' + c.s.n + '</button><span>' + (c.parcial ? 'parcial, ' + c.dias.length + ' dia' + (c.dias.length > 1 ? 's' : '') : '7 dias') + '</span></th>';
        }
        return '<th class="total">Total do mês<span>' + rotuloMes(filtro.mes) + '</span></th>';
      }).join('') + '</tr>';

      var corpo = linhasVis.map(function (l) {
        if (l.sec) {
          var dica = l.dica ? ' ' + botaoInfo('passagem', 'Como ler o % de passagem') : '';
          return '<tr class="g-sec"><th colspan="' + (cols.length + 1) + '">' + esc(l.sec) + dica + '</th></tr>';
        }
        return '<tr' + (l.forte ? ' class="g-forte"' : '') + '><th>' + esc(l.rot) + '</th>' + cols.map(function (c) {
          var cls = c.tipo === 'semana' ? 'g-sem' : c.tipo === 'mes' ? 'total' : '';
          if (c.tipo === 'dia') { var wd = dataDe(c.d).getDay(); if (wd === 0 || wd === 6) cls += ' fds'; if (c.d === hoje) cls += ' hoje'; }
          return '<td class="' + cls + '">' + esc(l.v(c.b)) + '</td>';
        }).join('') + '</tr>';
      }).join('');

      var notas = [];
      if (visao === 'geral') notas.push('Na visão Geral, os custos dividem a verba pelo total da linha (pago e orgânico). CAC Ads e ROAS Ads usam só as vendas de origem paga; CAC geral e ROAS geral usam todas as vendas.');
      if (String(cfg.data_inicio) > limitesMes(filtro.mes).iniMes) notas.push('O painel começa em ' + String(cfg.data_inicio).split('-').reverse().join('/') + ' (início do Pipedrive). Negócios importados do Clint não contam como optin nem MQL.');
      if (!linhas.some(function (r) { return +r.verba > 0; })) notas.push('Mídia da Meta ainda não carregada: verba, impressões, cliques e custos aparecem como zero ou "-".');
      if (visao !== 'organico' && cfg.fuso_meta && cfg.fuso_meta !== cfg.fuso) notas.push('A mídia da Meta segue o fuso da conta de anúncios (Nova York, 2 horas atrás de Brasília): o gasto entre 0h e 2h de Brasília aparece no dia anterior. O Pipedrive segue o horário de Brasília.');
      notas.push('Base por evento: cada número cai no dia em que aconteceu. Semana e mês somam os dias; taxas e custos são recalculados das somas. Clique em "Sem" no cabeçalho para mostrar ou esconder os dias da semana.');
      INFOS.grade = '<b>Como ler esta tabela</b>' + notas.map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('');
      INFOS.passagem = '<b>% de passagem</b><p>Base por evento: a reunião ou a venda do dia não é necessariamente do lead do dia. Por isso uma taxa pode passar de 100% em algum dia. É esperado.</p><p>MQL / Optin e SQL / Optin: quantos dos optins viraram MQL ou SQL. Agendamentos / MQL: agendamentos sobre MQL. Show up: realizadas sobre agendadas. Conversão de venda: vendas sobre realizadas.</p>';

      $('painel').innerHTML = '<div class="painel-cabeca">' + selects(true, true) + '</div>' +
        (dias.length ? '<div class="tabela-rolagem g-rolagem"><table class="tabela matriz grade"><thead>' + cab + '</thead><tbody>' + corpo + '</tbody></table></div>' : '<p class="painel-msg">Sem dias para mostrar neste mês.</p>') +
        tabelaFunisHtml(linhas, dias, visao);
      ligarSelects(telaFunil);
      ligarTabelaFunis(linhas, dias, visao);
      Array.prototype.forEach.call(document.querySelectorAll('.g-sem-btn'), function (b) {
        b.addEventListener('click', function () { semanasFechadas[b.dataset.sem] = !semanasFechadas[b.dataset.sem]; telaFunil(); });
      });
    }, painelErro);
  }

  // ---------- Todos os funis no mês (era a tela Visão geral; virou bloco do Funil em 19/12) ----------
  // Regras (Japa, 19/12): some a linha do funil com tudo zerado no período e na visão escolhidos;
  // embaixo de cada etapa, a taxa de passagem etapa a etapa (MQL/Optin, SQL/MQL, Agendadas/SQL,
  // Realizadas/Agendadas, Vendas/Realizadas); clique no cabeçalho ordena (maior > menor > padrão).
  var ordemFunis = { col: null, dir: 0 };   // dir: 1 maior para menor, 2 menor para maior
  function colunasFunis(visao) {
    var semCusto = visao === 'organico';
    var roas = function (b) { return b.verba ? b.fat_pago / b.verba : null; };
    var roasG = function (b) { return b.verba ? b.faturamento / b.verba : null; };
    var x = function (v) { return v == null ? '-' : nf2.format(v) + 'x'; };
    return [
      { k: 'verba', rot: 'Verba', n: function (b) { return b.verba; }, f: usd, custo: true },
      { k: 'optin', rot: 'Optin', n: function (b) { return b.optin; }, f: int },
      { k: 'mql', rot: 'MQL', n: function (b) { return b.mql; }, f: int, de: 'optin', deRot: 'Optin' },
      { k: 'sql', rot: 'SQL', n: function (b) { return b.sql; }, f: int, de: 'mql', deRot: 'MQL' },
      { k: 'agendadas', rot: 'Agendadas', n: function (b) { return b.agendadas; }, f: int, de: 'sql', deRot: 'SQL' },
      { k: 'realizadas', rot: 'Realizadas', n: function (b) { return b.realizadas; }, f: int, de: 'agendadas', deRot: 'Agendadas' },
      { k: 'vendas', rot: 'Vendas', n: function (b) { return b.vendas; }, f: int, de: 'realizadas', deRot: 'Realizadas' },
      { k: 'faturamento', rot: 'Faturamento', n: function (b) { return b.faturamento; }, f: usd },
      { k: 'cash', rot: 'Cash Collected', n: function (b) { return b.cash; }, f: usd },
      { k: 'cpl', rot: 'CPL', n: function (b) { return div(b.verba, b.optin); }, f: usd, custo: true },
      { k: 'cac', rot: 'CAC Ads', n: function (b) { return div(b.verba, b.vendas_pago); }, f: usd, custo: true },
      { k: 'roas', rot: 'ROAS', n: roas, f: x, custo: true },
      { k: 'cac_geral', rot: 'CAC geral', n: function (b) { return div(b.verba, b.vendas); }, f: usd, custo: true, soGeral: true },
      { k: 'roas_geral', rot: 'ROAS geral', n: roasG, f: x, custo: true, soGeral: true }
    ].filter(function (c) { return !(semCusto && c.custo) && !(c.soGeral && visao !== 'geral'); });
  }
  function linhasFunis(linhas, dias, visao) {
    var lista = funis.filter(function (f) { return !(foraDoTotal(f.id)); }).map(function (f, i) {
      return { f: f, i: i, b: somar(linhas, dias, f.id, visao) };
    }).filter(function (x) { return ADITIVOS.some(function (k) { return +x.b[k]; }); });
    var col = ordemFunis.dir ? colunasFunis(visao).filter(function (c) { return c.k === ordemFunis.col; })[0] : null;
    if (col) {
      lista.sort(function (a, b) {
        var va = col.n(a.b), vb = col.n(b.b);
        if (va == null && vb == null) return a.i - b.i;
        if (va == null) return 1;            // "-" vai sempre para o fim
        if (vb == null) return -1;
        return (ordemFunis.dir === 1 ? vb - va : va - vb) || (a.i - b.i);
      });
    }
    return lista;
  }
  function tabelaFunisHtml(linhas, dias, visao) {
    var colunas = colunasFunis(visao);
    var celula = function (c, b) {
      var h = esc(c.f(c.n(b)));
      if (c.de) h += '<span class="vg-tx">' + esc(pct(div(c.n(b), b[c.de]))) + '</span>';
      return '<td>' + h + '</td>';
    };
    var linhaHtml = function (nome, b, id, cls) {
      return '<tr class="' + (cls || '') + '"' + (id ? ' data-funil="' + esc(id) + '" title="Ver o dia a dia deste funil"' : '') + '><th>' + esc(nome) + '</th>' +
        colunas.map(function (c) { return celula(c, b); }).join('') + '</tr>';
    };
    var lista = linhasFunis(linhas, dias, visao);
    var total = somar(linhas, dias, 'todos', visao);
    var cabeca = colunas.map(function (c) {
      var ativo = ordemFunis.col === c.k && ordemFunis.dir;
      var seta = ativo ? (ordemFunis.dir === 1 ? ' ↓' : ' ↑') : '';
      return '<th class="vg-ord' + (ativo ? ' ativo' : '') + '" aria-sort="' + (ativo ? (ordemFunis.dir === 1 ? 'descending' : 'ascending') : 'none') + '">' +
        '<button type="button" class="vg-ord-btn" data-col="' + c.k + '" title="Ordenar por ' + esc(c.rot) + '">' + esc(c.rot) + seta + '</button>' +
        (c.de ? '<span>% sobre ' + esc(c.deRot) + '</span>' : '') + '</th>';
    }).join('');
    INFOS.funis = '<b>Todos os funis no mês</b>' +
      '<p>Uma linha por funil, no mês e na visão escolhidos. Funil sem nenhum número no período não aparece.</p>' +
      '<p><b>Taxa de passagem</b> (número pequeno embaixo de cada etapa): a etapa dividida pela anterior. MQL ÷ Optin, SQL ÷ MQL, Agendadas ÷ SQL, Realizadas ÷ Agendadas e Vendas ÷ Realizadas.</p>' +
      '<p>Cada número conta no dia do próprio evento, não na safra do lead. Por isso uma taxa pode passar de 100%: em Social Selling e Ativação de Base, por exemplo, há agendamentos de leads que não passaram pela etapa SQL no mês.</p>' +
      '<p><b>Ordenar:</b> clique no nome da coluna. O primeiro clique ordena do maior para o menor, o segundo do menor para o maior e o terceiro volta à ordem padrão. A linha Total fica sempre embaixo.</p>' +
      '<p>Clique num funil para ver o dia a dia dele na tabela de cima.</p>';
    return '<section class="bloco vg-bloco"><header class="vg-cabeca"><h2>Todos os funis no mês</h2> ' + botaoInfo('funis', 'Como ler esta tabela') +
      '<p class="periodo">' + esc(rotuloMes(filtro.mes)) + ' · ' + VISOES[visao] + (dias.length ? ' · ' + dias[0].split('-').reverse().join('/') + ' a ' + dias[dias.length - 1].split('-').reverse().join('/') : '') + '</p></header>' +
      (lista.length
        ? '<div class="tabela-rolagem"><table class="tabela matriz visao-geral"><thead><tr><th>Funil</th>' + cabeca + '</tr></thead><tbody>' +
          lista.map(function (x) { return linhaHtml(x.f.nome, x.b, x.f.id, 'vg-linha' + (x.f.id === filtro.funil ? ' vg-atual' : '')); }).join('') +
          linhaHtml(rotuloTotal(), total, null, 'vg-total') +
          '</tbody></table></div>'
        : '<p class="painel-msg">Nenhum funil com números neste período.</p>') +
      '</section>';
  }
  function ligarTabelaFunis(linhas, dias, visao) {
    Array.prototype.forEach.call(document.querySelectorAll('.vg-ord-btn'), function (b) {
      b.addEventListener('click', function () {
        if (ordemFunis.col !== b.dataset.col) { ordemFunis.col = b.dataset.col; ordemFunis.dir = 1; }
        else ordemFunis.dir = (ordemFunis.dir + 1) % 3;
        var sec = document.querySelector('.vg-bloco');
        var novo = document.createElement('div'); novo.innerHTML = tabelaFunisHtml(linhas, dias, visao);
        sec.parentNode.replaceChild(novo.firstChild, sec);
        ligarTabelaFunis(linhas, dias, visao);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.visao-geral tr[data-funil]'), function (tr) {
      tr.addEventListener('click', function () {
        filtro.funil = tr.dataset.funil;
        guardar('cic-usa-filtro', JSON.stringify({ funil: filtro.funil, visao: filtro.visao }));
        telaFunil();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  // ---------- botão i: explicação que abre no clique (e não só passando o mouse) ----------
  // Uso: botaoInfo('chave', 'rótulo para leitor de tela') no HTML e INFOS.chave = '<b>Título</b><p>...</p>'.
  // Abre uma caixa logo abaixo do botão; fecha no segundo clique, clicando fora, rolando ou com Esc.
  var INFOS = {};
  function botaoInfo(chave, rotulo) {
    return '<button type="button" class="btn-info" data-info="' + esc(chave) + '" aria-label="' + esc(rotulo || 'Mais informações') + '" aria-expanded="false">' + icone('info') + '</button>';
  }
  var infoAberto = null;
  function fecharInfo() {
    var cx = $('info-caixa');
    if (cx) cx.hidden = true;
    if (infoAberto) infoAberto.setAttribute('aria-expanded', 'false');
    infoAberto = null;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.btn-info') : null;
    var cx = $('info-caixa');
    if (!b) { if (cx && !cx.hidden && !cx.contains(e.target)) fecharInfo(); return; }
    e.preventDefault(); e.stopPropagation();
    if (infoAberto === b) { fecharInfo(); return; }
    fecharInfo();
    if (!cx) { cx = document.createElement('div'); cx.id = 'info-caixa'; cx.className = 'info-caixa'; cx.setAttribute('role', 'dialog'); document.body.appendChild(cx); }
    cx.innerHTML = INFOS[b.dataset.info] || '<p>Sem explicação cadastrada.</p>';
    cx.hidden = false;
    var r = b.getBoundingClientRect(), w = Math.min(420, window.innerWidth - 16);
    cx.style.width = w + 'px';
    cx.style.left = Math.max(8, Math.min(r.left - 12, window.innerWidth - w - 8)) + 'px';
    var alto = cx.offsetHeight, topo = r.bottom + 6;
    if (topo + alto > window.innerHeight - 8 && r.top - alto - 6 > 8) topo = r.top - alto - 6;
    cx.style.top = topo + 'px';
    b.setAttribute('aria-expanded', 'true');
    infoAberto = b;
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fecharInfo(); });
  window.addEventListener('scroll', function (e) { var cx = $('info-caixa'); if (cx && e.target !== document && cx.contains(e.target)) return; fecharInfo(); }, true);
  window.addEventListener('resize', fecharInfo);

  // ---------- tela Qualidade ----------
  function telaQualidade() {
    painelMsg('Carregando...');
    sb.from('vw_qualidade').select('*').order('quando', { ascending: false }).limit(5000).then(function (r) {
      if (r.error) { painelErro(r.error); return; }
      var grupos = {}, ordem = [];
      (r.data || []).forEach(function (x) {
        if (!grupos[x.alerta]) { grupos[x.alerta] = { titulo: x.titulo_alerta, itens: [] }; ordem.push(x.alerta); }
        grupos[x.alerta].itens.push(x);
      });
      if (!ordem.length) { $('painel').innerHTML = '<p class="painel-msg">Nenhum problema encontrado.</p>'; return; }
      var resumo = '<div class="kpis">' + ordem.map(function (k) {
        return '<a class="kpi q-card" href="#q-' + esc(k) + '"><div class="kpi-rotulo">' + esc(grupos[k].titulo) + '</div><div class="kpi-valor">' + int(grupos[k].itens.length) + '</div></a>';
      }).join('') + '</div>';
      var blocos = ordem.map(function (k) {
        var g = grupos[k];
        return '<section class="bloco" id="q-' + esc(k) + '"><header class="bloco-topo"><h2>' + esc(g.titulo) + '</h2><p>' + int(g.itens.length) + ' ocorrência' + (g.itens.length > 1 ? 's' : '') + '</p></header>' +
          '<div class="tabela-rolagem"><table class="tabela lista"><thead><tr><th>Negócio ou item</th><th>Funil</th><th>Detalhe</th><th>Quando</th></tr></thead><tbody>' +
          g.itens.map(function (x) {
            var nome = x.negocio_id ? '<a href="' + esc(OP.crmUrlNegocio + x.negocio_id) + '" target="_blank" rel="noopener">' + esc(x.titulo || ('Negócio ' + x.negocio_id)) + '</a>' : esc(x.titulo);
            var q = x.quando ? new Date(x.quando).toLocaleDateString('pt-BR', { timeZone: cfg.fuso }) : '';
            return '<tr><td>' + nome + '</td><td>' + esc(nomeFunil(x.funil_id)) + '</td><td>' + esc(x.detalhe || '') + '</td><td>' + esc(q) + '</td></tr>';
          }).join('') + '</tbody></table></div></section>';
      }).join('');
      $('painel').innerHTML = resumo + blocos;
    }, painelErro);
  }

  // ---------- telas dos closers (doc 34) ----------
  // Fonte única: função closer_mes(p_mes) no banco (migration 0017). Gestor recebe todas as linhas (mais "Sem closer");
  // closer recebe só a própria. Realizadas = Reunião Realizada Sim; vendas e faturamento = negócios ganhos no mês.
  var N = function (v) { return v == null ? null : +v; };
  function usd0(v) { return v == null || isNaN(v) ? '-' : 'US$ ' + nf0.format(v); }   // dólar sem centavos nas telas dos closers
  function brl(v) { return v == null || isNaN(v) ? '-' : 'R$ ' + nf2.format(v); }
  // ---------- filtro de período (hoje, ontem, semana, mês, personalizado) ----------
  // Vale para as telas dos closers e dos SDRs. Semana = segunda a domingo. Meta de calls e faturamento é proporcional
  // aos dias úteis do período (cálculo no banco, migration 0021).
  var PERIODOS = [['hoje', 'Hoje'], ['ontem', 'Ontem'], ['semana', 'Semana atual (seg a dom)'], ['semana_ant', 'Semana passada'],
                  ['mes', 'Mês atual'], ['mes_ant', 'Mês passado'], ['custom', 'Período personalizado']];
  var periodoSel = { tipo: 'mes', de: '', ate: '' };
  function somaDia(s, n) { var d = dataDe(s); d.setDate(d.getDate() + n); return iso(d); }
  function fimDoMes(s) { var d = dataDe(s.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + 1); d.setDate(0); return iso(d); }
  function periodoAtual() {
    var hoje = hojeLocal(), t = periodoSel.tipo, ini, fim, off = (dataDe(hoje).getDay() + 6) % 7;
    if (t === 'hoje') { ini = fim = hoje; }
    else if (t === 'ontem') { ini = fim = somaDia(hoje, -1); }
    else if (t === 'semana') { ini = somaDia(hoje, -off); fim = somaDia(ini, 6); }
    else if (t === 'semana_ant') { ini = somaDia(hoje, -off - 7); fim = somaDia(ini, 6); }
    else if (t === 'mes_ant') { fim = somaDia(hoje.slice(0, 7) + '-01', -1); ini = fim.slice(0, 7) + '-01'; }
    else if (t === 'custom') {
      ini = periodoSel.de || (hoje.slice(0, 7) + '-01'); fim = periodoSel.ate || fimDoMes(hoje);
      if (fim < ini) { var x = ini; ini = fim; fim = x; }
    } else { ini = hoje.slice(0, 7) + '-01'; fim = fimDoMes(hoje); }
    return { ini: ini, fim: fim, tipo: t, cheio: ini.slice(8) === '01' && fim === fimDoMes(ini) };
  }
  function rotuloPeriodo(p) {
    if (p.cheio) return rotuloMes(p.ini.slice(0, 7));
    return p.ini === p.fim ? dmy(p.ini) : dmy(p.ini) + ' a ' + dmy(p.fim);
  }
  var PER_CURTO = { hoje: 'Hoje', ontem: 'Ontem', semana: 'Semana atual', semana_ant: 'Semana passada', mes: 'Mês atual', mes_ant: 'Mês passado', custom: 'Personalizado' };
  function seletorPeriodo() {
    var p = periodoAtual();
    var h = '<div class="filtros per-filtro"><div class="per-botoes" role="group" aria-label="Período">' + PERIODOS.map(function (o) {
      return '<button type="button" class="per-btn' + (periodoSel.tipo === o[0] ? ' ativo' : '') + '" data-per="' + o[0] + '" aria-pressed="' + (periodoSel.tipo === o[0]) + '"' + (o[0] === 'semana' ? ' title="Segunda a domingo"' : '') + '>' + PER_CURTO[o[0]] + '</button>'; }).join('') + '</div>';
    if (periodoSel.tipo === 'custom') h += '<div class="per-datas"><label class="seletor">De <input type="date" id="f-de" value="' + p.ini + '"></label><label class="seletor">Até <input type="date" id="f-ate" value="' + p.fim + '"></label></div>';
    return h + '</div>';
  }
  function ligarPeriodo(render) {
    ligarGraficos();
    Array.prototype.forEach.call(document.querySelectorAll('.per-btn'), function (btn) {
      btn.addEventListener('click', function () {
        var p = periodoAtual(); periodoSel.tipo = btn.dataset.per;
        if (periodoSel.tipo === 'custom') { periodoSel.de = p.ini; periodoSel.ate = p.fim; }
        render();
      });
    });
    ['f-de', 'f-ate'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.addEventListener('change', function () { if (!el.value) return; if (id === 'f-de') periodoSel.de = el.value; else periodoSel.ate = el.value; render(); });
    });
  }
  function carregarClosers(p) {
    return sb.rpc('closer_periodo', { p_ini: p.ini, p_fim: p.fim }).then(function (r) {
      if (r.error) throw r.error;
      return r.data || [];
    });
  }
  function pct2(v) { return v == null ? '-' : nf2.format(v * 100) + '%'; }

  // As 4 metas do closer, com estado (s-bom, s-ok, s-ruim) e as contas de ritmo
  function metasDoCloser(r) {
    var fim = r.dias_restantes === 0;                       // período encerrado: vale o resultado, não a projeção
    var esperado = r.dias_uteis ? r.dias_decorridos / r.dias_uteis : null;   // fatia do mês que já passou
    function estado(atual, meta, proj) {
      if (meta == null || atual == null) return '';
      var ref = fim ? atual : (proj != null ? proj : atual);
      return ref >= meta ? 's-bom' : (ref >= meta * 0.8 ? 's-ok' : 's-ruim');
    }
    var calls = N(r.realizadas), fat = N(r.faturamento), conv = N(r.conversao), tk = N(r.ticket_medio);
    var mc = N(r.meta_calls), mv = N(r.meta_conversao), mt = N(r.meta_ticket), mf = N(r.meta_faturamento);
    return [
      { k: 'calls', rot: 'Calls realizadas', atual: calls, meta: mc, fmt: int, proj: N(r.proj_calls), precisa: N(r.precisa_calls_dia), un: 'calls', cumul: true, esperado: esperado, estado: estado(calls, mc, N(r.proj_calls)) },
      { k: 'conv', rot: 'Conversão (venda ÷ call realizada)', atual: conv, meta: mv, fmt: pct, estado: estado(conv, mv, conv) },
      { k: 'ticket', rot: 'Ticket médio', atual: tk, meta: mt, fmt: usd0, estado: estado(tk, mt, tk) },
      { k: 'fat', rot: 'Faturamento', atual: fat, meta: mf, fmt: usd0, proj: N(r.proj_faturamento), precisa: N(r.precisa_faturamento_dia), un: 'de faturamento', cumul: true, esperado: esperado, estado: estado(fat, mf, N(r.proj_faturamento)) }
    ];
  }
  function metaHtml(m, r) {
    var fim = r.dias_restantes === 0;
    var feito = m.meta ? Math.min(100, Math.round(100 * (m.atual || 0) / m.meta)) : 0;
    var h = '<div class="c-meta ' + m.estado + '"><div class="c-meta-topo"><span class="c-meta-rot">' + esc(m.rot) + '</span>' +
      '<span class="c-meta-val">' + esc(m.atual == null ? '-' : m.fmt(m.atual)) + ' <small>de ' + esc(m.meta == null ? 'meta não definida' : m.fmt(m.meta)) + '</small></span></div>';
    h += '<div class="regua-trilho"><div class="regua-feito" style="width:' + feito + '%"></div>' +
      (m.cumul && m.esperado != null && !fim ? '<div class="regua-marco" style="left:' + Math.round(m.esperado * 100) + '%" title="Onde deveria estar hoje"></div>' : '') + '</div>';
    var l = [];
    if (m.meta == null) {
      l.push('Sem meta definida para este período.');
    } else if (m.cumul) {
      var falta = Math.max(m.meta - (m.atual || 0), 0);
      if (falta <= 0) l.push('<b>Meta batida.</b>');
      else {
        l.push('Faltam <b>' + esc(m.fmt(falta)) + '</b>');
        if (!fim && m.proj != null) l.push('No ritmo atual você termina em <b>' + esc(m.fmt(m.proj)) + '</b> (' + nf0.format(100 * m.proj / m.meta) + '% da meta)');
        if (!fim && m.precisa != null) l.push('Precisa de <b>' + esc(m.k === 'fat' ? usd0(m.precisa) : String(Math.ceil(m.precisa))) + '</b> ' + esc(m.un) + ' por dia útil daqui para frente');
        if (fim) l.push('Período encerrado.');
      }
    } else if (m.k === 'conv') {
      if (m.atual == null) l.push('Ainda sem call realizada no período.');
      else {
        var dif = (m.atual - m.meta) * 100;
        l.push(dif >= 0 ? 'Acima da meta em <b>' + nf1.format(dif) + ' p.p.</b>' : 'Abaixo da meta em <b>' + nf1.format(-dif) + ' p.p.</b>');
        var precisaV = Math.ceil(m.meta * (N(r.realizadas) || 0) - 1e-9), vend = N(r.vendas) || 0;
        if (vend < precisaV) l.push('Com as calls já realizadas, faltam <b>' + (precisaV - vend) + '</b> venda' + (precisaV - vend > 1 ? 's' : '') + ' para chegar na meta');
      }
    } else if (m.k === 'ticket') {
      if (m.atual == null) l.push('Ainda sem venda no período.');
      else l.push(m.atual >= m.meta ? 'Acima do mínimo em <b>' + esc(usd0(m.atual - m.meta)) + '</b>' : 'Abaixo do mínimo em <b>' + esc(usd0(m.meta - m.atual)) + '</b>');
    }
    return h + '<ul class="c-linhas">' + l.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>';
  }
  function resumoRitmo(r, ms) {
    var atrasadas = ms.filter(function (m) { return m.estado === 's-ruim' || m.estado === 's-ok'; });
    var fim = r.dias_restantes === 0;
    if (!atrasadas.length) return '<div class="c-banner bom"><span>' + icone('alvo') + '</span><div><b>' + (fim ? 'Metas do período batidas.' : 'No ritmo para bater as metas do período.') + '</b></div></div>';
    return '<div class="c-banner"><span>' + icone('alvo') + '</span><div><b>' + (fim ? 'Período encerrado com ' : 'Atenção: ') + atrasadas.length + ' de ' + ms.length + ' metas ' + (fim ? 'abaixo do esperado' : 'abaixo do ritmo') + '.</b> ' +
      atrasadas.map(function (m) { return esc(m.rot.split(' (')[0]); }).join(', ') + '.</div></div>';
  }
  // Remuneração: só vem preenchida do banco para o gestor, ou para o closer quando mostrar_remuneracao_closer = true
  function remHtml(r) {
    if (r.degrau == null) return '';
    var ticketRef = N(r.meta_ticket) || 2000, falta = N(r.falta_prox_usd);
    var itens = [
      ['Degrau atual', esc(r.degrau), 'taxa de ' + pct2(N(r.comissao_pct)) + ' sobre o cash collected'],
      ['Comissão estimada', brl(N(r.comissao_estimada_brl)), 'sobre ' + usd0(N(r.cash)) + ' já coletados'],
      ['Fixo', brl(N(r.fixo_brl)), 'por mês'],
      ['Bônus máximo liberado', brl(N(r.bonus_max_brl)), r.bonus_liberado ? 'se bater todas as metas do bônus' : 'libera de Prata para cima e com 80 calls ou mais'],
      ['Próximo degrau', r.prox_degrau ? esc(r.prox_degrau) : 'Último degrau', r.prox_degrau && falta != null ? 'faltam ' + usd0(falta) + ' (≈ ' + Math.ceil(falta / ticketRef) + ' vendas no ticket de ' + usd0(ticketRef) + ')' : ''],
      ['No ritmo atual termina em', esc(r.proj_degrau || '-'), 'projeção do faturamento do mês']
    ];
    return '<div class="c-rem-grid">' + itens.map(function (i) {
      return '<div class="c-rem-item"><span>' + esc(i[0]) + '</span><b>' + i[1] + '</b>' + (i[2] ? '<em>' + esc(i[2]) + '</em>' : '') + '</div>'; }).join('') + '</div>' +
      '<p class="nota">Estimativa, não é o valor final a pagar. Comissão sobre o cash collected, convertida pelo câmbio de referência do CIC. Abaixo do piso do primeiro degrau mantém a taxa de 0,5% e fica sinalizado (regra ainda em definição).</p>';
  }
  function notaMetodo() {
    var extra = periodoAtual().cheio ? '' : ' Com um período diferente do mês inteiro, a meta de calls e de faturamento é proporcional aos dias úteis do período (meta do mês ÷ dias úteis do mês × dias úteis do período); conversão e ticket médio mantêm a meta do mês. A remuneração só aparece quando o período é um mês inteiro.';
    return '<p class="nota">Calls realizadas = reuniões que o closer marcou como "Realizada = Sim" no Pipedrive (reunião passada sem marcação não entra). Vendas e faturamento = negócios ganhos no período, pelo closer do campo Vendedor da Reunião. Ritmo = dias úteis (sem fim de semana e feriados).' + extra + '</p>';
  }
  function cabecaDias(r) {
    var rot = rotuloPeriodo(periodoAtual());
    if (!r.dias_uteis) return rot + ' · sem dias úteis no período';
    return rot + ' · dia útil ' + Math.min(r.dias_decorridos, r.dias_uteis) + ' de ' + r.dias_uteis + (r.dias_restantes ? ' · ' + r.dias_restantes + ' restante' + (r.dias_restantes > 1 ? 's' : '') : ' · período encerrado');
  }

  // Tela do closer

  // Tela do gestor: os closers lado a lado
  function telaClosers() {
    painelMsg('Carregando...');
    var per = periodoAtual();
    Promise.all([carregarClosers(per), carregarDias(per),
      sb.from('faixas_comissao').select('degrau,ordem,faturamento_min,comissao_pct,libera_bonus').order('ordem').then(function (r) { return r.error ? [] : (r.data || []); })]).then(function (rr) {
      var rows = rr[0], diasAll = rr[1], faixas = rr[2];
      var diasDe = function (id) { return diasAll.filter(function (d) { return d.opcao_id === id; }); };
      var closers = rows.filter(function (x) { return x.opcao_id != null; });
      var semDono = rows.filter(function (x) { return x.opcao_id == null; })[0];
      // Sem filtro de closer (Japa, 21/12): a tela é só a visão do time; a visão de cada pessoa fica na Visão do colaborador.
      var h = '<div class="painel-cabeca">' + seletorPeriodo() + '</div>';
      var ligarTudo = function () { ligarPeriodo(telaClosers); ligarGraficos(); };
      if (!closers.length) { $('painel').innerHTML = h + '<p class="painel-msg">Nenhum closer cadastrado.</p>'; ligarTudo(); return; }
      var base = closers[0];
      var soma = function (k) { return closers.reduce(function (a, x) { return a + (N(x[k]) || 0); }, 0); };
      var tCalls = soma('realizadas'), tVendas = soma('vendas'), tFat = soma('faturamento'), tMetaCalls = soma('meta_calls'), tMetaFat = soma('meta_faturamento');
      var tProjFat = base.dias_restantes === 0 ? tFat : (base.dias_decorridos ? tFat / base.dias_decorridos * base.dias_uteis : null);
      var verRem = closers.some(function (x) { return x.degrau != null; });
      var metasPor = {};
      closers.forEach(function (x) { metasPor[x.opcao_id] = metasDoCloser(x); });

      h += '<p class="periodo">' + esc(cabecaDias(base)) + '</p>';
      h += '<div class="kpis">' +
        '<div class="kpi"><div class="kpi-rotulo">Calls realizadas (time)</div><div class="kpi-valor">' + int(tCalls) + '</div><div class="kpi-sub">' + (tMetaCalls ? 'de ' + int(tMetaCalls) + ' na meta' : 'sem meta cadastrada no período') + '</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Conversão do time</div><div class="kpi-valor">' + pct(div(tVendas, tCalls)) + '</div><div class="kpi-sub">' + int(tVendas) + ' venda' + (tVendas === 1 ? '' : 's') + ' em ' + int(tCalls) + ' calls</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Faturamento (time)</div><div class="kpi-valor">' + usd0(tFat) + '</div><div class="kpi-sub">' + (tMetaFat ? 'de ' + usd0(tMetaFat) + ' na meta' : 'sem meta cadastrada no período') + '</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Projeção de faturamento</div><div class="kpi-valor">' + usd0(tProjFat) + '</div><div class="kpi-sub">no ritmo atual do time, por dia útil</div></div></div>';
      h += '<div class="c-graficos">' + graficoRitmo('Faturamento do time, acumulado (US$)', somarDias(diasAll), 'faturamento', tMetaFat, base.dias_uteis, true) +
        graficoRitmo('Calls do time (acumuladas)', somarDias(diasAll), 'calls', tMetaCalls, base.dias_uteis, false) + '</div>' +
        '<div class="c-graficos">' + corridaHtml(closers, 'faturamento', 'meta_faturamento', 'Faturamento por closer', true) + corridaHtml(closers, 'realizadas', 'meta_calls', 'Calls realizadas por closer', false) + '</div>';

      var cab = '<tr><th>Closer</th><th>Calls realizadas</th><th>Conversão</th><th>Vendas</th><th>Ticket médio</th><th>Faturamento</th><th>Projeção de calls</th><th>Projeção de faturamento</th><th>No ritmo</th>' + (verRem ? '<th>Degrau</th><th>Comissão estimada</th>' : '') + '</tr>';
      var corpo = closers.map(function (x) {
        var ms = metasPor[x.opcao_id], bons = ms.filter(function (m) { return m.estado === 's-bom'; }).length;
        var cls = bons === ms.length ? 's-bom' : (bons >= 2 ? 's-ok' : 's-ruim');
        return '<tr><th>' + esc(x.nome) + '</th>' +
          '<td>' + int(N(x.realizadas)) + ' <small>/ ' + (x.meta_calls == null ? '-' : int(N(x.meta_calls))) + '</small></td>' +
          '<td>' + pct(N(x.conversao)) + ' <small>/ ' + pct(N(x.meta_conversao)) + '</small></td>' +
          '<td>' + int(N(x.vendas)) + '</td>' +
          '<td>' + usd0(N(x.ticket_medio)) + '</td>' +
          '<td>' + usd0(N(x.faturamento)) + ' <small>/ ' + (x.meta_faturamento == null ? '-' : usd0(N(x.meta_faturamento))) + '</small></td>' +
          '<td>' + int(N(x.proj_calls)) + '</td><td>' + usd0(N(x.proj_faturamento)) + '</td>' +
          '<td><span class="c-badge ' + cls + '">' + bons + ' de ' + ms.length + '</span></td>' +
          (verRem ? '<td>' + esc(x.degrau || '-') + '</td><td>' + brl(N(x.comissao_estimada_brl)) + '</td>' : '') + '</tr>';
      }).join('') +
        '<tr class="vg-total"><th>Total do time</th><td>' + int(tCalls) + ' <small>/ ' + int(tMetaCalls) + '</small></td><td>' + pct(div(tVendas, tCalls)) + '</td><td>' + int(tVendas) + '</td><td>' + usd0(div(tFat, tVendas)) + '</td>' +
        '<td>' + usd0(tFat) + ' <small>/ ' + usd0(tMetaFat) + '</small></td><td>' + int(soma('proj_calls')) + '</td><td>' + usd0(tProjFat) + '</td><td></td>' + (verRem ? '<td></td><td>' + brl(soma('comissao_estimada_brl')) + '</td>' : '') + '</tr>';
      INFOS.closersMetodo = '<b>Como os números são contados</b>' +
        '<p><b>Calls realizadas:</b> reuniões que o closer marcou como "Realizada = Sim" no Pipedrive. Reunião passada sem marcação não entra.</p>' +
        '<p><b>Vendas e faturamento:</b> negócios ganhos no período, pelo closer do campo Vendedor da Reunião. Toda venda precisa ter closer; venda sem closer ativo aparece no aviso abaixo da tabela.</p>' +
        '<p><b>Ritmo e projeção:</b> por dia útil (sem fim de semana e feriados cadastrados). Projeção = realizado ÷ dias úteis passados × dias úteis do período. A do time usa o total do time.</p>' +
        '<p><b>Traço "ideal" nas barras:</b> onde cada closer deveria estar hoje para fechar o período na meta.</p>' +
        (periodoAtual().cheio ? '' : '<p>Com um período diferente do mês inteiro, a meta de calls e de faturamento é proporcional aos dias úteis do período; conversão e ticket médio mantêm a meta do mês. A remuneração só aparece com o mês inteiro.</p>') +
        '<p>A remuneração só aparece para o próprio closer quando for ligada em cic_config (mostrar_remuneracao_closer).</p>';
      h += '<div class="c-tab-topo"><h3 class="c-sub">Detalhe por closer</h3>' + botaoInfo('closersMetodo', 'Como os números são contados') + '</div>' +
        '<div class="tabela-rolagem"><table class="tabela matriz c-tabela"><thead>' + cab + '</thead><tbody>' + corpo + '</tbody></table></div>';

      if (semDono && (N(semDono.vendas) || N(semDono.realizadas))) {
        h += '<div class="c-banner"><span>' + icone('qualidade') + '</span><div><b>' + int(N(semDono.vendas)) + ' venda' + (N(semDono.vendas) === 1 ? '' : 's') + ' (' + usd0(N(semDono.faturamento)) + ') sem closer válido no período.</b> ' +
          'Toda venda precisa ter closer. O campo Vendedor da Reunião está vazio ou com alguém que não é closer ativo, por isso essas vendas ficam fora do time e o total desta tela fica abaixo do da Início. Total do período com elas: ' + usd0(tFat + (N(semDono.faturamento) || 0)) + '. Corrigir no Pipedrive.</div></div>';
      }

      // as telas individuais, uma por closer (é o que cada um vê)
      h += closers.map(function (x) {
        var ms = metasPor[x.opcao_id];
        var rem = x.degrau != null && window.CIC_PESSOAS && window.CIC_PESSOAS.comissaoBloco
          ? '<h3 class="c-sub">Remuneração</h3><div class="pp"><div class="p-rem">' + window.CIC_PESSOAS.comissaoBloco(x, faixas, cfg, x.dias_restantes === 0, x.nome.split(' ')[0]) + '</div></div>' : '';
        return '<section class="bloco c-bloco"><header class="h-sec"><h2>' + esc(x.nome) + '</h2></header>' + resumoRitmo(x, ms) +
          '<div class="c-metas c-metas-4">' + ms.map(function (m) { return metaHtml(m, x); }).join('') + '</div>' + graficosHtml(x, diasDe(x.opcao_id)) + rem + '</section>';
      }).join('');
      $('painel').innerHTML = h;
      ligarTudo();
    }, painelErro);
  }

  // ---------- gráficos de ritmo: ideal x real x projeção (doc 34) ----------
  // Fonte: função closer_dia() (migration 0020): uma linha por closer e por dia do mês.
  // Ideal = reta do zero até a meta nos dias úteis. Real = acumulado até hoje. Projeção = ritmo atual até o fim do mês.
  var GRAF = {}, grafN = 0;
  function carregarDias(p) {
    return sb.rpc('closer_dia', { p_ini: p.ini, p_fim: p.fim }).then(function (r) { if (r.error) throw r.error; return r.data || []; });
  }
  function passoBonito(x) {
    var p = Math.pow(10, Math.floor(Math.log(x) / Math.LN10)), f = x / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function compacto(v, moeda, comSimbolo) {
    if (!moeda) return nf0.format(v);
    var t = v >= 1000 ? (v / 1000 % 1 === 0 ? nf0.format(v / 1000) : nf1.format(v / 1000)) + ' mil' : nf0.format(v);
    return (comSimbolo ? 'US$ ' : '') + t;
  }
  // soma as linhas dos closers por dia (para o gráfico do time)
  function somarDias(rows) {
    var por = {}, ordem = [];
    rows.forEach(function (x) {
      var k = String(x.dia).slice(0, 10);
      if (!por[k]) { por[k] = { dia: k, util: x.util, calls: 0, faturamento: 0 }; ordem.push(k); }
      por[k].calls += +x.calls; por[k].faturamento += +x.faturamento;
    });
    return ordem.sort().map(function (k) { return por[k]; });
  }
  function serieRitmo(diasRows, campo, meta, nUteis) {
    var hoje = hojeLocal(), acum = 0, uteis = [], real = [0];
    diasRows.slice().sort(function (a, b) { return String(a.dia) < String(b.dia) ? -1 : 1; }).forEach(function (x) {
      acum += +x[campo];
      if (x.util) { uteis.push(String(x.dia).slice(0, 10)); if (String(x.dia).slice(0, 10) <= hoje) real.push(acum); }
    });
    var N = nUteis || uteis.length, k = real.length - 1;
    var ideal = []; for (var i = 0; i <= N; i++) ideal.push(meta * i / N);
    var proj = (k > 0 && k < N) ? real[k] / k * N : null;
    return { N: N, k: k, real: real, ideal: ideal, proj: proj, meta: meta, datas: [''].concat(uteis) };
  }
  // tam (opcional): { W, H } para desenhar mais largo, como na Início (padrão 560 × 250, tela Closers)
  function graficoRitmo(titulo, diasRows, campo, meta, nUteis, moeda, tam) {
    if (!meta || !nUteis || nUteis < 3) return '';
    var S = serieRitmo(diasRows, campo, meta, nUteis), N = S.N, k = S.k;
    var W = (tam && tam.W) || 560, H = (tam && tam.H) || 250, ml = 44, mr = 96, mt = 16, mb = 30, pw = W - ml - mr, ph = H - mt - mb;
    var topo = Math.max(meta, S.proj || 0, S.real[k] || 0) * 1.04, passo = passoBonito(topo / 4); if (!moeda) passo = Math.max(1, Math.ceil(passo)); var ymax = passo * Math.ceil(topo / passo);
    var X = function (i) { return ml + pw * i / N; }, Y = function (v) { return mt + ph * (1 - v / ymax); };
    var f = function (v) { return compacto(v, moeda); }, fs = function (v) { return compacto(v, moeda, true); };
    var g = '', i, t;
    for (t = 0; t <= ymax + 1e-9; t += passo) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" class="g-grade"/><text x="' + (ml - 6) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="g-eixo">' + esc(f(t)) + '</text>';
    var passoX = N <= 10 ? 1 : (N <= 25 ? 5 : Math.ceil(N / 6));
    for (i = 1; i <= N; i++) if (i === 1 || i === N || (i % passoX === 0 && N - i >= passoX / 2)) g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="g-eixo">' + esc(dm(S.datas[i])) + '</text>';
    var pts = function (arr, n) { var o = []; for (var j = 0; j <= n; j++) o.push(X(j).toFixed(1) + ',' + Y(arr[j]).toFixed(1)); return o.join(' '); };
    g += '<polyline points="' + X(0).toFixed(1) + ',' + Y(0).toFixed(1) + ' ' + X(N).toFixed(1) + ',' + Y(meta).toFixed(1) + '" class="g-ideal"/>';
    if (S.proj != null) g += '<polyline points="' + X(k).toFixed(1) + ',' + Y(S.real[k]).toFixed(1) + ' ' + X(N).toFixed(1) + ',' + Y(S.proj).toFixed(1) + '" class="g-proj"/>';
    g += '<polyline points="' + pts(S.real, k) + '" class="g-real"/>';
    // rótulos diretos no fim das linhas
    var yM = Y(meta), yP = S.proj != null ? Y(S.proj) : null;
    if (yP != null && Math.abs(yP - yM) < 14) yP = yM + (yP >= yM ? 14 : -14);
    g += '<text x="' + (W - mr + 6) + '" y="' + (yM + 4).toFixed(1) + '" class="g-rot">Meta ' + esc(f(meta)) + '</text>';
    if (S.proj != null) g += '<text x="' + (W - mr + 6) + '" y="' + (yP + 4).toFixed(1) + '" class="g-rot g-rot-proj">Ritmo ' + esc(f(S.proj)) + '</text>';
    if (k > 0) g += '<circle cx="' + X(k).toFixed(1) + '" cy="' + Y(S.real[k]).toFixed(1) + '" r="5" class="g-hoje"/>';
    g += '<line class="g-mira" x1="0" x2="0" y1="' + mt + '" y2="' + (H - mb) + '" visibility="hidden"/><circle class="g-pt-real" r="4.5" visibility="hidden"/><circle class="g-pt-ideal" r="4" visibility="hidden"/>';
    var id = 'g' + (++grafN);
    GRAF[id] = { S: S, W: W, ml: ml, mr: mr, mt: mt, pw: pw, ph: ph, ymax: ymax, moeda: moeda, X: X, Y: Y };
    var situ = '';
    if (k > 0) {
      var dif = S.real[k] - Math.round(S.ideal[k]);
      situ = dif >= 0 ? 'Adiantado em <b>' + esc(fs(dif)) + '</b> sobre o ideal de hoje' : 'Faltam <b>' + esc(fs(-dif)) + '</b> para o ideal de hoje';
    }
    var tab = '<thead><tr><th>Dia útil</th><th>Real</th><th>Ideal</th><th>Diferença</th></tr></thead><tbody>';
    for (i = 1; i <= N; i++) {
      var temReal = i <= k, idl = Math.round(S.ideal[i]), d = temReal ? S.real[i] - idl : null;
      var fmV = function (v) { return moeda ? usd0(v) : int(v); };
      tab += '<tr><th>' + esc(dm(S.datas[i])) + '</th><td>' + (temReal ? esc(fmV(S.real[i])) : '') + '</td><td>' + esc(fmV(idl)) + '</td>' +
        '<td class="' + (d == null ? '' : (d >= 0 ? 'dif-pos' : 'dif-neg')) + '">' + (d == null ? '' : (d >= 0 ? '+' : '-') + esc(fmV(Math.abs(d)))) + '</td></tr>';
    }
    tab += '</tbody>';
    return '<div class="c-graf" data-g="' + id + '"><div class="c-graf-topo"><h4>' + esc(titulo) + '</h4><span class="c-graf-sit">' + situ + '</span></div>' +
      '<div class="c-graf-leg"><span><i class="l-real"></i>Real</span><span><i class="l-ideal"></i>Ideal (reta até a meta)</span><span><i class="l-proj"></i>Se mantiver o ritmo</span></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(titulo) + ': real, ideal e projeção por dia útil">' + g + '<rect class="g-alvo" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent"/></svg>' +
      '<div class="c-tip" hidden></div><details class="c-graf-tab"><summary>Ver em tabela</summary><table class="tabela c-tabela c-tab-graf">' + tab + '</table></details></div>';
  }
  function graficosHtml(r, diasRows) {
    if (!diasRows || !diasRows.length) return '';
    var n = N(r.dias_uteis);
    return '<div class="c-graficos">' + graficoRitmo('Faturamento acumulado (US$)', diasRows, 'faturamento', N(r.meta_faturamento), n, true) +
      graficoRitmo('Calls realizadas acumuladas', diasRows, 'calls', N(r.meta_calls), n, false) + '</div>';
  }
  function ligarGraficos() {
    Array.prototype.forEach.call(document.querySelectorAll('.c-graf[data-g]'), function (el) {
      var G = GRAF[el.dataset.g]; if (!G || el.dataset.lig) return; el.dataset.lig = '1';
      var svg = el.querySelector('svg'), alvo = el.querySelector('.g-alvo'), mira = el.querySelector('.g-mira'),
          pr = el.querySelector('.g-pt-real'), pi = el.querySelector('.g-pt-ideal'), tip = el.querySelector('.c-tip');
      function sai() { mira.setAttribute('visibility', 'hidden'); pr.setAttribute('visibility', 'hidden'); pi.setAttribute('visibility', 'hidden'); tip.hidden = true; }
      function move(ev) {
        var box = svg.getBoundingClientRect(), cx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - box.left) / box.width * G.W;
        var i = Math.round((cx - G.ml) / G.pw * G.S.N); i = Math.max(1, Math.min(G.S.N, i));
        var S = G.S, x = G.X(i), fm = function (v) { return G.moeda ? usd0(Math.round(v)) : int(Math.round(v)); };
        mira.setAttribute('x1', x); mira.setAttribute('x2', x); mira.setAttribute('visibility', 'visible');
        pi.setAttribute('cx', x); pi.setAttribute('cy', G.Y(S.ideal[i])); pi.setAttribute('visibility', 'visible');
        var h = '<b>Dia útil ' + i + ' · ' + esc(dm(S.datas[i])) + '</b>';
        if (i <= S.k) {
          pr.setAttribute('cx', x); pr.setAttribute('cy', G.Y(S.real[i])); pr.setAttribute('visibility', 'visible');
          var d = S.real[i] - Math.round(S.ideal[i]);
          h += '<div>Real: ' + esc(G.moeda ? usd0(S.real[i]) : int(S.real[i])) + '</div><div>Ideal: ' + esc(fm(S.ideal[i])) + '</div><div>' + (d >= 0 ? 'Adiantado ' : 'Atrasado ') + esc(fm(Math.abs(d))) + '</div>';
        } else {
          pr.setAttribute('visibility', 'hidden');
          var pj = S.proj != null ? S.proj * i / S.N : null;
          h += '<div>Ideal: ' + esc(fm(S.ideal[i])) + '</div>' + (pj != null ? '<div>No ritmo atual: ' + esc(fm(pj)) + '</div>' : '');
        }
        tip.innerHTML = h; tip.hidden = false;
        var px = x / G.W * box.width, w = tip.offsetWidth;
        tip.style.left = (px + 14 + w > box.width ? px - w - 14 : px + 14) + 'px'; tip.style.top = '36px';
      }
      alvo.addEventListener('mousemove', move); alvo.addEventListener('mouseleave', sai);
      alvo.addEventListener('touchstart', move, { passive: true }); alvo.addEventListener('touchmove', move, { passive: true });
    });
  }
  // corrida entre closers: % da meta de cada um contra onde deveria estar hoje
  function corridaHtml(closers, campo, metaCampo, rot, moeda) {
    var r0 = closers[0], esp = r0.dias_uteis ? Math.min(1, r0.dias_decorridos / r0.dias_uteis) : 0;
    var lin = closers.filter(function (x) { return N(x[metaCampo]); }).map(function (x) {
      var v = N(x[campo]) || 0, m = N(x[metaCampo]), p = v / m;
      return { nome: x.nome, v: v, p: p, est: p >= esp ? 's-bom' : (p >= esp * 0.8 ? 's-ok' : 's-ruim') };
    }).sort(function (a, b) { return b.p - a.p; });
    return '<div class="c-corrida"><h4>' + esc(rot) + '</h4>' +
      lin.map(function (x, i) {
        return '<div class="c-corrida-linha ' + x.est + '"><span class="c-corrida-nome">' + esc(x.nome) + '</span><div class="regua-trilho"><div class="regua-feito" style="width:' + Math.min(100, Math.round(x.p * 100)) + '%"></div><div class="regua-marco" style="left:' + Math.round(esp * 100) + '%" title="Onde deveria estar hoje: ' + nf0.format(esp * 100) + '% do período"></div>' + (i === 0 ? '<span class="regua-marco-rot" style="left:' + Math.round(esp * 100) + '%">ideal</span>' : '') + '</div><span class="c-corrida-val">' + esc(moeda ? usd0(x.v) : int(x.v)) + ' <small>' + nf0.format(x.p * 100) + '%</small></span></div>';
      }).join('') + '</div>';
  }

  // ---------- analise de calls (doc 33) ----------
  // A tela le vw_calls (lista) e call_detalhe() (uma call inteira).
  // O relatorio vem pronto da rubrica, em partes numeradas. Em vez de remontar
  // cada parte aqui, a tela fatia o texto nos titulos "## " e vira um bloco que
  // abre e fecha. Assim a ordem e sempre a da rubrica: se a Gabi mudar a ordem
  // ou os titulos, a tela acompanha sozinha, sem mexer em codigo.
  var callAberta = null;
  var filtroCallCloser = '';
  var buscaCall = '';          // texto da busca; quando tem algo, o período é ignorado
  var callGrupos = null;       // quais meses e semanas estão abertos na lista

  // A lista cresce todo dia e ler 90 linhas seguidas não ajuda ninguém. Então ela
  // vem dobrada por mês e, dentro do mês, por semana (segunda a domingo). Tudo
  // continua numa tabela só, com linhas de grupo no meio: assim as colunas ficam
  // alinhadas, o que não aconteceria com uma tabela por semana.
  function segundaDa(isoData) {
    var d = dataDe(String(isoData).slice(0, 10));
    var dia = d.getDay();                       // 0 = domingo
    d.setDate(d.getDate() - (dia === 0 ? 6 : dia - 1));
    return iso(d);
  }
  // usa o rotuloMes de cima (minúsculo, para frases) e só sobe a inicial, que
  // aqui o rótulo é um título de grupo
  function tituloMes(ym) {
    var p = String(ym).split('-');
    if (!MESES[Number(p[1]) - 1]) return 'Sem data';   // call sem a data preenchida
    var t = rotuloMes(ym);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function rotuloSemana(seg) {
    var d = dataDe(seg);
    var fim = new Date(d.getTime()); fim.setDate(fim.getDate() + 6);
    var cur = function (x) {
      var dd = x.getDate(), mm = x.getMonth() + 1;
      return (dd < 10 ? '0' : '') + dd + '/' + (mm < 10 ? '0' : '') + mm;
    };
    return 'Semana de ' + cur(d) + ' a ' + cur(fim);
  }
  // Monta a árvore mês > semana > calls, já na ordem em que as linhas vieram
  // do banco (mais recente primeiro), sem reordenar nada.
  function agruparCalls(linhas) {
    var meses = [], porMes = {};
    linhas.forEach(function (c) {
      var dia = String(c.data_call || '').slice(0, 10);
      if (!dia) { dia = '0000-00-00'; }
      var ym = dia.slice(0, 7);
      if (!porMes[ym]) { porMes[ym] = { chave: ym, calls: [], semanas: [], porSem: {} }; meses.push(porMes[ym]); }
      var m = porMes[ym];
      m.calls.push(c);
      var sem = dia === '0000-00-00' ? 'sem-data' : segundaDa(dia);
      if (!m.porSem[sem]) { m.porSem[sem] = { chave: sem, calls: [] }; m.semanas.push(m.porSem[sem]); }
      m.porSem[sem].calls.push(c);
    });
    return meses;
  }
  // Notas de rubricas com pesos diferentes não se somam (régua: rubrica_nota, migration 0028).
  // A lista é uma só desde 22/12 (pedido do Nirlando), então a média sai separada por régua
  // quando o grupo mistura: até 21/12 é V03/V04, de 22/12 em diante é V05.
  function reguaCall(c) { return c.rubrica_nota || c.prompt_versao || '?'; }
  function nomeReguaCall(rg) { return rg === 'V03' ? 'V03/V04' : rg; }
  function mediasPorRegua(calls) {
    var por = {};
    calls.forEach(function (c) {
      if (c.nota_final == null) return;
      var k = reguaCall(c); (por[k] = por[k] || []).push(Number(c.nota_final));
    });
    return Object.keys(por).sort().map(function (k) {
      return { regua: k, nome: nomeReguaCall(k), media: por[k].reduce(function (a, b) { return a + b; }, 0) / por[k].length, n: por[k].length };
    });
  }
  function resumoGrupo(calls) {
    var ms = mediasPorRegua(calls);
    return int(calls.length) + ' call' + (calls.length > 1 ? 's' : '') +
      (!ms.length ? '' : ms.length === 1 ? ' · nota média ' + nota1(ms[0].media)
        : ' · nota média ' + ms.map(function (m) { return esc(m.nome) + ' ' + nota1(m.media); }).join(' · '));
  }

  var RESULTADO_ROT = {
    pago_na_call: 'Pago na call', compromisso_verbal: 'Compromisso verbal',
    follow_up_marcado: 'Follow-up marcado', sem_proximo_passo: 'Sem próximo passo', recusou: 'Recusou'
  };
  var PERSONA_ROT = {
    conjuge_de_americano: 'Cônjuge de americano', conjuge_que_acompanhou: 'Cônjuge que acompanhou',
    estudante_opt: 'Estudante com OPT', estudante_cpt: 'Estudante com CPT',
    funcionario_corporativo: 'Funcionário corporativo', subemprego: 'Subemprego',
    jovem_ou_filho: 'Jovem ou filho', sem_status: 'Sem status', nao_se_encaixa: 'Não se encaixa'
  };
  function rot(mapa, v) { return v ? (mapa[v] || String(v).replace(/_/g, ' ')) : '-'; }

  // Definições das personas (resumo da rubrica, partes "Regra de perfil" e "Público"). Vão no botão i.
  var PERSONA_DEF = [
    ['conjuge_de_americano', 'Casado(a) com americano(a). Observar como o casal decide.'],
    ['conjuge_que_acompanhou', 'Foi para os EUA acompanhando a mudança do cônjuge (transferência, trabalho ou estudo). Observar como o casal decide e a carreira que ficou para trás. Pode comprar se tiver permissão de trabalho.'],
    ['funcionario_corporativo', 'Já trabalha no corporativo e quer mudar de cargo, empresa ou área. Observar o motivo da mudança e por que agora.'],
    ['subemprego', 'Em trabalho braçal ou exaustivo e quer ir para o corporativo. Observar o impacto da rotina atual e o que já tentou.'],
    ['jovem_ou_filho', 'Jovem, filho de brasileiro, que estuda e quer entrar no mercado. Observar quem decide e quem paga.'],
    ['estudante_opt', 'Estudante com OPT. Só pode comprar se a faculdade já liberou a busca de vagas.'],
    ['estudante_cpt', 'Estudante com CPT. Pode comprar.'],
    ['sem_status', 'Sem status ou sem permissão de trabalho. Não pode comprar e deve ser desqualificado.']
  ];
  function infoPersonas(c) {
    c = c || {};
    var topo;
    if (c.persona === 'nao_se_encaixa' && c.persona_motivo) {
      topo = '<p><strong>Por que este lead não se encaixa</strong><br>' + esc(c.persona_motivo) + '</p>' +
        (c.persona_gap ? '<p><strong>Perfil que faltou</strong><br>' + esc(c.persona_gap) + '</p>' : '');
    } else if (c.persona === 'nao_se_encaixa') {
      topo = '<p><strong>Não se encaixa</strong>: o lead não corresponde a nenhum dos perfis abaixo. Esta análise foi feita antes da rubrica V04 e não tem o motivo escrito; o retrato do lead está em "Perfil do cliente".</p>';
    } else {
      topo = '<p><strong>Não se encaixa</strong> é usado quando o lead não corresponde a nenhum dos perfis abaixo. Nesses casos a análise traz o motivo e o perfil que faltou.</p>';
    }
    return '<b>Personas</b>' + topo +
      '<p>Os perfis em que o agente classifica o lead:</p><table><tbody>' +
      PERSONA_DEF.map(function (x) { return '<tr' + (x[0] === c.persona ? ' class="persona-atual"' : '') + '><th>' + esc(PERSONA_ROT[x[0]]) + '</th><td>' + esc(x[1]) + '</td></tr>'; }).join('') +
      '</tbody></table>';
  }

  // Gaps de persona (Japa, 19/12): os "não se encaixa" agrupados pelo perfil que faltou (persona_gap,
  // rubrica V04). Mostra quais perfis se repetem e por isso merecem virar persona. Segue os filtros da lista.
  // Agrupa pelo texto exato: a rubrica reaproveita os exemplos, mas textos parecidos ainda podem vir separados.
  var SEM_INFO = 'sem informação suficiente';
  function gapsPersonaHtml(linhas) {
    var nse = linhas.filter(function (c) { return c.persona === 'nao_se_encaixa'; });
    if (!nse.length) return '';
    var grupos = {}, ordem = [], semMotivo = 0;
    nse.forEach(function (c) {
      if (!c.persona_gap) { semMotivo++; return; }
      var k = c.persona_gap.trim();
      var chave = k.toLowerCase();
      if (!grupos[chave]) { grupos[chave] = { rot: k, calls: [] }; ordem.push(chave); }
      grupos[chave].calls.push(c);
    });
    var lista = ordem.map(function (k) { return grupos[k]; }).sort(function (a, b) {
      var sa = a.rot.toLowerCase() === SEM_INFO, sb2 = b.rot.toLowerCase() === SEM_INFO;
      if (sa !== sb2) return sa ? 1 : -1;
      return (b.calls.length - a.calls.length) || a.rot.localeCompare(b.rot);
    });
    var candidatos = lista.filter(function (g) { return g.rot.toLowerCase() !== SEM_INFO; });
    INFOS.gaps = '<b>Gaps de persona</b>' +
      '<p>Leads que a análise classificou como "não se encaixa", agrupados pelo <strong>perfil que faltou</strong>. Perfil que se repete é candidato a persona nova.</p>' +
      '<p>"Sem informação suficiente" fica separado: a call não trouxe dado para classificar, então não é candidato a persona.</p>' +
      '<p>O agrupamento é pelo texto. Perfis parecidos escritos de jeitos diferentes aparecem em linhas separadas.</p>' +
      '<p>Segue os filtros da lista (período, closer e busca). Análises anteriores à rubrica V04 não têm o perfil que faltou.</p>';
    var corpo = lista.map(function (g) {
      var semInfo = g.rot.toLowerCase() === SEM_INFO;
      return '<tr' + (semInfo ? ' class="gap-seminfo"' : '') + '><td class="gap-rot">' + esc(g.rot) + '</td><td class="n">' + int(g.calls.length) + '</td><td>' +
        g.calls.map(function (c) {
          return '<button type="button" class="gap-lead" data-id="' + c.id + '" title="' + esc(c.persona_motivo || '') + '">' + esc(c.lead || ('negócio ' + c.negocio_id)) + '</button>';
        }).join('') + '</td></tr>';
    }).join('');
    return '<details class="call-parte gaps-bloco"><summary><span class="cp-seta">›</span>Gaps de persona <span class="gaps-resumo">' +
      int(nse.length) + ' de ' + int(linhas.length) + ' leads não se encaixam (' + pct(nse.length / linhas.length) + ')' +
      (candidatos.length ? ' · ' + int(candidatos.length) + (candidatos.length > 1 ? ' perfis que faltaram' : ' perfil que faltou') : '') +
      '</span> ' + botaoInfo('gaps', 'Como ler os gaps de persona') + '</summary>' +
      '<div class="gaps-corpo">' +
      (lista.length ? '<div class="tabela-rolagem"><table class="tabela lista gaps-tabela"><thead><tr><th>Perfil que faltou</th><th class="n">Leads</th><th>Quem (clique para abrir; passe o mouse para ver o motivo)</th></tr></thead><tbody>' + corpo + '</tbody></table></div>' : '') +
      (semMotivo ? '<p class="nota">' + int(semMotivo) + ' análise' + (semMotivo > 1 ? 's' : '') + ' "não se encaixa" sem o perfil que faltou (feita' + (semMotivo > 1 ? 's' : '') + ' antes da rubrica V04).</p>' : '') +
      '</div></details>';
  }

  // D1 a D7 saíram da tela (Japa, 19/12): mostra o nome da etapa no lugar do código.
  // Vale para as análises antigas, sem reprocessar. A rubrica ainda escreve os códigos até a V04.
  var ETAPA_NOME = { 1: 'Conexão', 2: 'Situação e problema', 3: 'Consciência da solução', 4: 'Consequências', 5: 'Transição', 6: 'Apresentação', 7: 'Compromisso' };
  function semCodigoEtapa(txt) {
    return String(txt || '')
      .replace(/\bD([1-7])\s*\(([^)\n]+)\)/g, '$2')        // "D2 (Situação e problema)" -> "Situação e problema"
      .replace(/\bE \((Objeções)\)/g, '$1')                 // "E (Objeções)" -> "Objeções"
      .replace(/\s\((?:D[1-7]|E)\)/g, '')                   // "Problema (D2)" -> "Problema"
      .replace(/\bD([1-7])\.\s+/g, '')                      // "D1. Conexão" -> "Conexão"
      .replace(/\bD([1-7])\b/g, function (m, n) { return ETAPA_NOME[n]; });   // "D6, por pitch" -> "Apresentação, por pitch"
  }
  var ITEM_NOME = { conexao: 'Conexão', situacao: 'Situação', problema: 'Problema', solucao: 'Solução', consequencia: 'Consequência',
    transicao: 'Transição', pitch: 'Pitch', comprometimento: 'Comprometimento', objecoes: 'Objeções', conducao: 'Condução' };
  function infoPesos(notas) {
    if (!notas || !notas.length) return '<b>Peso de cada etapa</b><p>Esta análise não gravou as notas por etapa.</p>';
    var soma = notas.reduce(function (a, x) { return a + (x.avaliado === false ? 0 : (+x.peso || 0)); }, 0);
    return '<b>Peso de cada etapa</b><p>A nota final é a média das etapas ponderada por estes pesos. Etapa não avaliada sai da conta, e a base fica menor que 100.</p>' +
      '<table><thead><tr><th>Etapa</th><th class="n">Peso</th><th class="n">Nota</th></tr></thead><tbody>' +
      notas.map(function (x) {
        return '<tr><td>' + esc(ITEM_NOME[x.item] || String(x.item || '').replace(/_/g, ' ')) + '</td><td class="n">' + int(+x.peso) + '</td><td class="n">' +
          (x.avaliado === false || x.nota == null ? 'não avaliada' : esc(String(x.nota).replace('.', ','))) + '</td></tr>';
      }).join('') + '<tr><th>Base desta call</th><th class="n">' + int(soma) + '</th><th></th></tr></tbody></table>';
  }

  function nota1(v) { return v == null ? '-' : Number(v).toFixed(1).replace('.', ','); }
  function corNota(v) { return v == null ? '' : (v >= 7 ? 's-bom' : (v >= 5 ? 's-ok' : 's-ruim')); }

  // 2026-12-16 -> 16/12/2026 com o dia da semana discreto ao lado
  function dataBr(iso) {
    if (!iso) return '-';
    var p = String(iso).slice(0, 10).split('-');
    if (p.length !== 3) return esc(iso);
    return dmy(iso);
  }

  // markdown simples: so o que a rubrica gera (titulos, negrito, listas e tabelas)
  function md(txt) {
    var linhas = String(txt || '').split('\n');
    var out = [], tabela = [], lista = false;
    function fechaLista() { if (lista) { out.push('</ul>'); lista = false; } }
    function fechaTabela() {
      if (!tabela.length) return;
      var cels = function (l) { return l.replace(/^\||\|$/g, '').split('|').map(function (c) { return esc(c.trim()); }); };
      var cab = cels(tabela[0]);
      var corpo = tabela.slice(tabela.length > 1 && /^[\s|:-]+$/.test(tabela[1]) ? 2 : 1);
      out.push('<div class="tabela-rolagem"><table class="tabela lista"><thead><tr>' +
        cab.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>' +
        corpo.map(function (l) { return '<tr>' + cels(l).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</tbody></table></div>');
      tabela = [];
    }
    linhas.forEach(function (l) {
      var t = l.trim();
      if (/^\|.*\|$/.test(t)) { fechaLista(); tabela.push(t); return; }
      fechaTabela();
      if (!t) { fechaLista(); return; }
      var inline = function (x) {
        return esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>');
      };
      var m = t.match(/^(#{1,4})\s+(.*)$/);
      if (m) { fechaLista(); out.push('<h' + (m[1].length + 1) + ' class="md-h">' + inline(m[2]) + '</h' + (m[1].length + 1) + '>'); return; }
      if (/^[-*]\s+/.test(t)) { if (!lista) { out.push('<ul class="md-ul">'); lista = true; } out.push('<li>' + inline(t.replace(/^[-*]\s+/, '')) + '</li>'); return; }
      fechaLista();
      out.push('<p class="md-p">' + inline(t) + '</p>');
    });
    fechaLista(); fechaTabela();
    return out.join('');
  }

  // Grifa, dentro do texto ja renderizado, as citacoes que a conferencia nao
  // achou na transcricao. O texto da citacao pode aparecer com aspas curvas ou
  // retas, entao tenta as duas formas e desiste em silencio se nao casar.
  function grifarSemLastro(html, conf) {
    var itens = (conf && conf.detalhe) || [];
    itens.forEach(function (x) {
      var bruto = String(x.citacao || '').trim();
      if (bruto.length < 12) return;
      var parcial = x.status === 'parcial';
      var dica = parcial
        ? 'Trecho encontrado só em parte na transcrição'
        : 'Trecho não encontrado na transcrição';
      var cls = parcial ? 'sem-lastro parcial' : 'sem-lastro';
      var tentativas = [esc(bruto), esc(bruto.replace(/["']/g, '\u201d')), esc(bruto.replace(/[\u201c\u201d]/g, '"'))];
      for (var i = 0; i < tentativas.length; i++) {
        var alvo = tentativas[i];
        if (alvo && html.indexOf(alvo) >= 0) {
          html = html.split(alvo).join('<mark class="' + cls + '" title="' + esc(dica) + '">' + alvo + '</mark>');
          return;
        }
      }
    });
    return html;
  }

  // Quebra o relatorio nas partes numeradas da rubrica. A ultima parte e o bloco
  // de dados para o sistema (JSON), que nao interessa a quem le.
  function fatiarRelatorio(texto) {
    var linhas = String(texto || '').split('\n');

    // O nível do título varia de uma análise para outra: a rubrica não fixa
    // se a parte é ## ou ###, e o modelo escolhe. O que não varia é que as
    // nove partes são numeradas, então o corte é pela numeração.
    // Se por algum motivo não houver numeração, cai para qualquer título.
    var corta = function (regra) {
      var partes = [], atual = null;
      linhas.forEach(function (l) {
        var m = l.match(regra);
        if (m) { atual = { titulo: m[1].trim(), linhas: [] }; partes.push(atual); return; }
        if (atual) atual.linhas.push(l);
      });
      return partes;
    };

    var partes = corta(/^\s*#{1,6}\s*\d+\s*[.)-]\s*(.+)$/);
    if (partes.length < 3) { partes = corta(/^\s*#{2,6}\s+(.+)$/); }

    return partes.filter(function (p) {
      return !/dados para o sistema|json/i.test(p.titulo);
    }).map(function (p) {
      return { titulo: p.titulo.replace(/^\d+\s*[.)-]\s*/, '').replace(/\*\*/g, '').trim(),
               corpo: p.linhas.join('\n').trim() };
    });
  }

  function telaCalls() {
    if (callAberta) { return telaCallDetalhe(callAberta); }
    painelMsg('Carregando...');
    var per = periodoAtual();
    var termo = buscaCall.trim();
    var q = sb.from('vw_calls').select('*');

    if (termo) {
      // Procurar é diferente de filtrar: quem digita um nome quer achar a call,
      // não achar a call dentro do mês que estava selecionado. Por isso a busca
      // passa por cima do período e varre todo o histórico.
      // Vírgula e parênteses são a sintaxe do filtro do banco, então saem do termo.
      var t = termo.replace(/[,()*\\%]/g, ' ').trim();
      q = q.or(['lead', 'email', 'telefone', 'closer_nome', 'resumo', 'persona', 'resultado']
        .map(function (campo) { return campo + '.ilike.%' + t + '%'; }).join(','));
    } else {
      q = q.gte('data_call', per.ini).lte('data_call', per.fim);
    }

    q.order('data_call', { ascending: false, nullsFirst: false }).order('id', { ascending: false })
      .limit(500).then(function (r) {
      if (r.error) throw r.error;
      var todas = r.data || [];
      // Lista única, sem filtro de rubrica (pedido do Nirlando, 22/12). A versão de cada
      // análise aparece só dentro dela, ao lado do Salvar em PDF.
      var daVersao = todas;

      var closers = [];
      daVersao.forEach(function (c) { if (c.closer_nome && closers.indexOf(c.closer_nome) < 0) closers.push(c.closer_nome); });
      closers.sort();
      var linhas = filtroCallCloser ? daVersao.filter(function (c) { return c.closer_nome === filtroCallCloser; }) : daVersao;

      var seletorCl = '<div class="filtros"><label class="seletor">Closer <select id="f-call-closer"><option value="">Time todo</option>' +
        closers.map(function (n) { return '<option value="' + esc(n) + '"' + (n === filtroCallCloser ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') +
        '</select></label></div>';
      var campoBusca = '<div class="busca-cal"><input type="search" id="f-call-busca" class="campo-busca" ' +
        'placeholder="Buscar por lead, e-mail, closer ou palavra do resumo" value="' + esc(termo) + '">' +
        (termo ? '<button type="button" class="btn-pil" id="limpar-busca">Limpar busca</button>' : '') + '</div>';
      var h = '<div class="painel-cabeca">' + (termo ? '' : seletorPeriodo()) + seletorCl + '</div>';

      var ligarTudo = function () {
        ligarPeriodo(telaCalls);
        var f = $('f-call-closer');
        if (f) f.addEventListener('change', function () { filtroCallCloser = f.value; telaCalls(); });

        var fb = $('f-call-busca');
        if (fb) {
          // só busca ao confirmar: refazer a consulta a cada tecla castiga o banco
          fb.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { buscaCall = fb.value; telaCalls(); }
          });
          fb.addEventListener('search', function () { buscaCall = fb.value; telaCalls(); });
          if (termo) { fb.focus(); fb.setSelectionRange(fb.value.length, fb.value.length); }
        }
        var lb = $('limpar-busca');
        if (lb) lb.addEventListener('click', function () { buscaCall = ''; telaCalls(); });
      };

      if (!linhas.length) {
        $('painel').innerHTML = h + campoBusca + '<p class="painel-msg">' +
          (termo ? 'Nada encontrado para “' + esc(termo) + '”.' : 'Nenhuma call analisada no período.') + '</p>';
        ligarTudo(); return;
      }

      // período que cruza 22/12 tem duas réguas: as médias saem lado a lado, nunca somadas
      var medias = mediasPorRegua(linhas);
      var semPasso = linhas.filter(function (c) { return c.resultado === 'sem_proximo_passo'; }).length;

      h += '<p class="periodo">' + (termo
        ? int(linhas.length) + ' resultado' + (linhas.length > 1 ? 's' : '') + ' para “' + esc(termo) + '”, em todo o histórico'
        : esc(rotuloPeriodo(per))) + '</p>';
      h += '<div class="kpis">' +
        '<div class="kpi"><div class="kpi-rotulo">Calls analisadas</div><div class="kpi-valor">' + int(linhas.length) + '</div><div class="kpi-sub">' + (filtroCallCloser ? esc(filtroCallCloser) : 'time todo') + '</div></div>' +
        (medias.length > 1
          ? '<div class="kpi"><div class="kpi-rotulo">Nota média</div><div class="kpi-valor kpi-medias">' +
              medias.map(function (m) { return '<span>' + nota1(m.media) + ' <small>' + esc(m.nome) + '</small></span>'; }).join('') +
              '</div><div class="kpi-sub">rubricas com pesos diferentes: médias separadas</div></div>'
          : '<div class="kpi"><div class="kpi-rotulo">Nota média</div><div class="kpi-valor">' + nota1(medias.length ? medias[0].media : null) + '</div><div class="kpi-sub">de 0 a 10' +
              (medias.length ? ', pela rubrica ' + esc(medias[0].nome) : '') + '</div></div>') +
        '<div class="kpi"><div class="kpi-rotulo">Sem próximo passo</div><div class="kpi-valor">' + int(semPasso) + '</div><div class="kpi-sub">de ' + int(linhas.length) + ' calls no período</div></div></div>';

      h += '<div class="c-banner"><span>' + icone('info') + '</span><div>A nota mede <b>como a call foi conduzida</b>, não o resultado: uma call que fechou pode ter nota baixa, e uma que não fechou pode ter sido bem conduzida. Por isso a coluna Resultado anda sempre ao lado da nota.</div></div>';

      h += gapsPersonaHtml(linhas);
      h += campoBusca;

      var linhaCall = function (c, extra) {
        return '<tr class="call-linha' + (extra ? ' de-grupo' : '') + '" data-id="' + c.id + '"' + (extra || '') + '>' +
          '<td class="data-cel">' + dataBr(c.data_call) + '</td>' +
          '<td class="quebra"><b>' + esc(c.lead || ('negócio ' + c.negocio_id)) + '</b></td>' +
          '<td>' + esc(c.closer_nome || '-') + '</td>' +
          '<td class="n">' + (c.nota_final == null
            ? '<span class="c-badge nota sem-nota" title="A rubrica manda não dar nota nesta conversa">-</span>'
            : '<span class="c-badge nota ' + corNota(c.nota_final) + '">' + nota1(c.nota_final) + '</span>') + '</td>' +
          '<td>' + esc(rot(RESULTADO_ROT, c.resultado)) + '</td>' +
          '<td>' + esc(rot(PERSONA_ROT, c.persona)) + '</td>' +
          '<td class="call-acoes"><button class="btn-secundario btn-call" data-id="' + c.id + '">Abrir</button>' +
          '<button class="btn-secundario btn-call-pdf" data-id="' + c.id + '" title="Abre a análise pronta para salvar em PDF">PDF</button></td></tr>';
      };

      var corpo;
      if (termo) {
        // Quem busca quer o resultado na cara, não dentro de uma gaveta.
        corpo = linhas.map(function (c) { return linhaCall(c, false); }).join('');
      } else {
        var meses = agruparCalls(linhas);
        // Primeira vez na tela: abre o mês mais recente e, dentro dele, a semana
        // mais recente. O resto fica fechado. Depois disso vale o que a pessoa abriu.
        // Vale também quando a pessoa troca o período ou o closer: se nada do que
        // está na tela agora estiver aberto, ela cairia numa lista toda fechada.
        if (!callGrupos) callGrupos = {};
        var algumAberto = meses.some(function (m) { return callGrupos['m:' + m.chave]; });
        if (!algumAberto && meses[0]) {
          callGrupos['m:' + meses[0].chave] = true;
          if (meses[0].semanas[0]) callGrupos['s:' + meses[0].chave + '|' + meses[0].semanas[0].chave] = true;
        }
        var cabecaGrupo = function (titulo, meta, aberto, nivel) {
          return '<td colspan="7"><button type="button" class="g-btn ' + nivel + '" aria-expanded="' + aberto + '">' +
            '<span class="cp-seta">›</span><span class="g-titulo">' + esc(titulo) + '</span>' +
            '<small class="g-meta">' + meta + '</small></button></td>';
        };
        corpo = meses.map(function (m) {
          var idM = 'm:' + m.chave, abertoM = !!callGrupos[idM];
          var linhasM = '<tr class="linha-grupo linha-mes' + (abertoM ? ' aberta' : '') + '" data-g="' + esc(idM) + '">' +
            cabecaGrupo(tituloMes(m.chave), resumoGrupo(m.calls), abertoM, "n-mes") + '</tr>';
          linhasM += m.semanas.map(function (s) {
            var idS = 's:' + m.chave + '|' + s.chave, abertoS = !!callGrupos[idS];
            var rotS = s.chave === 'sem-data' ? 'Sem data' : rotuloSemana(s.chave);
            var h2 = '<tr class="linha-grupo linha-semana' + (abertoS ? ' aberta' : '') + '" data-g="' + esc(idS) +
              '" data-pai="' + esc(idM) + '"' + (abertoM ? '' : ' hidden') + '>' +
              cabecaGrupo(rotS, resumoGrupo(s.calls), abertoS, 'n-semana') + '</tr>';
            h2 += s.calls.map(function (c) {
              return linhaCall(c, ' data-pai="' + esc(idS) + '" data-avo="' + esc(idM) + '"' +
                (abertoM && abertoS ? '' : ' hidden'));
            }).join('');
            return h2;
          }).join('');
          return linhasM;
        }).join('');
      }

      // larguras fixas: sem elas as colunas mudavam de lugar a cada grupo aberto
      // ou fechado, porque a tabela se remedia pelo conteúdo que está visível
      h += '<div class="tabela-rolagem"><table class="tabela lista t-calls' + (termo ? '' : ' agrupada') + '">' +
        '<thead><tr><th>Data</th><th>Lead</th><th>Closer</th>' +
        '<th class="n">Nota</th>' +
        '<th>Resultado</th><th>Persona</th><th></th></tr></thead><tbody>' +
        corpo + '</tbody></table></div>';

      $('painel').innerHTML = h;
      ligarTudo();

      // Abrir e fechar os grupos mexe só na classe das linhas, sem refazer a
      // consulta nem remontar a tabela: fechar um mês com 60 calls é instantâneo.
      // Fechar o mês esconde as semanas dele e as calls das semanas; reabrir
      // devolve cada semana como ela estava, em vez de abrir tudo.
      var pintarGrupos = function () {
        Array.prototype.forEach.call(document.querySelectorAll('tr.linha-semana'), function (tr) {
          tr.hidden = !callGrupos[tr.dataset.pai];
          tr.classList.toggle('aberta', !!callGrupos[tr.dataset.g]);
        });
        Array.prototype.forEach.call(document.querySelectorAll('tr.call-linha.de-grupo'), function (tr) {
          tr.hidden = !(callGrupos[tr.dataset.avo] && callGrupos[tr.dataset.pai]);
        });
        Array.prototype.forEach.call(document.querySelectorAll('tr.linha-grupo'), function (tr) {
          var aberto = !!callGrupos[tr.dataset.g];
          tr.classList.toggle('aberta', aberto);
          var b = tr.querySelector('.g-btn');
          if (b) b.setAttribute('aria-expanded', String(aberto));
        });
      };
      Array.prototype.forEach.call(document.querySelectorAll('tr.linha-grupo'), function (tr) {
        tr.addEventListener('click', function () {
          var g = tr.dataset.g;
          callGrupos[g] = !callGrupos[g];
          tr.classList.toggle('aberta', !!callGrupos[g]);
          pintarGrupos();
        });
      });

      Array.prototype.forEach.call(document.querySelectorAll('.btn-call'), function (b) {
        b.addEventListener('click', function () { callAberta = Number(b.dataset.id); telaCallDetalhe(callAberta); });
      });
      Array.prototype.forEach.call(document.querySelectorAll('.gap-lead'), function (b) {
        b.addEventListener('click', function () { callAberta = Number(b.dataset.id); telaCallDetalhe(callAberta); });
      });
      Array.prototype.forEach.call(document.querySelectorAll('.btn-call-pdf'), function (b) {
        b.addEventListener('click', function () { callAberta = Number(b.dataset.id); telaCallDetalhe(callAberta, true); });
      });
    }).catch(painelErro);
  }

  // volta o cabeçalho padrão da tela quando sai da análise aberta
  function restaurarTituloCalls() {
    var t = $('tela-titulo'); t.classList.remove('ct-call'); t.textContent = rotTela('calls');
    $('tela-desc').textContent = TELAS.calls.desc;
  }
  function telaCallDetalhe(id, imprimir) {
    painelMsg('Carregando a call...');
    sb.rpc('call_detalhe', { p_id: id }).then(function (r) {
      if (r.error) throw r.error;
      var d = r.data;
      if (!d) { painelMsg('Call não encontrada.'); return; }
      var c = d.call || {};
      var conf = d.conferencia || {};

      // os tres links do topo. O que ainda nao existe vira pastilha apagada,
      // para o gestor saber que o link falta em vez de achar que nunca houve.
      // A gravacao do Meet demora a ficar pronta, e um robo volta a procurar
      // de hora em hora durante tres dias, entao o aviso muda com a idade da call.
      var recente = (function () {
        if (!c.data_call) return false;
        var d = new Date(String(c.data_call).slice(0, 10) + 'T12:00:00');
        return (Date.now() - d.getTime()) < 3 * 24 * 60 * 60 * 1000;
      })();

      var links = [
        ['link_gravacao', 'Gravação da call',
          recente ? 'Gravação processando' : 'Gravação indisponível',
          recente ? 'O Google ainda está gerando o vídeo. O sistema volta a procurar de hora em hora.'
                  : 'Não foi encontrada no Google Meet. Pode ter sido apagada ou a call não foi gravada.'],
        ['link_transcricao', 'Transcrição', 'Transcrição indisponível',
          'O arquivo da transcrição não foi encontrado no Drive.'],
        ['link_negocio', 'Negócio no Pipedrive', 'Negócio não vinculado',
          'Esta análise não está ligada a um negócio do Pipedrive.']
      ].map(function (x) {
        if (c[x[0]]) {
          return '<a class="btn-link-call" href="' + esc(c[x[0]]) + '" target="_blank" rel="noopener">' + x[1] + ' ↗</a>';
        }
        return '<span class="btn-link-call vazio" title="' + esc(x[3]) + '">' + esc(x[2]) + '</span>';
      }).join('');

      var h = '<div class="painel-cabeca call-topo"><button type="button" class="btn-pil" id="voltar-calls">← Voltar para a lista</button>' +
        (c.prompt_versao ? '<span class="tag-versao grande" title="Rubrica usada nesta análise. Notas de rubricas com pesos diferentes não se comparam.">Rubrica ' + esc(c.prompt_versao) + '</span>' : '') +
        '<button type="button" class="btn-secundario" id="call-pdf">Salvar em PDF</button></div>';
      // V05: duas notas (técnica e condução) e dois indicadores (perguntas e fala)
      var v05 = c.nota_conducao != null || c.perguntas_closer != null;
      var CRIT = { dialogo: 'diálogo', linguagem: 'linguagem', aprofundamento: 'aprofundamento', controle: 'controle' };
      var crits = Array.isArray(c.conducao) ? c.conducao : [];
      // Análise de rubrica anterior (V03/V04): os mesmos cartões aparecem, avisando que a
      // rubrica da época não media isso (pedido do Japa, 22/12). Nada é inventado ou recalculado.
      var naoMedia = function (rotulo) {
        return '<div class="kpi kpi-nao-medido"><div class="kpi-rotulo">' + rotulo + '</div><div class="kpi-valor kpi-txt">não avaliado</div>' +
          '<div class="kpi-sub">a rubrica ' + esc(c.prompt_versao || 'desta análise') + ' ainda não media isso</div></div>';
      };
      var kpisV05 = !v05 ? naoMedia('Condução da call') + naoMedia('Perguntas do closer') + naoMedia('Fala na call') :
        '<div class="kpi"><div class="kpi-rotulo">Condução da call</div><div class="kpi-valor' + (c.nota_conducao == null ? ' kpi-txt' : '') + '">' +
          (c.nota_conducao == null ? '-' : nota1(c.nota_conducao)) + '</div><div class="kpi-sub">' +
          (crits.length ? crits.map(function (x) { return esc(CRIT[x.criterio] || x.criterio || '?') + ' ' + (x.nota == null ? '-' : esc(String(x.nota))); }).join(' · ')
            : 'fora da nota técnica') + '</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Perguntas do closer</div><div class="kpi-valor">' + (c.perguntas_closer == null ? '-' : int(c.perguntas_closer)) +
          '</div><div class="kpi-sub">que pediam resposta do lead</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Fala na call</div><div class="kpi-valor kpi-txt">' +
          (c.fala_lead_pct == null ? '-' : 'lead ' + int(c.fala_lead_pct) + '% · closer ' + int(c.fala_closer_pct) + '%') +
          '</div><div class="kpi-sub">estimativa pelo volume de texto, não entra na nota</div></div>';
      h += '<div class="so-impressao call-impressao-topo"><b>Análise de Call</b> · ' + esc(c.lead || '-') + ' · ' + dataBr(c.data_call) + ' · ' + esc(c.closer_nome || '-') + '</div>';
      INFOS.personas = infoPersonas(c);
      INFOS.pesos = infoPesos(d.notas);
      h += '<div class="kpis call-kpis">' +
        '<div class="kpi"><div class="kpi-rotulo">' + (v05 ? 'Nota técnica' : 'Nota') + '</div><div class="kpi-valor' + (c.nota_final == null ? ' kpi-txt' : '') + '">' +
          (c.nota_final == null ? 'não avaliada' : nota1(c.nota_final)) + '</div><div class="kpi-sub">' +
          (c.nota_final == null ? 'a rubrica manda não dar nota nesta conversa'
            : (Number(c.pesos_avaliados) < 100 ? 'base ' + int(c.pesos_avaliados) + ', uma etapa não pôde ser avaliada' : 'base 100') +
              (v05 ? '' : ' · rubrica ' + esc(c.prompt_versao || '') + ', inclui a condução')) + '</div></div>' +
        kpisV05 +
        '<div class="kpi"><div class="kpi-rotulo">Resultado</div><div class="kpi-valor kpi-txt">' + esc(rot(RESULTADO_ROT, c.resultado)) + '</div><div class="kpi-sub">' + esc(c.closer_nome || 'closer não identificado') + '</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Persona ' + botaoInfo('personas', 'O que é cada persona') + '</div><div class="kpi-valor kpi-txt">' + esc(rot(PERSONA_ROT, c.persona)) + '</div><div class="kpi-sub">' +
          (c.persona_gap ? '<span class="persona-gap">' + esc(c.persona_gap) + '</span>' : '') +
          (c.nivel_consciencia ? 'consciência: ' + esc(String(c.nivel_consciencia).replace(/_/g, ' ')) : '') + '</div></div>' +
        '<div class="kpi"><div class="kpi-rotulo">Duração</div><div class="kpi-valor kpi-txt">' +
          (c.duracao_min ? int(c.duracao_min) + ' min' : '-') + '</div><div class="kpi-sub">' +
          (c.duracao_min ? (Number(c.duracao_min) > 60 ? 'acima da referência de 30 a 50 min' : 'referência: 30 a 50 min') : 'a transcrição desta call não traz o tempo') + '</div></div></div>' +
        (links ? '<div class="call-links">' + links + '</div>' : '');

      var pend = d.pendencias || [];
      var graves = pend.filter(function (x) { return x.severidade === 'alta'; });
      if (graves.length) {
        h += '<div class="c-banner"><span>' + icone('qualidade') + '</span><div><b>' + int(graves.length) + ' pendência' + (graves.length > 1 ? 's graves' : ' grave') + ' nesta call.</b><ul class="md-ul">' +
          graves.map(function (x) { return '<li>' + esc(semCodigoEtapa(x.texto || '')) + '</li>'; }).join('') + '</ul></div></div>';
      }

      var partes = fatiarRelatorio(semCodigoEtapa(d.relatorio_md));
      if (partes.length) {
        h += '<div class="call-partes">' + partes.map(function (p, i) {
          var aberto = (i === 0 || /feedback/i.test(p.titulo)) ? ' open' : '';
          var pesos = /notas/i.test(p.titulo) ? '<p class="call-pesos">Peso de cada etapa ' + botaoInfo('pesos', 'Peso de cada etapa') + '</p>' : '';
          return '<details class="call-parte"' + aberto + '><summary><span class="cp-seta">›</span>' + esc(p.titulo) + '</summary>' +
            '<div class="md">' + grifarSemLastro(md(p.corpo), conf) + pesos + '</div></details>';
        }).join('') + '</div>';
      } else if (d.relatorio_md) {
        h += '<section class="bloco c-bloco"><div class="md">' + grifarSemLastro(md(semCodigoEtapa(d.relatorio_md)), conf) + '</div></section>';
      } else {
        h += '<p class="painel-msg">Esta análise foi gravada sem o relatório.</p>';
      }

      if (pend.length) {
        h += '<details class="call-parte"><summary><span class="cp-seta">›</span>Pendências Registradas</summary>' +
          '<div class="tabela-rolagem"><table class="tabela lista"><thead><tr><th>Gravidade</th><th>Tipo</th><th class="call-txt">O que é</th></tr></thead><tbody>' +
          pend.map(function (x) {
            var cls = x.severidade === 'alta' ? 's-ruim' : (x.severidade === 'media' ? 's-ok' : '');
            return '<tr><td><span class="c-badge ' + cls + '">' + esc(x.severidade || '-') + '</span></td><td>' + esc(String(x.tipo || '').replace(/_/g, ' ')) + '</td><td class="call-txt">' + esc(semCodigoEtapa(x.texto || '')) + '</td></tr>';
          }).join('') + '</tbody></table></div></details>';
      }

      var sl = Number(c.citacoes_nao_encontradas) || 0;
      h += '<p class="c-sub nota-rodape">Analisado pela rubrica ' + esc(c.prompt_versao || '?') + ', modelo ' + esc(c.modelo || '?') + '. ' +
        (c.citacoes_total ? int(c.citacoes_total) + ' citação' + (c.citacoes_total > 1 ? 'ões conferidas' : ' conferida') + ' contra a transcrição' +
          (sl ? ', <b>' + int(sl) + ' sem confirmação</b> (grifado no texto).' : ', todas confirmadas.') : 'Sem conferência de citação nesta versão.') + '</p>';

      $('painel').innerHTML = h;
      // Título da página vira a identificação da call (22/12): lead, deal e data saem dos cartões
      // e sobem para o cabeçalho. O contato e o closer ficam na linha de baixo.
      // sem o deal no título (22/12): o botão "Negócio no Pipedrive" logo abaixo já leva ao negócio
      $('tela-titulo').innerHTML = '<span class="ct-tela">Análise de Call</span>' +
        '<span class="ct-sep" aria-hidden="true"></span><span class="ct-lead">' + esc(c.lead || 'Lead sem nome') + '</span>' +
        '<span class="ct-sep" aria-hidden="true"></span><span class="ct-meta">' + dataBr(c.data_call) + '</span>';
      $('tela-titulo').classList.add('ct-call');
      $('tela-desc').textContent = [c.email, c.telefone, c.closer_nome ? 'call com ' + c.closer_nome : ''].filter(Boolean).join(' · ');
      var v = $('voltar-calls');
      if (v) v.addEventListener('click', function () { callAberta = null; restaurarTituloCalls(); telaCalls(); });
      var nomePdf = 'Analise de Call - ' + String(c.lead || 'lead').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() + ' - ' + String(c.data_call || '').slice(0, 10);
      var bp = $('call-pdf');
      if (bp) bp.addEventListener('click', function () { imprimirCall(nomePdf); });
      if (imprimir) imprimirCall(nomePdf);
    }).catch(painelErro);
  }

  // PDF pela impressão do navegador (decisão de 19/12): abre todas as partes, usa o nome
  // da call como nome sugerido do arquivo e chama a janela de impressão ("Salvar como PDF").
  function imprimirCall(nome) {
    var abertas = [];
    Array.prototype.forEach.call(document.querySelectorAll('#painel details'), function (d) { if (!d.open) { abertas.push(d); d.open = true; } });
    var titulo = document.title;
    document.title = nome;
    document.body.classList.add('imprimindo-call');
    var volta = function () {
      document.title = titulo;
      document.body.classList.remove('imprimindo-call');
      abertas.forEach(function (d) { d.open = false; });
      window.removeEventListener('afterprint', volta);
    };
    window.addEventListener('afterprint', volta);
    setTimeout(function () { window.print(); }, 50);
  }


  // ---------- tela dos SDRs (doc 37, refeita em 21/12) ----------
  // Só o gestor. Fontes (migration 0030): sdr_funil (funil por SDR, base por evento, leads diferentes),
  // sdr_atividades (atividades concluídas no Pipedrive por tipo) e reativacao_periodo (origem "Ativação de Base").
  function dmy(d) { var p = String(d).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function dm(d) { var p = String(d).slice(0, 10).split('-'); return p[2] + '/' + p[1]; }
  function kpiSdr(rot, val, sub) {
    return '<div class="kpi"><div class="kpi-rotulo">' + esc(rot) + '</div><div class="kpi-valor">' + val + '</div>' + (sub ? '<div class="kpi-sub">' + esc(sub) + '</div>' : '') + '</div>';
  }
  function durS(s) {
    if (s == null || isNaN(s)) return '-';
    s = Math.round(s); var m = Math.floor(s / 60), ss = s % 60;
    return m ? m + 'min' + (ss < 10 ? '0' : '') + ss : ss + 's';
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('.sem-btn, .sem-todos') : null; if (!t) return;
    var wrap = t.closest('.sem-tabela'); if (!wrap) return;
    function por(g, abrir) { g.classList.toggle('aberta', abrir); var b = g.querySelector('.sem-btn'); if (b) b.setAttribute('aria-expanded', String(abrir)); }
    if (t.classList.contains('sem-todos')) {
      Array.prototype.forEach.call(wrap.querySelectorAll('.sem-grupo'), function (g) { por(g, t.dataset.acao === 'abrir'); });
    } else { var g = t.closest('.sem-grupo'); por(g, !g.classList.contains('aberta')); }
  });
  function rpcSdr(nome, per) {
    return sb.rpc(nome, { p_ini: per.ini, p_fim: per.fim }).then(function (r) { if (r.error) throw r.error; return r.data || []; });
  }
  var SDR_CAMPOS = ['leads', 'mqls', 'ligacoes', 'ligados', 'atendidos', 'conversados', 'conversa_s', 'agendamentos', 'a_realizar', 'realizadas', 'noshow'];
  function somaFunil(rows) {
    var t = {}; SDR_CAMPOS.forEach(function (k) { t[k] = 0; });
    rows.forEach(function (x) { SDR_CAMPOS.forEach(function (k) { t[k] += N(x[k]) || 0; }); });
    return t;
  }
  // colunas do funil: k = campo, de = etapa da taxa de passagem
  var SDR_COLS = [
    { k: 'leads', rot: 'Leads' },
    { k: 'mqls', rot: 'MQLs', de: 'leads', deRot: 'leads' },
    { k: 'ligados', rot: 'Leads ligados', de: 'mqls', deRot: 'MQLs' },
    { k: 'atendidos', rot: 'Atendidos', de: 'ligados', deRot: 'ligados' },
    { k: 'conversados', rot: 'Conversa +1 min', de: 'atendidos', deRot: 'atendidos' },
    { k: 'agendamentos', rot: 'Agendamentos', de: 'mqls', deRot: 'MQLs' },
    { k: 'realizadas', rot: 'Realizadas', de: 'agendamentos', deRot: 'agendam.' }
  ];
  var SDR_LIG = { ligados: 1, atendidos: 1, conversados: 1 };
  function celFunil(x, c, ia) {
    if (ia && c.k !== 'agendamentos' && c.k !== 'realizadas') return '<td>-</td>';
    if (!x.ligacoes && SDR_LIG[c.k]) return '<td>-</td>';   // SDR sem ligações no JustCall (ex.: Social Selling)
    var h = int(x[c.k]);
    if (c.de && !(ia && c.de === 'mqls')) h += '<span class="vg-tx">' + esc(pct(div(x[c.k], x[c.de]))) + '</span>';
    return '<td>' + h + '</td>';
  }
  function linhaFunil(nome, x, cls, ia) {
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + nome + '</th>' + SDR_COLS.map(function (c) { return celFunil(x, c, ia); }).join('') +
      '<td class="sdr-esf">' + (ia || !x.ligacoes ? '-' : int(x.ligacoes) + (x.agendamentos ? '<span class="vg-tx">' + nf1.format(x.ligacoes / x.agendamentos) + ' por agend.</span>' : '')) + '</td>' +
      '<td>' + (ia || !x.conversados ? '-' : esc(durS(div(x.conversa_s, x.conversados)))) + '</td></tr>';
  }
  function cabFunil(primeira) {
    return '<thead><tr><th>' + primeira + '</th>' + SDR_COLS.map(function (c) { return '<th>' + esc(c.rot) + (c.de ? '<span>% sobre ' + esc(c.deRot) + '</span>' : '') + '</th>'; }).join('') +
      '<th class="sdr-esf">Ligações<span>por agendamento</span></th><th>Tempo médio<span>conversa +1 min</span></th></tr></thead>';
  }
  function infosSdr() {
    var at = (cfg.justcall_atendida_min_s != null ? cfg.justcall_atendida_min_s : 10), co = (cfg.justcall_conversa_min_s != null ? cfg.justcall_conversa_min_s : 60);
    INFOS.sdrFunil = '<b>Funil dos SDRs</b>' +
      '<p>Cada coluna conta <b>leads diferentes</b> no dia do próprio evento, a mesma regra do Funil e da Início. Por isso uma taxa pode passar de 100%.</p>' +
      '<p><b>Leads e MQLs:</b> negócios criados (ou que viraram MQL) no período cujo dono no Pipedrive é o SDR, ou que têm o SDR em Pré Vendas da Reunião (o dono passa para o closer quando a call é agendada).</p>' +
      '<p><b>Leads ligados:</b> telefones diferentes que receberam ligação de saída do SDR no JustCall. <b>Atendidos:</b> atendeu e conversou ' + at + ' s ou mais (abaixo disso é caixa postal ou o lead desligou). <b>Conversa +1 min:</b> conversa de ' + co + ' s ou mais.</p>' +
      '<p><b>Agendamentos:</b> negócios com o SDR em Pré Vendas da Reunião, pelo dia em que foram agendados. A taxa é sobre os MQLs. <b>Realizadas:</b> Reunião Realizada = Sim, pelo dia da reunião.</p>' +
      '<p><b>Ligações</b> é o total de discagens (um lead pode receber várias). Tempo médio = média das conversas de +1 min.</p>' +
      '<p>A IA SDR entra no total e só tem agendamentos e realizadas (não tem leads nem ligações próprias).</p>';
    INFOS.sdrAtiv = '<b>Atividades concluídas no Pipedrive</b>' +
      '<p>Atividades do SDR (dono da atividade) marcadas como feitas, pelo dia em que foram concluídas. O tipo WhatsApp é a cadência de mensagens de pré-vendas; serve como termômetro do trabalho no WhatsApp.</p>' +
      '<p><b>Fechadas pelo sistema</b> não contam no total: são as que a limpeza automática concluiu quando o negócio foi perdido, ganho ou agendado (até 2 minutos do evento). Ligação, SMS e reuniões já nascem concluídas e sempre contam.</p>';
    INFOS.sdrReat = '<b>Reativação de base</b>' +
      '<p><b>Reativação</b> = negócio com origem "Ativação de Base" no Pipedrive, creditado a quem está em Pré Vendas da Reunião (SDR, IA ou closer). Agendamentos e realizadas pelo dia do evento; vendas e faturamento pelo dia do ganho.</p>';
  }
  function telaSdrs() {
    painelMsg('Carregando...');
    var per = periodoAtual();
    Promise.all([rpcSdr('sdr_funil', per), rpcSdr('sdr_atividades', per), rpcSdr('reativacao_periodo', per),
                 rpcSdr('realizadas_periodo', per), carregarClosers(per)]).then(function (res) {
      var fun = res[0], atv = res[1], reat = res[2], real = res[3], cls = res[4];
      infosSdr();
      var h = '<div class="painel-cabeca">' + seletorPeriodo() + '</div>';
      var tot = fun.filter(function (x) { return x.dia == null; });
      var hum = tot.filter(function (x) { return x.tipo !== 'ia'; }), ias = tot.filter(function (x) { return x.tipo === 'ia'; });
      var th = somaFunil(tot), tia = somaFunil(ias);   // total com a IA (Japa, 21/12)
      h += '<p class="periodo">' + esc(rotuloPeriodo(per)) + '</p><div class="kpis">' +
        kpiSdr('Leads', int(th.leads), int(th.mqls) + ' MQLs (' + pct(div(th.mqls, th.leads)) + ')') +
        kpiSdr('Leads ligados', int(th.ligados), int(th.ligacoes) + ' ligações no total') +
        kpiSdr('Conversa +1 min', int(th.conversados), pct(div(th.conversados, th.ligados)) + ' dos leads ligados') +
        kpiSdr('Agendamentos', int(th.agendamentos), (ias.length ? int(tia.agendamentos) + ' da IA · ' : '') + (th.a_realizar ? int(th.a_realizar) + ' por acontecer' : pct(div(th.agendamentos, th.mqls)) + ' dos MQLs')) +
        kpiSdr('Realizadas', int(th.realizadas), (ias.length ? int(tia.realizadas) + ' da IA · ' : '') + int(th.noshow) + ' no-show') + '</div>';
      h += blocoMetaCalls(real, cls, per);
      // 1. funil por SDR
      h += '<section class="bloco"><header class="vg-cabeca"><h2>Funil por SDR</h2> ' + botaoInfo('sdrFunil', 'Como ler o funil dos SDRs') + '</header>';
      if (!tot.length) h += '<p class="painel-msg">Nenhum número de SDR neste período.</p>';
      else h += '<div class="tabela-rolagem"><table class="tabela matriz c-tabela sdr-funil">' + cabFunil('SDR') + '<tbody>' +
        hum.map(function (x) { return linhaFunil(esc(x.nome), x, '', false); }).join('') +
        ias.map(function (x) { return linhaFunil(esc(x.nome), x, '', true); }).join('') +
        (tot.length > 1 ? linhaFunil('Total' + (ias.length ? ' <small>(com a IA)</small>' : ''), th, 'vg-total', false) : '') +
        '</tbody></table></div>';
      h += '</section>';
      // 2. atividades por tipo
      h += blocoAtividades(atv);
      // 3. reativação
      h += blocoReativacao(reat);
      var s = fun.length && fun[0].sincronizado_em;
      h += '<p class="nota">Ligações do JustCall atualizadas de hora em hora' + (s ? ' (última atualização ' + esc(new Date(s).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + ')' : '') + '. Pipedrive a cada 10 minutos.</p>';
      $('painel').innerHTML = h;
      ligarPeriodo(telaSdrs);
      ligarGraficos();
    }, painelErro);
  }
  // Meta de calls realizadas (Japa, 21/12): meta = soma das metas de calls dos closers no período (proporcional aos dias
  // úteis, closer_periodo); real = todas as calls realizadas da empresa pelo dia da reunião, venha de quem agendou.
  function blocoMetaCalls(real, cls, per) {
    var closers = cls.filter(function (x) { return x.opcao_id != null; }), base = closers[0];
    var meta = closers.reduce(function (a, x) { return a + (N(x.meta_calls) || 0); }, 0);
    var tot = real.reduce(function (a, x) { return a + x.realizadas; }, 0);
    var orig = {}, ordem = {};
    real.forEach(function (x) { orig[x.quem] = (orig[x.quem] || 0) + x.realizadas; ordem[x.quem] = x.ordem; });
    INFOS.sdrMeta = '<b>Meta de calls realizadas</b>' +
      '<p><b>Meta:</b> a soma das metas de calls realizadas dos closers, a mesma da tela Closers. Fora do mês cheio, ela é proporcional aos dias úteis do período.</p>' +
      '<p><b>Real:</b> todas as calls realizadas da empresa (Reunião Realizada = Sim), pelo dia da reunião, venha de quem agendou: SDRs, IA SDR, closers ou outros. A divisão por origem fica embaixo da barra.</p>' +
      '<p><b>Ideal até hoje:</b> a meta dividida pelos dias úteis, até hoje. <b>Ritmo:</b> onde o mês fecha se continuar no ritmo dos dias úteis que já passaram. Fim de semana e feriado contam no dia útil anterior.</p>';
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Meta de calls realizadas</h2> ' + botaoInfo('sdrMeta', 'Como a meta de calls é contada') + '</header>';
    if (!base || !meta) return h + '<p class="painel-msg">Sem meta de calls dos closers cadastrada neste período.</p></section>';
    var porDia = {}, rows = [], ultimoUtil = null;
    diasEntre(per.ini, per.fim).forEach(function (d) { porDia[d] = 0; });
    real.forEach(function (x) { var d = String(x.dia).slice(0, 10); if (porDia[d] != null) porDia[d] += x.realizadas; });
    Object.keys(porDia).sort().forEach(function (d) {
      if (diaUtil(d)) { ultimoUtil = { dia: d, util: true, calls: porDia[d] }; rows.push(ultimoUtil); }
      else if (ultimoUtil) ultimoUtil.calls += porDia[d];
      else rows.push({ dia: d, util: false, calls: porDia[d] });
    });
    var du = N(base.dias_uteis), dd = N(base.dias_decorridos), dr = N(base.dias_restantes);
    var idl = du && dr ? meta * dd / du : null;
    var pj = dr === 0 ? tot : (dd ? tot / dd * du : null);
    h += '<div class="c-graficos">' + graficoRitmo('Calls realizadas acumuladas (empresa)', rows, 'calls', meta, du, false, { W: 1000, H: 280 }) + '</div>';
    var sub = nf0.format(tot / meta * 100) + '% da meta' +
      (idl != null ? ' · traço tracejado: ideal até hoje (' + int(Math.round(idl)) + ')' : '') +
      (pj != null && dr ? ' · traço cheio: onde fecha no ritmo atual (' + int(Math.round(pj)) + ')' : '');
    h += '<div class="h-metas"><div class="h-meta-item"><span class="h-item-rot">Calls realizadas</span><span class="h-item-val">' + int(tot) + ' <small>de ' + int(meta) + '</small></span>' +
      '<div class="regua-trilho"><div class="regua-feito" style="width:' + Math.min(100, Math.round(tot / meta * 100)) + '%"></div>' +
      (idl != null ? '<div class="regua-ideal" style="left:' + Math.min(100, Math.round(idl / meta * 100)) + '%" title="Ideal até hoje (dias úteis)"></div>' : '') +
      (pj != null && dr ? '<div class="regua-marco" style="left:' + Math.min(100, Math.round(pj / meta * 100)) + '%" title="Onde fecha no ritmo atual"></div>' : '') + '</div>' +
      '<span class="h-item-sub">' + esc(sub) + '</span>' +
      (tot ? '<span class="h-item-sub sdr-orig">Quem agendou: ' + Object.keys(orig).sort(function (a, b) { return (ordem[a] - ordem[b]) || (orig[b] - orig[a]); }).map(function (k) { return esc(k) + ' <b>' + int(orig[k]) + '</b>'; }).join(' · ') + '</span>' : '') +
      '</div></div>';
    return h + '</section>';
  }
  // Barras deitadas (Japa, 21/12): um grupo por tipo (o tipo com mais atividades primeiro) e, dentro dele,
  // uma barra por SDR, de quem mais concluiu para quem menos. Escala única para comparar os tipos.
  var CORES_SDR = ['var(--navy)', 'var(--whiskey)', '#8a9bb0', '#c9a27e', '#5f6f62'];
  function blocoAtividades(atv) {
    var p = atv.filter(function (x) { return x.dia == null; });
    var pessoas = [], v = {}, sis = {}, ptot = {}, ttot = {};
    p.forEach(function (x) {
      if (pessoas.indexOf(x.nome) < 0) pessoas.push(x.nome);
      v[x.rotulo] = v[x.rotulo] || {};
      v[x.rotulo][x.nome] = (v[x.rotulo][x.nome] || 0) + x.feitas;
      sis[x.nome] = (sis[x.nome] || 0) + x.pelo_sistema;
      ptot[x.nome] = (ptot[x.nome] || 0) + x.feitas;
      ttot[x.rotulo] = (ttot[x.rotulo] || 0) + x.feitas;
    });
    pessoas.sort(function (a, b) { return (ptot[b] || 0) - (ptot[a] || 0); });
    var cor = {}; pessoas.forEach(function (n, i) { cor[n] = CORES_SDR[i % CORES_SDR.length]; });
    var tipos = Object.keys(ttot).filter(function (t) { return ttot[t] > 0; }).sort(function (a, b) { return ttot[b] - ttot[a]; });
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Atividades concluídas no Pipedrive</h2> ' + botaoInfo('sdrAtiv', 'Como as atividades são contadas') + '</header>';
    if (!tipos.length) return h + '<p class="painel-msg">Nenhuma atividade concluída neste período.</p></section>';
    var max = 0; tipos.forEach(function (t) { pessoas.forEach(function (n) { max = Math.max(max, v[t][n] || 0); }); });
    var tg = pessoas.reduce(function (a, n) { return a + (ptot[n] || 0); }, 0);
    h += '<div class="atv-leg">' + pessoas.map(function (n) { return '<span><i style="background:' + cor[n] + '"></i>' + esc(n) + ' <b>' + int(ptot[n] || 0) + '</b></span>'; }).join('') +
      '<span class="atv-leg-tot">Total <b>' + int(tg) + '</b></span></div><div class="atv-grade">';
    h += tipos.map(function (t) {
      var ord = pessoas.slice().sort(function (a, b) { return (v[t][b] || 0) - (v[t][a] || 0); });
      return '<div class="atv-grupo"><div class="atv-tipo">' + esc(t) + ' <b>' + int(ttot[t]) + '</b></div>' + ord.map(function (n) {
        var q = v[t][n] || 0;
        return '<div class="atv-linha" title="' + esc(n + ': ' + q + ' ' + t) + '"><span class="atv-nome">' + esc(n) + '</span><span class="atv-trilho"><span class="atv-barra" style="width:' +
          (max ? (q / max * 100).toFixed(1) : 0) + '%;background:' + cor[n] + '"></span></span><span class="atv-val">' + int(q) + '</span></div>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    var sg = pessoas.filter(function (n) { return sis[n]; });
    if (sg.length) h += '<p class="nota">Fechadas pelo sistema, que não contam: ' + sg.map(function (n) { return esc(n) + ' ' + int(sis[n]); }).join(' · ') + '.</p>';
    return h + '</section>';
  }
  function blocoReativacao(reat) {
    var ordem = { sdr: 0, ia: 1, closer: 2, outros: 3 }, grp = {}, lista = [];
    reat.forEach(function (x) {
      var k = x.papel + '|' + x.nome;
      if (!grp[k]) { grp[k] = { nome: x.nome, papel: x.papel, ag: 0, re: 0, vd: 0, fat: 0 }; lista.push(grp[k]); }
      var g = grp[k]; g.ag += x.agendamentos; g.re += x.realizadas; g.vd += x.vendas; g.fat += N(x.faturamento) || 0;
    });
    lista.sort(function (a, b) { return (ordem[a.papel] - ordem[b.papel]) || (b.ag - a.ag) || a.nome.localeCompare(b.nome); });
    var t = { ag: 0, re: 0, vd: 0, fat: 0 };
    lista.forEach(function (g) { t.ag += g.ag; t.re += g.re; t.vd += g.vd; t.fat += g.fat; });
    var ROT = { sdr: 'SDR', ia: 'IA', closer: 'Closer', outros: '' };
    var linha = function (nome, g, cls) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + nome + '</th><td>' + int(g.ag) + '</td><td>' + int(g.re) + '<span class="vg-tx">' + esc(pct(div(g.re, g.ag))) + '</span></td><td>' + int(g.vd) + '</td><td>' + usd0(g.fat) + '</td></tr>';
    };
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Reativação de base</h2> ' + botaoInfo('sdrReat', 'Como a reativação é contada') + '</header>' +
      '<div class="kpis">' + kpiSdr('Agendamentos de reativação', int(t.ag), int(t.re) + ' realizadas') + kpiSdr('Vendas da reativação', int(t.vd), usd0(t.fat) + ' de faturamento') + '</div>';
    if (!lista.length) return h + '<p class="painel-msg">Nenhuma reativação neste período.</p></section>';
    return h + '<div class="tabela-rolagem"><table class="tabela matriz c-tabela"><thead><tr><th>Quem agendou</th><th>Agendamentos</th><th>Realizadas<span>% sobre agendamentos</span></th><th>Vendas</th><th>Faturamento</th></tr></thead><tbody>' +
      lista.map(function (g) { return linha(esc(g.nome) + (ROT[g.papel] ? ' <small>' + ROT[g.papel] + '</small>' : ''), g, g.papel === 'ia' ? 'c-ia' : ''); }).join('') +
      linha('Total', t, 'vg-total') + '</tbody></table></div></section>';
  }

  // ---------- Marketing (Japa, 26/12, doc 48) ----------
  // Base em coorte: os leads que entraram no período e o que aconteceu com eles depois (mkt_coorte, migration 0036).
  // Equação da receita (vídeo G4, 4min40): faturamento = leads × % MQL × % oportunidade × % venda × ticket médio.
  // Oportunidade = call realizada (o lead que o pré-vendas passou e o closer atendeu). 2º nível: % agendamento × show-up.
  // COC (custo da operação comercial) fica pendente até os custos do comercial serem cadastrados.
  function selectsMkt() {
    var h = '<div class="filtros">' + selectFunil();
    h += seletorEventos(false);
    h += '<label class="seletor">Visão <select id="f-visao">' + Object.keys(VISOES).map(function (k) {
      return '<option value="' + k + '"' + (filtro.visao === k ? ' selected' : '') + '>' + VISOES[k] + '</option>'; }).join('') + '</select></label>';
    return h + '</div>';
  }
  // Período anterior com o mesmo número de dias corridos já vividos. Mês: mesmo trecho do mês anterior (1 a 26/12 contra 1 a 26/11).
  function periodoAnterior(p) {
    var hoje = hojeLocal(), fim = p.fim < hoje ? p.fim : hoje, n = Math.round((dataDe(fim) - dataDe(p.ini)) / 864e5);
    if (p.ini.slice(8) === '01' && (p.cheio || p.fim >= hoje)) {
      var ini = somaDia(p.ini, -1).slice(0, 7) + '-01', f = somaDia(ini, n), lim = somaDia(p.ini, -1);
      return { ini: ini, fim: f < lim ? f : lim };
    }
    return { ini: somaDia(p.ini, -(n + 1)), fim: somaDia(p.ini, -1) };
  }
  function filtraLeads(rows) {
    return rows.filter(function (r) {
      if (filtro.funil !== 'todos' && r.funil_id !== filtro.funil) return false;
      if (filtro.funil === 'todos' && foraDoTotal(r.funil_id)) return false;
      if (filtro.visao === 'trafego' && r.tipo !== 'trafego') return false;
      if (filtro.visao === 'organico' && r.tipo === 'trafego') return false;
      return true;
    });
  }
  function filtraVerba(rows) {
    if (filtro.visao === 'organico') return [];
    return rows.filter(function (v) {
      if (filtro.funil !== 'todos') return v.funil_id === filtro.funil;
      return !(foraDoTotal(v.funil_id));
    });
  }
  function mediana(arr) {
    var a = arr.filter(function (x) { return x != null && !isNaN(x); }).map(Number).sort(function (x, y) { return x - y; });
    if (!a.length) return null; var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function aggMkt(rows, verba) {
    var t = { L: rows.length, M: 0, A: 0, R: 0, V: 0, F: 0, C: 0, P: 0, AB: 0, Vp: 0, Fp: 0, verba: verba || 0 };
    rows.forEach(function (r) {
      if (r.mql) t.M++; if (r.agendado) t.A++; if (r.realizado) t.R++;
      if (r.venda) { t.V++; t.F += N(r.valor) || 0; t.C += N(r.cash) || 0; if (r.tipo === 'trafego') { t.Vp++; t.Fp += N(r.valor) || 0; } }
      if (r.perdido) t.P++; if (r.aberto) t.AB++;
    });
    t.m = div(t.M, t.L); t.o = div(t.R, t.M); t.v = div(t.R ? t.V : null, t.R); t.t = div(t.F, t.V);
    t.ag = div(t.A, t.M); t.su = div(t.R, t.A);
    return t;
  }
  function somaVerba(rows) { return rows.reduce(function (a, v) { return a + (N(v.verba) || 0); }, 0); }
  function dias1(v) { return v == null ? '-' : nf1.format(v) + ' d'; }
  function horas1(v) { return v == null ? '-' : v < 48 ? nf0.format(v) + ' h' : nf1.format(v / 24) + ' d'; }
  function varMkt(a, b, fmt, pp) {
    if (a == null || b == null) return '';
    var d = a - b; if (Math.abs(d) < 1e-9) return '<span class="mk-var">= período anterior</span>';
    var rel = b ? d / Math.abs(b) : null, forte = rel == null || Math.abs(rel) >= 0.1;
    return '<span class="mk-var ' + (forte ? (d > 0 ? 'bom' : 'ruim') : '') + '">' + (d > 0 ? '▲ ' : '▼ ') + (pp ? nf1.format(Math.abs(d) * 100) + ' p.p.' : fmt(Math.abs(d))) + '</span>';
  }
  var MK_INFOS_OK = false;
  function infosMkt() {
    if (MK_INFOS_OK) return; MK_INFOS_OK = true;
    INFOS.mktBase = '<b>Base em coorte</b><p>Esta tela pega os leads que <b>entraram no período</b> e mostra o que aconteceu com eles depois, até hoje. É a leitura certa para julgar funil e campanha: o lead da campanha X virou venda?</p><p>Lead recente ainda está amadurecendo: a tela mostra quantos estão em aberto. Os números do período atual crescem nos próximos dias.</p><p>Por isso os números são diferentes da Início e do Funil, que contam cada evento no dia em que aconteceu.</p><p>Importados do Clint não entram. Verba é a da Meta no período.</p>';
    INFOS.mktEq = '<b>Equação da receita</b><p>Faturamento = leads × % MQL × % oportunidade × % venda × ticket médio. As métricas de controle são os fatores; o faturamento é o resultado.</p><p><b>% MQL</b> = MQL ÷ leads. <b>% oportunidade</b> = calls realizadas ÷ MQL (oportunidade é o lead que chegou ao closer). <b>% venda</b> = vendas ÷ calls realizadas. <b>Ticket</b> = faturamento ÷ vendas.</p><p><b>2º nível:</b> a % oportunidade se abre em % agendamento (agendados ÷ MQL) × show-up (realizadas ÷ agendados).</p><p>A seta compara com o período anterior do mesmo tamanho, na mesma base. Verde ou vermelho quando a diferença passa de 10%.</p>';
    INFOS.mktUnidade = '<b>Poder da unidade</b><p>Quanto o faturamento do período mudaria com uma melhora pequena em cada fator, com os outros parados. Mostra qual alavanca rende mais agora.</p><p>Sem venda no recorte, o ticket usado é o do total do período.</p>';
    INFOS.mktCustos = '<b>Custos e retorno</b><p><b>CPL</b> = verba ÷ leads; <b>custo por MQL</b> = verba ÷ MQL; <b>custo por oportunidade</b> = verba ÷ calls realizadas. Na visão Geral, a verba é dividida pelo total (pago e orgânico), como no resto do CIC.</p><p><b>CAC Ads</b> = verba ÷ vendas de origem paga; <b>CAC geral</b> = verba ÷ todas as vendas. <b>ROAS Ads</b> = faturamento pago ÷ verba; <b>ROAS geral</b> = todo o faturamento ÷ verba.</p><p>Na coorte, a verba é a do período e as vendas são as dos leads do período, mesmo que fechem depois.</p><p><b>COC</b> (custo da operação comercial): pendente, entra quando os custos do comercial forem cadastrados.</p>';
    INFOS.mktQual = '<b>Qualidade da campanha</b><p>O selo compara o <b>custo por oportunidade</b> de cada linha com o do total: verde até 80% da média, vermelho a partir de 125% ou com verba e nenhuma call realizada. É o número que junta volume e qualidade: lead barato que não chega ao closer fica vermelho.</p><p>Sem verba (orgânico), o selo compara a % de oportunidade com a do total.</p><p>Campanha: a de cada lead pago (utm_campaign). A verba vem da Meta pelo nome da campanha.</p>';
    INFOS.mktCiclo = '<b>Ciclo e velocidade</b><p>Mediana em dias corridos desde a entrada do lead: até a call realizada, até a venda e até a perda.</p><p><b>1º contato humano</b>: mediana de horas até a primeira ligação do JustCall para o telefone do lead ou a primeira atividade concluída no negócio (ligação, WhatsApp, Ligação WhatsApp, Social Selling, SMS). A mensagem da IA SDR não conta, e WhatsApp fechado pela limpeza automática também não. A coluna "com contato" mostra quantos leads tiveram contato humano.</p>';
    INFOS.mktTend = '<b>Tendência</b><p>Alerta quando a mesma métrica piora três dias seguidos (o quarto dia vem pior que o terceiro, que veio pior que o segundo, e assim por diante). Olha CPL, custo por MQL e % MQL, dia a dia e pela base por evento, sem contar hoje. Dia com menos de 10 leads fica de fora, porque feriado e domingo distorcem a taxa. É o sinal para agir antes de a semana fechar.</p>';
  }
  function telaMkt() {
    painelMsg('Carregando...');
    infosMkt();
    var per = periodoAtual(), ant = periodoAnterior(per), hoje = hojeLocal();
    var rpc = function (nome, a, b) { return sb.rpc(nome, { p_ini: a, p_fim: b }).then(function (r) { if (r.error) throw r.error; return r.data || []; }); };
    var fimDia = per.fim < hoje ? per.fim : somaDia(hoje, -1);
    Promise.all([rpc('mkt_coorte', per.ini, per.fim), rpc('mkt_verba', per.ini, per.fim), rpc('mkt_coorte', ant.ini, ant.fim), rpc('mkt_verba', ant.ini, ant.fim),
      fimDia >= per.ini ? sb.from('vw_kpi_dia').select('dia,funil_id,tipo,verba,optin,mql').gte('dia', per.ini).lte('dia', fimDia).limit(20000).then(function (r) { if (r.error) throw r.error; return r.data || []; }) : Promise.resolve([])
    ]).then(function (res) {
      var leads = filtraLeads(res[0]), verbaRows = filtraVerba(res[1]), leadsA = filtraLeads(res[2]), verbaA = filtraVerba(res[3]);
      var t = aggMkt(leads, somaVerba(verbaRows)), ta = aggMkt(leadsA, somaVerba(verbaA));
      var tTotal = aggMkt(res[0], 0);
      var h = '<div class="painel-cabeca">' + seletorPeriodo() + selectsMkt() + '</div>';
      h += '<p class="periodo">Leads que entraram de ' + esc(dmy(per.ini)) + ' a ' + esc(dmy(per.fim < hoje ? per.fim : hoje)) + ' · ' + esc(nomeFunil(filtro.funil)) + ' · ' + VISOES[filtro.visao] +
        ' ' + botaoInfo('mktBase', 'Como esta tela conta') + '</p>';
      if (!t.L) { $('painel').innerHTML = h + '<p class="painel-msg">Nenhum lead neste recorte.</p>'; ligarPeriodo(telaMkt); ligarSelects(telaMkt); return; }
      h += '<p class="nota mk-matura">As setas comparam com os leads de ' + esc(dmy(ant.ini)) + ' a ' + esc(dmy(ant.fim)) + ' (' + int(ta.L) + ' leads)' + (ta.L < t.L * 0.4 ? ', base pequena: leia a comparação com cuidado.' : '.') + '</p>';
      if (t.AB) h += '<p class="nota mk-matura">' + int(t.AB) + ' dos ' + int(t.L) + ' leads (' + pct(t.AB / t.L) + ') ainda estão em aberto: o resultado deste período ainda vai crescer.</p>';
      h += blocoEquacao(t, ta, tTotal);
      h += blocoCustosMkt(t, ta);
      h += blocoQualidadeMkt(leads, res[1], verbaRows, t);
      h += blocoRankingMkt(leads);
      h += blocoCicloMkt(leads);
      h += blocoTendenciaMkt(res[4], per.ini, fimDia);
      $('painel').innerHTML = h;
      ligarPeriodo(telaMkt); ligarSelects(telaMkt);
    }, painelErro);
  }
  function blocoEquacao(t, ta, tTotal) {
    var fat = function (v) { return usd0(v); };
    var cel = function (rot, val, sub, v) { return '<div class="mk-fator"><span class="mk-rot">' + rot + '</span><span class="mk-val">' + val + '</span><span class="mk-sub">' + (sub || '') + '</span>' + (v || '') + '</div>'; };
    var op = function (s) { return '<span class="mk-op">' + s + '</span>'; };
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Equação da receita</h2> ' + botaoInfo('mktEq', 'Como ler a equação') + '</header>';
    h += '<div class="mk-eq">' +
      cel('Leads', int(t.L), 'entraram no período', varMkt(t.L, ta.L, int)) + op('×') +
      cel('% MQL', pct(t.m), int(t.M) + ' MQL', varMkt(t.m, ta.m, null, true)) + op('×') +
      cel('% Oportunidade', pct(t.o), int(t.R) + ' calls realizadas', varMkt(t.o, ta.o, null, true)) + op('×') +
      cel('% Venda', pct(t.v), int(t.V) + ' vendas', varMkt(t.v, ta.v, null, true)) + op('×') +
      cel('Ticket médio', usd0(t.t), 'por venda', varMkt(t.t, ta.t, usd0)) + op('=') +
      '<div class="mk-fator mk-res"><span class="mk-rot">Faturamento</span><span class="mk-val">' + usd0(t.F) + '</span><span class="mk-sub">cash ' + usd0(t.C) + '</span>' + varMkt(t.F, ta.F, usd0) + '</div>' +
      '</div>';
    h += '<div class="mk-eq2"><span class="mk-eq2-rot">Abrindo a % oportunidade:</span> ' +
      '<b>' + pct(t.ag) + '</b> de agendamento <small>(' + int(t.A) + ' agendados ÷ ' + int(t.M) + ' MQL)</small> ' + varMkt(t.ag, ta.ag, null, true) +
      ' <span class="mk-op">×</span> <b>' + pct(t.su) + '</b> de show-up <small>(' + int(t.R) + ' realizadas ÷ ' + int(t.A) + ' agendados)</small> ' + varMkt(t.su, ta.su, null, true) +
      ' <span class="mk-op">=</span> <b>' + pct(t.o) + '</b></div>';
    // poder da unidade
    var tk = t.t != null ? t.t : tTotal.t, m = t.m || 0, o = t.o || 0, v = t.v || 0, base = t.L * m * o * v * (tk || 0);
    var efeitos = [
      ['+1 ponto na % MQL', t.L * Math.min(1, m + 0.01) * o * v * (tk || 0) - base],
      ['+1 ponto na % oportunidade', t.L * m * Math.min(1, o + 0.01) * v * (tk || 0) - base],
      ['+1 ponto na % venda', t.L * m * o * Math.min(1, v + 0.01) * (tk || 0) - base],
      ['+US$ 100 no ticket', t.L * m * o * v * 100],
      ['+10% de leads', base * 0.1]
    ].sort(function (a, b) { return b[1] - a[1]; });
    var max = efeitos[0][1] || 1;
    h += '<div class="mk-unidade"><div class="mk-un-cab"><b>Poder da unidade</b> ' + botaoInfo('mktUnidade', 'O que é o poder da unidade') + '<span>quanto o faturamento do período muda com uma melhora pequena' + (t.t == null && tk ? ' (ticket de referência: ' + usd0(tk) + ')' : '') + '</span></div>' +
      efeitos.map(function (e, i) {
        return '<div class="mk-barra-l' + (i === 0 ? ' top' : '') + '"><span class="mk-bn">' + esc(e[0]) + '</span><span class="mk-bt"><span class="mk-bb" style="width:' + Math.max(0, e[1] / max * 100).toFixed(1) + '%"></span></span><span class="mk-bv">' + (e[1] > 0 ? '+' : '') + usd0(e[1]) + '</span></div>';
      }).join('') + '</div>';
    return h + '</section>';
  }
  function blocoCustosMkt(t, ta) {
    var semVerba = filtro.visao === 'organico' || !t.verba;
    var k = function (rot, val, sub, v) { return '<div class="kpi"><div class="kpi-rotulo">' + esc(rot) + '</div><div class="kpi-valor">' + val + '</div><div class="kpi-sub">' + (sub || '') + (v ? ' ' + v : '') + '</div></div>'; };
    var inv = function (a, b, fmt) { var s = varMkt(a, b, fmt); return s.replace('mk-var bom', 'mk-var X').replace('mk-var ruim', 'mk-var bom').replace('mk-var X', 'mk-var ruim'); };   // custo: subir é ruim
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Custos e retorno</h2> ' + botaoInfo('mktCustos', 'Como os custos são calculados') + '</header>';
    if (semVerba) h += '<p class="painel-msg" style="margin-top:0">' + (filtro.visao === 'organico' ? 'Na visão Orgânico não há verba.' : 'Sem verba de anúncio neste recorte.') + '</p>';
    var c = function (x) { return { cpl: div(x.verba, x.L), cmql: div(x.verba, x.M), cop: div(x.verba, x.R), cacA: div(x.verba, x.Vp), cacG: div(x.verba, x.V), roasA: div(x.Fp, x.verba), roasG: div(x.F, x.verba) }; };
    var a = c(t), b = c(ta), x2 = function (v) { return v == null ? '-' : nf2.format(v) + 'x'; };
    h += '<div class="kpis mk-custos">';
    if (!semVerba) {
      h += k('Verba', usd0(t.verba), '', inv(t.verba, ta.verba, usd0)) + k('CPL', usd(a.cpl), '', inv(a.cpl, b.cpl, usd)) + k('Custo por MQL', usd(a.cmql), '', inv(a.cmql, b.cmql, usd)) +
        k('Custo por oportunidade', usd(a.cop), 'por call realizada', inv(a.cop, b.cop, usd)) +
        k('CAC Ads', usd0(a.cacA), int(t.Vp) + ' vendas pagas', inv(a.cacA, b.cacA, usd0)) +
        (filtro.visao === 'geral' ? k('CAC geral', usd0(a.cacG), int(t.V) + ' vendas', inv(a.cacG, b.cacG, usd0)) : '') +
        k('ROAS Ads', x2(a.roasA), '', varMkt(a.roasA, b.roasA, x2)) + (filtro.visao === 'geral' ? k('ROAS geral', x2(a.roasG), '', varMkt(a.roasG, b.roasG, x2)) : '');
    }
    h += '<div class="kpi mk-pend"><div class="kpi-rotulo">COC · custo da operação comercial</div><div class="kpi-valor">Pendente</div><div class="kpi-sub">entra quando os custos do comercial forem cadastrados</div></div>';
    return h + '</div></section>';
  }
  function seloMkt(cop, copMedio, o, oMedio, verba, R) {
    var cls, txt;
    if (verba > 0) {
      if (!R) { cls = 'ruim'; txt = 'verba sem oportunidade'; }
      else if (copMedio && cop <= copMedio * 0.8) { cls = 'bom'; txt = 'abaixo da média'; }
      else if (copMedio && cop >= copMedio * 1.25) { cls = 'ruim'; txt = 'acima da média'; }
      else { cls = 'ok'; txt = 'na média'; }
    } else {
      if (o == null || oMedio == null) return '<span class="mk-selo">-</span>';
      if (o >= oMedio * 1.25) { cls = 'bom'; txt = 'conversão acima'; } else if (o <= oMedio * 0.8) { cls = 'ruim'; txt = 'conversão abaixo'; } else { cls = 'ok'; txt = 'na média'; }
    }
    return '<span class="mk-selo ' + cls + '"><i></i>' + txt + '</span>';
  }
  function linhaQual(nome, x, copMedio, oMedio, cls) {
    var cop = div(x.verba, x.R);
    return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + nome + '</th><td>' + seloMkt(cop, copMedio, x.o, oMedio, x.verba, x.R) + '</td><td>' + (x.verba ? usd0(x.verba) : '-') + '</td><td>' + int(x.L) + '</td><td>' + (x.verba ? usd(div(x.verba, x.L)) : '-') + '</td>' +
      '<td>' + int(x.M) + '<span class="vg-tx">' + pct(x.m) + '</span></td><td>' + (x.verba ? usd(div(x.verba, x.M)) : '-') + '</td>' +
      '<td>' + int(x.R) + '<span class="vg-tx">' + pct(x.o) + '</span></td><td>' + (x.verba ? usd(cop) : '-') + '</td>' +
      '<td>' + int(x.V) + '<span class="vg-tx">' + pct(x.v) + '</span></td><td>' + (x.verba ? usd0(div(x.verba, x.V)) : '-') + '</td><td>' + usd0(x.F) + '</td><td>' + (x.verba ? (div(x.F, x.verba) == null ? '-' : nf2.format(x.F / x.verba) + 'x') : '-') + '</td></tr>';
  }
  function cabQual(primeira) {
    return '<thead><tr><th>' + primeira + '</th><th>Selo</th><th>Verba</th><th>Leads</th><th>CPL</th><th>MQL<span>% dos leads</span></th><th>Custo por MQL</th><th>Oportunidades<span>% dos MQL</span></th><th>Custo por oportunidade</th><th>Vendas<span>% das oport.</span></th><th>CAC</th><th>Faturamento</th><th>ROAS</th></tr></thead>';
  }
  function blocoQualidadeMkt(leads, verbaTodas, verbaRows, t) {
    var copMedio = div(t.verba, t.R), oMedio = t.o;
    // por funil
    var fs = {}; leads.forEach(function (r) { (fs[r.funil_id] = fs[r.funil_id] || []).push(r); });
    var vf = {}; verbaRows.forEach(function (v) { vf[v.funil_id] = (vf[v.funil_id] || 0) + (N(v.verba) || 0); });
    Object.keys(vf).forEach(function (k) { if (!fs[k]) fs[k] = []; });
    var linhas = Object.keys(fs).map(function (k) { var x = aggMkt(fs[k], vf[k] || 0); x.k = k; return x; })
      .sort(function (a, b) { return (b.verba - a.verba) || (b.F - a.F) || (b.L - a.L); });
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Qualidade por funil</h2> ' + botaoInfo('mktQual', 'Como ler o selo de qualidade') + '</header>' +
      '<div class="tabela-rolagem"><table class="tabela matriz c-tabela mk-qual">' + cabQual('Funil') + '<tbody>' +
      linhas.map(function (x) { return linhaQual(esc(x.k === 'sem-funil' ? 'Sem funil (campanha sem ligação)' : nomeFunil(x.k)), x, copMedio, oMedio); }).join('') +
      (linhas.length > 1 ? linhaQual('Total', t, copMedio, oMedio, 'vg-total') : '') + '</tbody></table></div></section>';
    // por campanha (só leads pagos)
    if (filtro.visao !== 'organico') {
      var cs = {}, nomeC = {}, funC = {};
      leads.filter(function (r) { return r.tipo === 'trafego' && r.campanha; }).forEach(function (r) { (cs[r.campanha] = cs[r.campanha] || []).push(r); });
      var vc = {};
      verbaTodas.forEach(function (v) {
        if (filtro.funil !== 'todos' && v.funil_id !== filtro.funil && !cs[v.campanha]) return;
        if (filtro.funil === 'todos' && foraDoTotal(v.funil_id)) return;
        vc[v.campanha] = (vc[v.campanha] || 0) + (N(v.verba) || 0); nomeC[v.campanha] = v.campanha_nome; if (v.funil_id !== 'sem-funil') funC[v.campanha] = v.funil_id;
        if (!cs[v.campanha]) cs[v.campanha] = [];
      });
      var lc = Object.keys(cs).map(function (k) {
        var x = aggMkt(cs[k], vc[k] || 0); x.k = k;
        var cont = {}; cs[k].forEach(function (r) { cont[r.funil_id] = (cont[r.funil_id] || 0) + 1; });
        x.fun = Object.keys(cont).sort(function (a, b) { return cont[b] - cont[a]; })[0] || funC[k];
        return x;
      }).sort(function (a, b) { return (b.verba - a.verba) || (b.L - a.L); });
      if (lc.length) {
        var tp = aggMkt(leads.filter(function (r) { return r.tipo === 'trafego'; }), t.verba);
        h += '<section class="bloco"><header class="vg-cabeca"><h2>Qualidade por campanha</h2> ' + botaoInfo('mktQual', 'Como ler o selo de qualidade') + '</header>' +
          '<div class="tabela-rolagem"><table class="tabela matriz c-tabela mk-qual mk-camp">' + cabQual('Campanha') + '<tbody>' +
          lc.map(function (x) { var nm = nomeC[x.k] || x.k; return linhaQual('<span class="mk-cn" title="' + esc(nm) + '">' + esc(nm) + '</span><small>' + esc(x.fun ? nomeFunil(x.fun) : 'sem funil ligado') + '</small>', x, div(tp.verba, tp.R), tp.o); }).join('') +
          '</tbody></table></div><p class="nota">Só leads de origem paga. A verba de campanha sem lead no período também aparece, para mostrar dinheiro sem retorno.</p></section>';
      }
    }
    return h;
  }
  function barrasMkt(titulo, itens, fmtV, extra) {
    var tot = itens.reduce(function (a, x) { return a + x.v; }, 0), max = itens.length ? itens[0].v : 0;
    return '<div class="mk-rank"><div class="mk-rank-tit">' + esc(titulo) + ' <b>' + fmtV(tot) + '</b></div>' + (itens.length ? itens.map(function (x) {
      return '<div class="mk-barra-l"><span class="mk-bn">' + esc(x.n) + '</span><span class="mk-bt"><span class="mk-bb" style="width:' + (max ? (x.v / max * 100).toFixed(1) : 0) + '%"></span></span><span class="mk-bv">' + fmtV(x.v) + ' <small>' + pct(tot ? x.v / tot : null) + (extra ? ' · ' + extra(x) : '') + '</small></span></div>';
    }).join('') : '<p class="nota">Nada no período.</p>') + '</div>';
  }
  function blocoRankingMkt(leads) {
    var fs = {}; leads.forEach(function (r) { (fs[r.funil_id] = fs[r.funil_id] || []).push(r); });
    var ag = Object.keys(fs).map(function (k) { var x = aggMkt(fs[k], 0); x.n = nomeFunil(k); return x; });
    var mq = ag.filter(function (x) { return x.M; }).map(function (x) { return { n: x.n, v: x.M }; }).sort(function (a, b) { return b.v - a.v; });
    var vd = ag.filter(function (x) { return x.V; }).map(function (x) { return { n: x.n, v: x.V, F: x.F }; }).sort(function (a, b) { return b.v - a.v || b.F - a.F; });
    return '<section class="bloco"><header class="vg-cabeca"><h2>Quais funis trazem mais</h2></header><div class="mk-ranks">' +
      barrasMkt('MQL', mq, int) + barrasMkt('Vendas', vd, int, function (x) { return usd0(x.F); }) + '</div></section>';
  }
  function blocoCicloMkt(leads) {
    var fs = {}; leads.forEach(function (r) { (fs[r.funil_id] = fs[r.funil_id] || []).push(r); });
    var lin = function (nome, rows, cls) {
      var x = aggMkt(rows, 0), com = rows.filter(function (r) { return r.horas_contato != null; }).length;
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + nome + '</th><td>' + int(rows.length) + '</td>' +
        '<td>' + dias1(mediana(rows.map(function (r) { return r.dias_reuniao; }))) + '<span class="vg-tx">' + int(x.R) + ' calls</span></td>' +
        '<td>' + dias1(mediana(rows.map(function (r) { return r.dias_venda; }))) + '<span class="vg-tx">' + int(x.V) + ' vendas</span></td>' +
        '<td>' + dias1(mediana(rows.map(function (r) { return r.dias_perda; }))) + '<span class="vg-tx">' + int(x.P) + ' perdidos</span></td>' +
        '<td>' + horas1(mediana(rows.map(function (r) { return r.horas_contato; }))) + '</td><td>' + int(com) + '<span class="vg-tx">' + pct(rows.length ? com / rows.length : null) + '</span></td>' +
        '<td>' + usd0(x.t) + '</td></tr>';
    };
    var ks = Object.keys(fs).sort(function (a, b) { return fs[b].length - fs[a].length; });
    return '<section class="bloco"><header class="vg-cabeca"><h2>Ciclo e velocidade</h2> ' + botaoInfo('mktCiclo', 'Como o ciclo é medido') + '</header>' +
      '<div class="tabela-rolagem"><table class="tabela matriz c-tabela mk-qual"><thead><tr><th>Funil</th><th>Leads</th><th>Lead até a call realizada<span>mediana</span></th><th>Lead até a venda<span>mediana</span></th><th>Lead até a perda<span>mediana</span></th><th>Até o 1º contato humano<span>mediana</span></th><th>Com contato humano</th><th>Ticket médio</th></tr></thead><tbody>' +
      ks.map(function (k) { return lin(esc(nomeFunil(k)), fs[k]); }).join('') + (ks.length > 1 ? lin('Total', leads, 'vg-total') : '') + '</tbody></table></div></section>';
  }
  function blocoTendenciaMkt(linhas, ini, fim) {
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Tendência</h2> ' + botaoInfo('mktTend', 'Como a tendência é lida') + '</header>';
    if (fim < ini) return h + '<p class="nota">Período ainda sem dia fechado.</p></section>';
    // dia com menos de 10 leads fica de fora (feriado e domingo distorcem a taxa)
    var ds = diasEntre(ini, fim), serie = ds.map(function (d) { var b = somar(linhas, [d], filtro.funil, filtro.visao); return b.optin < 10 ? { d: d } : { d: d, cpl: div(b.verba, b.optin), cmql: div(b.verba, b.mql), tx: div(b.mql, b.optin) }; });
    var al = [];
    [['cpl', 'CPL', true, usd], ['cmql', 'Custo por MQL', true, usd], ['tx', '% MQL', false, pct]].forEach(function (m) {
      var s = serie.filter(function (x) { return x[m[0]] != null; });
      if (s.length < 4) return;
      var u = s.slice(-4), pior = function (a, b) { return m[2] ? b > a : b < a; };
      if (pior(u[0][m[0]], u[1][m[0]]) && pior(u[1][m[0]], u[2][m[0]]) && pior(u[2][m[0]], u[3][m[0]]))
        al.push('<b>' + esc(m[1]) + ' piorou 3 dias seguidos:</b> ' + u.map(function (x) { return esc(dm(x.d)) + ' ' + esc(m[3](x[m[0]])); }).join(' → ') + '.');
    });
    if (!al.length) return h + '<p class="mk-ok">Nenhuma métrica piorando 3 dias seguidos (CPL, custo por MQL e % MQL, até ' + esc(dm(fim)) + ').</p></section>';
    return h + al.map(function (a) { return '<div class="mk-alerta">' + a + '</div>'; }).join('') + '</section>';
  }

  // ---------- Eventos de pico (Japa, 28/12, doc 49) ----------
  // Um evento por vez (tabela eventos). Base: os negócios do evento (evento_leads) e a verba das campanhas dele (evento_verba).
  // Marcos (pesquisa, ao vivo, aplicação, sinal) contam pelo campo "Sim" do Pipedrive. Metas na tabela eventos (metas jsonb).
  var evSel = { id: ler('cic-usa-evento'), aba: ler('cic-usa-evento-aba') || 'geral' };
  var EV_ABAS = [['geral', 'Visão geral'], ['pesquisa', 'Pesquisa'], ['canais', 'Canais e campanhas'], ['comparar', 'Comparar eventos']];
  var EV_INFOS_OK = false;
  function infosEventos() {
    if (EV_INFOS_OK) return; EV_INFOS_OK = true;
    INFOS.evMetas = '<b>Metas do evento</b><p>Inscritos é a meta em número. As outras são taxas: pesquisa, ao vivo e MQL sobre os inscritos; aplicação sobre quem foi ao vivo; vendas sobre as aplicações.</p><p>A meta em número de cada linha sai da cadeia: com 400 inscritos, pesquisa = 60% × 400 = 240, ao vivo = 200, aplicação = 20% de 200 = 40, vendas = 25% de 40 = 10.</p><p>A barra mostra quanto do número já foi feito. A última coluna é a <b>conversão de hoje</b>: quantos dos inscritos até agora já fizeram a etapa (ex.: 5 pesquisas em 127 inscritos = 3,9%), contra a conversão que a meta pede (60%). Verde quando a conversão já está no ritmo da meta, mesmo que o número ainda esteja longe porque a captação não acabou.</p><p>Inscrito da meta é só quem entrou até o último dia de captação. Quem entrou depois (replay) aparece à parte.</p>';
    INFOS.evCaptacao = '<b>Captação</b><p>Do primeiro dia de captação até o dia do evento (cadastro do evento).</p><p><b>Ritmo</b>: média de inscritos por dia nos últimos 7 dias completos (sem hoje). <b>Projeção</b>: inscritos de hoje + ritmo × dias que faltam. <b>Precisa por dia</b>: o que falta para a meta ÷ dias que faltam, contando hoje.</p><p><b>Investimento</b>: verba da Meta das campanhas ligadas ao evento (pelo mapa de campanhas ou pelo padrão do nome, ex.: gp2027).</p>';
    INFOS.evCanais = '<b>Canais e campanhas</b><p>O canal sai das UTMs de cada inscrito, por regras em ordem (cic_config.evento_canais): campanha da Meta com verba ou utm_medium=paid é Meta Ads; utm_source whatsapp com grupo, disparo ou sdr_ vira o WhatsApp de cada tipo; e-mail, Instagram, YouTube, Facebook, TikTok, LinkedIn, parceria e replay pelo utm_source; sem source e sem campanha é Sem UTM.</p><p>O detalhe do canal é o utm_medium quando ele diz algo (bio, stories, direct) e senão o utm_content, sem a data no fim.</p><p><b>Corrigir / Acelerar</b>: regras automáticas. Campanha com custo por MQL 50% acima da média do tráfego ou sem MQL; canal com MQL bem acima ou abaixo da média; canal que desacelerou na última semana; anúncio com 10 inscritos ou mais e nenhum MQL.</p><p>Selo do tráfego: custo por MQL contra a média (verde até 80%, vermelho a partir de 125% ou sem MQL).</p>';
    INFOS.evCmp = '<b>Comparar eventos</b><p>Os dois eventos ficam lado a lado no mesmo ponto da captação: dia 1 é o primeiro dia de captação de cada um. Em "Dias até o evento", o ponto 0 é o dia da primeira aula e os números contam os dias que faltavam.</p><p>Para o evento em andamento, o ponto é o último dia completo (ontem). A coluna final mostra onde o outro evento terminou a captação.</p><p>Os cards trazem a leitura: captação à frente ou atrás, qualidade (MQL), custo, pesquisa e a projeção do final pelo formato da curva do outro evento.</p><p>O parecer escrito de cada evento fica em cic_config.evento_parecer.</p>';
 INFOS.evPesq = '<b>Aba Pesquisa</b><p>Cada bloco é uma pergunta: quantos marcaram cada resposta e quanto cada grupo converteu (MQL, foi ao vivo, aplicou, comprou).</p><p>Permissão de trabalho e nível de inglês vêm da inscrição e da pesquisa (vale a resposta mais recente). As outras perguntas são só de quem respondeu a pesquisa.</p><p>Verde: grupo com pelo menos 10 pessoas e taxa 50% acima da média da pergunta. Vermelho: 50% abaixo.</p><p>As colunas de ao vivo, aplicação e vendas aparecem depois do evento.</p>';
    INFOS.evFunil = '<b>Funil do evento</b><p>Pesquisa, ao vivo, aplicação e sinal pago contam quem está com o campo "Sim" no Pipedrive (Pesquisa Respondida, Participou do Evento, Aplicação Respondida, Sinal pago). As etapas não entram na conta.</p><p>MQL e SQL são a qualificação do negócio. Agendada, realizada e venda são do próprio negócio do evento.</p><p>As taxas comparam cada número com o da etapa anterior.</p>';
  }
  function eventoAtual() {
    var hoje = hojeLocal(), lista = cfgEventos.slice();
    if (evSel.id && lista.some(function (e) { return e.id === evSel.id; })) return lista.filter(function (e) { return e.id === evSel.id; })[0];
    var capt = lista.filter(function (e) { return e.inicio_captacao <= hoje && hoje <= e.datas[e.datas.length - 1]; })[0];
    return capt || lista.sort(function (a, b) { return a.inicio_captacao < b.inicio_captacao ? 1 : -1; })[0];
  }
  var cfgEventos = [];
  function telaEventos() {
    painelMsg('Carregando...');
    infosEventos();
    var pre = cfgEventos.length ? Promise.resolve() : sb.from('eventos').select('*').order('ordem').then(function (r) { if (r.error) throw r.error; cfgEventos = r.data || []; });
    pre.then(function () {
      var ev = eventoAtual();
      if (!ev) { painelMsg('Nenhum evento cadastrado.'); return; }
      var ids = evSel.aba === 'comparar' ? cfgEventos.map(function (e) { return e.id; }) : [ev.id];
      var carga = function (id) {
        return Promise.all([
          sb.rpc('evento_leads', { p_evento: id }).then(function (r) { if (r.error) throw r.error; return r.data || []; }),
          sb.rpc('evento_verba', { p_evento: id }).then(function (r) { if (r.error) throw r.error; return r.data || []; })
        ]);
      };
      return Promise.all(ids.map(carga)).then(function (todos) {
        var porEv = {}; ids.forEach(function (id, i) { porEv[id] = { L: todos[i][0], verba: todos[i][1] }; });
        var res = todos[ids.indexOf(ev.id)];
        var h = '<div class="painel-cabeca"><div class="filtros"><label class="seletor">Evento <select id="f-evento">' +
          cfgEventos.slice().sort(function (a, b) { return a.inicio_captacao < b.inicio_captacao ? 1 : -1; }).map(function (e) {
            return '<option value="' + esc(e.id) + '"' + (e.id === ev.id ? ' selected' : '') + '>' + esc(e.nome + ' · ' + e.datas.map(dm).join(' e ')) + '</option>'; }).join('') +
          '</select></label></div><nav class="ev-abas">' + EV_ABAS.map(function (a) {
            return '<button type="button" data-aba="' + a[0] + '" class="' + (evSel.aba === a[0] ? 'ativa' : '') + '">' + a[1] + '</button>'; }).join('') + '</nav></div>';
        if (evSel.aba === 'geral') h += evVisaoGeral(ev, res[0], res[1]);
        else if (evSel.aba === 'pesquisa') h += evPesquisa(ev, res[0]);
        else if (evSel.aba === 'canais') h += evCanais(ev, res[0], res[1]);
        else if (evSel.aba === 'comparar') h += evComparar(ev, porEv);
        else h += '<section class="bloco"><p class="painel-msg">Aba não encontrada.</p></section>';
        $('painel').innerHTML = h;
        $('f-evento').addEventListener('change', function () { evSel.id = this.value; guardar('cic-usa-evento', evSel.id); telaEventos(); });
        if ($('f-evento-cmp')) $('f-evento-cmp').addEventListener('change', function () { evCmp.com = this.value; guardar('cic-usa-evento-cmp', evCmp.com); telaEventos(); });
        if ($('f-evento-alinhar')) $('f-evento-alinhar').addEventListener('change', function () { evCmp.alinhar = this.value; guardar('cic-usa-evento-alinhar', evCmp.alinhar); telaEventos(); });
        Array.prototype.forEach.call(document.querySelectorAll('.ev-abas button'), function (b) {
          b.addEventListener('click', function () { evSel.aba = b.getAttribute('data-aba'); guardar('cic-usa-evento-aba', evSel.aba); telaEventos(); });
        });
      });
    }).catch(painelErro);
  }
  function evTotais(L) {
    var t = { L: L.length, capt: 0, pos: 0, pesq: 0, vivo: 0, apl: 0, sinal: 0, mql: 0, sql: 0, ag: 0, real: 0, V: 0, F: 0, C: 0, tempo: [] };
    L.forEach(function (r) {
      if (r.pos_evento) t.pos++; else t.capt++;
      if (r.pesquisa_em) t.pesq++; if (r.ao_vivo_em) { t.vivo++; if (r.tempo_live != null) t.tempo.push(+r.tempo_live); }
      if (r.aplicacao_em) t.apl++; if (r.sinal_em) t.sinal++;
      if (r.mql) t.mql++; if (r.sql) t.sql++; if (r.agendado) t.ag++; if (r.realizado) t.real++;
      if (r.venda) { t.V++; t.F += +r.valor || 0; t.C += +r.cash || 0; }
    });
    return t;
  }
  function evVisaoGeral(ev, L, verba) {
    var hoje = hojeLocal(), t = evTotais(L), M = ev.metas || {}, ini = ev.inicio_captacao, fim = ev.fim_captacao;
    var vt = verba.reduce(function (a, v) { return a + (+v.verba || 0); }, 0);
    var nDias = diasEntre(ini, fim).length, ate = hoje < fim ? hoje : fim, diaN = hoje < ini ? 0 : diasEntre(ini, ate).length;
    var emCapt = hoje >= ini && hoje <= fim, rest = emCapt ? diasEntre(hoje, fim).length : 0;
    var porDia = {}; L.forEach(function (r) { porDia[r.dia] = (porDia[r.dia] || 0) + 1; });
    // ritmo: média dos últimos 7 dias completos da captação (sem hoje, que ainda está correndo)
    var ultCompleto = emCapt ? somaDia(hoje, -1) : ate, j0 = somaDia(ultCompleto, -6) < ini ? ini : somaDia(ultCompleto, -6);
    var j7 = diasEntre(j0, ultCompleto), ritmo = j7.length ? j7.reduce(function (a, d) { return a + (porDia[d] || 0); }, 0) / j7.length : (porDia[hoje] || 0);
    var projecao = emCapt ? Math.round(t.capt + ritmo * Math.max(0, rest - 1) + Math.max(0, ritmo - (porDia[hoje] || 0)) * (rest ? 1 : 0)) : t.capt;
    var metaI = +M.inscritos || null, falta = metaI ? Math.max(0, metaI - t.capt) : null;
    var status = hoje < ini ? 'Captação começa em ' + dm(ini)
      : emCapt ? 'Captação: dia ' + diaN + ' de ' + nDias + (ev.datas[0] > fim ? '' : '') + ' · faltam ' + rest + ' dia' + (rest === 1 ? '' : 's') + ' (até ' + dm(fim) + ')'
      : hoje <= ev.datas[ev.datas.length - 1] ? 'Captação encerrada · evento em ' + ev.datas.map(dm).join(' e ')
      : 'Evento realizado em ' + ev.datas.map(dm).join(' e ') + ' · captação de ' + nDias + ' dias (' + dm(ini) + ' a ' + dm(fim) + ')';
    var h = '<p class="periodo">' + esc(ev.tipo || 'Evento') + ' · ' + esc(ev.nome) + ' · ' + esc(status) + '</p>';
    // captação e investimento
    var k = function (rot, val, sub, cls) { return '<div class="kpi' + (cls ? ' ' + cls : '') + '"><div class="kpi-rotulo">' + rot + '</div><div class="kpi-valor">' + val + '</div><div class="kpi-sub">' + (sub || '') + '</div></div>'; };
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Captação e investimento</h2> ' + botaoInfo('evCaptacao', 'Como a captação é calculada') + '</header><div class="kpis">' +
      k('Inscritos até ' + dm(fim), int(t.capt), metaI ? 'meta ' + int(metaI) + ' · ' + pct(t.capt / metaI) : '') +
      (t.pos ? k('Depois da captação', int(t.pos), 'replay e entradas tardias') : '') +
      (emCapt ? k('Ritmo', nf1.format(ritmo) + '/dia', 'média de ' + j7.length + ' dia' + (j7.length === 1 ? '' : 's') + ' · hoje: ' + int(porDia[hoje] || 0)) +
        k('Projeção até ' + dm(fim), int(projecao), metaI ? (projecao >= metaI ? 'bate a meta' : 'faltariam ' + int(metaI - projecao)) : '', metaI ? (projecao >= metaI ? 'ev-bom' : 'ev-ruim') : '') +
        (metaI ? k('Precisa por dia', falta ? nf1.format(falta / rest) : '0', falta ? 'para chegar a ' + int(metaI) : 'meta batida') : '') : '') +
      k('Investimento', usd0(vt), verba.length ? int(uniq(verba.map(function (v) { return v.campanha; })).length) + ' campanha(s) da Meta' : 'sem verba ligada') +
      k('CPL', vt ? usd(vt / t.L) : '-', 'verba ÷ inscritos') + k('Custo por MQL', vt && t.mql ? usd(vt / t.mql) : '-', int(t.mql) + ' MQL') +
      (t.V ? k('ROAS', vt ? nf2.format(t.F / vt) + 'x' : '-', 'faturamento ÷ verba') : '') +
      '</div>' + evGrafInscritos(ev, porDia, metaI, emCapt ? projecao : null) + '</section>';
    // metas
    var mI = metaI || 0, mPesq = mI * (M.pesquisa_inscritos || 0), mVivo = mI * (M.ao_vivo_inscritos || 0), mApl = mVivo * (M.aplicacao_ao_vivo || 0),
        mMql = mI * (M.mql_inscritos || 0), mV = mApl * (M.vendas_aplicacao || 0);
    var linha = function (rot, atual, meta, taxa, taxaMeta, base) {
      var p = meta ? atual / meta : null, ok = p != null && p >= 1;
      return '<div class="ev-meta"><div class="ev-meta-rot">' + rot + '</div><div class="ev-meta-num"><b>' + int(atual) + '</b> de ' + int(Math.round(meta)) + '</div>' +
        '<div class="ev-meta-barra"><span class="' + (ok ? 'ok' : '') + '" style="width:' + Math.min(100, (p || 0) * 100).toFixed(1) + '%"></span></div>' +
        '<div class="ev-meta-pct' + (ok ? ' ok' : '') + '">' + pct(p) + '</div>' +
        '<div class="ev-meta-tx">' + (taxaMeta != null ? (taxa == null ? '<span class="ev-meta-ainda">ainda sem base</span>' : '<b class="' + (taxa >= taxaMeta ? 'bom' : 'ruim') + '">' + pct(taxa) + '</b> ' + base) + '<span class="ev-meta-alvo">meta ' + pct(taxaMeta) + '</span>' : '') + '</div></div>';
    };
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Metas</h2> ' + botaoInfo('evMetas', 'Como as metas funcionam') + '</header><div class="ev-metas">' +
      '<div class="ev-meta ev-meta-cab"><div>Etapa</div><div>Feito / meta</div><div>Quanto da meta já foi feito</div><div></div><div>Conversão hoje (contra a conversão da meta)</div></div>' +
      linha('Inscritos', t.capt, mI, null, null, '') +
      linha('Pesquisa', t.pesq, mPesq, div(t.pesq, t.L), M.pesquisa_inscritos, 'dos inscritos') +
      linha('Ao vivo', t.vivo, mVivo, div(t.vivo, t.L), M.ao_vivo_inscritos, 'dos inscritos') +
      linha('Aplicação', t.apl, mApl, div(t.apl, t.vivo), M.aplicacao_ao_vivo, 'de quem foi ao vivo') +
      linha('MQL', t.mql, mMql, div(t.mql, t.L), M.mql_inscritos, 'dos inscritos') +
      linha('Vendas', t.V, mV, div(t.V, t.apl), M.vendas_aplicacao, 'das aplicações') +
      '</div></section>';
    // funil completo
    var c = function (rot, val, sub) { return '<div class="mk-fator"><span class="mk-rot">' + rot + '</span><span class="mk-val">' + val + '</span><span class="mk-sub">' + (sub || '') + '</span></div>'; };
    var seta = function (tx, rot) { return '<span class="ev-seta"><b>' + pct(tx) + '</b><small>' + rot + '</small></span>'; };
    var tm = mediana(t.tempo);
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Funil do evento</h2> ' + botaoInfo('evFunil', 'Como o funil do evento conta') + '</header>' +
      '<div class="ev-fluxo-tit">Marketing</div><div class="mk-eq ev-fluxo">' +
      c('Inscritos', int(t.L), t.pos ? int(t.capt) + ' na captação' : 'na captação') + seta(div(t.pesq, t.L), 'responderam') +
      c('Pesquisa', int(t.pesq), 'respondida') + seta(div(t.vivo, t.L), 'dos inscritos foram ao vivo') +
      c('Ao vivo', int(t.vivo), tm != null ? 'mediana ' + nf0.format(tm) + ' min na live' : pct(div(t.vivo, t.L)) + ' dos inscritos') + seta(div(t.apl, t.vivo), 'aplicaram') +
      c('Aplicações', int(t.apl), '') + seta(div(t.sinal, t.apl), 'pagaram sinal') +
      c('Sinal pago', int(t.sinal), '') + '</div>' +
      '<div class="ev-fluxo-tit">Comercial</div><div class="mk-eq ev-fluxo">' +
      c('MQL', int(t.mql), pct(div(t.mql, t.L)) + ' dos inscritos') + seta(div(t.sql, t.mql), 'viraram SQL') +
      c('SQL', int(t.sql), '') + seta(div(t.ag, t.mql), 'dos MQL agendaram') +
      c('Reuniões agendadas', int(t.ag), '') + seta(div(t.real, t.ag), 'show-up') +
      c('Reuniões realizadas', int(t.real), '') + seta(div(t.V, t.real), 'conversão') +
      c('Vendas', int(t.V), pct(div(t.V, t.apl)) + ' das aplicações') +
      '<div class="mk-fator mk-res"><span class="mk-rot">Faturamento</span><span class="mk-val">' + usd0(t.F) + '</span><span class="mk-sub">cash ' + usd0(t.C) + (t.V ? ' · ticket ' + usd0(t.F / t.V) : '') + '</span></div>' +
      '</div>' + (ev.datas.length > 1 ? '<p class="nota">Ao vivo por aula (só 1 dia, os 2 dias e qual dia): entra quando a presença de cada aula for gravada (etapa antes de ' + dm(ev.datas[0]) + ').</p>' : '') + '</section>';
    return h;
  }
  // Aba Pesquisa (doc 49): uma pergunta por bloco, com a distribuição das respostas e quanto cada resposta converte.
  // Perguntas, textos e tipo de gráfico (grafico: barras, colunas ou rosca) em cic_config.evento_pesquisa.
  // MQL fica dentro da barra (parte escura); o detalhe com números aparece ao passar o mouse.
  var EV_CORES = ['#844420', '#8e6e59', '#1f2b38', '#c08a5c', '#5b6672', '#d8c3b0', '#4f6b4a', '#a9a29b'];
  function evTip(linhas) { return ' data-tip="' + esc(linhas.join('<br>')) + '"'; }
  function evTipResp(it, base, houve, semApl) {
    var n = it.rows.length, q = function (f) { return it.rows.filter(f).length; };
    var mq = q(function (r) { return r.mql; }), l = ['<b>' + esc(it.n) + '</b>', int(n) + ' leads (' + pct(n / base) + ' das respostas)',
      'MQL: ' + int(mq) + ' (' + pct(mq / n) + ')', 'Não MQL: ' + int(n - mq) + ' (' + pct((n - mq) / n) + ')'];
    if (houve) {
      var vi = q(function (r) { return r.ao_vivo_em; }), ap = q(function (r) { return r.aplicacao_em; }), vd = q(function (r) { return r.venda; });
      l.push('Ao vivo: ' + int(vi) + ' (' + pct(vi / n) + ')'); if (!semApl) l.push('Aplicou: ' + int(ap) + ' (' + pct(ap / n) + ')'); l.push('Vendas: ' + int(vd));
    }
    return evTip(l);
  }
  function evBarraMql(n, mq, max, med) {
    var w = n / max * 100, wm = n ? mq / n * w : 0, tx = n ? mq / n : 0;
    var cls = n >= 10 && med ? (tx >= med * 1.3 ? ' alto' : tx <= med * 0.6 ? ' baixo' : '') : '';
    return '<span class="ev-mbar"><span class="ev-mbar-t" style="width:' + w.toFixed(1) + '%"><span class="ev-mbar-m' + cls + '" style="width:' + (w ? wm / w * 100 : 0).toFixed(1) + '%">' + (wm >= 9 ? pct(tx) : '') + '</span></span></span>';
  }
  function evRosca(itens, total, tips, cores) {
    cores = cores || EV_CORES;
    var R = 62, r = 38, cx = 80, cy = 80, a0 = -Math.PI / 2, s = '';
    itens.forEach(function (it, i) {
      var f = it.rows.length / total, a1 = a0 + f * Math.PI * 2, big = f > 0.5 ? 1 : 0;
      var p = function (rad, a) { return (cx + rad * Math.cos(a)).toFixed(2) + ' ' + (cy + rad * Math.sin(a)).toFixed(2); };
      var d = f >= 0.9999 ? 'M' + p(R, 0) + ' A' + R + ' ' + R + ' 0 1 1 ' + p(R, Math.PI) + ' A' + R + ' ' + R + ' 0 1 1 ' + p(R, 0) + ' M' + p(r, 0) + ' A' + r + ' ' + r + ' 0 1 0 ' + p(r, Math.PI) + ' A' + r + ' ' + r + ' 0 1 0 ' + p(r, 0)
        : 'M' + p(R, a0) + ' A' + R + ' ' + R + ' 0 ' + big + ' 1 ' + p(R, a1) + ' L' + p(r, a1) + ' A' + r + ' ' + r + ' 0 ' + big + ' 0 ' + p(r, a0) + ' Z';
      s += '<path d="' + d + '" fill="' + cores[i % cores.length] + '"' + tips[i] + '></path>'; a0 = a1;
    });
    return '<svg class="ev-rosca" viewBox="0 0 160 160">' + s + '<text x="80" y="78" text-anchor="middle" class="ev-rosca-n">' + int(total) + '</text><text x="80" y="96" text-anchor="middle" class="ev-rosca-s">respostas</text></svg>';
  }
  function evColunas(itens, tips, med) {
    var max = Math.max.apply(null, itens.map(function (it) { return it.rows.length; }).concat([1]));
    return '<div class="ev-cols">' + itens.map(function (it, i) {
      var n = it.rows.length, mq = it.rows.filter(function (r) { return r.mql; }).length, tx = n ? mq / n : 0;
      var cls = n >= 10 && med ? (tx >= med * 1.3 ? ' alto' : tx <= med * 0.6 ? ' baixo' : '') : '';
      return '<div class="ev-col"' + tips[i] + '><span class="ev-col-n">' + int(n) + '</span><span class="ev-col-b" style="height:' + (n / max * 100).toFixed(1) + '%"><span class="ev-col-m' + cls + '" style="height:' + (tx * 100).toFixed(1) + '%"></span></span>' +
        '<span class="ev-col-r">' + esc(it.n) + '</span><span class="ev-col-p">' + pct(tx) + ' MQL</span></div>';
    }).join('') + '</div>';
  }
  function evColunasGrupo(series, grupos) {
    // series: [{rot, vals:[a,b]}]; grupos: nomes das duas barras
    return '<div class="ev-gcols">' + series.map(function (s) {
      return '<div class="ev-gcol"><div class="ev-gcol-bs">' + s.vals.map(function (v, i) {
        return '<span class="ev-gcol-b g' + i + '" style="height:' + ((v || 0) * 100).toFixed(1) + '%"' + evTip(['<b>' + esc(s.rot) + '</b>', esc(grupos[i]) + ': ' + pct(v) + (s.ns ? ' (' + int(s.ns[i]) + ')' : '')]) + '><i>' + pct(v) + '</i></span>';
      }).join('') + '</div><span class="ev-gcol-r">' + esc(s.rot) + '</span></div>';
    }).join('') + '</div><div class="ev-leg"><span><i class="g0"></i>' + esc(grupos[0]) + '</span><span><i class="g1"></i>' + esc(grupos[1]) + '</span></div>';
  }
  function evPesquisa(ev, L) {
    var perguntas = cfg.evento_pesquisa || [], t = evTotais(L), houve = hojeLocal() > ev.datas[0] || t.vivo > 0;
    var resp = L.filter(function (r) { return r.pesquisa_em; }), nao = L.filter(function (r) { return !r.pesquisa_em; });
    var tx = function (rows, f) { return rows.length ? rows.filter(f).length / rows.length : null; };
    var cnt = function (rows, f) { return rows.filter(f).length; };
    var M = ev.metas || {};
    var k = function (rot, val, sub, cls) { return '<div class="kpi' + (cls ? ' ' + cls : '') + '"><div class="kpi-rotulo">' + rot + '</div><div class="kpi-valor">' + val + '</div><div class="kpi-sub">' + (sub || '') + '</div></div>'; };
    var met = [['MQL', function (r) { return r.mql; }]];
    if (houve) met.push(['Foram ao vivo', function (r) { return r.ao_vivo_em; }], ['Aplicaram', function (r) { return r.aplicacao_em; }], ['Compraram', function (r) { return r.venda; }]);
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Pesquisa</h2> ' + botaoInfo('evPesq', 'Como a aba Pesquisa conta') + '</header><div class="ev-pesq-topo"><div class="kpis">' +
      k('Responderam', int(resp.length), pct(div(resp.length, t.L)) + ' dos inscritos' + (M.pesquisa_inscritos ? ' · meta ' + pct(M.pesquisa_inscritos) : ''), M.pesquisa_inscritos ? (div(resp.length, t.L) >= M.pesquisa_inscritos ? 'ev-bom' : 'ev-ruim') : '') +
      k('Não responderam', int(nao.length), pct(div(nao.length, t.L)) + ' dos inscritos') + '</div>' +
      '<div class="ev-pesq-comp"><div class="ev-sub-tit">Quem respondeu contra quem não respondeu</div>' +
      evColunasGrupo(met.map(function (m) { return { rot: m[0], vals: [tx(resp, m[1]), tx(nao, m[1])], ns: [cnt(resp, m[1]), cnt(nao, m[1])] }; }), ['Respondeu', 'Não respondeu']) + '</div></div></section><div class="ev-perguntas">';
    perguntas.forEach(function (p) {
      var base = L.filter(function (r) { return r[p.chave] && (p.base !== 'pesquisa' || r.pesquisa_em); });
      // p.grupos junta opções parecidas (inscrição, pesquisa e aplicação usam opções diferentes para a mesma coisa)
      var deGrupo = {}; Object.keys(p.grupos || {}).forEach(function (g) { p.grupos[g].forEach(function (id) { deGrupo[String(id)] = g; }); });
      var ordemG = Object.keys(p.grupos || {});
      var rotulo = function (id) { return deGrupo[String(id)] || (p.opcoes || {})[id] || ('opção ' + id); };
      var grupos = {};
      base.forEach(function (r) { var g = rotulo(r[p.chave]); (grupos[g] = grupos[g] || []).push(r); });
      var semApl = houve && p.circular;   // a aplicação também grava esta resposta: a coluna Aplicou seria circular
      var tipo = p.grafico || 'barras';
      var itens = Object.keys(grupos).map(function (g) { return { id: g, n: g, rows: grupos[g] }; })
        .sort(function (a, b) {
          if (tipo === 'colunas' && ordemG.length) return ordemG.indexOf(a.n) - ordemG.indexOf(b.n);   // escala em ordem (básico → fluente)
          return b.rows.length - a.rows.length;
        });
      var max = Math.max.apply(null, itens.map(function (it) { return it.rows.length; }).concat([1]));
      var medApl = tx(base, function (r) { return r.aplicacao_em; }), medMql = tx(base, function (r) { return r.mql; });
      h += '<section class="bloco ev-pergunta"><header class="vg-cabeca"><h2>' + esc(p.titulo) + '</h2><span class="ev-base">' + int(base.length) + ' respostas' + (p.base === 'pesquisa' ? ' (pesquisa)' : ' (inscrição e pesquisa)') + ' · ' + pct(medMql) + ' MQL na média</span></header>';
      if (!itens.length) { h += '<p class="nota">Ninguém respondeu ainda.</p></section>'; return; }
      var tips = itens.map(function (it) { return evTipResp(it, base.length, houve, semApl); });
      var leg = '<div class="ev-leg"><span><i class="m"></i>MQL</span><span><i class="nm"></i>Não MQL</span><span class="ev-leg-dica">Passe o mouse para ver os números</span></div>';
      var extra = function (it) {   // colunas depois do evento
        var n = it.rows.length, vi = tx(it.rows, function (r) { return r.ao_vivo_em; }), ap = tx(it.rows, function (r) { return r.aplicacao_em; }), vd = cnt(it.rows, function (r) { return r.venda; });
        var cor = function (v, m) { return n >= 10 && v != null && m ? (v >= m * 1.5 ? ' class="ev-alto"' : v <= m * 0.5 ? ' class="ev-baixo"' : '') : ''; };
        return '<td>' + pct(vi) + '</td>' + (semApl ? '' : '<td' + cor(ap, medApl) + '>' + pct(ap) + '</td>') + '<td>' + int(vd) + '</td>';
      };
      var cabExtra = houve ? '<th>Ao vivo</th>' + (semApl ? '' : '<th>Aplicou</th>') + '<th>Vendas</th>' : '';
      if (tipo === 'rosca') {
        h += '<div class="ev-rosca-wrap">' + evRosca(itens, base.length, tips) + '<table class="tabela c-tabela ev-resp"><thead><tr><th>Resposta</th><th>Leads</th><th class="ev-col-barra">MQL dentro da resposta</th>' + cabExtra + '</tr></thead><tbody>' +
          itens.map(function (it, i) {
            var n = it.rows.length, mq = cnt(it.rows, function (r) { return r.mql; });
            return '<tr' + tips[i] + '><th><i class="ev-dot" style="background:' + EV_CORES[i % EV_CORES.length] + '"></i>' + esc(it.n) + '</th><td>' + int(n) + '<span class="vg-tx">' + pct(n / base.length) + '</span></td><td class="ev-col-barra">' + evBarraMql(n, mq, n, medMql) + '</td>' + (houve ? extra(it) : '') + '</tr>';
          }).join('') + '</tbody></table></div>' + leg;
      } else if (tipo === 'colunas') {
        h += evColunas(itens, tips, medMql) + leg;
        if (houve) h += '<table class="tabela c-tabela ev-resp"><thead><tr><th>Resposta</th><th>Leads</th>' + cabExtra + '</tr></thead><tbody>' +
          itens.map(function (it, i) { return '<tr' + tips[i] + '><th>' + esc(it.n) + '</th><td>' + int(it.rows.length) + '<span class="vg-tx">' + pct(it.rows.length / base.length) + '</span></td>' + extra(it) + '</tr>'; }).join('') + '</tbody></table>';
      } else {
        h += '<table class="tabela c-tabela ev-resp"><thead><tr><th>Resposta</th><th class="ev-col-barra"></th><th>Leads</th>' + cabExtra + '</tr></thead><tbody>' +
          itens.map(function (it, i) {
            var n = it.rows.length, mq = cnt(it.rows, function (r) { return r.mql; });
            return '<tr' + tips[i] + '><th>' + esc(it.n) + '</th><td class="ev-col-barra">' + evBarraMql(n, mq, max, medMql) + '</td><td>' + int(n) + '<span class="vg-tx">' + pct(n / base.length) + '</span></td>' + (houve ? extra(it) : '') + '</tr>';
          }).join('') + '</tbody></table>' + leg;
      }
      // destaques: a resposta que mais vira MQL e, depois do evento, a que mais aplica
      var cands = itens.filter(function (it) { return it.rows.length >= 10; });
      var topM = cands.map(function (it) { return { it: it, v: tx(it.rows, function (r) { return r.mql; }) }; }).sort(function (a, b) { return b.v - a.v; });
      if (topM.length >= 2 && medMql && topM[0].v > medMql) h += '<p class="ev-insight">Mais qualificado: <b>' + esc(topM[0].it.n) + '</b>, com ' + pct(topM[0].v) + ' de MQL (média ' + pct(medMql) + ').' +
        (topM[topM.length - 1].v < medMql * 0.7 ? ' Menos qualificado: <b>' + esc(topM[topM.length - 1].it.n) + '</b>, ' + pct(topM[topM.length - 1].v) + '.' : '') + '</p>';
      if (semApl) h += '<p class="nota">Sem a coluna Aplicou: a aplicação também grava esta resposta, então a comparação seria circular.</p>';
      if (houve && !semApl) {
        var melhor = cands.map(function (it) { return { it: it, v: tx(it.rows, function (r) { return r.aplicacao_em; }) }; }).sort(function (a, b) { return b.v - a.v; })[0];
        if (melhor && medApl && melhor.v >= medApl * 1.3) h += '<p class="ev-insight">Quem marcou <b>' + esc(melhor.it.n) + '</b> aplicou ' + nf1.format(melhor.v / medApl) + 'x mais que a média da pergunta (' + pct(melhor.v) + ' contra ' + pct(medApl) + ').</p>';
      }
      h += '</section>';
    });
    return h + '</div>';
  }
  // Aba Canais e campanhas (doc 49). Canal pelo de-para de UTM em cic_config.evento_canais (regras em ordem).
  // Custo: verba da Meta por campanha e por conjunto (evento_verba). Anúncio (utm_content) só tem leads, a Meta não dá verba por anúncio aqui.
  function evNormU(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function evCanalDe(r, C) {
    var src = evNormU(r.utm_source), med = evNormU(r.utm_medium), cont = evNormU(r.utm_content), term = evNormU(r.utm_term), camp = evNormU(r.utm_campaign);
    var regras = (C && C.regras) || [], achou = null;
    for (var i = 0; i < regras.length && !achou; i++) {
      var se = regras[i].se || {}, ok = true;
      if (se.trafego && r.tipo !== 'trafego') ok = false;
      if (ok && se.source && se.source.indexOf(src) < 0) ok = false;
      if (ok && se.medium && se.medium.indexOf(med) < 0) ok = false;
      if (ok && se.term && se.term.indexOf(term) < 0) ok = false;
      if (ok && se.content_prefixo && !se.content_prefixo.some(function (p) { return cont.indexOf(p) === 0; })) ok = false;
      if (ok && se.vazio && (src || camp)) ok = false;
      if (ok) achou = regras[i];
    }
    var canal = achou ? achou.canal : ((C && C.outros) || 'Outros');
    var gen = (C && C.medium_generico) || [];
    var limpa = function (s) { return s && !/^\{\{.*\}\}$/.test(s) ? s.replace(/[_-]?\d{4}$/, '') : ''; };
    var det = achou && achou.pago ? (r.utm_campaign || '(sem campanha)') : (med && gen.indexOf(med) < 0 ? med : limpa(cont) || med || '(sem detalhe)');
    return { canal: canal, pago: !!(achou && achou.pago), det: det };
  }
  function evAgg(rows) {
    var a = { n: rows.length, mql: 0, pesq: 0, vivo: 0, apl: 0, v: 0, f: 0 };
    rows.forEach(function (r) { if (r.mql) a.mql++; if (r.pesquisa_em) a.pesq++; if (r.ao_vivo_em) a.vivo++; if (r.aplicacao_em) a.apl++; if (r.venda) { a.v++; a.f += +r.valor || 0; } });
    return a;
  }
  function evCanais(ev, L, verba) {
    var C = cfg.evento_canais || {}, hoje = hojeLocal(), houve = hoje > ev.datas[0];
    var emCapt = hoje >= ev.inicio_captacao && hoje <= ev.fim_captacao;
    L.forEach(function (r) { var c = evCanalDe(r, C); r._canal = c.canal; r._pago = c.pago; r._det = c.det; });
    var tot = evAgg(L), medMql = div(tot.mql, tot.n);
    var vt = verba.reduce(function (s, v) { return s + (+v.verba || 0); }, 0);
    var pagos = L.filter(function (r) { return r._pago; }), org = L.filter(function (r) { return !r._pago; }), aggP = evAgg(pagos), aggO = evAgg(org);
    // semana: últimos 7 dias completos contra os 7 anteriores
    var fimR = emCapt ? somaDia(hoje, -1) : (hoje < ev.fim_captacao ? hoje : ev.fim_captacao);
    var j1 = diasEntre(somaDia(fimR, -6), fimR), j0 = diasEntre(somaDia(fimR, -13), somaDia(fimR, -7));
    var noJ = function (rows, js) { var s = {}; js.forEach(function (d) { s[d] = 1; }); return rows.filter(function (r) { return s[r.dia]; }).length; };
    var semAnt = j0[0] >= ev.inicio_captacao;   // só compara com a semana anterior se ela já era captação
    var agrupa = function (rows, chave) { var o = {}; rows.forEach(function (r) { var k = chave(r); (o[k] = o[k] || []).push(r); }); return o; };
    var porC = agrupa(L, function (r) { return r._canal; });
    var canais = Object.keys(porC).map(function (k) { var rs = porC[k]; return { k: k, rows: rs, a: evAgg(rs), pago: rs[0]._pago, r1: noJ(rs, j1), r0: noJ(rs, j0) }; })
      .sort(function (a, b) { return b.a.n - a.a.n; });
    // verba por campanha e conjunto
    var vCamp = {}, vConj = {}, nomeCamp = {}, nomeConj = {}, conjDaCamp = {};
    verba.forEach(function (v) {
      vCamp[v.campanha] = (vCamp[v.campanha] || 0) + (+v.verba || 0); nomeCamp[v.campanha] = v.campanha_nome;
      if (v.conjunto) {
        vConj[v.conjunto] = (vConj[v.conjunto] || 0) + (+v.verba || 0); nomeConj[v.conjunto] = v.conjunto_nome;
        (conjDaCamp[v.conjunto] = conjDaCamp[v.conjunto] || {})[v.campanha_nome] = 1;
      }
    });
    // A Meta às vezes ganha prefixo no nome (LMTGP2027_... na Meta, GP2027_... na UTM): casa exato e senão pelo fim do nome.
    var chavesMeta = Object.keys(vCamp);
    var casaCamp = function (u) {
      if (!u || /^\{\{/.test(u)) return '(sem campanha)';
      if (vCamp[u] != null) return u;
      var m = chavesMeta.filter(function (k) { return k.length > u.length && k.slice(-u.length) === u; });
      return m.length === 1 ? m[0] : u;
    };
    var lc = agrupa(pagos, function (r) { return casaCamp(evNormU(r.utm_campaign)); });
    Object.keys(vCamp).forEach(function (k) { if (!lc[k]) lc[k] = []; });
    var camps = Object.keys(lc).map(function (k) { var a = evAgg(lc[k]); a.k = k; a.nome = nomeCamp[k] || (k.charAt(0) === '(' ? k : (lc[k][0] && lc[k][0].utm_campaign) || k); a.verba = vCamp[k] || 0; return a; })
      .sort(function (a, b) { return b.verba - a.verba || b.n - a.n; });
    var lj = agrupa(pagos, function (r) { var t = evNormU(r.utm_term); return t && !/^\{\{/.test(t) ? t : '(sem conjunto)'; });
    Object.keys(vConj).forEach(function (k) { if (!lj[k]) lj[k] = []; });
    var conjs = Object.keys(lj).map(function (k) {
      var a = evAgg(lj[k]); a.k = k; a.nome = nomeConj[k] || (k.charAt(0) === '(' ? k : (lj[k][0] && lj[k][0].utm_term) || k);
      var cs = Object.keys(conjDaCamp[k] || {}); a.camp = cs.length === 1 ? cs[0] : cs.length > 1 ? cs.length + ' campanhas' : ((lj[k][0] && !/^\{\{/.test(lj[k][0].utm_campaign || '') && lj[k][0].utm_campaign) || '');
      a.verba = vConj[k] || 0; return a; }).sort(function (a, b) { return b.verba - a.verba || b.n - a.n; });
    var la = agrupa(pagos, function (r) { var c = String(r.utm_content || '').trim(); return c && !/^\{\{/.test(c) ? c : '(sem nome do anúncio)'; });
    var anuncios = Object.keys(la).map(function (k) { var a = evAgg(la[k]); a.k = k; return a; }).sort(function (a, b) { return b.n - a.n; });
    var cmMedio = div(vt, aggP.mql), mqlPago = div(aggP.mql, aggP.n);
    var semUtm = porC['Sem UTM'] ? porC['Sem UTM'].length : 0;
    // ---------- insights ----------
    // destaque = o que está funcionando (com número); acelerar = onde pôr mais; corrigir = o que tirar ou consertar.
    var ins = [], add = function (tipo, tit, txt) { ins.push({ t: tipo, tit: tit, txt: txt }); };
    var comVol = canais.filter(function (c) { return c.a.n >= 10 && c.k !== 'Sem UTM' && c.k !== ((C && C.outros) || 'Outros'); });
    var campMql = canais.slice().sort(function (a, b) { return b.a.mql - a.a.mql; })[0];
    if (campMql && campMql.a.mql) add('destaque', 'Campeão de MQL: ' + esc(campMql.k), '<b>' + int(campMql.a.mql) + ' MQL</b>, ' + pct(div(campMql.a.mql, tot.mql)) + ' de todos os MQL do evento, com ' + pct(div(campMql.a.mql, campMql.a.n)) + ' dos inscritos qualificados.');
    var campTx = comVol.filter(function (c) { return c !== campMql; }).sort(function (a, b) { return div(b.a.mql, b.a.n) - div(a.a.mql, a.a.n); })[0];
    if (campTx && div(campTx.a.mql, campTx.a.n) > medMql) add('destaque', 'Público mais qualificado: ' + esc(campTx.k), pct(div(campTx.a.mql, campTx.a.n)) + ' viram MQL, contra ' + pct(medMql) + ' na média do evento (' + int(campTx.a.n) + ' inscritos).');
    // tráfego contra orgânico
    if (aggP.n && aggO.n) {
      var dq = div(aggP.mql, aggP.n) - div(aggO.mql, aggO.n);
      add('destaque', 'Tráfego contra orgânico', 'O tráfego traz ' + pct(div(aggP.n, tot.n)) + ' dos inscritos com ' + pct(div(aggP.mql, aggP.n)) + ' de MQL; o orgânico, ' + pct(div(aggO.n, tot.n)) + ' com ' + pct(div(aggO.mql, aggO.n)) + '. ' +
        (Math.abs(dq) < 0.05 ? 'Qualidade parecida: o que muda é o custo.' : dq > 0 ? 'O pago qualifica melhor: vale manter o investimento.' : 'O orgânico qualifica melhor: vale reforçar as ações de base.') +
        (vt ? ' Cada MQL do tráfego custou ' + usd(cmMedio) + '; dividindo a verba por todos os MQL, sai ' + usd(div(vt, tot.mql)) + '.' : ''));
    }
    // concentração
    var maior = canais[0];
    if (maior && tot.n >= 30 && maior.a.n / tot.n >= 0.6) add('corrigir', 'Captação dependente de ' + esc(maior.k), pct(maior.a.n / tot.n) + ' dos inscritos vêm de um canal só. Se ele cair, a captação cai junto: abra pelo menos mais um canal forte (grupos, lista, e-mail ou parceria).');
    // engajamento: pesquisa
    var campP = comVol.slice().sort(function (a, b) { return div(b.a.pesq, b.a.n) - div(a.a.pesq, a.a.n); });
    if (campP.length >= 2 && campP[0].a.pesq >= 5) add('destaque', 'Mais engajado na pesquisa: ' + esc(campP[0].k), pct(div(campP[0].a.pesq, campP[0].a.n)) + ' responderam (' + int(campP[0].a.pesq) + ' de ' + int(campP[0].a.n) + '). O pior é ' + esc(campP[campP.length - 1].k) + ', com ' + pct(div(campP[campP.length - 1].a.pesq, campP[campP.length - 1].a.n)) + '. Quem responde a pesquisa costuma ir mais ao vivo.');
    // conjuntos: melhor, pior e quanto renderia mover a verba
    var cjOk = conjs.filter(function (c) { return c.verba >= 20 && c.n >= 5; });
    var cpm = function (c) { return c.mql ? c.verba / c.mql : Infinity; };
    if (cjOk.length >= 2) {
      cjOk.sort(function (a, b) { return cpm(a) - cpm(b); });
      var mel = cjOk[0], pio = cjOk[cjOk.length - 1];
      add('acelerar', 'Melhor conjunto: ' + esc(mel.nome), usd(cpm(mel)) + ' por MQL (' + int(mel.mql) + ' MQL com ' + usd0(mel.verba) + '). É o primeiro lugar para pôr mais verba.');
      if (cpm(pio) > cpm(mel) * 1.3) {
        var ganho = isFinite(cpm(pio)) ? Math.round(pio.verba / cpm(mel) - pio.mql) : Math.round(pio.verba / cpm(mel));
        add('corrigir', 'Conjunto mais caro: ' + esc(pio.nome), (isFinite(cpm(pio)) ? usd(cpm(pio)) + ' por MQL' : 'nenhum MQL') + ' com ' + usd0(pio.verba) + '. Se essa verba fosse para o ' + esc(mel.nome) + ', renderia uns <b>' + int(ganho) + ' MQL a mais</b> no mesmo custo.');
      }
    }
    camps.forEach(function (c) { if (c.verba >= 50 && !c.mql && c.n >= 5) add('corrigir', 'Campanha sem MQL', esc(c.nome) + ' gastou ' + usd0(c.verba) + ' e trouxe ' + int(c.n) + ' inscritos sem nenhum MQL. Pausa ou troca o público.'); });
    // anúncios
    var adOk = anuncios.filter(function (a) { return a.n >= 10 && a.k.charAt(0) !== '('; }).sort(function (a, b) { return div(b.mql, b.n) - div(a.mql, a.n); });
    if (adOk.length >= 2) {
      add('acelerar', 'Anúncio que mais qualifica: ' + esc(adOk[0].k), pct(div(adOk[0].mql, adOk[0].n)) + ' de MQL em ' + int(adOk[0].n) + ' inscritos (tráfego: ' + pct(mqlPago) + '). Use a promessa dele de base para os próximos criativos.');
      var adP = adOk[adOk.length - 1];
      if (div(adP.mql, adP.n) <= mqlPago * 0.6) add('corrigir', 'Anúncio que atrai o público errado: ' + esc(adP.k), pct(div(adP.mql, adP.n)) + ' de MQL em ' + int(adP.n) + ' inscritos. Pausa ou muda a promessa do criativo.');
    }
    // orgânico: o detalhe que mais qualifica (bio, direct, stories, grupo...)
    var dets = [];
    canais.filter(function (c) { return !c.pago && c.k !== 'Sem UTM'; }).forEach(function (c) {
      var g = agrupa(c.rows, function (r) { return r._det; });
      Object.keys(g).forEach(function (d) { var a = evAgg(g[d]); if (a.n >= 10) dets.push({ c: c.k, d: d, a: a }); });
    });
    dets.sort(function (a, b) { return div(b.a.mql, b.a.n) - div(a.a.mql, a.a.n); });
    if (dets.length >= 2 && div(dets[0].a.mql, dets[0].a.n) > medMql) add('acelerar', 'Melhor ação orgânica: ' + esc(dets[0].c) + ' · ' + esc(dets[0].d), pct(div(dets[0].a.mql, dets[0].a.n)) + ' de MQL em ' + int(dets[0].a.n) + ' inscritos. Repita essa ação com mais frequência até o fim da captação.');
    // semana
    if (emCapt && semAnt) {
      var subiu = canais.filter(function (c) { return c.r1 >= 5; }).sort(function (a, b) { return (b.r1 - b.r0) - (a.r1 - a.r0); })[0];
      if (subiu && subiu.r1 > subiu.r0) add('destaque', 'Cresceu na semana: ' + esc(subiu.k), int(subiu.r1) + ' inscritos de ' + dm(j1[0]) + ' a ' + dm(j1[6]) + ', contra ' + int(subiu.r0) + ' na semana anterior.');
      canais.forEach(function (c) { if (c.r0 >= 10 && c.r1 <= c.r0 * 0.6) add('corrigir', esc(c.k) + ' desacelerou', int(c.r1) + ' inscritos na última semana contra ' + int(c.r0) + ' na anterior. Vale reativar essa ação.'); });
    }
    if (semUtm && semUtm / tot.n >= 0.08) add('corrigir', 'Rastreio incompleto', int(semUtm) + ' inscritos (' + pct(semUtm / tot.n) + ') chegaram sem UTM e não entram na conta de nenhum canal. Confira os links de bio, e-mail e disparos.');
    if (houve) {
      var melA = comVol.map(function (c) { return { c: c, t: div(c.a.apl, c.a.n) }; }).sort(function (a, b) { return b.t - a.t; })[0];
      if (melA && melA.t) add('destaque', 'Quem mais aplicou: ' + esc(melA.c.k), pct(melA.t) + ' dos inscritos desse canal aplicaram. No próximo evento, comece por ele.');
      var melV = canais.slice().sort(function (a, b) { return b.a.f - a.a.f; })[0];
      if (melV && melV.a.f) add('destaque', 'Mais faturamento: ' + esc(melV.k), usd0(melV.a.f) + ' em ' + int(melV.a.v) + ' venda' + (melV.a.v === 1 ? '' : 's') + ' (' + pct(div(melV.a.f, tot.f)) + ' do faturamento do evento).');
    }
    var ordemT = { destaque: 0, acelerar: 1, corrigir: 2 }, ROT = { destaque: 'Destaque', acelerar: 'Acelerar', corrigir: 'Corrigir' };
    ins.sort(function (a, b) { return ordemT[a.t] - ordemT[b.t]; });
    var k = function (rot, val, sub, cls) { return '<div class="kpi' + (cls ? ' ' + cls : '') + '"><div class="kpi-rotulo">' + rot + '</div><div class="kpi-valor">' + val + '</div><div class="kpi-sub">' + (sub || '') + '</div></div>'; };
    var h = '<section class="bloco"><header class="vg-cabeca"><h2>Insights de canais</h2> ' + botaoInfo('evCanais', 'Como os canais são contados') + '</header>' +
      '<div class="ev-cards">' + (ins.length ? ins.map(function (i) { return '<div class="ev-card ' + i.t + '"><span class="ev-card-tag">' + ROT[i.t] + '</span><b>' + i.tit + '</b><p>' + i.txt + '</p></div>'; }).join('') : '<p class="nota">Ainda sem volume para leitura.</p>') + '</div></section>';
    // ---------- tráfego x orgânico ----------
    var linTO = function (rot, a, cpl, cmql) {
      return '<tr><th>' + rot + '</th><td>' + int(a.n) + '<span class="vg-tx">' + pct(div(a.n, tot.n)) + '</span></td><td>' + int(a.mql) + '<span class="vg-tx">' + pct(div(a.mql, a.n)) + '</span></td>' +
        '<td>' + int(a.pesq) + '<span class="vg-tx">' + pct(div(a.pesq, a.n)) + '</span></td>' + (houve ? '<td>' + int(a.vivo) + '<span class="vg-tx">' + pct(div(a.vivo, a.n)) + '</span></td><td>' + int(a.apl) + '<span class="vg-tx">' + pct(div(a.apl, a.n)) + '</span></td>' : '') +
        '<td>' + int(a.v) + '</td><td>' + (a.f ? usd0(a.f) : '-') + '</td><td>' + cpl + '</td><td>' + cmql + '</td></tr>';
    };
    var rTO = [{ n: aggP.n, cor: EV_CORES[0], t: 'Tráfego pago' }, { n: aggO.n, cor: EV_CORES[5], t: 'Orgânico' }];
    var roscaTO = (function () {
      var itens = rTO.map(function (x) { return { rows: new Array(x.n) }; });
      var tips = rTO.map(function (x, i) { var a = i ? aggO : aggP; return evTip(['<b>' + x.t + '</b>', int(a.n) + ' inscritos (' + pct(div(a.n, tot.n)) + ')', 'MQL: ' + int(a.mql) + ' (' + pct(div(a.mql, a.n)) + ')']); });
      return evRosca(itens, tot.n, tips, [EV_CORES[0], EV_CORES[5]]);
    })();
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Tráfego e orgânico</h2></header><div class="ev-rosca-wrap"><div>' + roscaTO +
      '<div class="ev-leg"><span><i style="background:' + EV_CORES[0] + '"></i>Tráfego</span><span><i style="background:' + EV_CORES[5] + '"></i>Orgânico</span></div></div>' +
      '<div class="tabela-rolagem"><table class="tabela c-tabela ev-canais"><thead><tr><th></th><th>Inscritos</th><th>MQL</th><th>Pesquisa</th>' + (houve ? '<th>Ao vivo</th><th>Aplicou</th>' : '') + '<th>Vendas</th><th>Faturamento</th><th>CPL</th><th>Custo por MQL</th></tr></thead><tbody>' +
      linTO('Tráfego pago', aggP, vt && aggP.n ? usd(vt / aggP.n) : '-', vt && aggP.mql ? usd(vt / aggP.mql) : '-') +
      linTO('Orgânico', aggO, '-', '-') +
      linTO('Total <small>verba dividida por todos</small>', tot, vt && tot.n ? usd(vt / tot.n) : '-', vt && tot.mql ? usd(vt / tot.mql) : '-').replace('<tr>', '<tr class="vg-total">') +
      '</tbody></table></div></div><p class="nota">CPL e custo por MQL do tráfego dividem a verba só pelos inscritos pagos. Na linha Total, a mesma verba dividida por todos os inscritos (pago e orgânico): a diferença mostra quanto o orgânico barateia a captação.</p></section>';
    // ---------- por canal ----------
    var semana = emCapt || hoje <= ev.fim_captacao;
    var cab = '<th>Inscritos</th><th>MQL</th><th>Pesquisa</th>' + (houve ? '<th>Ao vivo</th><th>Aplicou</th>' : '') + '<th>Vendas</th><th>Faturamento</th>' +
      (semana ? '<th>Inscritos na semana<span>' + dm(j1[0]) + ' a ' + dm(j1[6]) + (semAnt ? ' · contra a semana anterior' : '') + '</span></th>' : '');
    var cel = function (n, base) { return int(n) + '<span class="vg-tx">' + pct(div(n, base)) + '</span>'; };
    var lin = function (nome, a, cls, extra, attrs) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + (attrs || '') + '><th>' + nome + '</th><td>' + cel(a.n, tot.n) + '</td><td>' + cel(a.mql, a.n) + '</td><td>' + cel(a.pesq, a.n) + '</td>' +
        (houve ? '<td>' + cel(a.vivo, a.n) + '</td><td>' + cel(a.apl, a.n) + '</td>' : '') +
        '<td>' + int(a.v) + '</td><td>' + (a.f ? usd0(a.f) : '-') + '</td>' + (semana ? '<td>' + (extra || '') + '</td>' : '') + '</tr>';
    };
    var ritmo = function (c) {
      var d = c.r1 - c.r0;
      return int(c.r1) + (semAnt && (c.r0 || c.r1) ? ' <span class="mk-var ' + (c.r0 >= 5 ? (d > 0 ? 'bom' : d < 0 ? 'ruim' : '') : '') + '">' + (d >= 0 ? '▲ ' : '▼ ') + int(Math.abs(d)) + '</span>' : '');
    };
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Por canal</h2><span class="ev-base">Clique no canal para ver o detalhe da UTM</span></header><div class="tabela-rolagem"><table class="tabela c-tabela ev-canais"><thead><tr><th>Canal</th>' + cab + '</tr></thead><tbody>' +
      canais.map(function (c, ci) {
        var subs = agrupa(c.rows, function (r) { return r._det; });
        var sl = Object.keys(subs).map(function (d) { return { d: d, a: evAgg(subs[d]), r1: noJ(subs[d], j1), r0: noJ(subs[d], j0) }; }).sort(function (a, b) { return b.a.n - a.a.n; });
        var abre = !c.pago && sl.length > 1;
        return lin((abre ? '<span class="ev-seta-abre">▸</span>' : '<span class="ev-seta-abre vazio"></span>') + '<b>' + esc(c.k) + '</b>' + (abre ? ' <small>' + sl.length + ' itens</small>' : ''), c.a, 'ev-canal' + (abre ? ' abre' : ''), ritmo(c), abre ? ' data-abre="cn' + ci + '"' : '') +
          (abre ? sl.map(function (s) { return lin('<span class="ev-sub">' + esc(s.d) + '</span>', s.a, 'ev-subl', ritmo(s), ' data-de="cn' + ci + '"'); }).join('') : '');
      }).join('') + lin('Total', tot, 'vg-total', '') + '</tbody></table></div>' +
      (semana ? '<p class="nota">Inscritos na semana: quantos entraram nos últimos 7 dias completos (' + dm(j1[0]) + ' a ' + dm(j1[6]) + ')' + (semAnt ? ' e a diferença contra os 7 dias antes (' + dm(j0[0]) + ' a ' + dm(j0[6]) + '). Mostra que canal está acelerando ou perdendo força.' : '. A comparação com a semana anterior aparece quando a captação completar 14 dias.') + '</p>' : '') + '</section>';
    // ---------- tráfego pago ----------
    var linP = function (nome, a, cm) {
      var c = a.verba && a.mql ? a.verba / a.mql : null;
      var sel = a.verba ? (!a.mql ? 'ruim' : cm && c <= cm * 0.8 ? 'bom' : cm && c >= cm * 1.25 ? 'ruim' : 'ok') : '';
      return '<tr><th>' + nome + '</th><td>' + (sel ? '<span class="mk-selo ' + sel + '"><i></i></span>' : '') + '</td><td>' + (a.verba ? usd0(a.verba) : '-') + '</td><td>' + int(a.n) + '</td><td>' + (a.verba && a.n ? usd(a.verba / a.n) : '-') + '</td>' +
        '<td>' + cel(a.mql, a.n) + '</td><td>' + (c != null ? usd(c) : '-') + '</td><td>' + cel(a.pesq, a.n) + '</td><td>' + int(a.v) + '</td><td>' + (a.verba && a.f ? nf2.format(a.f / a.verba) + 'x' : '-') + '</td></tr>';
    };
    var cabP = '<th></th><th>Verba</th><th>Inscritos</th><th>CPL</th><th>MQL</th><th>Custo por MQL</th><th>Pesquisa</th><th>Vendas</th><th>ROAS</th>';
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Tráfego pago</h2></header>' +
      '<h3 class="ev-h3">Por campanha</h3><div class="tabela-rolagem"><table class="tabela c-tabela mk-qual ev-canais"><thead><tr><th>Campanha</th>' + cabP + '</tr></thead><tbody>' +
      camps.map(function (c) { return linP('<span class="mk-cn" title="' + esc(c.nome) + '">' + esc(c.nome) + '</span>', c, cmMedio); }).join('') + '</tbody></table></div>' +
      '<h3 class="ev-h3">Por conjunto de anúncios</h3>' + evBarrasCusto(conjs, cmMedio) + '<div class="tabela-rolagem"><table class="tabela c-tabela mk-qual ev-canais"><thead><tr><th>Conjunto</th>' + cabP + '</tr></thead><tbody>' +
      conjs.map(function (c) { return linP('<span class="mk-cn" title="' + esc(c.nome) + '">' + esc(c.nome) + '</span><small>' + esc(c.camp) + '</small>', c, cmMedio); }).join('') + '</tbody></table></div>' +
      '<p class="nota">Verba e inscritos casam pelo nome: utm_campaign com a campanha da Meta (aceita prefixo novo no nome, como LMT) e utm_term com o conjunto. Conjunto com o mesmo nome em mais de uma campanha soma numa linha.</p>' +
      '<h3 class="ev-h3">Por anúncio (sem verba: a Meta não manda custo por anúncio aqui)</h3><div class="tabela-rolagem"><table class="tabela c-tabela mk-qual ev-canais"><thead><tr><th>Anúncio</th><th>Inscritos</th><th>MQL</th><th>Pesquisa</th>' + (houve ? '<th>Aplicou</th>' : '') + '<th>Vendas</th></tr></thead><tbody>' +
      anuncios.map(function (a) { return '<tr><th><span class="mk-cn" title="' + esc(a.k) + '">' + esc(a.k) + '</span></th><td>' + int(a.n) + '</td><td>' + cel(a.mql, a.n) + '</td><td>' + cel(a.pesq, a.n) + '</td>' + (houve ? '<td>' + cel(a.apl, a.n) + '</td>' : '') + '<td>' + int(a.v) + '</td></tr>'; }).join('') +
      '</tbody></table></div></section>';
    return h;
  }
  // Colunas verticais de custo por MQL por conjunto, com a média do tráfego como linha.
  function evBarrasCusto(conjs, media) {
    var cs = conjs.filter(function (c) { return c.verba >= 30; });
    if (cs.length < 2 || !media) return '';
    var vals = cs.map(function (c) { return c.mql ? c.verba / c.mql : null; });
    var max = Math.max.apply(null, vals.filter(function (v) { return v != null; }).concat([media])) * 1.15;
    return '<div class="ev-custo"><div class="ev-custo-media" style="bottom:' + (38 + media / max * 200).toFixed(0) + 'px"><span>média ' + usd(media) + '</span></div>' + cs.map(function (c, i) {
      var v = vals[i], cls = v == null ? 'sem' : v <= media * 0.8 ? 'bom' : v >= media * 1.25 ? 'ruim' : 'ok';
      return '<div class="ev-custo-col"' + evTip(['<b>' + esc(c.nome) + '</b>', 'Verba: ' + usd0(c.verba), 'Inscritos: ' + int(c.n) + ' · MQL: ' + int(c.mql), 'Custo por MQL: ' + (v == null ? 'sem MQL' : usd(v))]) + '>' +
        '<span class="ev-custo-v">' + (v == null ? 'sem MQL' : usd(v)) + '</span><span class="ev-custo-b ' + cls + '" style="height:' + (v == null ? 100 : v / max * 100).toFixed(1) + '%"></span>' +
        '<span class="ev-custo-r">' + esc(c.nome.replace(/^GP2027_CAPT_LEADS_/i, '').replace(/_META_/i, ' ')) + '</span></div>';
    }).join('') + '</div><p class="nota ev-custo-nota">Custo por MQL de cada conjunto (verde abaixo de 80% da média, vermelho acima de 125% ou sem MQL).</p>';
  }
  function uniq(a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return Object.keys(o); }
  // Inscritos acumulados na captação contra a linha da meta (reta do 0 até a meta no último dia) e a projeção
  // Aba Comparar eventos (doc 49): o evento escolhido contra outro, no mesmo dia de captação (ou nos mesmos dias até o evento).
  var evCmp = { com: ler('cic-usa-evento-cmp') || '', alinhar: ler('cic-usa-evento-alinhar') || 'captacao' };
  function evSerie(ev, L, verba, modo) {
    // índice do dia: dia 1 = primeiro dia da captação; no modo "evento", dias que faltam para a 1ª aula (0 = dia do evento)
    var idx = function (d) { return modo === 'evento' ? -diasEntre(d, ev.datas[0]).length + 1 : diasEntre(ev.inicio_captacao, d).length; };
    var lim = modo === 'evento' ? ev.datas[0] : ev.fim_captacao, s = {};
    var b = function (i) { return s[i] = s[i] || { L: 0, mql: 0, pesq: 0, pago: 0, verba: 0 }; };
    L.forEach(function (r) { if (r.dia < ev.inicio_captacao || r.dia > lim) return; var x = b(idx(r.dia)); x.L++; if (r.mql) x.mql++; if (r.pesquisa_em) x.pesq++; if (r._pago || r.tipo === 'trafego') x.pago++; });
    verba.forEach(function (v) { if (v.dia < ev.inicio_captacao || v.dia > lim) return; b(idx(v.dia)).verba += +v.verba || 0; });
    var ini = modo === 'evento' ? idx(ev.inicio_captacao) : 1, fim = idx(lim);
    var acc = { L: 0, mql: 0, pesq: 0, pago: 0, verba: 0 }, out = [];
    for (var i = ini; i <= fim; i++) { var x = s[i] || {}; Object.keys(acc).forEach(function (k) { acc[k] += x[k] || 0; }); out.push({ i: i, L: acc.L, mql: acc.mql, pesq: acc.pesq, pago: acc.pago, verba: acc.verba }); }
    return out;
  }
  function evGrafCmp(sA, sB, campo, nomeA, nomeB, fmt, ate, modo) {
    var todos = sA.concat(sB); if (todos.length < 2) return '';
    var xs = todos.map(function (p) { return p.i; }), minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var vA = sA.filter(function (p) { return p.i <= ate; }), maxY = Math.max.apply(null, vA.concat(sB).map(function (p) { return p[campo]; }).concat([1])) * 1.1;
    var W = 560, H = 230, pl = 62, pr = 18, pt = 16, pb = 28;
    var x = function (i) { return pl + (i - minX) / Math.max(1, maxX - minX) * (W - pl - pr); }, y = function (v) { return pt + (1 - v / maxY) * (H - pt - pb); };
    var g = '<svg class="ev-graf" viewBox="0 0 ' + W + ' ' + H + '">';
    [0, 0.5, 1].forEach(function (f) { var v = maxY / 1.1 * f; g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="ev-g-grade"/><text x="' + (pl - 6) + '" y="' + (y(v) + 4) + '" class="ev-g-eixo" text-anchor="end">' + fmt(v) + '</text>'; });
    var passo = Math.ceil((maxX - minX + 1) / 8);
    for (var i = minX; i <= maxX; i++) if ((i - minX) % passo === 0 || i === maxX) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" class="ev-g-eixo" text-anchor="middle">' + (modo === 'evento' ? (i === 0 ? 'evento' : i) : 'dia ' + i) + '</text>';
    if (ate >= minX && ate <= maxX) g += '<line x1="' + x(ate) + '" x2="' + x(ate) + '" y1="' + pt + '" y2="' + (H - pb) + '" class="ev-g-hoje"/>';
    var linha = function (ser, cls) { return ser.length ? '<polyline points="' + ser.map(function (p) { return x(p.i).toFixed(1) + ',' + y(p[campo]).toFixed(1); }).join(' ') + '" class="' + cls + '"/>' : ''; };
    g += linha(sB, 'ev-g-linha b') + linha(vA, 'ev-g-linha a');
    var pts = function (ser, cls, nome) { return ser.map(function (p) { return '<circle cx="' + x(p.i).toFixed(1) + '" cy="' + y(p[campo]).toFixed(1) + '" r="5" class="ev-g-alvo"' + evTip(['<b>' + esc(nome) + '</b>', (modo === 'evento' ? (p.i === 0 ? 'dia do evento' : p.i + ' dias') : 'dia ' + p.i) + ': ' + fmt(p[campo])]) + '/>'; }).join(''); };
    g += pts(sB, 'b', nomeB) + pts(vA, 'a', nomeA);
    return g + '</svg>';
  }
  function evComparar(ev, todos) {
    var outros = cfgEventos.filter(function (e) { return e.id !== ev.id; });
    if (!outros.length) return '<section class="bloco"><p class="painel-msg">Só existe um evento cadastrado: nada para comparar ainda.</p></section>';
    var evB = outros.filter(function (e) { return e.id === evCmp.com; })[0] || outros.sort(function (a, b) { return a.inicio_captacao < b.inicio_captacao ? 1 : -1; })[0];
    var modo = evCmp.alinhar, hoje = hojeLocal();
    var A = todos[ev.id], B = todos[evB.id];
    var sA = evSerie(ev, A.L, A.verba, modo), sB = evSerie(evB, B.L, B.verba, modo);
    // até onde o evento escolhido já andou (dias completos)
    var ultA = hoje > ev.fim_captacao ? ev.fim_captacao : (hoje > ev.inicio_captacao ? somaDia(hoje, -1) : hoje);
    var ate = modo === 'evento' ? -diasEntre(ultA, ev.datas[0]).length + 1 : diasEntre(ev.inicio_captacao, ultA).length;
    var pA = sA.filter(function (p) { return p.i <= ate; }).slice(-1)[0] || { L: 0, mql: 0, pesq: 0, pago: 0, verba: 0 };
    var pB = sB.filter(function (p) { return p.i <= ate; }).slice(-1)[0] || { L: 0, mql: 0, pesq: 0, pago: 0, verba: 0 };
    var fB = sB.slice(-1)[0] || pB, fA = sA.slice(-1)[0] || pA;
    var nomeA = ev.nome, nomeB = evB.nome, qdo = modo === 'evento' ? (ate === 0 ? 'no dia do evento' : 'a ' + Math.abs(ate) + ' dias do evento') : 'no dia ' + ate + ' de captação';
    var dif = function (a, b, menor) { if (a == null || b == null || !b) return '-'; var d = a / b - 1, bom = menor ? d < 0 : d > 0; return '<span class="mk-var ' + (Math.abs(d) < 0.03 ? '' : bom ? 'bom' : 'ruim') + '">' + (d >= 0 ? '▲ ' : '▼ ') + pct(Math.abs(d)) + '</span>'; };
    var lin = function (rot, a, b, f, fmt, menor) { return '<tr><th>' + rot + '</th><td><b>' + fmt(a) + '</b></td><td>' + fmt(b) + '</td><td>' + dif(a, b, menor) + '</td><td class="ev-cmp-fim">' + fmt(f) + '</td></tr>'; };
    var fI = function (v) { return v == null ? '-' : int(v); }, fP = function (v) { return v == null ? '-' : pct(v); }, fU = function (v) { return v == null ? '-' : usd(v); }, fU0 = function (v) { return v == null ? '-' : usd0(v); };
    var dvd = function (a, b) { return b ? a / b : null; };
    var h = '<div class="ev-cmp-filtros"><label class="seletor">Comparar com <select id="f-evento-cmp">' + outros.map(function (e) { return '<option value="' + esc(e.id) + '"' + (e.id === evB.id ? ' selected' : '') + '>' + esc(e.nome + ' · ' + e.datas.map(dm).join(' e ')) + '</option>'; }).join('') + '</select></label>' +
      '<label class="seletor">Alinhar por <select id="f-evento-alinhar"><option value="captacao"' + (modo === 'captacao' ? ' selected' : '') + '>Dia de captação</option><option value="evento"' + (modo === 'evento' ? ' selected' : '') + '>Dias até o evento</option></select></label></div>';
    // leitura comparativa
    var ins = [];
    var dL = dvd(pA.L, pB.L), dMq = dvd(pA.mql, pA.L) - dvd(pB.mql, pB.L), dCpl = dvd(dvd(pA.verba, pA.L), dvd(pB.verba, pB.L));
    if (pB.L) ins.push(['destaque', 'Captação ' + qdo, nomeA + ' tem <b>' + int(pA.L) + '</b> inscritos contra ' + int(pB.L) + ' do ' + nomeB + ' no mesmo ponto (' + (dL >= 1 ? pct(dL - 1) + ' à frente' : pct(1 - dL) + ' atrás') + '). O ' + nomeB + ' fechou a captação com ' + int(fB.L) + '.']);
    if (pA.L && pB.L) ins.push([dMq >= 0 ? 'acelerar' : 'corrigir', 'Qualidade', pct(dvd(pA.mql, pA.L)) + ' viram MQL, contra ' + pct(dvd(pB.mql, pB.L)) + ' no ' + nomeB + '. ' + (Math.abs(dMq) < 0.05 ? 'Público parecido.' : dMq > 0 ? 'Público mais qualificado: o comercial deve ter mais MQL por inscrito.' : 'Público menos qualificado: revise a promessa dos anúncios e a segmentação.')]);
    if (pA.verba && pB.verba) ins.push([dCpl <= 1 ? 'acelerar' : 'corrigir', 'Custo', 'Custo por inscrito de ' + usd(pA.verba / pA.L) + ' contra ' + usd(pB.verba / pB.L) + ' (' + (dCpl <= 1 ? pct(1 - dCpl) + ' mais barato' : pct(dCpl - 1) + ' mais caro') + '). Custo por MQL: ' + fU(dvd(pA.verba, pA.mql)) + ' contra ' + fU(dvd(pB.verba, pB.mql)) + '.']);
    if (pA.L && pB.L) { var tA = dvd(pA.pesq, pA.L), tB = dvd(pB.pesq, pB.L); ins.push([tA >= tB ? 'acelerar' : 'corrigir', 'Pesquisa', pct(tA) + ' responderam até aqui, contra ' + pct(tB) + ' no ' + nomeB + '. ' + (tA < tB ? 'Quem responde a pesquisa vai mais ao vivo: reforce o pedido nos disparos.' : 'Bom sinal para a presença ao vivo.')]); }
    if (fB.L && ate < (sA.slice(-1)[0] || {}).i) { var proj = pB.L ? Math.round(pA.L / pB.L * fB.L) : null; if (proj) ins.push(['destaque', 'Projeção pela curva do ' + nomeB, 'Se a captação seguir o mesmo formato de curva do ' + nomeB + ', fecha com uns <b>' + int(proj) + ' inscritos</b>' + (ev.metas && ev.metas.inscritos ? ' (meta ' + int(ev.metas.inscritos) + ')' : '') + '. A curva costuma acelerar nos últimos dias antes do evento.']); }
    var ROT = { destaque: 'Destaque', acelerar: 'A favor', corrigir: 'Atenção' };
    h += '<section class="bloco"><header class="vg-cabeca"><h2>' + esc(nomeA) + ' contra ' + esc(nomeB) + '</h2> ' + botaoInfo('evCmp', 'Como a comparação funciona') + '</header><div class="ev-cards">' +
      ins.map(function (i) { return '<div class="ev-card ' + i[0] + '"><span class="ev-card-tag">' + ROT[i[0]] + '</span><b>' + i[1] + '</b><p>' + i[2] + '</p></div>'; }).join('') + '</div></section>';
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Curvas ' + (modo === 'evento' ? 'até o evento' : 'da captação') + '</h2></header><div class="ev-graf-leg"><span><i class="l a"></i>' + esc(nomeA) + '</span><span><i class="l b"></i>' + esc(nomeB) + '</span><span><i class="h"></i>hoje</span></div><div class="ev-cmp-grafs">' +
      '<div><div class="ev-sub-tit">Inscritos acumulados</div>' + evGrafCmp(sA, sB, 'L', nomeA, nomeB, function (v) { return nf0.format(v); }, ate, modo) + '</div>' +
      '<div><div class="ev-sub-tit">MQL acumulados</div>' + evGrafCmp(sA, sB, 'mql', nomeA, nomeB, function (v) { return nf0.format(v); }, ate, modo) + '</div>' +
      '<div><div class="ev-sub-tit">Investimento acumulado</div>' + evGrafCmp(sA, sB, 'verba', nomeA, nomeB, function (v) { return usd0(v); }, ate, modo) + '</div>' +
      '<div><div class="ev-sub-tit">Pesquisas respondidas</div>' + evGrafCmp(sA, sB, 'pesq', nomeA, nomeB, function (v) { return nf0.format(v); }, ate, modo) + '</div></div></section>';
    h += '<section class="bloco"><header class="vg-cabeca"><h2>No mesmo ponto: ' + qdo + '</h2></header><div class="tabela-rolagem"><table class="tabela c-tabela ev-cmp"><thead><tr><th></th><th>' + esc(nomeA) + '</th><th>' + esc(nomeB) + '<span>no mesmo ponto</span></th><th>Diferença</th><th class="ev-cmp-fim">' + esc(nomeB) + '<span>final da captação</span></th></tr></thead><tbody>' +
      lin('Inscritos', pA.L, pB.L, fB.L, fI) + lin('MQL', pA.mql, pB.mql, fB.mql, fI) + lin('% MQL', dvd(pA.mql, pA.L), dvd(pB.mql, pB.L), dvd(fB.mql, fB.L), fP) +
      lin('Pesquisa respondida', pA.pesq, pB.pesq, fB.pesq, fI) + lin('% pesquisa', dvd(pA.pesq, pA.L), dvd(pB.pesq, pB.L), dvd(fB.pesq, fB.L), fP) +
      lin('% vindo do tráfego', dvd(pA.pago, pA.L), dvd(pB.pago, pB.L), dvd(fB.pago, fB.L), fP) +
      lin('Investimento', pA.verba, pB.verba, fB.verba, fU0) + lin('CPL', dvd(pA.verba, pA.L), dvd(pB.verba, pB.L), dvd(fB.verba, fB.L), fU, true) +
      lin('Custo por MQL', dvd(pA.verba, pA.mql), dvd(pB.verba, pB.mql), dvd(fB.verba, fB.mql), fU, true) +
      '</tbody></table></div><p class="nota">Inscritos aqui contam só a captação (sem o replay). O tráfego é a parte paga dos inscritos.</p></section>';
    // resultado final dos dois
    var tA2 = evTotais(A.L), tB2 = evTotais(B.L), vtA = A.verba.reduce(function (s, v) { return s + (+v.verba || 0); }, 0), vtB = B.verba.reduce(function (s, v) { return s + (+v.verba || 0); }, 0);
    var linF = function (rot, a, b, fmt) { return '<tr><th>' + rot + '</th><td>' + fmt(a) + '</td><td>' + fmt(b) + '</td></tr>'; };
    var cv = function (a, b) { return b ? a / b : null; };
    h += '<section class="bloco"><header class="vg-cabeca"><h2>Funil completo (até hoje)</h2></header><div class="tabela-rolagem"><table class="tabela c-tabela ev-cmp ev-cmp-f"><thead><tr><th></th><th>' + esc(nomeA) + '</th><th>' + esc(nomeB) + '</th></tr></thead><tbody>' +
      linF('Inscritos (com replay)', tA2.L, tB2.L, fI) + linF('Pesquisa', cv(tA2.pesq, tA2.L), cv(tB2.pesq, tB2.L), fP) + linF('Ao vivo', cv(tA2.vivo, tA2.L), cv(tB2.vivo, tB2.L), fP) +
      linF('Aplicação (de quem foi ao vivo)', cv(tA2.apl, tA2.vivo), cv(tB2.apl, tB2.vivo), fP) + linF('MQL', cv(tA2.mql, tA2.L), cv(tB2.mql, tB2.L), fP) +
      linF('Reuniões agendadas', tA2.ag, tB2.ag, fI) + linF('Reuniões realizadas', tA2.real, tB2.real, fI) + linF('Vendas', tA2.V, tB2.V, fI) +
      linF('Faturamento', tA2.F, tB2.F, fU0) + linF('Cash', tA2.C, tB2.C, fU0) + linF('Investimento', vtA, vtB, fU0) + linF('ROAS', vtA ? tA2.F / vtA : null, vtB ? tB2.F / vtB : null, function (v) { return v == null ? '-' : nf2.format(v) + 'x'; }) +
      '</tbody></table></div></section>';
    // pareceres escritos (cic_config.evento_parecer)
    var PAR = cfg.evento_parecer || {};
    [evB, ev].forEach(function (e) {
      var p = PAR[e.id]; if (!p) return;
      h += '<section class="bloco ev-parecer"><header class="vg-cabeca"><h2>' + esc(p.titulo || 'Parecer: ' + e.nome) + '</h2><span class="ev-base">' + esc((p.autor || '') + (p.data ? ' · ' + dm(p.data) : '')) + '</span></header>' +
        (p.blocos || []).map(function (b) { return '<div class="ev-par-bloco"><h3 class="ev-h3">' + esc(b.t) + '</h3>' + (b.p || []).map(function (x) { return '<p>' + x + '</p>'; }).join('') + '</div>'; }).join('') + '</section>';
    });
    return h;
  }
  function evGrafInscritos(ev, porDia, meta, projecao) {
    var ds = diasEntre(ev.inicio_captacao, ev.fim_captacao), hoje = hojeLocal();
    if (ds.length < 2) return '';
    var acc = 0, pts = [];
    ds.forEach(function (d, i) { if (d <= hoje) { acc += porDia[d] || 0; pts.push([i, acc]); } });
    var maxY = Math.max(meta || 0, acc, projecao || 0, 1) * 1.08, W = 900, H = 220, pl = 44, pr = 56, pt = 22, pb = 26;
    var x = function (i) { return pl + i / (ds.length - 1) * (W - pl - pr); }, y = function (v) { return pt + (1 - v / maxY) * (H - pt - pb); };
    var g = '<svg class="ev-graf" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Inscritos acumulados por dia">';
    [0, 0.25, 0.5, 0.75, 1].forEach(function (f) { var v = maxY / 1.08 * f; g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="ev-g-grade"/><text x="' + (pl - 6) + '" y="' + (y(v) + 4) + '" class="ev-g-eixo" text-anchor="end">' + nf0.format(v) + '</text>'; });
    ds.forEach(function (d, i) { if (i % Math.ceil(ds.length / 10) === 0 || i === ds.length - 1) g += '<text x="' + x(i) + '" y="' + (H - 8) + '" class="ev-g-eixo" text-anchor="middle">' + dm(d) + '</text>'; });
    ds.forEach(function (d, i) { var v = porDia[d] || 0; if (d <= hoje && v) { var bw = Math.max(2, (W - pl - pr) / ds.length * 0.6); g += '<rect x="' + (x(i) - bw / 2) + '" y="' + y(v) + '" width="' + bw + '" height="' + (y(0) - y(v)) + '" class="ev-g-barra"><title>' + dm(d) + ': ' + v + ' inscritos</title></rect>'; } });
    if (meta) g += '<line x1="' + x(0) + '" y1="' + y(0) + '" x2="' + x(ds.length - 1) + '" y2="' + y(meta) + '" class="ev-g-meta"/><text x="' + (x(ds.length - 1) + 6) + '" y="' + (y(meta) + 4) + '" class="ev-g-rot meta">meta</text>';
    if (pts.length) {
      g += '<polyline points="' + pts.map(function (p) { return x(p[0]) + ',' + y(p[1]); }).join(' ') + '" class="ev-g-linha"/>';
      var u = pts[pts.length - 1];
      g += '<circle cx="' + x(u[0]) + '" cy="' + y(u[1]) + '" r="4" class="ev-g-ponto"/><text x="' + (x(u[0]) + 6) + '" y="' + (y(u[1]) - 6) + '" class="ev-g-rot">' + nf0.format(u[1]) + '</text>';
      if (projecao != null && u[0] < ds.length - 1) g += '<line x1="' + x(u[0]) + '" y1="' + y(u[1]) + '" x2="' + x(ds.length - 1) + '" y2="' + y(projecao) + '" class="ev-g-proj"/><text x="' + (x(ds.length - 1) - 4) + '" y="' + (y(projecao) + 16) + '" class="ev-g-rot proj" text-anchor="end">projeção ' + nf0.format(projecao) + '</text>';
    }
    return '<div class="ev-graf-caixa"><div class="ev-graf-leg"><span><i class="l"></i>inscritos acumulados</span><span><i class="b"></i>inscritos no dia</span>' + (meta ? '<span><i class="m"></i>ritmo da meta</span>' : '') + (projecao != null ? '<span><i class="p"></i>projeção</span>' : '') + '</div>' + g + '</svg></div>';
  }

  // ---------- início ----------
  Array.prototype.forEach.call(document.querySelectorAll('[data-simbolo]'), function (el) {
    el.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 595 920" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="' + SIMBOLO + '"/></svg>';
  });
  document.querySelector('[data-ic="sair"]').innerHTML = icone('sair');
  if (!OP.supabaseUrl || !window.supabase) { document.body.textContent = 'Operação não configurada.'; return; }

  var hash = new URLSearchParams((location.hash || '').replace(/^#\/?/, ''));
  var tipoLink = hash.get('type');
  var erroLink = hash.get('error_code') || hash.get('error');
  sb = window.supabase.createClient(OP.supabaseUrl, OP.chavePublica, {
    auth: { storageKey: 'cic-auth-' + OP.slug, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
  });
  sb.auth.getSession().then(function (r) {
    var sessao = r.data && r.data.session;
    if (erroLink) {
      history.replaceState(null, '', location.pathname);
      mostrarAcesso('v-login', erroLink === 'otp_expired' ? 'Esse link expirou ou já foi usado. Peça um novo em "Esqueci minha senha".' : 'Link inválido. Peça um novo em "Esqueci minha senha".');
      return;
    }
    if (sessao && (tipoLink === 'invite' || tipoLink === 'recovery' || tipoLink === 'signup')) {
      history.replaceState(null, '', location.pathname);
      $('senha-titulo').textContent = tipoLink === 'recovery' ? 'Crie uma nova senha' : 'Bem-vindo ao CIC';
      mostrarAcesso('v-senha');
      return;
    }
    if (sessao) entrar(sessao); else mostrarAcesso('v-login');
  });
})();

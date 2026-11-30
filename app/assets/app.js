/*
 * CIC Carreira USA · Dashboard de funis (V1)
 * Regras em docs/13-dashboard-funis.md. Base por evento: cada número cai no dia do evento.
 * Fonte: view vw_kpi_dia (dia, funil, tipo) e vw_qualidade no Supabase da operação.
 * Semana e mês: soma dos dias das métricas aditivas; taxas e custos recalculados das somas.
 */
(function () {
  'use strict';

  var BUILD = '2026-11-30a';
  var OP = window.CIC_OPERACAO || {};
  var SIMBOLO = 'M590 0 L0 0 L168 460 L4 920 L595 920 L425 460 Z M550 16 L392 460 L555 904 L106 904 L263 460 L100 16 Z';
  var TELAS = {
    visao:     { rotulo: 'Visão geral',        desc: 'Uma linha por funil com os números do mês.', ic: 'visao' },
    funil:     { rotulo: 'Funil',              desc: 'Dia a dia, semanas e mês, do marketing ao comercial.', ic: 'funil' },
    qualidade: { rotulo: 'Qualidade dos dados', desc: 'O que precisa ser corrigido no Pipedrive ou na Meta para os números ficarem certos.', ic: 'qualidade' }
  };
  var VISOES = { trafego: 'Tráfego', organico: 'Orgânico', geral: 'Geral' };
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var DIAS_SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  var $ = function (id) { return document.getElementById(id); };
  var sb = null, usuario = null;
  var cfg = { data_inicio: '2026-11-20', fuso: 'America/Sao_Paulo' };
  var funis = [];
  var cache = {};             // mes -> linhas da vw_kpi_dia
  var filtro = { funil: 'todos', visao: 'geral', mes: null };
  var semanasFechadas = {};

  $('build-acesso').textContent = 'build ' + BUILD;
  $('build-cic').textContent = 'build ' + BUILD;
  $('acesso-cliente').textContent = OP.nome || '';
  $('lateral-cliente').textContent = OP.nome || '';

  // ---------- utilidades ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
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
    if (id === 'todos') return 'Todos os funis';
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
  function sair() { sb.auth.signOut().then(function () { cache = {}; usuario = null; mostrarAcesso('v-login'); }); }
  $('btn-sair').addEventListener('click', sair);
  $('sair-sem-acesso').addEventListener('click', sair);

  // ---------- casca ----------
  function montarMenu() {
    $('menu').innerHTML = Object.keys(TELAS).map(function (k) {
      return '<a href="#/' + k + '" data-tela="' + k + '"><span class="ic">' + icone(TELAS[k].ic) + '</span><span class="menu-txt">' + esc(TELAS[k].rotulo) + '</span></a>';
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
    sb.rpc('cic_tem_acesso').then(function (r) {
      if (r.error || r.data !== true) { mostrarAcesso('v-sem-acesso'); return; }
      abrirCic();
    });
  }

  function abrirCic() {
    $('acesso').hidden = true;
    $('cic').hidden = false;
    $('usuario-nome').textContent = usuario.email || '';
    montarMenu();
    aplicaRecolhido(ler('cic-usa-menu-recolhido') === '1');
    carregarBase().then(rota, function (e) { painelErro(e); });
  }

  function carregarBase() {
    return Promise.all([
      sb.from('funis').select('id,nome,roda_trafego,ativo,ordem').order('ordem'),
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
    var tela = TELAS[h] ? h : 'visao';
    Array.prototype.forEach.call(document.querySelectorAll('#menu a'), function (a) { a.classList.toggle('ativo', a.dataset.tela === tela); });
    $('tela-titulo').textContent = TELAS[tela].rotulo;
    $('tela-desc').textContent = TELAS[tela].desc;
    $('lateral').classList.remove('aberta');
    if (tela === 'visao') telaVisao();
    else if (tela === 'funil') telaFunil();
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
  var ADITIVOS = ['verba', 'impressoes', 'cliques', 'page_views', 'optin', 'mql', 'sql', 'agendadas', 'realizadas', 'vendas', 'faturamento', 'cash'];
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
      var pago = r.tipo === 'trafego';
      if (pago) {
        b.verba += +r.verba || 0; b.impressoes += +r.impressoes || 0; b.cliques += +r.cliques || 0;
        if (r.page_views != null) { b.page_views += +r.page_views; b.pv_tem = true; }
        b.vendas_pago += +r.vendas || 0; b.fat_pago += +r.faturamento || 0;
      }
      if (visao === 'trafego' && !pago) return;
      if (visao === 'organico' && pago) return;
      ['optin', 'mql', 'sql', 'agendadas', 'realizadas', 'vendas', 'faturamento', 'cash'].forEach(function (k) { b[k] += +r[k] || 0; });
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
    { rot: 'MQL', v: function (b) { return int(b.mql); } },
    { rot: 'SQL', v: function (b) { return int(b.sql); } },
    { rot: 'Call Agendada', v: function (b) { return int(b.agendadas); } },
    { rot: 'Call Realizada', v: function (b) { return int(b.realizadas); } },
    { rot: 'Vendas', v: function (b) { return int(b.vendas); }, forte: true },
    { rot: 'Faturamento', v: function (b) { return usd(b.faturamento); } },
    { rot: 'Cash Collected', v: function (b) { return usd(b.cash); } },
    { rot: '% coletado', v: function (b) { return pct(div(b.cash, b.faturamento)); } },
    { sec: '% de passagem', dica: true },
    { rot: 'CTR', tipo: 'midia', v: function (b) { return pct(div(b.cliques, b.impressoes)); } },
    { rot: 'Connect Rate', tipo: 'midia', v: function (b) { return b.pv_tem ? pct(div(b.page_views, b.cliques)) : 'sem dado'; } },
    { rot: 'Conversão da página', tipo: 'midia', v: function (b) { return b.pv_tem ? pct(div(b.optin, b.page_views)) : 'sem dado'; } },
    { rot: 'MQL / Optin', v: function (b) { return pct(div(b.mql, b.optin)); } },
    { rot: 'SQL / Optin', v: function (b) { return pct(div(b.sql, b.optin)); } },
    { rot: 'Agendamentos / MQL', v: function (b) { return pct(div(b.agendadas, b.mql)); } },
    { rot: 'Show up', v: function (b) { return pct(div(b.realizadas, b.agendadas)); } },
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
    { rot: 'ROAS (só faturamento pago)', tipo: 'custo', v: function (b) { return b.verba ? nf2.format(b.fat_pago / b.verba) + 'x' : '-'; } }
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
  function selects(comFunil) {
    var h = '<div class="filtros">';
    if (comFunil) {
      h += '<label class="seletor">Funil <select id="f-funil"><option value="todos">Todos os funis</option>' +
        funis.map(function (f) { return '<option value="' + esc(f.id) + '"' + (filtro.funil === f.id ? ' selected' : '') + '>' + esc(f.nome) + '</option>'; }).join('') + '</select></label>';
    }
    h += '<label class="seletor">Visão <select id="f-visao">' + Object.keys(VISOES).map(function (k) {
      return '<option value="' + k + '"' + (filtro.visao === k ? ' selected' : '') + '>' + VISOES[k] + '</option>'; }).join('') + '</select></label>';
    h += '<label class="seletor">Mês <select id="f-mes">' + opcoesMes().map(function (m) {
      return '<option value="' + m + '"' + (filtro.mes === m ? ' selected' : '') + '>' + rotuloMes(m) + '</option>'; }).join('') + '</select></label>';
    return h + '</div>';
  }
  function ligarSelects(render) {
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
      var linhasVis = LINHAS.filter(function (l) { return !(visao === 'organico' && (l.tipo === 'midia' || l.tipo === 'custo')); });
      // colunas: dias (se a semana estiver aberta) + total da semana; depois o total do mês
      var cols = [];
      semanas.forEach(function (s) {
        var chave = filtro.mes + ':' + s.n;
        var fechada = !!semanasFechadas[chave];
        if (!fechada) s.dias.forEach(function (d) { cols.push({ tipo: 'dia', dias: [d], d: d }); });
        cols.push({ tipo: 'semana', dias: s.dias, s: s, chave: chave, fechada: fechada, parcial: s.dias.length < 7 });
      });
      cols.push({ tipo: 'mes', dias: dias });
      cols.forEach(function (c) { c.b = somar(linhas, c.dias, funil, visao); });

      var cab = '<tr><th class="g-rot">' + esc(nomeFunil(funil)) + '<span>' + VISOES[visao] + '</span></th>' + cols.map(function (c) {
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
          var dica = l.dica ? ' <span class="g-dica" title="Base por evento: a reunião ou a venda do dia não é necessariamente do lead do dia. Por isso uma taxa pode passar de 100% em algum dia. É esperado.">' + icone('info') + '</span>' : '';
          return '<tr class="g-sec"><th colspan="' + (cols.length + 1) + '">' + esc(l.sec) + dica + '</th></tr>';
        }
        return '<tr' + (l.forte ? ' class="g-forte"' : '') + '><th>' + esc(l.rot) + '</th>' + cols.map(function (c) {
          var cls = c.tipo === 'semana' ? 'g-sem' : c.tipo === 'mes' ? 'total' : '';
          if (c.tipo === 'dia') { var wd = dataDe(c.d).getDay(); if (wd === 0 || wd === 6) cls += ' fds'; if (c.d === hoje) cls += ' hoje'; }
          return '<td class="' + cls + '">' + esc(l.v(c.b)) + '</td>';
        }).join('') + '</tr>';
      }).join('');

      var notas = [];
      if (visao === 'geral') notas.push('Na visão Geral, os custos dividem a verba pelo total da linha (pago e orgânico). CAC Ads e ROAS usam só as vendas de origem paga.');
      if (String(cfg.data_inicio) > limitesMes(filtro.mes).iniMes) notas.push('O painel começa em ' + String(cfg.data_inicio).split('-').reverse().join('/') + ' (início do Pipedrive). Negócios importados do Clint não contam como optin nem MQL.');
      if (!linhas.some(function (r) { return +r.verba > 0; })) notas.push('Mídia da Meta ainda não carregada: verba, impressões, cliques e custos aparecem como zero ou "-".');
      if (visao !== 'organico' && cfg.fuso_meta && cfg.fuso_meta !== cfg.fuso) notas.push('A mídia da Meta segue o fuso da conta de anúncios (Nova York, 2 horas atrás de Brasília): o gasto entre 0h e 2h de Brasília aparece no dia anterior. O Pipedrive segue o horário de Brasília.');

      $('painel').innerHTML = '<div class="painel-cabeca">' + selects(true) + '</div>' +
        (dias.length ? '<div class="tabela-rolagem g-rolagem"><table class="tabela matriz grade"><thead>' + cab + '</thead><tbody>' + corpo + '</tbody></table></div>' : '<p class="painel-msg">Sem dias para mostrar neste mês.</p>') +
        notas.map(function (n) { return '<p class="nota">' + esc(n) + '</p>'; }).join('');
      ligarSelects(telaFunil);
      Array.prototype.forEach.call(document.querySelectorAll('.g-sem-btn'), function (b) {
        b.addEventListener('click', function () { semanasFechadas[b.dataset.sem] = !semanasFechadas[b.dataset.sem]; telaFunil(); });
      });
    }, painelErro);
  }

  // ---------- tela Visão geral ----------
  function telaVisao() {
    painelMsg('Carregando...');
    carregarMes(filtro.mes).then(function (linhas) {
      var dias = diasDoPeriodo(filtro.mes), visao = filtro.visao;
      var comDados = {};
      linhas.forEach(function (r) { if (dias.indexOf(r.dia) >= 0) comDados[r.funil_id] = 1; });
      var lista = funis.filter(function (f) { return f.ativo || comDados[f.id]; });
      var semCusto = visao === 'organico';
      var colunas = [
        ['Verba', function (b) { return usd(b.verba); }, true],
        ['Optin', function (b) { return int(b.optin); }], ['MQL', function (b) { return int(b.mql); }], ['SQL', function (b) { return int(b.sql); }],
        ['Agendadas', function (b) { return int(b.agendadas); }], ['Realizadas', function (b) { return int(b.realizadas); }],
        ['Vendas', function (b) { return int(b.vendas); }], ['Faturamento', function (b) { return usd(b.faturamento); }],
        ['Cash Collected', function (b) { return usd(b.cash); }],
        ['CPL', function (b) { return usd(div(b.verba, b.optin)); }, true], ['CAC Ads', function (b) { return usd(div(b.verba, b.vendas_pago)); }, true],
        ['ROAS', function (b) { return b.verba ? nf2.format(b.fat_pago / b.verba) + 'x' : '-'; }, true]
      ].filter(function (c) { return !(semCusto && c[2]); });
      var linhaHtml = function (nome, b, id, cls) {
        return '<tr class="' + (cls || '') + '"' + (id ? ' data-funil="' + esc(id) + '"' : '') + '><th>' + esc(nome) + '</th>' +
          colunas.map(function (c) { return '<td>' + esc(c[1](b)) + '</td>'; }).join('') + '</tr>';
      };
      var total = somar(linhas, dias, 'todos', visao);
      var corpo = lista.map(function (f) {
        var b = somar(linhas, dias, f.id, visao);
        var vazio = !ADITIVOS.some(function (k) { return b[k]; });
        return linhaHtml(f.nome, b, f.id, 'vg-linha' + (vazio ? ' fraco' : ''));
      }).join('') + linhaHtml('Total', total, null, 'vg-total');
      $('painel').innerHTML = '<div class="painel-cabeca">' + selects(false) + '</div>' +
        '<p class="periodo">' + esc(rotuloMes(filtro.mes)) + ' · ' + VISOES[visao] + (dias.length ? ' · ' + dias[0].split('-').reverse().join('/') + ' a ' + dias[dias.length - 1].split('-').reverse().join('/') : '') + '</p>' +
        '<div class="tabela-rolagem"><table class="tabela matriz visao-geral"><thead><tr><th>Funil</th>' + colunas.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + corpo + '</tbody></table></div>' +
        '<p class="nota">Clique num funil para ver o dia a dia.</p>';
      ligarSelects(telaVisao);
      Array.prototype.forEach.call(document.querySelectorAll('tr[data-funil]'), function (tr) {
        tr.addEventListener('click', function () { filtro.funil = tr.dataset.funil; guardar('cic-usa-filtro', JSON.stringify({ funil: filtro.funil, visao: filtro.visao })); location.hash = '#/funil'; });
      });
    }, painelErro);
  }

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

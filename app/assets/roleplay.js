/*
 * CIC · Roleplay com IA (doc 47). Treino de vendas por texto com um lead simulado.
 * A conversa roda na função "roleplay" do Supabase: aqui não existe regra de sorteio, texto do agente nem chave.
 * Leitura direta (com RLS): roleplay_treinos e roleplay_mensagens. Closer lê só os próprios treinos; gestor lê todos.
 */
(function () {
  'use strict';
  // Só gestor por enquanto. Para liberar aos closers: incluir 'closer' aqui e ligar roleplay_config.liberado_closers.
  var TELA = { roleplay: { rotulo: 'Roleplay com IA', desc: 'Treino de vendas por texto, com um lead simulado por IA.', descColab: '', ic: 'roleplay', papeis: ['gestor'] } };
  if (window.CIC_ICONES) window.CIC_ICONES.roleplay = '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>';

  var MODOS = { calls: 'Pelas minhas calls', escolho: 'Eu escolho', aleatorio: 'Aleatório' };
  var CAT = { dinheiro_logistica: 'dinheiro', dinheiro_medo: 'medo de gastar', parceiro_logistica: 'falar com alguém', parceiro_medo: 'falar com alguém', tempo_logistica: 'prazo', tempo_medo: 'precisa pensar', confianca: 'confiança', valor_nao_percebido: 'valor percebido', expectativa_errada: 'esperava a vaga pronta', balela: 'desculpa' };
  var SEM_TRAVA = 1000;   // roleplay_config.limite_dia a partir deste valor = sem trava por dia
  var C = null, D = null, ST = novo();
  function novo() { return { aba: 'time', tipo: 'calls', view: 'lista', id: null, busca: '', filtro: 'todos', closer: null, dif: 2, outra: '', form: { parte: 1, perfil: null, consciencia: null, dificuldade: null, objecao: null }, pausa: {}, ocupado: false, erro: '', msgs: [], pendente: '', rascunho: '' }; }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rico(s) { return esc(s).replace(/^[-*] /gm, '• ').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>'); }
  function el(id) { return document.getElementById(id); }
  function sem(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  var fuso = 'America/Sao_Paulo';
  function dia(ts) { return new Date(ts).toLocaleDateString('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric' }); }
  function hora(ts) { return new Date(ts).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' }); }
  function ddmm(d) { return d.slice(8, 10) + '/' + d.slice(5, 7); }
  function num(v, n) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n }); }
  function gestor() { return C.papel === 'gestor'; }
  function treinando() { return !gestor() || ST.aba === 'treinar'; }
  function meus() { return D.treinos.filter(function (t) { return t.email === D.email; }); }
  function noTime() { return D.treinos.filter(function (t) { return ST.filtro === 'todos' || String(t.closer_opcao) === ST.filtro; }); }
  function atual() { return D.treinos.filter(function (t) { return t.id === ST.id; })[0]; }
  function situacao(t) { return t.status === 'fim' ? 'Encerrado' : t.status === 'reflexao' ? 'Falta a autoavaliação' : 'Em andamento'; }
  function naTela() { return /^#\/?roleplay/.test(location.hash) && C && document.body.contains(C.painel); }

  // ---------- dados ----------
  function ok(r) { if (r.error) throw r.error; return r.data; }
  function chamar(corpo) {
    return C.sb.functions.invoke('roleplay', { body: corpo }).then(function (r) {
      if (!r.error) return r.data;
      var resp = r.error.context;
      if (!resp || !resp.json) throw new Error('Não consegui falar com o servidor. Confira a internet e tente de novo.');
      return resp.json().catch(function () { return {}; }).then(function (j) { var e = new Error(j.mensagem || 'Algo deu errado. Tente de novo em instantes.'); e.codigo = j.erro; throw e; });
    });
  }
  function lerTreinos() { return C.sb.from('roleplay_treinos').select('id,email,autor,closer_opcao,modo,parte,lead,dificuldade,analise_id,status,falas,criado_em,encerrado_em').in('status', ['aberto', 'reflexao', 'fim']).order('criado_em', { ascending: false }).limit(1000).then(ok); }
  function lerCalls() { return (gestor() && !ST.closer) ? Promise.resolve([]) : C.sb.rpc('roleplay_calls', { p_closer: gestor() ? ST.closer : null }).then(ok); }
  function carregar() {
    return Promise.all([
      C.sb.auth.getUser(), chamar({ acao: 'opcoes' }), lerTreinos(),
      gestor() ? C.sb.from('closers').select('opcao_id,nome,ativo').order('nome').then(ok) : Promise.resolve([]),
      gestor() ? C.sb.rpc('roleplay_gasto').then(ok) : Promise.resolve([])
    ]).then(function (r) {
      D = { email: ((r[0].data.user || {}).email || '').toLowerCase(), op: r[1], treinos: r[2] || [], closers: (r[3] || []).filter(function (c) { return c.ativo; }), gasto: (r[4] || [])[0] || null, calls: [] };
      if (gestor() && !ST.closer && D.closers.length) ST.closer = D.closers[0].opcao_id;
      return lerCalls().then(function (c) { D.calls = c || []; });
    });
  }
  function abrirTreino(id) {
    ST.id = id; ST.view = 'chat'; ST.erro = ''; ST.msgs = null; ST.pendente = ''; ST.rascunho = ''; ST.custo = null; desenhar(); window.scrollTo(0, 0);
    var p = [C.sb.from('roleplay_mensagens').select('quem,texto,ordem').eq('treino_id', id).order('ordem').then(ok)];
    if (gestor()) p.push(C.sb.from('roleplay_chamadas').select('custo_usd,duracao_ms,ok').eq('treino_id', id).then(ok));
    return Promise.all(p).then(function (r) { if (ST.id !== id) return; ST.msgs = r[0] || []; ST.custo = r[1] || null; desenhar(); }, function () { if (ST.id === id) { ST.msgs = []; ST.erro = 'Não consegui abrir a conversa. Volte para a lista e tente de novo.'; desenhar(); } });
  }

  // ---------- pedaços ----------
  function kpi(r, v, s) { return '<div class="kpi"><div class="kpi-rotulo">' + r + '</div><div class="kpi-valor">' + v + '</div>' + (s ? '<div class="kpi-sub">' + s + '</div>' : '') + '</div>'; }
  function menor(t) { return '<span style="font-size:17px">' + t + '</span>'; }
  function secao(t, m) { return '<details class="bloco c-bloco p-sec" open><summary><header class="h-sec"><h2>' + t + '</h2></header><span class="p-seta">›</span></summary>' + m + '</details>'; }
  function trava() { return ST.ocupado ? ' disabled' : ''; }
  function chips(campo, lista, valor, semSorteio, bloq) {
    var um = function (c, n) { return '<button type="button" class="rp-chip' + (valor === c ? ' on' : '') + '" data-rp="' + campo + '" data-v="' + (c === null ? '' : c) + '" aria-pressed="' + (valor === c) + '"' + (bloq && c !== null && bloq(c) ? ' disabled' : '') + '>' + esc(n) + '</button>'; };
    return '<div class="rp-chips">' + (semSorteio ? '' : um(null, 'Sortear')) + lista.map(function (o) { return um(o.codigo, o.nome); }).join('') + '</div>';
  }
  function naoCombina(perfil, obj) { var l = obj !== null && D.op.objecao_perfis[obj]; return !!(l && perfil !== null && l.indexOf(perfil) < 0); }

  function vCalls() {
    var calls = D.calls, sug = calls.filter(function (c) { return c.sugerida; }).sort(function (a, b) { return (b.recente - a.recente) || (a.nota - b.nota); });
    var quem = gestor() ? '<div class="rp-topo"><label class="seletor">Calls de <select id="rp-closer">' + D.closers.map(function (c) { return '<option value="' + c.opcao_id + '"' + (c.opcao_id === ST.closer ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('') + '</select></label></div>' : '';
    if (!calls.length) return '<div class="rp-painel destaque">' + quem + '<p style="margin:0">Nenhuma call avaliada nos últimos 14 dias. Escolha outro tipo de treino.</p></div>';
    var doTreino = function (id) { return meus().filter(function (t) { return Number(t.analise_id) === Number(id); })[0]; };
    var cards = sug.map(function (c) {
      var t = doTreino(c.analise_id), feito = t && t.status === 'fim', o = (c.categorias || []).map(function (k) { return CAT[k] || k; }).filter(function (k, i, l) { return l.indexOf(k) === i; });
      return '<button type="button" class="rp-card' + (feito ? ' feito' : '') + '" data-rp="call" data-v="' + c.analise_id + '"' + trava() + '>' +
        '<span><small>Baseado em</small><b>' + esc(c.lead) + '</b> · nota ' + num(c.nota, 1) + ' · ' + ddmm(c.dia) + '</span>' +
        '<span><small>Lead parecido com</small>' + esc(c.perfil) + '</span>' +
        '<span><small>' + (o.length > 1 ? 'Uma destas objeções' : 'Objeção') + '</small>' + (o.length ? esc(o.join(', ')) : 'sorteada') + '</span>' +
        '<span class="rp-acao">' + (feito ? '✓ Feito · treinar de novo' : t ? 'Em andamento · continuar ›' : 'Começar treino ›') + '</span></button>';
    }).join('');
    var outras = calls.filter(function (c) { return !c.sugerida; });
    return '<div class="rp-painel destaque">' + quem + '<p>Calls de pior nota nos últimos 7 dias, sempre com a call inteira.' + (sug.some(function (c) { return !c.recente; }) ? ' Como houve poucas, completamos com as de até 14 dias.' : '') + '</p>' +
      '<h3 class="rp-passo">Dificuldade</h3><div class="rp-dif">' + chips('dif', D.op.dificuldades, ST.dif, true) + '</div><div class="rp-cards">' + cards + '</div>' +
      (outras.length ? '<h3 class="rp-passo">Ou escolha outra call</h3><div class="rp-outra"><select id="rp-outra" aria-label="Outra call"><option value="">Selecione uma call</option>' + outras.map(function (c) { return '<option value="' + c.analise_id + '"' + (ST.outra === String(c.analise_id) ? ' selected' : '') + '>' + ddmm(c.dia) + ' · ' + esc(c.lead) + ' · nota ' + num(c.nota, 1) + '</option>'; }).join('') + '</select><button type="button" class="btn-principal rp-btn" data-rp="call-outra"' + (ST.outra && !ST.ocupado ? '' : ' disabled') + '>Treinar esta call</button></div>' : '') + avisoErro() + '</div>';
  }
  function avisoErro() { return ST.erro ? '<p class="rp-erro" role="alert">' + esc(ST.erro) + '</p>' : ''; }
  function vEscolho() {
    var f = ST.form, cont = {}; meus().forEach(function (t) { cont[t.parte] = (cont[t.parte] || 0) + 1; });
    var parte = function (p, rot, cls) { var n = cont[p.nome] || 0; return '<button type="button" class="rp-parte' + cls + (f.parte === p.codigo ? ' on' : '') + '" data-rp="parte" data-v="' + p.codigo + '" aria-pressed="' + (f.parte === p.codigo) + '"><b>' + esc(rot) + '</b><span>' + (n ? n + ' treino' + (n > 1 ? 's' : '') : 'ainda não treinada') + '</span></button>'; };
    var ps = D.op.partes;
    return '<div class="rp-painel"><h3 class="rp-passo">1. Call inteira ou um trecho</h3>' + parte(ps[0], ps[0].nome, ' cheia') + '<div class="rp-partes">' + ps.slice(1).map(function (p, i) { return parte(p, (i + 1) + '. ' + p.nome, ''); }).join('') + '</div>' +
      '<h3 class="rp-passo">2. Perfil do lead</h3>' + chips('f-perfil', D.op.perfis, f.perfil, false, function (c) { return naoCombina(c, f.objecao); }) +
      '<h3 class="rp-passo">3. Nível de consciência</h3>' + chips('f-consciencia', D.op.consciencias, f.consciencia) +
      '<h3 class="rp-passo">4. Dificuldade</h3>' + chips('f-dificuldade', D.op.dificuldades, f.dificuldade) +
      '<h3 class="rp-passo">5. Objeção</h3>' + chips('f-objecao', D.op.objecoes, f.objecao, false, function (c) { return naoCombina(f.perfil, c); }) + avisoErro() +
      '<div class="rp-fim-form"><button type="button" class="btn-principal rp-btn" data-rp="iniciar"' + trava() + '>Iniciar treino</button></div></div>';
  }
  function vTreinar() {
    var acabou = D.op.usados >= D.op.limite, aberto = meus().filter(function (t) { return t.status !== 'fim'; })[0], h = '';
    if (aberto) h += '<div class="c-banner"><div><b>Você tem um treino em andamento com ' + esc(aberto.lead) + '</b> (' + esc(aberto.parte) + '). <a href="#" class="lk" data-rp="abrir" data-v="' + aberto.id + '">Continuar</a></div></div>';
    h += '<p class="rp-uso">Hoje: <b>' + D.op.usados + (D.op.limite >= SEM_TRAVA ? '' : ' de ' + D.op.limite) + '</b> treino' + (D.op.limite >= SEM_TRAVA && D.op.usados === 1 ? '' : 's') + (acabou ? '. Você já fez os treinos de hoje, amanhã tem mais.' : '') + '</p>';
    h += '<div class="rp-tipos" role="group" aria-label="Tipo de treino">' + [['calls', gestor() ? 'Pelas calls do closer' : MODOS.calls, 'Call inteira, a partir de uma call real'], ['escolho', MODOS.escolho, 'Call inteira ou só um trecho'], ['aleatorio', MODOS.aleatorio, 'Call inteira, tudo às cegas']].map(function (o) {
      return '<button type="button" class="rp-tipo' + (ST.tipo === o[0] ? ' on' : '') + '" data-rp="tipo" data-v="' + o[0] + '" aria-pressed="' + (ST.tipo === o[0]) + '"><b>' + o[1] + '</b><span>' + o[2] + '</span></button>';
    }).join('') + '</div>';
    if (ST.ocupado) return h + '<div class="rp-painel"><p style="margin:0">Montando o lead... leva alguns segundos.</p></div>';
    if (ST.tipo === 'calls') return h + vCalls();
    if (ST.tipo === 'escolho') return h + vEscolho();
    return h + '<div class="rp-painel"><p>É sempre a call inteira, do cumprimento ao fim. O lead, a objeção e a dificuldade são sorteados e você descobre na conversa.</p><button type="button" class="btn-principal rp-btn" data-rp="iniciar">Iniciar treino aleatório</button>' + avisoErro() + '</div>';
  }
  function vTime() {
    var ls = noTime(), dos = ls.filter(function (t) { return t.closer_opcao !== null; }), g = D.gasto, cont = {}, h = '';
    dos.forEach(function (t) { cont[t.parte] = (cont[t.parte] || 0) + 1; });
    var top = Object.keys(cont).sort(function (a, b) { return cont[b] - cont[a]; })[0], fim = dos.filter(function (t) { return t.status === 'fim'; }).length, at = {}; dos.forEach(function (t) { at[t.closer_opcao] = 1; });
    h += '<div class="rp-topo"><label class="seletor">Closer <select id="rp-filtro"><option value="todos">Time todo</option>' + D.closers.map(function (c) { return '<option value="' + c.opcao_id + '"' + (ST.filtro === String(c.opcao_id) ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join('') + '</select></label></div>';
    h += '<div class="kpis">' + kpi('Treinos do time', dos.length, fim + ' encerrado' + (fim === 1 ? '' : 's')) +
      (ST.filtro === 'todos' ? kpi('Closers que treinaram', Object.keys(at).length + ' <small>de ' + D.closers.length + '</small>') : kpi('Partes treinadas', Object.keys(cont).length + ' <small>de ' + D.op.partes.length + '</small>')) +
      kpi('Mais treinada', menor(top ? esc(top) : '-'), top ? cont[top] + ' vez' + (cont[top] > 1 ? 'es' : '') : '') +
      kpi('Gasto com IA no mês', 'US$ ' + num(g && g.usd, 2), g && g.respostas ? 'inclui testes · resposta em ' + num(g.segundos, 1) + ' s' : 'inclui testes') + '</div>';
    if (ST.filtro === 'todos') h += secao('Quem está treinando', '<div class="tabela-rolagem"><table class="tabela lista"><thead><tr><th>Closer</th><th class="n">Treinos</th><th class="n">Call inteira</th><th class="n">Último</th></tr></thead><tbody>' + D.closers.map(function (c) {
      var x = D.treinos.filter(function (t) { return t.closer_opcao === c.opcao_id; });
      return '<tr><td>' + esc(c.nome) + '</td><td class="n">' + (x.length || '<span class="c-badge s-ruim">0</span>') + '</td><td class="n">' + x.filter(function (t) { return t.parte === D.op.partes[0].nome; }).length + '</td><td class="n">' + (x[0] ? dia(x[0].criado_em).slice(0, 5) : 'nunca') + '</td></tr>';
    }).join('') + '</tbody></table></div>');
    return h;
  }
  function tabela() {
    var time = !treinando(), q = sem(ST.busca).split(/\s+/).filter(Boolean);
    var ls = (time ? noTime() : meus()).filter(function (t) { var alvo = sem([dia(t.criado_em), hora(t.criado_em), t.parte, t.lead, MODOS[t.modo], t.dificuldade || '', situacao(t), t.autor].join(' ')); return q.every(function (w) { return alvo.indexOf(w) >= 0; }); });
    if (!ls.length) return '<p class="painel-msg vazio">' + (q.length ? 'Nenhum treino encontrado.' : 'Nenhum treino ainda.') + '</p>';
    return '<div class="tabela-rolagem"><table class="tabela lista"><thead><tr><th>Data</th>' + (time ? '<th>Quem treinou</th>' : '') + '<th>Parte</th><th>Lead</th><th>Tipo de treino</th><th>Situação</th><th></th></tr></thead><tbody>' + ls.map(function (t) {
      var meu = t.email === D.email && t.status !== 'fim';
      return '<tr class="call-linha"><td>' + dia(t.criado_em) + '<span class="dia-sem">' + hora(t.criado_em) + '</span></td>' + (time ? '<td>' + esc(t.autor) + (t.closer_opcao === null ? '<div class="fraco">teste do gestor</div>' : '') + '</td>' : '') + '<td>' + esc(t.parte) + '</td><td>' + esc(t.lead) + '</td><td>' + MODOS[t.modo] + (t.dificuldade ? '<div class="fraco">' + esc(t.dificuldade) + '</div>' : '') + '</td><td>' + (t.status === 'fim' ? 'Encerrado' : '<span class="tag tag-abaixo">' + situacao(t) + '</span>') + '</td><td class="n"><button type="button" class="btn-secundario p-auto" data-rp="abrir" data-v="' + t.id + '">' + (meu ? 'Continuar' : 'Abrir') + '</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function vLista() {
    var h = '';
    if (gestor()) h += '<div class="per-botoes rp-abas" role="group">' + [['time', 'Treinos do time'], ['treinar', 'Treinar (teste)']].map(function (o) { return '<button type="button" class="per-btn' + (ST.aba === o[0] ? ' ativo' : '') + '" data-rp="aba" data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>';
    h += treinando() ? vTreinar() : vTime();
    return h + secao(treinando() ? 'Meus treinos' : 'Treinos', '<input type="search" id="rp-busca" class="campo-busca rp-busca" placeholder="Buscar por ' + (treinando() ? '' : 'pessoa, ') + 'lead, treino, situação ou data" aria-label="Buscar treinos" value="' + esc(ST.busca) + '"><div id="rp-tabela">' + tabela() + '</div>');
  }
  function vChat() {
    var t = atual(); if (!t) { ST.view = 'lista'; return vLista(); }
    var meu = t.email === D.email, pode = meu && t.status !== 'fim' && ST.msgs, pausa = ST.pausa[t.id], nome = t.autor.split(' ')[0];
    var h = '<div class="painel-cabeca"><button type="button" class="btn-secundario p-auto" data-rp="voltar">← Voltar para a lista</button><div class="p-botoes">' +
      (pode && t.status === 'aberto' ? '<button type="button" class="btn-secundario p-auto" data-rp="pausa"' + trava() + '>' + (pausa ? 'Continuar' : 'Pausar') + '</button><button type="button" class="btn-principal rp-btn" data-rp="pedirfim"' + trava() + '>Encerrar treino</button>' : t.status === 'fim' && ST.msgs ? '<button type="button" class="btn-secundario p-auto" data-rp="baixar">Baixar transcrição</button>' : '') + '</div></div>';
    var custo = ST.custo && ST.custo.length ? ST.custo.reduce(function (s, x) { return s + Number(x.custo_usd || 0); }, 0) : null;
    h += '<div class="kpis">' + kpi('Parte', menor(esc(t.parte)), esc(t.autor)) + kpi('Lead', menor(esc(t.lead)), 'fictício') + kpi('Tipo de treino', menor(MODOS[t.modo]), t.dificuldade ? 'dificuldade ' + esc(t.dificuldade.toLowerCase()) : '') + kpi('Data', dia(t.criado_em).slice(0, 5), 'às ' + hora(t.criado_em) + (custo !== null ? ' · US$ ' + num(custo, 2) + ' até abrir' : '')) + '</div>';
    h += '<div class="rp-chat"><div class="rp-msgs" id="rp-msgs" aria-live="polite">';
    if (!ST.msgs) h += '<div class="rp-marco">Abrindo a conversa...</div>';
    else {
      var comecou = false;
      ST.msgs.forEach(function (m) {
        if (m.quem === 'sistema') { h += (/^Treino encerrado/.test(m.texto) ? '<div class="rp-marco">Fim da call</div>' : '') + '<div class="rp-sistema">' + rico(m.texto) + '</div>'; return; }
        if (!comecou) { comecou = true; h += '<div class="rp-marco">Início da call · ' + esc(t.lead) + ' entrou</div>'; }
        h += '<div class="rp-msg ' + (m.quem === 'closer' ? 'eu' : 'lead') + '"><small>' + esc(m.quem === 'closer' ? nome : t.lead) + '</small>' + (m.quem === 'closer' ? esc(m.texto) : rico(m.texto)) + '</div>';
      });
      if (ST.pendente) h += '<div class="rp-msg eu"><small>' + esc(nome) + '</small>' + esc(ST.pendente) + '</div>';
      if (ST.ocupado && t.status === 'aberto') h += '<div class="rp-msg lead digitando">' + esc(t.lead) + ' está digitando...</div>';
    }
    h += '</div>' + avisoErro();
    if (pode) h += pausa && t.status === 'aberto' ? '<div class="rp-pausa">Treino pausado. O lead espera você voltar.<button type="button" class="btn-secundario p-auto" data-rp="pausa">Continuar</button></div>'
      : '<div class="rp-entrada"><textarea id="rp-txt" maxlength="4000" placeholder="' + (t.status === 'reflexao' ? 'Escreva o que achou do seu treino.' : 'Escreva sua fala. Enter envia, Shift+Enter quebra a linha.') + '" aria-label="Sua fala"' + trava() + '>' + esc(ST.rascunho) + '</textarea>' + (t.status === 'reflexao' ? '<button type="button" class="btn-secundario p-auto" data-rp="pular"' + trava() + '>Pular</button>' : '') + '<button type="button" class="btn-principal rp-btn" data-rp="enviar"' + trava() + '>Enviar</button></div>';
    return h + '</div>';
  }
  function desenhar() {
    if (!naTela()) return;
    C.painel.innerHTML = '<div class="pp">' + (ST.view === 'chat' ? vChat() : vLista()) + '</div>';
    var m = el('rp-msgs'); if (m) m.scrollTop = m.scrollHeight;
    var t = el('rp-txt'); if (t && !t.disabled) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }

  // ---------- ações ----------
  function iniciar(corpo) {
    if (ST.ocupado) return;
    ST.ocupado = true; ST.erro = ''; desenhar();
    corpo.acao = 'iniciar';
    chamar(corpo).then(function (r) {
      return lerTreinos().then(function (l) { D.treinos = l || D.treinos; D.op.usados++; ST.ocupado = false; ST.outra = ''; if (naTela()) return abrirTreino(r.treino.id); });
    }).catch(function (e) { ST.ocupado = false; ST.erro = e.message; desenhar(); });
  }
  function treinarCall(id) {
    var t = meus().filter(function (x) { return Number(x.analise_id) === Number(id); })[0];
    if (t && t.status !== 'fim') { abrirTreino(t.id); return; }
    iniciar({ modo: 'calls', analise_id: Number(id), dificuldade: ST.dif, closer: gestor() ? ST.closer : undefined });
  }
  function agir(corpo, texto) {
    var t = atual(); if (!t || ST.ocupado) return;
    ST.ocupado = true; ST.erro = ''; ST.pendente = texto || ''; ST.rascunho = ''; desenhar();
    corpo.treino = t.id;
    chamar(corpo).then(function (r) {
      if (r.status) t.status = r.status;
      if (ST.id === t.id && ST.msgs) {
        var novas = r.mensagens || [];
        if (texto && !(novas[0] && novas[0].quem === 'closer')) ST.msgs.push({ quem: 'closer', texto: texto });
        ST.msgs = ST.msgs.concat(novas);
      }
      ST.ocupado = false; ST.pendente = ''; desenhar();
    }).catch(function (e) { ST.ocupado = false; ST.pendente = ''; if (ST.id === t.id) { ST.rascunho = texto || ''; ST.erro = e.message; } desenhar(); });
  }
  function enviar() {
    var x = el('rp-txt'), t = atual(); if (!x || !t) return;
    var v = x.value.trim(); if (!v) return;
    if (t.status === 'aberto' && /^encerrar[.!]?$/i.test(v)) { x.value = ''; ST.rascunho = ''; pedirFim(); return; }
    if (t.status === 'aberto' && /^pausa[.!]?$/i.test(v)) { ST.rascunho = ''; ST.pausa[t.id] = true; desenhar(); return; }
    agir({ acao: 'falar', texto: v }, v);
  }
  function modal(h) { fechar(); var d = document.createElement('div'); d.id = 'rp-modal'; d.className = 'rp-fundo'; d.innerHTML = '<div class="rp-caixa" role="dialog" aria-modal="true">' + h + '</div>'; document.body.appendChild(d); d.addEventListener('click', clique); }
  function fechar() { var d = el('rp-modal'); if (d) d.remove(); }
  function pedirFim() { modal('<h2>Encerrar o treino?</h2><p>A call acaba e não dá para voltar. Depois você responde duas perguntas sobre o treino.</p><div><button type="button" class="btn-secundario" style="width:auto" data-rp="cancelar">Voltar ao treino</button><button type="button" class="btn-principal rp-btn" data-rp="encerrar">Encerrar</button></div>'); }
  function baixar() {
    var t = atual(), l = ['ROLEPLAY - LEAD FICTÍCIO', 'Closer: ' + t.autor, 'Lead: ' + t.lead, 'Data: ' + dia(t.criado_em) + ' ' + hora(t.criado_em), 'Treino: ' + t.parte, 'Tipo: ' + MODOS[t.modo]];
    if (t.dificuldade) l.push('Dificuldade: ' + t.dificuldade);
    l.push(''); ST.msgs.forEach(function (m) { l.push((m.quem === 'closer' ? t.autor + ': ' : m.quem === 'lead' ? t.lead + ': ' : '\n') + m.texto.replace(/\*\*/g, '') + (m.quem === 'sistema' ? '\n' : '')); });
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([l.join('\n')], { type: 'text/plain;charset=utf-8' }));
    a.download = 'Roleplay - ' + t.autor + ' - ' + dia(t.criado_em).split('/').reverse().join('-') + '.txt'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function clique(ev) {
    var b = ev.target.closest('[data-rp]'); if (!b || b.disabled) return;
    ev.preventDefault();
    var a = b.dataset.rp, v = b.dataset.v, f = ST.form;
    if (a === 'aba') { ST.aba = v; ST.busca = ''; ST.erro = ''; }
    else if (a === 'tipo') { ST.tipo = v; ST.erro = ''; }
    else if (a === 'dif') ST.dif = Number(v);
    else if (a === 'parte') f.parte = Number(v);
    else if (a.indexOf('f-') === 0) f[a.slice(2)] = v === '' ? null : Number(v);
    else if (a === 'call') { treinarCall(v); return; }
    else if (a === 'call-outra') { if (ST.outra) treinarCall(ST.outra); return; }
    else if (a === 'iniciar') { iniciar(ST.tipo === 'aleatorio' ? { modo: 'aleatorio' } : { modo: 'escolho', parte: f.parte, perfil: f.perfil, consciencia: f.consciencia, dificuldade: f.dificuldade, objecao: f.objecao }); return; }
    else if (a === 'abrir') { abrirTreino(v); return; }
    else if (a === 'voltar') { ST.view = 'lista'; ST.id = null; ST.erro = ''; if (gestor()) C.sb.rpc('roleplay_gasto').then(function (r) { if (!r.error && D) { D.gasto = (r.data || [])[0]; desenhar(); } }); }
    else if (a === 'enviar') { enviar(); return; }
    else if (a === 'pausa') { ST.pausa[ST.id] = !ST.pausa[ST.id]; var x = el('rp-txt'); if (x) ST.rascunho = x.value; }
    else if (a === 'pedirfim') { pedirFim(); return; }
    else if (a === 'cancelar') { fechar(); return; }
    else if (a === 'encerrar') { fechar(); agir({ acao: 'encerrar' }); return; }
    else if (a === 'pular') { agir({ acao: 'pular' }); return; }
    else if (a === 'baixar') { baixar(); return; }
    desenhar();
  }
  function mudou(ev) {
    var id = ev.target.id, v = ev.target.value;
    if (id === 'rp-filtro') { ST.filtro = v; desenhar(); }
    else if (id === 'rp-outra') { ST.outra = v; desenhar(); }
    else if (id === 'rp-closer') { ST.closer = Number(v); ST.outra = ''; lerCalls().then(function (c) { D.calls = c || []; desenhar(); }, function (e) { ST.erro = e.message; desenhar(); }); }
  }
  function digitou(ev) {
    if (ev.target.id === 'rp-busca') { ST.busca = ev.target.value; el('rp-tabela').innerHTML = tabela(); }
    else if (ev.target.id === 'rp-txt') ST.rascunho = ev.target.value;
  }
  function tecla(ev) { if (ev.target.id === 'rp-txt' && ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); enviar(); } }

  window.CIC_ROLEPLAY = {
    telas: function (T) { Object.keys(TELA).forEach(function (k) { if (!T[k]) T[k] = TELA[k]; }); },
    tem: function (k) { return !!TELA[k]; },
    limpar: function () { D = null; ST = novo(); fechar(); },
    abrir: function (k, ctx) {
      C = ctx; fechar();
      if (!C.painel.dataset.rp) { C.painel.dataset.rp = '1'; C.painel.addEventListener('click', clique); C.painel.addEventListener('change', mudou); C.painel.addEventListener('input', digitou); C.painel.addEventListener('keydown', tecla); }
      if (D && (ST.ocupado || ST.view === 'chat')) { desenhar(); return; }
      C.painel.innerHTML = '<p class="painel-msg">Carregando...</p>';
      carregar().then(desenhar, function (e) { if (naTela()) C.painel.innerHTML = '<p class="painel-msg painel-erro">Erro ao carregar: ' + esc((e && e.message) || e) + '</p>'; });
    }
  };
})();

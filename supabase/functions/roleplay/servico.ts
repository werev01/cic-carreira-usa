// Roleplay com IA: o que cada ação da tela faz. Banco e Claude entram por parâmetro, para dar para testar.
import { ErroPedido, custo, lerResposta, primeiraMensagem, sortear } from './nucleo.ts';
import type { Opcao, Pedido, Uso } from './nucleo.ts';

export type Pessoa = { email: string; nome: string; papel: string; closer_opcao: number | null };
export type Banco = {
  tabela(nome: string, filtro?: Record<string, unknown>, ordem?: string): Promise<any[]>;
  rpc(nome: string, args: Record<string, unknown>): Promise<any>;
};
export type RespostaIA = { status: number; corpo: any };
export type Claude = (corpo: unknown) => Promise<RespostaIA>;
export class Falha extends Error { status: number; codigo: string; constructor(status: number, codigo: string, msg: string) { super(msg); this.status = status; this.codigo = codigo; } }

const inteiro = (v: unknown, nome: string): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v); if (!Number.isInteger(n) || n < 0) throw new Falha(400, 'pedido', 'Valor inválido: ' + nome); return n;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function atender(p: any, eu: Pessoa, db: Banco, claude: Claude): Promise<unknown> {
  const cfg: Record<string, any> = Object.fromEntries((await db.tabela('roleplay_config')).map((c) => [c.chave, c.valor]));
  const gestor = eu.papel === 'gestor';
  if (!gestor && !(eu.papel === 'closer' && cfg.liberado_closers === true)) throw new Falha(403, 'sem_acesso', 'O Roleplay ainda não está liberado para você.');
  const limite = Number(gestor ? cfg.limite_dia_gestor : cfg.limite_dia);

  async function perguntar(treino: any, mensagens: { role: string; content: unknown }[], sistema: string) {
    const t0 = Date.now(); let r: RespostaIA;
    try {
      r = await claude({
        model: treino.modelo, max_tokens: Number(cfg.max_tokens), output_config: { effort: treino.esforco },
        cache_control: { type: 'ephemeral' }, system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }], messages: mensagens,
      });
    } catch (e) { r = { status: 0, corpo: { error: { type: (e as Falha).codigo ?? (e as Error).name } } }; }
    const u: Uso = r.corpo?.usage ?? {}, parada = r.corpo?.stop_reason ?? null;
    const blocos = Array.isArray(r.corpo?.content) ? r.corpo.content : [];
    const texto = blocos.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    const ok = r.status === 200 && parada === 'end_turn' && texto !== '';
    const chamada = {
      modelo: treino.modelo, ok, motivo: ok ? null : r.status === 200 ? 'parada: ' + parada : 'http ' + r.status + ' ' + (r.corpo?.error?.type ?? ''),
      entrada: u.input_tokens ?? 0, saida: u.output_tokens ?? 0, cache_escrita: u.cache_creation_input_tokens ?? 0, cache_leitura: u.cache_read_input_tokens ?? 0,
      custo_usd: custo(u, cfg.precos?.[treino.modelo]), duracao_ms: Date.now() - t0,
    };
    return { ok, texto, blocos, chamada };
  }
  const gravar = (id: string, x: { historico?: unknown[]; mensagens?: unknown[]; status?: string | null; chamada?: unknown; autoavaliacao?: string | null; falas?: number }) =>
    db.rpc('roleplay_gravar', { p_id: id, p_historico: x.historico ?? [], p_mensagens: x.mensagens ?? [], p_status: x.status ?? null, p_chamada: x.chamada ?? null, p_autoavaliacao: x.autoavaliacao ?? null, p_falas: x.falas ?? 0 });
  const erroIA = () => new Falha(502, 'ia', 'O lead não respondeu agora. Sua fala não foi perdida: tente enviar de novo.');

  if (p.acao === 'opcoes') {
    const ops: Opcao[] = await db.tabela('roleplay_opcoes', { ativo: true }, 'ordem');
    const lista = (v: string) => { const vistos = new Set<string>(); return ops.filter((o) => o.variavel === v).map((o) => ({ codigo: o.grupo ?? Number(o.codigo), nome: o.opcao })).filter((o) => !vistos.has(String(o.codigo)) && vistos.add(String(o.codigo))); };
    return {
      partes: lista('parte_da_call'), perfis: lista('perfil').filter((o) => !cfg.regras.perfil_so_sorteio.includes(o.codigo)), consciencias: lista('consciencia'),
      dificuldades: lista('dificuldade'), objecoes: lista('objecao').filter((o) => o.codigo !== cfg.regras.objecao_nenhuma), objecao_perfis: cfg.regras.objecao_perfis,
      limite, usados: await db.rpc('roleplay_usados_hoje', { p_email: eu.email }),
    };
  }

  if (p.acao === 'iniciar') {
    if (!['aleatorio', 'escolho', 'calls'].includes(p.modo)) throw new Falha(400, 'pedido', 'Tipo de treino inválido.');
    const pedido: Pedido = {}; let analise: number | null = null;
    if (p.modo === 'escolho') {
      pedido.parte = inteiro(p.parte, 'parte'); pedido.perfil = inteiro(p.perfil, 'perfil'); pedido.consciencia = inteiro(p.consciencia, 'consciência');
      pedido.dificuldade = inteiro(p.dificuldade, 'dificuldade'); pedido.objecao = inteiro(p.objecao, 'objeção');
      if (pedido.perfil !== null && cfg.regras.perfil_so_sorteio.includes(pedido.perfil)) throw new Falha(400, 'pedido', 'Esse perfil só sai por sorteio.');
    } else if (p.modo === 'calls') {
      analise = inteiro(p.analise_id, 'call');
      const calls = await db.rpc('roleplay_calls_core', { p_closer: gestor ? inteiro(p.closer, 'closer') : eu.closer_opcao });
      const c = (calls ?? []).find((x: any) => Number(x.analise_id) === analise);
      if (!c) throw new Falha(404, 'call', 'Essa call não está disponível para treino.');
      pedido.perfil = c.perfil; pedido.consciencia = c.consciencia; pedido.dificuldade = inteiro(p.dificuldade, 'dificuldade') ?? 2;
      pedido.objecoes_codigos = (c.categorias ?? []).flatMap((k: string) => cfg.traducao.objecao[k] ?? []);
    }
    const agente = (await db.tabela('roleplay_agentes', { ativo: true }))[0];
    if (!agente) throw new Falha(503, 'config', 'Nenhum agente ativo.');
    const ops: Opcao[] = await db.tabela('roleplay_opcoes', { ativo: true }, 'ordem');
    const ultimo = await db.rpc('roleplay_ultimo', { p_email: eu.email });
    const s = sortear(ops, cfg.regras, pedido, ultimo);
    const mensagem = primeiraMensagem(eu.nome.split(' ')[0], s);
    const treino = {
      email: eu.email, autor: eu.nome, closer_opcao: eu.papel === 'closer' ? eu.closer_opcao : null, modo: p.modo, parte_codigo: Number(s.parte_da_call.codigo), parte: s.parte_da_call.opcao,
      lead: s.nome_do_lead.opcao, dificuldade: pedido.dificuldade != null ? s.dificuldade.opcao : null, analise_id: analise, agente_versao: agente.versao, modelo: agente.modelo, esforco: agente.esforco,
    };
    const codigos = { ...Object.fromEntries(Object.entries(s).map(([k, o]) => [k, o.codigo])), perfil_num: s.perfil.grupo, objecao_num: s.objecao.grupo };
    const novo = await db.rpc('roleplay_criar', { p_treino: treino, p_codigos: codigos, p_mensagem: mensagem, p_limite: limite });
    if (!novo) throw new Falha(429, 'limite', 'Você já fez os ' + limite + ' treinos de hoje. Amanhã tem mais.');
    const r = await perguntar(treino, [{ role: 'user', content: mensagem }], agente.texto);
    const l = lerResposta(r.texto, treino.lead);
    if (!r.ok || !l.fala || l.acabou) {
      await gravar(novo, { status: 'erro', chamada: r.ok ? { ...r.chamada, ok: false, motivo: 'abertura fora do formato' } : r.chamada });
      throw new Falha(502, 'ia', 'Não consegui montar o lead agora. Tente começar de novo: esse treino não contou no seu limite.');
    }
    const msgs = [...(treino.parte_codigo !== 1 && l.sabe ? [{ quem: 'sistema', texto: l.sabe }] : []), { quem: 'lead', texto: l.fala }];
    await gravar(novo, { historico: [{ papel: 'assistant', conteudo: r.blocos }], mensagens: msgs, status: 'aberto', chamada: r.chamada });
    return { treino: { id: novo, lead: treino.lead, parte: treino.parte, modo: treino.modo, dificuldade: treino.dificuldade, status: 'aberto' }, mensagens: msgs };
  }

  if (!['falar', 'encerrar', 'pular'].includes(p.acao)) throw new Falha(400, 'pedido', 'Ação desconhecida.');
  if (typeof p.treino !== 'string' || !UUID.test(p.treino)) throw new Falha(400, 'pedido', 'Treino inválido.');
  const texto = String(p.texto ?? '').trim();
  if (p.acao === 'falar' && !texto) throw new Falha(400, 'pedido', 'Escreva sua fala.');
  if (texto.length > Number(cfg.max_caracteres)) throw new Falha(400, 'longo', 'Sua fala ficou longa demais. Divida em partes.');
  if (p.acao === 'falar' && /^(pausa|continuar)$/i.test(texto)) return { mensagens: [], status: null };

  const t = (await db.rpc('roleplay_travar', { p_id: p.treino, p_email: eu.email }))?.[0];
  if (!t) throw new Falha(409, 'indisponivel', 'Esse treino já terminou, não é seu ou ainda está esperando o lead responder.');
  let gravou = false;
  try {
    const closer = String(eu.nome).split(' ')[0];
    const despedida = String(cfg.texto_fim).replace('{closer}', closer);
    let saida: { mensagens: unknown[]; status: string };
    if (t.status === 'reflexao') {
      const pulou = p.acao === 'pular' || /^encerrar$/i.test(texto);
      if (!pulou && !texto) throw new Falha(400, 'pedido', 'Escreva sua resposta ou pule.');
      const msgs = [...(pulou ? [] : [{ quem: 'closer', texto }]), { quem: 'sistema', texto: cfg.texto_anotado }];
      await gravar(t.id, { mensagens: msgs, status: 'fim', autoavaliacao: pulou ? null : texto }); gravou = true;
      saida = { mensagens: msgs, status: 'fim' };
    } else if (p.acao === 'encerrar' || /^encerrar[.!]?$/i.test(texto)) {
      const msgs = [{ quem: 'sistema', texto: despedida }];
      await gravar(t.id, { mensagens: msgs, status: 'reflexao' }); gravou = true;
      saida = { mensagens: msgs, status: 'reflexao' };
    } else if (p.acao === 'pular') throw new Falha(400, 'pedido', 'Encerre o treino antes.');
    else {
      if (t.falas >= Number(cfg.max_falas)) throw new Falha(400, 'max_falas', 'Essa call ficou longa demais. Encerre o treino e comece outro.');
      const agente = (await db.tabela('roleplay_agentes', { versao: t.agente_versao }))[0];
      const hist = await db.tabela('roleplay_historico', { treino_id: t.id }, 'ordem');
      const r = await perguntar(t, [...hist.map((h) => ({ role: h.papel, content: h.conteudo })), { role: 'user', content: texto }], agente.texto);
      const l = lerResposta(r.texto, t.lead);
      if (!r.ok || (!l.fala && !l.acabou)) { await gravar(t.id, { chamada: r.chamada }); gravou = true; throw erroIA(); }
      const respostas = [...(l.fala ? [{ quem: 'lead', texto: l.fala }] : []), ...(l.acabou ? [{ quem: 'sistema', texto: despedida }] : [])];
      const status = l.acabou ? 'reflexao' : 'aberto';
      await gravar(t.id, { historico: [{ papel: 'user', conteudo: texto }, { papel: 'assistant', conteudo: r.blocos }], mensagens: [{ quem: 'closer', texto }, ...respostas], status, chamada: r.chamada, falas: 1 }); gravou = true;
      saida = { mensagens: respostas, status };
    }
    return saida;
  } finally { if (!gravou) await gravar(t.id, {}); }
}
export { ErroPedido };

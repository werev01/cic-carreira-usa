// Roleplay com IA: regras puras (sorteio, leitura da resposta, custo). Sem rede e sem banco.
export type Opcao = { variavel: string; codigo: string; opcao: string; texto: string; grupo: number | null; perfis: number[] | null; peso_inteira: number; peso_parte: number };
export type Regras = {
  perfil_so_sorteio: number[]; perfil_sem_objecao: number[]; perfil_sem_objecao_partes: number[]; objecao_nenhuma: number;
  objecao_perfis: Record<string, number[]>; consciencia_bloqueada: Record<string, number[]>; imprevisto_bloqueado: Record<string, number[]>;
};
export type Pedido = { parte?: number | null; perfil?: number | null; consciencia?: number | null; dificuldade?: number | null; objecao?: number | null; objecoes_codigos?: string[] };
export type Ultimo = { perfil?: number; objecao?: number } | null;
export class ErroPedido extends Error {}

const acaso = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
export function escolher<T>(l: T[], peso: (x: T) => number = () => 1, r: () => number = acaso): T {
  const total = l.reduce((s, x) => s + peso(x), 0);
  if (!l.length || total <= 0) throw new ErroPedido('Essa combinação não tem opções. Troque uma das escolhas.');
  let n = r() * total;
  for (const x of l) { n -= peso(x); if (n < 0) return x; }
  return l[l.length - 1];
}
const unicos = (l: (number | null)[]) => [...new Set(l.filter((x): x is number => x !== null))];
const semRepetir = (l: number[], ult?: number) => { const x = l.filter((n) => n !== ult); return x.length ? x : l; };

export function sortear(ops: Opcao[], g: Regras, p: Pedido, ult: Ultimo, r: () => number = acaso): Record<string, Opcao> {
  const de = (v: string) => ops.filter((o) => o.variavel === v);
  const cod = (v: string, n: number) => { const o = de(v).find((x) => x.codigo === String(n)); if (!o) throw new ErroPedido('Escolha inválida: ' + v); return o; };
  const parte = cod('parte_da_call', p.parte ?? 1), nParte = Number(parte.codigo);
  const objOk = (obj: number, perfil: number) => !g.objecao_perfis[obj] || g.objecao_perfis[obj].includes(perfil);
  const conscOk = (codigo: string, c: number) => !(g.consciencia_bloqueada[codigo] ?? []).includes(c);
  if (p.objecao != null && (p.objecao === g.objecao_nenhuma || !de('objecao').some((o) => o.grupo === p.objecao))) throw new ErroPedido('Escolha inválida: objeção');

  let perfis = unicos(de('perfil').map((o) => o.grupo));
  perfis = perfis.filter((n) => !g.perfil_sem_objecao.includes(n) || (g.perfil_sem_objecao_partes.includes(nParte) && p.objecao == null));
  if (p.objecao != null) perfis = perfis.filter((n) => objOk(p.objecao!, n));
  let perfil: number;
  if (p.perfil != null) { if (!perfis.includes(p.perfil)) throw new ErroPedido('Esse perfil não combina com as outras escolhas.'); perfil = p.perfil; }
  else perfil = escolher(semRepetir(perfis, ult?.perfil), undefined, r);

  let objs = de('objecao');
  if (g.perfil_sem_objecao.includes(perfil)) objs = objs.filter((o) => o.grupo === g.objecao_nenhuma);
  else {
    objs = objs.filter((o) => o.grupo !== g.objecao_nenhuma && objOk(o.grupo!, perfil));
    if (p.consciencia != null) objs = objs.filter((o) => conscOk(o.codigo, p.consciencia!));
    if (p.objecao != null) objs = objs.filter((o) => o.grupo === p.objecao);
    else {
      const daCall = objs.filter((o) => (p.objecoes_codigos ?? []).includes(o.codigo));
      if (daCall.length) objs = daCall;
      const num = escolher(semRepetir(unicos(objs.map((o) => o.grupo)), ult?.objecao), undefined, r);
      objs = objs.filter((o) => o.grupo === num);
    }
  }
  const objecao = escolher(objs, undefined, r);
  const consciencia = p.consciencia != null ? cod('consciencia', p.consciencia) : escolher(de('consciencia').filter((o) => conscOk(objecao.codigo, Number(o.codigo))), undefined, r);
  const peso = (o: Opcao) => nParte === 1 ? o.peso_inteira : o.peso_parte;
  return {
    parte_da_call: parte,
    nome_do_lead: escolher(de('nome_do_lead').filter((o) => (o.perfis ?? []).includes(perfil)), undefined, r),
    perfil: escolher(de('perfil').filter((o) => o.grupo === perfil), undefined, r),
    consciencia,
    dificuldade: p.dificuldade != null ? cod('dificuldade', p.dificuldade) : escolher(de('dificuldade'), undefined, r),
    objecao,
    jeito_da_objecao: escolher(de('jeito_da_objecao'), undefined, r),
    humor: escolher(de('humor'), undefined, r),
    assunto_recente: escolher(de('assunto_recente'), undefined, r),
    imprevisto: escolher(de('imprevisto').filter((o) => !(g.imprevisto_bloqueado[o.codigo] ?? []).includes(perfil)), peso, r),
  };
}

const ORDEM = ['parte_da_call', 'nome_do_lead', 'perfil', 'consciencia', 'dificuldade', 'objecao', 'jeito_da_objecao', 'humor', 'assunto_recente', 'imprevisto'];
export function primeiraMensagem(closer: string, s: Record<string, Opcao>): string {
  return '=== DADOS DO TREINO ===\n\n[CLOSER]\n' + closer + '\n\n' + ORDEM.map((v) => '[' + v.toUpperCase() + ']\n' + s[v].texto).join('\n\n') + '\n\n=== FIM DOS DADOS ===';
}

const INICIO = /\**\s*={3}\s*IN[IÍ]CIO DA CALL\s*={3}\s*\**/i, FIM = /\**\s*={3}\s*FIM DA CALL\s*={3}\s*\**/i;
/** Separa o que o closer já sabe, a fala do lead e o fim da call. */
export function lerResposta(bruto: string, lead: string): { sabe: string; fala: string; acabou: boolean } {
  let t = bruto.replace(/^[ \t]*>[ \t]?/gm, '').trim(), sabe = '', acabou = false;
  const i = t.match(INICIO);
  if (i) { sabe = t.slice(0, i.index).trim(); t = t.slice(i.index! + i[0].length); }
  const f = t.match(FIM);
  if (f) { acabou = true; t = t.slice(0, f.index); }
  t = t.replace(/^\s*[*_]+[^*_\n]{1,60} entrou na call\.?[*_]+\s*$/im, '').trim();
  const nome = lead.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  t = t.replace(new RegExp('^\\**' + nome + '\\s*:\\**\\s*', 'i'), '').trim();
  return { sabe, fala: t, acabou };
}

export type Uso = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
export type Preco = { entrada: number; saida: number; cache_escrita: number; cache_leitura: number };
export function custo(u: Uso, p?: Preco): number | null {
  if (!p) return null;
  return ((u.input_tokens ?? 0) * p.entrada + (u.output_tokens ?? 0) * p.saida + (u.cache_creation_input_tokens ?? 0) * p.cache_escrita + (u.cache_read_input_tokens ?? 0) * p.cache_leitura) / 1e6;
}

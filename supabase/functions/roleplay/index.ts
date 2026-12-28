// Roleplay com IA · CIC. Recebe a tela, confere quem é, conversa com o Claude e grava. Segredo: ROLEPLAY_ANTHROPIC_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ErroPedido, Falha, atender } from './servico.ts';
import type { Banco, Claude, Pessoa } from './servico.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const nova = (nome: string) => { try { return JSON.parse(Deno.env.get(nome) ?? '{}')['default'] as string | undefined; } catch { return undefined; } };
const PUBLICA = nova('SUPABASE_PUBLISHABLE_KEYS') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
const SECRETA = nova('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const responder = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const semSessao = { auth: { persistSession: false, autoRefreshToken: false } };

const servidor = createClient(URL_, SECRETA, semSessao);
const banco: Banco = {
  async tabela(nome, filtro = {}, ordem) {
    let q = servidor.from(nome).select('*');
    for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v as never);
    if (ordem) q = q.order(ordem);
    const { data, error } = await q; if (error) throw new Error(nome + ': ' + error.message); return data ?? [];
  },
  async rpc(nome, args) { const { data, error } = await servidor.rpc(nome, args); if (error) throw new Error(nome + ': ' + error.message); return data; },
};
const claude: Claude = async (corpo) => {
  const chave = Deno.env.get('ROLEPLAY_ANTHROPIC_KEY');
  if (!chave) throw new Falha(503, 'config', 'Falta a chave do Claude.');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(110_000),
    headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder(405, { erro: 'metodo' });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    // Quem é a pessoa vem do banco, com o login dela. Chave pública sozinha não passa daqui.
    const doUsuario = createClient(URL_, PUBLICA, { ...semSessao, global: { headers: { Authorization: auth } } });
    const { data, error } = await doUsuario.rpc('roleplay_quem');
    const eu = (data as Pessoa[] | null)?.[0];
    if (error || !eu?.email) return responder(401, { erro: 'login', mensagem: 'Entre no CIC de novo para treinar.' });
    const p = await req.json().catch(() => null);
    if (!p || typeof p !== 'object') return responder(400, { erro: 'pedido', mensagem: 'Pedido inválido.' });
    return responder(200, await atender(p, eu, banco, claude));
  } catch (e) {
    if (e instanceof Falha) return responder(e.status, { erro: e.codigo, mensagem: e.message });
    if (e instanceof ErroPedido) return responder(400, { erro: 'pedido', mensagem: e.message });
    console.error('roleplay', (e as Error).message);
    return responder(500, { erro: 'interno', mensagem: 'Algo deu errado. Tente de novo em instantes.' });
  }
});

import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const iniciar = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Iniciar' } });

const lerLog = node({
  type: 'n8n-nodes-base.dataTable', version: 1.1,
  config: {
    name: 'Ler log das capturas',
    parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: 'EcwRTv5PjM1WcbV3' }, returnAll: true }
  }
});

const montar = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Montar candidatos',
    parameters: { mode: 'runOnceForAllItems', jsCode: `// [USA] Recuperar · UTMs pela URL :: Config + candidatos.
// Lê o log das capturas (usa_typebot_eventos). Para cada negócio criado/atualizado por uma captura que tinha
// URL de entrada com UTM (landing_page, Página, url), monta as UTMs da URL. Só preenche campo vazio no Pipedrive.
const CFG = { gravar: false, desde: '2026-11-19T00:00:00Z' };
const CAMPOS_URL = ['landing_page', 'landingpage', 'pagina', 'url', 'page_url', 'page', 'url_entrada'];
const UTM_CHAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'];
function utmDaUrl(url) {
  const out = {};
  if (!url) return out;
  const s = String(url).trim().replace(/&amp;/gi, '&');
  const q = s.indexOf('?');
  let query = q >= 0 ? s.slice(q + 1) : (/utm_/i.test(s) ? s : '');
  const h = query.indexOf('#'); if (h >= 0) query = query.slice(0, h);
  for (const parte of query.split('&')) {
    if (!parte) continue;
    const i = parte.indexOf('=');
    let k = i >= 0 ? parte.slice(0, i) : parte;
    let v = i >= 0 ? parte.slice(i + 1) : '';
    try { k = decodeURIComponent(k.replace(/\\+/g, ' ')); } catch (e) {}
    try { v = decodeURIComponent(v.replace(/\\+/g, ' ')); } catch (e) {}
    k = k.replace(/^[?\\s]+/, '').trim().toLowerCase();
    v = v.trim();
    if (UTM_CHAVES.includes(k) && v && !/^(null|undefined)$/i.test(v)) out[k] = v;
  }
  return out;
}
const normaliza = s => String(s).toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
function acharUrl(obj) {
  const fontes = [obj];
  for (const k of ['dados', 'record', 'data', 'lead', 'body', 'payload']) if (obj && obj[k] && typeof obj[k] === 'object') fontes.push(obj[k]);
  for (const f of fontes) for (const k of Object.keys(f || {})) {
    if (CAMPOS_URL.includes(normaliza(k)) && typeof f[k] === 'string' && /utm_/i.test(f[k])) return f[k];
  }
  return '';
}
const porNegocio = {};
for (const it of $input.all()) {
  const r = it.json;
  if (!r.recebido_em || r.recebido_em < CFG.desde) continue;
  let res = {}, corpo = {};
  try { res = JSON.parse(r.resultado || '{}'); } catch (e) { continue; }
  try { corpo = JSON.parse(r.payload || '{}'); } catch (e) { continue; }
  const id = Number(res.negocio_id);
  if (!id) continue;
  const url = acharUrl(corpo);
  if (!url) continue;
  const utm = utmDaUrl(url);
  if (!utm.utm_campaign && !utm.utm_source) continue;
  // vale o evento mais antigo (primeira origem), igual à regra de UTM do CRM
  if (!porNegocio[id] || r.recebido_em < porNegocio[id].recebido_em) porNegocio[id] = { negocio_id: id, recebido_em: r.recebido_em, funil: r.funil, url, utm };
}
return Object.values(porNegocio).map(c => ({ json: Object.assign({ gravar: CFG.gravar }, c) }));` }
  }
});

const buscar = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.3,
  config: {
    name: 'Pipedrive · Negócio',
    onError: 'continueRegularOutput',
    parameters: {
      method: 'GET', url: expr('https://api.pipedrive.com/v1/deals/{{ $json.negocio_id }}'),
      authentication: 'predefinedCredentialType', nodeCredentialType: 'pipedriveApi',
      options: { batching: { batch: { batchSize: 5, batchInterval: 1000 } } }
    },
    credentials: { pipedriveApi: { id: 'jH6lXMdB9QJRN7r0', name: '[USA] Pipedrive' } }
  }
});

const plano = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Montar plano',
    parameters: { mode: 'runOnceForAllItems', jsCode: `// Compara a UTM da URL com o que está no negócio. Só entra no plano o que está vazio no Pipedrive.
const K = {
  utm_source: '48ecb1a3288b5a344ba49c3f57e84f537ce16645', utm_medium: 'ee08f9446f7851a08be5d7de3a17168f8af8b132',
  utm_campaign: '642370f15615b258508af78c5965afbce2178faa', utm_content: 'e497c46e5a9b5091c7edde9c55cc1a4c2f57cc4f',
  utm_term: 'd0cbdcc1baa6da4e0f50b75944934122957d8510'
};
const cands = $('Montar candidatos').all();
const negs = $input.all();
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const out = [];
for (let i = 0; i < cands.length; i++) {
  const c = cands[i].json;
  const d = ((negs[i] || {}).json || {}).data;
  if (!d || d.id !== c.negocio_id) { out.push({ json: { negocio_id: c.negocio_id, acao: 'ignorar', motivo: 'negócio não encontrado' } }); continue; }
  const campos = {}, lista = [];
  for (const k of Object.keys(K)) {
    const atual = d[K[k]];
    if ((atual === null || atual === undefined || String(atual).trim() === '') && c.utm[k]) { campos[K[k]] = c.utm[k]; lista.push(k + ': ' + c.utm[k]); }
  }
  if (!lista.length) continue;
  const nota = '<p><b>UTMs recuperadas da URL de entrada</b> (correção de 04/12; a página tinha mandado vazio)</p><ul>' +
    lista.map(l => '<li>' + esc(l) + '</li>').join('') + (c.utm.utm_id ? '<li>utm_id (ID da campanha): ' + esc(c.utm.utm_id) + '</li>' : '') +
    '</ul><p>URL de entrada: ' + esc(c.url) + '</p>';
  out.push({ json: { negocio_id: c.negocio_id, titulo: d.title, funil: c.funil, criado: d.add_time, acao: 'preencher', preencher: lista.join(' | '), campos, nota, gravar: c.gravar } });
}
return out;` }
  }
});

const gravarIf = ifElse({
  version: 2.2,
  config: {
    name: 'Gravar?',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [
          { leftValue: expr('{{ $json.gravar }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } },
          { leftValue: expr('{{ $json.acao }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'preencher' }
        ],
        combinator: 'and'
      }
    }
  }
});

const atualizar = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.3,
  config: {
    name: 'Pipedrive · Atualizar UTMs',
    parameters: {
      method: 'PUT', url: expr('https://api.pipedrive.com/v1/deals/{{ $json.negocio_id }}'),
      authentication: 'predefinedCredentialType', nodeCredentialType: 'pipedriveApi',
      sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.campos) }}'),
      options: { batching: { batch: { batchSize: 5, batchInterval: 1000 } } }
    },
    credentials: { pipedriveApi: { id: 'jH6lXMdB9QJRN7r0', name: '[USA] Pipedrive' } }
  }
});

const notaNode = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.3,
  config: {
    name: 'Pipedrive · Nota',
    parameters: {
      method: 'POST', url: 'https://api.pipedrive.com/v1/notes',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'pipedriveApi',
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ deal_id: $('Gravar?').item.json.negocio_id, content: $('Gravar?').item.json.nota }) }}"),
      options: { batching: { batch: { batchSize: 5, batchInterval: 1000 } } }
    },
    credentials: { pipedriveApi: { id: 'jH6lXMdB9QJRN7r0', name: '[USA] Pipedrive' } }
  }
});

export default workflow('usa-recuperar-utm-url', '[USA] Recuperar · UTMs pela URL')
  .add(iniciar)
  .to(lerLog)
  .to(montar)
  .to(buscar)
  .to(plano)
  .to(gravarIf.onTrue(atualizar.to(notaNode)));

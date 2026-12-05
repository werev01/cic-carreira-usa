// CIC · Recuperar UTM da URL (revisão de 04/12/2026). Mesmo nó em todas as capturas que recebem a URL de entrada.
// Se a página mandou UTM vazia mas a URL de entrada (landing_page, Página, url) tem UTM, completa só os campos vazios
// e registra na nota. Nunca sobrescreve UTM que veio preenchida.
const K = {
  origem: 'f61b34e47cfb0db6659f441883467b25890ea5e1',
  utm_source: '48ecb1a3288b5a344ba49c3f57e84f537ce16645', utm_medium: 'ee08f9446f7851a08be5d7de3a17168f8af8b132',
  utm_campaign: '642370f15615b258508af78c5965afbce2178faa', utm_content: 'e497c46e5a9b5091c7edde9c55cc1a4c2f57cc4f',
  utm_term: 'd0cbdcc1baa6da4e0f50b75944934122957d8510'
};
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
    try { k = decodeURIComponent(k.replace(/\+/g, ' ')); } catch (e) {}
    try { v = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) {}
    k = k.replace(/^[?\s]+/, '').trim().toLowerCase();
    v = v.trim();
    if (UTM_CHAVES.includes(k) && v && !/^(null|undefined)$/i.test(v)) out[k] = v;
  }
  return out;
}
const normaliza = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
function acharUrl(obj) {
  const fontes = [obj];
  for (const k of ['dados', 'record', 'data', 'lead', 'body', 'payload']) if (obj && obj[k] && typeof obj[k] === 'object') fontes.push(obj[k]);
  for (const f of fontes) for (const k of Object.keys(f || {})) {
    if (CAMPOS_URL.includes(normaliza(k)) && typeof f[k] === 'string' && /utm_/i.test(f[k])) return f[k];
  }
  return '';
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

return $input.all().map(item => {
  const it = item.json;
  if (!it || !it.core || !it.log) return item;
  let corpo = {};
  try { corpo = JSON.parse(it.log.payload || '{}'); } catch (e) { return item; }
  const url = acharUrl(corpo);
  if (!url) return item;
  const daUrl = utmDaUrl(url);
  const rec = new Set();
  for (const alvo of ['campos_deal', 'campos_deal_criacao']) {
    const cf = it.core[alvo];
    if (!cf || typeof cf !== 'object' || !(K.origem in cf)) continue;
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
      if (!cf[K[k]] && daUrl[k]) { cf[K[k]] = daUrl[k]; rec.add(k); }
    }
  }
  if (rec.size) {
    const lista = [...rec];
    it.core.nota_html = (it.core.nota_html || '') + '<p><b>UTMs recuperadas da URL de entrada</b> (a página mandou vazio)</p><ul>' +
      lista.map(k => '<li>' + k + ': ' + esc(daUrl[k]) + '</li>').join('') + (daUrl.utm_id ? '<li>utm_id (ID da campanha): ' + esc(daUrl.utm_id) + '</li>' : '') + '</ul>';
    it.utm_recuperada = lista;
  }
  return item;
});

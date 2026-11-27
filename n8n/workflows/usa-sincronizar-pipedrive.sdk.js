import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const PD_CRED = { pipedriveApi: { id: 'jH6lXMdB9QJRN7r0', name: '[USA] Pipedrive' } };
const SB_CRED = { supabaseApi: { id: 'QVwLZnL576gsdQvp', name: '[USA] Supabase service role' } };

const inicio = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'A cada 15 minutos', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 15 }] } } } });

const config = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Config',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// [USA] Pipedrive · Sincronizar Supabase (dashboard de funis, doc 13)
// A cada 15 min: pega os negócios alterados nas últimas janela_horas, lê o histórico (flow) só deles
// e grava em pipedrive_negocios e pipedrive_eventos (upsert, idempotente). A janela sobreposta cobre falhas.
// gravar=false: só simula.
const CFG = {
  gravar: false,
  janela_horas: 2,
  supabase_url: 'https://rbduqzutjhwysctlqwlp.supabase.co'
};
return [{ json: CFG }];`
    }
  }
});

const listar = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Pipedrive · Listar negócios',
    parameters: {
      method: 'GET',
      url: 'https://api.pipedrive.com/v1/deals',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'pipedriveApi',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'status', value: 'all_not_deleted' },
        { name: 'limit', value: '500' },
        { name: 'start', value: '0' }
      ] },
      options: {
        pagination: { pagination: {
          paginationMode: 'updateAParameterInEachRequest',
          parameters: { parameters: [
            { type: 'qs', name: 'start', value: '={{ $response.body.additional_data.pagination.next_start }}' }
          ] },
          paginationCompleteWhen: 'other',
          completeExpression: '={{ !$response.body.additional_data.pagination.more_items_in_collection }}',
          limitPagesFetched: true,
          maxRequests: 50
        } }
      }
    },
    credentials: PD_CRED
  }
});

const separar = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Separar negócios',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// só os negócios alterados dentro da janela (update_time do Pipedrive em UTC)
const h = $('Config').first().json.janela_horas;
const corte = h ? Date.now() - h * 3600000 : 0;
const out = [];
for (const pg of $input.all()) for (const d of (pg.json.data || [])) {
  const t = d.update_time ? new Date(String(d.update_time).replace(' ', 'T') + (String(d.update_time).includes('T') ? '' : 'Z')).getTime() : 0;
  if (t >= corte) out.push({ json: d });
}
return out;`
    }
  }
});

const flow = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Pipedrive · Histórico do negócio',
    parameters: {
      method: 'GET',
      url: expr('https://api.pipedrive.com/v1/deals/{{ $json.id }}/flow'),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'pipedriveApi',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'items', value: 'change' },
        { name: 'all_changes', value: '1' },
        { name: 'limit', value: '500' }
      ] },
      options: { batching: { batch: { batchSize: 10, batchInterval: 1200 } } }
    },
    credentials: PD_CRED
  }
});

const montar = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Montar linhas',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// Chaves dos campos (doc 13, seção 10)
const K = {
  qual: '0107993c5eaafaeec61b239912e130dcee2cf27b',
  origem: 'f61b34e47cfb0db6659f441883467b25890ea5e1',
  r_ag: '6d6a1ce01f0310bebda76e25a1a698928db3be94',
  r_real: '346e70f5f510bdc1c45a1a59bd03ab8d0743087b',
  d_reuniao: '7ce1c8ac016423714c344565aa8e76066ce89d79',
  d_agend: '3abe08d1c88955855295c68d00ba047ce9465605',
  vendedor: '1d3fe1e2f5f94d9b88889ebd8d3ea353ee64db36',
  prevendas: 'b193b2e0868db63fdbb0c4207b29e9211d01faff',
  cash: '22b2910b82aa5d850c71620d9a1e668ef2373257',
  us: '48ecb1a3288b5a344ba49c3f57e84f537ce16645', um: 'ee08f9446f7851a08be5d7de3a17168f8af8b132',
  uc: '642370f15615b258508af78c5965afbce2178faa', uct: 'e497c46e5a9b5091c7edde9c55cc1a4c2f57cc4f',
  ut: 'd0cbdcc1baa6da4e0f50b75944934122957d8510'
};
const MQL_OU_MAIS = [61, 62, 63], SQL_OU_MAIS = [62, 63];
const iso = t => { if (!t) return null; const s = String(t).trim(); return s.includes('T') ? s : s.replace(' ', 'T') + 'Z'; };
const num = v => { if (v === null || v === undefined || v === '') return null; if (typeof v === 'object') v = (v.id ?? v.value); const n = Number(v); return isNaN(n) ? null : n; };
const txt = v => { if (v === null || v === undefined || v === '') return null; if (typeof v === 'object') return String(v.name ?? v.label ?? v.value ?? v.id ?? JSON.stringify(v)); return String(v); };
const data = v => { const s = txt(v); return s ? s.slice(0, 10) : null; };

const deals = $('Separar negócios').all();
const flows = $input.all();
const negocios = [], eventos = [];
for (let i = 0; i < deals.length; i++) {
  const d = deals[i].json;
  const fl = ((flows[i] || {}).json || {}).data || [];
  const mud = fl.map(x => x.data || x).filter(c => c && c.field_key)
    .map(c => ({ campo: c.field_key, de: c.old_value, para: c.new_value, em: iso(c.log_time), id: c.id }))
    .sort((a, b) => String(a.em).localeCompare(String(b.em)));
  const addIso = iso(d.add_time);
  const qAtual = num(d[K.qual]);

  // MQL e SQL: primeira mudança real; se não houver mudança e o negócio já nasceu assim, conta na criação
  const primeira = alvo => mud.find(c => c.campo === K.qual && alvo.includes(num(c.para)) && !alvo.includes(num(c.de)));
  const qualNaCriacao = (() => { const c = mud.find(c => c.campo === K.qual); return c ? num(c.de) : qAtual; })();
  const m = primeira(MQL_OU_MAIS), s = primeira(SQL_OU_MAIS);
  let mql_em = m ? m.em : null, mql_cri = false, sql_em = s ? s.em : null, sql_cri = false;
  if (!m && MQL_OU_MAIS.includes(qualNaCriacao)) { mql_em = addIso; mql_cri = true; }
  if (!s && SQL_OU_MAIS.includes(qualNaCriacao)) { sql_em = addIso; sql_cri = true; }
  // mudança logo na criação (até 2 min depois) também é "na criação"
  const perto = t => t && addIso && Math.abs(new Date(t) - new Date(addIso)) <= 120000;
  if (m && perto(m.em)) mql_cri = true;
  if (s && perto(s.em)) sql_cri = true;

  negocios.push({
    id: d.id, titulo: d.title, pipeline_id: d.pipeline_id, stage_id: d.stage_id, status: d.status,
    valor: d.value, moeda: d.currency, add_time: addIso, won_time: iso(d.won_time), lost_time: iso(d.lost_time),
    lost_reason: d.lost_reason, owner_id: num(d.user_id ?? d.owner_id), origin: d.origin ?? null,
    origem_marketing: txt(d[K.origem]), qualificacao: qAtual,
    mql_em, sql_em, mql_na_criacao: mql_cri, sql_na_criacao: sql_cri,
    reuniao_agendada: num(d[K.r_ag]), reuniao_realizada: num(d[K.r_real]),
    data_agendamento: data(d[K.d_agend]), data_reuniao: data(d[K.d_reuniao]),
    vendedor_reuniao: txt(d[K.vendedor]), pre_vendas_reuniao: txt(d[K.prevendas]),
    cash_collected: num(d[K.cash]),
    utm_source: txt(d[K.us]), utm_medium: txt(d[K.um]), utm_campaign: txt(d[K.uc]), utm_content: txt(d[K.uct]), utm_term: txt(d[K.ut]),
    bruto: d, atualizado_em: new Date().toISOString()
  });

  // Eventos (log): criação, qualificação, etapa, ganho e perdido
  eventos.push({ chave_unica: 'criado:' + d.id, negocio_id: d.id, tipo: 'criado', valor_anterior: null, valor_novo: String(d.pipeline_id), ocorrido_em: addIso, payload: null });
  for (const c of mud) {
    let tipo = null;
    if (c.campo === K.qual) tipo = 'qualificacao';
    else if (c.campo === 'stage_id') tipo = 'etapa';
    else if (c.campo === 'status' && c.para === 'won') tipo = 'ganho';
    else if (c.campo === 'status' && c.para === 'lost') tipo = 'perdido';
    else if (c.campo === K.d_agend) tipo = 'agendada';
    else if (c.campo === K.r_real) tipo = 'realizada';
    if (!tipo || !c.em) continue;
    eventos.push({ chave_unica: tipo + ':' + d.id + ':' + (c.para ?? '') + ':' + c.em, negocio_id: d.id, tipo,
      valor_anterior: c.de === null || c.de === undefined ? null : String(c.de), valor_novo: c.para === null || c.para === undefined ? null : String(c.para),
      ocorrido_em: c.em, payload: { change_id: c.id, origem: 'recuperar' } });
  }
}
const gravar = $('Config').first().json.gravar;
return [{ json: { gravar, negocios, eventos } }];`
    }
  }
});

const gravarIf = ifElse({
  version: 2.2,
  config: {
    name: 'Gravar?',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{ leftValue: expr('{{ $json.gravar }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
        combinator: 'and'
      }
    }
  }
});

const upNeg = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Supabase · Upsert negócios',
    parameters: {
      method: 'POST',
      url: expr("{{ $('Config').first().json.supabase_url }}/rest/v1/pipedrive_negocios?on_conflict=id"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'supabaseApi',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'Prefer', value: 'resolution=merge-duplicates,return=minimal' },
        { name: 'Content-Type', value: 'application/json' }
      ] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify($json.negocios) }}'),
      options: {}
    },
    credentials: SB_CRED
  }
});

const upEv = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Supabase · Upsert eventos',
    parameters: {
      method: 'POST',
      url: expr("{{ $('Config').first().json.supabase_url }}/rest/v1/pipedrive_eventos?on_conflict=chave_unica"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'supabaseApi',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'Prefer', value: 'resolution=ignore-duplicates,return=minimal' },
        { name: 'Content-Type', value: 'application/json' }
      ] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify($('Montar linhas').first().json.eventos) }}"),
      options: {}
    },
    credentials: SB_CRED
  }
});

const simulacao = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Simulação',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// Resumo para conferência (nada foi gravado)
const { negocios, eventos } = $input.first().json;
const dia = t => t ? new Date(new Date(t).getTime() - 3 * 3600000).toISOString().slice(0, 10) : null;
const conta = (arr, f) => arr.reduce((a, x) => { const k = f(x); if (k) a[k] = (a[k] || 0) + 1; return a; }, {});
return [{ json: {
  modo: 'simulacao, nada foi gravado',
  negocios: negocios.length, eventos: eventos.length,
  por_tipo_evento: conta(eventos, e => e.tipo),
  criados_por_dia: conta(negocios, n => dia(n.add_time)),
  mql_por_dia: conta(negocios, n => dia(n.mql_em)),
  sql_por_dia: conta(negocios, n => dia(n.sql_em)),
  sql_na_criacao: negocios.filter(n => n.sql_na_criacao).length,
  ganhos_por_dia: conta(negocios.filter(n => n.status === 'won'), n => dia(n.won_time)),
  agendadas_por_dia: conta(negocios, n => n.data_agendamento),
  realizadas_por_dia: conta(negocios.filter(n => n.reuniao_realizada === 72), n => n.data_reuniao),
  amostra: negocios.slice(0, 3).map(n => ({ ...n, bruto: undefined }))
} }];`
    }
  }
});

export default workflow('usa-sincronizar-pipedrive', '[USA] Pipedrive · Sincronizar Supabase')
  .add(inicio)
  .to(config)
  .to(listar)
  .to(separar)
  .to(flow)
  .to(montar)
  .to(gravarIf.onTrue(upNeg.to(upEv)).onFalse(simulacao));

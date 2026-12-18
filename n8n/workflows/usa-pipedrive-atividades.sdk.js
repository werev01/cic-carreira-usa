import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

const PD_CRED = { pipedriveApi: { id: 'jH6lXMdB9QJRN7r0', name: '[USA] Pipedrive' } };
const SB_CRED = { supabaseApi: { id: 'QVwLZnL576gsdQvp', name: '[USA] Supabase service role' } };

const inicio = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'A cada 10 min', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 10 }] } } } });

const config = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Config',
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `// [USA] Pipedrive · Atividades (Pilar Pessoas, hora das calls, Meet e follow-ups)
// A cada 10 min: atividades alteradas nos ultimos janela_min minutos + todas as abertas.
// Grava em pipedrive_atividades (upsert por id) e marca como apagadas as abertas que sumiram do Pipedrive.
// A anotacao da atividade NAO e gravada: so o link do Meet que estiver nela.
// gravar=false: so simula. desde (ISO) = carga inicial manual a partir dessa data.
const CFG = {
  gravar: false,
  janela_min: 40,
  desde: null, // ex.: '2026-11-20T00:00:00Z' para a carga inicial
  supabase_url: 'https://rbduqzutjhwysctlqwlp.supabase.co'
};
const corte = CFG.desde ? new Date(CFG.desde) : new Date(Date.now() - CFG.janela_min * 60000);
CFG.updated_since = corte.toISOString().slice(0, 19) + 'Z';
return [{ json: CFG }];`
    }
  }
});

const alteradas = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Pipedrive · Alteradas',
    executeOnce: true,
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      method: 'GET',
      url: 'https://api.pipedrive.com/api/v2/activities',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'pipedriveApi',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'updated_since', value: "={{ $('Config').first().json.updated_since }}" },
        { name: 'limit', value: '500' }
      ] },
      options: {
        pagination: { pagination: {
          paginationMode: 'updateAParameterInEachRequest',
          parameters: { parameters: [
            { type: 'qs', name: 'cursor', value: '={{ $response.body.additional_data.next_cursor }}' }
          ] },
          paginationCompleteWhen: 'other',
          completeExpression: '={{ !$response.body.additional_data || !$response.body.additional_data.next_cursor }}',
          limitPagesFetched: true,
          maxRequests: 60,
          requestInterval: 300
        } }
      }
    },
    credentials: PD_CRED
  }
});

const abertas = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Pipedrive · Abertas',
    executeOnce: true,
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      method: 'GET',
      url: 'https://api.pipedrive.com/api/v2/activities',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'pipedriveApi',
      sendQuery: true,
      queryParameters: { parameters: [
        { name: 'done', value: 'false' },
        { name: 'limit', value: '500' }
      ] },
      options: {
        pagination: { pagination: {
          paginationMode: 'updateAParameterInEachRequest',
          parameters: { parameters: [
            { type: 'qs', name: 'cursor', value: '={{ $response.body.additional_data.next_cursor }}' }
          ] },
          paginationCompleteWhen: 'other',
          completeExpression: '={{ !$response.body.additional_data || !$response.body.additional_data.next_cursor }}',
          limitPagesFetched: true,
          maxRequests: 60,
          requestInterval: 300
        } }
      }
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
      jsCode: `const cfg = $('Config').first().json;
const meet = s => { const m = String(s || '').match(/https?:\\/\\/meet\\.google\\.com\\/[a-z0-9-]+/i); return m ? m[0] : null; };
const iso = t => { if (!t) return null; const s = String(t).trim(); return s.includes('T') ? s : s.replace(' ', 'T') + 'Z'; };
const min = d => { if (!d) return null; const p = String(d).split(':'); const n = (+p[0] || 0) * 60 + (+p[1] || 0); return n || null; };
const linha = a => {
  const hora = a.due_time ? String(a.due_time).slice(0, 5) : null;
  return {
    id: a.id, tipo: a.type || null, assunto: a.subject || null,
    negocio_id: a.deal_id || null, pessoa_id: a.person_id || null, owner_id: a.owner_id || a.user_id || null,
    data: a.due_date || null, hora,
    inicio_em: a.due_date && hora ? a.due_date + 'T' + hora + ':00Z' : null,
    duracao_min: min(a.duration),
    feita: !!a.done, feita_em: iso(a.marked_as_done_time),
    meet_url: a.conference_meeting_url || meet(a.location) || meet(a.public_description) || meet(a.note),
    apagada: !!a.is_deleted,
    add_time: iso(a.add_time), update_time: iso(a.update_time),
    atualizado_em: new Date().toISOString()
  };
};
const porId = new Map();
const lista = nome => { const out = []; for (const pg of $(nome).all()) for (const a of (pg.json.data || [])) out.push(a); return out; };
const abertasPd = lista('Pipedrive · Abertas');
for (const a of abertasPd) porId.set(a.id, linha(a));
for (const a of lista('Pipedrive · Alteradas')) porId.set(a.id, linha(a));   // a alterada vale mais
const ids_abertas = abertasPd.filter(a => !a.done && !a.is_deleted).map(a => a.id);
return [{ json: { gravar: cfg.gravar, linhas: [...porId.values()], ids_abertas } }];`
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

const upsert = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Supabase · Upsert atividades',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      method: 'POST',
      url: expr("{{ $('Config').first().json.supabase_url }}/rest/v1/pipedrive_atividades?on_conflict=id"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'supabaseApi',
      sendHeaders: true,
      headerParameters: { parameters: [
        { name: 'Prefer', value: 'resolution=merge-duplicates,return=minimal' },
        { name: 'Content-Type', value: 'application/json' }
      ] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify($json.linhas) }}'),
      options: {}
    },
    credentials: SB_CRED
  }
});

const conciliar = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'Supabase · Marcar apagadas',
    executeOnce: true,
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 3000,
    parameters: {
      method: 'POST',
      url: expr("{{ $('Config').first().json.supabase_url }}/rest/v1/rpc/pipedrive_atividades_conciliar"),
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'supabaseApi',
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ p_abertas: $('Montar linhas').first().json.ids_abertas }) }}"),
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
const { linhas, ids_abertas } = $input.first().json;
const conta = (arr, f) => arr.reduce((a, x) => { const k = f(x); if (k != null) a[k] = (a[k] || 0) + 1; return a; }, {});
const brt = t => t ? new Date(new Date(t).getTime() - 3 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : null;
const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const reunioes = linhas.filter(l => ['reuniao_realizada', 'meeting', '2_call'].includes(l.tipo) && l.data === hoje);
return [{ json: {
  modo: 'simulacao, nada foi gravado',
  linhas: linhas.length, abertas: ids_abertas.length,
  por_tipo: conta(linhas, l => l.tipo),
  com_hora: linhas.filter(l => l.inicio_em).length,
  com_meet: linhas.filter(l => l.meet_url).length,
  reunioes_de_hoje: reunioes.map(l => ({ id: l.id, dono: l.owner_id, negocio: l.negocio_id, hora_brasilia: brt(l.inicio_em), meet: !!l.meet_url, feita: l.feita })),
  vencidas_por_dono: conta(linhas.filter(l => !l.feita && !l.apagada && l.data && l.data < hoje), l => l.owner_id)
} }];`
    }
  }
});

export default workflow('usa-pipedrive-atividades', '[USA] Pipedrive · Atividades')
  .add(inicio)
  .to(config)
  .to(alteradas)
  .to(abertas)
  .to(montar)
  .to(gravarIf.onTrue(upsert.to(conciliar)).onFalse(simulacao));

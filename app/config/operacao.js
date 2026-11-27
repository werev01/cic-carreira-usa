/*
 * Config da operação. Tudo que é específico da operação fica AQUI e em cic_config no banco.
 * chavePublica = chave publishable do Supabase (pode ficar no front; o acesso é controlado por RLS).
 * NUNCA colocar a service role aqui.
 */
window.CIC_OPERACAO = {
  slug: 'carreira-usa',
  nome: 'Carreira USA',
  supabaseUrl: 'https://rbduqzutjhwysctlqwlp.supabase.co',
  chavePublica: 'sb_publishable_ZfchwKebM8Qd_XZIWvYW1g_aNxe8wMx',
  crmUrlNegocio: 'https://carreirausa.pipedrive.com/deal/'
};

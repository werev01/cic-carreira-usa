# CIC Carreira USA · Dashboard de funis

Portal da Central de Inteligência Comercial da Carreira USA (WeRev). V1: funis de marketing até o comercial,
com Meta Ads (mídia) e Pipedrive (negócio). Regras completas em `docs/13-dashboard-funis.md`.

## Estrutura
| Pasta | O que tem |
|---|---|
| `app/` | portal estático (GitHub Pages). Config da operação em `app/config/operacao.js` (só a chave publishable) |
| `supabase/migrations/` | schema versionado do projeto Supabase `cic-carreira-usa`, aplicar em ordem |
| `n8n/workflows/` | código (Workflow SDK) dos workflows `[USA]` que alimentam o banco |
| `docs/` | regras do dashboard e backups de cargas únicas |

## Segurança
- Nenhum segredo neste repositório. Service role só na credencial `[USA] Supabase service role` do n8n.
- Leitura só para usuário logado **e** com e-mail liberado em `cic_acessos` (RLS). Login sozinho não vê nada.
- `anon` sem acesso a nenhuma tabela ou view.

## Liberar acesso para alguém
1. Inserir o e-mail em `cic_acessos` (minúsculo).
2. Convidar o e-mail pelo Supabase Auth (Authentication, Users, Invite).

## Template
Para outra operação: novo projeto Supabase, mesmas migrations, trocar `app/config/operacao.js`,
`cic_config`, `funis`, `funil_apelidos` e as chaves de campo do CRM no código dos workflows.

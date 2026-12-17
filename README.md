# Descarte de Embalagens e PSO (web)

Substitui a planilha mensal "Relatório de Descarte e PSO" (Mercúrio Alimentos).
Vite + React + Recharts + SheetJS · Supabase (projeto `scalameat`, tabelas `descarte_*`) · Vercel (projeto `descarte`).

Endereço: https://descarte-mercurio.vercel.app

## Telas
- **Painel** – Evolução do Mês: KPIs, alertas (último dia vs média ±15%, tendência 5×5 ±5%), projeção (dias de produção menos feriados; seg–sáb até 13/12/2026 e seg–sex a partir de 14/12/2026, escala 5x2),
  gráficos custo diário × média móvel 3 dias e acumulado × ritmo projetado, tabela por tamanho, dia a dia. Exportar Excel / Imprimir.
- **Lançar** (admin) – data + quantidade por tamanho; cada tamanho vem com o fornecedor atual e um seletor para trocar no dia (um fornecedor por tamanho por dia); editar/apagar dia.
- **PSO** – ocorrências (corte, tamanho, motivo, peças), Resumo por motivo, Rateio por tamanho × motivo, Rateio de descartes.
- **Histórico** – todos os meses, com variação da média diária.
- **Cadastros** – tamanhos, fornecedores, preços por tamanho × fornecedor com "vale a partir de" (histórico mantido) e fornecedor atual de cada tamanho, motivos, cortes, feriados.
- Painel também mostra **Custo por fornecedor** e o fornecedor na tabela por tamanho (e no dia a dia quando o mês tem mais de um). Excel: abas Lançamentos, Custo por Fornecedor e tabela de preços em Tabelas Base.

## Regras
- Login Supabase (e-mail/senha). Mesmas contas do ScalaMeat (mesmo projeto Supabase).
- `profiles.role = 'admin'` escreve; os demais só leem (RLS com `public.is_admin()`).
  Cadastro com joaosantosvs98@gmail.com ou joaosantos.vs98@gmail.com vira admin automaticamente.
- Cada lançamento diário guarda `fornecedor_id` e o preço do dia (`valor_unitario`) = preço vigente daquele fornecedor na data (`descarte_preco_vigente`). Preço novo não sobrescreve: vale a partir da data. Se a data do preço for passada, o app pergunta se atualiza lançamentos já feitos naquele intervalo.
- `descarte_embalagem.valor_unitario` é espelho do preço de hoje do fornecedor atual (trigger), usado no PSO.
- Rateio registrado x estimado: por dia e tamanho, a parte **registrada** segue a proporção das peças PSO do próprio dia, mas amostra menor que 30 peças só vale até esse limite; o resto é **estimado** pela média dos motivos dos últimos 7 dias com PSO daquele tamanho (nunca dias futuros). Sem histórico anterior, vai para "Sem classificação". Linhas PSO sem data (legado) usam o rateio mensal como registrado. Total fecha: registrado + estimado + sem classificação = descarte lançado.

## Arquivos
- `supabase/schema.sql` – tabelas + RLS (pode rodar de novo).
- `supabase/usuarios.sql` – **aplicar no painel do Supabase**: desativar usuários, permissões por tela (pode_lançar / pode_pso / pode_cadastros), último acesso e RLS correspondente.
- `supabase/fornecedores.sql` – fornecedores, preços, triggers e migração (aplicado em 23/10/2026; outubro migrado para "Fornecedor atual", totais iguais).
- `supabase/q.sh` – roda SQL pela Management API (token injetado pelo proxy).
- `supabase/import_xlsx.py` – gera `seed_outubro_2026.sql` a partir da planilha (outubro/2026 importado em 23/10/2026).
- `deploy.sh` – build + publicação na Vercel via API (precisa `VERCEL_TOKEN`).
- `.env.local` – `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (chave pública).

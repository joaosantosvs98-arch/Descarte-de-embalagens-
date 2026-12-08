// uso: node scripts/pdf-dia.mjs YYYY-MM-DD saida.pdf
import { execFileSync } from 'child_process';
import { writeFileSync } from 'fs';
import { relatorioDia, monthRange } from '../src/calc.js';
import { gerarPdfDia } from '../src/pdfDia.js';
const q = (sql) => JSON.parse(execFileSync('bash', ['/workspace/work/descarte-app/supabase/q.sh', sql]).toString());
const [iso, out] = process.argv.slice(2); const key = iso.slice(0, 7); const { first, last } = monthRange(key);
const diario = q(`select data::text, embalagem_id, fornecedor_id, quantidade, valor_unitario from descarte_diario where data between '${first}' and '${last}'`);
const pso = q(`select corte, data::text, embalagem_id, motivo_id, quantidade from descarte_pso where mes='${first}'`);
const emb = q(`select * from descarte_embalagem order by ordem, tamanho`);
const mot = Object.fromEntries(q(`select id, nome from descarte_motivo`).map((m) => [m.id, m]));
const forn = Object.fromEntries(q(`select id, nome from descarte_fornecedor`).map((m) => [m.id, m]));
const R = relatorioDia(iso, diario, pso, emb, mot, forn);
const porDia = {}; for (const r of diario) { const o = (porDia[r.data] ||= { q: 0, c: 0 }); o.q += +r.quantidade; o.c += r.quantidade * r.valor_unitario; }
const ds = Object.entries(porDia); const n = ds.length;
const ctx = { media: ds.reduce((s, [, o]) => s + o.c, 0) / n, mediaQ: ds.reduce((s, [, o]) => s + o.q, 0) / n, nDias: n,
  acumulado: ds.filter(([d]) => d <= iso).reduce((s, [, o]) => s + o.c, 0), posicao: ds.sort((a, b) => b[1].c - a[1].c).findIndex(([d]) => d === iso) + 1 };
writeFileSync(out, Buffer.from(gerarPdfDia(R, ctx).output('arraybuffer')));
console.log('ok', out);

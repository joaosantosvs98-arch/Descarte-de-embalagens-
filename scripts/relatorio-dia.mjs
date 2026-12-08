// uso: node scripts/relatorio-dia.mjs YYYY-MM-DD  -> JSON + texto
import { execFileSync } from 'child_process';
import { relatorioDia, textoRelatorioDia, evolucao, monthRange } from '../src/calc.js';
const q = (sql) => JSON.parse(execFileSync('bash', ['/workspace/work/descarte-app/supabase/q.sh', sql]).toString());
const iso = process.argv[2]; const key = iso.slice(0, 7); const { first, last } = monthRange(key);
const diario = q(`select data::text, embalagem_id, fornecedor_id, quantidade, valor_unitario from descarte_diario where data between '${first}' and '${last}'`);
const pso = q(`select corte, data::text, embalagem_id, motivo_id, quantidade from descarte_pso where mes='${first}'`);
const emb = q(`select * from descarte_embalagem order by ordem, tamanho`);
const mot = Object.fromEntries(q(`select id, nome from descarte_motivo`).map((m) => [m.id, m]));
const forn = Object.fromEntries(q(`select id, nome from descarte_fornecedor`).map((m) => [m.id, m]));
const fer = q(`select data::text from descarte_feriado`).map((r) => r.data);
const R = relatorioDia(iso, diario, pso, emb, mot, forn);
const ev = evolucao(key, diario, fer);
const dow = ['domingo','segunda','terça','quarta','quinta','sexta','sábado'][new Date(iso + 'T12:00').getDay()];
console.log(JSON.stringify({ R, media: ev.media, mediaQ: ev.emb / ev.dias, dias: ev.dias, custoMes: ev.custo }, null, 1));
console.log('-----');
console.log(textoRelatorioDia(R, { media: ev.media, nomeDia: dow }));

// uso: node scripts/resumo-diario.mjs YYYY-MM-DD(alvo = último dia de produção)
import { execFileSync } from 'child_process';
import { evolucao, rateio, resumoMotivo, monthRange } from '../src/calc.js';
const q = (sql) => JSON.parse(execFileSync('bash', ['/workspace/work/descarte-app/supabase/q.sh', sql]).toString());
const alvo = process.argv[2]; const key = alvo.slice(0, 7); const { first, last } = monthRange(key);
const diario = q(`select data::text, embalagem_id, quantidade, valor_unitario from descarte_diario where data between '${first}' and '${alvo}' order by data`);
const fer = q(`select data::text from descarte_feriado`).map((r) => r.data);
const pso = q(`select embalagem_id, motivo_id, quantidade from descarte_pso where mes='${key}-01'`);
const mot = q(`select id, nome from descarte_motivo`);
const dia = diario.filter((r) => r.data === alvo);
const ev = evolucao(key, diario, fer);
const custoDia = dia.reduce((s, r) => s + r.quantidade * r.valor_unitario, 0);
const embDia = dia.reduce((s, r) => s + Number(r.quantidade), 0);
const rm = resumoMotivo(rateio(pso, diario), mot).sort((a, b) => b.custo - a.custo);
console.log(JSON.stringify({ alvo, lancado: dia.length > 0, custoDia, embDia, media: ev.media, vsMedia: dia.length ? custoDia / ev.media - 1 : null, acumulado: ev.custo, projecao: ev.projCusto, principalMotivo: rm[0]?.custo ? rm[0].motivo : null, motivoCusto: rm[0]?.custo }, null, 1));

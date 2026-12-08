import { execFileSync } from 'child_process';
import { montarContextoIA } from '../src/iaResumo.js';
import { monthRange } from '../src/calc.js';
const q = (sql) => JSON.parse(execFileSync('bash', ['/workspace/work/descarte-app/supabase/q.sh', sql]).toString());
const keys = process.argv.slice(2);
const cad = { embalagens: q('select * from descarte_embalagem'), motivos: q('select id,nome from descarte_motivo'), fornecedores: q('select id,nome from descarte_fornecedor'), feriados: q('select data::text from descarte_feriado'), precos: q('select embalagem_id,fornecedor_id,valor_unitario,vale_a_partir::text from descarte_preco') };
const meses = keys.map((key) => { const { first, last } = monthRange(key); return { key, diario: q(`select data::text, embalagem_id, fornecedor_id, quantidade, valor_unitario from descarte_diario where data between '${first}' and '${last}'`), pso: q(`select corte, data::text, embalagem_id, motivo_id, quantidade from descarte_pso where mes='${first}'`) }; });
console.log(JSON.stringify(montarContextoIA(meses, cad)));

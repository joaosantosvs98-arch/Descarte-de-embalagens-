import { useCallback, useEffect, useState } from 'react';
import { supabase, fetchAll } from './supabase';
import { monthRange } from './calc';

export async function loadCadastros() {
  const [e, m, c, f, fo, pr] = await Promise.all([
    supabase.from('descarte_embalagem').select('*').order('ordem').order('tamanho'),
    supabase.from('descarte_motivo').select('*').order('ordem').order('nome'),
    supabase.from('descarte_corte').select('*').order('nome'),
    supabase.from('descarte_feriado').select('*').order('data'),
    supabase.from('descarte_fornecedor').select('*').order('created_at'),
    supabase.from('descarte_preco').select('*').order('vale_a_partir', { ascending: false }),
  ]);
  for (const r of [e, m, c, f, fo, pr]) if (r.error) throw r.error;
  return { embalagens: e.data, motivos: m.data, cortes: c.data, feriados: f.data, fornecedores: fo.data, precos: pr.data };
}

export async function loadMes(key) {
  const { first, last } = monthRange(key);
  const [y, m] = key.split('-').map(Number);
  const ant = new Date(y, m - 2, 1);
  const mesAnt = `${ant.getFullYear()}-${String(ant.getMonth() + 1).padStart(2, '0')}-01`;
  const [diario, pso, psoHistorico] = await Promise.all([
    fetchAll(() => supabase.from('descarte_diario').select('id,data,embalagem_id,fornecedor_id,quantidade,valor_unitario').gte('data', first).lte('data', last).order('data')),
    fetchAll(() => supabase.from('descarte_pso').select('*').eq('mes', first).order('ordem').order('created_at')),
    // PSO do mês anterior: histórico p/ estimar os primeiros dias do mês
    fetchAll(() => supabase.from('descarte_pso').select('*').eq('mes', mesAnt).order('ordem').order('created_at')),
  ]);
  return { diario, pso, psoHistorico };
}

export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const run = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    return fn().then((data) => setState({ loading: false, data, error: null }), (error) => setState({ loading: false, data: null, error }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}

export const errMsg = (e) => {
  const m = e?.message || String(e);
  if (/row-level security|permission denied/i.test(m)) return 'Sem permissão: só administradores podem alterar dados.';
  if (/duplicate key/i.test(m)) return 'Já existe um cadastro com esse nome.';
  if (/violates foreign key/i.test(m)) return 'Não dá para excluir: há lançamentos usando este cadastro. Desative em vez de excluir.';
  return m;
};

// Data de hoje no fuso de Belém
export const hojeISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Belem' }).format(new Date());
export const mesAtual = () => hojeISO().slice(0, 7);

// Vários meses de uma vez (de `deKey` até `ateKey`, inclusive)
export async function loadPeriodo(deKey, ateKey) {
  const first = monthRange(deKey).first, last = monthRange(ateKey).last;
  const [diario, pso] = await Promise.all([
    fetchAll(() => supabase.from('descarte_diario').select('id,data,embalagem_id,fornecedor_id,quantidade,valor_unitario').gte('data', first).lte('data', last).order('data')),
    fetchAll(() => supabase.from('descarte_pso').select('*').gte('mes', first).lte('mes', monthRange(ateKey).first).order('ordem').order('created_at')),
  ]);
  return { diario, pso };
}

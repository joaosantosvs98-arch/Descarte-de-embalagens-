import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { brl, dataBR, ehDiaProducao, monthRange, num, pad, precoVigente } from '../calc';
import { errMsg, hojeISO, loadCadastros, useAsync } from '../data';
import { ConfirmButton, Erro, Loading, Toast } from '../ui';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const valida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && Number(v.slice(0, 4)) >= 2000 && Number(v.slice(0, 4)) <= 2100 && !isNaN(new Date(v + 'T12:00'));
const addDia = (iso, n) => { if (!valida(iso)) iso = hojeISO(); const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export default function Lancar() {
  const cad = useAsync(loadCadastros, []);
  const [data, setData] = useState(hojeISO());
  const [vals, setVals] = useState({});
  const [forn, setForn] = useState({});
  const [exist, setExist] = useState(null);
  const [mesDias, setMesDias] = useState([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const embs = useMemo(() => (cad.data?.embalagens || []).filter((e) => e.ativo || exist?.[e.id]), [cad.data, exist]);

  async function carregar(d) {
    setExist(null);
    const { data: rows, error } = await supabase.from('descarte_diario').select('*').eq('data', d);
    if (error) { setToast({ m: errMsg(error), k: 'bad' }); return; }
    const ex = {}; const v = {}; const f = {};
    rows.forEach((r) => { ex[r.embalagem_id] = r; v[r.embalagem_id] = String(r.quantidade); if (r.fornecedor_id) f[r.embalagem_id] = r.fornecedor_id; });
    setExist(ex); setVals(v); setForn(f);
    const { first, last } = monthRange(d.slice(0, 7));
    const { data: all } = await supabase.from('descarte_diario').select('data,quantidade,valor_unitario').gte('data', first).lte('data', last);
    const g = {};
    (all || []).forEach((r) => { const o = (g[r.data] ||= { q: 0, c: 0 }); o.q += r.quantidade; o.c += r.quantidade * r.valor_unitario; });
    setMesDias(Object.entries(g).sort((a, b) => b[0].localeCompare(a[0])));
  }
  useEffect(() => { if (valida(data)) carregar(data); }, [data]);

  // Um fornecedor por tamanho por dia: o escolhido no dia, senão o fornecedor atual do tamanho
  const fornDe = (e) => forn[e.id] || exist?.[e.id]?.fornecedor_id || e.fornecedor_atual_id;
  const precoDe = (e) => {
    const f = fornDe(e); const ex = exist?.[e.id];
    if (ex && ex.fornecedor_id === f && ex.valor_unitario !== null) return { valor: Number(ex.valor_unitario), gravado: true };
    return precoVigente(cad.data?.precos, e.id, f, data) || { valor: Number(e.valor_unitario), semTabela: true };
  };
  const opcoes = (e) => {
    const f = fornDe(e);
    return (cad.data?.fornecedores || []).filter((x) => x.id === f || (x.ativo && cad.data.precos.some((p) => p.embalagem_id === e.id && p.fornecedor_id === x.id)));
  };
  const total = embs.reduce((s, e) => { const q = Number(vals[e.id] || 0); const p = precoDe(e).valor; return { q: s.q + q, c: s.c + q * p }; }, { q: 0, c: 0 });
  const temAlgo = embs.some((e) => vals[e.id] !== undefined && vals[e.id] !== '');

  async function salvar() {
    setBusy(true);
    try {
      const up = []; const del = [];
      for (const e of embs) {
        const v = vals[e.id];
        if (v === undefined || v === '') { if (exist[e.id]) del.push(exist[e.id].id); continue; }
        up.push({ data, embalagem_id: e.id, fornecedor_id: fornDe(e) || null, quantidade: Math.max(0, Math.round(Number(v))), valor_unitario: precoDe(e).valor });
      }
      if (up.length) { const { error } = await supabase.from('descarte_diario').upsert(up, { onConflict: 'data,embalagem_id' }); if (error) throw error; }
      if (del.length) { const { error } = await supabase.from('descarte_diario').delete().in('id', del); if (error) throw error; }
      setToast({ m: `Dia ${data.slice(8)}/${data.slice(5, 7)} salvo · ${num(total.q)} embalagens · ${brl(total.c)}` });
      await carregar(data);
    } catch (e) { setToast({ m: errMsg(e), k: 'bad' }); }
    setBusy(false);
  }

  async function excluirDia() {
    setBusy(true);
    const { error } = await supabase.from('descarte_diario').delete().eq('data', data);
    setBusy(false);
    if (error) setToast({ m: errMsg(error), k: 'bad' }); else { setToast({ m: 'Dia apagado.' }); carregar(data); }
  }

  if (cad.error) return <Erro e={cad.error} />;
  if (!cad.data) return <Loading />;
  const dow = new Date(data + 'T12:00').getDay();
  const ehFeriado = cad.data.feriados.find((f) => f.data === data);

  return (
    <div className="page narrow">
      <h2>Lançar descarte do dia</h2>
      <div className="card">
        <div className="datebar">
          <button className="btn" onClick={() => setData(addDia(data, -1))}>‹</button>
          <label className="date"><input type="date" defaultValue={data} key={data} min="2000-01-01" max="2100-12-31" onBlur={(e) => valida(e.target.value) && e.target.value !== data && setData(e.target.value)} onChange={(e) => { const v = e.target.value; if (valida(v) && (e.nativeEvent?.inputType === undefined || e.nativeEvent?.inputType === 'insertReplacementText')) setData(v); }} /><small>{dataBR(data)} · {DIAS[dow]}{ehFeriado ? ` · feriado (${ehFeriado.descricao || ''})` : !ehDiaProducao(data, cad.data.feriados.map((f) => f.data)) ? ' · sem produção' : ''}</small></label>
          <button className="btn" onClick={() => setData(addDia(data, 1))}>›</button>
        </div>
        {exist && Object.keys(exist).length > 0 && <div className="alert ok tiny">Este dia já tem lançamento — você está editando.</div>}
        {!exist ? <Loading /> : (
          <div className="entry">
            {embs.map((e, i) => {
              const q = Number(vals[e.id] || 0); const pr = precoDe(e); const p = pr.valor; const ops = opcoes(e); const f = fornDe(e);
              return (
                <div key={e.id} className="entryrow">
                  <span className="sz">{e.tamanho}<small>{brl(p)}/un{pr.antes ? <em className="warn"> · preço só a partir de {dataBR(pr.desde)}</em> : ''}</small>
                    {ops.length > 1 ? (
                      <select className="fornsel" value={f || ''} aria-label={`Fornecedor ${e.tamanho}`} onChange={(ev) => setForn({ ...forn, [e.id]: ev.target.value })}>
                        {ops.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.id === e.fornecedor_atual_id ? ' (atual)' : ''}</option>)}
                      </select>
                    ) : ops[0] ? <small className="fornname">{ops[0].nome}</small> : null}
                  </span>
                  <input type="number" inputMode="numeric" pattern="[0-9]*" min="0" placeholder="–" value={vals[e.id] ?? ''}
                    onChange={(ev) => setVals({ ...vals, [e.id]: ev.target.value })}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); const n = document.querySelectorAll('.entryrow input')[i + 1]; n ? n.focus() : ev.target.blur(); } }} />
                  <span className="sub">{q ? brl(q * p) : ''}</span>
                </div>
              );
            })}
          </div>
        )}
        <div className="totalbar"><span>{num(total.q)} embalagens</span><b>{brl(total.c)}</b></div>
        <p className="tiny muted">Deixe em branco o tamanho que não teve lançamento; 0 conta como lançado com zero. Cada tamanho usa um fornecedor só no dia (o atual vem marcado; troque no seletor se precisar).</p>
        <div className="row gap">
          <button className="btn primary big grow" disabled={busy || !exist || (!temAlgo && !Object.keys(exist || {}).length)} onClick={salvar}>{busy ? 'Salvando…' : 'Salvar dia'}</button>
          {exist && Object.keys(exist).length > 0 && <ConfirmButton disabled={busy} onConfirm={excluirDia} confirmText="Confirmar?">Apagar dia</ConfirmButton>}
        </div>
      </div>

      <div className="card">
        <h3>Dias lançados no mês</h3>
        {mesDias.length === 0 ? <p className="muted">Nenhum ainda.</p> : (
          <div className="daylist">
            {mesDias.map(([d, o]) => (
              <button key={d} className={'dayitem ' + (d === data ? 'on' : '')} onClick={() => setData(d)}>
                <b>{d.slice(8)}/{d.slice(5, 7)}</b><span>{num(o.q)} emb.</span><span>{brl(o.c)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <Toast msg={toast?.m} kind={toast?.k} onDone={() => setToast(null)} />
    </div>
  );
}

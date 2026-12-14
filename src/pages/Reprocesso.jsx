import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { useAuth } from '../auth';
import { hojeISO, loadCadastros, useAsync, errMsg } from '../data';
import { dataBR, ehDiaProducao, num } from '../calc';
import { Erro, Loading } from '../ui';

const vazio = () => ({ inicial: '', abastecimento: '', horario_abastecimento: '', sobra: '' });
const n = (v) => (v === '' || v == null ? 0 : Number(v));

export default function Reprocesso() {
  const { profile } = useAuth();
  const cad = useAsync(loadCadastros, []);
  const [data, setData] = useState(hojeISO());
  const [turno, setTurno] = useState(1);
  const [cab, setCab] = useState({ inicio: '', termino: '', colaborador: '' });
  const [itens, setItens] = useState({});
  const [reg, setReg] = useState(null);
  const [outros, setOutros] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [carregando, setCarregando] = useState(true);

  const emb = useMemo(() => (cad.data?.embalagens || []).filter((e) => e.ativo), [cad.data]);

  const carregar = async () => {
    setCarregando(true); setMsg(null);
    const { data: rs } = await supabase.from('descarte_reprocesso').select('*, itens:descarte_reprocesso_item(*)').eq('data', data);
    const atual = (rs || []).find((r) => r.turno === turno);
    const outro = (rs || []).find((r) => r.turno !== turno);
    setReg(atual || null);
    setCab({ inicio: atual?.inicio?.slice(0, 5) || '', termino: atual?.termino?.slice(0, 5) || '', colaborador: atual?.colaborador || profile?.full_name || '' });
    const m = {};
    for (const i of atual?.itens || []) m[i.embalagem_id] = { inicial: i.inicial, abastecimento: i.abastecimento || '', horario_abastecimento: i.horario_abastecimento || '', sobra: i.sobra };
    setItens(m);
    const o = {};
    for (const i of outro?.itens || []) o[i.embalagem_id] = i.utilizada;
    setOutros({ fin: outro?.finalizado, q: o, existe: !!outro });
    setCarregando(false);
  };
  useEffect(() => { if (cad.data) carregar(); /* eslint-disable-next-line */ }, [data, turno, cad.data]);

  const set = (id, k, v) => setItens((s) => ({ ...s, [id]: { ...(s[id] || vazio()), [k]: k === 'horario_abastecimento' ? v : v.replace(/\D/g, '') } }));
  const usada = (id) => { const i = itens[id]; if (!i || i.inicial === '') return null; return n(i.inicial) + n(i.abastecimento) - n(i.sobra); };
  const linhas = emb.filter((e) => itens[e.id] && itens[e.id].inicial !== '');
  const tot = linhas.reduce((t, e) => ({ ini: t.ini + n(itens[e.id].inicial), ab: t.ab + n(itens[e.id].abastecimento), so: t.so + n(itens[e.id].sobra), us: t.us + (usada(e.id) || 0) }), { ini: 0, ab: 0, so: 0, us: 0 });
  const negativos = linhas.filter((e) => usada(e.id) < 0);

  const salvar = async (finalizar) => {
    setMsg(null);
    if (!linhas.length) return setMsg({ t: 'bad', m: 'Preencha a quantidade inicial de pelo menos um tamanho.' });
    if (negativos.length) return setMsg({ t: 'bad', m: `A sobra está maior que o disponível em: ${negativos.map((e) => e.tamanho).join(', ')}.` });
    setBusy(true);
    try {
      const { data: r, error } = await supabase.from('descarte_reprocesso').upsert({
        data, turno, inicio: cab.inicio || null, termino: cab.termino || null,
        finalizado: finalizar ? true : reg?.finalizado || false, finalizado_em: finalizar ? new Date().toISOString() : reg?.finalizado_em || null, updated_at: new Date().toISOString(),
      }, { onConflict: 'data,turno' }).select().single();
      if (error) throw error;
      const rows = linhas.map((e) => ({ reprocesso_id: r.id, embalagem_id: e.id, inicial: n(itens[e.id].inicial), abastecimento: n(itens[e.id].abastecimento), sobra: n(itens[e.id].sobra) }));
      const del = emb.filter((e) => !linhas.includes(e)).map((e) => e.id);
      if (del.length) await supabase.from('descarte_reprocesso_item').delete().eq('reprocesso_id', r.id).in('embalagem_id', del);
      const { error: e2 } = await supabase.from('descarte_reprocesso_item').upsert(rows, { onConflict: 'reprocesso_id,embalagem_id' });
      if (e2) throw e2;
      if (finalizar || reg?.finalizado) {
        const { error: e3 } = await supabase.rpc('descarte_reprocesso_lancar', { p_data: data });
        if (e3) throw e3;
      }
      setMsg({ t: 'good', m: finalizar ? `${turno}º turno finalizado. Descarte de ${dataBR(data)} lançado.` : reg?.finalizado ? 'Alterações salvas e descarte do dia atualizado.' : 'Rascunho salvo. Finalize no fim do turno.' });
      await carregar();
    } catch (e) { setMsg({ t: 'bad', m: errMsg(e) }); }
    setBusy(false);
  };

  // sobra de ontem como sugestão de inicial (só quando a folha está vazia)
  const puxarSobra = async () => {
    const { data: rs } = await supabase.from('descarte_reprocesso').select('data,turno,itens:descarte_reprocesso_item(embalagem_id,inicial)').lt('data', data).order('data', { ascending: false }).order('turno', { ascending: false }).limit(1);
    const ult = rs?.[0];
    if (!ult) return setMsg({ t: 'ok', m: 'Não achei folha anterior.' });
    const m = {};
    for (const i of ult.itens) m[i.embalagem_id] = { ...vazio(), inicial: String(i.inicial) };
    setItens(m);
    setMsg({ t: 'ok', m: `Inicial preenchida com a quantidade inicial de ${dataBR(ult.data)} (${ult.turno}º turno). Confira e ajuste.` });
  };

  if (cad.error) return <Erro e={cad.error} />;
  if (!cad.data) return <div className="page"><Loading /></div>;
  return (
    <div className="page">
      <div className="pagehead"><div><h2>Controle de descarte · Reprocesso</h2><p className="muted tiny">Unidade Castanhal · SIF 4554</p></div></div>

      <div className="card">
        <div className="grid2">
          <label>Data<input type="date" value={data} max={hojeISO()} onChange={(e) => e.target.value && setData(e.target.value)} /><small className="muted">Data: {dataBR(data)}{(() => { const fer = (cad.data?.feriados || []).find((f) => f.data === data); return fer ? ` · feriado (${fer.descricao || ''})` : cad.data && !ehDiaProducao(data, cad.data.feriados.map((f) => f.data)) ? ' · sem produção' : ''; })()}</small></label>
          <label>Turno<select value={turno} onChange={(e) => setTurno(Number(e.target.value))}><option value={1}>1º turno</option><option value={2}>2º turno</option></select></label>
          <label>Início<input type="time" value={cab.inicio} onChange={(e) => setCab({ ...cab, inicio: e.target.value })} /></label>
          <label>Término<input type="time" value={cab.termino} onChange={(e) => setCab({ ...cab, termino: e.target.value })} /></label>
        </div>
        <p className="tiny muted" style={{ marginTop: 6 }}>Lançado por: <b>{reg?.colaborador || profile?.full_name || profile?.email}</b>{reg?.finalizado_em ? ` · finalizado em ${new Date(reg.finalizado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</p>
        {reg?.finalizado && <div className="alert good" style={{ marginTop: 8 }}>✔ Turno finalizado e lançado. Se corrigir algo, o descarte do dia é atualizado ao salvar.</div>}
      </div>

      {carregando ? <Loading /> : <>
        {emb.map((e) => {
          const i = itens[e.id] || vazio(); const u = usada(e.id);
          return (
            <div key={e.id} className="card rep">
              <div className="rephead"><b>{e.tamanho}</b><span className={'pill ' + (u < 0 ? 'alto' : '')}>{u == null ? '—' : `Utilizada: ${num(u)}`}</span></div>
              <div className="repgrid">
                <label>Inicial<input inputMode="numeric" value={i.inicial} onChange={(ev) => set(e.id, 'inicial', ev.target.value)} placeholder="0" /></label>
                <label>Abastecimento<input inputMode="numeric" value={i.abastecimento} onChange={(ev) => set(e.id, 'abastecimento', ev.target.value)} placeholder="0" /></label>
                <label>Sobra<input inputMode="numeric" value={i.sobra} onChange={(ev) => set(e.id, 'sobra', ev.target.value)} placeholder="0" /></label>
              </div>
            </div>
          );
        })}

        <div className="card">
          <h3>Total do {turno}º turno</h3>
          <div className="tablewrap"><table><tbody>
            <tr><td>Quantidade inicial</td><td className="r">{num(tot.ini)}</td></tr>
            <tr><td>Abastecimento</td><td className="r">{num(tot.ab)}</td></tr>
            <tr><td>Sobra</td><td className="r">{num(tot.so)}</td></tr>
            <tr><td><b>Quantidade utilizada</b></td><td className="r"><b>{num(tot.us)}</b></td></tr>
            {outros.existe && <tr><td className="muted">{turno === 1 ? '2º' : '1º'} turno (utilizada)</td><td className="r muted">{num(Object.values(outros.q).reduce((a, b) => a + b, 0))}</td></tr>}
          </tbody></table></div>
        </div>

        {msg && <div className={'alert ' + msg.t}>{msg.m}</div>}
        <div style={{ display: 'grid', gap: 8, marginBottom: 24 }}>
          {!reg && !linhas.length && <button className="btn" onClick={puxarSobra} disabled={busy}>↺ Usar a quantidade da folha anterior</button>}
          <button className="btn" onClick={() => salvar(false)} disabled={busy}>{busy ? 'Salvando…' : 'Salvar rascunho'}</button>
          {!reg?.finalizado && <button className="btn primary big" onClick={() => { if (window.confirm(`Finalizar o ${turno}º turno de ${dataBR(data)} e lançar ${num(tot.us)} embalagens no descarte?`)) salvar(true); }} disabled={busy}>✔ Finalizar turno e lançar</button>}
        </div>
      </>}
    </div>
  );
}

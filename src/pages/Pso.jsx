import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabase';
import { brl, dataBR, nomeMes, normalizarNome, num, plural, rateio, rateioTamanhoMotivo, resumoMotivo, totaisPorEmbalagem } from '../calc';
import { errMsg, hojeISO, loadCadastros, loadMes, useAsync } from '../data';
import { useAuth } from '../auth';
import { ConfirmButton, Erro, Loading, MesPicker, Toast, useMes } from '../ui';

export default function Pso() {
  const { isAdmin, podePso } = useAuth();
  // Quem pode escrever no PSO: admin ou quem tem a permissão 'pode_pso'.
  // Leitura só olha. O RLS do banco bloqueia a escrita de qualquer jeito.
  const podeEscrever = isAdmin || podePso;
  const [mes, setMes] = useMes();
  const [aba, setAba] = useState('lanc');
  const cad = useAsync(loadCadastros, []);
  const dados = useAsync(() => loadMes(mes), [mes]);
  const [toast, setToast] = useState(null);
  const dataPadrao = (m) => { const h = hojeISO(); if (h.startsWith(m)) return h; const [y, mm] = m.split('-').map(Number); const ult = `${m}-${String(new Date(y, mm, 0).getDate()).padStart(2, '0')}`; return ult < h ? ult : `${m}-01`; };
  const [f, setF] = useState(() => ({ corte: '', embalagem_id: '', motivo_id: '', quantidade: '1', data: dataPadrao(mes) }));
  useEffect(() => { setF((x) => ({ ...x, data: dataPadrao(mes) })); }, [mes]);
  const [busy, setBusy] = useState(false);
  const [tamTxt, setTamTxt] = useState('');

  const maps = useMemo(() => {
    if (!cad.data) return null;
    const emb = Object.fromEntries(cad.data.embalagens.map((e) => [e.id, e]));
    const mot = Object.fromEntries(cad.data.motivos.map((m) => [m.id, m]));
    return { emb, mot };
  }, [cad.data]);
  const rat = useMemo(() => (dados.data ? rateio(dados.data.pso, dados.data.diario, dados.data.psoHistorico || []) : []), [dados.data]);

  if (cad.error || dados.error) return <Erro e={cad.error || dados.error} />;
  if (!cad.data || !dados.data) return <Loading />;
  const { embalagens, motivos, cortes } = cad.data;
  // sugestão de tamanho: filtra pelo que foi digitado; o mais usado para a peça vem primeiro
  const usoCorte = {}; const usoGeral = {};
  (dados.data.pso || []).forEach((r) => { usoGeral[r.embalagem_id] = (usoGeral[r.embalagem_id] || 0) + 1; if (f.corte && (r.corte || '').trim().toLowerCase() === f.corte.trim().toLowerCase()) usoCorte[r.embalagem_id] = (usoCorte[r.embalagem_id] || 0) + 1; });
  const dig = tamTxt.replace(/\s/g, '').toLowerCase();
  const sugestoes = embalagens.filter((e) => e.ativo && (!dig || e.tamanho.replace(/\s/g, '').toLowerCase().includes(dig)))
    .sort((a, b) => (usoCorte[b.id] || 0) - (usoCorte[a.id] || 0) || (dig ? (b.tamanho.replace(/\s/g, '').toLowerCase().startsWith(dig) ? 1 : 0) - (a.tamanho.replace(/\s/g, '').toLowerCase().startsWith(dig) ? 1 : 0) : 0) || (usoGeral[b.id] || 0) - (usoGeral[a.id] || 0))
    .slice(0, dig || f.corte ? 6 : 0);
  const resumo = resumoMotivo(rat, motivos);
  const semRat = rat.semPso || [], semQ = semRat.reduce((s, x) => s + x.qtd, 0), semC = semRat.reduce((s, x) => s + x.custo, 0);
  const estRat = rat.estimados || [], estQ = estRat.reduce((s, x) => s + x.qtd, 0), estC = estRat.reduce((s, x) => s + x.custo, 0);
  const totOc = rat.length, totCusto = rat.reduce((s, r) => s + r.custoRateado, 0) + estC + semC, totPecas = rat.reduce((s, r) => s + Number(r.quantidade), 0);
  const tm = rateioTamanhoMotivo(rat, maps.emb, maps.mot);
  const totDesc = totaisPorEmbalagem(dados.data.diario);
  const semPso = embalagens.filter((e) => totDesc[e.id]?.qtd && !dados.data.pso.some((p) => p.embalagem_id === e.id));

  async function add(e) {
    e.preventDefault();
    // Trava de segurança na tela (o RLS do banco também só permite escrita de admin)
    if (!podeEscrever) { setToast({ m: 'Você não tem permissão para lançar ocorrências de PSO.', k: 'bad' }); return; }
    if (f.data && f.data.slice(0, 7) !== mes) { setToast({ m: `A data ${f.data.split('-').reverse().join('/')} é de outro mês. Troque o mês no topo ou corrija a data.`, k: 'bad' }); return; }
    if (!f.corte || !f.embalagem_id || !f.motivo_id || !(Number(f.quantidade) > 0)) { setToast({ m: 'Preencha corte, tamanho, motivo e quantidade.', k: 'bad' }); return; }
    setBusy(true);
    const ordem = Math.max(0, ...dados.data.pso.map((p) => p.ordem || 0)) + 1;
    const { error } = await supabase.from('descarte_pso').insert({ mes: (f.data ? f.data.slice(0, 7) : mes) + '-01', corte: normalizarNome(f.corte), embalagem_id: f.embalagem_id, motivo_id: f.motivo_id, quantidade: Number(f.quantidade), data: f.data || null, ordem });
    if (!error && !cortes.some((c) => c.nome.toLowerCase() === f.corte.trim().toLowerCase())) {
      await supabase.from('descarte_corte').insert({ nome: normalizarNome(f.corte) }); cad.reload();
    }
    setBusy(false);
    if (error) setToast({ m: errMsg(error), k: 'bad' });
    else { setToast({ m: 'Ocorrência lançada.' }); setF({ ...f, motivo_id: '', quantidade: '1' }); dados.reload(); }
  }
  async function del(id) {
    const { error } = await supabase.from('descarte_pso').delete().eq('id', id);
    if (error) setToast({ m: errMsg(error), k: 'bad' }); else dados.reload();
  }

  return (
    <div className="page">
      <div className="pagehead"><div><h2>PSO e Rateio</h2><p className="muted print-only">{nomeMes(mes)}</p></div><MesPicker value={mes} onChange={setMes} /></div>
      <div className="kpis three">
        <div className="kpi"><span>Ocorrências</span><b>{totOc}</b><small>{plural(totPecas, 'peça')} avaliada{totPecas === 1 ? '' : 's'}</small></div>
        <div className="kpi main"><span>Custo rateado</span><b>{brl(totCusto)}</b></div>
        <div className="kpi"><span>Principal motivo</span><b className="smallb">{[...resumo].sort((a, b) => b.custo - a.custo)[0]?.custo ? [...resumo].sort((a, b) => b.custo - a.custo)[0].motivo : '–'}</b></div>
      </div>
      {semPso.length > 0 && <div className="alert ok">Sem ocorrência PSO para: {semPso.map((e) => e.tamanho).join(', ')} — o descarte desses tamanhos aparece como “Sem classificação” no rateio, se também não houver histórico dos dias anteriores.</div>}

      <div className="seg wide no-print">
        {[['lanc', 'Lançamentos'], ['motivo', 'Por motivo'], ['tm', 'Tamanho × motivo'], ['rat', 'Rateio']].map(([k, l]) => <button key={k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>{l}</button>)}
      </div>

      {aba === 'lanc' && (
        <>
          <div className="card"><h3>Como funciona o rateio</h3>
            <p className="tiny wrap">O <b>custo amostrado</b> é só o valor das peças avaliadas no PSO (peças × preço da embalagem). O <b>custo rateado</b> é o descarte inteiro do mês distribuído entre as ocorrências, na proporção das peças de cada dia e tamanho — por isso ele é bem maior que o amostrado. Quantidades rateadas com casas decimais (ex.: 33,7) são <b>estimativas</b>, não contagens reais. Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno (menos de 30 peças) ou não existe; sem histórico, fica “Sem classificação”. <button className="link" onClick={() => setAba('rat')}>Ver o rateio detalhado</button></p>
          </div>
          {podeEscrever && (
            <form className="card psoform no-print" onSubmit={add}>
              <h3>Nova ocorrência</h3>
              <label>Corte avaliado<input list="cortes" value={f.corte} onChange={(e) => { const v = e.target.value; if (!v.trim()) { setTamTxt(''); setF({ ...f, corte: v, embalagem_id: '' }); } else setF({ ...f, corte: v }); }} placeholder="Ex.: Picanha" /></label>
              <datalist id="cortes">{cortes.filter((c) => c.ativo).map((c) => <option key={c.id} value={c.nome} />)}</datalist>
              <div className="grid2">
                <label>Tamanho<input value={tamTxt} inputMode="numeric" placeholder="Digite, ex.: 43" onChange={(e) => { const v = e.target.value; setTamTxt(v); const ex = embalagens.find((x) => x.ativo && x.tamanho.replace(/\s/g, '').toLowerCase() === v.replace(/\s/g, '').toLowerCase()); setF({ ...f, embalagem_id: ex ? ex.id : '' }); }} /></label>
                <label>Qtd. de peças<input type="number" inputMode="decimal" min="0" step="any" value={f.quantidade} onChange={(e) => setF({ ...f, quantidade: e.target.value })} /></label>
              </div>
              {!f.embalagem_id && sugestoes.length > 0 && <div className="chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '-4px 0 8px' }}>{sugestoes.map((e) => <button type="button" key={e.id} className="btn" style={{ padding: "6px 12px" }} onClick={() => { setF({ ...f, embalagem_id: e.id }); setTamTxt(e.tamanho); }}>{e.tamanho}</button>)}</div>}
              <label>Motivo / causa<select value={f.motivo_id} onChange={(e) => setF({ ...f, motivo_id: e.target.value })}><option value="">Escolha…</option>{motivos.filter((m) => m.ativo).map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>
              <label>Data da ocorrência <small className="muted">(já vem com hoje, mude se precisar)</small><input type="date" value={f.data} max={hojeISO()} onChange={(e) => setF({ ...f, data: e.target.value })} />{f.data && <small className="muted">Data: {dataBR(f.data)}</small>}</label>
              <button className="btn primary big" disabled={busy}>{busy ? 'Salvando…' : 'Lançar ocorrência'}</button>
            </form>
          )}
          <div className="card">
            <h3>Lançamentos de {nomeMes(mes)}</h3>
            {rat.length === 0 ? <p className="muted">Nenhuma ocorrência.</p> : (
              <div className="tablewrap"><table>
                <thead><tr><th>Corte</th><th>Tam.</th><th>Motivo</th><th className="r">Peças</th><th className="r">Custo amostrado</th>{podeEscrever && <th className="no-print" />}</tr></thead>
                <tbody>{rat.map((r) => (
                  <tr key={r.id}><td>{r.corte}{r.data && <small className="muted"> · {r.data.slice(8)}/{r.data.slice(5, 7)}</small>}</td><td className="nw">{maps.emb[r.embalagem_id]?.tamanho}</td><td>{maps.mot[r.motivo_id]?.nome}</td><td className="r">{num(r.quantidade)}</td><td className="r">{brl(r.quantidade * (maps.emb[r.embalagem_id]?.valor_unitario || 0))}</td>{podeEscrever && <td className="no-print"><ConfirmButton className="x" onConfirm={() => del(r.id)} confirmText="Excluir?" aria-label="Excluir">✕</ConfirmButton></td>}</tr>
                ))}</tbody>
                <tfoot><tr><td colSpan={3}>Total</td><td className="r">{num(totPecas)}</td><td className="r">{brl(rat.reduce((s, r) => s + r.quantidade * (maps.emb[r.embalagem_id]?.valor_unitario || 0), 0))}</td>{podeEscrever && <td className="no-print" />}</tr></tfoot>
              </table></div>
            )}
          </div>
        </>
      )}

      {aba === 'motivo' && (
        <div className="card"><h3>Resumo por motivo</h3><div className="tablewrap"><table>
          <thead><tr><th>Motivo / causa</th><th className="r">Total emb.</th><th className="r">Registrado</th><th className="r">Estimado</th><th className="r">Custo</th></tr></thead>
          <tbody>{[...resumo].sort((a, b) => b.qtd - a.qtd).map((r) => (
            <tr key={r.motivo} className={r.qtd ? '' : 'vazio'}><td>{r.motivo}<div className="bar"><i style={{ width: `${totCusto ? (r.custo / totCusto) * 100 : 0}%` }} /></div><small className="muted">{r.ocorrencias} ocorr. · {num(r.pecas)} peças PSO</small></td><td className="r">{num(r.qtd)}</td><td className="r">{num(r.qtdRegistrada)}</td><td className="r">{num(r.qtdEstimada)}</td><td className="r">{brl(r.custo)}</td></tr>
          ))}{semC > 0 && <tr><td><i>Sem classificação</i><div className="bar"><i style={{ width: `${totCusto ? (semC / totCusto) * 100 : 0}%` }} /></div></td><td className="r">{num(semQ)}</td><td className="r">–</td><td className="r">–</td><td className="r">{brl(semC)}</td></tr>}</tbody>
          <tfoot><tr><td>Total geral</td><td className="r">{num(resumo.reduce((s, r) => s + r.qtd, 0) + semQ)}</td><td className="r">{num(resumo.reduce((s, r) => s + r.qtdRegistrada, 0))}</td><td className="r">{num(estQ)}</td><td className="r">{brl(totCusto)}</td></tr></tfoot>
        </table></div><p className="tiny muted">Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe.</p></div>
      )}

      {aba === 'tm' && (
        <div className="card"><h3>Rateio por tamanho e motivo</h3><div className="tablewrap"><table>
          <thead><tr><th>Tamanho</th><th>Motivo</th><th className="r">Total</th><th className="r">Registrado</th><th className="r">Estimado</th><th className="r">Custo</th></tr></thead>
          <tbody>{tm.map((r, i) => <tr key={i}><td className="nw">{r.tamanho}</td><td>{r.motivo}</td><td className="r">{num(r.qtd)}</td><td className="r">{num(r.qtdRegistrada)}</td><td className="r">{num(r.qtdEstimada)}</td><td className="r">{brl(r.custo)}</td></tr>)}{semRat.map((x) => <tr key={'s' + x.embalagem_id}><td className="nw">{maps.emb[x.embalagem_id]?.tamanho}</td><td><i>Sem classificação</i></td><td className="r">{num(x.qtd)}</td><td className="r">–</td><td className="r">–</td><td className="r">{brl(x.custo)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={2}>Total</td><td className="r">{num(tm.reduce((s, r) => s + r.qtd, 0) + semQ)}</td><td className="r">{num(tm.reduce((s, r) => s + r.qtdRegistrada, 0))}</td><td className="r">{num(estQ)}</td><td className="r">{brl(totCusto)}</td></tr></tfoot>
        </table></div>
          <p className="tiny muted">“~” = quantidade rateada (estimativa, pode ter casas decimais). Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe.</p></div>
      )}

      {aba === 'rat' && (
        <div className="card"><h3>Rateio de descartes</h3>
          <p className="tiny muted wrap">Registrado = PSO do próprio dia (amostra menor que 30 peças só vale até esse limite). Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe; sem histórico, “Sem classificação”. Linhas sem data usam o rateio mensal. O total do mês é exato: registrado + estimado + sem classificação = custo total descartado.</p>
          <div className="tablewrap"><table>
            <thead><tr><th>Corte</th><th>Tam.</th><th>Motivo</th><th className="r">Registrado</th><th className="r">Estimado</th><th className="r">Custo</th></tr></thead>
            <tbody>{rat.filter((r) => r.qtdRegistrada > 0.001).map((r) => <tr key={r.id}><td>{r.corte}</td><td className="nw">{maps.emb[r.embalagem_id]?.tamanho}</td><td>{maps.mot[r.motivo_id]?.nome}</td><td className="r">{num(r.qtdRegistrada)}</td><td className="r">–</td><td className="r">{brl(r.custoRegistrado)}</td></tr>)}{estRat.map((x, i) => <tr key={'e' + i}><td>{x.corte} <small className="muted">(estimado)</small></td><td className="nw">{maps.emb[x.embalagem_id]?.tamanho}</td><td>{maps.mot[x.motivo_id]?.nome}</td><td className="r">–</td><td className="r">{num(x.qtd)}</td><td className="r">{brl(x.custo)}</td></tr>)}{semRat.map((x) => <tr key={'s' + x.embalagem_id}><td>—</td><td className="nw">{maps.emb[x.embalagem_id]?.tamanho}</td><td><i>Sem classificação</i></td><td className="r">–</td><td className="r">–</td><td className="r">{brl(x.custo)}</td></tr>)}</tbody>
            <tfoot><tr><td colSpan={3}>Total mensal</td><td className="r">{num(rat.reduce((s, r) => s + r.qtdRegistrada, 0))}</td><td className="r">{num(estQ)}</td><td className="r">{brl(totCusto)}</td></tr></tfoot>
          </table></div></div>
      )}
      <Toast msg={toast?.m} kind={toast?.k} onDone={() => setToast(null)} />
    </div>
  );
}

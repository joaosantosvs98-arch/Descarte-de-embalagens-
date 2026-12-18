import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MESES, brl, dataBR, diasProducao, monthRange, nomeMes, num, pad, pct, plural, rateio, relatorioDia, textoRelatorioDia } from '../calc';
import { loadCadastros, loadPeriodo, mesAtual, useAsync } from '../data';
import { Erro, Loading, MesPicker, useMes } from '../ui';
import IaPanel from './IaPanel';

const W = '#7a1c2c', W2 = '#c2475a', W3 = '#e3a2ad';
const k = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : num(v));
const shiftKey = (key, d) => { const [y, m] = key.split('-').map(Number); const dt = new Date(y, m - 1 + d, 1); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`; };
const curto = (key) => { const [y, m] = key.split('-').map(Number); return `${MESES[m - 1].slice(0, 3)}/${String(y).slice(2)}`; };
const normCorte = (s) => (s || '').trim().replace(/\s+/g, ' ');
const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

// Resumo de um mês: descarte diário + PSO (peças por corte e motivo, com rateio do custo)
function resumoMes(key, diario, pso, motMap) {
  const { nd } = monthRange(key);
  const d = diario.filter((r) => r.data.startsWith(key));
  const p = pso.filter((r) => r.mes.startsWith(key));
  const dias = Array.from({ length: nd }, (_, i) => ({ dia: i + 1, qtd: null, custo: null }));
  for (const r of d) {
    const o = dias[Number(r.data.slice(8, 10)) - 1];
    o.qtd = (o.qtd || 0) + Number(r.quantidade || 0);
    o.custo = (o.custo || 0) + Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  const lanc = dias.filter((x) => x.qtd !== null);
  const qtd = lanc.reduce((s, x) => s + x.qtd, 0), custo = lanc.reduce((s, x) => s + x.custo, 0);
  const hist = pso.filter((r) => r.data && r.data < `${key}-01`);
  const rat = rateio(p, d, hist);
  const motivos = {}, pecas = {};
  const add = (mn, corte, pe, qReg, cReg, qEst, cEst) => {
    const m = (motivos[mn] ||= { nome: mn, pecas: 0, emb: 0, custo: 0, embReg: 0, custoReg: 0, embEst: 0, custoEst: 0, embSem: 0, custoSem: 0 });
    m.pecas += pe; m.embReg += qReg; m.custoReg += cReg; m.embEst += qEst; m.custoEst += cEst;
    m.emb = m.embReg + m.embEst + m.embSem; m.custo = m.custoReg + m.custoEst + m.custoSem;
    const cn = normCorte(corte); if (!cn) return;
    const c = (pecas[cn.toLowerCase()] ||= { nome: cn, pecas: 0, emb: 0, custo: 0, embReg: 0, custoReg: 0, embEst: 0, custoEst: 0, motivos: {} });
    c.pecas += pe; c.embReg += qReg; c.custoReg += cReg; c.embEst += qEst; c.custoEst += cEst;
    c.emb = c.embReg + c.embEst; c.custo = c.custoReg + c.custoEst;
    const cm = (c.motivos[mn] ||= { nome: mn, pecas: 0, custo: 0, emb: 0 });
    cm.pecas += pe; cm.custo += cReg + cEst; cm.emb += qReg + qEst;
  };
  for (const r of rat) add(motMap[r.motivo_id]?.nome || '—', r.corte, Number(r.quantidade || 0), r.qtdRegistrada, r.custoRegistrado, 0, 0);
  for (const r of rat.estimados || []) add(motMap[r.motivo_id]?.nome || '—', r.corte, 0, 0, 0, r.qtd, r.custo);
  for (const x of rat.semPso || []) { const m = (motivos['Sem classificação'] ||= { nome: 'Sem classificação', pecas: 0, emb: 0, custo: 0, embReg: 0, custoReg: 0, embEst: 0, custoEst: 0, embSem: 0, custoSem: 0 }); m.embSem += x.qtd; m.custoSem += x.custo; m.emb = m.embReg + m.embEst + m.embSem; m.custo = m.custoReg + m.custoEst + m.custoSem; }
  const totPecas = rat.reduce((s, r) => s + Number(r.quantidade || 0), 0);
  return { key, dias, lanc, nDias: lanc.length, qtd, custo, motivos: Object.values(motivos), pecas: Object.values(pecas), totPecas, totRat: rat.reduce((s, r) => s + r.custoRegistrado, 0) + (rat.estimados || []).reduce((s, x) => s + x.custo, 0) + (rat.semPso || []).reduce((s, x) => s + x.custo, 0) };
}

function Seg({ value, onChange, opts, wide }) {
  return <div className={'seg no-print' + (wide ? ' wide' : '')}>{opts.map(([v, l]) => <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

function Delta({ a, b, inverse = true }) {
  if (!b) return <span className="muted">–</span>;
  const v = a / b - 1;
  const bad = inverse ? v > 0.005 : v < -0.005, good = inverse ? v < -0.005 : v > 0.005;
  return <span className={'pill ' + (bad ? 'alto' : good ? 'baixo' : 'normal')}>{v > 0 ? '▲' : v < 0 ? '▼' : '●'} {pct(v, 0)}</span>;
}

// Lista de barras horizontais (melhor no celular que gráfico com nomes longos)
function Ranking({ rows, val, fmt, sub, onPick, open, detail }) {
  const max = Math.max(0, ...rows.map(val));
  const tot = rows.reduce((s, r) => s + val(r), 0);
  return rows.map((r, i) => (
    <div key={r.nome} className="rank" onClick={onPick ? () => onPick(open === r.nome ? null : r.nome) : undefined} style={{ cursor: onPick ? 'pointer' : 'default' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <span><b>{i + 1}º</b> {r.nome}</span>
        <b className="nw">{fmt(val(r))} <small className="muted">{num(tot ? (val(r) / tot) * 100 : 0, 0)}%</small></b>
      </div>
      <div className="bar big"><i style={{ width: `${max ? (val(r) / max) * 100 : 0}%` }} /></div>
      {sub && <small className="muted">{sub(r)}</small>}
      {open === r.nome && detail && <div className="rankdet">{detail(r)}</div>}
    </div>
  ));
}

export default function Analise() {
  const [mes, setMes] = useMes();
  const qs = new URLSearchParams(window.location.search);
  const [visao, setVisao] = useState(qs.get('visao') || 'dias');
  const [met, setMet] = useState('qtd');
  const [nMeses, setNMeses] = useState(6);
  const [open, setOpen] = useState(null);
  // Data do dia em "Um dia": um único estado ISO (YYYY-MM-DD). O dia
  // escolhido nunca é trocado silenciosamente: se não tem lançamento,
  // a tela mostra "sem lançamento" em vez de pular para outro dia.
  const [diaISO, setDiaISO] = useState(qs.get('dia') ? `${mes}-${pad(Number(qs.get('dia')))}` : null);
  const [copiadoS, setCopiadoS] = useState(false);
  const [cmpA, setCmpA] = useState(null), [cmpB, setCmpB] = useState(null);
  const de = shiftKey(mes, -(Math.max(nMeses, 12) - 1));
  const cad = useAsync(loadCadastros, []);
  const dados = useAsync(() => loadPeriodo(de, mes), [de, mes]);

  const motMap = useMemo(() => Object.fromEntries((cad.data?.motivos || []).map((m) => [m.id, m])), [cad.data]);
  const meses = useMemo(() => {
    if (!dados.data || !cad.data) return null;
    const out = {};
    for (let i = 0; i < Math.max(nMeses, 12); i++) { const kk = shiftKey(de, i); out[kk] = resumoMes(kk, dados.data.diario, dados.data.pso, motMap); }
    return out;
  }, [dados.data, cad.data, de, nMeses, motMap]);

  if (cad.error || dados.error) return <Erro e={cad.error || dados.error} />;
  const isQ = met === 'qtd';
  const head = (
    <div className="pagehead"><div><h2>Análise</h2><p className="muted print-only">Descarte de embalagens · {nomeMes(mes)}</p></div><MesPicker value={mes} onChange={setMes} /></div>
  );
  if (!meses) return <div className="page">{head}<Loading /></div>;
  const R = meses[mes];
  const fmtV = (v) => (isQ ? num(v) : brl(v));
  const tip = (v) => [isQ ? `${num(v)} embalagens` : brl(v), ''];

  // ---- Dias
  const dChart = R.dias.map((d) => ({ dia: d.dia, v: isQ ? d.qtd : d.custo, sem: SEM[new Date(`${mes}-${pad(d.dia)}T12:00`).getDay()] }));
  const mediaDia = R.nDias ? (isQ ? R.qtd : R.custo) / R.nDias : 0;
  const topDias = [...R.lanc].sort((a, b) => (isQ ? b.qtd - a.qtd : b.custo - a.custo)).slice(0, 5);
  const porSemana = SEM.map((s, i) => {
    const l = R.lanc.filter((d) => new Date(`${mes}-${pad(d.dia)}T12:00`).getDay() === i);
    return { nome: s, n: l.length, v: l.length ? l.reduce((t, d) => t + (isQ ? d.qtd : d.custo), 0) / l.length : 0 };
  }).filter((x) => x.n);

  // ---- Motivos / Peças
  const valMP = (r) => (isQ ? r.pecas : r.custo);
  const fmtMP = (v) => (isQ ? plural(v, 'peça') : brl(v));
  const mot = [...R.motivos].sort((a, b) => (isQ ? b.emb - a.emb : b.custo - a.custo));
  const pec = [...R.pecas].sort((a, b) => valMP(b) - valMP(a));
  const principal = (c) => Object.values(c.motivos).sort((a, b) => (isQ ? b.pecas - a.pecas || b.custo - a.custo : b.custo - a.custo))[0];

  // ---- Tamanhos (mês até o momento)
  const tamRows = (() => {
    const t = {};
    for (const r of dados.data.diario) {
      if (!r.data.startsWith(mes)) continue;
      const e = cad.data.embalagens.find((x) => x.id === r.embalagem_id);
      const o = (t[r.embalagem_id] ||= { nome: e?.tamanho || '?', qtd: 0, custo: 0, dias: new Set() });
      o.qtd += Number(r.quantidade || 0); o.custo += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
      if (Number(r.quantidade || 0)) o.dias.add(r.data);
    }
    return Object.values(t).filter((o) => o.qtd).sort((a, b) => (isQ ? b.qtd - a.qtd : b.custo - a.custo));
  })();
  const ultimoLanc = R.lanc.length ? `${pad(R.lanc[R.lanc.length - 1].dia)}/${mes.slice(5, 7)}` : '';

  // ---- Um dia
  const embMap = Object.fromEntries(cad.data.embalagens.map((e) => [e.id, e]));
  const fMap = Object.fromEntries((cad.data.fornecedores || []).map((f) => [f.id, f]));
  const diaEscolhido = diaISO && diaISO.startsWith(mes)
    ? diaISO
    : (R.lanc.length ? `${mes}-${pad(R.lanc[R.lanc.length - 1].dia)}` : null);
  const diaNum = diaEscolhido ? Number(diaEscolhido.slice(8, 10)) : null;
  const temLancamento = diaNum != null && R.dias[diaNum - 1]?.qtd != null;
  let D = null;
  if (temLancamento) {
    const iso = diaEscolhido;
    const diaAtivo = diaNum;
    const linhas = dados.data.diario.filter((r) => r.data === iso);
    const tam = cad.data.embalagens.map((e) => {
      const l = linhas.filter((r) => r.embalagem_id === e.id);
      if (!l.length) return null;
      const q = l.reduce((t, r) => t + Number(r.quantidade || 0), 0), c = l.reduce((t, r) => t + Number(r.quantidade || 0) * Number(r.valor_unitario || 0), 0);
      return { id: e.id, tamanho: e.tamanho, q, c, unit: q ? c / q : 0, forn: [...new Set(l.map((r) => fMap[r.fornecedor_id]?.nome || '—'))].join(' / ') };
    }).filter(Boolean);
    const q = tam.reduce((t, x) => t + x.q, 0), c = tam.reduce((t, x) => t + x.c, 0);
    const psoMes = dados.data.pso.filter((p) => p.mes && p.mes.startsWith(mes));
    const psoDia = psoMes.filter((p) => p.data === iso);
    // peça que mais voltou: real se houver PSO com data do dia, senão estimada
    let pecaReal = null;
    if (psoDia.length) {
      const g = {};
      for (const p of psoDia) { const cn = normCorte(p.corte), ck = cn.toLowerCase(), mn = motMap[p.motivo_id]?.nome || '—'; const o = (g[ck] ||= { nome: cn, pecas: 0, mot: {} }); o.pecas += Number(p.quantidade); o.mot[mn] = (o.mot[mn] || 0) + Number(p.quantidade); }
      const t = Object.values(g).sort((a, b) => b.pecas - a.pecas)[0];
      const [mn, mq] = Object.entries(t.mot).sort((a, b) => b[1] - a[1])[0];
      pecaReal = { nome: t.nome, pecas: t.pecas, motivo: mn, motPecas: mq };
    }
    const dow = new Date(`${iso}T12:00`).getDay();
    const mesmoDow = R.lanc.filter((x) => new Date(`${mes}-${pad(x.dia)}T12:00`).getDay() === dow && x.dia !== diaAtivo);
    const ord = [...R.lanc].sort((a, b) => b.custo - a.custo).findIndex((x) => x.dia === diaAtivo) + 1;
    const RD = relatorioDia(iso, dados.data.diario.filter((r) => r.data.startsWith(mes)), psoMes, cad.data.embalagens, motMap, fMap, dados.data.pso.filter((p) => p.data && p.data < `${mes}-01`));
    D = { iso, dow, tam, q, c, pecaReal, pecasEst: RD.pecas, RD, motivos: RD.motivos, psoDia, ord,
      mDow: mesmoDow.length ? mesmoDow.reduce((t, x) => t + x.custo, 0) / mesmoDow.length : null };
  }

  const [copiado, setCopiado] = [copiadoS, setCopiadoS];
  const textoDia = () => D && textoRelatorioDia(D.RD, { media: R.nDias ? R.custo / R.nDias : null, nomeDia: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][D.dow] });
  const pdfDia = async (imprimir = false) => {
    if (!D) return;
    const win = imprimir ? window.open('', '_blank') : null;
    const { gerarPdfDia, nomePdfDia } = await import('../pdfDia');
    const doc = gerarPdfDia(D.RD, { media: R.custo / R.nDias, mediaQ: R.qtd / R.nDias, nDias: R.nDias, posicao: D.ord, acumulado: R.lanc.filter((x) => x.dia <= diaNum).reduce((t, x) => t + x.custo, 0) });
    const nome = nomePdfDia(D.iso);
    if (imprimir) { doc.setProperties({ title: nome }); doc.autoPrint(); const u = doc.output('bloburl'); if (win) win.location.href = u; else window.location.href = u; return; }
    const file = new File([doc.output('blob')], nome, { type: 'application/pdf' });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: nome }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    doc.save(nome);
  };
  const compartilhar = async (t) => {
    try { if (navigator.share) { await navigator.share({ text: t }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(t); setCopiado(true); setTimeout(() => setCopiado(false), 4000); } catch { window.open('https://wa.me/?text=' + encodeURIComponent(t), '_blank'); }
  };

  // ---- Meses
  const prodDe = (k) => { const [yy, mm] = k.split('-').map(Number); return diasProducao(yy, mm, monthRange(k).nd, (cad.data?.feriados || []).filter((f) => f.data.startsWith(k)).map((f) => f.data)); };
  const prodMesSel = prodDe(mes);
  const lista = Array.from({ length: nMeses }, (_, i) => meses[shiftKey(mes, -(nMeses - 1) + i)]);
  const mChart = lista.map((m) => ({ mes: curto(m.key), v: isQ ? m.qtd : m.custo, cur: m.key === mes }));
  const comDados = Object.values(meses).filter((m) => m.nDias).map((m) => m.key).sort();
  const A = meses[cmpA && meses[cmpA] ? cmpA : shiftKey(mes, -1)] , B = meses[cmpB && meses[cmpB] ? cmpB : mes];
  const top = (arr, f) => [...arr].sort((a, b) => f(b) - f(a))[0];
  // Totais só levam variação com os dois meses fechados: um mês incompleto
  // (poucos dias lançados) sempre parece menor que um mês cheio.
  const ambosFechados = A.key < mesAtual() && B.key < mesAtual();
  const linhasCmp = [
    ['Embalagens descartadas', A.qtd, B.qtd, num, ambosFechados],
    ['Custo do descarte', A.custo, B.custo, brl, ambosFechados],
    ['Dias lançados', A.nDias, B.nDias, num, ambosFechados],
    ['Média/dia (embalagens)', A.nDias ? A.qtd / A.nDias : 0, B.nDias ? B.qtd / B.nDias : 0, (v) => num(v, 1)],
    ['Média/dia (R$)', A.nDias ? A.custo / A.nDias : 0, B.nDias ? B.custo / B.nDias : 0, brl],
    ['Peças que voltaram (PSO)', A.totPecas, B.totPecas, num, ambosFechados],
  ];
  const optsMes = Array.from({ length: Math.max(nMeses, 12) }, (_, i) => shiftKey(mes, -i));

  return (
    <div className="page">
      {head}
      <Seg value={visao} onChange={(v) => { setVisao(v); setOpen(null); }} wide opts={[['dia', 'Um dia'], ['dias', 'Dias'], ['motivos', 'Motivos'], ['pecas', 'Peças'], ['tamanhos', 'Tamanhos'], ['meses', 'Meses'], ['ia', '🤖 IA']]} />
      {visao !== 'ia' && <Seg value={met} onChange={setMet} opts={[['qtd', 'Quantidade'], ['rs', 'Valor (R$)']]} />}
      {visao === 'ia' && <IaPanel mes={mes} cad={cad.data} dados={dados.data} />}

      {visao === 'dia' && (<>
        <div className="card no-print">
          <label>Escolha o dia<input type="date" value={diaEscolhido || ''} min={`${mes}-01`} max={monthRange(mes).last} onChange={(e) => { const v = e.target.value; if (!v) return; if (v.slice(0, 7) !== mes) setMes(v.slice(0, 7)); setDiaISO(v); }} /></label>
          <p className="tiny muted">Data selecionada: {diaEscolhido ? `${dataBR(diaEscolhido)} (${['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][new Date(diaEscolhido + 'T12:00').getDay()]})` : 'nenhuma'}</p>
          <div className="chips">{R.lanc.map((x) => <button key={x.dia} className={'chip ' + (x.dia === diaNum ? 'on' : '') + (x.custo > (R.custo / R.nDias) * 1.15 ? ' hi' : '')} onClick={() => { setDiaISO(`${mes}-${pad(x.dia)}`); setOpen(null); }}>{x.dia}</button>)}</div>
          {diaEscolhido && !temLancamento && <p className="tiny muted">Dia {diaNum} não tem lançamento neste mês.</p>}
        </div>
        {!D ? <div className="card empty">Nenhum lançamento {diaEscolhido ? `no dia ${dataBR(diaEscolhido)}` : `em ${nomeMes(mes)}`}.{R.lanc.length > 0 && <> <button className="btn sm" onClick={() => setDiaISO(`${mes}-${pad(R.lanc[R.lanc.length - 1].dia)}`)}>Ver o último dia lançado (dia {R.lanc[R.lanc.length - 1].dia})</button></>}</div> : <>
        <div className="card no-print"><h3>Relatório do dia</h3>
          <p className="tiny muted">Resumo com embalagens, motivos e valores para mandar ao encarregado.</p>
          <div className="actions">
            <button className="btn primary" onClick={() => pdfDia()}>📄 PDF do dia</button>
            <button className="btn" onClick={() => pdfDia(true)}>🖨 Imprimir</button>
          </div>
        </div>
        <p className="print-only"><b>Relatório diário de descarte de embalagens</b> · Mercúrio Alimentos · PCP</p>
        <h3 style={{ margin: '4px 2px 10px' }}>{SEM[D.dow]}, {D.iso.split('-').reverse().join('/')}</h3>
        <div className="kpis">
          <div className="kpi main"><span>Custo do dia</span><b>{brl(D.c)}</b><small>{pct(D.c / (R.custo / R.nDias) - 1, 0)} vs média do mês</small></div>
          <div className="kpi"><span>Embalagens</span><b>{num(D.q)}</b><small>média {num(R.qtd / R.nDias, 0)}/dia</small></div>
          <div className={'kpi ' + (D.ord <= 3 ? 'badk' : '')}><span>Posição no mês</span><b>{D.ord}º</b><small>de {R.nDias} dias (1º = mais caro)</small></div>
          <div className="kpi"><span>Média das {SEM[D.dow]}s</span><b>{D.mDow == null ? '–' : brl(D.mDow)}</b><small>{D.mDow == null ? `sem outras ${SEM[D.dow]}s lançadas no mês` : `outras ${SEM[D.dow]}s do mês`}</small></div>
        </div>

        <div className="card"><h3>Peça que mais voltou no dia</h3>
          {D.pecaReal ? (
            <div className="hlpeca"><b>{D.pecaReal.nome}</b><span>{num(D.pecaReal.pecas)} peças · motivo principal: <b>{D.pecaReal.motivo}</b> ({num(D.pecaReal.motPecas)} pç)</span><small className="muted">Lançado no PSO com a data deste dia.</small></div>
          ) : D.pecasEst.length ? (
            <div className="hlpeca"><b>{D.pecasEst[0].nome}</b><span>~{num(D.pecasEst[0].q)} embalagens · {brl(D.pecasEst[0].c)} · motivo principal: <b>{D.pecasEst[0].top?.nome}</b></span><small className="muted">Estimado pela média dos dias anteriores (sem PSO com a data deste dia).</small></div>
          ) : <p className="muted">Sem classificação para os tamanhos usados neste dia.</p>}
          {D.pecasEst.length > 1 && <>
            <p className="tiny muted" style={{ marginTop: 10 }}>Outras peças do dia (estimado), toque para ver os motivos:</p>
            <Ranking rows={D.pecasEst.slice(0, 8)} val={(r) => (isQ ? r.q : r.c)} fmt={(v) => (isQ ? `${num(v)} emb.` : brl(v))} open={open} onPick={setOpen}
              sub={(r) => `Motivo principal: ${r.top?.nome}`}
              detail={(r) => <table><tbody>{Object.values(r.mot).sort((a, b) => b.c - a.c).map((m) => <tr key={m.nome}><td>{m.nome}</td><td className="r">{num(m.q)} emb.</td><td className="r">{brl(m.c)}</td></tr>)}</tbody></table>} />
          </>}
        </div>
        <div className="card"><h3>Por tamanho</h3>
          <div className="tablewrap"><table>
            <thead><tr><th>Tamanho</th><th className="r">Qtd</th><th className="r">R$ unit.</th><th className="r">Custo</th><th className="r">%</th></tr></thead>
            <tbody>{[...D.tam].sort((a, b) => b.c - a.c).map((t) => <tr key={t.id}><td className="nw">{t.tamanho}<div className="tiny muted">{t.forn}</div></td><td className="r">{num(t.q)}</td><td className="r">{brl(t.unit)}</td><td className="r">{brl(t.c)}</td><td className="r">{num(D.c ? (t.c / D.c) * 100 : 0, 0)}%</td></tr>)}</tbody>
            <tfoot><tr><td>Total</td><td className="r">{num(D.q)}</td><td /><td className="r">{brl(D.c)}</td><td className="r">100%</td></tr></tfoot>
          </table></div>
        </div>
        <div className="card"><h3>Motivos do dia</h3>
          <div className="tablewrap"><table>
            <thead><tr><th>Motivo</th><th className="r">Embal.</th><th className="r">Valor</th><th className="r">%</th></tr></thead>
            <tbody>{D.motivos.map((m) => <tr key={m.nome}><td>{m.nome}<div className="tiny muted">registrado {num(m.qReg || 0)} · estimado {num(m.qEst || 0)}{m.qSem ? ` · sem classificação ${num(m.qSem)}` : ''}{m.pecas > 0 ? ` · ${plural(m.pecas, 'peça')} no PSO` : ''}</div></td><td className="r">{num(m.q)}</td><td className="r">{brl(m.c)}</td><td className="r">{num(D.c ? (m.c / D.c) * 100 : 0, 0)}%</td></tr>)}</tbody>
            <tfoot><tr><td>Total</td><td className="r">{num(D.q)}</td><td className="r">{brl(D.c)}</td><td className="r">100%</td></tr></tfoot>
          </table></div>
          <p className="tiny muted">Registrado {num(D.RD.qReg || 0)} · estimado {num(D.RD.qEst || 0)}{D.RD.qSem ? ` · sem classificação ${num(D.RD.qSem)}` : ''} embalagens. Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe.</p>
        </div>
        {D.psoDia.length > 0 && <div className="card"><h3>PSO lançado neste dia</h3>
          <div className="tablewrap"><table>
            <thead><tr><th>Peça</th><th>Tam.</th><th>Motivo</th><th className="r">Peças</th></tr></thead>
            <tbody>{D.psoDia.map((p) => <tr key={p.id}><td>{p.corte}</td><td className="nw">{embMap[p.embalagem_id]?.tamanho}</td><td>{motMap[p.motivo_id]?.nome}</td><td className="r">{num(p.quantidade)}</td></tr>)}</tbody>
          </table></div>
        </div>}
      </>}</>)}
      {visao === 'dias' && (R.nDias === 0 ? <div className="card empty">Nenhum lançamento em {nomeMes(mes)}.</div> : <>
        <div className="kpis three">
          <div className="kpi main"><span>{isQ ? 'Embalagens no mês' : 'Custo no mês'}</span><b>{fmtV(isQ ? R.qtd : R.custo)}</b></div>
          <div className="kpi"><span>Média por dia</span><b>{isQ ? num(mediaDia, 1) : brl(mediaDia)}</b><small>{R.nDias} dias lançados</small></div>
          <div className="kpi badk"><span>Pior dia</span><b>Dia {topDias[0].dia}</b><small>{fmtV(isQ ? topDias[0].qtd : topDias[0].custo)}</small></div>
        </div>
        <div className="card chartcard">
          <h3>{isQ ? 'Embalagens descartadas por dia' : 'Custo do descarte por dia'}</h3>
          <div className="chart"><ResponsiveContainer>
            <BarChart data={dChart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#eee" vertical={false} />
              <XAxis dataKey="dia" tick={{ fontSize: 11 }} interval={1} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={k} width={48} />
              <Tooltip formatter={tip} labelFormatter={(l) => `Dia ${l} (${dChart[l - 1]?.sem})`} />
              <Bar dataKey="v" radius={[3, 3, 0, 0]} cursor="pointer" onClick={(d) => { if (d?.v != null) { setDiaISO(`${mes}-${pad(d.dia)}`); setVisao('dia'); } }}>{dChart.map((d) => <Cell key={d.dia} fill={d.v > mediaDia * 1.15 ? W : d.v !== null && d.v < mediaDia * 0.85 ? W3 : W2} />)}</Bar>
            </BarChart>
          </ResponsiveContainer></div>
          <p className="tiny muted" style={{ paddingLeft: 6 }}>Toque numa barra para abrir o dia. Escura = 15% acima da média · clara = 15% abaixo.</p>
        </div>
        <div className="card"><h3>5 piores dias</h3>
          <div className="tablewrap"><table>
            <thead><tr><th>Dia</th><th className="r">Embalagens</th><th className="r">Custo</th><th className="r">vs média</th></tr></thead>
            <tbody>{topDias.map((d) => <tr key={d.dia} style={{ cursor: 'pointer' }} onClick={() => { setDiaISO(`${mes}-${pad(d.dia)}`); setVisao('dia'); }}><td>{pad(d.dia)}/{mes.slice(5)} <small className="muted">{SEM[new Date(`${mes}-${pad(d.dia)}T12:00`).getDay()]}</small></td><td className="r">{num(d.qtd)}</td><td className="r">{brl(d.custo)}</td><td className="r">{pct((isQ ? d.qtd : d.custo) / mediaDia - 1, 0)}</td></tr>)}</tbody>
          </table></div>
        </div>
        <div className="card"><h3>Média por dia da semana</h3>
          <Ranking rows={porSemana} val={(r) => r.v} fmt={(v) => (isQ ? num(v, 0) : brl(v))} sub={(r) => `${r.n} ${r.n === 1 ? 'dia' : 'dias'} lançados`} />
        </div>
      </>)}

      {visao === 'motivos' && (mot.length === 0 ? <div className="card empty">Nenhuma ocorrência de PSO em {nomeMes(mes)}.</div> : <>
        <div className="card"><h3>Motivos · {isQ ? 'embalagens descartadas' : 'custo'}</h3>
          <Ranking rows={mot} val={(r) => (isQ ? r.emb : r.custo)} fmt={(v) => (isQ ? `${num(v)} emb.` : brl(v))}
            sub={(r) => r.nome === 'Sem classificação' ? 'Sem PSO do dia e sem histórico anterior para estimar' : `registrado ${num(r.embReg || 0)} · estimado ${num(r.embEst || 0)} emb. · ${num(r.pecas)} peças no PSO`} />
        </div>
        <p className="tiny muted">Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe.</p>
      </>)}

      {visao === 'pecas' && (pec.length === 0 ? <div className="card empty">Nenhuma ocorrência de PSO em {nomeMes(mes)}.</div> : <>
        <div className="kpis three">
          <div className="kpi main"><span>Peça que mais volta</span><b className="smallb">{pec[0].nome}</b><small>{fmtMP(valMP(pec[0]))}</small></div>
          <div className="kpi"><span>Motivo principal dela</span><b className="smallb">{principal(pec[0])?.nome}</b><small>{isQ ? `${num(principal(pec[0])?.pecas)} de ${num(pec[0].pecas)} peças` : brl(principal(pec[0])?.custo)}</small></div>
          <div className="kpi"><span>Peças que voltaram</span><b>{num(R.totPecas)}</b><small>{pec.length} cortes diferentes</small></div>
        </div>
        <div className="card"><h3>Peças que mais voltam</h3>
          <p className="tiny muted">Toque numa peça para ver todos os motivos.</p>
          <Ranking rows={pec} val={valMP} fmt={fmtMP} open={open} onPick={setOpen}
            sub={(r) => { const p = principal(r); return `Motivo principal: ${p?.nome} (${isQ ? `${num(p?.pecas)} pç` : brl(p?.custo)})`; }}
            detail={(r) => (
              <table><tbody>{Object.values(r.motivos).sort((a, b) => b.pecas - a.pecas || b.custo - a.custo).map((m) => (
                <tr key={m.nome}><td>{m.nome}</td><td className="r">{num(m.pecas)} pç</td><td className="r">{brl(m.custo)}</td></tr>
              ))}</tbody></table>
            )} />
        </div>
      </>)}

      {visao === 'tamanhos' && (tamRows.length === 0 ? <div className="card empty">Nenhum lançamento em {nomeMes(mes)}.</div> : <>
        <div className="kpis three">
          <div className="kpi main"><span>Embalagens no mês</span><b>{num(R.qtd)}</b><small>até {ultimoLanc} · {R.nDias} dias lançados</small></div>
          <div className="kpi"><span>Custo no mês</span><b>{brl(R.custo)}</b><small>{tamRows.length} tamanhos</small></div>
          <div className="kpi"><span>Tamanho que mais descarta</span><b className="smallb">{tamRows[0].nome}</b><small>{isQ ? `${num(tamRows[0].qtd)} un` : brl(tamRows[0].custo)}</small></div>
        </div>
        <div className="card"><h3>Por tamanho de embalagem · {isQ ? 'quantidade' : 'valor'} no mês até {ultimoLanc}</h3>
          <Ranking rows={tamRows} val={(r) => (isQ ? r.qtd : r.custo)} fmt={(v) => (isQ ? `${num(v)} un` : brl(v))}
            sub={(r) => isQ ? `${brl(r.custo)} · média ${num(R.nDias ? r.qtd / R.nDias : 0, 1)} un/dia` : `${num(r.qtd)} un · ${brl(r.qtd ? r.custo / r.qtd : 0)} cada`} />
        </div>
        <div className="card"><div className="tablewrap"><table>
          <thead><tr><th>Tamanho</th><th className="r">Qtd</th><th className="r">Média/dia</th><th className="r">Custo</th></tr></thead>
          <tbody>{tamRows.map((r) => <tr key={r.nome}><td className="nw">{r.nome}</td><td className="r">{num(r.qtd)}</td><td className="r">{num(R.nDias ? r.qtd / R.nDias : 0, 1)}</td><td className="r">{brl(r.custo)}</td></tr>)}</tbody>
          <tfoot><tr><td>Total</td><td className="r">{num(R.qtd)}</td><td className="r">{num(R.nDias ? R.qtd / R.nDias : 0, 1)}</td><td className="r">{brl(R.custo)}</td></tr></tfoot>
        </table></div></div>
      </>)}

      {visao === 'meses' && <>
        <Seg value={nMeses} onChange={setNMeses} opts={[[3, '3 meses'], [6, '6 meses'], [12, '12 meses']]} />
        {R.nDias > 0 && R.nDias < prodMesSel && <div className="alert ok">Mês incompleto: {R.nDias} de {prodMesSel} dias de produção lançados em {nomeMes(mes)}. Compare pela <b>média/dia</b>, não pelo total — o total de um mês incompleto sempre parece menor que o de um mês cheio.</div>}
        <div className="card chartcard">
          <h3>{isQ ? 'Embalagens descartadas por mês' : 'Custo do descarte por mês'}</h3>
          <div className="chart"><ResponsiveContainer>
            <BarChart data={mChart} margin={{ top: 18, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#eee" vertical={false} />
              <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={k} width={48} />
              <Tooltip formatter={tip} />
              <Bar dataKey="v" radius={[4, 4, 0, 0]}>
                {mChart.map((d) => <Cell key={d.mes} fill={d.cur ? W : W3} />)}
                <LabelList dataKey="v" position="top" formatter={(v) => (v ? k(v) : '')} style={{ fontSize: 10, fill: '#555' }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer></div>
        </div>
        <div className="card"><h3>Mês a mês</h3>
          <div className="tablewrap"><table>
            <thead><tr><th>Mês</th><th className="r">Embal.</th><th className="r">Custo</th><th className="r">Dias</th><th className="r">Média/dia</th><th className="r">vs anterior</th></tr></thead>
            <tbody>{[...lista].reverse().map((m) => {
              const ant = meses[shiftKey(m.key, -1)];
              const md = m.nDias ? (isQ ? m.qtd : m.custo) / m.nDias : 0, ma = ant?.nDias ? (isQ ? ant.qtd : ant.custo) / ant.nDias : 0;
              return <tr key={m.key} className={m.nDias ? '' : 'vazio'}><td className="nw">{curto(m.key)}{m.nDias > 0 && m.nDias < prodDe(m.key) && <small className="muted"> · incompleto</small>}</td><td className="r">{m.nDias ? num(m.qtd) : '–'}</td><td className="r">{m.nDias ? brl(m.custo) : '–'}</td><td className="r">{m.nDias || '–'}</td><td className="r">{m.nDias ? (isQ ? num(md, 1) : brl(md)) : '–'}</td><td className="r">{m.nDias && ma ? <Delta a={md} b={ma} /> : '–'}</td></tr>;
            })}</tbody>
          </table></div>
          <p className="tiny muted">"vs anterior" compara a média por dia, para não punir mês com menos dias lançados.</p>
        </div>

        <div className="card"><h3>Comparar dois meses</h3>
          <div className="grid2 no-print">
            <label>Mês A<select value={A.key} onChange={(e) => setCmpA(e.target.value)}>{optsMes.map((o) => <option key={o} value={o}>{nomeMes(o)}{comDados.includes(o) ? '' : ' (sem dados)'}</option>)}</select></label>
            <label>Mês B<select value={B.key} onChange={(e) => setCmpB(e.target.value)}>{optsMes.map((o) => <option key={o} value={o}>{nomeMes(o)}{comDados.includes(o) ? '' : ' (sem dados)'}</option>)}</select></label>
          </div>
          <div className="tablewrap"><table>
            <thead><tr><th /><th className="r">{curto(A.key)}</th><th className="r">{curto(B.key)}</th><th className="r">Variação</th></tr></thead>
            <tbody>
              {linhasCmp.map(([l, a, b, f, inv]) => <tr key={l}><td>{l}</td><td className="r">{A.nDias ? f(a) : '–'}</td><td className="r">{B.nDias ? f(b) : '–'}</td><td className="r">{A.nDias && B.nDias && inv !== false ? <Delta a={b} b={a} /> : '–'}</td></tr>)}
              <tr><td>Motivo principal</td><td className="r tiny">{top(A.motivos, (r) => r.pecas)?.nome || '–'}</td><td className="r tiny">{top(B.motivos, (r) => r.pecas)?.nome || '–'}</td><td /></tr>
              <tr><td>Peça que mais voltou</td><td className="r tiny">{top(A.pecas, (r) => r.pecas)?.nome || '–'}</td><td className="r tiny">{top(B.pecas, (r) => r.pecas)?.nome || '–'}</td><td /></tr>
            </tbody>
          </table></div>
          {(!A.nDias || !B.nDias) && <p className="tiny muted">Um dos meses ainda não tem lançamentos. A comparação completa aparece quando os dois tiverem dados.</p>}
          {ambosFechados
            ? <p className="tiny muted">Os dois meses estão fechados, então a variação dos totais também aparece.</p>
            : <p className="tiny muted">A variação dos totais só aparece com os dois meses fechados: um mês incompleto não é comparável com um mês cheio. Enquanto isso, compare pela média/dia.</p>}
        </div>
      </>}
    </div>
  );
}

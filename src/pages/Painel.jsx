import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { brl, evolucao, nomeMes, num, pct, rateio, resumoMotivo, totaisPorEmbalagem, totaisPorFornecedor } from '../calc';
import { loadCadastros, loadMes, useAsync } from '../data';
import { Erro, Loading, MesPicker, useMes } from '../ui';

const W = '#7a1c2c', W2 = '#c2475a', GOLD = '#d08a2c', GRAY = '#9a8f91';
const k = (v) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : num(v));

function Kpi({ label, value, sub, tone }) {
  return <div className={'kpi ' + (tone || '')}><span>{label}</span><b>{value}</b>{sub && <small>{sub}</small>}</div>;
}

export default function Painel() {
  const [mes, setMes] = useMes();
  const [met, setMet] = useState('qtd');
  const isQ = met === 'qtd';
  const cad = useAsync(loadCadastros, []);
  const dados = useAsync(() => loadMes(mes), [mes]);
  const ev = useMemo(() => (cad.data && dados.data ? evolucao(mes, dados.data.diario, cad.data.feriados.map((f) => f.data)) : null), [cad.data, dados.data, mes]);

  if (cad.error || dados.error) return <Erro e={cad.error || dados.error} />;
  const loading = !ev;
  const tot = dados.data ? totaisPorEmbalagem(dados.data.diario) : {};
  const totF = dados.data ? totaisPorFornecedor(dados.data.diario) : {};
  const fMap = Object.fromEntries((cad.data?.fornecedores || []).map((f) => [f.id, f]));
  const fNome = (id) => fMap[id]?.nome || 'Sem fornecedor';
  const fornIds = Object.keys(totF).sort((a, b) => totF[b].custo - totF[a].custo);
  const multi = fornIds.length > 1;
  // fornecedores usados por tamanho e por dia no mês
  const fPorTam = {}; const fPorDia = {};
  for (const r of dados.data?.diario || []) {
    (fPorTam[r.embalagem_id] ||= new Set()).add(r.fornecedor_id || '—');
    (fPorDia[Number(r.data.slice(8, 10))] ||= new Set()).add(r.fornecedor_id || '—');
  }
  const nomes = (set) => [...(set || [])].map(fNome).join(' / ');
  const sinal = { alto: ['▲ Acima da média', 'bad'], baixo: ['▼ Abaixo da média', 'good'], normal: ['● Na média', 'ok'] };
  const tend = { piorando: ['▲ Piorando', 'bad'], melhorando: ['▼ Melhorando', 'good'], estavel: ['● Estável', 'ok'] };
  const ratPainel = cad.data && dados.data ? rateio(dados.data.pso, dados.data.diario, dados.data.psoHistorico || []) : null;
  const resumoPainel = ratPainel ? resumoMotivo(ratPainel, cad.data.motivos) : [];
  const top3 = resumoPainel.filter((r) => r.custo > 0).sort((a, b) => b.custo - a.custo || b.ocorrencias - a.ocorrencias).slice(0, 3);
  const totMot = resumoPainel.reduce((s, r) => s + r.custo, 0) + (ratPainel?.semPso || []).reduce((s, x) => s + x.custo, 0);
  const chart = (() => {
    if (!ev) return null;
    if (!isQ) return ev.tabela.map((d) => ({ dia: d.dia, v: d.custo, mm3: d.mm3, acumulado: d.acumulado, ritmo: d.ritmo }));
    const fator = ev.media && ev.dias ? ev.emb / ev.dias / ev.media : 0;
    let acum = 0; const vistos = [];
    return ev.tabela.map((d) => {
      if (d.emb !== null) { acum += d.emb; vistos.push(d.emb); }
      const mm3 = d.emb !== null ? vistos.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, vistos.length) : null;
      return { dia: d.dia, v: d.emb, mm3, acumulado: d.acumulado === null ? null : acum, ritmo: d.ritmo * fator };
    });
  })();
  const fmtC = (v) => (isQ ? `${num(v, 0)} embalagens` : brl(v));
  const mediaC = isQ ? (ev?.dias ? ev.emb / ev.dias : 0) : ev?.media;

  return (
    <div className="page">
      <div className="pagehead">
        <div><h2>Evolução do Mês</h2><p className="muted print-only">Descarte de embalagens · {nomeMes(mes)}</p></div>
        <MesPicker value={mes} onChange={setMes} />
      </div>
      {loading ? <Loading /> : ev.dias === 0 ? (
        <div className="card empty">Nenhum lançamento em {nomeMes(mes)}.</div>
      ) : (
        <>
          <div className="actions no-print">
            <button className="btn" onClick={async () => (await import('../export')).exportarMes(mes, cad.data, dados.data)}>⬇ Excel</button>
            <button className="btn" onClick={() => window.print()}>🖨 Imprimir</button>
            <a className="btn" href={`/analise?mes=${mes}&visao=dia${ev?.ultimo ? `&dia=${ev.ultimo.dia}` : ''}`}>📄 Relatório do dia</a>
          </div>

          <div className="alerts">
            {ev.ultimo && <div className={'alert ' + sinal[ev.sinalUltimo][1]}><b>Dia {ev.ultimo.dia}:</b> {brl(ev.ultimo.custo)} — {sinal[ev.sinalUltimo][0]} ({pct(ev.vsMedia)} vs média)</div>}
            <div className={'alert ' + (ev.dias >= 10 ? tend[ev.sinalTend][1] : 'ok')}><b>Tendência:</b> {ev.dias >= 10 ? `${tend[ev.sinalTend][0]} (${pct(ev.tendencia)}, últimos 5 dias vs 5 anteriores)` : 'precisa de pelo menos 10 dias lançados'}</div>
          </div>

          <div className="kpis">
            <Kpi label="Custo acumulado" value={brl(ev.custo)} tone="main" />
            <Kpi label="Embalagens descartadas" value={num(ev.emb)} />
            <Kpi label="Dias lançados" value={`${ev.dias} de ${ev.prodMes}`} sub={`${ev.restantes} dias de produção restantes`} />
            <Kpi label="Média por dia" value={brl(ev.media)} />
            <Kpi label="Pior dia" value={`Dia ${ev.pior.dia}`} sub={brl(ev.pior.custo)} tone="badk" />
            <Kpi label="Melhor dia" value={`Dia ${ev.melhor.dia}`} sub={brl(ev.melhor.custo)} tone="goodk" />
            <Kpi label="Projeção fim do mês" value={brl(ev.projCusto)} sub={`${num(ev.projEmb)} embalagens · ${ev.prodMes} dias de produção`} tone="main2" />
          </div>

          <div className="card">
            <h3>3 principais motivos</h3>
            {top3.length === 0 ? <p className="muted">Nenhuma ocorrência de PSO lançada em {nomeMes(mes)}.</p> : top3.map((r, i) => (
              <div key={r.motivo} style={{ padding: '6px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span><b>{i + 1}º</b> {r.motivo}</span><b className="nw">{brl(r.custo)}</b></div>
                <div className="bar"><i style={{ width: `${totMot ? (r.custo / totMot) * 100 : 0}%` }} /></div>
                <small className="muted">{num(totMot ? (r.custo / totMot) * 100 : 0, 1)}% do custo · registrado {num(r.qtdRegistrada)} · estimado {num(r.qtdEstimada)} emb.</small>
              </div>
            ))}
          </div>

          <div className="seg no-print">{[['qtd', 'Quantidade'], ['rs', 'Valor (R$)']].map(([v, l]) => <button key={v} className={met === v ? 'on' : ''} onClick={() => setMet(v)}>{l}</button>)}</div>

          <div className="card chartcard">
            <h3>{isQ ? 'Embalagens por dia' : 'Custo diário'} × média móvel (3 dias)</h3>
            <div className="chart"><ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#eee" vertical={false} />
                <XAxis dataKey="dia" tick={{ fontSize: 11 }} interval={1} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={k} width={48} />
                <Tooltip formatter={(v, n) => [fmtC(v), n]} labelFormatter={(l) => `Dia ${l}`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="v" name={isQ ? 'Embalagens do dia' : 'Custo do dia'} fill={W2} radius={[3, 3, 0, 0]} />
                <Line dataKey="mm3" name="Média móvel 3 dias" stroke={W} strokeWidth={2.5} dot={false} connectNulls />
                <ReferenceLine y={mediaC} stroke={GOLD} strokeDasharray="5 4" label={{ value: 'média', fontSize: 10, fill: GOLD, position: 'insideTopRight' }} />
              </ComposedChart>
            </ResponsiveContainer></div>
          </div>

          <div className="card chartcard">
            <h3>Acumulado × ritmo projetado ({isQ ? 'embalagens' : 'R$'})</h3>
            <div className="chart"><ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="#eee" vertical={false} />
                <XAxis dataKey="dia" tick={{ fontSize: 11 }} interval={1} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={k} width={48} />
                <Tooltip formatter={(v, n) => [fmtC(v), n]} labelFormatter={(l) => `Dia ${l}`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line dataKey="ritmo" name="Ritmo projetado" stroke={GRAY} strokeDasharray="6 4" strokeWidth={2} dot={false} />
                <Line dataKey="acumulado" name="Acumulado real" stroke={W} strokeWidth={3} dot={{ r: 2 }} connectNulls={false} />
              </ComposedChart>
            </ResponsiveContainer></div>
          </div>

          <div className="card">
            <h3>Custo por fornecedor</h3>
            <div className="tablewrap"><table>
              <thead><tr><th>Fornecedor</th><th className="r">Qtd</th><th className="r">R$ médio/un</th><th className="r">Custo</th><th className="r">%</th></tr></thead>
              <tbody>
                {fornIds.map((id) => (
                  <tr key={id}><td>{fNome(id)}<div className="bar"><i style={{ width: `${ev.custo ? (totF[id].custo / ev.custo) * 100 : 0}%` }} /></div></td><td className="r">{num(totF[id].qtd)}</td><td className="r">{totF[id].qtd ? brl(totF[id].custo / totF[id].qtd) : '–'}</td><td className="r">{brl(totF[id].custo)}</td><td className="r">{num(ev.custo ? (totF[id].custo / ev.custo) * 100 : 0, 1)}%</td></tr>
                ))}
              </tbody>
              {multi && <tfoot><tr><td>Total</td><td className="r">{num(ev.emb)}</td><td className="r">{ev.emb ? brl(ev.custo / ev.emb) : '–'}</td><td className="r">{brl(ev.custo)}</td><td className="r">100%</td></tr></tfoot>}
            </table></div>
          </div>

          <div className="card">
            <h3>Por tamanho de embalagem</h3>
            <div className="tablewrap"><table>
              <thead><tr><th>Tamanho</th><th>Fornecedor</th><th className="r">Qtd</th><th className="r">Média/dia</th><th className="r">R$ unit.</th><th className="r">Custo</th><th className="r">Custo/dia</th><th className="r">%</th></tr></thead>
              <tbody>
                {cad.data.embalagens.filter((e) => tot[e.id]).map((e) => (
                  <tr key={e.id}><td className="nw">{e.tamanho}</td><td className="tiny">{nomes(fPorTam[e.id])}</td><td className="r">{num(tot[e.id].qtd)}</td><td className="r">{ev.dias ? num(tot[e.id].qtd / ev.dias, 1) : '–'}</td><td className="r">{tot[e.id].qtd ? brl(tot[e.id].custo / tot[e.id].qtd) : brl(e.valor_unitario)}</td><td className="r">{brl(tot[e.id].custo)}</td><td className="r">{ev.dias ? brl(tot[e.id].custo / ev.dias) : '–'}</td><td className="r">{num((tot[e.id].custo / ev.custo) * 100, 1)}%</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total</td><td /><td className="r">{num(ev.emb)}</td><td className="r">{ev.dias ? num(ev.emb / ev.dias, 1) : '–'}</td><td /><td className="r">{brl(ev.custo)}</td><td className="r">{ev.dias ? brl(ev.media) : '–'}</td><td className="r">100%</td></tr></tfoot>
            </table></div>
            <p className="tiny muted">Média/dia e Custo/dia = total do mês ÷ dias lançados ({ev.dias}). R$ unit. = preço médio pago no mês.</p>
          </div>

          <div className="card">
            <h3>Dia a dia</h3>
            <div className="tablewrap"><table className="daily">
              <thead><tr><th>Dia</th><th className="r">Emb.</th><th className="r">Custo</th><th className="r">Acumulado</th><th className="r">MM 3d</th><th className="r">vs média</th><th>Sinal</th><th className="r">Ritmo proj. (acum.)</th>{multi && <th>Fornecedor</th>}</tr></thead>
              <tbody>
                {ev.tabela.map((d) => (
                  <tr key={d.dia} className={d.custo === null ? (d.producao ? 'vazio' : 'folga') : ''}>
                    <td>{d.dia}{!d.producao && <small className="muted"> {d.feriado ? 'fer' : new Date(mes + '-' + String(d.dia).padStart(2, '0') + 'T12:00').getDay() === 6 ? 'sáb' : 'dom'}</small>}</td>
                    <td className="r">{d.emb === null ? '' : num(d.emb)}</td>
                    <td className="r">{d.custo === null ? '' : brl(d.custo)}</td>
                    <td className="r">{d.acumulado === null ? '' : brl(d.acumulado)}</td>
                    <td className="r">{d.mm3 === null ? '' : brl(d.mm3)}</td>
                    <td className="r">{d.vs === null ? '' : pct(d.vs, 0)}</td>
                    <td>{d.sinal && <span className={'pill ' + d.sinal}>{d.sinal === 'alto' ? '▲ Alto' : d.sinal === 'baixo' ? '▼ Baixo' : '● Normal'}</span>}</td>
                    <td className="r muted">{brl(d.ritmo)}</td>
                    {multi && <td className="tiny nw">{nomes(fPorDia[d.dia])}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
            <p className="tiny muted">“Ritmo proj. (acum.)” = custo que o mês teria acumulado até aquele dia se todos os dias fossem iguais à média (média/dia × dias de produção até o dia). É um valor acumulado, não o custo de um único dia.</p>
          </div>
        </>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, fetchAll } from '../supabase';
import { brl, dataBR, nomeMes, num } from '../calc';
import { useAsync } from '../data';
import { Erro, Loading } from '../ui';

async function load() {
  const [d, p] = await Promise.all([
    fetchAll(() => supabase.from('descarte_diario').select('data,quantidade,valor_unitario').order('data')),
    fetchAll(() => supabase.from('descarte_pso').select('mes,quantidade').order('mes')),
  ]);
  const g = {};
  for (const r of d) {
    const k = r.data.slice(0, 7);
    const o = (g[k] ||= { mes: k, custo: 0, emb: 0, dias: new Set(), pso: 0 });
    o.custo += r.quantidade * r.valor_unitario; o.emb += r.quantidade; o.dias.add(r.data);
  }
  for (const r of p) { const k = r.mes.slice(0, 7); (g[k] ||= { mes: k, custo: 0, emb: 0, dias: new Set(), pso: 0 }).pso += 1; }
  return Object.values(g).map((o) => ({ ...o, dias: o.dias.size, media: o.dias.size ? o.custo / o.dias.size : 0 })).sort((a, b) => b.mes.localeCompare(a.mes));
}

async function loadDias(mes) {
  const rows = await fetchAll(() => supabase.from('descarte_diario').select('data,quantidade,valor_unitario').gte('data', mes + '-01').lte('data', mes + '-31').order('data'));
  const g = {};
  for (const r of rows) {
    const o = (g[r.data] ||= { data: r.data, emb: 0, custo: 0 });
    o.emb += Number(r.quantidade || 0); o.custo += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  return Object.values(g).sort((a, b) => b.data.localeCompare(a.data));
}

export default function Historico() {
  const h = useAsync(load, []);
  const nav = useNavigate();
  const [filtro, setFiltro] = useState('');
  const [expandido, setExpandido] = useState(null);
  const [diasMes, setDiasMes] = useState({});
  const [carregandoDias, setCarregandoDias] = useState(false);
  if (h.error) return <Erro e={h.error} />;
  if (!h.data) return <Loading />;
  const max = Math.max(1, ...h.data.map((m) => m.media));
  const visiveis = h.data.filter((m) => !filtro || nomeMes(m.mes).toLowerCase().includes(filtro.toLowerCase()) || m.mes.includes(filtro));

  const alternar = async (mes) => {
    if (expandido === mes) { setExpandido(null); return; }
    setExpandido(mes);
    if (!diasMes[mes]) {
      setCarregandoDias(true);
      try { const d = await loadDias(mes); setDiasMes((s) => ({ ...s, [mes]: d })); } finally { setCarregandoDias(false); }
    }
  };
  const irPainel = (mes) => { localStorage.setItem('descarte-mes', mes); nav('/?mes=' + mes); };
  const exportar = () => {
    const linhas = [['Mês', 'Embalagens', 'Custo (R$)', 'Dias lançados', 'Média/dia (R$)']];
    for (const m of visiveis) linhas.push([nomeMes(m.mes), m.emb, m.custo.toFixed(2).replace('.', ','), m.dias, m.media.toFixed(2).replace('.', ',')]);
    const csv = linhas.map((l) => l.join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'historico-descarte.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="page narrow">
      <h2>Histórico por mês</h2>
      <div className="row gap" style={{ marginBottom: 10 }}>
        <input placeholder="Filtrar por mês (ex.: dezembro)" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ flex: 1 }} />
        <button className="btn" onClick={exportar}>⬇ CSV</button>
      </div>
      {visiveis.length === 0 && <div className="card empty">Nenhum mês encontrado para esse filtro.</div>}
      {visiveis.map((m, i) => {
        const ant = h.data[i + 1];
        const var_ = ant && ant.media ? m.media / ant.media - 1 : null;
        const aberto = expandido === m.mes;
        return (
          <div key={m.mes} className="card mescard">
            <div className="row between"><b className="cap">{nomeMes(m.mes)}</b><b>{brl(m.custo)}</b></div>
            <div className="bar"><i style={{ width: `${(m.media / max) * 100}%` }} /></div>
            <div className="row between tiny muted"><span>{num(m.emb)} embalagens · {m.dias} dias · {m.pso} ocorrências PSO</span><span>média {brl(m.media)}/dia{var_ !== null && <b className={var_ > 0 ? 'tbad' : 'tgood'}> {var_ > 0 ? '▲' : '▼'} {Math.abs(var_ * 100).toFixed(0)}%</b>}</span></div>
            <div className="row gap" style={{ marginTop: 8 }}>
              <button className="btn sm" onClick={() => alternar(m.mes)}>{aberto ? 'Recolher dias' : 'Ver dias do mês'}</button>
              <button className="btn sm" onClick={() => irPainel(m.mes)}>Ver no Painel →</button>
            </div>
            {aberto && (
              <div style={{ marginTop: 10 }}>
                {carregandoDias && !diasMes[m.mes] ? <Loading /> : (diasMes[m.mes] || []).length === 0 ? <p className="muted tiny">Sem dias lançados neste mês.</p> : (
                  <div className="tablewrap"><table>
                    <thead><tr><th>Dia</th><th className="r">Embalagens</th><th className="r">Custo</th></tr></thead>
                    <tbody>{diasMes[m.mes].map((d) => <tr key={d.data}><td>{dataBR(d.data)}</td><td className="r">{num(d.emb)}</td><td className="r">{brl(d.custo)}</td></tr>)}</tbody>
                  </table></div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

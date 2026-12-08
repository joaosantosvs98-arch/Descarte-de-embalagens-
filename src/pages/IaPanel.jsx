import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { montarContextoIA, PROMPT_IA } from '../iaResumo';
import { nomeMes } from '../calc';

const shift = (key, n) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const NOTA = { 'ótimo': 'good', bom: 'good', 'atenção': 'ok', 'crítico': 'bad' };

// Markdown simples (### títulos, **negrito**, listas)
function Md({ t }) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = esc(t || '')
    .replace(/^### (.*)$/gm, '<h4>$1</h4>').replace(/^## (.*)$/gm, '<h4>$1</h4>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^-{3,}$/gm, '').replace(/^\s*[-*] (.*)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`)
    .replace(/\n{2,}/g, '<br/>');
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}

const IAS = [['auto', 'Automático'], ['gemini', 'Gemini'], ['groq', 'Groq']];
const iaSalva = () => { try { return localStorage.getItem('descarte_ia_escolha') || 'auto'; } catch { return 'auto'; } };

async function chamar(body) {
  const { data, error } = await supabase.functions.invoke('descarte-ia', { body: { ...body, ia: iaSalva() } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); msg = j.erro || msg; } catch { /* */ }
    throw new Error(msg);
  }
  if (!data?.ok) throw new Error(data?.erro || 'A IA não respondeu.');
  return data;
}

export default function IaPanel({ mes, cad, dados }) {
  const [reg, setReg] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [rodando, setRodando] = useState('');
  const [erro, setErro] = useState('');
  const [ia, setIa] = useState(iaSalva);
  const escolherIa = (v) => { setIa(v); try { localStorage.setItem('descarte_ia_escolha', v); } catch { /* */ } };

  useEffect(() => {
    let vivo = true; setCarregando(true); setReg(null); setErro('');
    supabase.from('descarte_ia').select('*').eq('mes', `${mes}-01`).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => { if (vivo) { setReg(data?.[0] || null); setCarregando(false); } });
    return () => { vivo = false; };
  }, [mes]);

  const analisar = async () => {
    setErro(''); setRodando('analise');
    try {
      const ant = shift(mes, -1);
      const pega = (k) => ({ key: k, diario: dados.diario.filter((r) => r.data.startsWith(k)), pso: dados.pso.filter((p) => String(p.mes).startsWith(k)) });
      const contexto = montarContextoIA([pega(ant), pega(mes)], cad);
      const r = await chamar({ prompt: PROMPT_IA, contexto });
      const { data, error } = await supabase.from('descarte_ia').insert({ mes: `${mes}-01`, modelo: r.modelo, analise: r.analise }).select().single();
      setReg(error ? { mes, modelo: r.modelo, analise: r.analise, created_at: new Date().toISOString() } : data);
    } catch (e) { setErro(e.message); }
    setRodando('');
  };

  const buscarSolucoes = async () => {
    setErro(''); setRodando('solucoes');
    try {
      const a = reg.analise;
      const problemas = (a.causas_provaveis || []).map((c) => `${c.motivo}${c.causa ? ` (causa provável: ${c.causa})` : ''}`).slice(0, 5);
      const r = await chamar({ acao: 'solucoes', problemas, contexto_curto: `Frigorífico bovino, setor de desossa e reprocesso, sacos termoencolhíveis a vácuo. ${a.manchete || ''}` });
      const solucoes = { texto: r.texto, fontes: r.fontes, internet: r.internet, modelo: r.modelo, em: new Date().toISOString() };
      if (reg.id) await supabase.from('descarte_ia').update({ solucoes }).eq('id', reg.id);
      setReg({ ...reg, solucoes });
    } catch (e) { setErro(e.message); }
    setRodando('');
  };

  if (carregando) return <div className="card empty">Carregando…</div>;
  const a = reg?.analise;
  const quando = reg ? new Date(reg.created_at).toLocaleString('pt-BR', { timeZone: 'America/Belem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return <>
    <div className="card no-print">
      <h3>🤖 Análise com IA · {nomeMes(mes)}</h3>
      <p className="tiny muted">A IA lê o descarte e o PSO deste mês e do anterior, e aponta causas, ações e economia estimada. Leva cerca de 1 minuto.</p>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <span className="tiny muted">IA:</span>
        {IAS.map(([v, rot]) => <button key={v} type="button" className={'btn' + (ia === v ? ' primary' : '')} style={{ padding: '4px 12px', minHeight: 36 }} disabled={!!rodando} onClick={() => escolherIa(v)}>{rot}</button>)}
      </div>
      {ia === 'auto' && <p className="tiny muted" style={{ marginTop: 4 }}>Automático: tenta o Gemini e, se falhar, usa a Groq.</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn primary" disabled={!!rodando} onClick={analisar}>{rodando === 'analise' ? 'Analisando… (~1 min)' : a ? '↻ Nova análise' : 'Analisar o mês'}</button>
        {a && <button className="btn" disabled={!!rodando} onClick={buscarSolucoes}>{rodando === 'solucoes' ? 'Pesquisando…' : '🔎 Buscar soluções'}</button>}
      </div>
      {erro && <div className="alert bad" style={{ marginTop: 10 }}>{erro}</div>}
      {reg && <p className="tiny muted" style={{ marginTop: 6 }}>Última análise: {quando} · {reg.modelo}</p>}
    </div>

    {a && <>
      <div className={'alert ' + (NOTA[a.nota_mes] || 'ok')}><b>{(a.nota_mes || '').toUpperCase()}</b> · {a.manchete}</div>

      {!!a.numeros_chave?.length && <div className="card"><h3>Números-chave</h3>
        {a.numeros_chave.map((n, i) => <div key={i} className="rank"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{n.rotulo}</span><b className="nw">{n.valor}</b></div><small className="muted">{n.comparacao}</small></div>)}
      </div>}

      {!!a.achados?.length && <div className="card"><h3>O que a IA achou</h3>
        {a.achados.map((x, i) => <div key={i} className="rank"><b>{i + 1}. {x.titulo}</b><div className="tiny">{x.detalhe}</div><small className="muted">{x.evidencia}</small></div>)}
      </div>}

      {!!a.acoes?.length && <div className="card"><h3>Ações sugeridas</h3>
        {a.acoes.map((x, i) => <div key={i} className="rank"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{x.prioridade || i + 1}. {x.acao}</b><span className="pill baixo nw">{x.economia_estimada_mes}</span></div><div className="tiny muted">{x.responsavel_sugerido} · {x.conta}</div></div>)}
      </div>}

      {!!a.causas_provaveis?.length && <div className="card"><h3>Causas prováveis</h3>
        {a.causas_provaveis.map((x, i) => <div key={i} className="rank"><b>{x.motivo}</b><div className="tiny">{x.causa}</div><small className="muted">Onde verificar: {x.onde_verificar}</small></div>)}
      </div>}

      {reg.solucoes && <div className="card"><h3>🔎 Soluções sugeridas</h3>
        {!reg.solucoes.internet && <p className="tiny muted">A busca no Google precisa de plano pago na chave do Gemini. Estas soluções vêm do conhecimento da própria IA.</p>}
        <Md t={reg.solucoes.texto} />
        {!!reg.solucoes.fontes?.length && <><p className="tiny muted" style={{ marginTop: 8 }}>Fontes:</p><ul className="tiny">{reg.solucoes.fontes.map((f, i) => <li key={i}><a href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a></li>)}</ul></>}
      </div>}

      {!!a.alertas?.length && <div className="card"><h3>Alertas</h3><ul className="tiny">{a.alertas.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {!!a.qualidade_dos_dados?.length && <div className="card"><h3>Falhas nos dados</h3><ul className="tiny">{a.qualidade_dos_dados.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {!!a.perguntas_para_o_time?.length && <div className="card"><h3>Perguntas para o time</h3><ul className="tiny">{a.perguntas_para_o_time.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      <p className="tiny muted">A IA pode errar. Confira os números antes de tomar decisão.</p>
    </>}
  </>;
}

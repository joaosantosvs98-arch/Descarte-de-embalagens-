import { useState } from 'react';
import { supabase } from '../supabase';
import { brl, dataBR, normalizarNome, normalizarTamanho, precoVigente } from '../calc';
import { errMsg, hojeISO, loadCadastros, useAsync } from '../data';
import { useAuth } from '../auth';
import { ConfirmButton, Erro, Loading, Toast } from '../ui';

function Lista({ titulo, itens, campos, camposAdd, tabela, isAdmin, reload, setToast, novo, onSaved, idKey = 'id', ativo = true }) {
  const [edit, setEdit] = useState(null);
  const [add, setAdd] = useState(novo);
  const [busca, setBusca] = useState('');
  const cAdd = camposAdd || campos;
  // Nomes são normalizados ao salvar (capitalização, acentos, "43x55" -> "43 × 55")
  const norm = (c, v) => c.k === 'tamanho' ? normalizarTamanho(v) : c.k === 'nome' ? normalizarNome(v) : v;
  const visiveis = itens.filter((i) => !busca || campos.some((c) => String(i[c.k] ?? '').toLowerCase().includes(busca.toLowerCase())));
  async function salvar(row) {
    const patch = Object.fromEntries(campos.map((c) => [c.k, c.num ? Number(String(row[c.k]).replace(',', '.')) : norm(c, row[c.k])]));
    const old = itens.find((i) => i[idKey] === row.__k);
    const { error } = await supabase.from(tabela).update(patch).eq(idKey, row.__k);
    if (error) return setToast({ m: errMsg(error), k: 'bad' });
    setEdit(null); setToast({ m: 'Salvo.' });
    onSaved && (await onSaved(old, { ...row, ...patch }));
    reload();
  }
  async function incluir(e) {
    e.preventDefault();
    const row = Object.fromEntries(cAdd.map((c) => [c.k, c.num ? Number(String(add[c.k]).replace(',', '.')) : norm(c, add[c.k])]));
    if (cAdd.some((c) => c.req && !add[c.k])) return setToast({ m: 'Preencha os campos.', k: 'bad' });
    if (tabela !== 'descarte_feriado' && 'ordem' in (itens[0] || {})) row.ordem = Math.max(0, ...itens.map((i) => i.ordem || 0)) + 1;
    const { error } = await supabase.from(tabela).insert(row);
    if (error) return setToast({ m: errMsg(error), k: 'bad' });
    setAdd(novo); setToast({ m: 'Incluído.' }); reload();
  }
  async function toggle(i) {
    const { error } = await supabase.from(tabela).update({ ativo: !i.ativo }).eq(idKey, i[idKey]);
    if (error) setToast({ m: errMsg(error), k: 'bad' }); else reload();
  }
  async function excluir(i) {
    const { error } = await supabase.from(tabela).delete().eq(idKey, i[idKey]);
    if (error) setToast({ m: errMsg(error), k: 'bad' }); else reload();
  }
  return (
    <div className="card">
      <h3>{titulo} <small className="muted">({itens.length})</small></h3>
      <input placeholder={`Buscar em ${titulo.toLowerCase()}`} value={busca} onChange={(e) => setBusca(e.target.value)} style={{ margin: '4px 0 8px' }} />
      <div className="clist">
        {visiveis.map((i) => (
          <div key={i[idKey]} className={'citem ' + (ativo && !i.ativo ? 'off' : '')}>
            {edit?.__k === i[idKey] ? (
              <>
                {campos.map((c) => <input key={c.k} type={c.type || 'text'} inputMode={c.num ? 'decimal' : undefined} value={edit[c.k] ?? ''} onChange={(e) => setEdit({ ...edit, [c.k]: e.target.value })} className={c.num ? 'numin' : 'grow'} />)}
                <button className="btn primary sm" onClick={() => salvar(edit)}>OK</button>
                <button className="btn sm" onClick={() => setEdit(null)}>✕</button>
              </>
            ) : (
              <>
                {campos.map((c) => <span key={c.k} className={c.num ? 'r nw' : 'grow'}>{c.fmt ? c.fmt(i[c.k]) : i[c.k]}</span>)}
                {ativo && !i.ativo && <span className="pill">inativo</span>}
                {isAdmin && (
                  <span className="cact">
                    <button className="link" onClick={() => setEdit({ ...i, __k: i[idKey] })}>editar</button>
                    {ativo ? <button className="link" onClick={() => toggle(i)}>{i.ativo ? 'desativar' : 'ativar'}</button> : <ConfirmButton className="link" onConfirm={() => excluir(i)} confirmText="confirmar?">excluir</ConfirmButton>}
                  </span>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {isAdmin && (
        <form className="citem addrow" onSubmit={incluir}>
          {cAdd.map((c) => <input key={c.k} type={c.type || 'text'} inputMode={c.num ? 'decimal' : undefined} placeholder={c.ph} value={add[c.k] ?? ''} onChange={(e) => setAdd({ ...add, [c.k]: e.target.value })} className={c.num ? 'numin' : 'grow'} />)}
          <button className="btn primary sm">+ Incluir</button>
        </form>
      )}
    </div>
  );
}

function Precos({ cad, isAdmin, reload, setToast }) {
  const hoje = hojeISO();
  const [add, setAdd] = useState({});
  const [edit, setEdit] = useState(null);
  const [aplicar, setAplicar] = useState(null);
  const [busca, setBusca] = useState('');
  const fMap = Object.fromEntries(cad.fornecedores.map((f) => [f.id, f]));
  const ativos = cad.fornecedores.filter((f) => f.ativo);
  const erro = (e) => setToast({ m: /duplicate key/i.test(e?.message || '') ? 'Já existe um preço desse fornecedor nessa data para este tamanho.' : errMsg(e), k: 'bad' });

  // Depois de gravar um preço com data passada, oferece atualizar lançamentos já feitos nesse intervalo
  async function oferecer(emb, fornId, desde, valor, exclId) {
    if (desde > hoje) return;
    const prox = cad.precos.filter((p) => p.embalagem_id === emb.id && p.fornecedor_id === fornId && p.id !== exclId && p.vale_a_partir > desde).map((p) => p.vale_a_partir).sort()[0];
    let q = supabase.from('descarte_diario').select('id', { count: 'exact', head: true }).eq('embalagem_id', emb.id).eq('fornecedor_id', fornId).gte('data', desde).neq('valor_unitario', valor);
    if (prox) q = q.lt('data', prox);
    const { count } = await q;
    if (count) setAplicar({ emb, fornId, desde, ate: prox, valor, count });
  }
  async function aplicarPreco() {
    const { emb, fornId, desde, ate, valor } = aplicar; setAplicar(null);
    let q = supabase.from('descarte_diario').update({ valor_unitario: valor }).eq('embalagem_id', emb.id).eq('fornecedor_id', fornId).gte('data', desde);
    if (ate) q = q.lt('data', ate);
    const { error } = await q;
    if (error) erro(error); else setToast({ m: 'Preço aplicado aos lançamentos do período.' });
  }
  async function incluir(e, emb) {
    e.preventDefault();
    const a = add[emb.id] || {};
    const fornId = a.f || emb.fornecedor_atual_id || ativos[0]?.id;
    const valor = Number(String(a.v || '').replace(',', '.'));
    const desde = a.d || hoje;
    if (!fornId || !a.v || isNaN(valor) || valor < 0) return setToast({ m: 'Informe fornecedor e valor.', k: 'bad' });
    const { error } = await supabase.from('descarte_preco').insert({ embalagem_id: emb.id, fornecedor_id: fornId, valor_unitario: valor, vale_a_partir: desde });
    if (error) return erro(error);
    if (!cad.precos.some((p) => p.embalagem_id === emb.id && p.fornecedor_id === emb.fornecedor_atual_id) || !emb.fornecedor_atual_id) {
      await supabase.from('descarte_embalagem').update({ fornecedor_atual_id: fornId }).eq('id', emb.id);
    }
    setAdd({ ...add, [emb.id]: {} }); setToast({ m: `Preço incluído: ${brl(valor)} a partir de ${dataBR(desde)}.` });
    await oferecer(emb, fornId, desde, valor);
    reload();
  }
  async function salvarEdit(emb) {
    const valor = Number(String(edit.v).replace(',', '.'));
    if (!edit.d || isNaN(valor) || valor < 0) return setToast({ m: 'Valor ou data inválidos.', k: 'bad' });
    if (!edit.f) return setToast({ m: 'Escolha o fornecedor deste preço.', k: 'bad' });
    const { error } = await supabase.from('descarte_preco').update({ fornecedor_id: edit.f, valor_unitario: valor, vale_a_partir: edit.d }).eq('id', edit.id);
    if (error) return erro(error);
    const fornId = edit.f; const id = edit.id; setEdit(null); setToast({ m: 'Preço salvo.' });
    await oferecer(emb, fornId, edit.d, valor, id);
    reload();
  }
  async function excluir(p) {
    const { error } = await supabase.from('descarte_preco').delete().eq('id', p.id);
    if (error) erro(error); else { setToast({ m: 'Preço excluído. Lançamentos já feitos mantêm o preço gravado.' }); reload(); }
  }
  async function setAtual(emb, fornId) {
    const { error } = await supabase.from('descarte_embalagem').update({ fornecedor_atual_id: fornId }).eq('id', emb.id);
    if (error) erro(error); else { setToast({ m: `${emb.tamanho}: fornecedor atual = ${fMap[fornId]?.nome}.` }); reload(); }
  }

  return (
    <div className="card">
      <h3>Preços por tamanho e fornecedor</h3>
      <p className="tiny muted" style={{ marginTop: -4 }}>Preço novo não apaga o anterior: cada um vale a partir da data informada. O <b>fornecedor atual</b> vem marcado no Lançar.</p>
      <input placeholder="Buscar tamanho (ex.: 43)" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ margin: '4px 0 8px' }} />
      <div className="precos">
        {cad.embalagens.filter((e) => e.ativo && (!busca || e.tamanho.toLowerCase().includes(busca.toLowerCase()))).map((emb) => {
          const lista = cad.precos.filter((p) => p.embalagem_id === emb.id).sort((a, b) => (fMap[a.fornecedor_id]?.nome || '').localeCompare(fMap[b.fornecedor_id]?.nome || '') || b.vale_a_partir.localeCompare(a.vale_a_partir));
          const comPreco = cad.fornecedores.filter((f) => lista.some((p) => p.fornecedor_id === f.id) && (f.ativo || f.id === emb.fornecedor_atual_id));
          const vig = emb.fornecedor_atual_id ? precoVigente(cad.precos, emb.id, emb.fornecedor_atual_id, hoje) : null;
          const vigentes = new Set(cad.fornecedores.map((f) => { const l = lista.filter((p) => p.fornecedor_id === f.id && p.vale_a_partir <= hoje); return l[0]?.id; }).filter(Boolean));
          const a = add[emb.id] || {};
          return (
            <div key={emb.id} className="precobox">
              <div className="head">
                <b>{emb.tamanho}</b>
                {isAdmin && comPreco.length > 1 ? (
                  <label className="row gap" style={{ margin: 0, flexDirection: 'row', alignItems: 'center' }}><small>Fornecedor atual</small>
                    <select value={emb.fornecedor_atual_id || ''} onChange={(ev) => setAtual(emb, ev.target.value)}>
                      {comPreco.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                    </select></label>
                ) : <small className="muted">Fornecedor atual: {fMap[emb.fornecedor_atual_id]?.nome || '—'}</small>}
              </div>
              <div className="atual">Preço hoje: <b>{vig ? brl(vig.valor) : '—'}</b>{vig && <> · desde {dataBR(vig.desde)}</>}</div>
              <div className="plist">
                {lista.map((p) => edit?.id === p.id ? (
                  <div key={p.id} className="prow">
                    <select value={edit.f || ''} onChange={(ev) => setEdit({ ...edit, f: ev.target.value })} aria-label="Fornecedor">
                      <option value="">Fornecedor…</option>
                      {ativos.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                    </select>
                    <input type="text" inputMode="decimal" value={edit.v} onChange={(ev) => setEdit({ ...edit, v: ev.target.value })} style={{ width: 80 }} />
                    <input type="date" value={edit.d} onChange={(ev) => setEdit({ ...edit, d: ev.target.value })} />
                    <span className="cact"><button className="btn primary sm" onClick={() => salvarEdit(emb)}>OK</button><button className="btn sm" onClick={() => setEdit(null)}>✕</button></span>
                  </div>
                ) : (
                  <div key={p.id} className={'prow ' + (vigentes.has(p.id) ? '' : 'old')}>
                    <span>{fMap[p.fornecedor_id]?.nome || <b className="warn">Sem fornecedor — edite para corrigir</b>}{p.fornecedor_id === emb.fornecedor_atual_id && <span className="pill" style={{ marginLeft: 6 }}>atual</span>}</span>
                    <span className="r nw">{brl(p.valor_unitario)}</span>
                    <span className="nw tiny">a partir de {dataBR(p.vale_a_partir)}</span>
                    {isAdmin ? <span className="cact">
                      <button className="link" onClick={() => setEdit({ id: p.id, f: p.fornecedor_id, v: String(Number(p.valor_unitario)).replace('.', ','), d: p.vale_a_partir })}>editar</button>
                      {lista.filter((x) => x.fornecedor_id === p.fornecedor_id).length > 1 || p.fornecedor_id !== emb.fornecedor_atual_id ? <ConfirmButton className="link" onConfirm={() => excluir(p)} confirmText="excluir?">✕</ConfirmButton> : null}
                    </span> : <span />}
                  </div>
                ))}
              </div>
              {isAdmin && (
                <form className="padd" onSubmit={(e) => incluir(e, emb)}>
                  <select value={a.f || emb.fornecedor_atual_id || ''} onChange={(ev) => setAdd({ ...add, [emb.id]: { ...a, f: ev.target.value } })} aria-label="Fornecedor">
                    {ativos.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </select>
                  <input type="text" inputMode="decimal" placeholder="R$" value={a.v || ''} onChange={(ev) => setAdd({ ...add, [emb.id]: { ...a, v: ev.target.value } })} aria-label="Valor unitário" />
                  <input type="date" value={a.d || hoje} onChange={(ev) => setAdd({ ...add, [emb.id]: { ...a, d: ev.target.value } })} aria-label="Vale a partir de" />
                  <button className="btn primary sm">+ Preço</button>
                </form>
              )}
              {aplicar?.emb.id === emb.id && (
                <div className="alert ok" style={{ marginTop: 8 }}>
                  {aplicar.count} lançamento(s) de <b>{emb.tamanho}</b> com {fMap[aplicar.fornId]?.nome} desde {dataBR(aplicar.desde)}{aplicar.ate ? ` (até ${dataBR(aplicar.ate)})` : ''} têm outro preço gravado. Atualizar para {brl(aplicar.valor)}?
                  <div className="row gap" style={{ marginTop: 8 }}><button className="btn primary sm" onClick={aplicarPreco}>Sim, atualizar</button><button className="btn sm" onClick={() => setAplicar(null)}>Não, manter</button></div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="tiny muted">Cada lançamento guarda o preço do dia em que foi feito; mudar a tabela não altera o histórico, a menos que você confirme a atualização.</p>
    </div>
  );
}

export default function Cadastros() {
  const { isAdmin: adm, podeCadastros, profile } = useAuth();
  // Quem pode editar cadastros: admin ou quem tem a permissão 'pode_cadastros'.
  // Leitura só olha. O RLS do banco bloqueia a escrita de qualquer jeito.
  const isAdmin = adm || podeCadastros;
  const cad = useAsync(loadCadastros, []);
  const [toast, setToast] = useState(null);
  if (cad.error) return <Erro e={cad.error} />;
  if (!cad.data) return <Loading />;
  const common = { isAdmin, reload: cad.reload, setToast };

  return (
    <div className="page narrow">
      <h2>Cadastros</h2>
      {!isAdmin && <div className="alert ok">Você está como <b>leitura</b> ({profile?.email}). Peça a um administrador para alterar os cadastros.</div>}
      <Lista titulo="Tamanhos de embalagem" tabela="descarte_embalagem" itens={cad.data.embalagens} {...common}
        campos={[{ k: 'tamanho', ph: 'Ex.: 22 × 51', req: true }]}
        camposAdd={[{ k: 'tamanho', ph: 'Ex.: 22 × 51', req: true }, { k: 'valor_unitario', ph: 'R$', num: true, req: true }]} novo={{ tamanho: '', valor_unitario: '' }} />
      <p className="tiny muted pad-x">Tamanho novo entra com o preço informado para o primeiro fornecedor ativo, valendo a partir de hoje.</p>
      <Lista titulo="Fornecedores de embalagem" tabela="descarte_fornecedor" itens={cad.data.fornecedores} {...common} campos={[{ k: 'nome', ph: 'Novo fornecedor', req: true }]} novo={{ nome: '' }} />
      <Precos cad={cad.data} {...common} />
      <Lista titulo="Motivos / causas da não conformidade" tabela="descarte_motivo" itens={cad.data.motivos} {...common} campos={[{ k: 'nome', ph: 'Novo motivo', req: true }]} novo={{ nome: '' }} />
      <Lista titulo="Cortes de carne" tabela="descarte_corte" itens={cad.data.cortes} {...common} campos={[{ k: 'nome', ph: 'Novo corte', req: true }]} novo={{ nome: '' }} />
      <Lista titulo="Feriados (sem produção)" tabela="descarte_feriado" idKey="data" ativo={false} itens={cad.data.feriados} {...common}
        campos={[{ k: 'data', type: 'date', req: true, fmt: (d) => d.split('-').reverse().join('/') }, { k: 'descricao', ph: 'Descrição' }]} novo={{ data: '', descricao: '' }} />
      <p className="tiny muted pad-x">Sábados a partir de 14/12/2026 (escala 5x2) e domingos já são contados como dia sem produção. Os feriados entram na projeção do mês.</p>
      <Toast msg={toast?.m} kind={toast?.k} onDone={() => setToast(null)} />
    </div>
  );
}

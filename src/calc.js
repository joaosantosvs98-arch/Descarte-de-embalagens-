// Cálculos do relatório (mesma lógica da planilha "Relatório de Descarte e PSO")

export const pad = (n) => String(n).padStart(2, '0');
export const monthKey = (y, m) => `${y}-${pad(m)}`;
export const daysInMonth = (y, m) => new Date(y, m, 0).getDate();
export const monthRange = (key) => {
  const [y, m] = key.split('-').map(Number);
  return { y, m, first: `${key}-01`, last: `${key}-${pad(daysInMonth(y, m))}`, nd: daysInMonth(y, m) };
};

// Escala 5x2 a partir de 14/12/2026: produção de segunda a sexta, sábado e domingo de folga.
// Antes dessa data o sábado contava como dia de produção (preserva o histórico já lançado).
export const ESCALA_5X2_DESDE = '2026-12-14';

// Um dia é de produção se não for domingo, não for feriado cadastrado e
// não for sábado a partir de 14/12/2026 (escala 5x2).
export function ehDiaProducao(iso, feriados = []) {
  const fer = feriados instanceof Set ? feriados : new Set(feriados);
  if (fer.has(iso)) return false;
  const dow = new Date(iso + 'T12:00').getDay();
  if (dow === 0) return false;
  if (dow === 6 && iso >= ESCALA_5X2_DESDE) return false;
  return true;
}

// Dias de produção entre o dia 1 e o dia `ate` do mês, sem feriados
// (seg–sáb até 13/12/2026; seg–sex a partir de 14/12/2026, escala 5x2).
export function diasProducao(y, m, ate, feriados = []) {
  const fer = new Set(feriados);
  let n = 0;
  for (let d = 1; d <= ate; d++) {
    const iso = `${y}-${pad(m)}-${pad(d)}`;
    if (ehDiaProducao(iso, fer)) n++;
  }
  return n;
}

const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

// diario: [{data:'YYYY-MM-DD', embalagem_id, quantidade, valor_unitario}]
export function evolucao(key, diario, feriados = [], { alertaDia = 0.15, alertaTend = 0.05 } = {}) {
  const { y, m, nd } = monthRange(key);
  const porDia = Array.from({ length: nd }, (_, i) => ({ dia: i + 1, emb: null, custo: null }));
  for (const r of diario) {
    const d = Number(r.data.slice(8, 10));
    const o = porDia[d - 1];
    if (!o) continue;
    o.emb = (o.emb || 0) + Number(r.quantidade || 0);
    o.custo = (o.custo || 0) + Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  const lanc = porDia.filter((d) => d.custo !== null);
  const custo = lanc.reduce((s, d) => s + d.custo, 0);
  const emb = lanc.reduce((s, d) => s + d.emb, 0);
  const dias = lanc.length;
  const media = dias ? custo / dias : 0;
  const ultimo = dias ? lanc[lanc.length - 1] : null;
  const vsMedia = ultimo && media ? ultimo.custo / media - 1 : 0;
  let pior = null, melhor = null;
  for (const d of lanc) {
    if (!pior || d.custo > pior.custo) pior = d;
    if (!melhor || d.custo < melhor.custo) melhor = d;
  }
  // tendência: média dos últimos 5 dias lançados vs os 5 anteriores
  const desc = lanc.map((d) => d.custo).reverse();
  const tendencia = desc.length >= 10 && avg(desc.slice(5, 10)) ? avg(desc.slice(0, 5)) / avg(desc.slice(5, 10)) - 1 : 0;
  const ferMes = feriados.filter((f) => f.startsWith(key));
  const prodMes = diasProducao(y, m, nd, ferMes);
  const restantes = Math.max(0, prodMes - dias);
  const projCusto = media * prodMes;
  const projEmb = dias ? Math.round((emb / dias) * prodMes) : 0;

  let acum = 0;
  const vistos = [];
  const tabela = porDia.map((d) => {
    if (d.custo !== null) { acum += d.custo; vistos.push(d.custo); }
    const mm3 = d.custo !== null ? avg(vistos.slice(-3)) : null;
    const vs = d.custo !== null && media ? d.custo / media - 1 : null;
    return {
      ...d,
      acumulado: ultimo && d.dia <= ultimo.dia ? acum : null,
      mm3,
      vs,
      sinal: vs === null ? '' : vs > alertaDia ? 'alto' : vs < -alertaDia ? 'baixo' : 'normal',
      ritmo: media * diasProducao(y, m, d.dia, ferMes),
      producao: ehDiaProducao(`${key}-${pad(d.dia)}`, ferMes),
      feriado: ferMes.includes(`${key}-${pad(d.dia)}`),
    };
  });

  const sinalUltimo = !ultimo ? '' : vsMedia > alertaDia ? 'alto' : vsMedia < -alertaDia ? 'baixo' : 'normal';
  const sinalTend = tendencia > alertaTend ? 'piorando' : tendencia < -alertaTend ? 'melhorando' : 'estavel';
  return { custo, emb, dias, media, ultimo, vsMedia, sinalUltimo, pior, melhor, tendencia, sinalTend, prodMes, restantes, projCusto, projEmb, tabela };
}

// Totais do mês por embalagem
export function totaisPorEmbalagem(diario) {
  const t = {};
  for (const r of diario) {
    const o = (t[r.embalagem_id] ||= { qtd: 0, custo: 0 });
    o.qtd += Number(r.quantidade || 0);
    o.custo += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  return t;
}

// Rateio registrado x estimado, por dia x tamanho:
// - Registrado: proporção das peças PSO do próprio dia. Amostra do dia
//   pequena não domina: ela só "vale" até PSO_MIN_DIA peças; o que falta
//   para esse limiar é completado pela média dos dias anteriores.
// - Estimado: proporção dos motivos/cortes dos últimos 7 dias COM PSO
//   daquele tamanho antes da data (nunca dias futuros do mês).
// - Sem histórico anterior: a parte que falta vai para "Sem classificação"
//   (rat.semPso), sem inventar motivo.
// - Tamanho com linha PSO sem data (legado, ex.: outubro): rateio mensal
//   como antes, tudo como registrado.
// rat = linhas PSO do período com qtdRegistrada/custoRegistrado
// (= qtdRateada/custoRateado); rat.estimados = [{embalagem_id, motivo_id,
// corte, qtd, custo}]; rat.semPso = [{embalagem_id, qtd, custo}].
// Total fecha: registrado + estimado + sem classificação = descarte lançado.
export const PSO_MIN_DIA = 30;
export const PSO_DIAS_HISTORICO = 7;
export function rateio(pso, diario, historico = []) {
  const out = pso.map((p) => ({ ...p, qtdRateada: 0, custoRateado: 0, qtdRegistrada: 0, custoRegistrado: 0 }));
  const porTam = {};
  for (const r of out) (porTam[r.embalagem_id] ||= []).push(r);
  const dia = {}; // tam -> data -> {q,c}
  for (const r of diario) {
    const o = ((dia[r.embalagem_id] ||= {})[r.data] ||= { q: 0, c: 0 });
    o.q += Number(r.quantidade || 0); o.c += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  const pool = [...(historico || []), ...pso].filter((x) => x.data);
  const estimadosMap = new Map();
  const semMap = new Map();
  const addEstimado = (tam, motivo_id, corte, q, c) => {
    const k = tam + '|' + motivo_id + '|' + (corte || '');
    const o = estimadosMap.get(k) || { embalagem_id: tam, motivo_id, corte: corte || '', qtd: 0, custo: 0 };
    o.qtd += q; o.custo += c; estimadosMap.set(k, o);
  };
  const addSem = (tam, q, c) => {
    const o = semMap.get(tam) || { embalagem_id: tam, qtd: 0, custo: 0 };
    o.qtd += q; o.custo += c; semMap.set(tam, o);
  };
  for (const [tam, datas] of Object.entries(dia)) {
    const linhas = porTam[tam] || [];
    const tq = Object.values(datas).reduce((s, o) => s + o.q, 0), tc = Object.values(datas).reduce((s, o) => s + o.c, 0);
    if (linhas.some((x) => !x.data)) {
      // Legado sem data: rateio mensal, tudo registrado.
      const tot = linhas.reduce((s, x) => s + Number(x.quantidade || 0), 0);
      if (!tot) { if (tq || tc) addSem(tam, tq, tc); continue; }
      for (const x of linhas) {
        const sh = Number(x.quantidade || 0) / tot;
        x.qtdRegistrada += sh * tq; x.custoRegistrado += sh * tc;
        x.qtdRateada = x.qtdRegistrada; x.custoRateado = x.custoRegistrado;
      }
      continue;
    }
    for (const d of Object.keys(datas).sort()) {
      const o = datas[d];
      if (!o.q && !o.c) continue;
      const doDia = linhas.filter((x) => x.data === d);
      const totDia = doDia.reduce((s, x) => s + Number(x.quantidade || 0), 0);
      const pesoReg = Math.min(1, totDia / PSO_MIN_DIA);
      if (pesoReg > 0) {
        for (const x of doDia) {
          const sh = (Number(x.quantidade || 0) / totDia) * pesoReg;
          x.qtdRegistrada += sh * o.q; x.custoRegistrado += sh * o.c;
          x.qtdRateada = x.qtdRegistrada; x.custoRateado = x.custoRegistrado;
        }
      }
      const falta = 1 - pesoReg;
      if (falta <= 0) continue;
      // Últimos 7 dias com PSO deste tamanho antes da data.
      const hist = pool.filter((x) => x.embalagem_id === tam && x.data < d);
      const diasHist = [...new Set(hist.map((x) => x.data))].sort().slice(-PSO_DIAS_HISTORICO);
      const histLinhas = hist.filter((x) => diasHist.includes(x.data));
      const totHist = histLinhas.reduce((s, x) => s + Number(x.quantidade || 0), 0);
      if (!totHist) { addSem(tam, falta * o.q, falta * o.c); continue; }
      for (const x of histLinhas) {
        const sh = (Number(x.quantidade || 0) / totHist) * falta;
        addEstimado(tam, x.motivo_id, x.corte, sh * o.q, sh * o.c);
      }
    }
  }
  out.estimados = [...estimadosMap.values()].filter((x) => x.qtd > 1e-9 || x.custo > 1e-9);
  out.semPso = [...semMap.values()].filter((x) => x.qtd > 1e-9 || x.custo > 1e-9);
  out.semClassificacao = out.semPso;
  return out;
}

// Resumo por motivo: ocorrências/peças do PSO, quantidade e custo
// registrados, estimados e total (registrado + estimado).
export function resumoMotivo(rat, motivos) {
  const total = rat.length;
  const rows = motivos.map((m) => ({ motivo: m.nome, motivo_id: m.id, ocorrencias: 0, pct: 0, pecas: 0, qtd: 0, custo: 0, qtdRegistrada: 0, custoRegistrado: 0, qtdEstimada: 0, custoEstimado: 0 }));
  const porId = Object.fromEntries(rows.map((r) => [r.motivo_id, r]));
  for (const x of rat) {
    const r = porId[x.motivo_id]; if (!r) continue;
    r.ocorrencias++; r.pecas += Number(x.quantidade || 0);
    r.qtdRegistrada += x.qtdRegistrada ?? x.qtdRateada ?? 0;
    r.custoRegistrado += x.custoRegistrado ?? x.custoRateado ?? 0;
  }
  for (const x of rat.estimados || []) {
    const r = porId[x.motivo_id]; if (!r) continue;
    r.qtdEstimada += x.qtd; r.custoEstimado += x.custo;
  }
  for (const r of rows) {
    r.pct = total ? r.ocorrencias / total : 0;
    r.qtd = r.qtdRegistrada + r.qtdEstimada;
    r.custo = r.custoRegistrado + r.custoEstimado;
  }
  return rows;
}

// Rateio por tamanho + motivo (sem o corte), registrado + estimado
export function rateioTamanhoMotivo(rat, embMap, motMap) {
  const g = new Map();
  const add = (embalagem_id, motivo_id, qReg, cReg, qEst, cEst) => {
    const k = embalagem_id + '|' + motivo_id;
    if (!g.has(k)) g.set(k, { tamanho: embMap[embalagem_id]?.tamanho, ordem: embMap[embalagem_id]?.ordem ?? 0, motivo: motMap[motivo_id]?.nome, qtd: 0, custo: 0, qtdRegistrada: 0, custoRegistrado: 0, qtdEstimada: 0, custoEstimado: 0 });
    const o = g.get(k);
    o.qtdRegistrada += qReg; o.custoRegistrado += cReg; o.qtdEstimada += qEst; o.custoEstimado += cEst;
    o.qtd = o.qtdRegistrada + o.qtdEstimada; o.custo = o.custoRegistrado + o.custoEstimado;
  };
  for (const r of rat) add(r.embalagem_id, r.motivo_id, r.qtdRegistrada ?? r.qtdRateada ?? 0, r.custoRegistrado ?? r.custoRateado ?? 0, 0, 0);
  for (const r of rat.estimados || []) add(r.embalagem_id, r.motivo_id, 0, 0, r.qtd, r.custo);
  return [...g.values()].filter((r) => r.qtd > 1e-9 || r.custo > 1e-9).sort((a, b) => a.ordem - b.ordem || b.custo - a.custo);
}

export const brl = (v) => (v === null || v === undefined || isNaN(v) ? '–' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const num = (v, d = 0) => (v === null || v === undefined || isNaN(v) ? '–' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const pct = (v, d = 1) => (v === null || v === undefined || isNaN(v) ? '–' : (v > 0 ? '+' : '') + (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%');
export const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
export const nomeMes = (key) => { const [y, m] = key.split('-').map(Number); return `${MESES[m - 1]} de ${y}`; };

// Preço vigente de tamanho × fornecedor numa data: último "vale a partir de" <= data;
// se a data for anterior a todos, usa o mais antigo (mesma regra do banco). Retorna { valor, desde, antes }.
export function precoVigente(precos, embId, fornId, data) {
  const l = (precos || []).filter((p) => p.embalagem_id === embId && p.fornecedor_id === fornId).sort((a, b) => b.vale_a_partir.localeCompare(a.vale_a_partir));
  if (!l.length) return null;
  const v = l.find((p) => p.vale_a_partir <= data);
  if (v) return { valor: Number(v.valor_unitario), desde: v.vale_a_partir, antes: false };
  const o = l[l.length - 1];
  return { valor: Number(o.valor_unitario), desde: o.vale_a_partir, antes: true };
}

// Totais do mês por fornecedor
export function totaisPorFornecedor(diario) {
  const t = {};
  for (const r of diario) {
    const o = (t[r.fornecedor_id || '—'] ||= { qtd: 0, custo: 0 });
    o.qtd += Number(r.quantidade || 0);
    o.custo += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  return t;
}

export const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

// "1 peça" / "2 peças" — evita o "1 peças" que aparecia em várias telas
export const plural = (n, sing, plu = sing + 's') => `${num(n)} ${Number(n) === 1 ? sing : plu}`;

// Normalização de nomes de cadastros ao salvar: tira espaços duplos,
// capitaliza e corrige acentos conhecidos (ex.: "musculo" -> "Músculo",
// "ace"/"acem" -> "Acém"). Não apaga nem mescla cadastros existentes.
const ACENTOS = {
  musculo: 'Músculo', acem: 'Acém', ace: 'Acém', pescoco: 'Pescoço',
  coxao: 'Coxão', 'coxao mole': 'Coxão Mole', 'coxao duro': 'Coxão Duro',
  costelinha: 'Costelinha', maminha: 'Maminha', picanha: 'Picanha',
  alcatra: 'Alcatra', contra: 'Contra Filé', 'contra file': 'Contra Filé',
  file: 'Filé', lagarto: 'Lagarto', patinho: 'Patinho', fraldinha: 'Fraldinha',
};
const PREP = new Set(['de', 'do', 'da', 'dos', 'das', 'e']);
export function normalizarNome(v) {
  const s = String(v || '').trim().replace(/\s+/g, ' ');
  if (!s) return s;
  const low = s.toLowerCase();
  if (ACENTOS[low]) return ACENTOS[low];
  return s.split(' ').map((w, i) => {
    const lw = w.toLowerCase();
    if (i > 0 && PREP.has(lw)) return lw;
    if (ACENTOS[lw]) return ACENTOS[lw];
    return lw.charAt(0).toUpperCase() + lw.slice(1);
  }).join(' ');
}

// Tamanho de embalagem: "43x55", "43 X 55" ou "43×55" viram "43 × 55"
export function normalizarTamanho(v) {
  return String(v || '').trim().replace(/\s+/g, ' ')
    .replace(/(\d)\s*[xX×]\s*(\d)/g, '$1 × $2');
}

// Relatório de um dia: descarte por tamanho + motivos e peças, com a
// mesma regra do rateio (registrado pelo PSO do dia até 30 peças, resto
// estimado pelos últimos 7 dias com PSO do tamanho, sem histórico =
// "Sem classificação"; legado sem data = rateio mensal registrado).
export function relatorioDia(iso, diarioMes, psoMes, embalagens, motMap, fMap = {}, historico = []) {
  const norm = (s) => (s || '').trim().replace(/\s+/g, ' ');
  const linhas = diarioMes.filter((r) => r.data === iso);
  const tam = embalagens.map((e) => {
    const l = linhas.filter((r) => r.embalagem_id === e.id);
    if (!l.length) return null;
    const q = l.reduce((t, r) => t + Number(r.quantidade || 0), 0), c = l.reduce((t, r) => t + Number(r.quantidade || 0) * Number(r.valor_unitario || 0), 0);
    return { id: e.id, tamanho: e.tamanho, q, c, unit: q ? c / q : 0, forn: [...new Set(l.map((r) => fMap[r.fornecedor_id]?.nome || '—'))].join(' / '), fonte: null };
  }).filter((t) => t && t.q > 0);
  const q = tam.reduce((t, x) => t + x.q, 0), c = tam.reduce((t, x) => t + x.c, 0);
  const psoDia = psoMes.filter((p) => p.data === iso);
  const rat = rateio(psoMes, linhas, historico);
  const mot = {}, pec = {};
  const addMot = (nome, qReg, cReg, qEst, cEst, pecas = 0) => {
    const o = (mot[nome] ||= { nome, q: 0, c: 0, pecas: 0, qReg: 0, cReg: 0, qEst: 0, cEst: 0 });
    o.qReg += qReg; o.cReg += cReg; o.qEst += qEst; o.cEst += cEst; o.pecas += pecas;
    o.q = o.qReg + o.qEst; o.c = o.cReg + o.cEst;
  };
  const addPec = (corte, nomeMotivo, qReg, cReg, qEst, cEst, pecas = 0) => {
    const cn = norm(corte); if (!cn) return;
    const o = (pec[cn.toLowerCase()] ||= { nome: cn, q: 0, c: 0, pecas: 0, qReg: 0, cReg: 0, qEst: 0, cEst: 0, mot: {} });
    o.qReg += qReg; o.cReg += cReg; o.qEst += qEst; o.cEst += cEst; o.pecas += pecas;
    o.q = o.qReg + o.qEst; o.c = o.cReg + o.cEst;
    const pm = (o.mot[nomeMotivo] ||= { nome: nomeMotivo, q: 0, c: 0 }); pm.q += qReg + qEst; pm.c += cReg + cEst;
  };
  for (const r of rat) {
    if (!r.qtdRegistrada && !r.custoRegistrado) continue;
    const mn = motMap[r.motivo_id]?.nome || '—';
    const pecas = r.data === iso ? Number(r.quantidade || 0) : 0;
    addMot(mn, r.qtdRegistrada, r.custoRegistrado, 0, 0, pecas);
    addPec(r.corte, mn, r.qtdRegistrada, r.custoRegistrado, 0, 0, pecas);
  }
  for (const r of rat.estimados || []) {
    const mn = motMap[r.motivo_id]?.nome || '—';
    addMot(mn, 0, 0, r.qtd, r.custo);
    addPec(r.corte, mn, 0, 0, r.qtd, r.custo);
  }
  let qSem = 0, cSem = 0;
  for (const x of rat.semPso || []) { qSem += x.qtd; cSem += x.custo; addMot('Sem classificação', 0, 0, 0, 0); const o = mot['Sem classificação']; o.q += x.qtd; o.c += x.custo; o.qSem = (o.qSem || 0) + x.qtd; o.cSem = (o.cSem || 0) + x.custo; }
  const qReg = rat.reduce((t, r) => t + (r.qtdRegistrada || 0), 0), cReg = rat.reduce((t, r) => t + (r.custoRegistrado || 0), 0);
  const qEst = (rat.estimados || []).reduce((t, r) => t + r.qtd, 0), cEst = (rat.estimados || []).reduce((t, r) => t + r.custo, 0);
  const pecas = Object.values(pec).map((o) => ({ ...o, top: Object.values(o.mot).sort((a, b) => b.c - a.c)[0] })).sort((a, b) => b.c - a.c);
  return { iso, tam, q, c, motivos: Object.values(mot).sort((a, b) => b.c - a.c), pecas, psoDia, pecasPso: psoDia.reduce((s, p) => s + Number(p.quantidade || 0), 0), qEst, cEst, qReg, cReg, qSem, cSem };
}

// Texto curto para mandar no WhatsApp
export function textoRelatorioDia(R, { media = null, mediaQ = null, acumulado = null, nomeDia = '' } = {}) {
  const L = [];
  const saud = (() => { const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Belem', hour: 'numeric', hourCycle: 'h23' }).format(new Date())); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; })();
  L.push(`${saud}! Segue o resumo do descarte de embalagens de ${nomeDia ? nomeDia + ', ' : ''}${dataBR(R.iso)}:`, '');
  L.push(`📦 Embalagens descartadas: ${num(R.q)}`);
  L.push(`💰 Custo do dia: ${brl(R.c)}` + (media ? ` (${pct(R.c / media - 1, 0)} vs média do mês, ${brl(media)})` : ''));
  if (R.pecasPso) L.push(`🔎 Peças avaliadas no PSO: ${num(R.pecasPso)}`);
  L.push('', '*Por tamanho*');
  for (const t of [...R.tam].sort((a, b) => b.c - a.c)) L.push(`• ${t.tamanho}: ${num(t.q)} un · ${brl(t.c)}`);
  L.push('', '*Motivos*');
  for (const m of R.motivos) L.push(`• ${m.nome}: ~${num(m.q)} emb. · ${brl(m.c)} (${num(R.c ? (m.c / R.c) * 100 : 0, 0)}%)`);
  if (R.pecas.length) {
    L.push('', '*Peças que mais voltaram*');
    for (const p of R.pecas.slice(0, 3)) L.push(`• ${p.nome}: ${brl(p.c)} · motivo principal ${p.top?.nome}`);
  }
  if (acumulado != null) L.push('', `Acumulado do mês: ${brl(acumulado)}`);
  if (R.qEst || R.qSem) L.push('', `Obs.: registrado ${num(R.qReg || 0)} · estimado pela média dos dias anteriores ${num(R.qEst || 0)}${R.qSem ? ` · sem classificação ${num(R.qSem)}` : ''} embalagens.`);
  return L.join('\n');
}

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

// Rateio de Descartes (por dia): o descarte de cada dia × tamanho vai para as ocorrências PSO do MESMO dia e tamanho,
// proporcional às peças. Dia sem PSO daquele tamanho: usa a proporção do PSO do mês do tamanho.
// Tamanho com alguma linha PSO sem data (ex.: outubro): rateio mensal, como na planilha.
// Tamanho sem nenhum PSO no mês: fica em rat.semPso ([{ embalagem_id, qtd, custo }]).
export function rateio(pso, diario) {
  const out = pso.map((p) => ({ ...p, qtdRateada: 0, custoRateado: 0 }));
  const porTam = {};
  for (const r of out) (porTam[r.embalagem_id] ||= []).push(r);
  const dia = {}; // tam -> data -> {q,c}
  for (const r of diario) {
    const o = ((dia[r.embalagem_id] ||= {})[r.data] ||= { q: 0, c: 0 });
    o.q += Number(r.quantidade || 0); o.c += Number(r.quantidade || 0) * Number(r.valor_unitario || 0);
  }
  const reparte = (linhas, q, c) => {
    const tot = linhas.reduce((s, x) => s + Number(x.quantidade || 0), 0);
    if (!tot) return false;
    for (const x of linhas) { const sh = Number(x.quantidade || 0) / tot; x.qtdRateada += sh * q; x.custoRateado += sh * c; }
    return true;
  };
  const semPso = [];
  for (const [tam, datas] of Object.entries(dia)) {
    const linhas = porTam[tam] || [];
    const tq = Object.values(datas).reduce((s, o) => s + o.q, 0), tc = Object.values(datas).reduce((s, o) => s + o.c, 0);
    if (!linhas.length) { if (tq || tc) semPso.push({ embalagem_id: tam, qtd: tq, custo: tc }); continue; }
    if (linhas.some((x) => !x.data)) { reparte(linhas, tq, tc); continue; }
    for (const [d, o] of Object.entries(datas)) {
      const doDia = linhas.filter((x) => x.data === d);
      if (!reparte(doDia, o.q, o.c)) reparte(linhas, o.q, o.c);
    }
  }
  out.semPso = semPso;
  return out;
}

// Resumo por motivo: nº de ocorrências (linhas), % e custo rateado
export function resumoMotivo(rat, motivos) {
  const total = rat.length;
  const rows = motivos.map((m) => {
    const r = rat.filter((x) => x.motivo_id === m.id);
    return { motivo: m.nome, ocorrencias: r.length, pct: total ? r.length / total : 0, custo: r.reduce((s, x) => s + x.custoRateado, 0), qtd: r.reduce((s, x) => s + x.qtdRateada, 0) };
  });
  return rows;
}

// Rateio por tamanho + motivo (sem o corte)
export function rateioTamanhoMotivo(rat, embMap, motMap) {
  const g = new Map();
  for (const r of rat) {
    const k = r.embalagem_id + '|' + r.motivo_id;
    if (!g.has(k)) g.set(k, { tamanho: embMap[r.embalagem_id]?.tamanho, ordem: embMap[r.embalagem_id]?.ordem ?? 0, motivo: motMap[r.motivo_id]?.nome, qtd: 0, custo: 0 });
    const o = g.get(k); o.qtd += r.qtdRateada; o.custo += r.custoRateado;
  }
  return [...g.values()].sort((a, b) => a.ordem - b.ordem || b.custo - a.custo);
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

// Relatório de um dia: descarte por tamanho + motivos e peças.
// Motivos: para cada tamanho, usa o PSO lançado com a data do dia (real); se o tamanho não tiver PSO no dia,
// usa a proporção do PSO do mês inteiro (estimado); sem PSO nenhum, vai para "Sem PSO".
export function relatorioDia(iso, diarioMes, psoMes, embalagens, motMap, fMap = {}) {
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
  const mot = {}, pec = {};
  let qEst = 0, cEst = 0;
  for (const t of tam) {
    let ps = psoDia.filter((p) => p.embalagem_id === t.id); t.fonte = 'dia';
    if (!ps.length) { ps = psoMes.filter((p) => p.embalagem_id === t.id); t.fonte = ps.length ? 'mes' : 'sem'; }
    if (t.fonte === 'mes') { qEst += t.q; cEst += t.c; }
    const tot = ps.reduce((s, p) => s + Number(p.quantidade || 0), 0);
    if (!tot) { const o = (mot['Sem PSO para o tamanho'] ||= { nome: 'Sem PSO para o tamanho', q: 0, c: 0, pecas: 0 }); o.q += t.q; o.c += t.c; continue; }
    for (const p of ps) {
      const sh = Number(p.quantidade) / tot, mn = motMap[p.motivo_id]?.nome || '—';
      const o = (mot[mn] ||= { nome: mn, q: 0, c: 0, pecas: 0 }); o.q += sh * t.q; o.c += sh * t.c; if (t.fonte === 'dia') o.pecas += Number(p.quantidade);
      const cn = norm(p.corte), ck = cn.toLowerCase();
      const pc = (pec[ck] ||= { nome: cn, q: 0, c: 0, pecas: 0, mot: {} }); pc.q += sh * t.q; pc.c += sh * t.c; if (t.fonte === 'dia') pc.pecas += Number(p.quantidade);
      const pm = (pc.mot[mn] ||= { nome: mn, q: 0, c: 0 }); pm.q += sh * t.q; pm.c += sh * t.c;
    }
  }
  const pecas = Object.values(pec).map((o) => ({ ...o, top: Object.values(o.mot).sort((a, b) => b.c - a.c)[0] })).sort((a, b) => b.c - a.c);
  return { iso, tam, q, c, motivos: Object.values(mot).sort((a, b) => b.c - a.c), pecas, psoDia, pecasPso: psoDia.reduce((s, p) => s + Number(p.quantidade || 0), 0), qEst, cEst };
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
  if (R.qEst) L.push('', `Obs.: ${num(R.qEst)} embalagens de tamanhos sem PSO no dia foram distribuídas pela proporção do mês.`);
  return L.join('\n');
}

import * as XLSX from 'xlsx';
import { evolucao, monthRange, nomeMes, rateio, rateioTamanhoMotivo, resumoMotivo, totaisPorEmbalagem, totaisPorFornecedor } from './calc';

const P = (v) => (v === null || v === undefined ? null : { t: 'n', v, z: '0.0%' });
const r2 = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);

export function exportarMes(mes, cad, dados) {
  const { nd } = monthRange(mes);
  const { embalagens, motivos, feriados, fornecedores = [], precos = [] } = cad;
  const forn = Object.fromEntries(fornecedores.map((f) => [f.id, f]));
  const fNome = (id) => forn[id]?.nome || 'Sem fornecedor';
  const { diario, pso } = dados;
  const emb = Object.fromEntries(embalagens.map((e) => [e.id, e]));
  const mot = Object.fromEntries(motivos.map((m) => [m.id, m]));
  const ev = evolucao(mes, diario, feriados.map((f) => f.data));
  const rat = rateio(pso, diario, dados.psoHistorico || []);
  const tot = totaisPorEmbalagem(diario);
  const wb = XLSX.utils.book_new();
  const add = (nome, aoa, cols) => { const ws = XLSX.utils.aoa_to_sheet(aoa); if (cols) ws['!cols'] = cols.map((w) => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, nome); };

  // Evolução do Mês
  add('Evolução do Mês', [
    [`EVOLUÇÃO DO MÊS · DESCARTE DE EMBALAGENS · ${nomeMes(mes).toUpperCase()}`], [],
    ['Custo acumulado no mês (R$)', r2(ev.custo)],
    ['Embalagens descartadas', ev.emb],
    ['Dias com produção lançados', ev.dias],
    ['Média por dia produzido (R$)', r2(ev.media)],
    ['Último dia lançado', ev.ultimo?.dia ?? ''],
    ['Custo do último dia (R$)', r2(ev.ultimo?.custo)],
    ['Último dia vs média', P(ev.vsMedia), ev.sinalUltimo],
    ['Pior dia (maior custo)', ev.pior ? `Dia ${ev.pior.dia}` : '', r2(ev.pior?.custo)],
    ['Melhor dia (menor custo)', ev.melhor ? `Dia ${ev.melhor.dia}` : '', r2(ev.melhor?.custo)],
    ['Tendência (últimos 5 vs 5 anteriores)', P(ev.tendencia), ev.sinalTend],
    ['Dias de produção previstos no mês', ev.prodMes],
    ['Dias de produção restantes', ev.restantes],
    ['Projeção de custo no fim do mês (R$)', r2(ev.projCusto)],
    ['Projeção de embalagens no fim do mês', ev.projEmb],
    [],
    ['Dia', 'Embalagens', 'Custo (R$)', 'Acumulado (R$)', 'Média móvel 3 dias (R$)', 'vs média', 'Sinal', 'Ritmo projetado (R$)'],
    ...ev.tabela.map((d) => [d.dia, d.emb, r2(d.custo), r2(d.acumulado), r2(d.mm3), P(d.vs), d.sinal, r2(d.ritmo)]),
  ], [38, 14, 14, 16, 22, 10, 10, 18]);

  // Descarte Diário (matriz tamanho × dia)
  const porTD = {};
  for (const r of diario) porTD[r.embalagem_id + '|' + Number(r.data.slice(8))] = r.quantidade;
  const dias = Array.from({ length: nd }, (_, i) => i + 1);
  const linhas = embalagens.filter((e) => e.ativo || tot[e.id]);
  const fPorTam = {};
  for (const r of diario) (fPorTam[r.embalagem_id] ||= new Set()).add(fNome(r.fornecedor_id));
  add('Descarte Diário', [
    ['CONTROLE DE DESCARTE DE EMBALAGENS - MOVIMENTAÇÃO DIÁRIA · ' + nomeMes(mes)], [],
    ['Tamanho Emb.', ...dias.map((d) => `Dia ${String(d).padStart(2, '0')}`), 'Total Descarte', 'Valor Unitário Médio (R$)', 'CUSTO TOTAL DESCARTE (R$)', 'Fornecedor(es)'],
    ...linhas.map((e) => [e.tamanho, ...dias.map((d) => porTD[e.id + '|' + d] ?? null), tot[e.id]?.qtd || 0, tot[e.id]?.qtd ? Math.round((tot[e.id].custo / tot[e.id].qtd) * 10000) / 10000 : Number(e.valor_unitario), r2(tot[e.id]?.custo || 0), [...(fPorTam[e.id] || [])].join(' / ') || fNome(e.fornecedor_atual_id)]),
    ['TOTAL', ...dias.map((d) => ev.tabela[d - 1].emb), ev.emb, null, r2(ev.custo), null],
  ], [14, ...dias.map(() => 7), 14, 18, 22, 22]);

  // Lançamentos (um por dia × tamanho, com fornecedor e preço gravado)
  const lanc = [...diario].sort((a, b) => a.data.localeCompare(b.data) || (emb[a.embalagem_id]?.ordem ?? 0) - (emb[b.embalagem_id]?.ordem ?? 0));
  add('Lançamentos', [
    ['Data', 'Tamanho Embalagem', 'Fornecedor', 'Quantidade', 'Valor Unitário (R$)', 'Custo (R$)'],
    ...lanc.map((r) => [r.data.split('-').reverse().join('/'), emb[r.embalagem_id]?.tamanho, fNome(r.fornecedor_id), Number(r.quantidade), Number(r.valor_unitario), r2(r.quantidade * r.valor_unitario)]),
    ['TOTAL', null, null, ev.emb, null, r2(ev.custo)],
  ], [11, 16, 22, 12, 18, 14]);

  const totF = totaisPorFornecedor(diario);
  add('Custo por Fornecedor', [
    ['Fornecedor', 'Quantidade', 'Valor Unitário Médio (R$)', 'Custo (R$)', '% do Custo'],
    ...Object.entries(totF).sort((a, b) => b[1].custo - a[1].custo).map(([id, o]) => [fNome(id), o.qtd, o.qtd ? Math.round((o.custo / o.qtd) * 10000) / 10000 : null, r2(o.custo), P(ev.custo ? o.custo / ev.custo : 0)]),
    ['TOTAL', ev.emb, ev.emb ? Math.round((ev.custo / ev.emb) * 10000) / 10000 : null, r2(ev.custo), P(1)],
  ], [24, 12, 22, 14, 12]);

  // Lançamentos PSO
  add('Lançamentos PSO', [
    ['Corte Avaliado', 'Data', 'Tamanho Embalagem', 'Motivo / Causa da Não Conformidade', 'Quantidade de Peças', 'Valor Unitário (R$)', 'Custo Amostrado (R$)'],
    ...pso.map((p) => [p.corte, p.data || '', emb[p.embalagem_id]?.tamanho, mot[p.motivo_id]?.nome, Number(p.quantidade), Number(emb[p.embalagem_id]?.valor_unitario || 0), r2(p.quantidade * (emb[p.embalagem_id]?.valor_unitario || 0))]),
  ], [24, 11, 16, 34, 18, 18, 18]);

  add('Rateio de Descartes', [
    ['Corte Avaliado', 'Tamanho Embalagem', 'Motivo / Causa da Não Conformidade', 'Registrado (emb.)', 'Estimado (emb.)', 'Total (emb.)', 'Custo Total (R$)'],
    ...rat.filter((r) => r.qtdRegistrada > 0.001).map((r) => [r.corte, emb[r.embalagem_id]?.tamanho, mot[r.motivo_id]?.nome, r2(r.qtdRegistrada), 0, r2(r.qtdRegistrada), r2(r.custoRegistrado)]),
    ...(rat.estimados || []).map((x) => [x.corte, emb[x.embalagem_id]?.tamanho, mot[x.motivo_id]?.nome, 0, r2(x.qtd), r2(x.qtd), r2(x.custo)]),
    ...(rat.semPso || []).map((x) => ['—', emb[x.embalagem_id]?.tamanho, 'Sem classificação', 0, 0, r2(x.qtd), r2(x.custo)]),
    ['TOTAL MENSAL', null, null, r2(rat.reduce((s, r) => s + r.qtdRegistrada, 0)), r2((rat.estimados || []).reduce((s, x) => s + x.qtd, 0)), r2(rat.reduce((s, r) => s + r.qtdRegistrada, 0) + (rat.estimados || []).reduce((s, x) => s + x.qtd, 0) + (rat.semPso || []).reduce((s, x) => s + x.qtd, 0)), r2(rat.reduce((s, r) => s + r.custoRegistrado, 0) + (rat.estimados || []).reduce((s, x) => s + x.custo, 0) + (rat.semPso || []).reduce((s, x) => s + x.custo, 0))],
    [], ['Estimado pela média dos motivos dos dias anteriores quando o PSO do dia é pequeno ou não existe.'],
  ], [24, 16, 34, 16, 16, 14, 18]);

  const res = resumoMotivo(rat, motivos);
  add('Resumo por Motivo', [
    ['Motivo / Causa da Não Conformidade', 'Nº de Ocorrências', 'Total (emb.)', 'Registrado (emb.)', 'Estimado (emb.)', 'Custo (R$)'],
    ...res.map((r) => [r.motivo, r.ocorrencias, r2(r.qtd), r2(r.qtdRegistrada), r2(r.qtdEstimada), r2(r.custo)]),
    ...((rat.semPso || []).length ? [['Sem classificação', null, r2(rat.semPso.reduce((s, x) => s + x.qtd, 0)), 0, 0, r2(rat.semPso.reduce((s, x) => s + x.custo, 0))]] : []),
    ['TOTAL GERAL', rat.length, r2(res.reduce((s, r) => s + r.qtd, 0) + (rat.semPso || []).reduce((s, x) => s + x.qtd, 0)), r2(res.reduce((s, r) => s + r.qtdRegistrada, 0)), r2(res.reduce((s, r) => s + r.qtdEstimada, 0)), r2(res.reduce((s, r) => s + r.custo, 0) + (rat.semPso || []).reduce((s, x) => s + x.custo, 0))],
  ], [34, 16, 14, 16, 16, 18]);

  const tm = rateioTamanhoMotivo(rat, emb, mot);
  add('Rateio Tamanho e Motivo', [
    ['Tamanho Embalagem', 'Motivo / Causa da Não Conformidade', 'Total (emb.)', 'Registrado (emb.)', 'Estimado (emb.)', 'Custo Total (R$)'],
    ...tm.map((r) => [r.tamanho, r.motivo, r2(r.qtd), r2(r.qtdRegistrada), r2(r.qtdEstimada), r2(r.custo)]),
    ...(rat.semPso || []).map((x) => [emb[x.embalagem_id]?.tamanho, 'Sem classificação', r2(x.qtd), 0, 0, r2(x.custo)]),
  ], [16, 34, 14, 16, 16, 18]);

  add('Tabelas Base', [
    ['Tamanho Embalagem', 'Valor Unitário (R$)', '', 'Motivos / Causas'],
    ...Array.from({ length: Math.max(embalagens.length, motivos.length) }, (_, i) => [embalagens[i]?.tamanho ?? '', embalagens[i] ? Number(embalagens[i].valor_unitario) : '', '', motivos[i]?.nome ?? '']),
    [],
    ['Tabela de preços por fornecedor'],
    ['Tamanho Embalagem', 'Fornecedor', 'Valor Unitário (R$)', 'Vale a partir de', 'Fornecedor atual?'],
    ...[...precos].sort((a, b) => (emb[a.embalagem_id]?.ordem ?? 0) - (emb[b.embalagem_id]?.ordem ?? 0) || fNome(a.fornecedor_id).localeCompare(fNome(b.fornecedor_id)) || a.vale_a_partir.localeCompare(b.vale_a_partir))
      .map((p) => [emb[p.embalagem_id]?.tamanho, fNome(p.fornecedor_id), Number(p.valor_unitario), p.vale_a_partir.split('-').reverse().join('/'), emb[p.embalagem_id]?.fornecedor_atual_id === p.fornecedor_id ? 'sim' : '']),
  ], [18, 22, 18, 16, 16]);

  XLSX.writeFile(wb, `Relatorio_Descarte_PSO_${mes}.xlsx`);
}

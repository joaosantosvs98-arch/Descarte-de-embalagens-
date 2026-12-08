// PDF A4 do relatório de um dia, no mesmo padrão visual do app (vinho Mercúrio)
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { brl, dataBR, num } from './calc.js';

const W = [122, 28, 44], W2 = [163, 38, 59], WL = [248, 232, 235], TX = [43, 29, 32], MU = [125, 110, 113], BD = [234, 223, 225];
const BAD = [179, 38, 30], GOOD = [31, 122, 77];
const SEM = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const pc = (v) => (v > 0 ? '+' : '') + num(v * 100, 0) + '%';

// R = relatorioDia(...); ctx = { media, mediaQ, nDias, acumulado, posicao }
export function gerarPdfDia(R, ctx = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const PW = 210, M = 12, CW = PW - 2 * M;
  const dow = new Date(R.iso + 'T12:00').getDay();

  // Cabeçalho
  doc.setFillColor(...W); doc.rect(0, 0, PW, 30, 'F');
  doc.setFillColor(...W2); doc.rect(0, 30, PW, 1.2, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text('Relatório Diário de Descarte de Embalagens', M, 13);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text('Mercúrio Alimentos · PCP', M, 20);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
  doc.text(dataBR(R.iso), PW - M, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(SEM[dow], PW - M, 20, { align: 'right' });

  // KPIs
  let y = 38;
  const vs = ctx.media ? R.c / ctx.media - 1 : null;
  const kpis = [
    ['Custo do dia', brl(R.c), ctx.media ? `média do mês ${brl(ctx.media)}` : '', true],
    ['Embalagens descartadas', num(R.q), ctx.mediaQ ? `média ${num(ctx.mediaQ, 0)}/dia` : ''],
    ['vs média do mês', vs == null ? '–' : pc(vs), vs == null ? '' : vs > 0.15 ? 'acima da média' : vs < -0.15 ? 'abaixo da média' : 'dentro da média', false, vs == null ? TX : vs > 0.15 ? BAD : vs < -0.15 ? GOOD : TX],
    ['Peças avaliadas (PSO)', num(R.pecasPso), ctx.posicao ? `${ctx.posicao}º dia mais caro de ${ctx.nDias}` : ''],
  ];
  const gap = 3, kw = (CW - gap * 3) / 4, kh = 22;
  kpis.forEach(([l, v, s, main, cor], i) => {
    const x = M + i * (kw + gap);
    if (main) doc.setFillColor(...W); else doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...(main ? W : BD)); doc.roundedRect(x, y, kw, kh, 2, 2, main ? 'F' : 'FD');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...(main ? [255, 255, 255] : MU));
    doc.text(l, x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...(main ? [255, 255, 255] : cor || TX));
    doc.text(v, x + 3, y + 13.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...(main ? [255, 230, 235] : MU));
    doc.text(s, x + 3, y + 19);
  });
  y += kh + 7;

  const titulo = (t, yy) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...W); doc.text(t, M, yy); };
  const base = {
    theme: 'grid', margin: { left: M, right: M },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 1.15, textColor: TX, lineColor: BD, lineWidth: 0.2 },
    headStyles: { fillColor: W, textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: WL, textColor: W, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [252, 248, 248] },
  };

  // Por tamanho
  titulo('Descarte por tamanho de embalagem', y);
  const tam = [...R.tam].sort((a, b) => b.c - a.c);
  autoTable(doc, { ...base, startY: y + 2.5,
    head: [['Tamanho', 'Fornecedor', 'Quantidade', 'Valor unit.', 'Custo', '% do dia']],
    body: tam.map((t) => [t.tamanho, t.forn.replace(/\b\w/g, (c) => c.toUpperCase()), num(t.q), brl(t.unit), brl(t.c), num(R.c ? (t.c / R.c) * 100 : 0, 0) + '%']),
    foot: [['Total', '', num(R.q), R.q ? brl(R.c / R.q) : '–', brl(R.c), '100%']],
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index >= 2) d.cell.styles.halign = 'right'; },
  });
  y = doc.lastAutoTable.finalY + 6;

  // Motivos (com barra)
  titulo('Motivos do descarte', y);
  const maxM = Math.max(0, ...R.motivos.map((m) => m.c));
  autoTable(doc, { ...base, startY: y + 2.5,
    head: [['Motivo', '', 'Embalagens', 'Valor', '%']],
    body: R.motivos.map((m) => [m.nome, '', num(m.q), brl(m.c), num(R.c ? (m.c / R.c) * 100 : 0, 0) + '%']),
    foot: [['Total', '', num(R.q), brl(R.c), '100%']],
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 52 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
    didParseCell: (d) => { if (d.section !== 'body' && d.column.index >= 2) d.cell.styles.halign = 'right'; },
    didDrawCell: (d) => {
      if (d.section === 'body' && d.column.index === 1) {
        const m = R.motivos[d.row.index]; const w = maxM ? ((d.cell.width - 4) * m.c) / maxM : 0;
        doc.setFillColor(...WL); doc.rect(d.cell.x + 2, d.cell.y + d.cell.height / 2 - 1.6, d.cell.width - 4, 3.2, 'F');
        doc.setFillColor(...(d.row.index < 3 ? W : [194, 71, 90])); doc.rect(d.cell.x + 2, d.cell.y + d.cell.height / 2 - 1.6, w, 3.2, 'F');
      }
    },
  });
  y = doc.lastAutoTable.finalY + 6;

  // Peças
  if (R.pecas.length) {
    if (y > 255) { doc.addPage(); y = 16; }
    titulo('Peças que mais voltaram', y);
    autoTable(doc, { ...base, startY: y + 2.5,
      head: [['Peça (corte)', 'Peças no PSO', 'Motivo principal', 'Embalagens', 'Valor']],
      body: R.pecas.slice(0, 5).map((p) => [p.nome, p.pecas ? num(p.pecas) : '–', p.top?.nome || '–', num(p.q), brl(p.c)]),
      columnStyles: { 1: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
      didParseCell: (d) => { if (d.section === 'head' && [1, 3, 4].includes(d.column.index)) d.cell.styles.halign = 'right'; },
    });
    y = doc.lastAutoTable.finalY + 6;
  }

  // Rodapé
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MU);
  const notas = ['Embalagens e valor por motivo: o descarte de cada tamanho é dividido pelos motivos na proporção das peças do PSO do dia.'];
  if (R.qEst) notas.push(`${num(R.qEst)} embalagens de tamanhos sem PSO no dia seguem a proporção do PSO do mês.`);
  if (R.motivos.some((m) => m.nome.startsWith('Sem PSO'))) notas.push('"Sem PSO para o tamanho": tamanho sem nenhuma peça lançada no PSO do mês.');
  if (ctx.acumulado != null) notas.push(`Acumulado do mês até este dia: ${brl(ctx.acumulado)}.`);
  doc.text(doc.splitTextToSize(notas.join(' '), CW), M, Math.min(y + 2, 282));
  const np = doc.getNumberOfPages();
  for (let i = 1; i <= np; i++) { doc.setPage(i); doc.setDrawColor(...BD); doc.line(M, 287, PW - M, 287); doc.setFontSize(7.5); doc.setTextColor(...MU); doc.text('Gerado pelo sistema Descarte de Embalagens · descarte-mercurio.vercel.app', M, 291); if (np > 1) doc.text(`${i}/${np}`, PW - M, 291, { align: 'right' }); }
  return doc;
}

export const nomePdfDia = (iso) => `Relatorio_Descarte_${iso.split('-').reverse().join('-')}.pdf`;

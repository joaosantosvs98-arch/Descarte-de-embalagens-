# Gera supabase/seed_outubro_2026.sql a partir da planilha original
import openpyxl, sys
src = sys.argv[1] if len(sys.argv) > 1 else '/workspace/uploads/Shared File 1.xlsx'
wb = openpyxl.load_workbook(src)
tb = wb['Tabelas Base']; dd = wb['Descarte Diário']; ps = wb['Lançamentos PSO']
q = lambda s: "'" + str(s).replace("'", "''") + "'"
price = {tb.cell(r,1).value: tb.cell(r,2).value for r in range(2,10)}
sizes = [dd.cell(r,1).value for r in range(5,13)]
motivos = [tb.cell(r,6).value for r in range(2,40) if tb.cell(r,6).value]
cortes = []
for r in range(2,40):
    v = tb.cell(r,4).value
    if v and v.strip() and not v.startswith('TOTAL') and v.strip() not in cortes: cortes.append(v.strip())
pso = []
for r in range(5,105):
    a,b,c,d = [ps.cell(r,k).value for k in range(1,5)]
    if a and b and c and d:
        pso.append((a.strip(),b,c,d,r))
        if a.strip() not in cortes: cortes.append(a.strip())
out = ["begin;"]
for i,s in enumerate(sizes):
    out.append(f"insert into public.descarte_embalagem(tamanho,valor_unitario,ordem) values ({q(s)},{price[s]},{i+1}) on conflict (tamanho) do update set valor_unitario=excluded.valor_unitario, ordem=excluded.ordem;")
for i,m in enumerate(motivos):
    out.append(f"insert into public.descarte_motivo(nome,ordem) values ({q(m)},{i+1}) on conflict (nome) do update set ordem=excluded.ordem;")
for c in cortes:
    out.append(f"insert into public.descarte_corte(nome) values ({q(c)}) on conflict (nome) do nothing;")
for d,desc in [('2026-10-12','Nossa Senhora Aparecida'),('2026-11-02','Finados'),('2026-11-15','Proclamação da República'),('2026-11-20','Consciência Negra'),('2026-12-25','Natal')]:
    out.append(f"insert into public.descarte_feriado(data,descricao) values ('{d}',{q(desc)}) on conflict (data) do nothing;")
out.append("delete from public.descarte_diario where data between '2026-10-01' and '2026-10-31';")
out.append("delete from public.descarte_pso where mes = '2026-10-01';")
n=0
for r,s in zip(range(5,13), sizes):
    for col in range(2,33):
        v = dd.cell(r,col).value
        if v is not None:
            n+=1
            out.append(f"insert into public.descarte_diario(data,embalagem_id,quantidade,valor_unitario) select '2026-10-{col-1:02d}', id, {int(v)}, {price[s]} from public.descarte_embalagem where tamanho={q(s)};")
for i,(a,b,c,d,r) in enumerate(pso):
    out.append(f"insert into public.descarte_pso(mes,corte,embalagem_id,motivo_id,quantidade,ordem) select '2026-10-01',{q(a)},e.id,m.id,{d},{i+1} from public.descarte_embalagem e, public.descarte_motivo m where e.tamanho={q(b)} and m.nome={q(c)};")
out.append("commit;")
open('supabase/seed_outubro_2026.sql','w').write("\n".join(out))
print(len(sizes),'tamanhos',len(motivos),'motivos',len(cortes),'cortes',n,'células diário',len(pso),'PSO')

create table if not exists descarte_ia (
  id uuid primary key default gen_random_uuid(),
  mes date not null,
  modelo text,
  analise jsonb,
  solucoes jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);
alter table descarte_ia enable row level security;
drop policy if exists descarte_ia_read on descarte_ia;
create policy descarte_ia_read on descarte_ia for select to authenticated using (true);
drop policy if exists descarte_ia_write on descarte_ia;
create policy descarte_ia_write on descarte_ia for all to authenticated using (is_admin()) with check (is_admin());
create index if not exists descarte_ia_mes on descarte_ia(mes, created_at desc);

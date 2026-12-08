-- Controle de Descarte de Embalagem (Reprocesso) + acessos por conta
create table if not exists public.descarte_acesso (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  reprocesso boolean not null default false,
  updated_at timestamptz default now()
);
alter table public.descarte_acesso enable row level security;
drop policy if exists acesso_read on public.descarte_acesso;
create policy acesso_read on public.descarte_acesso for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists acesso_write on public.descarte_acesso;
create policy acesso_write on public.descarte_acesso for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.descarte_pode_reprocesso() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.descarte_acesso a where a.user_id = auth.uid() and a.reprocesso);
$$;

-- lista de contas para o admin escolher quem lança
create or replace function public.descarte_contas() returns table (id uuid, email text, nome text, admin boolean, reprocesso boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.full_name, p.role = 'admin', coalesce(a.reprocesso, false)
  from public.profiles p left join public.descarte_acesso a on a.user_id = p.id
  where public.is_admin()
  order by p.email;
$$;

create table if not exists public.descarte_reprocesso (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  turno int not null check (turno in (1, 2)),
  inicio time, termino time,
  colaborador text,
  finalizado boolean not null default false,
  finalizado_em timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (data, turno)
);
create table if not exists public.descarte_reprocesso_item (
  id uuid primary key default gen_random_uuid(),
  reprocesso_id uuid not null references public.descarte_reprocesso(id) on delete cascade,
  embalagem_id uuid not null references public.descarte_embalagem(id) on delete restrict,
  inicial int not null default 0 check (inicial >= 0),
  abastecimento int not null default 0 check (abastecimento >= 0),
  horario_abastecimento text,
  sobra int not null default 0 check (sobra >= 0),
  utilizada int generated always as (inicial + abastecimento - sobra) stored,
  unique (reprocesso_id, embalagem_id)
);
alter table public.descarte_reprocesso enable row level security;
alter table public.descarte_reprocesso_item enable row level security;
do $$ declare t text; begin
  foreach t in array array['descarte_reprocesso','descarte_reprocesso_item'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (true)', t);
    execute format('drop policy if exists %1$s_write on public.%1$s', t);
    execute format('create policy %1$s_write on public.%1$s for all to authenticated using (public.descarte_pode_reprocesso()) with check (public.descarte_pode_reprocesso())', t);
  end loop;
end $$;

-- Lança no descarte do dia a soma da quantidade utilizada (1º + 2º turno) por tamanho.
create or replace function public.descarte_reprocesso_lancar(p_data date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.descarte_pode_reprocesso() then raise exception 'Sem permissão para lançar o reprocesso.'; end if;
  if exists (select 1 from public.descarte_reprocesso_item i join public.descarte_reprocesso r on r.id = i.reprocesso_id where r.data = p_data and i.utilizada < 0) then
    raise exception 'Há tamanho com sobra maior que o total disponível. Corrija antes de lançar.';
  end if;
  insert into public.descarte_diario (data, embalagem_id, quantidade)
  select p_data, i.embalagem_id, sum(i.utilizada)::int
  from public.descarte_reprocesso_item i join public.descarte_reprocesso r on r.id = i.reprocesso_id
  where r.data = p_data and r.finalizado group by i.embalagem_id
  on conflict (data, embalagem_id) do update set quantidade = excluded.quantidade;
  get diagnostics n = row_count;
  return n;
end; $$;
grant execute on function public.descarte_reprocesso_lancar(date), public.descarte_contas(), public.descarte_pode_reprocesso() to authenticated;

-- Nome de quem lançou vem da conta logada (não editável)
create or replace function public.descarte_reprocesso_quem() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    select coalesce(nullif(trim(full_name), ''), email) into new.colaborador from public.profiles where id = auth.uid();
    new.created_by := auth.uid();
  end if;
  return new;
end; $$;
drop trigger if exists descarte_reprocesso_quem on public.descarte_reprocesso;
create trigger descarte_reprocesso_quem before insert or update on public.descarte_reprocesso for each row execute function public.descarte_reprocesso_quem();
create or replace function public.descarte_registrar() returns void language sql security definer set search_path = public as $$
  insert into public.descarte_acesso(user_id, email) select auth.uid(), (select email from auth.users where id = auth.uid())
  where auth.uid() is not null on conflict (user_id) do nothing;
$$;
grant execute on function public.descarte_registrar() to authenticated;
create or replace function public.descarte_contas() returns table (id uuid, email text, nome text, admin boolean, reprocesso boolean)
language sql stable security definer set search_path = public as $$
  select a.user_id, coalesce(p.email, a.email), p.full_name, coalesce(p.role = 'admin', false), a.reprocesso
  from public.descarte_acesso a left join public.profiles p on p.id = a.user_id
  where public.is_admin()
  order by 4 desc, 2;
$$;
create or replace function public.descarte_usuario_app() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.descarte_acesso where user_id = auth.uid());
$$;
grant execute on function public.descarte_usuario_app() to authenticated;
drop policy if exists descarte_ia_write on public.descarte_ia;
create policy descarte_ia_write on public.descarte_ia for insert to authenticated with check (public.descarte_usuario_app());
drop policy if exists descarte_ia_update on public.descarte_ia;
create policy descarte_ia_update on public.descarte_ia for update to authenticated using (public.descarte_usuario_app()) with check (public.descarte_usuario_app());
drop policy if exists descarte_ia_delete on public.descarte_ia;
create policy descarte_ia_delete on public.descarte_ia for delete to authenticated using (public.is_admin());

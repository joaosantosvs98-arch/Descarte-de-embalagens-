-- =====================================================================
-- Fornecedores de embalagem + tabela de preços por tamanho × fornecedor
-- com "vale a partir de" (histórico mantido). Aplicado em 23/10/2026.
-- Só tabelas descarte_*. Pode ser rodado mais de uma vez.
-- =====================================================================
begin;

create table if not exists public.descarte_fornecedor (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.descarte_preco (
  id uuid primary key default gen_random_uuid(),
  embalagem_id uuid not null references public.descarte_embalagem(id) on delete cascade,
  fornecedor_id uuid not null references public.descarte_fornecedor(id) on delete restrict,
  valor_unitario numeric(10,4) not null check (valor_unitario >= 0),
  vale_a_partir date not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (embalagem_id, fornecedor_id, vale_a_partir)
);
create index if not exists descarte_preco_lookup_idx on public.descarte_preco(embalagem_id, fornecedor_id, vale_a_partir desc);

alter table public.descarte_embalagem add column if not exists fornecedor_atual_id uuid references public.descarte_fornecedor(id) on delete set null;
alter table public.descarte_diario add column if not exists fornecedor_id uuid references public.descarte_fornecedor(id) on delete restrict;
create index if not exists descarte_diario_forn_idx on public.descarte_diario(fornecedor_id);

-- Preço vigente de um tamanho × fornecedor numa data (último "vale a partir de" <= data;
-- se a data for anterior a todos os preços, usa o mais antigo).
create or replace function public.descarte_preco_vigente(p_emb uuid, p_forn uuid, p_data date)
returns numeric language sql stable as $$
  select coalesce(
    (select valor_unitario from public.descarte_preco where embalagem_id = p_emb and fornecedor_id = p_forn and vale_a_partir <= p_data order by vale_a_partir desc limit 1),
    (select valor_unitario from public.descarte_preco where embalagem_id = p_emb and fornecedor_id = p_forn order by vale_a_partir asc limit 1)
  );
$$;

-- Lançamento diário: fornecedor padrão = fornecedor atual do tamanho; preço congelado = preço vigente do fornecedor na data
create or replace function public.descarte_diario_fill_price()
returns trigger language plpgsql as $$
begin
  if new.fornecedor_id is null then
    select fornecedor_atual_id into new.fornecedor_id from public.descarte_embalagem where id = new.embalagem_id;
  end if;
  if new.valor_unitario is null and new.fornecedor_id is not null then
    new.valor_unitario := public.descarte_preco_vigente(new.embalagem_id, new.fornecedor_id, new.data);
  end if;
  if new.valor_unitario is null then
    select valor_unitario into new.valor_unitario from public.descarte_embalagem where id = new.embalagem_id;
  end if;
  new.updated_at := now();
  return new;
end; $$;

-- descarte_embalagem.valor_unitario passa a ser um espelho do preço de hoje do fornecedor atual
-- (usado no PSO "custo amostrado" e como reserva).
create or replace function public.descarte_hoje() returns date language sql stable as $$ select (now() at time zone 'America/Belem')::date $$;

create or replace function public.descarte_embalagem_before()
returns trigger language plpgsql as $$
begin
  if new.fornecedor_atual_id is null and (tg_op = 'INSERT') then
    select id into new.fornecedor_atual_id from public.descarte_fornecedor where ativo order by created_at limit 1;
  end if;
  if tg_op = 'UPDATE' and new.fornecedor_atual_id is distinct from old.fornecedor_atual_id and new.fornecedor_atual_id is not null then
    new.valor_unitario := coalesce(public.descarte_preco_vigente(new.id, new.fornecedor_atual_id, public.descarte_hoje()), new.valor_unitario);
  end if;
  return new;
end; $$;
drop trigger if exists descarte_embalagem_before on public.descarte_embalagem;
create trigger descarte_embalagem_before before insert or update on public.descarte_embalagem
  for each row execute function public.descarte_embalagem_before();

-- Tamanho novo: cria o preço inicial do fornecedor atual a partir de hoje
create or replace function public.descarte_embalagem_after_insert()
returns trigger language plpgsql as $$
begin
  if new.fornecedor_atual_id is not null and coalesce(new.valor_unitario, 0) > 0 then
    insert into public.descarte_preco(embalagem_id, fornecedor_id, valor_unitario, vale_a_partir)
    values (new.id, new.fornecedor_atual_id, new.valor_unitario, public.descarte_hoje())
    on conflict do nothing;
  end if;
  return new;
end; $$;
drop trigger if exists descarte_embalagem_after_insert on public.descarte_embalagem;
create trigger descarte_embalagem_after_insert after insert on public.descarte_embalagem
  for each row execute function public.descarte_embalagem_after_insert();

create or replace function public.descarte_preco_sync()
returns trigger language plpgsql as $$
declare e uuid := coalesce(new.embalagem_id, old.embalagem_id);
begin
  update public.descarte_embalagem x
     set valor_unitario = coalesce(public.descarte_preco_vigente(x.id, x.fornecedor_atual_id, public.descarte_hoje()), x.valor_unitario)
   where x.id = e and x.fornecedor_atual_id is not null;
  return null;
end; $$;
drop trigger if exists descarte_preco_sync on public.descarte_preco;
create trigger descarte_preco_sync after insert or update or delete on public.descarte_preco
  for each row execute function public.descarte_preco_sync();

-- Seed: "Fornecedor atual" dono de todos os preços atuais das Tabelas Base
insert into public.descarte_fornecedor(nome) values ('Fornecedor atual') on conflict (nome) do nothing;

insert into public.descarte_preco(embalagem_id, fornecedor_id, valor_unitario, vale_a_partir)
select e.id, f.id, e.valor_unitario, date '2026-10-01'
  from public.descarte_embalagem e cross join public.descarte_fornecedor f
 where f.nome = 'Fornecedor atual'
   and not exists (select 1 from public.descarte_preco p where p.embalagem_id = e.id)
on conflict do nothing;

update public.descarte_embalagem set fornecedor_atual_id = (select id from public.descarte_fornecedor where nome = 'Fornecedor atual')
 where fornecedor_atual_id is null;

-- Migra lançamentos existentes (preço gravado não muda)
update public.descarte_diario set fornecedor_id = (select id from public.descarte_fornecedor where nome = 'Fornecedor atual')
 where fornecedor_id is null;

-- RLS igual às demais: leitura = logado; escrita = admin
do $$
declare t text;
begin
  foreach t in array array['descarte_fornecedor','descarte_preco'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_select', t);
    execute format('drop policy if exists %I on public.%I', t||'_insert', t);
    execute format('drop policy if exists %I on public.%I', t||'_update', t);
    execute format('drop policy if exists %I on public.%I', t||'_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t||'_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_admin())', t||'_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_admin()) with check (public.is_admin())', t||'_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin())', t||'_delete', t);
  end loop;
end $$;

grant select, insert, update, delete on public.descarte_fornecedor, public.descarte_preco to authenticated;

commit;

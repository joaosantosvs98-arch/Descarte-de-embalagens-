-- =====================================================================
-- Descarte de Embalagens e PSO — tabelas no projeto Supabase "scalameat"
-- Todas com prefixo descarte_ (não mexe nas tabelas do ScalaMeat).
-- Reaproveita public.profiles e public.is_admin() do ScalaMeat:
--   leitura = qualquer usuário logado; escrita = somente admin.
-- Pode ser rodado mais de uma vez.
-- =====================================================================

create table if not exists public.descarte_embalagem (
  id uuid primary key default gen_random_uuid(),
  tamanho text not null unique,
  valor_unitario numeric(10,4) not null default 0,
  ordem int not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.descarte_motivo (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ordem int not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.descarte_corte (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.descarte_feriado (
  data date primary key,
  descricao text,
  created_at timestamptz not null default now()
);

-- Quantidade descartada por dia e tamanho (aba "Descarte Diário")
create table if not exists public.descarte_diario (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  embalagem_id uuid not null references public.descarte_embalagem(id) on delete restrict,
  quantidade int not null default 0 check (quantidade >= 0),
  valor_unitario numeric(10,4),   -- preço congelado no lançamento (histórico não muda se o preço mudar)
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (data, embalagem_id)
);
create index if not exists descarte_diario_data_idx on public.descarte_diario(data);

-- Ocorrências PSO (aba "Lançamentos PSO")
create table if not exists public.descarte_pso (
  id uuid primary key default gen_random_uuid(),
  mes date not null,                -- 1º dia do mês de referência
  data date,                        -- dia da ocorrência (opcional)
  corte text not null,
  embalagem_id uuid not null references public.descarte_embalagem(id) on delete restrict,
  motivo_id uuid not null references public.descarte_motivo(id) on delete restrict,
  quantidade numeric(10,2) not null default 1 check (quantidade > 0),
  ordem int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists descarte_pso_mes_idx on public.descarte_pso(mes);

-- Preço congelado: preenche valor_unitario com o preço do cadastro se vier vazio
create or replace function public.descarte_diario_fill_price()
returns trigger language plpgsql as $$
begin
  if new.valor_unitario is null then
    select valor_unitario into new.valor_unitario from public.descarte_embalagem where id = new.embalagem_id;
  end if;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists descarte_diario_fill_price on public.descarte_diario;
create trigger descarte_diario_fill_price before insert or update on public.descarte_diario
  for each row execute function public.descarte_diario_fill_price();

-- RLS
do $$
declare t text;
begin
  foreach t in array array['descarte_embalagem','descarte_motivo','descarte_corte','descarte_feriado','descarte_diario','descarte_pso'] loop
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

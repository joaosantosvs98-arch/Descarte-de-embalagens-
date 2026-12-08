-- =====================================================================
-- Descarte de Embalagens — desativar usuários + permissões por tela
-- APLICAR NO PAINEL DO SUPABASE (projeto scalameat, SQL Editor) depois
-- de schema.sql e reprocesso.sql. Pode ser rodado mais de uma vez.
--
-- O que muda:
--  1. descarte_acesso ganha: ativo, pode_lancar, pode_pso, pode_cadastros
--  2. descarte_contas() passa a devolver também ativo, as permissões e
--     o último acesso (auth.users.last_sign_in_at)
--  3. descarte_desativar_usuario() desativa/reativa uma conta, com travas:
--     admin não desativa a si mesmo nem o último admin
--  4. RLS: quem tem a permissão pode escrever na tabela correspondente
--     (descarte_diario <- pode_lancar; descarte_pso <- pode_pso;
--      cadastros <- pode_cadastros). Preços continuam só de admin.
--     Leitura continua liberada para qualquer usuário logado.
--  5. "Remover" definitivo (apagar a conta do Auth) NÃO está aqui: apagar
--     conta do Supabase Auth exige a chave de serviço (service_role), que
--     nunca pode ir para o código do navegador. Desativar bloqueia o acesso
--     e tira a conta das listas; a exclusão definitiva, se for preciso,
--     é feita no painel do Supabase (Authentication > Users).
-- =====================================================================

alter table public.descarte_acesso add column if not exists ativo boolean not null default true;
alter table public.descarte_acesso add column if not exists pode_lancar boolean not null default false;
alter table public.descarte_acesso add column if not exists pode_pso boolean not null default false;
alter table public.descarte_acesso add column if not exists pode_cadastros boolean not null default false;

drop function if exists public.descarte_contas();
create or replace function public.descarte_contas()
returns table (id uuid, email text, nome text, admin boolean, reprocesso boolean,
               ativo boolean, pode_lancar boolean, pode_pso boolean, pode_cadastros boolean,
               ultimo_acesso timestamptz)
language sql stable security definer set search_path = public as $$
  select a.user_id, coalesce(p.email, a.email), p.full_name,
         coalesce(p.role = 'admin', false), a.reprocesso, a.ativo,
         a.pode_lancar, a.pode_pso, a.pode_cadastros, u.last_sign_in_at
  from public.descarte_acesso a
  left join public.profiles p on p.id = a.user_id
  left join auth.users u on u.id = a.user_id
  where public.is_admin()
  order by 4 desc, 2;
$$;
grant execute on function public.descarte_contas() to authenticated;

create or replace function public.descarte_desativar_usuario(p_user_id uuid, p_ativo boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_admin boolean; v_n_admin int;
begin
  if not public.is_admin() then
    raise exception 'Só administradores podem desativar usuários.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Você não pode desativar a sua própria conta.';
  end if;
  select coalesce(role = 'admin', false) into v_admin from public.profiles where id = p_user_id;
  if v_admin and not p_ativo then
    select count(*) into v_n_admin
    from public.profiles p join public.descarte_acesso a on a.user_id = p.id
    where p.role = 'admin' and a.ativo;
    if v_n_admin <= 1 then
      raise exception 'Não dá para desativar o último administrador.';
    end if;
  end if;
  insert into public.descarte_acesso(user_id, ativo)
  values (p_user_id, p_ativo)
  on conflict (user_id) do update set ativo = excluded.ativo, updated_at = now();
end; $$;
grant execute on function public.descarte_desativar_usuario(uuid, boolean) to authenticated;

-- RLS por permissão (substitui as políticas "só admin" dessas tabelas)
do $$
declare
  t text;
  flag text;
begin
  for t, flag in (values
    ('descarte_diario', 'pode_lancar'),
    ('descarte_pso', 'pode_pso'),
    ('descarte_embalagem', 'pode_cadastros'),
    ('descarte_motivo', 'pode_cadastros'),
    ('descarte_corte', 'pode_cadastros'),
    ('descarte_feriado', 'pode_cadastros')
  ) loop
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.is_admin() or exists (select 1 from public.descarte_acesso a where a.user_id = auth.uid() and a.%I))',
      t || '_insert', t, flag);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.is_admin() or exists (select 1 from public.descarte_acesso a where a.user_id = auth.uid() and a.%I)) with check (public.is_admin() or exists (select 1 from public.descarte_acesso a where a.user_id = auth.uid() and a.%I))',
      t || '_update', t, flag, flag);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.is_admin() or exists (select 1 from public.descarte_acesso a where a.user_id = auth.uid() and a.%I))',
      t || '_delete', t, flag);
  end loop;
end $$;

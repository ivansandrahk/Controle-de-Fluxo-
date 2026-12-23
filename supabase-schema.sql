-- Execute este SQL no SQL Editor do seu projeto Supabase
-- Ele cria a tabela para sincronizar os atendimentos entre PC e celular.

create table if not exists public.atendimentos (
  id text primary key,
  name text not null,
  service text,
  done boolean not null default false,
  done_at bigint,
  closed boolean not null default false,
  closed_at bigint,
  extended boolean not null default false,
  extended_at bigint,
  created_at bigint not null,
  updated_at bigint not null
);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.atendimentos to anon, authenticated;

alter table public.atendimentos enable row level security;

-- Política simples para uso pessoal com a chave anon/publishable.
-- Se quiser restringir a um login específico no futuro, substitua "using (true)" por regras de auth.
drop policy if exists "allow_all_atendimentos" on public.atendimentos;
create policy "allow_all_atendimentos"
  on public.atendimentos
  for all
  to anon, authenticated
  using (true)
  with check (true);

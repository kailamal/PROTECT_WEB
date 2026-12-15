create index if not exists documents_created_at_idx on public.documents (created_at);

create or replace function protect_private.shared_document_count(activity_date date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
    select case when (select protect_private.app_role()) = 'administrator' then (
        select count(*)
        from public.documents
        where created_at >= (activity_date::timestamp at time zone 'Asia/Manila')
          and created_at < ((activity_date + 1)::timestamp at time zone 'Asia/Manila')
    ) end;
$$;

revoke all on function protect_private.shared_document_count(date) from public, anon, authenticated;
grant execute on function protect_private.shared_document_count(date) to authenticated;

create or replace function public.shared_document_count(activity_date date)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
    select protect_private.shared_document_count(activity_date);
$$;

revoke all on function public.shared_document_count(date) from public, anon, authenticated;
grant execute on function public.shared_document_count(date) to authenticated;

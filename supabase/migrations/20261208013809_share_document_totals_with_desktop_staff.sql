create or replace function protect_private.shared_document_count(activity_date date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
    select case when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer') then (
        select count(*)
        from public.documents
        where created_at >= (activity_date::timestamp at time zone 'Asia/Manila')
          and created_at < ((activity_date + 1)::timestamp at time zone 'Asia/Manila')
    ) end;
$$;

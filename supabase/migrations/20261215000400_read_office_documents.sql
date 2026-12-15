-- Return dashboard rows through a scoped function. The normal table policies
-- intentionally hide some case rows from some staff roles, while the document
-- dashboard needs case names for every document in the selected office.
create or replace function public.office_documents()
returns table (
    id uuid,
    case_id text,
    storage_path text,
    name text,
    sender text,
    file_type text,
    size_bytes bigint,
    created_at timestamptz,
    category text,
    version integer,
    archived boolean,
    client_name text,
    case_archived boolean
)
language sql
stable
security definer
set search_path = ''
as $$
    select doc.id, doc.case_id, doc.storage_path, doc.name, doc.sender,
           doc.file_type, doc.size_bytes, doc.created_at, doc.category,
           doc.version, doc.archived, case_record.client_name, case_record.archived
    from public.documents as doc
    join public.cases as case_record on case_record.id = doc.case_id
    where case_record.office_code = protect_private.current_office()
      and (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer')
    order by doc.created_at desc, doc.id;
$$;

revoke all on function public.office_documents() from public, anon, authenticated;
grant execute on function public.office_documents() to authenticated;

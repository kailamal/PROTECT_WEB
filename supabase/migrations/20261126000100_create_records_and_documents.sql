alter table public.cases
    add column details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
    add column revision uuid not null default gen_random_uuid();

alter table public.documents
    add column sender text not null default '',
    add column file_type text check (file_type in ('PDF', 'JPG', 'PNG'));

create index if not exists documents_case_id_idx on public.documents (case_id);

grant delete on public.cases, public.documents to authenticated;
create policy "Delete accessible cases" on public.cases
    for delete to authenticated using (protect_private.can_case(id));
create policy "Delete accessible case documents" on public.documents
    for delete to authenticated using (protect_private.can_case(case_id));

-- Existence must be checked even if the uploader later loses access to the case.
create function protect_private.document_path_is_linked(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (select 1 from public.documents where storage_path = object_name);
$$;
revoke all on function protect_private.document_path_is_linked(text) from public, anon, authenticated;
grant execute on function protect_private.document_path_is_linked(text) to authenticated;

alter policy "Read case documents" on storage.objects using (
    bucket_id = 'protect-documents' and (
        protect_private.can_case((storage.foldername(name))[1])
        or (
            not protect_private.document_path_is_linked(name)
            and (
                (select protect_private.app_role()) = 'supervisor'
                or ((select protect_private.app_role()) = 'officer'
                    and owner_id = (select auth.uid())::text)
            )
        )
    )
);
alter policy "Remove own failed upload" on storage.objects using (
    bucket_id = 'protect-documents'
    and not protect_private.document_path_is_linked(name)
    and (
        (select protect_private.app_role()) = 'supervisor'
        or ((select protect_private.app_role()) = 'officer'
            and owner_id = (select auth.uid())::text)
    )
);

-- Lock the case so a new document cannot be committed while the case is deleted.
create function public.delete_case_record(case_ref text, expected_revision uuid)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
    paths text[];
begin
    perform 1 from public.cases
        where id = case_ref and revision = expected_revision for update;
    if not found then
        raise exception 'Case unavailable or changed';
    end if;

    with removed as (
        delete from public.documents where case_id = case_ref returning storage_path
    )
    select coalesce(array_agg(storage_path), array[]::text[]) into paths from removed;

    delete from public.cases where id = case_ref;
    return paths;
end;
$$;
revoke all on function public.delete_case_record(text, uuid) from public, anon, authenticated;
grant execute on function public.delete_case_record(text, uuid) to authenticated;

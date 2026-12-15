create table protect_private.case_read_shares (
    owner_id uuid not null references public.official_profiles(id) on delete cascade,
    reader_id uuid not null references public.official_profiles(id) on delete cascade,
    primary key (owner_id, reader_id),
    check (owner_id <> reader_id)
);
alter table protect_private.case_read_shares enable row level security;
revoke all privileges on table protect_private.case_read_shares from public, anon, authenticated;

create function protect_private.can_read_shared_case(case_ref text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1
        from public.cases as c
        join protect_private.case_read_shares as s on s.owner_id = c.officer_id
        join public.official_profiles as owner_profile on owner_profile.id = s.owner_id
        where c.id = case_ref
          and s.reader_id = (select auth.uid())
          and owner_profile.is_active
          and (select protect_private.app_role()) in ('officer', 'administrator', 'supervisor')
    );
$$;
revoke all on function protect_private.can_read_shared_case(text) from public, anon, authenticated;
grant execute on function protect_private.can_read_shared_case(text) to authenticated;

create policy "Read explicitly shared cases" on public.cases
    for select to authenticated using (protect_private.can_read_shared_case(id));
create policy "Read explicitly shared case documents" on public.documents
    for select to authenticated using (protect_private.can_read_shared_case(case_id));
create policy "Read explicitly shared document files" on storage.objects
    for select to authenticated using (
        bucket_id = 'protect-documents'
        and protect_private.document_path_is_linked(name)
        and protect_private.can_read_shared_case((storage.foldername(name))[1])
    );

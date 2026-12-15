create table protect_private.shared_case_file_cleanup (
    actor_id uuid not null references public.official_profiles(id) on delete cascade,
    storage_path text not null,
    expires_at timestamptz not null,
    primary key (actor_id, storage_path)
);
alter table protect_private.shared_case_file_cleanup enable row level security;
revoke all privileges on table protect_private.shared_case_file_cleanup from public, anon, authenticated;

create function protect_private.can_clean_shared_case_file(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select (select protect_private.app_role()) in ('officer', 'administrator', 'supervisor')
       and not protect_private.document_path_is_linked(object_name)
       and exists (
           select 1 from protect_private.shared_case_file_cleanup as cleanup
           where cleanup.actor_id = (select auth.uid())
             and cleanup.storage_path = object_name
             and cleanup.expires_at > now()
       );
$$;
revoke all on function protect_private.can_clean_shared_case_file(text) from public, anon, authenticated;
grant execute on function protect_private.can_clean_shared_case_file(text) to authenticated;

create policy "Read detached shared case files for cleanup" on storage.objects
    for select to authenticated using (
        bucket_id = 'protect-documents' and protect_private.can_clean_shared_case_file(name)
    );
create policy "Remove detached shared case files" on storage.objects
    for delete to authenticated using (
        bucket_id = 'protect-documents' and protect_private.can_clean_shared_case_file(name)
    );

create function protect_private.manage_shared_case(case_ref text, expected_revision uuid, case_action text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    saved_case public.cases%rowtype;
    paths text[];
    next_revision uuid;
begin
    if case_action is null or case_action not in ('terminate', 'restore', 'delete') then
        raise exception 'Unsupported case action' using errcode = '22023';
    end if;

    select c.* into saved_case
    from public.cases as c
    where c.id = case_ref and protect_private.can_read_shared_case(c.id)
    for update;
    if not found then
        raise exception 'Access denied for shared case' using errcode = '42501';
    end if;
    if saved_case.revision is distinct from expected_revision then
        raise exception 'Case changed' using errcode = '40001';
    end if;

    if case_action = 'delete' then
        with removed as (
            delete from public.documents as d where d.case_id = case_ref returning d.storage_path
        )
        select coalesce(array_agg(removed.storage_path), array[]::text[]) into paths from removed;

        delete from public.cases as c where c.id = case_ref;
        delete from protect_private.shared_case_file_cleanup where expires_at <= now();
        insert into protect_private.shared_case_file_cleanup (actor_id, storage_path, expires_at)
        select (select auth.uid()), file_path, now() + interval '1 hour'
        from unnest(paths) as file_path
        on conflict (actor_id, storage_path) do update set expires_at = excluded.expires_at;
        return jsonb_build_object('paths', paths);
    end if;

    next_revision := gen_random_uuid();
    update public.cases as c
    set archived = (case_action = 'terminate'),
        revision = next_revision,
        details = saved_case.details || jsonb_build_object('history',
            jsonb_build_array(jsonb_build_object(
                'date', to_char(now() at time zone 'Asia/Manila', 'DD Mon YYYY'),
                'title', case when case_action = 'terminate' then 'Case terminated' else 'Case restored' end
            )) || case when jsonb_typeof(saved_case.details->'history') = 'array'
                       then saved_case.details->'history' else '[]'::jsonb end)
    where c.id = case_ref;
    return jsonb_build_object('revision', next_revision);
end;
$$;
revoke all on function protect_private.manage_shared_case(text, uuid, text) from public, anon, authenticated;
grant execute on function protect_private.manage_shared_case(text, uuid, text) to authenticated;

create function public.manage_shared_case(case_ref text, expected_revision uuid, case_action text)
returns jsonb language sql security invoker set search_path = ''
as $$
    select protect_private.manage_shared_case(case_ref, expected_revision, case_action);
$$;
revoke all on function public.manage_shared_case(text, uuid, text) from public, anon, authenticated;
grant execute on function public.manage_shared_case(text, uuid, text) to authenticated;

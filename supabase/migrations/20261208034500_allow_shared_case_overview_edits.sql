create function protect_private.update_shared_case_overview(
    case_ref text, expected_revision uuid, overview_changes jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    next_revision uuid;
    detail_changes jsonb;
    allowed_fields constant text[] := array[
        'client', 'supervision', 'docket', 'court', 'criminalCase', 'offense', 'rehab',
        'complied', 'age', 'sex', 'area', 'occupation', 'education', 'remarks', 'contact',
        'start', 'end', 'category', 'status', 'received', 'granted', 'term'
    ];
begin
    if not protect_private.can_read_shared_case(case_ref) then
        raise exception 'Access denied for shared case' using errcode = '42501';
    end if;

    if jsonb_typeof(overview_changes) is distinct from 'object'
        or overview_changes - allowed_fields <> '{}'::jsonb
        or nullif(btrim(overview_changes->>'client'), '') is null
        or coalesce(overview_changes->>'supervision', '') not in ('Probation', 'Parole')
        or exists (
            select 1 from jsonb_each(overview_changes) as field
            where jsonb_typeof(field.value) <> 'string' or length(field.value #>> '{}') > 160
        ) then
        raise exception 'Invalid case overview fields' using errcode = '22023';
    end if;

    detail_changes := overview_changes - array['client', 'supervision'];
    if coalesce(detail_changes->>'start', '') <> '' then
        detail_changes := detail_changes || '{"startStatus":""}'::jsonb;
    end if;
    if coalesce(detail_changes->>'end', '') <> '' then
        detail_changes := detail_changes || '{"endStatus":""}'::jsonb;
    end if;

    update public.cases as c
    set client_name = btrim(overview_changes->>'client'),
        supervision = overview_changes->>'supervision',
        details = c.details || detail_changes || jsonb_build_object('history',
            jsonb_build_array(jsonb_build_object(
                'date', to_char(now() at time zone 'Asia/Manila', 'DD Mon YYYY'),
                'title', 'Case overview updated'
            )) || case when jsonb_typeof(c.details->'history') = 'array'
                       then c.details->'history' else '[]'::jsonb end),
        revision = gen_random_uuid()
    where c.id = case_ref
      and c.revision = expected_revision
      and protect_private.can_read_shared_case(c.id)
      and (lower(btrim(coalesce(detail_changes->>'status', ''))) <> 'terminated'
           or lower(btrim(coalesce(c.details->>'status', c.status))) = 'terminated')
    returning c.revision into next_revision;

    if not found then
        raise exception 'Case changed or this update is unavailable' using errcode = '40001';
    end if;
    return next_revision;
end;
$$;
revoke all on function protect_private.update_shared_case_overview(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function protect_private.update_shared_case_overview(text, uuid, jsonb) to authenticated;

create function public.update_shared_case_overview(case_ref text, expected_revision uuid, overview_changes jsonb)
returns uuid
language sql
security invoker
set search_path = ''
as $$
    select protect_private.update_shared_case_overview(case_ref, expected_revision, overview_changes);
$$;
revoke all on function public.update_shared_case_overview(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.update_shared_case_overview(text, uuid, jsonb) to authenticated;

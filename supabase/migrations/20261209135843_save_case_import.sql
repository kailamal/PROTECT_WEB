create function public.save_case_import(new_cases jsonb, replacement_cases jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
    incoming record;
    incoming_docket text;
    incoming_name text;
begin
    -- Serialize imports so a second import can detect cases the first just added.
    perform pg_catalog.pg_advisory_xact_lock(627410931);

    for incoming in
        select * from jsonb_to_recordset(replacement_cases) as entry(
            id text, expected_revision uuid, revision uuid,
            client_name text, supervision text, details jsonb
        )
    loop
        update public.cases
        set client_name = incoming.client_name,
            supervision = incoming.supervision,
            details = incoming.details,
            revision = incoming.revision
        where id = incoming.id and revision = incoming.expected_revision;
        if not found then
            raise exception 'A matching case changed or cannot be replaced. Import the file again to review the matches.'
                using errcode = '40001';
        end if;
    end loop;

    for incoming in
        select * from jsonb_to_recordset(new_cases) as entry(
            id text, revision uuid, client_name text, supervision text,
            details jsonb, created_at timestamptz
        )
    loop
        incoming_docket := lower(btrim(regexp_replace(coalesce(incoming.details->>'docket', ''), '[[:space:]]+', ' ', 'g')));
        incoming_name := lower(btrim(regexp_replace(incoming.client_name, '[[:space:]]+', ' ', 'g')));
        if exists (
            select 1
            from public.cases as existing
            cross join lateral (
                select lower(btrim(regexp_replace(coalesce(existing.details->>'docket', ''), '[[:space:]]+', ' ', 'g'))) as docket
            ) as normalized
            where (incoming_docket <> '' and normalized.docket = incoming_docket)
                or ((incoming_docket = '' or normalized.docket = '')
                    and lower(btrim(regexp_replace(existing.client_name, '[[:space:]]+', ' ', 'g'))) = incoming_name)
        ) then
            raise exception 'A matching case was added or changed. Import the file again to review it.'
                using errcode = '40001';
        end if;

        insert into public.cases (id, revision, client_name, supervision, details, created_at)
        values (incoming.id, incoming.revision, incoming.client_name, incoming.supervision, incoming.details, incoming.created_at);
    end loop;
end;
$$;

revoke all on function public.save_case_import(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_case_import(jsonb, jsonb) to authenticated;

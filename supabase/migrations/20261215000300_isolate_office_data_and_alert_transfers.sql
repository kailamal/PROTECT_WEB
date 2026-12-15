alter table public.cases
    add column office_code text;

update public.cases
set office_code = 'digos';

alter table public.cases
    alter column office_code set not null,
    add constraint cases_office_code_check
        check (office_code in ('digos', 'davao', 'tagum', 'bansalan'));

create index cases_office_code_idx on public.cases (office_code);

alter table public.walk_in_visits
    add column office_code text;

update public.walk_in_visits
set office_code = 'digos';

alter table public.walk_in_visits
    alter column office_code set not null,
    add constraint walk_in_visits_office_code_check
        check (office_code in ('digos', 'davao', 'tagum', 'bansalan'));

create index walk_in_visits_office_date_idx
    on public.walk_in_visits (office_code, date desc, time desc, id);

create function protect_private.current_office()
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when lower(btrim(coalesce(account.raw_user_meta_data->>'profile_office', '')))
             in ('digos', 'davao', 'tagum', 'bansalan')
        then lower(btrim(account.raw_user_meta_data->>'profile_office'))
    end
    from auth.users as account
    where account.id = (select auth.uid());
$$;
revoke all on function protect_private.current_office() from public, anon, authenticated;
grant execute on function protect_private.current_office() to authenticated;

create function protect_private.case_belongs_to_current_office(case_ref text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.cases as case_record
        where case_record.id = case_ref
          and case_record.office_code = protect_private.current_office()
    );
$$;
revoke all on function protect_private.case_belongs_to_current_office(text) from public, anon, authenticated;
grant execute on function protect_private.case_belongs_to_current_office(text) to authenticated;

create function protect_private.case_reference_exists(case_ref text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (select 1 from public.cases where id = case_ref);
$$;
revoke all on function protect_private.case_reference_exists(text) from public, anon, authenticated;

create function protect_private.can_access_office_case_file(object_name text, object_owner_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select protect_private.case_belongs_to_current_office((storage.foldername(object_name))[1])
        or protect_private.can_clean_shared_case_file(object_name)
        or (
            not protect_private.document_path_is_linked(object_name)
            and not protect_private.case_reference_exists((storage.foldername(object_name))[1])
            and (
                (select protect_private.app_role()) = 'supervisor'
                or object_owner_id = (select auth.uid())::text
            )
        );
$$;
revoke all on function protect_private.can_access_office_case_file(text, text) from public, anon, authenticated;
grant execute on function protect_private.can_access_office_case_file(text, text) to authenticated;

create function protect_private.assign_case_office()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.office_code := protect_private.current_office();
    if new.office_code is null then
        raise exception 'Choose a valid office before creating records.' using errcode = '42501';
    end if;
    return new;
end;
$$;
revoke all on function protect_private.assign_case_office() from public, anon, authenticated;

create trigger assign_case_office
before insert on public.cases
for each row execute function protect_private.assign_case_office();

create function protect_private.assign_walk_in_office()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.office_code := protect_private.current_office();
    if new.office_code is null then
        raise exception 'Choose a valid office before submitting walk-ins.' using errcode = '42501';
    end if;
    return new;
end;
$$;
revoke all on function protect_private.assign_walk_in_office() from public, anon, authenticated;

create trigger assign_walk_in_office
before insert on public.walk_in_visits
for each row execute function protect_private.assign_walk_in_office();

create policy "Office isolation for cases" on public.cases
    as restrictive for all to authenticated
    using (office_code = protect_private.current_office())
    with check (office_code = protect_private.current_office());

create policy "Office isolation for documents" on public.documents
    as restrictive for all to authenticated
    using (protect_private.case_belongs_to_current_office(case_id))
    with check (protect_private.case_belongs_to_current_office(case_id));

create policy "Office isolation for walk-ins" on public.walk_in_visits
    as restrictive for all to authenticated
    using (office_code = protect_private.current_office())
    with check (office_code = protect_private.current_office());

create policy "Office isolation for case files" on storage.objects
    as restrictive for all to authenticated
    using (
        bucket_id <> 'protect-documents'
        or protect_private.can_access_office_case_file(name, owner_id)
    )
    with check (
        bucket_id <> 'protect-documents'
        or protect_private.can_access_office_case_file(name, owner_id)
    );

create or replace function protect_private.can_read_shared_case(case_ref text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.cases as case_record
        join protect_private.case_read_shares as share
          on share.owner_id = case_record.officer_id
        join public.official_profiles as owner_profile
          on owner_profile.id = share.owner_id
        where case_record.id = case_ref
          and case_record.office_code = protect_private.current_office()
          and share.reader_id = (select auth.uid())
          and owner_profile.is_active
          and (select protect_private.app_role()) in ('officer', 'administrator', 'supervisor')
    );
$$;
revoke all on function protect_private.can_read_shared_case(text) from public, anon, authenticated;
grant execute on function protect_private.can_read_shared_case(text) to authenticated;

create or replace function protect_private.shared_document_count(activity_date date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer')
             and protect_private.current_office() is not null
        then (
            select count(*)
            from public.documents as doc
            join public.cases as case_record on case_record.id = doc.case_id
            where case_record.office_code = protect_private.current_office()
              and doc.created_at >= (activity_date::timestamp at time zone 'Asia/Manila')
              and doc.created_at < ((activity_date + 1)::timestamp at time zone 'Asia/Manila')
        )
    end;
$$;

create or replace function protect_private.shared_document_period_count(activity_date date, activity_period text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
    with boundaries as (
        select case activity_period
                   when 'month' then date_trunc('month', activity_date::timestamp)
                   when 'year' then date_trunc('year', activity_date::timestamp)
               end as starts_at,
               case activity_period
                   when 'month' then interval '1 month'
                   when 'year' then interval '1 year'
               end as duration
    )
    select case
        when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer')
             and protect_private.current_office() is not null
             and boundaries.starts_at is not null
        then (
            select count(*)
            from public.documents as doc
            join public.cases as case_record on case_record.id = doc.case_id
            where case_record.office_code = protect_private.current_office()
              and doc.created_at >= (boundaries.starts_at at time zone 'Asia/Manila')
              and doc.created_at < ((boundaries.starts_at + boundaries.duration) at time zone 'Asia/Manila')
        )
    end
    from boundaries;
$$;

create or replace function protect_private.my_workspace_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer')
             and protect_private.current_office() is not null
        then jsonb_build_object(
            'documents', (
                select count(*)
                from public.documents as doc
                join public.cases as case_record on case_record.id = doc.case_id
                where doc.uploaded_by = (select auth.uid())
                  and case_record.office_code = protect_private.current_office()
            ),
            'active_cases', (
                select count(*)
                from public.cases
                where officer_id = (select auth.uid())
                  and office_code = protect_private.current_office()
                  and not archived
            ),
            'archived_cases', (
                select count(*)
                from public.cases
                where officer_id = (select auth.uid())
                  and office_code = protect_private.current_office()
                  and archived
            ),
            'recent_activity', (
                select coalesce(
                    jsonb_agg(
                        jsonb_build_object('kind', event.kind, 'created_at', event.created_at)
                        order by event.created_at desc, event.kind, event.id
                    ),
                    '[]'::jsonb
                )
                from (
                    select activity.kind, activity.created_at, activity.id
                    from (
                        select 'record' as kind, created_at, id
                        from public.cases
                        where officer_id = (select auth.uid())
                          and office_code = protect_private.current_office()
                        union all
                        select 'document' as kind, doc.created_at, doc.id::text
                        from public.documents as doc
                        join public.cases as case_record on case_record.id = doc.case_id
                        where doc.uploaded_by = (select auth.uid())
                          and case_record.office_code = protect_private.current_office()
                    ) as activity
                    order by activity.created_at desc, activity.kind, activity.id
                    limit 10
                ) as event
            )
        )
    end;
$$;

alter table protect_private.account_access_events
    add column source_office text,
    add column target_office text;

alter table protect_private.account_access_events
    add constraint account_access_events_source_office_check
        check (source_office is null or source_office in ('unassigned', 'digos', 'davao', 'tagum', 'bansalan')),
    add constraint account_access_events_target_office_check
        check (target_office is null or target_office in ('digos', 'davao', 'tagum', 'bansalan'));

update protect_private.account_access_events as event
set target_office = lower(btrim(account.raw_user_meta_data->>'profile_office'))
from auth.users as account
where event.event_type = 'sign_in_attempt'
  and lower(account.email) = lower(event.attempted_email)
  and lower(btrim(coalesce(account.raw_user_meta_data->>'profile_office', '')))
      in ('digos', 'davao', 'tagum', 'bansalan');

update protect_private.account_access_events
set target_office = case
    when lower(details) like 'digos%' then 'digos'
    when lower(details) like 'davao%' then 'davao'
    when lower(details) like 'tagum%' then 'tagum'
    when lower(details) like 'bansalan%' then 'bansalan'
end
where event_type = 'office_change_attempt'
  and target_office is null;

create index account_access_events_target_office_created_at_idx
    on protect_private.account_access_events (target_office, created_at desc)
    where target_office is not null;

create or replace function public.record_sign_in_attempt(attempted_email text, client_platform text default 'web')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_email text := lower(btrim(attempted_email));
    normalized_client_platform text := lower(btrim(coalesce(client_platform, '')));
    account_is_registered boolean;
    account_office text;
    event_id uuid;
begin
    if normalized_email is null
       or char_length(normalized_email) > 254
       or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        return null;
    end if;
    if normalized_client_platform not in ('web', 'mobile') then
        raise exception 'A valid client platform is required.';
    end if;

    if (
        select count(*)
        from protect_private.account_access_events as event
        where event.event_type = 'sign_in_attempt'
          and lower(event.attempted_email) = normalized_email
          and event.created_at >= now() - interval '10 minutes'
    ) >= 10 then
        return null;
    end if;

    select account.raw_user_meta_data->>'profile_office'
    into account_office
    from auth.users as account
    where lower(account.email) = normalized_email;
    account_is_registered := found;

    if lower(btrim(coalesce(account_office, ''))) not in ('digos', 'davao', 'tagum', 'bansalan') then
        account_office := null;
    else
        account_office := lower(btrim(account_office));
    end if;

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (
        event_type, attempted_email, account_exists, client_platform, target_office
    )
    values ('sign_in_attempt', btrim(attempted_email), account_is_registered, normalized_client_platform, account_office)
    returning id into event_id;

    return event_id;
end;
$$;

create function public.record_office_transfer(
    source_office text,
    target_office text,
    client_platform text default 'web'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_source text := coalesce(nullif(lower(btrim(coalesce(source_office, ''))), ''), 'unassigned');
    normalized_target text := lower(btrim(coalesce(target_office, '')));
    normalized_platform text := lower(btrim(coalesce(client_platform, '')));
    event_id uuid;
begin
    if (select auth.uid()) is null
       or (select protect_private.app_role()) not in (
           'administrator', 'supervisor', 'officer', 'mobile_walk_ins'
       ) then
        raise exception 'Office transfers require an active staff account.';
    end if;
    if normalized_target is null
       or normalized_target not in ('digos', 'davao', 'tagum', 'bansalan')
       or protect_private.current_office() is distinct from normalized_target
       or normalized_source not in ('unassigned', 'digos', 'davao', 'tagum', 'bansalan')
       or normalized_source is not distinct from normalized_target then
        raise exception 'The completed office transfer is invalid.';
    end if;
    if normalized_platform not in ('web', 'mobile') then
        raise exception 'A valid client platform is required.';
    end if;

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (
        event_type, actor_id, details, client_platform, source_office, target_office
    )
    values (
        'office_change_attempt', (select auth.uid()), normalized_target,
        normalized_platform, normalized_source, normalized_target
    )
    returning id into event_id;

    return event_id;
end;
$$;

create or replace function public.account_access_activity()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', activity.id,
                'event_type', activity.event_type,
                'attempted_email', activity.attempted_email,
                'account_exists', activity.account_exists,
                'actor_email', activity.actor_email,
                'details', activity.details,
                'client_platform', activity.client_platform,
                'source_office', activity.source_office,
                'target_office', activity.target_office,
                'created_at', activity.created_at,
                'acknowledged', exists (
                    select 1
                    from protect_private.account_access_event_acknowledgements as acknowledgement
                    where acknowledgement.event_id = activity.id
                      and acknowledgement.account_id = (select auth.uid())
                )
            ) order by activity.created_at desc
        ),
        '[]'::jsonb
    )
    from (
        select event.id, event.event_type, event.attempted_email, event.account_exists,
               actor.email as actor_email, event.details, event.client_platform,
               event.source_office, event.target_office, event.created_at
        from protect_private.account_access_events as event
        left join auth.users as actor on actor.id = event.actor_id
        where event.created_at >= now() - interval '90 days'
          and (
              (
                  event.event_type = 'sign_in_attempt'
                  and (select auth.uid()) is not null
                  and (select protect_private.app_role()) in (
                      'administrator', 'supervisor', 'officer', 'mobile_walk_ins'
                  )
                  and (
                      event.target_office = protect_private.current_office()
                      or (event.target_office is null
                          and (select protect_private.app_role()) in ('administrator', 'supervisor'))
                  )
              )
              or (
                  event.event_type = 'office_change_attempt'
                  and (
                      event.actor_id = (select auth.uid())
                      or event.target_office = protect_private.current_office()
                      or (
                          (select protect_private.app_role()) in ('administrator', 'supervisor')
                          and event.target_office is null
                          and exists (
                              select 1
                              from auth.users as actor_account
                              where actor_account.id = event.actor_id
                                and lower(btrim(coalesce(actor_account.raw_user_meta_data->>'profile_office', '')))
                                    = protect_private.current_office()
                          )
                      )
                  )
              )
          )
        order by event.created_at desc
        limit 200
    ) as activity;
$$;

create or replace function public.acknowledge_account_access_event(requested_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_account_id uuid := (select auth.uid());
    account_role text := (select protect_private.app_role());
begin
    if current_account_id is null
       or account_role not in ('administrator', 'supervisor', 'officer', 'mobile_walk_ins') then
        raise exception 'An active staff account is required to acknowledge activity.';
    end if;

    if not exists (
        select 1
        from protect_private.account_access_events as event
        where event.id = requested_event_id
          and (
              (
                  event.event_type = 'sign_in_attempt'
                  and (
                      event.target_office = protect_private.current_office()
                      or (event.target_office is null and account_role in ('administrator', 'supervisor'))
                  )
              )
              or (
                  event.event_type = 'office_change_attempt'
                  and (
                      event.actor_id = current_account_id
                      or event.target_office = protect_private.current_office()
                      or (
                          account_role in ('administrator', 'supervisor')
                          and event.target_office is null
                          and exists (
                              select 1
                              from auth.users as actor_account
                              where actor_account.id = event.actor_id
                                and lower(btrim(coalesce(actor_account.raw_user_meta_data->>'profile_office', '')))
                                    = protect_private.current_office()
                          )
                      )
                  )
              )
          )
    ) then
        raise exception 'This account cannot acknowledge the requested activity.';
    end if;

    insert into protect_private.account_access_event_acknowledgements (event_id, account_id)
    values (requested_event_id, current_account_id)
    on conflict (event_id, account_id) do nothing;
end;
$$;

revoke all on function public.record_office_transfer(text, text, text) from public, anon, authenticated;
grant execute on function public.record_office_transfer(text, text, text) to authenticated;
revoke all on function public.account_access_activity() from public, anon, authenticated;
grant execute on function public.account_access_activity() to authenticated;
revoke all on function public.acknowledge_account_access_event(uuid) from public, anon, authenticated;
grant execute on function public.acknowledge_account_access_event(uuid) to authenticated;

notify pgrst, 'reload schema';

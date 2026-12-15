create table protect_private.account_access_events (
    id uuid primary key default gen_random_uuid(),
    event_type text not null check (event_type in ('sign_in_attempt', 'office_change_attempt')),
    attempted_email text,
    actor_id uuid references auth.users(id) on delete cascade,
    details text,
    created_at timestamptz not null default now(),
    check (
        (event_type = 'sign_in_attempt' and attempted_email is not null and actor_id is null)
        or (event_type = 'office_change_attempt' and attempted_email is null and actor_id is not null)
    ),
    check (attempted_email is null or char_length(attempted_email) <= 254),
    check (details is null or char_length(details) <= 120)
);

alter table protect_private.account_access_events enable row level security;
revoke all privileges on table protect_private.account_access_events from public, anon, authenticated;

create index account_access_events_created_at_idx
    on protect_private.account_access_events (created_at desc);
create index account_access_events_email_created_at_idx
    on protect_private.account_access_events (lower(attempted_email), created_at desc)
    where event_type = 'sign_in_attempt';
create index account_access_events_actor_created_at_idx
    on protect_private.account_access_events (actor_id, created_at desc)
    where event_type = 'office_change_attempt';

create function public.record_sign_in_attempt(attempted_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_email text := lower(btrim(attempted_email));
    event_id uuid;
begin
    if normalized_email is null
       or char_length(normalized_email) > 254
       or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        return null;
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

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (event_type, attempted_email)
    values ('sign_in_attempt', btrim(attempted_email))
    returning id into event_id;

    return event_id;
end;
$$;

create function public.record_office_change_attempt(office_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    event_id uuid;
begin
    if (select auth.uid()) is null
       or (select protect_private.app_role()) not in (
           'administrator', 'supervisor', 'officer', 'mobile_walk_ins'
       ) then
        raise exception 'Office changes require an active staff account.';
    end if;
    if office_name is null or char_length(btrim(office_name)) not between 1 and 120 then
        raise exception 'A valid office is required.';
    end if;

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (event_type, actor_id, details)
    values ('office_change_attempt', (select auth.uid()), btrim(office_name))
    returning id into event_id;

    return event_id;
end;
$$;

create function public.account_access_activity()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'event_type', activity.event_type,
                'attempted_email', activity.attempted_email,
                'actor_email', activity.actor_email,
                'details', activity.details,
                'created_at', activity.created_at
            ) order by activity.created_at desc
        ),
        '[]'::jsonb
    )
    from (
        select event.event_type, event.attempted_email, actor.email as actor_email, event.details, event.created_at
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
              )
              or (
                  event.event_type = 'office_change_attempt'
                  and (
                      event.actor_id = (select auth.uid())
                      or (select protect_private.app_role()) in ('administrator', 'supervisor')
                  )
              )
          )
        order by event.created_at desc
        limit 200
    ) as activity;
$$;

revoke all on function public.record_sign_in_attempt(text) from public, anon, authenticated;
revoke all on function public.record_office_change_attempt(text) from public, anon, authenticated;
revoke all on function public.account_access_activity() from public, anon, authenticated;
grant execute on function public.record_sign_in_attempt(text) to anon, authenticated;
grant execute on function public.record_office_change_attempt(text) to authenticated;
grant execute on function public.account_access_activity() to authenticated;

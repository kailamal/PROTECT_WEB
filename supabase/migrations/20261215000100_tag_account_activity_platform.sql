alter table protect_private.account_access_events
    add column if not exists client_platform text not null default 'web';

alter table protect_private.account_access_events
    drop constraint if exists account_access_events_client_platform_check;
alter table protect_private.account_access_events
    add constraint account_access_events_client_platform_check
    check (client_platform in ('web', 'mobile'));

drop function if exists public.record_sign_in_attempt(text);
create function public.record_sign_in_attempt(attempted_email text, client_platform text default 'web')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_email text := lower(btrim(attempted_email));
    normalized_client_platform text := lower(btrim(coalesce(client_platform, '')));
    account_is_registered boolean;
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

    select exists (
        select 1
        from auth.users as account
        where lower(account.email) = normalized_email
    ) into account_is_registered;

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (
        event_type, attempted_email, account_exists, client_platform
    )
    values ('sign_in_attempt', btrim(attempted_email), account_is_registered, normalized_client_platform)
    returning id into event_id;

    return event_id;
end;
$$;

drop function if exists public.record_office_change_attempt(text);
create function public.record_office_change_attempt(office_name text, client_platform text default 'web')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    normalized_client_platform text := lower(btrim(coalesce(client_platform, '')));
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
    if normalized_client_platform not in ('web', 'mobile') then
        raise exception 'A valid client platform is required.';
    end if;

    delete from protect_private.account_access_events
    where created_at < now() - interval '90 days';

    insert into protect_private.account_access_events (event_type, actor_id, details, client_platform)
    values ('office_change_attempt', (select auth.uid()), btrim(office_name), normalized_client_platform)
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
               actor.email as actor_email, event.details, event.client_platform, event.created_at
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

revoke all on function public.record_sign_in_attempt(text, text) from public, anon, authenticated;
revoke all on function public.record_office_change_attempt(text, text) from public, anon, authenticated;
revoke all on function public.account_access_activity() from public, anon, authenticated;
grant execute on function public.record_sign_in_attempt(text, text) to anon, authenticated;
grant execute on function public.record_office_change_attempt(text, text) to authenticated;
grant execute on function public.account_access_activity() to authenticated;

notify pgrst, 'reload schema';

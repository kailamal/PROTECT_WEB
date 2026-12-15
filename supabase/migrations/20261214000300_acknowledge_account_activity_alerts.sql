create table protect_private.account_access_event_acknowledgements (
    event_id uuid not null references protect_private.account_access_events(id) on delete cascade,
    account_id uuid not null references auth.users(id) on delete cascade,
    acknowledged_at timestamptz not null default now(),
    primary key (event_id, account_id)
);

alter table protect_private.account_access_event_acknowledgements enable row level security;
revoke all privileges on table protect_private.account_access_event_acknowledgements
    from public, anon, authenticated;

create function public.acknowledge_account_access_event(requested_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    current_account_id uuid := (select auth.uid());
    current_role text := (select protect_private.app_role());
begin
    if current_account_id is null
       or current_role not in ('administrator', 'supervisor', 'officer', 'mobile_walk_ins') then
        raise exception 'An active staff account is required to acknowledge activity.';
    end if;

    if not exists (
        select 1
        from protect_private.account_access_events as event
        where event.id = requested_event_id
          and (
              event.event_type = 'sign_in_attempt'
              or (
                  event.event_type = 'office_change_attempt'
                  and (
                      event.actor_id = current_account_id
                      or current_role in ('administrator', 'supervisor')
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
               actor.email as actor_email, event.details, event.created_at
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

revoke all on function public.acknowledge_account_access_event(uuid) from public, anon, authenticated;
revoke all on function public.account_access_activity() from public, anon, authenticated;
grant execute on function public.acknowledge_account_access_event(uuid) to authenticated;
grant execute on function public.account_access_activity() to authenticated;

notify pgrst, 'reload schema';

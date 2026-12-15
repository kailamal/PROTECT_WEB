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
              event.event_type = 'sign_in_attempt'
              or (
                  event.event_type = 'office_change_attempt'
                  and (
                      event.actor_id = current_account_id
                      or account_role in ('administrator', 'supervisor')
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

notify pgrst, 'reload schema';

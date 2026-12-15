alter table public.walk_in_visits add column assigned_staff text;

update public.walk_in_visits as visit
set assigned_staff = coalesce(
    nullif(btrim(staff.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(staff.raw_user_meta_data->>'name'), ''),
    staff.email
)
from auth.users as staff
where staff.id = visit.created_by;

create function protect_private.set_walk_in_assigned_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    select coalesce(
        nullif(btrim(staff.raw_user_meta_data->>'full_name'), ''),
        nullif(btrim(staff.raw_user_meta_data->>'name'), ''),
        staff.email
    )
    into new.assigned_staff
    from auth.users as staff
    where staff.id = new.created_by;
    return new;
end;
$$;

revoke all on function protect_private.set_walk_in_assigned_staff() from public, anon, authenticated;

create trigger set_walk_in_assigned_staff
before insert on public.walk_in_visits
for each row execute function protect_private.set_walk_in_assigned_staff();

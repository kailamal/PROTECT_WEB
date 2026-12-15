create function protect_private.desktop_official_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select case when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer') then (
        select count(*)::integer
        from public.official_profiles
        where is_active and role in ('administrator', 'supervisor', 'officer')
    ) end;
$$;

revoke all on function protect_private.desktop_official_count() from public, anon, authenticated;
grant execute on function protect_private.desktop_official_count() to authenticated;

create function public.desktop_official_count()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
    select protect_private.desktop_official_count();
$$;

revoke all on function public.desktop_official_count() from public, anon, authenticated;
grant execute on function public.desktop_official_count() to authenticated;

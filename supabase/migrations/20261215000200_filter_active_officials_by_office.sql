create or replace function protect_private.desktop_official_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
    select case when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer') then (
        with current_office as (
            select lower(btrim(coalesce(account.raw_user_meta_data ->> 'profile_office', ''))) as office
            from auth.users as account
            where account.id = (select auth.uid())
        )
        select count(*)::integer
        from public.official_profiles as profile
        join auth.users as account on account.id = profile.id
        cross join current_office
        where profile.is_active
          and profile.role in ('administrator', 'supervisor', 'officer')
          and current_office.office <> ''
          and lower(btrim(coalesce(account.raw_user_meta_data ->> 'profile_office', ''))) = current_office.office
    ) end;
$$;

revoke all on function protect_private.desktop_official_count() from public, anon, authenticated;
grant execute on function protect_private.desktop_official_count() to authenticated;

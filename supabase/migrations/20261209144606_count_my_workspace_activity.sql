create function protect_private.my_workspace_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
    select jsonb_build_object(
        'documents', (
            select count(*) from public.documents where uploaded_by = (select auth.uid())
        ),
        'active_cases', count(*) filter (where not archived),
        'archived_cases', count(*) filter (where archived)
    )
    from public.cases
    where officer_id = (select auth.uid())
    having (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer');
$$;

revoke all on function protect_private.my_workspace_counts() from public, anon, authenticated;
grant execute on function protect_private.my_workspace_counts() to authenticated;

create function public.my_workspace_counts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
    select protect_private.my_workspace_counts();
$$;

revoke all on function public.my_workspace_counts() from public, anon, authenticated;
grant execute on function public.my_workspace_counts() to authenticated;

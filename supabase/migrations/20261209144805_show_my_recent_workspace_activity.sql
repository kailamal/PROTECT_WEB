create or replace function protect_private.my_workspace_counts()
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
        'archived_cases', count(*) filter (where archived),
        'recent_activity', (
            select coalesce(
                jsonb_agg(jsonb_build_object('kind', event.kind, 'created_at', event.created_at)
                    order by event.created_at desc, event.kind, event.id),
                '[]'::jsonb
            )
            from (
                select activity.kind, activity.created_at, activity.id
                from (
                    select 'record' as kind, created_at, id
                    from public.cases
                    where officer_id = (select auth.uid())
                    union all
                    select 'document' as kind, created_at, id::text
                    from public.documents
                    where uploaded_by = (select auth.uid())
                ) as activity
                order by activity.created_at desc, activity.kind, activity.id
                limit 10
            ) as event
        )
    )
    from public.cases
    where officer_id = (select auth.uid())
    having (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer');
$$;

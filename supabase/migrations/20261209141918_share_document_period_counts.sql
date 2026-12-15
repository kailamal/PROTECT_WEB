create function protect_private.shared_document_period_count(activity_date date, activity_period text)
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
    select case when (select protect_private.app_role()) in ('administrator', 'supervisor', 'officer')
                     and boundaries.starts_at is not null then (
        select count(*)
        from public.documents
        where created_at >= (boundaries.starts_at at time zone 'Asia/Manila')
          and created_at < ((boundaries.starts_at + boundaries.duration) at time zone 'Asia/Manila')
    ) end
    from boundaries;
$$;

revoke all on function protect_private.shared_document_period_count(date, text) from public, anon, authenticated;
grant execute on function protect_private.shared_document_period_count(date, text) to authenticated;

create function public.shared_document_period_count(activity_date date, activity_period text)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
    select protect_private.shared_document_period_count(activity_date, activity_period);
$$;

revoke all on function public.shared_document_period_count(date, text) from public, anon, authenticated;
grant execute on function public.shared_document_period_count(date, text) to authenticated;

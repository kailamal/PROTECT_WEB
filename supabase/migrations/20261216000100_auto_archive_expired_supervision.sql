create or replace function protect_private.sync_terminated_cases()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    today_in_manila date := (now() at time zone 'Asia/Manila')::date;
    archived_count integer;
begin
    if (select auth.uid()) is null
       or (select protect_private.app_role()) not in ('administrator', 'supervisor', 'officer')
       or protect_private.current_office() is null then
        raise exception 'An active desktop staff account is required.' using errcode = '42501';
    end if;

    update public.cases as case_record
    set archived = true,
        revision = gen_random_uuid(),
        details = jsonb_set(
            coalesce(case_record.details, '{}'::jsonb),
            '{history}',
            jsonb_build_array(jsonb_build_object(
                'date', to_char(today_in_manila, 'DD Mon YYYY'),
                'title', 'Case automatically archived after supervision end date',
                'detail', 'Scheduled end date: ' || (case_record.details->>'end')
            )) || case when jsonb_typeof(case_record.details->'history') = 'array'
                       then case_record.details->'history' else '[]'::jsonb end,
            true
        )
    where case_record.office_code = protect_private.current_office()
      and not case_record.archived
      and case when case_record.details->>'end' ~ '^\d{4}-\d{2}-\d{2}$'
                    and pg_input_is_valid(case_record.details->>'end', 'date')
               then (case_record.details->>'end')::date < today_in_manila
               else false
          end;

    get diagnostics archived_count = row_count;
    return archived_count;
end;
$$;

revoke all on function protect_private.sync_terminated_cases() from public, anon, authenticated;
grant execute on function protect_private.sync_terminated_cases() to authenticated;

create or replace function public.sync_terminated_cases()
returns integer
language sql
security invoker
set search_path = ''
as $$
    select protect_private.sync_terminated_cases();
$$;

revoke all on function public.sync_terminated_cases() from public, anon, authenticated;
grant execute on function public.sync_terminated_cases() to authenticated;

notify pgrst, 'reload schema';

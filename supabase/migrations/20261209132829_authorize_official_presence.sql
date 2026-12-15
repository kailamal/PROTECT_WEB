create policy "Active officials can read office presence"
on realtime.messages for select to authenticated
using (
  realtime.topic() = 'protect-official-presence'
  and extension = 'presence'
  and exists (
    select 1 from public.official_profiles
    where id = (select auth.uid()) and is_active
  )
);

create policy "Active officials can track office presence"
on realtime.messages for insert to authenticated
with check (
  realtime.topic() = 'protect-official-presence'
  and extension = 'presence'
  and exists (
    select 1 from public.official_profiles
    where id = (select auth.uid()) and is_active
  )
);

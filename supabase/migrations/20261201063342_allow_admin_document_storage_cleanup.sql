create policy "Administrators read assigned cases" on public.cases
for select to authenticated
using ((select protect_private.app_role()) = 'administrator' and officer_id = (select auth.uid()));

create policy "Administrators read assigned documents" on public.documents
for select to authenticated
using ((select protect_private.app_role()) = 'administrator' and exists (
    select 1 from public.cases where cases.id = documents.case_id and cases.officer_id = (select auth.uid())
));

create policy "Administrators delete assigned documents" on public.documents
for delete to authenticated
using ((select protect_private.app_role()) = 'administrator' and exists (
    select 1 from public.cases where cases.id = documents.case_id and cases.officer_id = (select auth.uid())
));

create policy "Administrators read assigned document files" on storage.objects
for select to authenticated
using (bucket_id = 'protect-documents' and (select protect_private.app_role()) = 'administrator' and exists (
    select 1 from public.cases where cases.id = (storage.foldername(objects.name))[1]
        and cases.officer_id = (select auth.uid())
));

create policy "Administrators remove unlinked assigned document files" on storage.objects
for delete to authenticated
using (bucket_id = 'protect-documents' and (select protect_private.app_role()) = 'administrator'
    and not protect_private.document_path_is_linked(name) and exists (
        select 1 from public.cases where cases.id = (storage.foldername(objects.name))[1]
            and cases.officer_id = (select auth.uid())
    )
);

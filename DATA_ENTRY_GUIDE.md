# Adding real data to P.R.O.T.E.C.T

## Add records and documents

Follow the [Supabase setup instructions](auth/SETUP.md#connect-records-and-documents) to sign in as authorized desktop staff. Create a case from **Records > New record**. Open the case and attach a file from **Documents**. The app saves case rows to `public.cases`, attachment metadata to `public.documents`, and the file itself to the private `protect-documents` bucket.

## Step 5: Add visits and follow-ups

1. In the appointments table, insert the linked case, scheduled date/time, purpose, and status.
2. Use explicit statuses such as scheduled, checked_in, completed, and missed; frontend and database must use the same values.
3. For a missed appointment requiring attention, create a linked follow_ups row with its officer, reason, and review status.

## Step 6: Populate Overview

Do not manually enter summary card totals. They should be computed from real rows:

- Appointments today and upcoming visits: appointments for the selected office-local date.
- New intakes: cases created in the selected period.
- Documents received: documents added in the period.
- Needs attention: open follow-ups and overdue work.
- Recent activity: server-recorded audit events.
- Reports due: requires a reporting schedule/task source; no report scheduling table or form currently exists.

The Overview queries still need to be implemented.

## Step 7: Populate Analytics

1. Enter and maintain actual case statuses and supervision types.
2. Calculate active caseload, compliant cases, pending reviews, follow-ups, and supervision totals from cases, using only the rows the viewer is authorized to report on.
3. Define the compliance denominator and eligible statuses consistently before publishing reports.
4. For a historical trend, retain dated status history or scheduled aggregate snapshots. Today's case statuses cannot reliably reconstruct previous months.
5. Implement aggregate queries and export them without client personal details.

Do not type analytics totals manually. Analytics has no connected data source yet, so its export controls currently explain that no data is available.

## Step 8: Populate Access & audit

1. Authentication > Users creates the login account.
2. A linked officials/profile row supplies the application's display name, assigned role, and status.
3. Requests need an actual request form plus a restricted server-side review endpoint. The on-screen Manage and Review controls are not real account administration yet.
4. Write audit events on the server when real actions occur. Database triggers can capture writes; record access and exports need explicit trusted logging. A browser-generated event is not a trustworthy audit record.
5. Grant read access to the audit trail only to the intended roles, and prevent browser updates/deletes.

## Integration order

Connect officials and cases first, then client details, document storage, appointments/follow-ups, Overview, Analytics, and finally privileged account administration/auditing. After each integration, create a row through the app, confirm it exists in Supabase, reload the page, and verify it persists. Test with an unassigned account to confirm access is denied.

## Official references

- Tables and imports: https://supabase.com/docs/guides/database/tables
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Private storage buckets: https://supabase.com/docs/guides/storage/buckets/creating-buckets

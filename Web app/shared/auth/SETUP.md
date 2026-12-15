# Supabase email/password setup

1. Create a project at https://supabase.com/dashboard.
2. Under Authentication > Sign In / Providers, enable Email/password. Disable new-user sign-ups for this staff-only application.
3. Under Authentication > Users > Add user > Create new user, create a test account with a password. Confirm its email for testing. Do not send the password in chat.
4. Under Authentication > URL Configuration, set Site URL to http://127.0.0.1:5501. Add http://127.0.0.1:5501/signin/reset-password.html as an allowed redirect URL.
5. Copy the Project URL and publishable key from the Connect dialog or project API settings into auth/config.js. The key should start with sb_publishable_. Never use a secret key, service_role key, database password, or Supabase account password in the code.
6. Open the `Protect` folder in VS Code and press F5, then choose `Run & Debug PROTECT (live reload)`. This starts the local server and opens the site in Edge with debugging enabled. Saved HTML, CSS, and JavaScript changes automatically reload the page. Alternatively, run `node serve-live.js 5501` from `Web app/protect_web`.
7. Visit http://127.0.0.1:5501/signin/sign-in.html. Use the account created in step 3. Successful sign-in opens Overview.
8. Test a wrong password: an error should appear without navigation. Test Sign out in the sidebar, then open Overview directly: you should return to Sign in.
9. Test Forgot password: enter the account email, request a reset, open the email link, choose a new password, and sign in again. Configure custom SMTP under Authentication email settings for delivery to your staff. Supabase's default email sender has restrictions and is intended for testing.

Use exactly the same host and port for all pages and redirect URLs. If you use localhost instead of 127.0.0.1 or change the port, update Supabase's URLs accordingly. Configure HTTPS URLs and your own SMTP before deployment.

## What is connected

- Supabase email/password authentication, session refresh, password recovery, sign-out.
- All existing app pages redirect to Sign in when no valid user can be verified.
- One shared browser-safe configuration in auth/config.js.
- Central sign-in attempt and office-change activity, after applying the migration described below.

## Office data partitions

All offices use the same Supabase project and authentication service, but operational records are partitioned by office in the database. The office-isolation migration assigns existing database cases and walk-ins to Digos; documents inherit their office from the case they belong to. New cases and walk-ins are tagged with the signed-in account's selected office. Older browser-stored cases and walk-ins must be migrated while Digos is selected so they are not assigned to a different office. Row-level security filters records, documents, stored files, walk-ins, and document counts to that office.

Changing an account's selected office does not move or delete its existing records. Those records stay with their original office and become visible again when the account returns to that office. A destination office with no records remains empty. This is logical isolation inside one Supabase database, not four separate Supabase projects.

The profile records a completed office transfer and makes that alert visible to active staff in the destination office. Sign-in attempts for registered accounts are limited to that account's office; attempts for unknown or unassigned accounts remain visible to administrators and supervisors.

## Account activity migration

Apply `../../../supabase/migrations/20261214000100_log_account_access_activity.sql`, `../../../supabase/migrations/20261214000200_classify_account_activity.sql`, `../../../supabase/migrations/20261214000300_acknowledge_account_activity_alerts.sql`, `../../../supabase/migrations/20261214000400_fix_account_activity_acknowledgment.sql`, `../../../supabase/migrations/20261214000500_save_profile_pictures.sql`, `../../../supabase/migrations/20261215000100_tag_account_activity_platform.sql`, `../../../supabase/migrations/20261215000200_filter_active_officials_by_office.sql`, and `../../../supabase/migrations/20261215000300_isolate_office_data_and_alert_transfers.sql` from the Protect_web project root before testing office isolation or transfer alerts. Account activity is retained for 90 days; older events are removed when new activity is recorded. Sign-in attempts for registered users are visible to staff in that user's selected office. Unknown or unassigned-account attempts are visible to administrators and supervisors. Office-change attempts remain visible to the account that made the attempt and to administrators and supervisors in the actor's office; completed transfers are also visible to active staff in the destination office. The profile page alerts for unacknowledged sign-in attempts and office activity. Its date selector filters activity by Manila calendar day; use Clear to show all activity. The Overview active-official count includes enabled official accounts assigned to the signed-in user's selected office and refreshes periodically. The Officials Online count is also filtered to that office; clients that publish presence must include the assigned office in their `protect-official-presence` payload. Alert acknowledgments are saved per account so the same event is not alerted again to that account. Sign-in and office-change RPCs accept an optional `client_platform` value (`web` or `mobile`); the mobile client must pass `client_platform: 'mobile'` to `record_sign_in_attempt` and `record_office_change_attempt` so its activity is labeled separately. The default is `web` for existing callers. Profile pictures are saved in a private per-account Storage folder and remain available on other signed-in devices. This logging records the email and office only; never record or store passwords.

The sidebar's sample officer card remains part of the mockup; the email shown next to Sign out identifies the actual signed-in account.

## Verification limits

Static links, JavaScript syntax, configuration validation, and mocked sign-in flows are checked locally. Real authentication and email delivery must be tested after configuring your project. No live project credentials are included.

## References

- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/getting-started/api-keys

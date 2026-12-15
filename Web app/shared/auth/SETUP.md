# Supabase email/password setup

1. Create a project at https://supabase.com/dashboard.
2. Under Authentication > Sign In / Providers, enable Email/password. Disable new-user sign-ups for this staff-only application.
3. Under Authentication > Users > Add user > Create new user, create a test account with a password. Confirm its email for testing. Do not send the password in chat.
4. Under Authentication > URL Configuration, set Site URL to http://127.0.0.1:5500. Add http://127.0.0.1:5500/signin/reset-password.html as an allowed redirect URL.
5. Copy the Project URL and publishable key from the Connect dialog or project API settings into auth/config.js. The key should start with sb_publishable_. Never use a secret key, service_role key, database password, or Supabase account password in the code.
6. Serve the entire D:/Protect folder over HTTP. With VS Code Live Server, open the project root and serve signin/sign-in.html. Alternatively run: python -m http.server 5500 --bind 127.0.0.1 from D:/Protect.
7. Visit http://127.0.0.1:5500/signin/sign-in.html. Use the account created in step 3. Successful sign-in opens Overview.
8. Test a wrong password: an error should appear without navigation. Test Sign out in the sidebar, then open Overview directly: you should return to Sign in.
9. Test Forgot password: enter the account email, request a reset, open the email link, choose a new password, and sign in again. Configure custom SMTP under Authentication email settings for delivery to your staff. Supabase's default email sender has restrictions and is intended for testing.

Use exactly the same host and port for all pages and redirect URLs. If you use localhost instead of 127.0.0.1 or change the port, update Supabase's URLs accordingly. Configure HTTPS URLs and your own SMTP before deployment.

## What is connected

- Supabase email/password authentication, session refresh, password recovery, sign-out.
- Shared office preferences and office-aware Realtime presence for active officials.
- All existing app pages redirect to Sign in when no valid user can be verified.
- One shared browser-safe configuration in auth/config.js.

## Connect Records and Documents

1. Open the project whose URL matches `auth/config.js`. The Project URL and publishable key are already configured for the connected project. If you switch projects, copy the new values from its Connect dialog first.
2. The connected project already has the case and document migration installed. For another project, first install the base schema with `public.official_profiles`, `public.cases`, `public.documents`, the existing case access policies, and the private `protect-documents` bucket. Then run `supabase/migrations/20261126000100_create_records_and_documents.sql` once in the SQL Editor.
3. In Authentication > Users, find the UUID of an account authorized for desktop case work. In Table Editor > `official_profiles`, find that same UUID and set `is_active` to true. Keep its assigned role. Officers work on their assigned cases and supervisors have office-wide case access.
4. From the project root, run `python -m http.server 5500 --bind 127.0.0.1` or use Live Server. Open `http://127.0.0.1:5500/signin/sign-in.html` and sign in.
5. Go to **Records > New record**. Save a test case, open it, then use **Documents** to attach a small PDF, JPG, or PNG. Each file can be up to 10 MB.
6. In Supabase Table Editor, confirm there are rows in `cases` and `documents`. In Storage > `protect-documents`, confirm the file appears in the case folder. Sign in from another browser and check that you can open the case and download the file.

Records saved in the old browser storage require a separate import. Access & audit administration remains outside this integration.

## References

- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/getting-started/api-keys

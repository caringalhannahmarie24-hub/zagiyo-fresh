ZAGIYO — FRESH WEBSITE STARTER
================================

This is a brand-new ZAGIYO website. It does not reuse the previous website files.

WHAT IS INCLUDED
- Responsive sage-green and cream homepage
- One unified Study Corner
- Published music loaded from Supabase
- Audio player: play/pause, previous/next, volume, progress
- Search and favorites (favorites are currently saved only during the browser session)
- Admin login using Supabase Auth
- Admin-only upload, publish/draft, and delete interface
- No visitor accounts or public signup

IMPORTANT SETUP
1. Keep this folder together.
2. Open config.js in a text editor.
3. Paste your Supabase Project URL and Publishable (or legacy anon) key.
4. Do NOT put a service_role key or secret key in config.js.
5. The current database should contain:
   public.admin_users(user_id, email, role, created_at)
   public.music_tracks(id, title, composer, duration_seconds, audio_path, cover_path,
                       is_published, created_at, updated_at)
6. Create a Supabase Storage bucket named "music". For public listening, set the bucket to Public.
7. Configure Storage policies so only authorized admins can upload/delete. Do not make upload permissions public.
8. Configure table RLS so published tracks can be selected by anon users, and only rows where auth.uid() exists in public.admin_users can be inserted/updated/deleted.
9. Add the 4 admin Auth users privately, then insert their user IDs and emails into public.admin_users. Do not expose a public role-selection/signup form.

The admin page checks public.admin_users after sign-in. UI checks are not a substitute for database RLS. Keep RLS enabled and enforce permissions in Supabase.

RUN LOCALLY
- You can open index.html in a browser for the visual preview.
- Supabase features require internet access and valid config.js.
- For deployment, upload the contents of this folder to your static hosting provider (Netlify or Vercel).

NOT YET CONFIGURED
- Supabase URL/key
- Storage bucket and storage policies
- Admin user invitations and admin_users records
- Database RLS verification

Never share your Supabase service_role key, secret key, or database password.

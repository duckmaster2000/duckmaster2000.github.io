# Accounts, shared folders and suggestions (Supabase)

The site is static, so accounts and everything shared between people live in a Supabase project. The site
talks to it from the browser with the project's public key (`js/accounts-config.js`); what each person may
read or change is decided by the rules in `schema.sql`, not by the site's code.

This folder is not published with the site.

## Set up (once)

1. **Database.** Supabase → SQL Editor → New query → paste all of `schema.sql` → Run. It can be run again
   after a change; data is kept. (Run it again after updating to optional accounts: that is what lets people
   without an account see the shared folders and send suggestions.)
2. **Moderators.** In a new query, with the moderators' email addresses (lowercase), run:

   ```sql
   insert into public.moderators (email) values ('first@example.com'), ('second@example.com')
   on conflict do nothing;
   ```

   The addresses stay in the database; they are not in this public repository. A moderator must sign up on
   the site with that address and confirm it. To remove one: `delete from public.moderators where email = '…';`
3. **Sign-in links.** Authentication → URL Configuration: set *Site URL* to the site's address
   (`https://hlenlaw.github.io/`), and add `https://hlenlaw.github.io/**` under *Redirect URLs*, so the links in
   confirmation and password emails come back to the page they were asked from.
4. **Site.** Put the project URL (without `/rest/v1/`) and the publishable key in `js/accounts-config.js`.

Supabase's built-in email sender is limited to a few emails an hour, which is enough to try things out. For a
class, set up your own sender under Authentication → Emails → SMTP Settings.

## What people can do

- **Editing Lessons, Teaching and the Problemset is for moderators only, for now** (`canEdit()` in `js/app.js`,
  `mayEdit()` in `problemset/problemset.js`), and **their changes reach everyone**. In Lessons and Teaching a change
  is saved for everyone about a second after it is made; others see it when they next open or come back to the tab.
  Two moderators can work at once: their changes are put together, and if both changed the same item, the later
  one stays. In the Problemset, class folders change for everyone on **Publish**; writing bank problems and
  attaching problems to lectures still go through the Teacher page's GitHub sign-in. (After updating to this, run
  `schema.sql` again: that adds the table `site_workspaces`. Until then changes wait in the moderator's browser.)
- **Sharing links.** In the Individual tab, *Share* on a folder makes a link that anyone can open, without an
  account, in the Lessons tab (My lessons) or the Teaching tab (My teaching materials); it is listed nowhere and
  follows the folder as it changes. *Stop sharing* deletes it. (After updating to this, run `schema.sql` again:
  that adds the table `share_links`. Until then, Share says the database needs updating.)
- A recording uploaded as a file stays in the moderator's browser, so others can't play it: use a link (YouTube).
- Once a moderator has changed a tab, it shows the copy in the database, not `js/template.js` (or
  `problemset/folders.json`). To go back to those: `delete from public.site_workspaces where space = 'lessons';`
  (or `'teaching'`, `'problemset'`).
- **Undoing a mistake.** Older copies are kept (at most one every 10 minutes, the last 50 of each tab). List them:

  ```sql
  select id, space, version, made_at, kept_at from public.site_workspace_history order by id desc;
  ```

  Then put one back, with its id:

  ```sql
  update public.site_workspaces s set workspace = h.workspace, version = s.version + 1, updated_at = now()
  from public.site_workspace_history h where h.id = 123 and s.space = h.space;
  ```
- Without an account, people only *watch*: the folders, shared ones too. Suggesting and adding to Public need an
  account; the site asks them to sign in. The **Individual** tab is each account's own: it starts empty,
  is saved with the account (table `individual_workspaces`, readable only by its owner) and is the same on every
  device. Signed out, it just offers Sign in. (After updating to this, run `schema.sql` again: that adds the
  table. Until then, each account's Individual tab is kept in that browser only, and a note says it couldn't be
  saved to the account.)
- An account is optional for watching: without one, people see the shared folders. Sending a suggestion or
  adding a folder to Public needs an account: the site asks them to sign in first. (Older pages could send suggestions anonymously; the moderators see those as "Anonymous (no
  account)", and at most 30 an hour come in.)
- An account takes a real name, a username, an email and a password, and the email is confirmed. Only
  moderators see names and emails; shared folders show the username. *Sign in* is the round button at the top
  right. Signed in, its menu has *Settings*: name, username and role; email (a link goes to the new address);
  password. Email and password changes ask for the current password.
- **Individual** → *My lessons* / *My teaching materials*: **+ Public** puts a copy of one of your folders in
  Public of the Lessons / Teaching tab at once; **Suggest to Curated** sends it to the moderators.
- **Problemset** → *Curated* (the class folders, and folders the moderators accepted) has **Suggest to add**:
  a message to the moderators, with one of your folders if you like (signed in).
  *Public* has **+ Add to Public**: anyone signed in adds a folder of bank problems at once, under their
  username. (After updating to this, run `schema.sql` again: that lets the database take Problemset folders
  and suggestions.)
- **Lessons** and **Teaching** have no *New folder*, for moderators either: new folders come in through suggestions
  or **+ Public** from the Individual tab. **Individual** adds them with **+ Lesson** and **+ Teaching Material**.
- **Lessons** and **Teaching**: *Suggest a change* (to Curated) and *Suggest a lesson* / *Suggest teaching
  material* (for Curated or Public) send a message, with one of your folders if you like, to the moderators.
- **Moderators** see a count on their account button; *Suggestions* in its menu lists what is waiting.
  Accepting a suggested folder copies it into Curated (or Public) under its author's username; a suggested
  change is marked done (make the change yourself). Owners and moderators can take a shared folder down
  (*Remove* on its card).
- **Folder pictures** (emoji or image) change for everyone: a moderator changing a Curated folder's picture in
  Lessons or Teaching (table `folder_pictures`, by the folder's name in the template); a moderator using
  **Picture** on a shared folder's card; and changing the picture of an Individual folder you put in Public,
  which updates that copy. Others can't change the pictures in Lessons and Teaching. (After updating to this,
  run `schema.sql` again: that adds the table and the `set_shared_picture` function.)
- Recordings uploaded into a browser stay in that browser: they are left out of anything shared.

## Optional: email the moderators about each suggestion

Without this, moderators see new suggestions when they sign in. To also get an email:

1. Make a [Resend](https://resend.com) account and verify a domain you send from.
2. Deploy the function: `supabase functions deploy notify-moderators --no-verify-jwt` (Supabase CLI), and set
   its secrets: `supabase secrets set RESEND_API_KEY=… MAIL_FROM="USAAIO Prep <prep@your-domain>"
   SITE_URL=https://hlenlaw.github.io/ WEBHOOK_SECRET=<any long random text>`.
3. Database → Webhooks → Create: table `suggestions`, event *Insert*, type *Supabase Edge Functions*,
   function `notify-moderators`, and an HTTP header `x-webhook-secret` with the same random text.

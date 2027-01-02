# Signing in

Team members sign in with their University of Sheffield Google account -- the
one ending in **@sheffield.ac.uk** -- to edit Mission Control. Anyone can choose
**View as guest** on the login page to browse project information and member names
across all teams, with read-only access. Guests cannot create, move, edit, flag or
delete tasks, checklist items, links, dependencies or workstreams. Both the proxy
and the individual project mutation handlers enforce this restriction. Guest
sessions create no member records. Guests can sign in with Google from the header
to get their normal member permissions.

The board and timeline initially select the signed-in member's `Member.teamId`.
Their team filters still allow any other team or all teams. Guests and members
without a team assignment initially see all teams.
Ridwaan Joomun also initially sees all teams on both views, while remaining in
his assigned sub-team and retaining the usual team filters.

No Supabase schema change or new SQL is needed for either feature. The existing
email-linking SQL can remain unchanged: it preserves `teamId`, which already links
each roster member to their sub-team. Guest sessions use signed cookies, not
Supabase Auth users or a new database role. If a member sees all teams by default,
check that their existing Member row has the correct `teamId` and linked email.

- **Everyone on the team list has an account already** (`prisma/members.ts`).
  Signing in finds it by their university address and nothing else, so everyone
  needs theirs in the database (Part 3 below).
- **Anyone else at the university** who signs in is view-only, like a guest,
  with a line saying to ask a project lead if they are on the team. No account
  is made for them, and they never appear in the assignee lists.
- **What people can do** follows the Role column of the team list:

  | Role | View, create, edit and move tasks | Delete tasks |
  | --- | --- | --- |
  | Project Lead | Yes | Yes |
  | Team Lead | Yes | Yes |
  | Technical Advisor | Yes | Yes |
  | Team Member | Yes | No |

Until sign-in is switched on, nobody can get past the sign-in page of a site on
Vercel; only a copy run on your own computer is open. That way a preview, or a
deployment the keys did not reach, never leaves the live tasks open to whoever
finds its address. It takes about fifteen minutes to switch on.

## Part 1 -- Google (about 10 minutes)

Sign-in goes through Google because university accounts are Google accounts.
Google needs to know about the site first.

1. Open <https://console.cloud.google.com/> and sign in. **Any Google account
   works for this, and a personal one is the safer choice**: university
   accounts are often not allowed to create Cloud projects, and whoever creates
   it owns it.
2. Top left, the project picker > **New project**. Call it "MarsWorks Mission
   Control" and create it, then make sure it is the selected project.
3. Search for **Google Auth Platform** (or go to *APIs & Services > OAuth
   consent screen*) and click **Get started**:
   - App name: `MarsWorks Mission Control`; user support email: yours.
   - Audience: **External**.
   - Contact email: yours. Agree and **Create**.
4. **Audience** (left menu) > **Publish app** > Confirm, so it says *In
   production*. Left in *Testing*, only people listed as test users could sign
   in. The site asks Google only for someone's name and email address, which
   needs no review from Google.
5. **Clients** > **Create client**:
   - Application type: **Web application**; name: `Mission Control`.
   - **Authorised redirect URIs** > Add URI: your site's address followed by
     `/api/auth/callback`, for example
     `https://marsworks.vercel.app/api/auth/callback`. It must match exactly:
     `https`, no trailing slash.
   - **Create**, then copy the **Client ID** and **Client secret**.

## Part 2 -- Vercel (2 minutes)

In the Vercel project, **Settings > Environment Variables**, add for
**Production**:

| Name | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | The Client ID from Part 1 |
| `GOOGLE_CLIENT_SECRET` | The Client secret from Part 1 |
| `AUTH_SECRET` | A new long random string, e.g. from `openssl rand -hex 32`. Not the same as `SHEETS_SYNC_SECRET`. |
| `AUTH_URL` | Optional. The site's address, e.g. `https://marsworks.vercel.app`. Set it if the site has more than one address (a custom domain as well as the vercel.app one), so Google always gets the one in Part 1. |

Then **Deployments > the latest > ... > Redeploy**.

Check `https://<your-site>/api/health`: **Sign-in switched on** should say
`true`. Open the site in a private window: it should ask you to sign in.

All three of `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SECRET` are
needed. With only some of them set the site locks rather than guessing, and the
health page names what is missing.

## Part 3 -- link everyone's address (once, 1 minute)

The repository is public, so people's email addresses are never in it. They go
straight into the database instead:

1. Open Supabase > your project > **SQL Editor** > **New query**.
2. Paste in the SQL file you were sent alongside this change (it sets the
   address of everyone on the team list) and click **Run**.

Without an address on file someone is view-only, even if they are on the team
list. Names are never used to work out who someone is.

## Day to day

- **Someone's role changes** (a new team lead): change their `role` in
  `prisma/members.ts`. The next deploy applies it.
- **Someone joins**: add them to `prisma/members.ts`. Once that has deployed, put
  their university address in Supabase (**Table Editor > Member**, their row,
  `email`). Until then they are view-only.
- **Someone leaves**: clear their `email` in Supabase to stop them
  editing at once, including anywhere they are already signed in and any AI app
  they connected. They can still look around.
- **Signing out**: click your initials, top right.
- **A session lasts 30 days**, then Google is asked again.

## If something goes wrong

- *"That isn't a University of Sheffield account"*: Google's chooser was used
  with a personal account. Pick the @sheffield.ac.uk one.
- *Google says `redirect_uri_mismatch`*: the address in Part 1, step 5 does not
  match the site exactly. Fix it there (it can take a few minutes to apply), or
  set `AUTH_URL` to the address you registered.
- *Google says the app is blocked, or `admin_policy_enforced`*: the
  university's Google admins do not allow sign-in to this app. Ask IT Services
  to allow "MarsWorks Mission Control" (sign-in only: name and email). Until
  then, nobody can sign in, though "View as guest" still works.
- *Everyone is locked out*: `/api/health` says what is wrong. All three of
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `AUTH_SECRET` must be set;
  removing them does not reopen the site.

## What is protected, and how

- Every page and API route needs a signed-in session, except signing in
  itself, `/api/health`, the Google Sheets sync, which Google's servers call and
  which checks its own secret, and the AI connection, which checks its own keys
  ([ai-connections.md](ai-connections.md)).
- Sign-in uses Google's OpenID Connect flow with PKCE, a state value and a
  nonce. Only a verified address at `sheffield.ac.uk`, on an account the
  university manages, is accepted: a personal Google account that merely uses a
  university address is turned away, since its owner can give it any name.
- The session is a signed, httpOnly, SameSite=Lax cookie. Changes sent from
  another site are refused outright.
- Roles are read from the database on every check, so a change applies at
  once. Deleting a task is refused on the server for anyone but leads and
  technical advisors; hiding the button is only a courtesy.
- The code is in `src/lib/auth/` and `src/proxy.ts`.

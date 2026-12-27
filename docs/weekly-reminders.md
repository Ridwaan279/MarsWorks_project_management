# Weekly task reminders

**On hold since 27 December 2026.** The website's half is live but nothing asks
for it: the team sheet still runs the earlier script, which needs no change. To
start, follow "Setting up" below.

Each Monday, around 9am, everyone chosen gets one email listing their open
tasks, with each task's status, end date and a link to it, asking them to check
the status. Someone with no open tasks gets nothing.

The website writes the emails. The script in the team's Google Sheet sends
them, because Google lets a script send email; the website has no mail server.
They are sent **from the Google account that turns them on**, under the name
"MarsWorks Mission Control", and replies go to that account.

## Setting up

This needs the sheet sync to be working already; see
[google-sheets-sync.md](google-sheets-sync.md).

1. In the sheet, open **Extensions > Apps Script**. Select everything in
   `Code.gs`, delete it, and paste in the whole of
   [`MarsWorksSync.gs`](../scripts/google-sheets/MarsWorksSync.gs). Save.
2. Reload the sheet and choose **MarsWorks > Send a test reminder**. Google asks
   for one new permission, to send email as you: allow it. **Do this straight
   after step 1**, with the account that set the sync up, because the sync can
   pause until the new permission is given.
3. Choose **Send a test reminder** again if the menu item did not carry on by
   itself, and type the address of someone on the team list.

## Turning the weekly email on

**MarsWorks > Weekly reminders**, then type one of:

- one or more addresses, separated by commas: only those people get it;
- `everyone`: the whole team list, after it says how many people that is;
- `off`: nobody. It starts off.

Choosing this menu item again shows the current setting and when it last sent.

## Good to know

- Only addresses on the team list are ever written to.
- Nobody gets the weekly email twice in one week, even if it runs twice.
- Google limits a script to 100 recipients a day on a personal account and
  1,500 on a Workspace one.
- If sending fails, Google emails the account that turned it on.
- `POST /api/sheets/reminders` returns the emails, addresses included, to
  anyone with `SHEETS_SYNC_SECRET`. People who can edit the sheet can open its
  script, so give edit access only to people you would trust with those.

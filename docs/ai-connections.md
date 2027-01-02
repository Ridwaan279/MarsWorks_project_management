# Adding tasks with AI

Two ways, both on the site under **Add tasks with AI** in the account menu.
Guests don't see it, since they can't add tasks.

| | Connected | Link |
| --- | --- | --- |
| How it works | The AI app saves the task itself, as you | The AI app writes a link; you check the task and press Create |
| Claude | Every plan (one connector on the free one) | Yes |
| ChatGPT | Business, Enterprise and Edu, on the web, by OpenAI's help page | Yes, every plan |
| Gemini | Personal accounts in the US, by Google's help page | Yes, including university accounts |

Plans as published in December 2026
([Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
[ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt),
[Gemini](https://support.google.com/gemini/answer/17209137)). When one of them
opens up further, nothing here needs to change except the wording on the page.

## The connection

`/api/mcp` is an MCP server with four tools: `project_info`, `find_tasks`,
`create_task` and `update_task` (`src/lib/ai/tools.ts`). None deletes, blocks or
moves a task. A name that could be two people is sent back as a question, and a
due date in the past is refused, so neither is ever guessed.

**It asks first.** `create_task` takes `person_said`: for the title,
description, people and due date, whether the person gave it, said to leave it
blank, or has not been asked. Until none are "not asked yet" nothing is saved,
and the app gets the questions to put to them (`src/lib/ai/ask.ts`). Only the
title can't be left blank. The site can't see the chat, so an app that lies
about this would get through. An app that was connected before a tool changed
may need its connection refreshed to see the new version.

Files are links. The site stores no files, and Claude does not pass uploads to
custom connectors.

**Signing in.** The AI never signs in to Google. It sends the person to this
site, they sign in as usual in their own browser, and the site gives the app its
own key. The site is its own OAuth 2.1 server for this:

1. `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`
   say where everything is.
2. The app identifies itself, with a client ID metadata document (Claude,
   ChatGPT) or by registering at `/api/connect/register` (Gemini). Neither
   writes to the database.
3. `/connect/authorize` checks it, and `/connect/allow` asks the person.
4. `/api/connect/token` swaps the code for an access token (one hour) and a
   refresh token (used once each; 90 days unused ends it).

**What keeps it safe.**

- Keys are only ever sent to the callback addresses in `src/lib/ai/apps.ts`:
  Claude's, ChatGPT's, Gemini's, or the person's own computer (Claude Code). If
  one of them changes its address, connecting shows "The request came from
  somewhere else"; add the new address there.
- Only someone on the team list, with their email on file, can connect.
- Every request checks the connection and the member again, so disconnecting, or
  clearing someone's email in Supabase, takes effect at once.
- PKCE is required, codes work once, and an old refresh token coming back ends
  the connection.
- Changing `AUTH_SECRET` disconnects every app, as well as signing everyone out.

## New-task links

`/board?new=1` with any of `title`, `description`, `people`, `due`, `start`,
`team`, `priority`, `checklist` and `files` opens the New task dialog filled in
(`src/lib/tasks/prefill.ts`). Opening one saves nothing. The instructions people
paste into their AI app are written by `linkInstructions` in the same file.

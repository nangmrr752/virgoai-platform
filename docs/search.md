# Workspace search

Open search from the header, with **Ctrl/⌘ K**, or with **?** when you are not typing. Enter at least two characters. Virgo lists matching pages and actions, then up to five matches of each kind. Select one to open that exact item.

| Kind | Searched text | Who can find it |
| --- | --- | --- |
| Conversations (Chat, Coder, Security) | Title, messages and answers | Only the person who had the conversation |
| Tickets | Title, category, description, or a number such as `#12` | The requester, and operators in the same workspace |
| Incidents | Title, summary or number | People with Security access in the same workspace |
| Documents | Title and text | The author, and the document's audience in the same workspace while it has not expired |
| Bots | Name and instructions | The author, and the bot's audience in the same workspace |

- A result must contain every word you enter, in any order. For conversations, the words must appear in the same turn or its title.
- Matching ignores letter case. `%`, `_` and other symbols are ordinary characters.
- Pages your role cannot open are left out, including their items. Administrators cannot search other people's conversations.
- Studio workflows, runbooks and conversations with bots are not searched.
- Search uses the Virgo database only. It needs no model server, and the words you enter are not written to the audit log.

In Chat, **Search inside messages** below the sidebar search opens the same window with your words filled in.

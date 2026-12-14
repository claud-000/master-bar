# master-bar

A Claude Code mod that adds one bar above the prompt box, in the terminal and in the Desktop app.

- **ctx / 5h / 7d rings**: how full the context window is, and how much of the 5-hour and 7-day usage limits is used. Green under 60%, amber from 60%, red from 85%. A dash means Claude Code has no figure yet (before the first reply, or off a subscription). The Desktop app draws real rings; the terminal draws ○ ◔ ◑ ◕ ●.
- **cache**: `warm Nm` with the minutes left before the prompt cache expires, or `cold`. The expiry is Claude Code's own (last request + the cache's lifetime, one hour on the 1h cache).
- **Master prompt** (hotkey `m` once the bar has focus): rewrites the draft in the prompt box into a stronger, more ambitious prompt and puts it back in the box for you to read before sending. **Undo** (`u`) restores your original draft.

The bar only reads Claude Code's own numbers and makes no model calls. Only a press of Master prompt calls the model (default `opus`; change it under the mod's options in `/config`: `opus`, `sonnet` or `haiku`). That call counts toward your usage.

## Install

At the prompt of Claude Code (terminal):

```
/plugin install master-bar --marketplace Claud-000/master-bar
```

Answer `y` to add the marketplace, then pick the **user** scope so the bar shows in every session, including the Desktop app's local Code sessions.

From a shell:

```
claude plugin install master-bar --marketplace Claud-000/master-bar
```

In the Desktop app: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `Claud-000/master-bar`, then **Add plugin**.

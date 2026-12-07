# tampermonkey-scripts

## claude-auto-continue.user.js

Auto-continues long replies:

- **claude.ai** – clicks the "Continue" button.
- **chatgpt.com** – when a reply ends with an instruction such as "Simply write continue.", types `continue` and sends it.

Install: open the [raw file](https://raw.githubusercontent.com/lunaticitizen/tampermonkey-scripts/main/claude-auto-continue.user.js) with Tampermonkey installed.
Updates: Tampermonkey checks `@updateURL` and installs a new version when `@version` is increased.

Debug on ChatGPT: run `acDebug()` in the DevTools console.

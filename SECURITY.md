# Security Policy

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately instead:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**
   ([direct link](https://github.com/KangaZero/kosu/security/advisories/new)).

Only the maintainer sees the report. The fix is worked out there, and the
advisory is published once a fixed version is live.

### What helps

- What an attacker can do, and what they need first (a crafted beatmap or
  skin file, a link, a malicious mirror…).
- Steps or a file that reproduce it, and the browser you used.
- A suggested fix, if you have one.

## Scope

kosu runs entirely in your browser. There is no kosu server and there are no
accounts. Your beatmaps, skins, scores and settings stay on your device.
kosu collects no data at all: see [Privacy and money](README.md#privacy-and-money).

| In scope                                                                   | Out of scope                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------- |
| The live site at <https://kangazero.github.io/kosu/>                       | Beatmap mirrors and osu! servers (report to them)    |
| Parsing imported files: `.osz`, `.osk`, `.osu`, skin.ini, images and audio | Bugs that need a compromised browser or device       |
| What kosu stores in the browser (IndexedDB, localStorage)                  | Denial of service from a huge or broken local file   |
| The build, dependencies and GitHub Actions workflows in this repo          | Old commits: only `main` and the live site get fixes |

## Response

kosu has one maintainer, so this is best effort. You'll get a reply as soon as
possible, and credit in the advisory unless you'd rather stay anonymous.

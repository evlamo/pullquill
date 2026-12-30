# Security

## Reporting a problem

Please report security problems privately, not in a public issue.

On GitHub, open the **Security and quality** tab of [evlamo/pullquill](https://github.com/evlamo/pullquill) and choose **Report a vulnerability**, or go straight to the [private report form](https://github.com/evlamo/pullquill/security/advisories/new). Only the maintainer can see it. You need a GitHub account.

Say what you did, what happened, and which browser and version you used. Use a made up text in your example. Never attach somebody's manuscript.

This is a small project with one maintainer, so there is no promised response time and no bounty.

## Which version is covered

Only the newest version gets fixes.

## What matters most

Pullquill opens files from people's computers and keeps unpublished books in the browser. These would be serious:

- any way for a manuscript, mark, cover or caption to leave the browser without the author choosing it
- a Word, EPUB, text or backup file that runs code in the page
- a backup file that changes or removes books it doesn't contain
- a file that gets past the size limits and freezes the browser

## What it does and doesn't protect

There is no server that receives books, and there are no accounts, so there is no stored copy with us to steal. The built page also tells the browser to refuse requests to any address but its own.

Browsers keep saved work per domain, not per folder. Any other page on the same domain as your copy of Pullquill could read it. For the web version that means other pages published under `evlamo.github.io`.

Your work is not encrypted in the browser. Anyone who can use your browser profile can open it, and so could a browser extension that you allow to read pages. Backups are ordinary ZIP files with your whole manuscript inside. Keep them somewhere private.

On a shared computer, make a backup and then use **Delete everything** in **Settings** before you leave.

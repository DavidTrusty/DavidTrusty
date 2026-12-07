# ChandyDocument — feature changes, deployment and rollback

## Feature-change workflow (owner asks → update installed)
1. **Request.** The owner tells his Claude what he wants, for example a new feature, a design change, larger text
   or a bug fix. That Claude helps him write a clear request: what, where in the app, why, and an example. A
   template is in `OWNER_GUIDE_KH.md`.
2. **Hand over the request.** The request goes to a **Claude Code** session (claude.ai/code) with the repository
   `DavidTrusty/DavidTrusty`. The Claude connector cannot change code: its tools only handle documents, calendar,
   tasks, drafts, news and preferences.
3. **Understand.** The session reads `CLAUDE.md` and `CHANDYDOCUMENT_PROJECT_HANDOVER.md`, then the code involved.
4. **Change on a branch.** Use a `claude/<topic>` branch only. Keep data formats compatible.
5. **Targeted tests.** Run the suites for that area, plus `security.sh` when the change touches the server. Report
   the real results.
6. **Update package.**
   - Bump the version (`app/bootstrap.php`, `public/sw.js`).
   - Add a CHANGELOG entry and `docs/PRODUCTION-vX-UPDATE-HANDOVER.md`.
   - Run `bash build-package.sh` to make the ZIP and its SHA-256.
7. **Owner approval.** The owner reads a short Khmer summary of what changes and says yes.
8. **Deploy.** The hosting session or the owner deploys, never the development session. Follow the steps below.

## Deployment (hosting session or owner)
1. **Backup.** In cPanel, download a copy of the app folder, `storage/`, and `app/config.php`. Note the current
   version (Settings → Hosting check).
2. Check the ZIP's SHA-256 against the handover.
3. Upload and extract next to the current folder. Copy `app/config.php` and `storage/` into it, or replace only
   the files listed in the handover.
4. Add any new `config.php` options from the handover. v3.5 needs none (`central_library` defaults to true). For
   v3.6 (connector) these are `claude_connector`, `claude_redirect_uris` and `public_url`. The sample has safe defaults.
5. For v3.6, check that `.htaccess` rewrites work: `https://<site>/.well-known/oauth-protected-resource` must
   return JSON, and `https://<site>/mcp` must return 401.
6. Open the app on one device, check the version, sign in, open a document and check that sync is green.
7. Keep the old folder for 7 days.

## Rollback
1. Put the previous folder back (rename) or re-upload the previous ZIP. Keep the **current** `storage/`: the data
   formats are backward compatible.
2. If the update changed `storage/` in an incompatible way (the handover says so), restore the `storage/` backup
   from step 1 of the deployment.
3. On each device, reload once. The service worker fetches the old version.
4. Tell the developer session what failed.

Never deploy and never touch cPanel from a development session. Never modify other sites on the account.

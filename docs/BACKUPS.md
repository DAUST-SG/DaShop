# Database Backups

The **Weekly Convex Backup** workflow (`.github/workflows/backup-convex.yml`) exports the
production Convex database, file storage included, every Sunday at 03:00 UTC. You can also
run it by hand from the GitHub Actions tab ("Run workflow").

The export contains customer names, phone numbers, delivery locations and password hashes,
so it is **encrypted with AES-256 before it is uploaded**. Artifacts of a public repository
can be downloaded by any GitHub user; the encrypted file is useless without the passphrase.
Artifacts are kept for 90 days.

## Setup (once)

In the repository, open **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
|---|---|
| `CONVEX_DEPLOY_KEY` | A **production** deploy key from the Convex dashboard (Settings → Deploy keys) |
| `BACKUP_PASSPHRASE` | A long random passphrase, at least 20 characters |

Store the passphrase somewhere safe outside GitHub, such as a password manager. **Without
it the backups cannot be restored**, and GitHub will not show it to you again.

The workflow refuses to run if either secret is missing, so it never uploads an
unencrypted backup.

## Restoring

1. Download the artifact from the workflow run (Actions → Weekly Convex Backup → a run →
   Artifacts) and unzip it to get `convex-backup.zip.gpg`.
2. Decrypt it (you will be asked for the passphrase):

   ```bash
   gpg --output convex-backup.zip --decrypt convex-backup.zip.gpg
   ```

3. Import it into a Convex deployment. Try it on a dev deployment first:

   ```bash
   npx convex import --replace convex-backup.zip
   ```

   Add `--prod` only when you mean to overwrite production.

## Changing the passphrase

Update the `BACKUP_PASSPHRASE` secret. New backups use the new passphrase; older artifacts
still need the old one, so keep it until those artifacts expire (90 days).

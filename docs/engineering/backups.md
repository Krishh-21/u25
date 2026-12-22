# Featfolk backup and recovery

A trusted operator runs these commands from the release directory with the same settings and access controls as the service. Keep practice data separate. A member database requires `FEATFOLK_DEMO=0`. Keep its original origin and security settings.

The service and all commands that open a protected member database for writing, including `status`, require the matching production site configuration. An operator with filesystem access can still run `check`, `backup` or `restore` offline with the correct database mode and private paths. These open the source read-only. A restored protected database keeps its original site binding. Limit file access accordingly.

## Before a release

1. Reserve space on private, encrypted local storage for the database, its journals, a staged copy and a SQLite rebuild. Use a filesystem that supports hard links. Limit both the database and backup locations to the service account and authorized operators. On Windows, configure and verify inherited access control lists before using either location. On Unix, Featfolk creates missing directories with mode `0700` and files with mode `0600`. Production preflight requires the service account to own each database, sidecar and immediate directory and refuses group or other access. This also applies to backup and restore paths in production. Check ownership and permissions before importing a database. Resolve an unsafe path while the service is stopped. Featfolk leaves existing permissions unchanged. A provider-owned mount can hold a private subdirectory such as `/var/data/featfolk`.
2. Pick a fresh absolute snapshot filename outside all served paths. For an upgrade, stop writes first and retain the prior release and its settings. Routine snapshots can run while the service is online. Use a quiet interval for large databases.
3. Run the backup command. This PowerShell example assumes the other deployment settings are already present.

```powershell
$env:FEATFOLK_DEMO = '0'
$env:FEATFOLK_DB = 'C:\PrivateData\Featfolk\members.sqlite'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
$snapshot = "C:\PrivateBackups\Featfolk\members-$stamp.sqlite"
npm run ops -- backup "$snapshot"
if ($LASTEXITCODE -ne 0) { throw 'Backup failed. Keep the current release in place.' }
```

4. Record the time, release, schema, mode and approved aggregate counts. Verify the snapshot with the restore drill below. Protect an additional encrypted copy off the host, with independent access controls and an integrity record maintained by the backup system. Test retrieval. Set a backup interval that meets your maximum acceptable loss of changes and enforce your retention policy on every copy.

## Restore drill and rollback

1. Use an isolated working directory and a trusted snapshot retrieved from protected storage. Verify its integrity record before opening it. Keep the original service database together with its `-wal`, `-shm` and `-journal` files when present. Never copy only the main file of a running database. The [SQLite backup API](https://www.sqlite.org/backup.html) accounts for committed work, including a live [write-ahead log](https://www.sqlite.org/wal.html).
2. Use the current release's restore command. Set `FEATFOLK_DB` to a **new, unused destination**. Supply the protected snapshot as the source. Keep test systems isolated from public traffic, real mail delivery and payment providers.

```powershell
$env:FEATFOLK_DEMO = '0'
$env:FEATFOLK_DB = 'C:\PrivateData\Featfolk\drill\restored.sqlite'
npm run ops -- restore "$snapshot"
if ($LASTEXITCODE -ne 0) { throw 'Restore failed. Retain the source and investigate.' }
```

3. Restore preserves the schema at the time of backup. Choose the release that will run this copy before opening it. For a rollback, use the matching earlier release. For an upgrade rehearsal, use the new release and its migration procedure. Run `npm run ops -- check` on the **restored path** once that release is selected. Compare counts and verify an authorized test account's private portfolio, stored media and agreements. Confirm old sessions and recovery codes no longer work. Document the time needed and the last recoverable change.
4. Before a real cutover, stop the service, restrict access and account for changes since the snapshot. Reconcile password and email changes, account closure, consent, blocks, restrictions, profile checks, payout destinations and support decisions. Stale password hashes may still authenticate. Keep affected accounts inaccessible until ownership is re-established. Reconcile payment references, transfers, refunds and disputes with the provider before enabling checkout. An interrupted reservation requires review before any retry.
5. Switch the single service to the validated restored path. Confirm the original origin and production mode, then enable traffic and monitor errors. Members sign in again, request fresh verification or reset messages as needed, and replace saved recovery codes. Keep the rollback files protected until your recovery and retention requirements are met. Dispose of drill copies under the same policy.

## Checks and failure handling

- Backup opens the source read-only, without migrations. The copy retains profiles, uploads, password hashes, verification history, consent, private exchanges, moderation, payment reservations and events. Treat it as sensitive member data.
- The private staged copy loses sessions, recovery codes, email challenges, queued mail and authentication counters. SQLite [secure deletion](https://www.sqlite.org/pragma.html#pragma_secure_delete) and [VACUUM](https://www.sqlite.org/lang_vacuum.html) remove deleted material from the snapshot. Encryption and access controls remain essential for the storage holding it.
- The command compares known tables with the recorded version's column, index and foreign key definitions. That includes automatic unique keys, expressions, partial indexes and delete rules. It also checks mode, SQLite integrity and [foreign key consistency](https://www.sqlite.org/pragma.html#pragma_foreign_key_check). A completed snapshot is a single file marked `FFB1`. The marker prevents accidental use as the live store. It cannot establish provenance or detect all modifications. Restore checks the marker, schema, mode, integrity and absence of transient records again, then clears the marker on the new copy.
- A destination or leftover SQLite sidecar at the destination blocks publication. Choose a different path. If the snapshot itself has sidecars, obtain a clean standalone copy from storage. Keep suspect files untouched. For an older trusted, unmarked Featfolk snapshot, run the backup command against an isolated working copy first to produce a checked snapshot.
- Publication uses a hard link only after the staged file is closed and validated. If the process is killed, a private `.featfolk-backup-*` directory may remain near the destination. It may contain an unsanitized database. Restrict access, confirm no backup is running and handle remnants as sensitive data. Never select a staging file for recovery. After an interruption, verify any published file with a fresh restore drill.

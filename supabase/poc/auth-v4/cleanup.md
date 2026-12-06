# PoC Cleanup (run only after approval)

The PoC leaves these resources in the disposable project:

1. **auth.users rows** — one per run (fictional, synthetic `.invalid` email).
   Remove with the service-role client:
   ```js
   await admin.auth.admin.deleteUser(userId)   // per run-poc.mjs output UUID
   ```
   (run-poc.mjs prints the UUIDs it created; tokens are never printed).

2. **public.poc_notes table + policy + rows** — remove with:
   ```sql
   drop table if exists public.poc_notes;
   ```

3. **`.env` file** — delete locally (`rm .env`). It is git-ignored but should
   not linger with a live service-role key.

4. Optional: delete/pause the entire disposable project in the dashboard if
   it will not be reused for Phase 1E runtime tests.

Nothing in the Hadir production project (`ynsmpkiylstbbpphwhqm`) is ever
touched by this PoC.

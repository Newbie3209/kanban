# Problem log (symptom | cause | fix | what to check first next time)
# Problem log

Format: symptom, cause, fix, what to check first next time.

## 1. Docker engine not reachable
- Symptom: `docker: error during connect ... dockerDesktopLinuxEngine: The system cannot find the file specified`
- Cause: Docker Desktop was installed but not running, so there was no engine
- Fix: start Docker Desktop, wait for "Engine running", then retry
- Check first next time: whale icon in the system tray, then `docker run hello-world`

## 2. ERR_PNPM_IGNORED_BUILDS for esbuild
- Symptom: `pnpm add` installs the packages but ends with an error about ignored build scripts
- Cause: newer pnpm blocks install scripts until you approve them
- Fix: `pnpm approve-builds`, select esbuild, confirm
- Check first next time: read the error, since the packages were installed and only the approval was pending

## 3. Password authentication failed for user "kanban"
- Symptom: migration failed with error 28P01 even though the same login worked inside the container
- Cause: a Postgres installed on Windows also listened on port 5432, so Node connected to it instead of Docker
- Fix: mapped Docker to host port 5433 and updated `.env`
- Check first next time: `Get-NetTCPConnection -LocalPort 5432 -State Listen`

## 4. ECONNREFUSED on port 5433
- Symptom: `pnpm db:migrate` failed with connection refused
- Cause: the Postgres container was not running (Docker Desktop restarted)
- Fix: start Docker Desktop, then `pnpm db:up`
- Check first next time: `docker compose ps`

## 5. 415 Unsupported Media Type on POST /auth/logout
- Symptom: logout from PowerShell returned FST_ERR_CTP_INVALID_MEDIA_TYPE
- Cause: `Invoke-RestMethod` sends a form content type when there is no body, and Fastify only parses JSON
- Fix: send `-ContentType "application/json" -Body "{}"` in the test (browser fetch with no body is unaffected)
- Check first next time: look at the request's Content-Type header

## 6. API server running but health check refused
- Symptom: `Unable to connect to the remote server` on port 4000
- Cause: the dev server was not running or had printed no "listening" line because `index.ts` was empty or unsaved
- Fix: save `src\index.ts` and confirm the "listening" log line
- Check first next time: `Get-NetTCPConnection -LocalPort 4000 -State Listen`

## 7. Rebalance fired after 1 move instead of ~20
- Symptom: smoke test rebalanced immediately
- Cause: the test dropped Z at (1+3)/2 = 2, which equals Y's position, so the gap was 0
- Fix: place Z between X and Y first, then halve the gap
- Check first next time: never send a position equal to a neighbour's; compute it with positionFor(prev, next)

## 8. @kanban/shared not found in the workspace (apps/web)
- Symptom: ERR_PNPM_WORKSPACE_PACKAGE_NOT_FOUND when adding the shared package to the web app
- Cause: create-next-app made apps/web its own pnpm workspace (own pnpm-workspace.yaml and lockfile)
- Fix: delete those files and node_modules, run pnpm install from the repo root
- Check first next time: after scaffolding inside a monorepo, look for a nested pnpm-workspace.yaml

## 9. Remove-Item fails on node_modules: "Could not find a part of the path"
- Symptom: deleting apps\web\node_modules failed on hundreds of deep files
- Cause: Windows 260-character path limit hit by pnpm's nested folders inside a long project path
- Fix: empty the folder with robocopy /MIR from an empty directory, then remove it; enable LongPathsEnabled
- Check first next time: keep the repo in a short path such as C:\dev

## 10. ERR_PNPM_PACKAGE_MANIFEST_SERIALIZATION_ERROR: trailing comma
- Symptom: pnpm could not parse apps/web/package.json
- Cause: a new line added as the last entry in "scripts" still ended with a comma; JSON forbids trailing commas
- Fix: remove the comma after the last entry
- Check first next time: validate every package.json with node -e "JSON.parse(...)" after hand-editing

## 11. react-hooks/set-state-in-effect lint error
- Symptom: eslint failed on BoardView.tsx, "Calling setState synchronously within an effect"
- Cause: the effect called a function that sets state directly
- Fix: fetch inside the effect with a cancelled flag and set state in the promise callback
- Check first next time: run pnpm lint before pushing, since CI runs it on every push

## 12. CI typecheck failed: Cannot find name 'LayoutProps'
- Symptom: tsc passed locally but failed on GitHub with TS2304 in layout.tsx
- Cause: Next.js generates LayoutProps/PageProps types into .next/types (git-ignored); a clean CI checkout doesn't have them
- Fix: run `next typegen` before `tsc --noEmit` in the web typecheck script
- Check first next time: if CI fails but local passes, look for generated or git-ignored files the check depends on 

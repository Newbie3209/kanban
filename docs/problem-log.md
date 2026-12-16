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
- Check first next time: never send a position equal to a neighbour's; compute it with positionFor(prev, next)git commit -m "Sprint 1 day 3: fix rebalance smoke test, problem log"
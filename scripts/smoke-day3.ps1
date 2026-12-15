# Run from the kanban root with the API running (pnpm dev) and Postgres up.
$base = "http://localhost:4000"

function Call($method, $path, $body, $session) {
  $params = @{ Method = $method; Uri = "$base$path"; WebSession = $session; ContentType = "application/json" }
  if ($method -ne "GET") {
    $params.Body = if ($null -ne $body) { $body | ConvertTo-Json -Depth 5 } else { "{}" }
  }
  try { Invoke-RestMethod @params }
  catch { [pscustomobject]@{ status = [int]$_.Exception.Response.StatusCode; error = $_.ErrorDetails.Message } }
}

function ExpectStatus($label, $result, $code) {
  $verdict = if ($result.status -eq $code) { "PASS" } else { "FAIL" }
  Write-Host ("{0}  {1}  (wanted {2}, got {3})" -f $verdict, $label, $code, $result.status)
}

$suffix = Get-Random
$alice = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$bob = New-Object Microsoft.PowerShell.Commands.WebRequestSession

Write-Host "`n--- register alice and bob"
Call POST "/auth/register" @{ email = "alice$suffix@example.com"; name = "Alice"; password = "password123" } $alice | Out-Null
$bobUser = Call POST "/auth/register" @{ email = "bob$suffix@example.com"; name = "Bob"; password = "password123" } $bob
$bobId = $bobUser.user.id

Write-Host "`n--- alice creates a board (expect To Do / Doing / Done)"
$boardId = (Call POST "/boards" @{ name = "Sprint board" } $alice).board.id
$full = Call GET "/boards/$boardId" $null $alice
$full.columns | Format-Table title, position
$todo = $full.columns[0].id; $doing = $full.columns[1].id; $done = $full.columns[2].id

Write-Host "`n--- three cards in To Do (positions 1, 2, 3)"
$c1 = (Call POST "/columns/$todo/cards" @{ title = "One" } $alice).card
$c2 = (Call POST "/columns/$todo/cards" @{ title = "Two" } $alice).card
$c3 = (Call POST "/columns/$todo/cards" @{ title = "Three" } $alice).card

Write-Host "`n--- move Three between One and Two (expect 1.5), move One to Doing (expect position 1)"
Call PATCH "/cards/$($c3.id)" @{ position = 1.5 } $alice | Out-Null
Call PATCH "/cards/$($c1.id)" @{ columnId = $doing } $alice | Out-Null
$full = Call GET "/boards/$boardId" $null $alice
$full.cards | Format-Table title, columnId, position, version

Write-Host "`n--- rebalance: keep dropping Z just above X until the gap is too small"
$x = (Call POST "/columns/$done/cards" @{ title = "X" } $alice).card
$y = (Call POST "/columns/$done/cards" @{ title = "Y" } $alice).card
$z = (Call POST "/columns/$done/cards" @{ title = "Z" } $alice).card
# Put Z properly between X (1) and Y (2) first, then keep halving the gap towards X.
$r = Call PATCH "/cards/$($z.id)" @{ position = 1.5 } $alice
$zPos = $r.card.position
for ($i = 1; $i -le 40; $i++) {
  $newPos = ($x.position + $zPos) / 2
  $r = Call PATCH "/cards/$($z.id)" @{ position = $newPos } $alice
  $zPos = $r.card.position
  if ($r.rebalanced) { Write-Host "rebalanced after $i halvings; Z is now at position $zPos"; break }
}
$full = Call GET "/boards/$boardId" $null $alice
Write-Host "Done column order (expect X, Z, Y with positions 1, 2, 3):"
$full.cards | Where-Object { $_.columnId -eq $done } | Format-Table title, position

Write-Host "`n--- roles"
ExpectStatus "bob (not a member) reads board" (Call GET "/boards/$boardId" $null $bob) 404
ExpectStatus "bob (not a member) edits card" (Call PATCH "/cards/$($c2.id)" @{ title = "hacked" } $bob) 404
docker compose exec -T postgres psql -U kanban -d kanban -c "INSERT INTO board_members (board_id, user_id, role) VALUES ('$boardId', '$bobId', 'viewer')" | Out-Null
$bobView = Call GET "/boards/$boardId" $null $bob
Write-Host ("bob as viewer can read the board: {0}" -f ($null -ne $bobView.board))
ExpectStatus "bob (viewer) adds a column" (Call POST "/boards/$boardId/columns" @{ title = "Nope" } $bob) 403
docker compose exec -T postgres psql -U kanban -d kanban -c "UPDATE board_members SET role = 'editor' WHERE board_id = '$boardId' AND user_id = '$bobId'" | Out-Null
$added = Call POST "/boards/$boardId/columns" @{ title = "Review" } $bob
Write-Host ("bob as editor adds a column: {0}" -f $added.column.title)

Write-Host "`n--- validation and delete"
ExpectStatus "empty card title" (Call POST "/columns/$todo/cards" @{ title = "" } $alice) 400
ExpectStatus "move card to a column on another board" (Call PATCH "/cards/$($c2.id)" @{ columnId = "00000000-0000-4000-8000-000000000000" } $alice) 400
Call DELETE "/cards/$($c2.id)" $null $alice | Out-Null
ExpectStatus "deleted card is gone" (Call PATCH "/cards/$($c2.id)" @{ title = "ghost" } $alice) 404
Write-Host "`nDone."
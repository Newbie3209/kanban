# API endpoints (Sprint 1)

| Method | Path | Auth | Role | Purpose |
|---|---|---|---|---|
| POST | /auth/register | no | - | Create account |
| POST | /auth/login | no | - | Start session |
| POST | /auth/logout | yes | - | End session |
| GET | /boards | yes | any member | Boards I belong to |
| POST | /boards | yes | - | Create board (caller becomes owner) |
| GET | /boards/:id | yes | any member | Columns, cards, members |
| POST | /boards/:id/columns | yes | editor+ | Add column |
| PATCH | /columns/:id | yes | editor+ | Rename or reorder |
| POST | /columns/:id/cards | yes | editor+ | Add card |
| PATCH | /cards/:id | yes | editor+ | Edit or move card (expectedVersion) |
| DELETE | /cards/:id | yes | editor+ | Delete card |
| GET | /health | no | - | Liveness and readiness |
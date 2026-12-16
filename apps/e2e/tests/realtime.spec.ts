import {
  addCard,
  card,
  cardIn,
  column,
  dragCardToColumn,
  expect,
  insertCardDirectly,
  live,
  test,
} from "../fixtures";
import { WEB_URL } from "../env";

test("a card dragged in one browser moves in the other", async ({ pair }) => {
  const { pageA, pageB, ctxA, columnId } = pair;

  // Created through the API: both open pages learn about it live.
  await addCard(ctxA, columnId("To Do"), "Ship it");
  await expect(cardIn(pageA, "To Do", "Ship it")).toBeVisible();
  await expect(cardIn(pageB, "To Do", "Ship it")).toBeVisible();

  // Dragged with the mouse in browser A.
  await dragCardToColumn(pageA, "Ship it", "Doing");
  await expect(cardIn(pageA, "Doing", "Ship it")).toBeVisible();

  // Browser B sees it move, without a refresh.
  await expect(cardIn(pageB, "Doing", "Ship it")).toBeVisible();
  await expect(cardIn(pageB, "To Do", "Ship it")).toHaveCount(0);
});

test("created, edited and deleted cards and new columns appear live", async ({ pair }) => {
  const { pageB, ctxA, board, columnId } = pair;

  const created = await addCard(ctxA, columnId("To Do"), "Draft");
  await expect(card(pageB, "Draft")).toBeVisible();

  await ctxA.request.patch(`${WEB_URL}/api/cards/${created.id}`, { data: { title: "Final" } });
  await expect(card(pageB, "Final")).toBeVisible();
  await expect(card(pageB, "Draft")).toHaveCount(0);

  await ctxA.request.post(`${WEB_URL}/api/boards/${board.id}/columns`, { data: { title: "Review" } });
  await expect(column(pageB, "Review")).toBeVisible();

  await ctxA.request.delete(`${WEB_URL}/api/cards/${created.id}`);
  await expect(card(pageB, "Final")).toHaveCount(0);
});

test("logging out sends every page of that session to the login page", async ({ pair }) => {
  const { pageA, pageB, ctxA, board } = pair;

  // A second page of the SAME session as pageA.
  const secondTab = await ctxA.newPage();
  await secondTab.goto(`${WEB_URL}/boards/${board.id}`);
  await expect(live(secondTab)).toBeVisible();

  const res = await ctxA.request.post(`${WEB_URL}/api/auth/logout`);
  expect(res.ok()).toBeTruthy();

  await expect(pageA).toHaveURL(/\/login$/);
  await expect(secondTab).toHaveURL(/\/login$/);
  // Browser B is a different session: it stays connected.
  await expect(live(pageB)).toBeVisible();
});

test("clients recover by themselves after the API restarts", async ({ pair, api }) => {
  const { pageA, pageB, ctxA, columnId } = pair;

  await api.stop();
  await expect(pageA.locator(".conn-reconnecting")).toBeVisible();
  await expect(pageB.locator(".conn-reconnecting")).toBeVisible();

  // A change nobody was told about: no event is ever sent for it.
  await insertCardDirectly(columnId("To Do"), "Added while offline");

  await api.start();
  await expect(live(pageA)).toBeVisible({ timeout: 45_000 });
  await expect(live(pageB)).toBeVisible({ timeout: 45_000 });

  // Caught up by the refetch after reconnecting.
  await expect(card(pageA, "Added while offline")).toBeVisible();
  await expect(card(pageB, "Added while offline")).toBeVisible();

  // And live events work again, so the rooms were rejoined.
  await addCard(ctxA, columnId("To Do"), "After restart");
  await expect(card(pageB, "After restart")).toBeVisible();
});
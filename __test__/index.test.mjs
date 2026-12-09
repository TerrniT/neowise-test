import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

let server;
let baseUrl;

before(async () => {
  server = createAppServer();

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }
});

// Отправка JSON-запроса
async function sendRequest(text) {
  return fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });
}

// Проверка ответа при ручной обработке
async function assertManualReview(response) {
  const body = await response.json();

  assert.equal(response.status, 200);

  assert.deepEqual(body, {
    status: "manual_review",
    topic: null,
    draft: null,
  });
}

// Успешная обработка заявки
test("Успешная заявка возвращает тему и черновик", async () => {
  const response = await sendRequest("Когда будет доставка?");
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.ok(body.draft.length > 0);
});

// Пустой ввод
test("Пустой текст заявки отклоняется", async () => {
  const response = await sendRequest("   ");
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    status: "invalid_input",
  });
});

// Отсутствующее поле text
test("Заявка без поля text отклоняется", async () => {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({}),
  });

  const body = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    status: "invalid_input",
  });
});

// Некорректный JSON
test("Некорректный JSON отклоняется", async () => {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: "{broken json",
  });

  const body = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    status: "invalid_input",
  });
});

// Ошибка AI-провайдера
test("Ошибка AI переводит заявку на ручную проверку", async () => {
  const response = await sendRequest("[error]");

  await assertManualReview(response);
});

// Таймаут AI
test("Таймаут AI переводит заявку на ручную проверку", async () => {
  const response = await sendRequest("[timeout]");

  await assertManualReview(response);
});

// Некорректные ответы AI
for (const marker of ["[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`Ответ AI ${marker} переводит заявку на ручную проверку`, async () => {
    const response = await sendRequest(marker);

    await assertManualReview(response);
  });
}

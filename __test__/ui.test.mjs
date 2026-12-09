
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

// Простой имитатор HTML-элемента
function createElement() {
  return {
    textContent: "",
    hidden: false,
    disabled: false,
    value: "",
    listeners: {},

    addEventListener(event, callback) {
      this.listeners[event] = callback;
    },

    focus() {},

    querySelector() {
      return submitButton;
    },
  };
}

const form = createElement();
const message = createElement();
const submitButton = createElement();
const result = createElement();
const status = createElement();
const details = createElement();
const topic = createElement();
const draft = createElement();
const retryButton = createElement();

const elements = {
  form: form,
  "#message": message,
  "#result": result,
  "#status": status,
  "#details": details,
  "#topic": topic,
  "#draft": draft,
  "#retry": retryButton,
};

const document = {
  querySelector(selector) {
    return elements[selector];
  },
};

test("Старый черновик очищается при переходе к ручной проверке", async () => {
  // Читаем настоящий HTML приложения
  const html = await readFile(
    new URL("../index.html", import.meta.url),
    "utf8",
  );

  const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);

  assert.ok(scriptMatch, "В HTML должен присутствовать JavaScript приложения");

  // Последовательно имитируем успешный ответ и сбой AI
  const responses = [
    {
      status: 200,
      ok: true,
      json: async () => ({
        status: "ready",
        topic: "delivery",
        draft: "Старый черновик ответа",
      }),
    },
    {
      status: 200,
      ok: true,
      json: async () => ({
        status: "manual_review",
        topic: null,
        draft: null,
      }),
    },
  ];

  const fetch = async () => {
    const response = responses.shift();

    assert.ok(response, "Неожиданный дополнительный запрос");

    return response;
  };

  // Выполняем JavaScript приложения
  vm.runInNewContext(scriptMatch[1], {
    document,
    fetch,
    console,
    JSON,
    Error,
  });

  // Первая заявка: успешная обработка
  message.value = "Когда будет доставка?";

  await form.listeners.submit({
    preventDefault() {},
  });

  // Проверяем, что черновик действительно появился
  assert.equal(draft.textContent, "Старый черновик ответа");
  assert.equal(topic.textContent, "Доставка");
  assert.equal(details.hidden, false);

  // Вторая заявка: AI не смог обработать запрос
  message.value = "[error]";

  await form.listeners.submit({
    preventDefault() {},
  });

  // Проверяем очистку предыдущего результата
  assert.equal(draft.textContent, "");
  assert.equal(topic.textContent, "");
  assert.equal(details.hidden, true);

  // Проверяем сообщение о ручной проверке
  assert.match(status.textContent, /проверьте её вручную/i);

  // Кнопка повторной обработки должна появиться
  assert.equal(retryButton.hidden, false);
});

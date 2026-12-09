import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));

const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);

const AI_TIMEOUT_MS = 300;

// Формирование JSON-ответа
function json(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
  });

  response.end(JSON.stringify(body));
}

// Чтение и разбор тела HTTP-запроса
async function readJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Проверка входящих данных
function isValidTriageInput(payload) {
  return typeof payload?.text === "string" && payload.text.trim().length > 0;
}

// Проверка ответа AI
function parseTriageResult(rawResult) {
  if (typeof rawResult !== "string") {
    return null;
  }

  let result;

  try {
    result = JSON.parse(rawResult);
  } catch {
    return null;
  }

  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return null;
  }

  const { topic, draft } = result;

  if (!ALLOWED_TOPICS.has(topic)) {
    return null;
  }

  if (typeof draft !== "string" || !draft.trim()) {
    return null;
  }

  return {
    topic,
    draft: draft.trim(),
  };
}

// Вызов AI с ограничением времени ожидания
async function classifyWithTimeout(text, timeoutMs = AI_TIMEOUT_MS) {
  const controller = new AbortController();
  let timeoutId;

  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error("AI_TIMEOUT"));
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      classify(text, { signal: controller.signal }),
      timeoutPromise,
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

// Формирование ответа для ручной проверки
function sendManualReview(response) {
  return json(response, 200, {
    status: "manual_review",
    topic: null,
    draft: null,
  });
}

// Основной сценарий обработки заявки
async function handleTriage(request, response) {
  let payload;

  // Проверяем JSON
  try {
    payload = await readJsonBody(request);
  } catch {
    return json(response, 400, {
      status: "invalid_input",
    });
  }

  // Проверяем входные данные
  if (!isValidTriageInput(payload)) {
    return json(response, 400, {
      status: "invalid_input",
    });
  }

  // Получаем ответ AI
  let rawResult;

  try {
    rawResult = await classifyWithTimeout(payload.text.trim());
  } catch (error) {
    console.error("AI error:", error);

    return sendManualReview(response);
  }

  // Проверяем результат AI
  const result = parseTriageResult(rawResult);

  if (!result) {
    return sendManualReview(response);
  }

  // Возвращаем успешный результат
  return json(response, 200, {
    status: "ready",
    ...result,
  });
}

// Создание HTTP-сервера
export function createAppServer() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
      });

      response.end(html);
      return;
    }

    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, {
        status: "not_found",
      });
    }

    try {
      await handleTriage(request, response);
    } catch (error) {
      console.error("Request error:", error);

      json(response, 500, {
        status: "server_error",
      });
    }
  });
}

// Запуск сервера при непосредственном выполнении файла
const isMainModule =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMainModule) {
  const port = Number(process.env.PORT || 3000);

  createAppServer().listen(port, "127.0.0.1", () => {
    console.log(`Server started at http://127.0.0.1:${port}`);
  });
}

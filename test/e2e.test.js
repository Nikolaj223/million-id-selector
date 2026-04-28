"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createApp } = require("../server/app");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function postJson(baseUrl, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  return { response, data };
}

function ids(page) {
  return page.items.map((item) => item.id);
}

test("full-stack user journey keeps selection and order on refresh-like reads", async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const html = await fetch(`${baseUrl}/`).then((response) => response.text());
  assert.match(html, /<main class="workspace"/);
  assert.match(html, /type="module" src="\/app\.js"/);

  const initial = await postJson(baseUrl, "/api/batch", {
    reads: [{ requestId: "left", list: "left", filter: "", offset: 0, limit: 20 }]
  });
  assert.deepEqual(ids(initial.data.reads.left).slice(0, 3), ["1", "2", "3"]);

  await postJson(baseUrl, "/api/batch", {
    mutations: [{ type: "select", ids: ["1", "2", "3"] }]
  });

  const afterRefresh = await postJson(baseUrl, "/api/batch", {
    reads: [
      { requestId: "selected", list: "selected", filter: "", offset: 0, limit: 20 },
      { requestId: "left", list: "left", filter: "", offset: 0, limit: 20 }
    ]
  });
  assert.deepEqual(ids(afterRefresh.data.reads.selected), ["1", "2", "3"]);
  assert.deepEqual(ids(afterRefresh.data.reads.left).slice(0, 3), ["4", "5", "6"]);

  await postJson(baseUrl, "/api/batch", {
    mutations: [{ type: "move", id: "3", beforeId: "1" }]
  });

  const sorted = await postJson(baseUrl, "/api/batch", {
    reads: [{ requestId: "selected", list: "selected", filter: "", offset: 0, limit: 20 }]
  });
  assert.deepEqual(ids(sorted.data.reads.selected), ["3", "1", "2"]);

  const filtered = await postJson(baseUrl, "/api/batch", {
    reads: [{ requestId: "selected-filter", list: "selected", filter: "1", offset: 0, limit: 20 }]
  });
  assert.deepEqual(ids(filtered.data.reads["selected-filter"]), ["1"]);

  const addition = await postJson(baseUrl, "/api/additions", {
    ids: ["custom-e2e", "custom-e2e", "1"]
  });
  assert.deepEqual(addition.data.added, ["custom-e2e"]);
  assert.deepEqual(addition.data.duplicates, ["custom-e2e", "1"]);

  const customSearch = await postJson(baseUrl, "/api/batch", {
    reads: [{ requestId: "custom", list: "left", filter: "custom", offset: 0, limit: 20 }]
  });
  assert.deepEqual(ids(customSearch.data.reads.custom), ["custom-e2e"]);
});

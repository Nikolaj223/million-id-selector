"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createApp } = require("../server/app");

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

test("batch API applies mutations before reads and enforces 20 item pages", async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${baseUrl}/api/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mutations: [{ type: "select", ids: ["1", "2", "2"] }],
      reads: [
        { requestId: "left", list: "left", filter: "", offset: 0, limit: 100 },
        { requestId: "selected", list: "selected", filter: "", offset: 0, limit: 100 }
      ]
    })
  });
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.reads.left.items.length, 20);
  assert.deepEqual(data.reads.left.items.slice(0, 3).map((item) => item.id), ["3", "4", "5"]);
  assert.deepEqual(data.reads.selected.items.map((item) => item.id), ["1", "2"]);
  assert.equal(data.state.selectedCount, 2);
});

test("batch API rejects invalid requests with 400", async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${baseUrl}/api/batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      reads: [{ requestId: "bad", list: "unknown", offset: 0, limit: 20 }]
    })
  });
  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, "read-list-invalid");
});

test("additions API rejects non-array ids", async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${baseUrl}/api/additions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: "custom" })
  });
  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, "ids-must-be-array");
});

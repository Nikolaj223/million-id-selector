"use strict";

const path = require("path");
const express = require("express");
const { createStore } = require("./store");
const { validateAdditionsBody, validateBatchBody } = require("./validation");

function createApp(store = createStore()) {
  const app = express();

  app.use(express.json({ limit: "128kb" }));
  app.use(express.static(path.join(__dirname, "..", "public")));

  app.get("/api/health", (_request, response) => {
    response.json({ ok: true, state: store.getStateSummary() });
  });

  app.post("/api/additions", (request, response) => {
    const validation = validateAdditionsBody(request.body);
    if (!validation.ok) {
      response.status(validation.status).json({ error: validation.error });
      return;
    }

    const result = store.addIds(validation.value.ids);
    response.json({ ...result, state: store.getStateSummary() });
  });

  app.post("/api/batch", (request, response) => {
    const validation = validateBatchBody(request.body);
    if (!validation.ok) {
      response.status(validation.status).json({ error: validation.error });
      return;
    }

    const mutationResults = store.applyMutations(validation.value.mutations);
    const reads = validation.value.reads;
    const readResults = Object.fromEntries(reads.map(store.runRead));

    response.json({
      reads: readResults,
      mutations: mutationResults,
      state: store.getStateSummary()
    });
  });

  app.get(/.*/, (_request, response) => {
    response.sendFile(path.join(__dirname, "..", "public", "index.html"));
  });

  return app;
}

module.exports = { createApp };

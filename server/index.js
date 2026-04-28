"use strict";

const { createApp } = require("./app");

const port = Number(process.env.PORT) || 3000;
const app = createApp();

const server = app.listen(port, () => {
  console.log(`Million ID selector is running on http://localhost:${port}`);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the old process or run with another PORT.`);
    console.error("PowerShell example: $env:PORT=3001; npm start");
    process.exit(1);
  }

  throw error;
});

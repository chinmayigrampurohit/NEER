"use strict";

// Vercel serverless adapter for NEER's existing Node HTTP server.
// The same server continues to run locally with: npm start
const { server } = require("../neer-server");

module.exports = function handler(req, res) {
  console.log("VERCEL REQUEST URL:", req.url);
  server.emit("request", req, res);
};

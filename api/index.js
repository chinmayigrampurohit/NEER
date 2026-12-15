"use strict";

const { server } = require("../neer-server");

module.exports = function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const originalPath = url.searchParams.get("originalPath");

  if (originalPath) {
    const params = new URLSearchParams(url.searchParams);
    params.delete("originalPath");

    req.url = originalPath + (params.toString() ? `?${params}` : "");
  }

  console.log("VERCEL ORIGINAL PATH:", req.url);

  server.emit("request", req, res);
};
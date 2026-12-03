(() => {
  if (typeof navigator === "undefined") return;
  const mc = navigator.modelContext;
  if (!mc || typeof mc.registerTool !== "function") return;

  async function callMcp(name, args) {
    const res = await fetch("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name, arguments: args || {} } }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error.message || "MCP error");
    return data.result;
  }

  const tools = [
    {
      name: "list_posts",
      description: "List published blog posts (newest first).",
      inputSchema: {
        type: "object",
        properties: { locale: { type: "string" }, tag: { type: "string" }, limit: { type: "integer" } },
      },
      execute: (args) => callMcp("list_posts", args),
    },
    {
      name: "get_post",
      description: "Read a single published blog post by locale and slug.",
      inputSchema: {
        type: "object",
        required: ["locale", "slug"],
        properties: { locale: { type: "string" }, slug: { type: "string" } },
      },
      execute: (args) => callMcp("get_post", args),
    },
    {
      name: "search_posts",
      description: "Search published blog posts by query.",
      inputSchema: {
        type: "object",
        required: ["query"],
        properties: { query: { type: "string" }, locale: { type: "string" }, limit: { type: "integer" } },
      },
      execute: (args) => callMcp("search_posts", args),
    },
  ];

  for (const tool of tools) {
    try {
      mc.registerTool(tool);
    } catch {
      // Ignore duplicate registrations
    }
  }
})();

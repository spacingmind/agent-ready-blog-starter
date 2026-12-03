import { ApiError } from "../api/errors";

export const MCP_PROTOCOL_VERSION = "2025-03-26";

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

const HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

function rpcResult(id: unknown, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, result }), {
    status: 200,
    headers: HEADERS,
  });
}

function rpcError(id: unknown, code: number, message: string): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }), {
    status: 200,
    headers: HEADERS,
  });
}

export async function handleMcpJsonRpc(
  request: Request,
  serverInfo: { name: string; version: string },
  tools: McpToolDef[],
): Promise<Response> {
  let parsed: unknown;
  let parseFailed = false;
  try {
    const text = await request.text();
    parsed = text.trim() === "" ? null : JSON.parse(text);
  } catch {
    parseFailed = true;
  }
  if (parseFailed) {
    return rpcError(null, -32700, "Parse error");
  }
  const body = parsed as Record<string, unknown> | null;
  const validRequest =
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    (body as Record<string, unknown>).jsonrpc === "2.0" &&
    typeof (body as Record<string, unknown>).method === "string";

  if (!validRequest) {
    const id = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).id : null;
    return rpcError(id ?? null, -32600, "Invalid Request");
  }

  const obj = body as Record<string, unknown>;
  const id = obj.id;
  const method = obj.method as string;
  const params = (obj.params && typeof obj.params === "object" && !Array.isArray(obj.params) ? obj.params : {}) as Record<string, unknown>;
  const isNotification = id === undefined;

  if (isNotification && method === "notifications/initialized") {
    return new Response(null, { status: 202, headers: HEADERS });
  }
  if (isNotification) {
    return new Response(null, { status: 202, headers: HEADERS });
  }

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo,
    });
  }
  if (method === "ping") {
    return rpcResult(id, {});
  }
  if (method === "tools/list") {
    return rpcResult(id, {
      tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    });
  }
  if (method === "tools/call") {
    const toolName = params.name;
    const args = (params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {}) as Record<string, unknown>;
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) {
      return rpcError(id, -32601, "Method not found");
    }
    try {
      const result = await tool.handler(args);
      const content =
        result && typeof result === "object" && Array.isArray((result as Record<string, unknown>).content)
          ? (result as Record<string, unknown>).content
          : [{ type: "text", text: JSON.stringify(result) }];
      const out: Record<string, unknown> = { content };
      if (result && typeof result === "object" && (result as Record<string, unknown>).isError === true) {
        out.isError = true;
      }
      return rpcResult(id, out);
    } catch (err) {
      if (err instanceof ApiError) {
        return rpcResult(id, {
          isError: true,
          content: [{ type: "text", text: JSON.stringify(err.toJSON()) }],
        });
      }
      return rpcError(id, -32603, "Internal error");
    }
  }

  return rpcError(id, -32601, "Method not found");
}
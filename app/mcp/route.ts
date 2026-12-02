import { checkHousing, housingCatalogCache, housingServerInfo, housingServerMetadata, housingTool, isObject } from "@/lib/housing-mcp";
import { HOUSING_MCP_PROTOCOL as protocol } from "@/lib/housing-mcp-links";
import { GET as searchAddress } from "../api/search/route";
import { POST as verifyAddress } from "../api/verify/route";

type RpcId = string | number;
const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

function rpcError(id:RpcId | null, code:number, message:string, status:number, data?:object) {
  return Response.json({jsonrpc:"2.0", id, error:{code, message, data}}, {status, headers:{"Cache-Control":"no-store"}});
}

function rpcResult(id:RpcId, result:object, modern = true) {
  return Response.json({
    jsonrpc:"2.0", id, result:modern ? {...result, _meta:housingServerMetadata} : result,
  }, {headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request) {
  const origin = request.headers.get("Origin");
  if (origin !== null && origin !== new URL(request.url).origin) {
    return rpcError(null, -32600, "Origin not allowed", 403);
  }

  let body:unknown;
  try {
    body = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }
  if (!isObject(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return rpcError(null, -32600, "Invalid Request", 400);
  }
  const {id, method} = body;
  if (id === undefined && (method === "notifications/initialized" || method === "notifications/cancelled")) {
    return new Response(null, {status:202, headers:{"Cache-Control":"no-store"}});
  }
  if (typeof id !== "string" && typeof id !== "number") {
    return rpcError(null, -32600, "Invalid Request", 400);
  }

  const params = isObject(body.params) ? body.params : undefined;
  const meta = isObject(params?._meta) ? params._meta : undefined;
  const declared = meta?.["io.modelcontextprotocol/protocolVersion"];
  const headerVersion = request.headers.get("MCP-Protocol-Version");
  const methodHeader = request.headers.get("Mcp-Method");
  const nameHeader = request.headers.get("Mcp-Name");
  if ((headerVersion && declared !== undefined && headerVersion !== declared) ||
      (methodHeader && methodHeader !== method) || (nameHeader && nameHeader !== params?.name)) {
    return rpcError(id, -32020, "MCP headers do not match the request body", 400);
  }
  const requestedVersion = headerVersion ?? declared;
  const isLegacy = typeof requestedVersion === "string" && legacyVersions.includes(requestedVersion);
  if (requestedVersion !== undefined && requestedVersion !== protocol && !isLegacy) {
    return rpcError(id, -32022, "Unsupported protocol version", 400, {
      supported:[protocol, ...legacyVersions], requested:requestedVersion,
    });
  }

  switch (method) {
    case "server/discover":
      return rpcResult(id, {supportedVersions:[protocol], capabilities:{tools:{}}, ...housingCatalogCache});
    case "initialize": {
      const requested = params?.protocolVersion;
      const version = typeof requested === "string" && legacyVersions.includes(requested) ? requested : legacyVersions[0];
      return rpcResult(id, {protocolVersion:version, capabilities:{tools:{}}, serverInfo:housingServerInfo}, false);
    }
    case "ping":
      return rpcResult(id, {}, !isLegacy);
    case "tools/list":
      return rpcResult(id, isLegacy ? {tools:[housingTool]} : {
        resultType:"complete", tools:[housingTool], ...housingCatalogCache,
      }, !isLegacy);
    case "tools/call": {
      if (params?.name !== housingTool.name) return rpcError(id, -32602, "Unknown tool", 400);
      const result = await checkHousing(params.arguments, {
        search(query, signal) {
          const url = new URL("/api/search", request.url);
          url.searchParams.set("q", query);
          return searchAddress(new Request(url, {signal}));
        },
        verify(input, signal) {
          return verifyAddress(new Request(new URL("/api/verify", request.url), {
            method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(input), signal,
          }));
        },
      }, request.signal);
      if (!isLegacy) return rpcResult(id, result);
      const {content, isError, structuredContent} = result;
      const includeStructuredContent = requestedVersion === "2025-11-25" || requestedVersion === "2025-06-18";
      return rpcResult(id, {content, isError, ...(includeStructuredContent ? {structuredContent} : {})}, false);
    }
    default:
      return rpcError(id, -32601, "Method not found", 404);
  }
}

import coverageData from "@/public/data/coverage-bidirectional.json";
import offices from "@/public/data/offices.json";
import { LIMITS, MODE_LABEL, placePoiId, withinShenzhen, type Place, type Plan, type Verification } from "@/lib/commute";
import { assessCoverage, COVERAGE_EDGE_METERS } from "@/lib/coverage";
import type { Coverage } from "@/lib/map-types";
import { visiblePlans } from "@/lib/plan-results";
import { normalizeResidenceName, searchResidences } from "@/lib/residences";
import { GET as searchAddress } from "../api/search/route";
import { POST as verifyAddress } from "../api/verify/route";

const protocol = "2026-07-28";
const serverInfo = {name:"shenzhen-housing-subsidy", title:"深圳房补地图", version:"1.0.0"};
const sourceUrl = "https://sz-fangbu.sturdy-sage-7734.chatgpt.site/";
const coverage = coverageData as unknown as Coverage;
const routeTimeBudgetMs = 45_000;
const criteria = {
  limits_minutes:{walking:LIMITS.walking / 60, bicycling:LIMITS.bicycling / 60, metro:LIMITS.metro / 60},
  direction_rule:"小区门口与工区之间，住宅到工区或工区到住宅任一方向有达标路线即可。",
};
const coverageLabels = {
  inside:"落入估算覆盖范围",
  edge:"处于估算覆盖边缘，需核验路线",
  outside:"估算范围未覆盖该地点",
  unavailable:"覆盖数据暂不可用",
};
const tool = {
  name:"check_housing_subsidy",
  title:"查询深圳房补通勤情况",
  description:"按深圳小区名或地址查房补通勤情况。提供工区时，核验到该工区的高德路线，返回是否达标、用时及方向。省略工区时，返回三个工区的覆盖估算。出现多个地址候选时请用户确认，再原样传入地址和所选 place_id。将覆盖估算和未完成的路线核验按对应状态告知用户。",
  inputSchema:{
    type:"object",
    additionalProperties:false,
    properties:{
      address:{type:"string", minLength:2, maxLength:80, description:"深圳的小区、楼盘或街道地址"},
      office_id:{type:"string", enum:offices.map(office => office.id),
        description:offices.map(office => `${office.id} 对应 ${office.name}`).join("，")},
      place_id:{type:"string", minLength:1, maxLength:80, description:"需要确认地址时，传入用户选中的候选 ID"},
    },
    required:["address"],
  },
  annotations:{readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:true},
};

type RpcId = string | number;
type VerificationEvent =
  | {type:"plan"; plan:Plan}
  | {type:"office-result"; result:Verification}
  | {type:"error"; message:string}
  | {type:"done"};

const isObject = (value:unknown):value is Record<string,unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function rpcError(id:RpcId | null, code:number, message:string, status:number, data?:object) {
  return Response.json({jsonrpc:"2.0", id, error:{code, message, data}}, {status, headers:{"Cache-Control":"no-store"}});
}

function rpcResult(id:RpcId, result:object) {
  return Response.json({jsonrpc:"2.0", id, result:{...result, _meta:{
    "io.modelcontextprotocol/serverInfo":serverInfo,
    "io.modelcontextprotocol/protocolVersion":protocol,
  }}}, {headers:{"Cache-Control":"no-store"}});
}

function toolResult(data:object, isError = false) {
  const structuredContent = {source_url:sourceUrl, ...data};
  return {resultType:"complete", isError, structuredContent,
    content:[{type:"text", text:JSON.stringify(structuredContent)}]};
}

function placeDetails(place:Place) {
  const entrance = place.entrance && withinShenzhen(place.entrance) ? place.entrance : undefined;
  const poiId = placePoiId(place);
  return {id:place.id, name:place.name, address:place.address || null,
    coordinate:entrance ?? place.location, coordinate_system:"GCJ-02",
    point_type:entrance ? "entrance" : "map_location",
    ...(poiId ? {amap_url:`https://www.amap.com/place/${poiId}`} : {}),
  };
}

async function checkRoutes(request:Request, place:Place, officeId:string) {
  let summary:Verification | undefined;
  let streamFinished = false;
  let streamError:string | undefined;
  const partialPlans = new Map<string,Plan>();
  try {
    const response = await verifyAddress(new Request(new URL("/api/verify", request.url), {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({location:placeDetails(place).coordinate, name:place.name, poiId:placePoiId(place), officeIds:[officeId]}),
      signal:AbortSignal.any([request.signal, AbortSignal.timeout(routeTimeBudgetMs)]),
    }));
    if (!response.ok) {
      const issue = await response.json() as {error?:string};
      streamError = issue.error ?? "路线核验暂时失败，请稍后重试。";
    } else {
      for (const line of (await response.text()).split("\n")) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as VerificationEvent;
        if (event.type === "plan") partialPlans.set(event.plan.id, event.plan);
        if (event.type === "office-result") summary = event.result;
        if (event.type === "error") streamError = event.message;
        if (event.type === "done") streamFinished = true;
      }
      if (!streamFinished && !streamError) streamError = "路线核验中断，请稍后重试。";
    }
  } catch {
    streamError = "路线核验暂时失败，请稍后重试。";
  }

  const errors = [...new Set([...(summary?.errors ?? []), ...(streamError ? [streamError] : [])])];
  const complete = streamFinished && summary?.complete === true && !errors.length;
  const plans = visiblePlans(summary?.plans ?? [...partialPlans.values()]);
  const status = plans.some(plan => plan.qualified) ? "qualified" :
    complete && plans.length ? "over_limit" : "unconfirmed";
  const messages = {
    qualified:"已找到符合房补通勤时限的路线。",
    over_limit:"已查方案超出通勤时限。",
    unconfirmed:"暂未确认是否达到房补通勤时限。",
  };
  return {
    status, message:messages[status], complete, errors, checked:summary?.checked ?? null,
    measured_at:summary?.measuredAt ?? null, shared_result:summary?.reused === true,
    routes:plans.slice(0, 6).map(plan => ({
      mode:plan.mode, mode_label:MODE_LABEL[plan.mode], title:plan.title,
      direction:plan.direction ?? "to-office",
      direction_label:plan.direction === "to-home" ? "工区到住宅" : "住宅到工区",
      duration_minutes:plan.duration / 60, limit_minutes:plan.limit / 60,
      qualified:plan.qualified, measured_at:plan.measuredAt, source:plan.source,
      ...(plan.note ? {note:plan.note} : {}),
      legs:plan.legs.map(leg => ({mode:leg.mode, from:leg.from, to:leg.to, duration_minutes:leg.duration / 60})),
    })),
  };
}

async function checkHousing(request:Request, args:unknown) {
  const invalid = (message:string) => toolResult({status:"invalid_input", message}, true);
  if (!isObject(args) || typeof args.address !== "string" ||
      Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) {
    return invalid("请提供要查询的深圳小区名称或地址。");
  }
  const address = args.address.trim();
  if (address.length < 2 || address.length > 80) return invalid("地址需要填写 2 到 80 个字符。");
  const office = offices.find(entry => entry.id === args.office_id);
  if (args.office_id !== undefined && !office) return invalid("请选择深圳湾、景湖或太子工区。");
  const placeId = args.place_id;
  if (placeId !== undefined && (typeof placeId !== "string" || !placeId.length || placeId.length > 80)) {
    return invalid("请使用地址候选中返回的地点 ID。");
  }

  let places = searchResidences(address);
  if (!places.length) {
    try {
      const url = new URL("/api/search", request.url);
      url.searchParams.set("q", address);
      const response = await searchAddress(new Request(url, {signal:request.signal}));
      const data = await response.json() as {places?:Place[]; error?:string};
      if (!response.ok) throw new Error(data.error ?? "高德地址搜索暂不可用，请稍后重试。");
      places = data.places ?? [];
    } catch (error) {
      return toolResult({status:"address_search_failed",
        message:error instanceof Error ? error.message : "地址搜索暂不可用，请稍后重试。"}, true);
    }
  }
  if (!places.length) return toolResult({status:"address_not_found", message:"未找到地点，请补充区名、门牌号或小区全名。"});
  const key = normalizeResidenceName(address);
  const exact = places.filter(place => normalizeResidenceName(place.name) === key ||
    normalizeResidenceName(place.address) === key);
  const exactMatch = exact.length === 1 ? exact[0] : undefined;
  const similarNames = exactMatch && places.some(place => place.id !== exactMatch.id &&
    normalizeResidenceName(place.name).startsWith(key));
  const place = placeId ? places.find(place => place.id === placeId) :
    places.length === 1 ? places[0] : similarNames ? undefined : exactMatch;
  if (!place) return toolResult({status:"needs_address_choice",
    message:"请选择对应的地点，并用原地址和所选地点 ID 继续查询。",
    candidates:places.map(placeDetails),
  });

  const matchedPlace = placeDetails(place);
  const officeResults = (office ? [office] : offices).map(({id, name}) => {
    const assessment = assessCoverage(coverage, id, matchedPlace.coordinate, COVERAGE_EDGE_METERS);
    return {id, name, coverage:{...assessment, message:coverageLabels[assessment.status]}};
  });
  const locations = office
    ? [{...officeResults[0], verification:await checkRoutes(request, place, office.id)}]
    : officeResults;
  return toolResult({status:"ok", check_type:office ? "route_verification" : "coverage_estimate",
    matched_place:matchedPlace, criteria, coverage_as_of:coverage.metadata.generatedAt,
    offices:locations,
  });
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
  if (!isObject(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string" ||
      (typeof body.id !== "string" && typeof body.id !== "number")) {
    return rpcError(null, -32600, "Invalid Request", 400);
  }
  const {id, method} = body;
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
  if (requestedVersion !== undefined && requestedVersion !== protocol) {
    return rpcError(id, -32022, "Unsupported protocol version", 400, {supported:[protocol], requested:requestedVersion});
  }

  switch (method) {
    case "server/discover":
      return rpcResult(id, {supportedVersions:[protocol], capabilities:{tools:{}}});
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, {resultType:"complete", tools:[tool]});
    case "tools/call":
      if (params?.name !== tool.name) return rpcError(id, -32602, "Unknown tool", 400);
      return rpcResult(id, await checkHousing(request, params.arguments));
    default:
      return rpcError(id, -32601, "Method not found", 404);
  }
}

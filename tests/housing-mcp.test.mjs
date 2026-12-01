import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createContext, SourceTextModule, SyntheticModule} from 'node:vm';
import ts from 'typescript';
import * as commute from '../lib/commute.ts';
import * as coverage from '../lib/coverage.ts';
import * as planResults from '../lib/plan-results.ts';

const routeUrl = new URL('../app/mcp/route.ts', import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const offices = readJson('../public/data/offices.json');
const coverageData = readJson('../public/data/coverage-bidirectional.json');
const residences = readJson('../public/data/residences.json');
const stations = readJson('../public/data/stations.json');
const toolName = 'check_housing_subsidy';
const placeName = '阳光带海滨城彩虹之岸';
const protocol = '2026-07-28';

function loadModule(url, context) {
  const {outputText} = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions:{target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext},
  });
  return new SourceTextModule(outputText, {context});
}

async function call(method, params = {}, {search, verify, origin} = {}) {
  const headers = {
    'Content-Type':'application/json', Accept:'application/json, text/event-stream',
    'MCP-Protocol-Version':protocol, 'Mcp-Method':method,
    ...(params.name ? {'Mcp-Name':params.name} : {}), ...(origin ? {Origin:origin} : {}),
  };
  const body = {jsonrpc:'2.0', id:7, method, params:{...params, _meta:{
    'io.modelcontextprotocol/protocolVersion':protocol,
    'io.modelcontextprotocol/clientInfo':{name:'housing-map-test', version:'1'},
    'io.modelcontextprotocol/clientCapabilities':{},
  }}};
  const request = new Request('https://housing-map.test/mcp', {
    method:'POST', headers, body:JSON.stringify(body),
  });
  const context = createContext({AbortSignal, Request, Response, URL});
  const residenceModule = loadModule(new URL('../lib/residences.ts', import.meta.url), context);
  const handlerModule = loadModule(routeUrl, context);
  const mocks = {
    '@/public/data/offices.json':{default:offices},
    '@/public/data/coverage-bidirectional.json':{default:coverageData},
    '@/public/data/residences.json':{default:residences},
    '@/public/data/stations.json':{default:stations},
    '@/lib/commute':commute,
    '@/lib/coverage':coverage,
    '@/lib/plan-results':planResults,
    './commute':commute,
    '../api/search/route':{GET:search ?? (() => {assert.fail('Unexpected remote address lookup');})},
    '../api/verify/route':{POST:verify ?? (() => {assert.fail('Unexpected route verification');})},
  };
  const link = (name) => {
    if (name === '@/lib/residences') return residenceModule;
    const values = mocks[name];
    assert.ok(values, name);
    return new SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    }, {context});
  };
  await handlerModule.link(link);
  await handlerModule.evaluate();
  return handlerModule.namespace.POST(request);
}

async function query(args, services) {
  const response = await call('tools/call', {name:toolName, arguments:args}, services);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, 7);
  assert.deepEqual(JSON.parse(body.result.content[0].text), body.result.structuredContent);
  return body.result;
}

const ndjson = (...events) => new Response(events.map((event) => JSON.stringify(event)).join('\n'));
const measuredAt = '2026-11-09T01:00:00.000Z';

test('the Sites MCP client can discover the read-only address tool', async () => {
  const discovery = await call('server/discover');
  assert.equal(discovery.status, 200);
  assert.deepEqual((await discovery.json()).result.supportedVersions, [protocol]);
  const list = await call('tools/list');
  const tools = (await list.json()).result.tools;
  assert.equal(tools[0].name, toolName);
  assert.equal(tools[0].annotations.readOnlyHint, true);
  assert.deepEqual(tools[0].inputSchema.required, ['address']);
});

test('the all-office estimate checks the residence entrance against bidirectional coverage', async () => {
  const {structuredContent:result} = await query({address:placeName});
  assert.equal(result.check_type, 'coverage_estimate');
  assert.deepEqual(result.matched_place.coordinate, [113.947634, 22.525952]);
  assert.equal(result.matched_place.point_type, 'entrance');
  assert.deepEqual(Object.fromEntries(result.offices.map((office) => [office.id, office.coverage.status])),
    {innovation:'inside', prince:'edge', jinghu:'inside'});
  assert.deepEqual(result.criteria.limits_minutes, {walking:30, bicycling:20, metro:20});
});

test('multiple similarly named residences require a selection before routes run', async () => {
  const result = (await query({address:'阳光带海滨城', office_id:'innovation'})).structuredContent;
  assert.equal(result.status, 'needs_address_choice');
  const candidate = result.candidates.find((place) => place.name === placeName);
  assert.equal(candidate.id, 'B02F37V3C6');
  const chosen = await query({address:'阳光带海滨城', place_id:candidate.id});
  assert.equal(chosen.structuredContent.matched_place.name, placeName);
});

test('a qualified return route is enough for a positive result', async () => {
  let requested;
  const plan = {id:'return-walk', officeId:'innovation', direction:'to-home',
    mode:'walking', title:'全程步行', duration:1740, limit:1800, qualified:true,
    measuredAt, source:'amap', legs:[]};
  const result = await query({address:placeName, office_id:'innovation'}, {
    verify:async (request) => {
      requested = await request.json();
      return ndjson({type:'office-result', result:{officeId:'innovation', plans:[plan],
        errors:[], complete:true, checked:4, measuredAt}}, {type:'done'});
    },
  });
  assert.deepEqual(requested, {location:[113.947634, 22.525952], name:placeName,
    poiId:'B02F37V3C6', officeIds:['innovation']});
  const verified = result.structuredContent.offices[0].verification;
  assert.equal(verified.status, 'qualified');
  assert.equal(verified.routes[0].direction, 'to-home');
  assert.equal(verified.routes[0].duration_minutes, 29);
});

test('an over-limit plan with an interrupted query leaves verification unresolved', async () => {
  const overLimit = {id:'outbound-walk', officeId:'innovation', mode:'walking', title:'全程步行',
    duration:1860, limit:1800, qualified:false, measuredAt, source:'amap', legs:[]};
  const result = await query({address:placeName, office_id:'innovation'}, {
    verify:() => ndjson({type:'plan', plan:overLimit}, {type:'error', message:'核验中断'}),
  });
  const verified = result.structuredContent.offices[0].verification;
  assert.equal(verified.status, 'unconfirmed');
  assert.equal(verified.routes[0].duration_minutes, 31);
  assert.deepEqual(verified.errors, ['核验中断']);
});

test('a missing local address uses the existing map search and preserves an empty result', async () => {
  const address = '测试专用不存在的深圳地址';
  let queried;
  const result = await query({address}, {
    search:(request) => {
      queried = new URL(request.url).searchParams.get('q');
      return Response.json({places:[]});
    },
  });
  assert.equal(queried, address);
  assert.equal(result.structuredContent.status, 'address_not_found');
});

test('MCP rejects requests carrying a foreign browser origin', async () => {
  const response = await call('tools/list', {}, {origin:'https://different.example'});
  assert.equal(response.status, 403);
});

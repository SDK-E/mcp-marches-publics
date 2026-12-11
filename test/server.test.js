import { test } from "node:test";
import { request } from "node:http";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createServer, makeDeps } from "../dist/server.js";
import { loadConfig } from "../dist/config.js";
import { JsonClient } from "../dist/http.js";
import { odsql } from "../dist/ods.js";
import { readDetails } from "../dist/boamp.js";
import { normaliseSiret, awardWhere } from "../dist/decp.js";
import { listen } from "../dist/remote.js";

const donnees = JSON.stringify({
  FNSimple: {
    organisme: {
      nomOfficiel: "Collectivite Territoriale De Guyane",
      codeIdentificationNational: "20005267800014",
      urlProfilAcheteur: "https://buyer.example/profile",
    },
    initial: {
      communication: {
        urlDocConsul: "https://buyer.example/dce/1",
        nomContact: "jane.doe@example.org",
        telContact: "+33 100000000",
      },
      procedure: { criteresAttrib: "Valeur technique 60%\nPrix 40%", dateReceptionOffres: "2026-12-16T12:00:00" },
      natureMarche: { codeCPV: { objetPrincipal: { classPrincipale: "72212900" } } },
    },
  },
});

const notice = {
  idweb: "26-112605",
  objet: "Automatisation des processus financiers par intelligence artificielle",
  nomacheteur: "Collectivite Territoriale De Guyane",
  dateparution: "2026-11-19",
  datelimitereponse: "2026-12-16T12:00:00+00:00",
  datefindiffusion: "2026-12-16",
  code_departement: ["973"],
  type_marche: ["SERVICES"],
  nature_libelle: "Avis de marché",
  procedure_libelle: "Procédure Ouverte",
  famille_libelle: "Marchés entre 90 k€ et seuils européens",
  descripteur_libelle: ["Prestations de services", "Automatisation"],
  titulaire: null,
  etat: "INITIAL",
  url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-112605",
  annonce_lie: null,
  donnees,
};

const award = {
  id: "202629811S",
  objet: "Maintenance des équipements de chauffage",
  nature: "Marché",
  codecpv: "50000000-5",
  procedure: "Appel d'offres ouvert",
  acheteur_id: "18007003900680",
  titulaire_id_1: "31611320800201",
  titulaire_typeidentifiant_1: "SIRET",
  titulaire_id_2: "CDL",
  titulaire_typeidentifiant_2: "CDL",
  montant: 11991.59,
  dureemois: 61,
  datenotification: "2026-12-08",
  offresrecues: "4",
  formeprix: "Mixte",
  lieuexecution_code: "21",
  lieuexecution_typecode: "Code département",
  idaccordcadre: "CDL",
  techniques: "Sans objet",
  source: "AIFE_PLACE",
};

function mockFetch(calls) {
  return async (req) => {
    calls.push(req.url);
    const u = new URL(req.url);
    if (u.host.startsWith("boamp")) return Response.json({ total_count: 1, results: [notice] });
    if (u.searchParams.get("group_by")) {
      return Response.json({
        total_count: 2,
        results: [
          { key: "31611320800201", contracts: 3, amount: 120000.4, median: 40000.2 },
          { key: "CDL", contracts: 1, amount: 10, median: 10 },
        ],
      });
    }
    return Response.json({ total_count: 1, results: [award] });
  };
}

async function connect(calls) {
  const server = createServer(makeDeps({ ...loadConfig({}), maxPerSecond: 100 }, mockFetch(calls)));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const parse = (r) => JSON.parse(r.content[0].text);
const whereOf = (url) => new URL(url).searchParams.get("where");

test("odsql literals cannot break out of the query", () => {
  assert.equal(odsql.str('a" or 1=1 or "b'), '"a or 1=1 or b"');
  assert.equal(odsql.str("back\\slash"), '"backslash"');
  assert.equal(odsql.date("2026-01-01' or '1"), "date'2026-01-01'");
  assert.equal(odsql.prefix('72" or *'), '"72or*"');
});

test("normaliseSiret accepts SIREN and SIRET with spaces", () => {
  assert.equal(normaliseSiret("316 113 208"), "316113208");
  assert.equal(normaliseSiret("316 113 208 00201"), "31611320800201");
  assert.equal(normaliseSiret("123"), null);
});

test("lists the four tools, all read-only with a title", async () => {
  const client = await connect([]);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["award_stats", "get_tender", "search_awards", "search_tenders"]);
  for (const t of tools) {
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
    assert.equal(t.annotations?.openWorldHint, true, t.name);
    assert.equal(t.annotations?.title, t.title, t.name);
  }
});

test("search_tenders defaults to open calls for tenders", async () => {
  const calls = [];
  const client = await connect(calls);
  const r = await client.callTool({
    name: "search_tenders",
    arguments: { q: "intelligence artificielle", departement: "973", contract_type: "services" },
  });
  const where = whereOf(calls[0]);
  assert.match(where, /search\(objet, "intelligence artificielle"\)/);
  assert.match(where, /nature = "APPEL_OFFRE"/);
  assert.match(where, /datelimitereponse >= now\(\)/);
  assert.match(where, /code_departement = "973"/);
  assert.match(where, /type_marche = "SERVICES"/);
  assert.equal(new URL(calls[0]).searchParams.get("order_by"), "dateparution desc");
  const out = parse(r);
  assert.equal(out.total, 1);
  assert.equal(out.notices[0].id, "26-112605");
  assert.equal(out.notices[0].awarded_to, undefined);
});

test("search_tenders for awards does not require an open deadline", async () => {
  const calls = [];
  const client = await connect(calls);
  await client.callTool({ name: "search_tenders", arguments: { kind: "award", published_since: "2026-01-01" } });
  const where = whereOf(calls[0]);
  assert.match(where, /nature = "ATTRIBUTION"/);
  assert.doesNotMatch(where, /now\(\)/);
  assert.match(where, /dateparution >= date'2026-01-01'/);
});

test("get_tender extracts key fields and leaves out contact details", async () => {
  const calls = [];
  const client = await connect(calls);
  const r = await client.callTool({
    name: "get_tender",
    arguments: { id: "https://www.boamp.fr/pages/avis/?q=idweb:26-112605" },
  });
  assert.match(whereOf(calls[0]), /idweb = "26-112605"/);
  const out = parse(r);
  assert.equal(out.documents_url, "https://buyer.example/dce/1");
  assert.equal(out.buyer_siret, "20005267800014");
  assert.equal(out.main_cpv, "72212900");
  assert.match(out.award_criteria, /Prix 40%/);
  assert.doesNotMatch(out.details, /jane\.doe|\+33/);
  assert.match(out.details, /procedure\.dateReceptionOffres: 2026-12-16T12:00:00/);
});

test("get_tender rejects a malformed number", async () => {
  const client = await connect([]);
  const r = await client.callTool({ name: "get_tender", arguments: { id: 'x" or "1' } });
  assert.equal(r.isError, true);
});

test("readDetails reads the eForms layout and drops wrapper segments", () => {
  const eforms = JSON.stringify({
    EFORMS: {
      ContractNotice: {
        "cac:ProcurementProject": {
          "cac:MainCommodityClassification": {
            "cbc:ItemClassificationCode": { "@listName": "cpv", "#text": "71000000" },
          },
        },
        "cac:ProcurementProjectLot": {
          "cac:TenderingTerms": {
            "cac:CallForTendersDocumentReference": {
              "cac:Attachment": { "cac:ExternalReference": { "cbc:URI": "https://docs.example" } },
            },
          },
        },
        "cac:Contact": { "cbc:ElectronicMail": "someone@example.org" },
        "cbc:UBLVersionID": "2.3",
        "cac:Party": { "cac:PartyIdentification": { "cbc:ID": "ORG-0001" } },
        "cac:PartyLegalEntity": { "cbc:CompanyID": "BA5AB34D-FCB1-91C8" },
      },
    },
  });
  const { fields, text } = readDetails(eforms);
  assert.equal(fields.main_cpv, "71000000");
  assert.equal(fields.documents_url, "https://docs.example");
  assert.match(text, /MainCommodityClassification\.ItemClassificationCode: 71000000/);
  assert.doesNotMatch(text, /someone@example|UBLVersionID|ORG-0001/);
  assert.equal(fields.buyer_siret, undefined);
  assert.equal(readDetails(eforms, 20).text.length, 20);
});

test("search_awards filters by supplier SIREN on every contractor slot", async () => {
  const calls = [];
  const client = await connect(calls);
  const r = await client.callTool({
    name: "search_awards",
    arguments: { supplier: "316 113 208", cpv: "50", place: "21", since: "2026-01-01", min_amount: 1000 },
  });
  const where = whereOf(calls[0]);
  assert.match(where, /startswith\(titulaire_id_1, "316113208"\) or startswith\(titulaire_id_2/);
  assert.match(where, /codecpv like "50\*"/);
  assert.match(where, /lieuexecution_code like "21\*"/);
  assert.match(where, /montant >= 1000/);
  const out = parse(r).awards[0];
  assert.deepEqual(out.suppliers, [{ id: "31611320800201", id_type: "SIRET" }]);
  assert.equal(out.offers_received, 4);
  assert.equal(out.framework_agreement, undefined);
  assert.equal(out.techniques, undefined);
  assert.equal(out.place, "21 (Code département)");
});

test("search_awards uses an exact match for a SIRET and rejects bad ids", async () => {
  assert.deepEqual(awardWhere({ buyer: "18007003900680" }), ['acheteur_id = "18007003900680"']);
  const client = await connect([]);
  const r = await client.callTool({ name: "search_awards", arguments: { buyer: "Paris" } });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /SIREN/);
});

test("award_stats groups, ranks and drops blank keys", async () => {
  const calls = [];
  const client = await connect(calls);
  const r = await client.callTool({
    name: "award_stats",
    arguments: { group_by: "supplier", buyer: "180070039", order: "contracts" },
  });
  const u = new URL(calls[0]);
  assert.equal(u.searchParams.get("group_by"), "titulaire_id_1 as key");
  assert.equal(u.searchParams.get("order_by"), "contracts desc");
  assert.equal(
    u.searchParams.get("select"),
    "count(*) as contracts, sum(montant) as amount, median(montant) as median",
  );
  assert.deepEqual(parse(r).rows, [
    { supplier: "31611320800201", contracts: 3, total_amount_eur: 120000, median_amount_eur: 40000 },
  ]);
});

test("award_stats lists years newest first", async () => {
  const calls = [];
  const client = await connect(calls);
  await client.callTool({ name: "award_stats", arguments: { group_by: "year" } });
  const u = new URL(calls[0]);
  assert.equal(u.searchParams.get("group_by"), "year(datenotification) as key");
  assert.equal(u.searchParams.get("order_by"), "key desc");
});

test("JsonClient retries once on 429", async () => {
  let n = 0;
  const f = async () =>
    ++n === 1
      ? new Response("slow down", { status: 429, headers: { "retry-after": "0" } })
      : Response.json({ ok: true });
  const c = new JsonClient("https://x.test", { userAgent: "t", timeoutMs: 1000, maxPerSecond: 100 }, f);
  assert.deepEqual(await c.get("/a", {}), { ok: true });
  assert.equal(n, 2);
});

test("JsonClient surfaces API errors", async () => {
  const f = async () => new Response("bad", { status: 400 });
  const c = new JsonClient("https://x.test", { userAgent: "t", timeoutMs: 1000, maxPerSecond: 100 }, f);
  await assert.rejects(c.get("/a", {}), /answered 400/);
});

test("loadConfig reads overrides and rejects invalid values", () => {
  assert.equal(loadConfig({ MP_TIMEOUT_MS: "2000" }).timeoutMs, 2000);
  assert.equal(loadConfig({}).maxPerSecond, 5);
  assert.match(loadConfig({}).decpBaseUrl, /decp-2022-marches-valides$/);
  assert.throws(() => loadConfig({ MP_MAX_PER_SECOND: "50" }), /Invalid settings/);
  assert.throws(() => loadConfig({ MP_BOAMP_BASE_URL: "not a url" }), /Invalid settings/);
  assert.deepEqual(loadConfig({ MCP_ALLOWED_HOSTS: "mcp.example.com, localhost" }).allowedHosts, [
    "mcp.example.com",
    "localhost",
  ]);
});

test("serves the tools over Streamable HTTP", async (t) => {
  const deps = makeDeps(loadConfig({}), mockFetch([]));
  const http = await listen(deps, { httpHost: "127.0.0.1", httpPort: 0 });
  t.after(() => http.close());
  const base = `http://127.0.0.1:${http.address().port}`;

  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
  assert.equal((await client.listTools()).tools.length, 4);
  const result = await client.callTool({ name: "get_tender", arguments: { id: "26-112605" } });
  assert.equal(result.isError, undefined);
  await client.close();

  assert.equal((await fetch(`${base}/mcp`)).status, 405);
  assert.deepEqual(await (await fetch(`${base}/healthz`)).json(), { status: "ok" });
  const foreign = await new Promise((resolve, reject) => {
    request(`${base}/mcp`, { method: "POST", headers: { host: "evil.example" } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on("error", reject)
      .end();
  });
  assert.equal(foreign, 403);
});

test("answers health checks from any host when host names are restricted", async (t) => {
  const deps = makeDeps(loadConfig({}), mockFetch([]));
  const http = await listen(deps, { httpHost: "127.0.0.1", httpPort: 0, allowedHosts: ["mcp.example.com"] });
  t.after(() => http.close());
  const base = `http://127.0.0.1:${http.address().port}`;
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/mcp`, { method: "POST" })).status, 403);
});

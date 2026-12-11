import { odsql, clean, type OdsDataset } from "./ods.js";

/** Notice kinds, mapped to the BOAMP `nature` field. */
export const NOTICE_KINDS = {
  call: "APPEL_OFFRE",
  award: "ATTRIBUTION",
  correction: "RECTIFICATIF",
  prior_information: "PRE-INFORMATION",
  intention_to_award: "INTENTION_CONCLURE",
  modification: "MODIFICATION",
  cancellation: "ANNULATION",
} as const;
export type NoticeKind = keyof typeof NOTICE_KINDS;

/** Contract types, mapped to the BOAMP `type_marche` field. */
export const CONTRACT_TYPES = { services: "SERVICES", works: "TRAVAUX", supplies: "FOURNITURES" } as const;
export type ContractType = keyof typeof CONTRACT_TYPES;

interface RawNotice {
  idweb: string;
  objet?: string;
  nomacheteur?: string;
  dateparution?: string;
  datelimitereponse?: string | null;
  datefindiffusion?: string | null;
  code_departement?: string[] | null;
  type_marche?: string[] | null;
  nature_libelle?: string;
  procedure_libelle?: string | null;
  famille_libelle?: string;
  descripteur_libelle?: string[] | null;
  titulaire?: string[] | string | null;
  etat?: string;
  url_avis?: string;
  annonce_lie?: string[] | string | null;
  annonces_anterieures?: string[] | string | null;
  donnees?: string | null;
}

export interface Notice {
  id: string;
  title?: string;
  buyer?: string;
  kind?: string;
  published?: string;
  deadline?: string;
  departements?: string[];
  contract_type?: string[];
  procedure?: string;
  /** Publication family, which tells the value band (e.g. "Marchés entre 90 k€ et seuils européens"). */
  family?: string;
  keywords?: string[];
  awarded_to?: string[] | string;
  status?: string;
  url: string;
}

export interface SearchTendersArgs {
  q?: string;
  kind?: NoticeKind | "any";
  open_only?: boolean;
  departement?: string;
  contract_type?: ContractType;
  buyer?: string;
  keyword?: string;
  published_since?: string;
  limit?: number;
  offset?: number;
}

const SUMMARY_FIELDS =
  "idweb,objet,nomacheteur,dateparution,datelimitereponse,code_departement,type_marche,nature_libelle," +
  "procedure_libelle,famille_libelle,descripteur_libelle,titulaire,etat,url_avis";

/**
 * Fields pulled out of a notice's `donnees` JSON. BOAMP publishes three layouts (FNSimple,
 * MAPA and eForms for EU notices), so each field lists the key each layout uses, in order of
 * preference, and an optional pattern the value must match.
 */
export const DETAIL_FIELDS: Record<string, { keys: string[]; valid?: RegExp }> = {
  documents_url: { keys: ["urlDocConsul", "urlProfilAcheteur", "URI", "EndpointID"], valid: /^(https?:\/\/|www\.)/i },
  buyer_siret: { keys: ["codeIdentificationNational", "siret", "CompanyID"], valid: /^\d{14}$/ },
  main_cpv: { keys: ["classPrincipale", "ItemClassificationCode"], valid: /^\d{8}/ },
  award_criteria: { keys: ["criteresAttrib"] },
};

/** Keys that name or reach a person (contact names, emails, phones): never returned. */
const PERSONAL_KEY =
  /^(civilite|nom|pren|prenom|fonc|mel|tel|fax|nomContact|telContact|melContact|ElectronicMail|Telephone|Telefax)$/i;
const PERSONAL_PATH = /(correspondant|cac:Contact|coord)/i;
/** Namespace prefixes and wrapper segments of the eForms (UBL) layout that add no meaning. */
const NOISE_SEGMENT = /^(ext:UBLExtensions|ext:UBLExtension|ext:ExtensionContent|efext:EformsExtension|#text|\d+)$/;
const stripNs = (k: string) => k.replace(/^[a-z]+:/, "");
/** eForms bookkeeping that means nothing to a reader: schema versions and internal cross-references. */
const NOISE_LABEL = /^(UBLVersionID|CustomizationID|VersionID|IssueTime|NoticeLanguageCode|SubTypeCode)$/;
const NOISE_VALUE = /^(ORG|TPO|TEN|RES|CON|LOT|TPA|GLO|PAR|UBO)-\d{4}$/;

/**
 * Flattens a notice's `donnees` JSON into short "label: value" lines (personal contact
 * details removed, duplicates dropped), capped at `maxChars`, plus the DETAIL_FIELDS values.
 */
export function readDetails(donnees: string | null | undefined, maxChars = 8000) {
  if (!donnees) return { fields: {}, text: undefined };
  let root: unknown;
  try {
    root = JSON.parse(donnees);
  } catch {
    return { fields: {}, text: donnees.slice(0, maxChars) };
  }
  /** hits[field][i] = first value found under the field's i-th candidate key. */
  const hits: Record<string, string[]> = {};
  const lines: string[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown, path: string[]) => {
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (k.startsWith("@")) continue;
        walk(v, [...path, k]);
      }
      return;
    }
    const value = node === null || node === undefined ? "" : String(node).trim();
    if (!value) return;
    const keys = path.filter((s) => !NOISE_SEGMENT.test(s));
    const last = keys.at(-1) ?? "";
    if (PERSONAL_KEY.test(stripNs(last)) || path.some((s) => PERSONAL_PATH.test(s))) return;
    if (NOISE_LABEL.test(stripNs(last)) || NOISE_VALUE.test(value)) return;
    for (const [field, { keys: candidates, valid }] of Object.entries(DETAIL_FIELDS)) {
      const i = candidates.indexOf(stripNs(last));
      if (i >= 0 && (!valid || valid.test(value))) (hits[field] ??= [])[i] ??= value;
    }
    const label = keys.slice(-2).map(stripNs).join(".");
    const line = `${label}: ${value.replace(/\s+/g, " ")}`;
    if (seen.has(line)) return;
    seen.add(line);
    lines.push(line);
  };
  walk(root, []);
  const fields: Record<string, string> = {};
  for (const [field, found] of Object.entries(hits)) {
    const best = found.find(Boolean);
    if (best) fields[field] = best;
  }
  let text = lines.join("\n");
  if (text.length > maxChars) text = text.slice(0, maxChars - 3) + "...";
  return { fields, text };
}

export class BoampApi {
  constructor(
    private ds: OdsDataset,
    private noticeUrl: string,
  ) {}

  private toNotice(r: RawNotice): Notice {
    return clean({
      id: r.idweb,
      title: r.objet,
      buyer: r.nomacheteur,
      kind: r.nature_libelle,
      published: r.dateparution,
      deadline: r.datelimitereponse ?? undefined,
      departements: r.code_departement ?? undefined,
      contract_type: r.type_marche ?? undefined,
      procedure: r.procedure_libelle ?? undefined,
      family: r.famille_libelle,
      keywords: r.descripteur_libelle ?? undefined,
      awarded_to: r.titulaire ?? undefined,
      status: r.etat,
      url: r.url_avis || this.noticeUrl + encodeURIComponent(r.idweb),
    }) as Notice;
  }

  async search(a: SearchTendersArgs) {
    const kind = a.kind ?? "call";
    const where: string[] = [];
    if (a.q) where.push(`search(objet, ${odsql.str(a.q)})`);
    if (kind !== "any") where.push(`nature = ${odsql.str(NOTICE_KINDS[kind])}`);
    if (a.open_only ?? kind === "call") where.push("datelimitereponse >= now()");
    if (a.departement) where.push(`code_departement = ${odsql.str(a.departement)}`);
    if (a.contract_type) where.push(`type_marche = ${odsql.str(CONTRACT_TYPES[a.contract_type])}`);
    if (a.buyer) where.push(`search(nomacheteur, ${odsql.str(a.buyer)})`);
    if (a.keyword) where.push(`search(descripteur_libelle, ${odsql.str(a.keyword)})`);
    if (a.published_since) where.push(`dateparution >= ${odsql.date(a.published_since)}`);
    const raw = await this.ds.records<RawNotice>({
      where,
      select: SUMMARY_FIELDS,
      orderBy: "dateparution desc",
      limit: Math.min(a.limit ?? 10, 50),
      offset: a.offset,
    });
    return { total: raw.total_count, notices: raw.results.map((r) => this.toNotice(r)) };
  }

  async get(id: string) {
    const idweb = id.trim().replace(/^.*idweb:/i, "");
    if (!/^[\w-]{3,30}$/.test(idweb)) throw new Error("Give a BOAMP notice number, e.g. 26-112605");
    const raw = await this.ds.records<RawNotice>({ where: [`idweb = ${odsql.str(idweb)}`], limit: 1 });
    const r = raw.results[0];
    if (!r) return null;
    const { fields, text } = readDetails(r.donnees);
    return clean({
      ...this.toNotice(r),
      ...fields,
      linked_notices: r.annonce_lie ?? undefined,
      earlier_notices: r.annonces_anterieures ?? undefined,
      end_of_listing: r.datefindiffusion ?? undefined,
      details: text,
    });
  }
}

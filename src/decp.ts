import { odsql, clean, type OdsDataset } from "./ods.js";

/** Accepts a SIREN (9 digits) or SIRET (14 digits), spaces ignored. */
export function normaliseSiret(v: string): string | null {
  const d = v.replace(/[\s.]/g, "");
  return /^\d{9}$|^\d{14}$/.test(d) ? d : null;
}

interface RawAward {
  id: string;
  objet?: string;
  nature?: string;
  codecpv?: string;
  procedure?: string;
  acheteur_id?: string;
  titulaire_id_1?: string;
  titulaire_typeidentifiant_1?: string;
  titulaire_id_2?: string;
  titulaire_typeidentifiant_2?: string;
  titulaire_id_3?: string;
  titulaire_typeidentifiant_3?: string;
  montant?: number;
  dureemois?: number;
  datenotification?: string;
  offresrecues?: string;
  formeprix?: string;
  lieuexecution_code?: string;
  lieuexecution_typecode?: string;
  idaccordcadre?: string;
  techniques?: string;
  source?: string;
}

export interface AwardFilters {
  supplier?: string;
  buyer?: string;
  q?: string;
  cpv?: string;
  place?: string;
  since?: string;
  until?: string;
  min_amount?: number;
}

/** What award_stats can group by, mapped to the DECP field (or expression). */
export const GROUP_BY = {
  supplier: "titulaire_id_1",
  buyer: "acheteur_id",
  cpv: "codecpv",
  procedure: "procedure",
  year: "year(datenotification)",
} as const;
export type GroupBy = keyof typeof GROUP_BY;

const SUPPLIER_FIELDS = ["titulaire_id_1", "titulaire_id_2", "titulaire_id_3"] as const;

function siretFilter(field: string, value: string, label: string) {
  const id = normaliseSiret(value);
  if (!id) throw new Error(`Give the ${label} as a 9-digit SIREN or a 14-digit SIRET`);
  return id.length === 14 ? `${field} = ${odsql.str(id)}` : `startswith(${field}, ${odsql.str(id)})`;
}

export function awardWhere(f: AwardFilters): string[] {
  const where: string[] = [];
  if (f.supplier) where.push(SUPPLIER_FIELDS.map((s) => siretFilter(s, f.supplier!, "supplier")).join(" or "));
  if (f.buyer) where.push(siretFilter("acheteur_id", f.buyer, "buyer"));
  if (f.q) where.push(`search(objet, ${odsql.str(f.q)})`);
  if (f.cpv) where.push(`codecpv like ${odsql.prefix(f.cpv)}`);
  if (f.place) where.push(`lieuexecution_code like ${odsql.prefix(f.place)}`);
  if (f.since) where.push(`datenotification >= ${odsql.date(f.since)}`);
  if (f.until) where.push(`datenotification <= ${odsql.date(f.until)}`);
  if (f.min_amount !== undefined) where.push(`montant >= ${Number(f.min_amount)}`);
  return where;
}

export class DecpApi {
  constructor(private ds: OdsDataset) {}

  async search(f: AwardFilters & { limit?: number; offset?: number }) {
    const raw = await this.ds.records<RawAward>({
      where: awardWhere(f),
      orderBy: "datenotification desc",
      limit: Math.min(f.limit ?? 10, 50),
      offset: f.offset,
    });
    return {
      total: raw.total_count,
      awards: raw.results.map((r) =>
        clean({
          id: r.id,
          title: r.objet,
          buyer_siret: r.acheteur_id,
          suppliers: [1, 2, 3]
            .map((i) => ({
              id: r[`titulaire_id_${i}` as keyof RawAward] as string | undefined,
              id_type: r[`titulaire_typeidentifiant_${i}` as keyof RawAward] as string | undefined,
            }))
            .filter((s) => s.id && s.id !== "CDL")
            .map((s) => clean(s)),
          notified: r.datenotification,
          amount_eur: r.montant,
          duration_months: r.dureemois,
          cpv: r.codecpv,
          procedure: r.procedure,
          offers_received: r.offresrecues === undefined ? undefined : Number(r.offresrecues),
          price_form: r.formeprix,
          place: r.lieuexecution_code ? `${r.lieuexecution_code} (${r.lieuexecution_typecode ?? "code"})` : undefined,
          framework_agreement: r.idaccordcadre,
          techniques: r.techniques === "Sans objet" ? undefined : r.techniques,
          nature: r.nature,
          source: r.source,
        }),
      ),
    };
  }

  async stats(f: AwardFilters & { group_by: GroupBy; order?: "amount" | "contracts"; limit?: number }) {
    const expr = GROUP_BY[f.group_by];
    const raw = await this.ds.records<{
      key: string | number | null;
      contracts: number;
      amount: number | null;
      median: number | null;
    }>({
      where: awardWhere(f),
      select: "count(*) as contracts, sum(montant) as amount, median(montant) as median",
      groupBy: `${expr} as key`,
      orderBy: f.group_by === "year" ? "key desc" : `${f.order === "contracts" ? "contracts" : "amount"} desc`,
      limit: Math.min(f.limit ?? 10, 100),
    });
    return {
      group_by: f.group_by,
      rows: raw.results
        .filter((r) => r.key !== null && r.key !== "CDL")
        .map((r) => ({
          [f.group_by]: r.key,
          contracts: r.contracts,
          total_amount_eur: Math.round(r.amount ?? 0),
          median_amount_eur: Math.round(r.median ?? 0),
        })),
    };
  }
}

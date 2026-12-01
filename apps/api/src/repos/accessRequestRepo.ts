import type { DbExecutor } from "../db/types.js";

export type AccessRequestKind = "institute_email_issue" | "access_request";

export interface NewAccessRequest {
  kind: AccessRequestKind;
  email: string;
  fullName: string;
  instituteEmail: string | null;
  institute: string | null;
  graduationYear: number | null;
  linkedinUrl: string | null;
  note: string | null;
}

export class AccessRequestRepo {
  constructor(private readonly db: DbExecutor) {}

  async create(input: NewAccessRequest): Promise<{ id: string; createdAt: Date }> {
    const result = await this.db.query<{ id: string; created_at: Date }>(
      `
      INSERT INTO access_requests
        (kind, email, full_name, institute_email, institute, graduation_year, linkedin_url, note)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING id, created_at
      `,
      [
        input.kind,
        input.email,
        input.fullName,
        input.instituteEmail,
        input.institute,
        input.graduationYear,
        input.linkedinUrl,
        input.note
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("access request insert returned no row");
    return { id: row.id, createdAt: row.created_at };
  }
}

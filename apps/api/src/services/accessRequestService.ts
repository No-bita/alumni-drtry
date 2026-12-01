import type { DbExecutor } from "../db/types.js";
import { AccessRequestRepo, type NewAccessRequest } from "../repos/accessRequestRepo.js";

/** Stores a request from someone who cannot sign in. Storage only: no emails, no approvals. */
export class AccessRequestService {
  private readonly repo: AccessRequestRepo;

  constructor(db: DbExecutor) {
    this.repo = new AccessRequestRepo(db);
  }

  submit(input: NewAccessRequest): Promise<{ id: string; createdAt: Date }> {
    return this.repo.create(input);
  }
}

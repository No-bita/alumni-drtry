import type { Pool } from "pg";
import { AppError } from "../lib/errors.js";
import { LinkRepo, type ProfileLinkView } from "../repos/linkRepo.js";
import { PROFILE_LINK_URL_MAX, isWebUrl } from "../lib/webUrl.js";

export interface UpsertLinkInput {
  platform: string;
  url: string;
  label?: string | null;
}

function normalizeLinkText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Profile links must be ordinary web links (the database refuses anything else too, migration 072). */
function requireWebUrl(url: string): string {
  if (!isWebUrl(url, PROFILE_LINK_URL_MAX)) {
    throw new AppError(400, "LINK_NOT_WEB", "Use a web link that starts with http:// or https://.");
  }
  return url;
}

function isPgUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

export class LinkService {
  private readonly linkRepo: LinkRepo;

  constructor(private readonly pool: Pool) {
    this.linkRepo = new LinkRepo(pool);
  }

  async listMyLinks(personId: string): Promise<ProfileLinkView[]> {
    return this.linkRepo.listByPerson(personId);
  }

  /**
   * Creates a profile link. A retried onboarding save re-posts a link that already succeeded;
   * that retry returns the existing link with created=false instead of a 409 the member reads as
   * an unexplained failure. Changing an existing link still goes through updateMyLink.
   */
  async createMyLink(personId: string, input: UpsertLinkInput): Promise<{ link: ProfileLinkView; created: boolean }> {
    const platform = input.platform.trim();
    const url = requireWebUrl(input.url.trim());
    const label = normalizeLinkText(input.label);

    try {
      const link = await this.linkRepo.create({
        personId,
        platform,
        url,
        label
      });
      return { link, created: true };
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        const existing = await this.linkRepo.findByPersonPlatformUrl(personId, platform, url);
        if (existing) {
          return { link: existing, created: false };
        }
        throw new AppError(409, "LINK_DUPLICATE", "This link already exists on your profile.");
      }
      throw error;
    }
  }

  async updateMyLink(
    personId: string,
    linkId: string,
    patch: Partial<UpsertLinkInput>
  ): Promise<ProfileLinkView> {
    const current = await this.linkRepo.findByIdAndPerson(linkId, personId);
    if (!current) {
      throw new AppError(404, "LINK_NOT_FOUND", "Link not found.");
    }

    const platform = patch.platform !== undefined ? patch.platform.trim() : current.platform;
    const url = patch.url !== undefined ? requireWebUrl(patch.url.trim()) : current.url;
    const label = patch.label !== undefined ? normalizeLinkText(patch.label) : current.label;

    try {
      return await this.linkRepo.update({
        linkId,
        personId,
        platform,
        url,
        label
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new AppError(409, "LINK_DUPLICATE", "This link already exists on your profile.");
      }
      throw error;
    }
  }

  async deleteMyLink(personId: string, linkId: string): Promise<void> {
    const deleted = await this.linkRepo.deleteByIdAndPerson(linkId, personId);
    if (!deleted) {
      throw new AppError(404, "LINK_NOT_FOUND", "Link not found.");
    }
  }
}


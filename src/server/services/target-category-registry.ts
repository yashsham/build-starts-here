/**
 * TargetCategoryRegistry — Prompt 10.
 *
 * Registry of versioned target professional categories for semantic
 * comparison. Each category has a description used to generate a
 * target embedding vector, and keywords for reference.
 *
 * Categories match EDXSO's school-ecosystem target categories:
 *  - Education consultants/advisors
 *  - Former principals
 *  - School directors, owners, trustees
 *  - Education entrepreneurs
 *  - School-network professionals
 *  - Multi-school professionals
 *  - People connected to school decision-makers
 */

import type { TargetCategory, SchoolEcosystemIndicator } from "../domain/value-objects/semantic";

const TARGET_CATEGORY_VERSION = "v1";

/**
 * Target category descriptions used for generating target embeddings.
 * These are versioned descriptions - changing them invalidates cached
 * target embeddings.
 */
const CATEGORY_DESCRIPTIONS: Record<string, string> = {
  education_consultant:
    "Education consultant or advisor who works with schools, providing consulting, advisory services, curriculum development, or educational strategy to school districts, multi-academy trusts, or individual schools.",
  former_principal:
    "Former school principal, headteacher, or executive headteacher who previously led a school or academy and now works in education consulting, advisory, or governance.",
  school_director:
    "School director or director of studies who oversees academic programs, curriculum, or operations at a school, academy trust, or educational institution.",
  school_owner:
    "School owner or founder who established and owns an educational institution, independent school, academy, or education business.",
  trustee:
    "School trustee or board member who serves on the governing board of a school, academy trust, or multi-academy trust with governance and oversight responsibilities.",
  education_entrepreneur:
    "Education entrepreneur or founder who created an EdTech company, education startup, or education-focused business serving schools and educators.",
  school_network_professional:
    "School-network professional who works across multiple schools, academy trusts, or school groups in operations, IT, digital transformation, or network management.",
  multi_school_experience:
    "Professional with experience working across multiple schools, academy trusts, or school districts in any capacity including operations, leadership, or consulting.",
  school_decision_maker_relationships:
    "Professional with direct relationships with school decision-makers including headteachers, principals, school boards, trust executives, or school procurement decision-makers.",
};

/**
 * Keywords for reference (not used for classification).
 */
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  education_consultant: ["consultant", "advisor", "consultancy", "advisory"],
  former_principal: ["principal", "headteacher", "head teacher", "executive head"],
  school_director: ["director", "director of studies", "academic director"],
  school_owner: ["owner", "founder", "proprietor"],
  trustee: ["trustee", "board member", "governor"],
  education_entrepreneur: ["entrepreneur", "founder", "edtech", "startup"],
  school_network_professional: ["academy trust", "school network", "multi-academy", "school group"],
  multi_school_experience: ["multiple schools", "several schools", "group of schools"],
  school_decision_maker_relationships: [
    "headteacher",
    "principal",
    "school board",
    "procurement",
    "trust executive",
  ],
};

/**
 * Registry of target professional categories.
 */
export class TargetCategoryRegistry {
  private readonly version: string;
  private readonly categories: Map<string, TargetCategory>;

  constructor(version: string = TARGET_CATEGORY_VERSION) {
    this.version = version;
    this.categories = new Map();

    for (const [id, description] of Object.entries(CATEGORY_DESCRIPTIONS)) {
      this.categories.set(id, {
        id: id as SchoolEcosystemIndicator | "custom",
        label: this.formatLabel(id),
        description,
        semanticDocument: description,
        keywords: CATEGORY_KEYWORDS[id] ?? [],
      });
    }
  }

  /**
   * Gets all registered target categories.
   */
  getAllCategories(): TargetCategory[] {
    return Array.from(this.categories.values());
  }

  /**
   * Gets a single target category by ID.
   */
  getCategory(id: string): TargetCategory | null {
    return this.categories.get(id) ?? null;
  }

  /**
   * Gets the current registry version.
   */
  getVersion(): string {
    return this.version;
  }

  /**
   * Formats a category ID into a human-readable label.
   */
  private formatLabel(id: string): string {
    const labels: Record<string, string> = {
      education_consultant: "Education Consultant / Advisor",
      former_principal: "Former Principal / Headteacher",
      school_director: "School Director",
      school_owner: "School Owner / Founder",
      trustee: "School Trustee / Board Member",
      education_entrepreneur: "Education Entrepreneur",
      school_network_professional: "School-Network Professional",
      multi_school_experience: "Multi-School Professional",
      school_decision_maker_relationships: "School Decision-Maker Relationships",
    };
    return labels[id] ?? id;
  }
}

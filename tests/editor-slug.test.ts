import { describe, expect, it } from "vitest";
import { slugSchema } from "../packages/cms-core/src/index";
import { slugFromTitle } from "../src/editor-slug";

describe("slugFromTitle", () => {
  it("normalizes titles into valid slugs", () => {
    expect(slugFromTitle("  Café & Crochet -- 2026! ")).toBe("cafe-crochet-2026");
    const longSlug = slugFromTitle(`${"a".repeat(79)} something`);
    expect(longSlug).toBe("a".repeat(79));
    expect(slugSchema.safeParse(longSlug).success).toBe(true);
  });

  it("leaves titles without supported characters empty for the editor to override", () => {
    expect(slugFromTitle("🎉 !!!")).toBe("");
  });
});

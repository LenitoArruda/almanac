import { describe, expect, it } from "vitest";
import { needsReply } from "./format";

describe("needsReply", () => {
  it("is true when the last paragraph has a question", () => {
    expect(needsReply("O que você decidiu?")).toBe(true);
    expect(needsReply("Intro.\n\n1. A\n2. B\n\nQual prefere?  ")).toBe(true);
    expect(needsReply("Pronto. **Quer continuar?**")).toBe(true);
    // Question in the middle of the closing paragraph.
    expect(
      needsReply(
        "Que tal macarrão ao pesto? É uma opção rápida e nutritiva. Pode adicionar salada.",
      ),
    ).toBe(true);
  });

  it("is false for statements and for question marks only in code or earlier paragraphs", () => {
    expect(needsReply("Você decidiu seguir a carreira.")).toBe(false);
    expect(needsReply("Why?\n\nBecause it works.")).toBe(false);
    expect(needsReply("Run:\n\n```sql\nSELECT ? FROM t;\n```")).toBe(false);
    expect(needsReply("")).toBe(false);
  });
});

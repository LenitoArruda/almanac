import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";

const SAMPLE = `# Title

Some **bold** text and \`inline\` code.

- one
- two

| a | b |
| - | - |
| 1 | 2 |

\`\`\`sql
SELECT id FROM users WHERE active = true;
\`\`\`
`;

describe("Markdown", () => {
  it("formats headings, emphasis, lists, tables and inline code", () => {
    const { container } = render(<Markdown>{SAMPLE}</Markdown>);
    expect(screen.getByRole("heading", { name: "Title" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("inline").tagName).toBe("CODE");
    expect(container.querySelector("pre")).toBeInTheDocument();
  });

  it("syntax-highlights fenced code blocks", () => {
    const { container } = render(<Markdown>{SAMPLE}</Markdown>);
    const code = container.querySelector("pre code");
    expect(code).toHaveClass("hljs", "language-sql");
    expect(
      code?.querySelector(".hljs-keyword")?.textContent?.toUpperCase(),
    ).toBe("SELECT");
    expect(code?.textContent).toBe(
      "SELECT id FROM users WHERE active = true;\n",
    );
  });

  it("does not render raw HTML or javascript: links, and opens links safely", () => {
    const { container } = render(
      <Markdown>
        {
          "<script>alert(1)</script>\n\n[ok](https://example.com) [bad](javascript:alert(1))"
        }
      </Markdown>,
    );
    expect(container.querySelector("script")).toBeNull();
    const ok = screen.getByRole("link", { name: "ok" });
    expect(ok).toHaveAttribute("target", "_blank");
    expect(ok).toHaveAttribute("rel", "noopener noreferrer");
    const bad = screen.queryByRole("link", { name: "bad" });
    expect(bad?.getAttribute("href") ?? "").not.toContain("javascript:");
  });
});

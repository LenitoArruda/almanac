import type { ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/**
 * Renders model output as Markdown with syntax-highlighted code blocks.
 * Raw HTML in the content is never rendered (react-markdown escapes it), and
 * links open in a new tab without leaking the opener.
 */
const components: Components = {
  h1: (props) => (
    <h3 className="mt-4 mb-2 text-xl font-bold first:mt-0" {...props} />
  ),
  h2: (props) => (
    <h4
      className="mt-4 mb-2 font-display text-lg font-bold first:mt-0"
      {...props}
    />
  ),
  h3: (props) => (
    <h5
      className="mt-3 mb-1 font-sans text-base font-bold first:mt-0"
      {...props}
    />
  ),
  h4: (props) => (
    <h6
      className="mt-3 mb-1 font-sans text-sm font-bold first:mt-0"
      {...props}
    />
  ),
  // pre-line keeps single line breaks of plain prompts without extra gaps.
  p: (props) => (
    <p className="my-2 whitespace-pre-line first:mt-0 last:mb-0" {...props} />
  ),
  ul: (props) => <ul className="my-2 list-disc space-y-1 pl-6" {...props} />,
  ol: (props) => <ol className="my-2 list-decimal space-y-1 pl-6" {...props} />,
  blockquote: (props) => (
    <blockquote
      className="my-3 border-l-2 border-line pl-4 text-muted"
      {...props}
    />
  ),
  hr: () => <hr className="my-4 border-line" />,
  a: ({ href, ...props }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-accent underline underline-offset-2"
      {...props}
    />
  ),
  table: (props) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm" {...props} />
    </div>
  ),
  th: (props) => (
    <th className="border-b border-line px-2 py-1.5 font-semibold" {...props} />
  ),
  td: (props) => <td className="border-b border-line px-2 py-1.5" {...props} />,
  pre: ({ className, ...props }) => (
    <pre
      tabIndex={0}
      className={cn(
        "my-3 overflow-x-auto rounded-md border border-line bg-paper p-3 font-mono text-[0.8125rem] leading-relaxed",
        className,
      )}
      {...props}
    />
  ),
  code: ({ className, ...props }) => {
    const isBlock = /language-|hljs/.test(className ?? "");
    return (
      <code
        className={cn(
          "font-mono",
          !isBlock &&
            "rounded-sm border border-line bg-paper px-1 py-0.5 text-[0.85em]",
          className,
        )}
        {...props}
      />
    );
  },
};

export function Markdown({
  children,
  className,
}: { children: string } & Pick<ComponentProps<"div">, "className">) {
  return (
    <div className={cn("min-w-0 break-words", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: true }]]}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

import { DocumentList } from "@/components/rag/document-list";
import { FileIngestForm } from "@/components/rag/file-ingest-form";
import { TextIngestForm } from "@/components/rag/text-ingest-form";

export function RagPage() {
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-4xl">RAG</h1>
        <p className="mt-1 text-muted">
          Add your own content to the local knowledge base.
        </p>
      </header>

      <section
        aria-label="Important notes"
        className="space-y-1 border-y border-line py-4 text-sm"
      >
        <p>
          <strong>Temporary storage.</strong> The local vector database keeps
          documents in memory: they are lost if it is stopped or restarted.
        </p>
        <p className="text-muted">
          Do not include passwords, keys or other secrets. Text is sent to the
          embeddings provider to be indexed. Agents do not search this content
          yet.
        </p>
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <TextIngestForm />
        <FileIngestForm />
      </div>

      <section aria-labelledby="rag-documents" className="space-y-4">
        <h2 id="rag-documents" className="text-2xl">
          Documents
        </h2>
        <DocumentList />
      </section>
    </div>
  );
}

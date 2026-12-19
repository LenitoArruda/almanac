import { ApiKeyList } from "@/components/api-keys/api-key-list";
import { CreateApiKeyForm } from "@/components/api-keys/create-api-key-form";

export function ApiKeysPage() {
  return (
    <div className="space-y-10">
      <header>
        <h1 className="text-4xl">API keys</h1>
        <p className="mt-1 text-muted">
          Let an MCP client or a script use your account, without your password.
        </p>
      </header>

      <section
        aria-label="Important notes"
        className="space-y-1 border-y border-line py-4 text-sm"
      >
        <p>
          <strong>A key acts as you.</strong> It reaches the same agents and
          data as your account, so keep it secret and revoke it if it leaks.
        </p>
        <p className="text-muted">
          Send it as <code>Authorization: Bearer &lt;key&gt;</code>. The MCP
          endpoint (<code>/mcp</code>) only accepts a key. Keys cannot create or
          revoke other keys.
        </p>
      </section>

      <CreateApiKeyForm />

      <section aria-labelledby="api-keys-list" className="space-y-4">
        <h2 id="api-keys-list" className="text-2xl">
          Your keys
        </h2>
        <ApiKeyList />
      </section>
    </div>
  );
}

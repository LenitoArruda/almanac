export type McpConfig = {
  /** Account the MCP server acts for (spec 024). Unset = MCP disabled. */
  accountEmail: string | null;
};

export const MCP_CONFIG = Symbol('MCP_CONFIG');

export function readMcpConfig(env: NodeJS.ProcessEnv = process.env): McpConfig {
  const email = env.MCP_ACCOUNT_EMAIL?.trim().toLowerCase();
  return { accountEmail: email ? email : null };
}

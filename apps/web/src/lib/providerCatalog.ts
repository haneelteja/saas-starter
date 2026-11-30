// Mirrors packages/providers' provider ids and credential shapes: duplicated (not imported) so server-only code never
// reaches the browser bundle.

export interface CredentialField {
  key: string;
  label: string;
  placeholder?: string;
  type?: "text" | "password" | "email";
}

export interface ProviderInfo {
  id: string;
  label: string;
  /** Today only "ai". Add your own kinds as you add integrations. */
  kind: "ai";
  auth: "apikey";
  fields: CredentialField[];
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    kind: "ai",
    auth: "apikey",
    fields: [
      { key: "apiKey", label: "API key", type: "password" },
      { key: "model", label: "Model (optional)", placeholder: "claude-sonnet-5-5" },
      { key: "accountEmail", label: "Account email (optional)", placeholder: "The email you sign in to this provider with", type: "email" },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "ai",
    auth: "apikey",
    fields: [
      { key: "apiKey", label: "API key", type: "password" },
      { key: "model", label: "Model (optional)", placeholder: "gpt-4o" },
      { key: "accountEmail", label: "Account email (optional)", placeholder: "The email you sign in to this provider with", type: "email" },
    ],
  },
  {
    id: "gemini",
    label: "Google Gemini",
    kind: "ai",
    auth: "apikey",
    fields: [
      { key: "apiKey", label: "API key", type: "password" },
      { key: "model", label: "Model (optional)", placeholder: "gemini-2.0-flash" },
      { key: "accountEmail", label: "Account email (optional)", placeholder: "The email you sign in to this provider with", type: "email" },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "ai",
    auth: "apikey",
    fields: [
      { key: "apiKey", label: "API key", type: "password" },
      { key: "model", label: "Model (optional, provider-prefixed)", placeholder: "openai/gpt-4o-mini" },
      { key: "accountEmail", label: "Account email (optional)", placeholder: "The email you sign in to this provider with", type: "email" },
    ],
  },
];

export function providerInfo(id: string): ProviderInfo | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

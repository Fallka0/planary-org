// Bindings, vars and secrets. Every secret is optional: without it, its integration switches off.

export interface Env {
  DB: D1Database;
  /** Support attachments and organisation logos. */
  FILES: R2Bucket;
  /** planary-auth: /api/auth/me (tokens) and /api/internal/stats (account totals). */
  AUTH: Fetcher;
  /** planary-stats: /api/internal/visitors (unique visitors per app). Optional. */
  STATS?: Fetcher;
  /** planary-wishlist: /api/internal/* (the Console's totals, an organisation's wishlists). Optional. */
  WISHLIST?: Fetcher;
  /** Public address of Wishlist, for links in the portal. Default https://wishlist.planary.ch */
  WISHLIST_URL?: string;
  /** planary-vault-api: /internal/usage (the Console's storage per person), with INTERNAL_KEY_VAULT. Optional. */
  VAULT?: Fetcher;
  /** bwd Portal (bwd-portal Worker): /api/internal/* (roles, teacher assignments, classes), with INTERNAL_KEY_BWDPORTAL. Optional. */
  BWDPORTAL?: Fetcher;
  /** Apex (apex-sync Worker): /internal/* (Pro keys, riders, devices, config), with INTERNAL_KEY_APEX. Optional. */
  APEX?: Fetcher;
  /** Tintit (tintit-api Worker): /internal/stats, with INTERNAL_KEY_TINTIT. Optional. */
  TINTIT?: Fetcher;
  /** planary-tournament-api, not built yet. Nothing depends on it. */
  TOURNAMENT?: Fetcher;

  CONSOLE_ORIGINS: string;
  PORTAL_ORIGINS: string;
  OWNER_EMAIL: string;
  PORTAL_URL: string;
  CONSOLE_URL: string;
  MAIL_FROM: string;
  STAFF_INBOX: string;
  /** Base URL of the Wishlist API; empty until it has /internal/totals. */
  WISHLIST_API?: string;
  /** Base URL of the Vault API, for local runs without the VAULT binding. */
  VAULT_API?: string;
  /** Base URL of the bwd Portal, for local runs without the BWDPORTAL binding (e.g. http://localhost:3000). */
  BWDPORTAL_API?: string;
  /** Base URL of apex-sync, for local runs without the APEX binding (e.g. http://localhost:8790). */
  APEX_API?: string;
  /** Base URL of tintit-api, for local runs without the TINTIT binding. */
  TINTIT_API?: string;
  /** JSON array overriding the health-checked services (see src/services.ts). */
  SERVICES_JSON?: string;

  // Secrets
  INTERNAL_KEY?: string;
  /** Vault's own key, both ways: Vault calls /internal (entitlements) with it, and the Console reads Vault's /internal/usage with it. */
  INTERNAL_KEY_VAULT?: string;
  /** The bwd Portal's INTERNAL_KEY (same value as its secret). */
  INTERNAL_KEY_BWDPORTAL?: string;
  /** Shared with apex-sync (its INTERNAL_KEY). */
  INTERNAL_KEY_APEX?: string;
  INTERNAL_KEY_TINTIT?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Stripe price of Plus (CHF 149, yearly). */
  STRIPE_PRICE_PLUS?: string;
  /** Stripe price of the Turnier-Pass (CHF 29, one-off). */
  STRIPE_PRICE_PASS?: string;
  /** Stripe prices of Vault Plus (CHF 4 a month, 40 a year) and Vault Pro (CHF 10 a month, 100 a year). */
  STRIPE_PRICE_VAULT_PLUS_MONTH?: string;
  STRIPE_PRICE_VAULT_PLUS_YEAR?: string;
  STRIPE_PRICE_VAULT_PRO_MONTH?: string;
  STRIPE_PRICE_VAULT_PRO_YEAR?: string;
  RESEND_API_KEY?: string;
  GITHUB_TOKEN?: string;
}

export interface StaffCtx {
  id: string;
  name: string;
  email: string;
  role: import('./contract').StaffRole;
}

export interface PersonCtx {
  id: string;
  name: string;
  email: string;
}

export type Vars = {
  requestId: string;
  staff: StaffCtx;
  person: PersonCtx;
};

export type AppEnv = { Bindings: Env; Variables: Vars };

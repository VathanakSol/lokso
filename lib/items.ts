/** How many items an import saves in one request. */
export const IMPORT_BATCH = 200;

export type ItemType = "login" | "database" | "wifi" | "api-key";

/** What gets encrypted. `secretChangedAt` is inside so the server cannot tell how old it is. */
export type ItemData = {
  type: ItemType;
  name: string;
  address: string;
  username: string;
  secret: string;
  notes: string;
  /** Setup key for 6-digit login codes. Missing on items saved before this existed. */
  totpKey?: string;
  secretChangedAt: number;
};

export const ITEM_TYPES: Record<
  ItemType,
  { title: string; description: string; address: string; username: string | null; secret: string }
> = {
  login: {
    title: "Website or app login",
    description: "Username and password for a site or system",
    address: "Website address",
    username: "Username or email",
    secret: "Password",
  },
  database: {
    title: "Database",
    description: "A server address, username and password",
    address: "Server address",
    username: "Username",
    secret: "Password",
  },
  wifi: {
    title: "Wi-Fi",
    description: "A network name and its password",
    address: "Network name",
    username: null,
    secret: "Password",
  },
  "api-key": {
    title: "API key",
    description: "A key or token that a system uses",
    address: "Service address",
    username: null,
    secret: "Key",
  },
};

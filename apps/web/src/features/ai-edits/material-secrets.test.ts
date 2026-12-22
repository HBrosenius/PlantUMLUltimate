import { describe, expect, it } from "vitest";
import { findMaterialSecrets, secretWarning } from "./material-secrets";

const kinds = (text: string) => findMaterialSecrets(text).map((secret) => secret.kind);
const A = "a1B2".repeat(12);

describe("findMaterialSecrets", () => {
  it.each([
    ["-----BEGIN RSA PRIVATE KEY-----", "a private key"],
    ["-----BEGIN OPENSSH PRIVATE KEY-----", "a private key"],
    [`key: AKIA${"ABCD1234".repeat(2)}`, "an access token or API key"],
    [`ghp_${A.slice(0, 36)}`, "an access token or API key"],
    [`glpat-${A.slice(0, 20)}`, "an access token or API key"],
    [`sk-ant-${A.slice(0, 24)}`, "an access token or API key"],
    [`Authorization: Bearer eyJ${A.slice(0, 12)}.eyJ${A.slice(0, 12)}.${A.slice(0, 12)}`, "an access token or API key"],
    ["DATABASE_URL: postgres://app:s3cr3t@db:5432/shop", "a password in a connection string"],
    ["Server=db;Database=shop;User Id=sa;Password=Passw0rd!;", "a password in a connection string"],
    ['password = "hunter2"', "a password or secret value"],
    ["const apiKey: string = 'abc123def';", "a password or secret value"],
    ['  "client_secret": "q9w8e7r6",', "a password or secret value"],
    ["export DB_PASSWORD=hunter2", "a password or secret value"],
    ["  POSTGRES_PASSWORD: hunter2x", "a password or secret value"],
    ["- POSTGRES_PASSWORD=hunter2x", "a password or secret value"],
    ["      - POSTGRES_PASSWORD: hunter2x # local only", "a password or secret value"],
    ["spring.datasource.password=hunter2x", "a password or secret value"],
    ["password = hunter2x", "a password or secret value"],
    ["password=hunter2x", "a password or secret value"],
    ["Authorization: Bearer abcdef1234567890abcdef1234567890", "an access token or API key"],
    ['  -H "Authorization: Bearer abcdef1234567890abcdef1234567890"', "an access token or API key"],
  ])("finds %s", (text, kind) => {
    expect(kinds(text)).toEqual([kind]);
  });

  it.each([
    "password varchar(255) NOT NULL,",
    "  password_hash TEXT,",
    "password: string;",
    "const password = request.body.password;",
    "login(password: string): Promise<Token>",
    "      type: password",
    '        "password": "string",',
    'passwordLabel = "Password"',
    'password = "${DB_PASSWORD}"',
    'const passwordPrompt = "Enter your password";',
    'token: "<your token>"',
    "postgres://app:${PASSWORD}@db/shop",
    "https://example.com/docs",
    "DB_PASSWORD=$DB_PASSWORD",
    "WHERE password = ?",
    "MAX_TOKEN: number;",
    "password: string",
    "password: hunter2x",
    "type: password",
    "const token = getToken();",
    "  password VARCHAR(255) NOT NULL,",
    "POSTGRES_PASSWORD: ${DB_PASSWORD}",
    "PASSWORD: str",
    "API_KEY: z.string()",
    "TOKEN_SECRET: process.env.TOKEN_SECRET,",
    "password = getPassword();",
    "password = input",
    "this.password = password;",
    "self.password = password",
    "Authorization: Bearer <token>",
    "Authorization: Bearer ${ACCESS_TOKEN}",
    ".risk-assessment-summary-panel-header-with-a-long-name {}",
  ])("does not warn about %s", (text) => {
    expect(kinds(text)).toEqual([]);
  });

  it("names the kind and the line, never the value", () => {
    const warning = secretWarning(findMaterialSecrets('a\nb\npassword = "hunter2-value"'));
    expect(warning).toContain("a password or secret value (line 3)");
    expect(warning).not.toContain("hunter2");
    expect(secretWarning([])).toBe("");
    expect(secretWarning(findMaterialSecrets('pwd="abc123"\n'.repeat(8)))).toContain("and 3 more");
  });

  it.each([
    "a",
    "a.",
    "-",
    "eyJ",
    "eyJaaaaaaaa.",
    "sk-",
    "a://a:",
    "a://",
    "password",
    'password="',
    "password ",
    "; ",
    "server=;pwd=",
    "-----BEGIN ",
    "A_",
    " ",
    "- ",
    "PASSWORD: a",
    "A=abc ",
    "authorization: bearer ",
    "Authorization:Bearer aaaaaaaaaaaaaaaaaaaa",
  ])("reads 100 KB of repeated %j in linear time", (unit) => {
    const text = unit.repeat(Math.ceil((100 * 1024) / unit.length));
    const started = performance.now();
    findMaterialSecrets(text);
    findMaterialSecrets(`password${" ".repeat(50_000)}=${" ".repeat(50_000)}x`);
    findMaterialSecrets(`PASSWORD=abc${" ".repeat(50_000)}x`);
    findMaterialSecrets(`password=${"a".repeat(100_000)} x`);
    // Quadratic work on 100 KB takes many seconds; this leaves room for a slow machine.
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

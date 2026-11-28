import { execFileSync, spawnSync } from "node:child_process";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import readline from "node:readline";

const args = new Set(process.argv.slice(2));
const noDeploy = args.has("--no-deploy");
const noKeychain = args.has("--no-keychain");
const fromStdin = args.has("--stdin");

const secretsPath = process.env.OPTKIT_SECRETS_FILE || join(homedir(), ".config", "optkit", "secrets.env");

function promptHidden(label) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("TTY required for interactive prompt (or pass --stdin)"));
      return;
    }
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function readPassword() {
  if (fromStdin) {
    const rl = readline.createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return "";
  }
  const first = await promptHidden("New owner password: ");
  if (first.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }
  const second = await promptHidden("Confirm owner password: ");
  if (first !== second) {
    console.error("Passwords do not match.");
    process.exit(1);
  }
  return first;
}

function hashPassword(password) {
  const iterations = 100_000;
  const saltHex = randomBytes(16).toString("hex");
  const hashHex = pbkdf2Sync(password, Buffer.from(saltHex, "hex"), iterations, 32, "sha256").toString("hex");
  return `pbkdf2$${iterations}$${saltHex}$${hashHex}`;
}

async function loadSecrets(filePath) {
  const values = new Map();
  try {
    const raw = await readFile(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq > 0) values.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
    }
  } catch {
    values.set("SESSION_SECRET", randomBytes(32).toString("hex"));
    values.set("SIGNING_SECRET", randomBytes(32).toString("hex"));
  }
  if (!values.get("SESSION_SECRET")) values.set("SESSION_SECRET", randomBytes(32).toString("hex"));
  if (!values.get("SIGNING_SECRET")) values.set("SIGNING_SECRET", randomBytes(32).toString("hex"));
  return values;
}

const password = await readPassword();
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const passwordHash = hashPassword(password);
const secrets = await loadSecrets(secretsPath);
secrets.set("OWNER_PASSWORD_HASH", passwordHash);

await mkdir(dirname(secretsPath), { recursive: true, mode: 0o700 });
const serialized = [...secrets.entries()].map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
await writeFile(secretsPath, serialized, { mode: 0o600 });
await chmod(secretsPath, 0o600);
console.log(`Updated OWNER_PASSWORD_HASH in ${secretsPath}`);

if (!noKeychain && process.platform === "darwin") {
  try {
    execFileSync("security", [
      "add-generic-password",
      "-U",
      "-s",
      "optkit-owner",
      "-a",
      "owner",
      "-w",
      password,
    ]);
    console.log("Updated macOS Keychain item optkit-owner / owner");
  } catch {
    console.warn("Could not update macOS Keychain (continuing).");
  }
}

if (noDeploy) {
  console.log("Skipped deploy (--no-deploy). Run alchemy deploy to push the new password to prod.");
  process.exit(0);
}

console.log("Deploying updated OWNER_PASSWORD_HASH to production via Alchemy...");
const deployEnv = { ...process.env };
delete deployEnv.CLOUDFLARE_API_TOKEN;
delete deployEnv.CLOUDFLARE_ACCOUNT_ID;
for (const [k, v] of secrets.entries()) deployEnv[k] = v;

const stage = process.env.OPTKIT_STAGE || "production";
const profile = process.env.OPTKIT_ALCHEMY_PROFILE || "default";
const result = spawnSync(
  "npx",
  ["alchemy", "deploy", "--stage", stage, "--profile", profile, "--yes"],
  { stdio: "inherit", env: deployEnv },
);
process.exit(result.status ?? 1);

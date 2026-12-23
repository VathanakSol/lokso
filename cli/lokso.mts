import { readLink } from "./client.ts";

const usage = `Usage: lokso get ORIGIN [secret|username|address|name|type|json]
Pipe one private link into stdin. Redirect stdout to a trusted consumer.
Each successful API request uses one opening.`;

async function main() {
  const [command, origin, field = "secret", ...extra] = process.argv.slice(2);
  if (!command || command === "--help") return console.log(usage);
  if (command !== "get" || !origin || extra.length ||
      !["secret", "username", "address", "name", "type", "json"].includes(field) ||
      process.stdin.isTTY || process.stdout.isTTY) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  let input = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) {
    input += chunk;
    if (input.length > 4096) throw new Error();
  }
  const item = await readLink(origin, input.trim());
  const value = field === "json" ? JSON.stringify(item) : item[field as keyof typeof item];
  if (typeof value !== "string") throw new Error();
  process.stdout.write(value);
}

main().catch(() => {
  console.error("Cannot read private link. Check the origin, link, remaining opens and service availability.");
  process.exitCode = 1;
});

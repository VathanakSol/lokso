import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

const url = new URL(process.argv[2] ?? "http://localhost:3000");
if ((url.protocol !== "https:" && url.origin !== "http://localhost:3000") ||
    url.href !== url.origin + "/") throw new Error("Supply the HTTPS origin of your Lokso installation.");

const match = url.protocol + "//" + url.hostname + "/*";
const manifest = {
  manifest_version: 3,
  name: "Lokso",
  description: "Fill and save logins with your unlocked Lokso vault.",
  version: "1.1.0",
  minimum_chrome_version: "106",
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsByGXp9xHD/w9ra66qsZ7mAp2/B/WD4aONXCudpgnWIyp/8U/9uis1pU1DLxtcKM9T6RHGKKbH8VvPTRWTE+loy73fG/Bt0VxOQy64kgydWMVxx3YoL5MdfXehHOEUyM+YWTxIlPcsZMUP6r+sKZxIIR4v+VRq3erItJOkCJgeYmIzIM+F8iIg9wWYhPU+9fT3+nVyWeFCZfhK88gTvhF1sGEBQZ9eg5G8dsS8Rs+DIFHtyZiFQb4IDYDxTKHXiL24PeiRNPk0a94CeQY60y4rEyDoO+DFQbv+XyfL6UIXdE9pSMjzmsDhisIbrMO2/IVaKAnMwi7EhH5OIjBAWPyQIDAQAB",
  action: { default_popup: "popup.html", default_title: "Fill or save with Lokso" },
  permissions: ["activeTab", "scripting"],
  host_permissions: [match],
  externally_connectable: { matches: [match] },
};
mkdirSync("build/extension", { recursive: true });
for (const file of ["popup.html", "popup.js", "fill.mjs"]) {
  copyFileSync("extension/" + file, "build/extension/" + file);
}
writeFileSync("build/extension/manifest.json", JSON.stringify(manifest, null, 2));
writeFileSync("build/extension/config.js", "export default " + JSON.stringify(url.origin) + ";");

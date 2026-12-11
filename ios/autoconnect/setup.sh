#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
mkdir -p "$HOME/.tars-autoconnect"
chmod 700 "$HOME/.tars-autoconnect"
node --input-type=module <<'JS'
import {randomBytes} from "node:crypto";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
const path=join(homedir(),".tars-autoconnect","config.json");
if(!existsSync(path))writeFileSync(path,JSON.stringify({registry:"",key:randomBytes(32).toString("hex"),publish:randomBytes(32).toString("hex")},null,2),{mode:0o600,flag:"wx"});
const c=JSON.parse(readFileSync(path,"utf8"));
console.log("PUBLISH_KEY (solo Cloudflare Worker): "+c.publish);
console.log("Clave PILOTO (solo iPhone): "+c.key);
JS
read -r -p "URL HTTPS del Worker (Enter para configurar luego): " URL
if [[ -n "$URL" ]]; then
  node --input-type=module - "$URL" <<'JS'
import {readFileSync,writeFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
const url=process.argv[2].replace(/\/$/,"");
if(!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url))throw Error("URL workers.dev inválida");
const p=join(homedir(),".tars-autoconnect","config.json"),c=JSON.parse(readFileSync(p,"utf8"));
c.registry=url;writeFileSync(p,JSON.stringify(c,null,2),{mode:0o600});
JS
fi
echo "No compartas las dos claves ni las subas a GitHub."

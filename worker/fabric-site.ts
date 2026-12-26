// What /_fabric says about this site. The protocol itself is worker/fabric.ts.

import type { FabricSite } from "./fabric.ts";

export const SHOWCASE_FABRIC: FabricSite = {
  name: "Chrome Platform Showcase",
  about: "Chrome Platform Showcase has interactive demos and live checks for the web platform " +
    "features shipping in Chrome.",
  licence: "Apache-2.0",
  fork: `Run your own copy of Chrome Platform Showcase (Apache-2.0)

  git clone https://github.com/PaulKinlan/chrome-platform-showcase
  cd chrome-platform-showcase
  npm ci
  npm start

That serves the site at http://localhost:3000 with Node 22.18 or later, without /_fabric.
To deploy it to your own Cloudflare account, change these in wrangler.jsonc, then run
npx wrangler deploy:
  - name: your Worker's name
  - d1_databases: the id from "npx wrangler d1 create <name>"
Then run npx wrangler d1 migrations apply <name> --remote.`,
  data: {
    description:
      "An index of the site for tools, and which demos cover each ChromeStatus feature. " +
      "Each demo's own files are in the source, under v<milestone>/<feature>/.",
    links: {
      index: "/llms.txt",
      features: "/_fabric/source/live/feature-lineage.json",
      references: "/_fabric/source/live/gendn-links.json",
    },
  },
  examplePath: "server.ts",
};

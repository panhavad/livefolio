import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAppServer } from "./app.js";
import { closeSnapshotBrowser } from "./snapshot.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.resolve(process.env.DIST_DIR || path.join(root, "dist"));
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, ".data"));
// Port 80 inside the container by default; set PORT to run elsewhere (e.g. PORT=8080 npm start).
const port = Number(process.env.PORT || 80);

const server = createAppServer({ distDir, dataDir });

server.listen(port, () => console.log(`Livefolio listening on port ${port}`));

const shutdown = () => {
  closeSnapshotBrowser().finally(() => server.close(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

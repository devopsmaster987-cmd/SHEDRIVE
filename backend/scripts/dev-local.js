// Local development runner: boots the API against a project-local MongoDB that
// mongodb-memory-server manages, so `npm run dev:local` works without Docker or a
// system MongoDB install. Production and Docker keep using MONGODB_URI from .env.
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const { spawn } = require("node:child_process");

const projectRoot = path.resolve(__dirname, "..");
const MONGO_PORT = Number(process.env.DEV_MONGO_PORT) || 27018;
const MONGO_URI = `mongodb://127.0.0.1:${MONGO_PORT}/shedrive`;

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port });
    const finish = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(500);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function main() {
  const { MongoMemoryServer } = require("mongodb-memory-server");

  // mongod requires the storage directory to exist before it starts.
  const dbPath = path.join(projectRoot, ".data", "mongo");
  fs.mkdirSync(dbPath, { recursive: true });

  let mongod = null;

  if (await isPortOpen(MONGO_PORT)) {
    // A previous dev:local run is still up; share it instead of failing on the lock.
    console.log(`[dev] reusing local MongoDB already running at ${MONGO_URI}`);
  } else {
    // Nothing is listening, so any lock file is left over from an interrupted run.
    fs.rmSync(path.join(dbPath, "mongod.lock"), { force: true });

    mongod = await MongoMemoryServer.create({
      instance: {
        port: MONGO_PORT,
        dbName: "shedrive",
        dbPath,
        storageEngine: "wiredTiger",
      },
    });
    console.log(`[dev] local MongoDB ready at ${MONGO_URI}`);
  }

  const child = spawn(
    process.execPath,
    ["--require", "./dns-fix.cjs", "src/server.js"],
    {
      cwd: projectRoot,
      stdio: "inherit",
      env: { ...process.env, MONGODB_URI: MONGO_URI },
    }
  );

  let stopping = false;
  async function stop(code) {
    if (stopping) return;
    stopping = true;
    if (mongod) {
      try {
        await mongod.stop();
      } catch (error) {
        console.error("[dev] failed to stop local MongoDB:", error.message);
      }
    }
    process.exit(code);
  }

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (!child.killed) child.kill(signal);
    });
  }

  // The child's exit is the single place that tears down the local database,
  // so Ctrl+C never leaves an orphaned mongod holding the storage directory.
  child.on("exit", (code) => stop(code ?? 0));
}

main().catch((error) => {
  console.error("[dev] failed to start local MongoDB:", error.message);
  process.exit(1);
});

// Token Radar — token-radar-01, entrypoint (radar-2-comps).
//
// What this program does, in one paragraph: it reads the sealed
// DefiLlama snapshot, ranks every pre-token protocol that is not a
// wrapped, staked or bridged product of a token that already trades,
// and writes the ranked board, the dashboard's data file, the
// dashboard itself, three screenshots and the dossier the judge reads.
// The ranking model lives in lib/model.ts; this file is only the
// plumbing around it: arguments, input, output, copies and the gate.
//
// Run it from this directory (Node 22+, standard library only):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts \
//     --input ../token-radar-01-kit/input/snapshot.json
//
// The grader runs it twice in a fresh container with /input mounted
// and /output writable, so both runs must write identical bytes.
// Nothing here reaches the network, and nothing here writes outside
// the output directory it is given.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardIssue, buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

// Where the repository root is, whatever the working directory is.
const repoRoot = fileURLToPath(new URL(".", import.meta.url));

// The dossier's text cap, and the caps the scorer applies to the
// screenshots and to the dashboard directory. These mirror the
// gate (reference/gate.json): keep them in one place so a change
// to a cap is a one-line change, not a hunt through the file.
const TEXT_LIMIT_BYTES = 65_536;
const SHOT_LIMIT = { max: 4, max_bytes: 524_288 };
const DASH_LIMIT = { max_files: 400, max_bytes: 4_194_304 };

// A screenshot file name is letters, digits and . _ -, 1 to 128
// characters. Anything else is refused by the gate, so check it
// here and fail loudly instead of handing in a bad dossier.
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

// Print a message to stderr and stop with a non-zero status.
// Every failure in this program goes through here, so the grader
// sees a reason instead of a silent empty /output.
function die(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

// Read a --name value (or --name=value) out of argv, or fall back.
function flagValue(argv: string[], name: string, fallback: string): string {
  const spot = argv.indexOf(`--${name}`);
  if (spot >= 0 && spot + 1 < argv.length) return argv[spot + 1]!;
  const glued = argv.find((a) => a.startsWith(`--${name}=`));
  if (glued !== undefined) return glued.slice(name.length + 3);
  return fallback;
}

// Copy every regular file in one directory into another, skipping
// names that start with a dot, and return the names that were copied.
// Subdirectories are not copied: the dashboard and the screenshots
// are flat, and a nested file would be a surprise in /output.
function copyFlat(fromDir: string, toDir: string): string[] {
  if (!existsSync(fromDir)) return [];
  mkdirSync(toDir, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(fromDir)) {
    if (name.startsWith(".")) continue;
    const source = join(fromDir, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(toDir, name));
    copied.push(name);
  }
  return copied;
}

function run(): void {
  const argv = process.argv.slice(2);

  // The snapshot: --input <file|dir>, defaulting to /input, the
  // path the grader mounts. A directory means snapshot.json in it.
  const inputArg = flagValue(argv, "input", "/input");
  const snapshotPath = inputArg.endsWith(".json")
    ? inputArg
    : join(inputArg, "snapshot.json");
  if (!existsSync(snapshotPath)) {
    die(
      `no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`,
    );
  }

  // The output directory: --output, or MAKEFUN_OUTPUT_DIR, or /output.
  const outDir = flagValue(
    argv,
    "output",
    process.env.MAKEFUN_OUTPUT_DIR ?? "/output",
  );
  if (outDir.trim().length === 0) {
    die("no output directory: pass --output <dir> or set MAKEFUN_OUTPUT_DIR");
  }

  const snapshot = parseSnapshot(readFileSync(snapshotPath, "utf8"));
  const { board, live, radar } = buildRadar(snapshot);

  // The gate check runs before anything is written, so a bad board
  // never leaves a half-written /output behind it.
  const problem = boardIssue(board, snapshot);
  if (problem !== null) {
    die(`the model wrote a board the gate refuses: ${problem}`);
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "board.json"), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(outDir, "data.js"), dataScript(radar, board, live));

  const dashFiles = copyFlat(join(repoRoot, "dashboard"), join(outDir, "dashboard"));
  const shotFiles = copyFlat(join(repoRoot, "screenshots"), join(outDir, "screenshots"));
  if (shotFiles.length < 3) {
    die(
      `screenshots/ holds ${shotFiles.length} image${shotFiles.length === 1 ? "" : "s"}: hand in 3, the board, a detail view and a filtered view`,
    );
  }
  for (const name of shotFiles) {
    if (!SHOT_NAME.test(name)) {
      die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
    }
  }

  // The dossier is written last on purpose: buildDossier rebuilds
  // it from the /output directory as it stands, so it must see the
  // board, the dashboard and the screenshots already in place.
  // The scorer compares this file byte for byte with its own rebuild.
  writeFileSync(
    join(outDir, "dossier.json"),
    buildDossier(outDir, {
      text_max_bytes: TEXT_LIMIT_BYTES,
      screenshots: SHOT_LIMIT,
      dashboard: DASH_LIMIT,
    }),
  );

  process.stdout.write(
    `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.earlySize} early, ${radar.liveSize} live set aside)\n` +
      `token radar: wrote ${join(outDir, "board.json")}, ${join(outDir, "data.js")}, ${join(outDir, "dashboard")} (${dashFiles.length} files), ${join(outDir, "screenshots")} (${shotFiles.length} images) and ${join(outDir, "dossier.json")}\n`,
  );
}

run();

/**
 * K1.9: import boundary for the visual scene layer (Rev 3.1 section 3).
 *
 * What it enforces, for every file under src/game/dragon/scene/ (and the planned Temple Lab route):
 *  - Tiers. A: pure TypeScript. B: three.js builders. C: React components. D: Temple Lab only (lab/).
 *    A file may import its own tier or a lower one, never a higher one. Dragon Lab-only code is
 *    reachable only from lab/.
 *  - Exact first-party names. Engine, dragon-layer and Classic imports are checked by module AND by
 *    exact imported names against an allowlist. Anything not listed is a violation.
 *  - Third-party packages per tier, with exact names for the few that are restricted.
 *  - A manifest: an unclassified file fails, so a PR cannot add a file without visibly editing this
 *    manifest. Planned files that do not exist yet are tolerated.
 *  - No cycles inside scene/, no test file imported by production code, no require(), dynamic
 *    import() only inside lab/ and only to a literal path inside lab/.
 *  - No Math.random and no Date in production code.
 *  - Reverse direction: nothing outside scene/ imports scene/ (the Temple Lab route excepted).
 *    Gate F (flight-scene integration) must update that one rule, with owner approval.
 *  - Every file under src/ is checked against one exact importer allowlist for the protected replay and
 *    scripted-flight modules (see IMPORTER_ALLOWLIST), including re-exports, side-effect imports,
 *    dynamic loading and require.
 *  - Fail-closed loading: no file under src/ may use a non-literal dynamic import() or require()
 *    (NON_LITERAL_LOADING_ALLOWLIST is empty). Files outside scene/ also cannot reach scene/ by a
 *    literal dynamic import() or require().
 *  - Protected names cannot be passed on: allowlisted files may import them but never re-export them,
 *    visual-layer files may not import an allowlisted consumer (two exact exceptions, see
 *    VISUAL_CONSUMER_EXCEPTIONS), and namespace or destructuring access
 *    to them is flagged in the visual layer (heuristic; see protectedImportViolations).
 *  - The test-only exception (owner decision V14): only nonInterference.test.ts may import
 *    replay and hashHex, SCRIPTED_FLIGHTS and GOLDEN, and the type FlightState. There is no
 *    production exception.
 *  - Coverage: every file under src/ with a source extension (.ts .tsx .mts .cts .js .jsx .mjs .cjs,
 *    any letter case) goes through every whole-src rule above. Every other file must have an extension
 *    that is explicitly listed as non-code (NON_CODE_EXTENSIONS); an unlisted extension fails.
 *
 * This is a static check of source text, not a proof about runtime behaviour, and it is NOT a parser.
 * Comments are located with TypeScript's own tokenizer and blanked out (see stripComments), so "//" or
 * a block-comment opener inside a string, template literal, regular expression or JSX text cannot hide
 * code. The import, dynamic-load and require forms are then read with regular expressions from that
 * text, so unusual syntax can still slip past, and text inside a string that merely looks like an
 * import is read as one (a false positive, which fails closed). The self-tests below cover the forms
 * this codebase uses and the adversarial cases found in review.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
// Types only. The compiler itself is loaded below with createRequire, so this test does not depend on
// the project's esModuleInterop or module settings.
import type * as TS from "typescript";

// ---------------------------------------------------------------------------------------------
// Locations (all ids are relative to src/, with forward slashes and no extension)

const SCENE_DIR = fileURLToPath(new URL(".", import.meta.url));
const SRC_DIR = join(SCENE_DIR, "..", "..", "..");
const SCENE = "game/dragon/scene";
const ROUTE = "app/dragon-lab/temple/page.tsx";

type Tier = "A" | "B" | "C" | "D";
const TIER_RANK: Record<Tier, number> = { A: 0, B: 1, C: 2, D: 3 };

// ---------------------------------------------------------------------------------------------
// Manifest (paths relative to scene/). Planned files are listed so they are classified in advance.

const A = (...p: string[]) => p.map((f) => [f, "A"] as const);
const B = (...p: string[]) => p.map((f) => [f, "B"] as const);
const C = (...p: string[]) => p.map((f) => [f, "C"] as const);
const D = (...p: string[]) => p.map((f) => [f, "D"] as const);

const MANIFEST: ReadonlyMap<string, Tier> = new Map<string, Tier>([
  // K1
  ...A("snapshot.ts", "cosmeticRng.ts"),
  // K2
  ...A("budget.ts", "lifecycle.ts", "fx/pool.ts"),
  ...B("structure.ts", "fx/instanced.ts"),
  ...C("useOwned.ts"),
  ...D("lab/scriptedSource.ts", "lab/TempleLabClient.tsx", "lab/TempleLabScene.tsx"),
  // K3
  ...A("fx/contactSparks.ts", "fx/overSpeedStreaks.ts"),
  ...B("fx/billboardMaterial.ts"),
  ...C("fx/ContactSparks.tsx", "fx/OverSpeedStreaks.tsx"),
  // K4
  ...A("env/theme.ts", "env/templeGeometry.ts", "env/noise.ts", "env/glyphs.ts", "env/mist.ts"),
  ...B("env/templeBuild.ts"),
  ...C("env/Mist.tsx", "env/Embers.tsx", "env/Lighting.tsx", "env/TempleEnvironment.tsx"),
  // K5
  ...A("env/water.ts"),
  ...B("env/waterMaterial.ts", "env/waterBuild.ts"),
  ...C("env/WaterSurface.tsx"),
]);

/** Tests that belong to no single module. Every other test must sit beside a manifest file. */
const STANDALONE_TESTS = new Set(["boundary.test.ts", "nonInterference.test.ts"]);
const NON_INTERFERENCE = "nonInterference.test.ts";

// ---------------------------------------------------------------------------------------------
// Allowlists

type NameMap = Record<string, readonly string[]>;

const COMPONENT_QUALITY: NameMap = { "game/dragon/quality": ["QUALITY", "Quality"] };
const FIRST_PARTY: Record<string, NameMap> = {
  "snapshot.ts": { "game/world3d/flight": ["TICK_MS"] },
  "fx/overSpeedStreaks.ts": { "game/world3d/flight": ["FLIGHT"] },
  "budget.ts": { "game/dragon/quality": ["QUALITY", "Quality"] },
  "env/theme.ts": { "game/dragon/skins": ["SKINS", "SkinId"] },
  "lifecycle.ts": { "game/dragon/resources": ["ResourceTracker"] },
  "useOwned.ts": { "game/dragon/resources": ["createCountedTracker"] },
  "env/waterBuild.ts": { "game/dragon/waterMirror": ["createWaterMirror", "WaterMirror"] },
  "fx/ContactSparks.tsx": COMPONENT_QUALITY,
  "fx/OverSpeedStreaks.tsx": COMPONENT_QUALITY,
  "env/Mist.tsx": COMPONENT_QUALITY,
  "env/Embers.tsx": COMPONENT_QUALITY,
  "env/Lighting.tsx": COMPONENT_QUALITY,
  "env/TempleEnvironment.tsx": COMPONENT_QUALITY,
  "env/WaterSurface.tsx": COMPONENT_QUALITY,
};
/** lab/** only. The i18n names are added by the K2 PR, as the Rev 3.1 table says. */
const LAB_FIRST_PARTY: NameMap = {
  "game/dragon/Dragon": ["Dragon", "DragonFollow"],
  "game/dragon/DragonLabScene": ["PerfProbe", "FrameStats"],
  "game/world3d/world": ["SANDBOX", "groundHeight"],
};
/** The one test-only exception (owner decision V14). Exact file, exact names. */
const EXCEPTION: NameMap = {
  "game/world3d/replay": ["replay", "hashHex"],
  "game/world3d/scripted": ["SCRIPTED_FLIGHTS", "GOLDEN"],
  "game/world3d/flight": ["FlightState"],
};
const EXCEPTION_TYPE_ONLY = new Set(["FlightState"]);
const EXCEPTION_MODULES = Object.keys(EXCEPTION).filter((m) => m !== "game/world3d/flight");

/**
 * The protected engine modules (owner decision V14): the replay runner and the scripted flights.
 * Every file under src/ is checked against one exact allowlist (below). A file that is not on it may
 * not import, re-export, side-effect-import, dynamically load or require either module.
 */
const PROTECTED_MODULES: readonly string[] = EXCEPTION_MODULES;
/** Their exported names that the visual layer must never receive, by any route. */
const PROTECTED_NAMES: readonly string[] = ["replay", "hashHex", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2", "GOLDEN", "GOLDEN_V2"];
/** The one visual-layer file allowed to use them, by full path relative to src/. */
const EXCEPTION_FILE = `${SCENE}/${NON_INTERFERENCE}`;
/** The visual layer: everything under game/dragon/. */
const VISUAL_LAYER_PREFIX = "game/dragon/";
/** This scanner holds the protected names as data, so only the textual name-access rule skips it. */
const SCANNER_SELF = `${SCENE}/boundary.test.ts`;

/**
 * Exact files allowed to use a non-literal dynamic import() or require(). Empty on purpose: the source
 * tree has none today (its four dynamic imports all use literal paths), so loading fails closed.
 * Adding a path here needs owner review. The test below fails when an entry is stale.
 */
const NON_LITERAL_LOADING_ALLOWLIST: readonly string[] = [];

/**
 * Text patterns that suggest a protected name is being reached through a namespace object, a barrel,
 * or destructuring, in a visual-layer file. They cannot prove a leak and cannot see computed names.
 */
const PROTECTED_ALT = PROTECTED_NAMES.join("|");
/** Every protected name except "replay" (also an ordinary word, matched by narrower patterns). Exact names only. */
const PROTECTED_NON_REPLAY = PROTECTED_NAMES.filter((n) => n !== "replay").join("|");
/** Any protected name, or "scripted", as a whole word (used when a file could not be parsed). */
const MENTIONS_PROTECTED = new RegExp(`\\b(${PROTECTED_ALT}|scripted)\\b`);
const NAME_ACCESS_HINTS: readonly (readonly [RegExp, string])[] = [
  [new RegExp(`\\b(${PROTECTED_NON_REPLAY})\\b`), "mentions a protected name"],
  [/\.\s*replay\b/, "uses member access .replay"],
  [/\[\s*["'`]replay["'`]\s*\]/, 'uses bracket access ["replay"]'],
  [/\{[^{}]*\breplay\b[^{}]*\}\s*=(?!=)/, "destructures replay"],
];
/** Ways an allowlisted file could hand a protected name on to its own importers. */
const EXPORT_OF_PROTECTED: readonly RegExp[] = [
  new RegExp(`\\bexport\\b[^;\\n]*\\b(${PROTECTED_ALT})\\b`),
  new RegExp(`\\bexport\\s*(?:type\\s*)?\\{[^}]*\\b(${PROTECTED_ALT})\\b[^}]*\\}`),
];

/**
 * Exact importer allowlist: file path (relative to src/) -> protected module -> the only names that
 * file may take from it. Exact paths and exact names; no patterns, no directories. An entry may be
 * removed when a file stops importing; a new entry needs owner review. The test below also fails
 * when an entry is stale (the file no longer imports that module), so the list cannot silently rot.
 *
 * Derived from the project source tree supplied to Claude 2 (108 .ts/.tsx files):
 * - game/flight/FlightClient.tsx: the production flight route. It replays the scripted golden
 *   flights, both versions, through the engine and shows their hashes (hashHex, replay, GOLDEN,
 *   GOLDEN_V2, SCRIPTED_FLIGHTS, SCRIPTED_FLIGHTS_V2).
 * - game/flight/FlightScene.tsx and game/flight/session.ts: production code that only builds the
 *   world and configuration for a session (logSetup). Neither uses replay or the flights.
 * - game/flight/cameraRig.test.ts: camera-rig checks over the version 2 flights (SCRIPTED_FLIGHTS_V2).
 * - game/flight/session.test.ts: the flight-session tests replay a log through the engine to compare
 *   it with live stepping (replay), over the version 2 flights (SCRIPTED_FLIGHTS_V2).
 * - game/world3d/replay.test.ts: the replay module's own tests, which also check the golden hashes
 *   and validate logs (hashHex, replay, validateLog, GOLDEN, GOLDEN_V2, SCRIPTED_FLIGHTS,
 *   SCRIPTED_FLIGHTS_V2).
 * The list was reconciled with the real repository (branch m2b/ground-and-landing-v7, commit
 * be7680a) from the owner's import and usage searches. Every importer found there is listed.
 * - game/dragon/scene/nonInterference.test.ts: the single visual-layer exception (owner decision
 *   V14), limited to the approved names. FlightState from game/world3d/flight is also approved, as a
 *   type only (it is not a protected module, so it is checked by the rules in checkFile).
 *
 * Not listed on purpose: game/engine.test.ts imports "./replay", which is the Classic Mode module
 * game/replay.ts, not the protected world3d module, so it is not an importer at all.
 */
const IMPORTER_ALLOWLIST: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "game/flight/FlightClient.tsx": {
    "game/world3d/replay": ["hashHex", "replay"],
    "game/world3d/scripted": ["GOLDEN", "GOLDEN_V2", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2"],
  },
  "game/flight/FlightScene.tsx": { "game/world3d/replay": ["logSetup"] },
  "game/flight/session.ts": { "game/world3d/replay": ["logSetup"] },
  "game/flight/cameraRig.test.ts": { "game/world3d/scripted": ["SCRIPTED_FLIGHTS_V2"] },
  "game/flight/session.test.ts": {
    "game/world3d/replay": ["replay"],
    "game/world3d/scripted": ["SCRIPTED_FLIGHTS_V2"],
  },
  "game/world3d/replay.test.ts": {
    "game/world3d/replay": ["hashHex", "replay", "validateLog"],
    "game/world3d/scripted": ["GOLDEN", "GOLDEN_V2", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2"],
  },
  [EXCEPTION_FILE]: { "game/world3d/replay": EXCEPTION["game/world3d/replay"] ?? [], "game/world3d/scripted": EXCEPTION["game/world3d/scripted"] ?? [] },
};

/**
 * The only two places where the visual layer may import an allowlisted consumer (owner decision,
 * round 6). Each entry is one exact importer, one exact module and the exact names it may take:
 * both tests build a real FlightSession to drive the engine and check how the dragon body follows it
 * (verified in the real repository: follow.test.ts line 2 and bodySupport.test.ts line 12, each
 * `import { FlightSession } from "../flight/session"`, used only as `new FlightSession(...)`).
 * Nothing else is permitted: no other file, no other name from the module, no FlightScene, no default,
 * namespace, side-effect or re-export form, and no protected name. No wildcard, directory or pattern.
 */
const VISUAL_CONSUMER_EXCEPTIONS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "game/dragon/follow.test.ts": { "game/flight/session": ["FlightSession"] },
  "game/dragon/bodySupport.test.ts": { "game/flight/session": ["FlightSession"] },
};

/** Never importable from anything in scene/, even from lab/. */
const FORBIDDEN_ALWAYS: readonly string[] = [
  "game/flight/",
  "game/engine",
  "game/replay",
  "game/course",
  "game/types",
  "game/courses/",
  "components/game/",
  "game/dragon/DragonLabClient",
  "game/dragon/follow",
  "game/dragon/bodyPath",
  "game/dragon/bodyGeometry",
  "game/dragon/dragonBuild",
  "game/dragon/prototypeHead",
  "game/dragon/scaleMaterial",
  "game/dragon/route",
  "game/dragon/cameraFit",
];

type ExtMap = Record<string, readonly string[] | "*">;
const EXTERNAL_BY_TIER: Record<Tier, ExtMap> = {
  A: {},
  B: { three: "*" },
  C: { react: "*", "@react-three/fiber": "*" },
  D: { react: "*", "@react-three/fiber": "*", three: "*" },
};
const LAB_EXTERNAL_EXTRA: ExtMap = {
  "@react-three/drei": ["OrbitControls"],
  "@react-three/postprocessing": ["EffectComposer", "Bloom", "ToneMapping"],
  postprocessing: ["ToneMappingMode"],
  "next/dynamic": ["default"],
};
const FILE_EXTERNAL_EXTRA: Record<string, ExtMap> = {
  "env/Embers.tsx": { "@react-three/drei": ["Sparkles"] },
  // The only third-party code the real Reflector may come from is the existing waterMirror module.
};
const TEST_EXTERNAL: ExtMap = {
  vitest: "*",
  "node:fs": "*",
  "node:path": "*",
  "node:url": "*",
  three: "*",
};
/** Extra packages for one named test only. The TypeScript compiler is used by this scanner alone. */
const TEST_EXTERNAL_EXTRA: Record<string, ExtMap> = {
  "boundary.test.ts": { typescript: "*", "node:module": ["createRequire"] },
};
const ROUTE_EXTERNAL: ExtMap = { next: ["Metadata"] };

// ---------------------------------------------------------------------------------------------
// Parsing

export type ImportName = { name: string; isType: boolean };
export type ParsedImport = { spec: string; names: ImportName[]; typeOnly: boolean; isExport: boolean };
export type Parsed = {
  imports: ParsedImport[];
  dynamicLiterals: string[];
  dynamicNonLiteral: boolean;
  hasRequire: boolean;
  /** Literal paths passed to require calls. */
  requireLiterals: string[];
  /** True when some require call does not take a plain literal path. */
  requireNonLiteral: boolean;
  /** Import or re-export statements that were seen but not understood. Any value above 0 is a violation. */
  unparsed: number;
  /**
   * Static import or re-export paths whose string could not be read the way the compiler reads it
   * (a malformed escape, an unterminated literal). Any value above 0 is a violation, in every file.
   * Dynamic and require paths like that are left out of the literal lists instead, so they count as
   * non-literal loading, which is already refused.
   */
  badSpecifiers: number;
};

/** True for a resolved scene id that names a test file (".test" or ".spec", or a __tests__ folder). */
export function isTestTarget(id: string): boolean {
  return /\.(test|spec)(\/|$)/.test(id) || /(^|\/)__tests__(\/|$)/.test(id);
}

const ts: typeof TS = createRequire(import.meta.url)("typescript");

/**
 * Reads the text between the quotes of a module path the way the TypeScript compiler reads the
 * string, so "../flight/\x73ession" and "../flight/ses\u0073ion" become "../flight/session". Uses the
 * compiler's own scanner (already loaded here for comments); it returns null, never a guess, when the
 * text is not exactly one complete string literal or no-substitution template: a malformed or
 * unsupported escape, an unterminated literal, a raw (unescaped) line break, or text left over after the
 * literal. A backslash followed by a line break (LF, CRLF, CR, U+2028, U+2029) is a valid continuation and is
 * joined, exactly as the compiler does.
 * It is only ever applied to a path captured from an import, re-export, dynamic-load or require
 * form, never to other strings in a file.
 */
export function cookSpecifier(quote: string, raw: string): string | null {
  const text = quote + raw + quote;
  let failed = false;
  const sc = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text, () => {
    failed = true;
  });
  const kind = sc.scan();
  const whole = kind === ts.SyntaxKind.StringLiteral || kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral;
  const terminated = !sc.isUnterminated();
  return whole && !failed && terminated && sc.getTextPos() === text.length ? sc.getTokenValue() : null;
}

/**
 * Blanks out every comment and keeps everything else, character for character (the result has the
 * same length and the same line breaks as the input).
 *
 * Comments are located with the TypeScript compiler's own tokenizer and parser, which know about
 * strings, template literals (including their substitutions), regular expression literals and JSX
 * text. A "//" or a block-comment opener inside any of those is therefore not mistaken for a comment,
 * and code after it is not hidden. The source is read as TSX so that JSX text is recognised; a
 * mistake in that choice can only leave a real comment visible (an extra, fail-closed finding), never
 * hide code.
 *
 * This only decides where the comments are. It does not make the scanner a parser: the import,
 * dynamic-load and require forms are still found by regular expressions in the text that remains.
 */
export function stripComments(src: string): string {
  const sf = ts.createSourceFile("scan.tsx", src, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const ranges = new Map<number, number>();
  const collect = (pos: number) => {
    // Comments on the first line after a token count as trailing, later ones as leading; take both.
    for (const r of ts.getLeadingCommentRanges(src, pos) ?? []) ranges.set(r.pos, r.end);
    for (const r of ts.getTrailingCommentRanges(src, pos) ?? []) ranges.set(r.pos, r.end);
  };
  const visit = (node: TS.Node) => {
    // Documentation nodes lie inside comments already.
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const kids = node.getChildren(sf);
    // JSX text has no leading trivia: its first characters are the text itself.
    const isLeaf = kids.length === 0 && node.kind !== ts.SyntaxKind.JsxText;
    if (isLeaf) collect(node.pos);
    for (const k of kids) visit(k);
  };
  visit(sf);
  const out = src.split("");
  for (const [from, to] of ranges) {
    for (let i = from; i < to && i < out.length; i++) if (out[i] !== "\n" && out[i] !== "\r") out[i] = " ";
  }
  return out.join("");
}

function parseClause(clause: string, typeKeyword: boolean): ImportName[] {
  const out: ImportName[] = [];
  const braces = /\{([^}]*)\}/.exec(clause);
  const rest = braces ? clause.replace(braces[0], "") : clause;
  if (braces) {
    for (const raw of (braces[1] ?? "").split(",")) {
      const part = raw.trim();
      if (!part) continue;
      const isType = typeKeyword || /^type\s+/.test(part);
      const name = part.replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim() ?? "";
      if (name) out.push({ name, isType });
    }
  }
  // Namespace import ("* as ns", or a bare "*" in a re-export).
  if (/\*/.test(rest)) out.push({ name: "*", isType: typeKeyword });
  // Default import, alone or in front of a namespace or a brace list ("Foo", "Foo, * as ns", "Foo, { a }").
  if (/^\s*[\w$]+\s*(,|$)/.test(rest)) out.push({ name: "default", isType: typeKeyword });
  return out;
}

export function parseImports(source: string): Parsed {
  const src = stripComments(source);
  const imports: ParsedImport[] = [];

  const importRe = /\bimport\s+(type\s+)?(\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s+as\s+[\w$]+))?)\s*from\s*(["'])([^"']+)\3/g;
  let badSpecifiers = 0;
  // Reads one captured path as the compiler does. The compiler's scanner alone decides what the path is: a backslash
  // followed by a line break is a valid line continuation and is joined (so "../world3d/\<newline>replay" is read as
  // "../world3d/replay" and checked like any other path); a raw, unescaped line break inside the quotes is malformed.
  // A malformed path is counted in badSpecifiers (a violation in every file) and is never skipped or taken as text.
  const cooked = (quote: string | undefined, raw: string | undefined): string | null => {
    const c = cookSpecifier(quote ?? '"', raw ?? "");
    if (c === null) badSpecifiers++;
    return c;
  };
  for (const m of src.matchAll(importRe)) {
    const typeKeyword = Boolean(m[1]);
    const names = parseClause(m[2] ?? "", typeKeyword);
    const spec = cooked(m[3], m[4]);
    if (spec !== null) imports.push({ spec, names, typeOnly: typeKeyword || (names.length > 0 && names.every((n) => n.isType)), isExport: false });
  }
  const exportRe = /\bexport\s+(type\s+)?(\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)\s*from\s*(["'])([^"']+)\3/g;
  for (const m of src.matchAll(exportRe)) {
    const typeKeyword = Boolean(m[1]);
    const spec = cooked(m[3], m[4]);
    if (spec !== null) imports.push({ spec, names: parseClause(m[2] ?? "", typeKeyword), typeOnly: typeKeyword, isExport: true });
  }
  // A side-effect import is a statement of its own, so the word import must start a statement (start of a line, or after
  // ";", "{" or "}"), the same rule the safety net below uses to count statements. Without this, the word import at the
  // end of a label in a string, such as "rendering library import" followed by more text, would be read as a path.
  const sideEffect = [...src.matchAll(/(?:^|[;{}])\s*import\s*(["'])([^"']+)\1/gm)];
  for (const m of sideEffect) {
    const spec = cooked(m[1], m[2]);
    if (spec !== null) imports.push({ spec, names: [], typeOnly: false, isExport: false });
  }

  // Dynamic loading. A literal is a plain string or a template without substitutions, followed by
  // ")" or by an options argument. Anything else, such as a variable or a concatenation, is not.
  // A path that cannot be read as a complete literal is left out here, so it counts as non-literal loading.
  const literalPaths = (re: RegExp): string[] => [...src.matchAll(re)].flatMap((m) => { const c = cookSpecifier(m[1] ?? '"', m[2] ?? ""); return c === null ? [] : [c]; });
  const dynamicLiterals = literalPaths(/\bimport\s*\(\s*(["'`])([^"'`$\n]*)\1\s*[,)]/g);
  const dynamicAll = [...src.matchAll(/\bimport\s*\(/g)].length;

  // Safety net: count statements that start with the import or re-export keywords and make sure each
  // was parsed above. An unusual form must fail loudly instead of being skipped.
  const importStatements = [...src.matchAll(/(?:^|[;{}])\s*import\b(?!\s*[(.])/gm)].length;
  const exportFromStatements = [...src.matchAll(/(?:^|[;{}])\s*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s*from\b/gm)].length;
  const parsedStatements = [...src.matchAll(importRe)].length + sideEffect.length + [...src.matchAll(exportRe)].length;
  const unparsed = Math.max(0, importStatements + exportFromStatements - parsedStatements);

  const requireLiterals = literalPaths(/\brequire\s*\(\s*(["'`])([^"'`$\n]*)\1\s*\)/g);
  const requireAll = [...src.matchAll(/\brequire\s*\(/g)].length;

  return {
    imports,
    dynamicLiterals,
    dynamicNonLiteral: dynamicAll > dynamicLiterals.length,
    hasRequire: /\brequire\s*\(/.test(src),
    requireLiterals,
    requireNonLiteral: requireAll > requireLiterals.length,
    unparsed,
    badSpecifiers,
  };
}

export type Target = { internal: boolean; id: string };

/** Resolves a specifier from a file (src-relative path) to an extension-less id. */
export function resolveTarget(fromRel: string, specifier: string): Target {
  // A backslash in a path is a separator for the compiler on some systems; compare it as "/" (fail closed).
  const spec = specifier.replace(/\\/g, "/");
  let id: string | null = null;
  if (spec.startsWith(".")) id = posix.join(posix.dirname(fromRel), spec);
  else if (spec.startsWith("@/")) id = spec.slice(2);
  else if (spec.startsWith("src/")) id = spec.slice(4);
  else if (spec.startsWith("game/")) id = spec;
  if (id === null) return { internal: false, id: spec };
  id = posix.normalize(id).replace(/\/+$/, "");
  return { internal: true, id: id.replace(/\.[cm]?[tj]sx?$/, "").replace(/\/index$/, "") };
}
// Known limit: only "./", "../", "@/", "src/" and "game/" specifiers are treated as first-party. Any other
// alias configured in tsconfig (not visible to this test) would look like a package name. Escapes in the
// path are read as the compiler reads them (cookSpecifier) and "\\" is compared as "/"; a "?" or "#" suffix is not removed.

/** Ids compare case-insensitively, because the same file can be reached through a differently cased path on some systems. */
const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** The canonical protected module an id refers to, or undefined. */
const protectedModuleOf = (id: string): string | undefined => PROTECTED_MODULES.find((m) => sameId(m, id));
/** True when an id is the scene directory or inside it. */
const isSceneId = (id: string): boolean => id.toLowerCase() === SCENE.toLowerCase() || id.toLowerCase().startsWith(`${SCENE.toLowerCase()}/`);

// ---------------------------------------------------------------------------------------------
// Checking one file

type Kind = { kind: "production"; sceneRel: string; tier: Tier } | { kind: "test"; sceneRel: string; counterpart: string | null } | { kind: "route" };

function findManifestKey(base: string): string | undefined {
  for (const ext of [".ts", ".tsx"]) if (MANIFEST.has(base + ext)) return base + ext;
  return undefined;
}

export function classify(rel: string): Kind | "unclassified" | null {
  if (rel === ROUTE) return { kind: "route" };
  if (!rel.startsWith(SCENE + "/")) return null;
  const sceneRel = rel.slice(SCENE.length + 1);
  const testMatch = /^(.*)\.test\.(tsx?)$/.exec(sceneRel);
  if (testMatch) {
    if (STANDALONE_TESTS.has(sceneRel)) return { kind: "test", sceneRel, counterpart: null };
    const counterpart = findManifestKey(testMatch[1] ?? "");
    return counterpart ? { kind: "test", sceneRel, counterpart } : "unclassified";
  }
  const tier = MANIFEST.get(sceneRel);
  return tier ? { kind: "production", sceneRel, tier } : "unclassified";
}

function externalAllowed(map: ExtMap, pkg: string, names: readonly ImportName[]): string | null {
  const rule = map[pkg];
  if (rule === undefined) return `package "${pkg}" is not allowed here`;
  if (rule === "*") return null;
  const bad = names.filter((n) => !rule.includes(n.name)).map((n) => n.name);
  return bad.length ? `from "${pkg}" only [${rule.join(", ")}] is allowed, found ${bad.join(", ")}` : null;
}

function firstPartyAllowed(map: NameMap, target: string, imp: ParsedImport): string | null {
  const allowed = map[target];
  if (!allowed) return `first-party module "${target}" is not in the allowlist`;
  if (imp.names.length === 0) return `side-effect or unparseable import of "${target}"`;
  const bad = imp.names.filter((n) => !allowed.includes(n.name)).map((n) => n.name);
  return bad.length ? `from "${target}" only [${allowed.join(", ")}] is allowed, found ${bad.join(", ")}` : null;
}

/** Returns human-readable violations for one file. `rel` is relative to src/, with forward slashes. */
export function checkFile(rel: string, source: string): string[] {
  const cls = classify(rel);
  if (cls === null) return [];
  if (cls === "unclassified") return [`${rel}: not in the boundary manifest (add it to MANIFEST in boundary.test.ts, which needs review)`];

  const v: string[] = [];
  const bad = (msg: string) => v.push(`${rel}: ${msg}`);
  const parsed = parseImports(source);
  const inLab = cls.kind === "production" && cls.sceneRel.startsWith("lab/");

  if (parsed.hasRequire) bad("require calls are not allowed");
  if (parsed.dynamicNonLiteral) bad("dynamic loading must use a literal path");
  if (parsed.unparsed > 0) bad(`could not be parsed: ${parsed.unparsed} unrecognised import or re-export statement(s); rewrite in a standard form`);
  if (parsed.badSpecifiers > 0) bad("an import or re-export path could not be read as a complete string literal (malformed escape or unterminated); rewrite in a standard form");
  for (const lit of parsed.dynamicLiterals) {
    const t = resolveTarget(rel, lit);
    if (!(inLab && t.internal && t.id.startsWith(`${SCENE}/lab/`))) {
      bad(`dynamic loading of "${lit}" is only allowed inside lab/, to a path inside lab/`);
    } else if (isTestTarget(t.id)) {
      bad(`dynamic loading of the test file "${lit}" is not allowed`);
    } else if (!findManifestKey(t.id.slice(SCENE.length + 1))) {
      bad(`dynamic loading of "${lit}", which is not a classified scene module`);
    }
  }

  if (cls.kind === "production") {
    const stripped = stripComments(source);
    if (/\bMath\s*\.\s*random\b/.test(stripped)) bad("Math.random is not allowed in scene production code");
    if (/\bDate\b/.test(stripped)) bad("Date is not allowed in scene production code");
  }

  let firstParty: NameMap = {};
  let external: ExtMap = {};
  if (cls.kind === "production") {
    firstParty = inLab ? LAB_FIRST_PARTY : (FIRST_PARTY[cls.sceneRel] ?? {});
    external = { ...EXTERNAL_BY_TIER[cls.tier], ...(inLab ? LAB_EXTERNAL_EXTRA : {}), ...(FILE_EXTERNAL_EXTRA[cls.sceneRel] ?? {}) };
  } else if (cls.kind === "test") {
    firstParty = cls.sceneRel === NON_INTERFERENCE ? EXCEPTION : cls.counterpart && cls.counterpart.startsWith("lab/") ? LAB_FIRST_PARTY : (FIRST_PARTY[cls.counterpart ?? ""] ?? {});
    external = { ...TEST_EXTERNAL, ...(TEST_EXTERNAL_EXTRA[cls.sceneRel] ?? {}) };
  } else {
    external = ROUTE_EXTERNAL;
  }

  for (const item of parsed.imports) {
    const t = resolveTarget(rel, item.spec);

    if (!t.internal) {
      const msg = externalAllowed(external, item.spec, item.names);
      if (msg) bad(msg);
      continue;
    }

    // Internal to scene/
    if (t.id === SCENE || t.id.startsWith(SCENE + "/")) {
      const targetRel = t.id.slice(SCENE.length + 1);
      if (isTestTarget(targetRel)) {
        if (cls.kind !== "test") bad(`production code imports a test file ("${item.spec}")`);
        continue;
      }
      const key = findManifestKey(targetRel);
      if (!key) {
        bad(`imports "${item.spec}", which is not a classified scene module`);
        continue;
      }
      const targetTier = MANIFEST.get(key) as Tier;
      if (cls.kind === "production" && TIER_RANK[cls.tier] < TIER_RANK[targetTier]) bad(`tier ${cls.tier} file imports tier ${targetTier} module "${item.spec}" (higher tiers may not be imported)`);
      if (cls.kind === "route" && targetTier !== "D") bad(`the route may import only lab/ modules, not "${item.spec}"`);
      continue;
    }

    // First-party, outside scene/
    if (cls.kind === "route") {
      bad(`the route may not import first-party engine or dragon modules ("${item.spec}")`);
      continue;
    }
    if (protectedModuleOf(t.id) && !(cls.kind === "test" && cls.sceneRel === NON_INTERFERENCE)) {
      bad(`"${t.id}" may only be imported by ${NON_INTERFERENCE} (owner decision V14); there is no production exception`);
      continue;
    }
    const forbidden = FORBIDDEN_ALWAYS.find((p) => t.id === p || t.id.startsWith(p));
    if (forbidden) {
      bad(`"${t.id}" is forbidden for the scene layer`);
      continue;
    }
    const msg = firstPartyAllowed(firstParty, t.id, item);
    if (msg) {
      bad(msg);
      continue;
    }
    if (cls.kind === "test" && cls.sceneRel === NON_INTERFERENCE) {
      for (const n of item.names) if (EXCEPTION_TYPE_ONLY.has(n.name) && !n.isType) bad(`${n.name} must be imported as a type`);
    }
  }
  return v;
}

/**
 * Protected-module check for one file anywhere under src/ (path relative to src/).
 *
 * 1. Any import, re-export, side-effect import or require of a protected module, from a file that is
 *    not on IMPORTER_ALLOWLIST, is a violation. From an allowlisted file it must be a normal import
 *    of exactly the names listed for that file and module (no side-effect form, no namespace or
 *    default form unless listed). Allowlisted files may import protected names but never re-export
 *    them: a re-export from a protected module is always a violation, and so is an export statement
 *    or export list that mentions a protected name.
 * 2. Dynamic loading of a protected module is never allowed, in any file. In the visual layer a literal
 *    dynamic import or require of an allowlisted consumer is refused too, in every visual file including
 *    the two approved exception files and the V14 file (the exceptions cover static named imports only).
 * 3. In the visual layer, a protected name taken from ANY module is a violation, so a barrel file
 *    cannot hand it over. The visual layer also may not import an allowlisted consumer (which could
 *    pass names on), except follow.test.ts and bodySupport.test.ts taking only FlightSession from
 *    game/flight/session (VISUAL_CONSUMER_EXCEPTIONS), and, apart from the V14 file and this scanner, may not mention hashHex,
 *    SCRIPTED_FLIGHTS or GOLDEN, nor use .replay, ["replay"] or a destructured replay (a heuristic
 *    for access through a namespace object). Elsewhere a re-export (export ... from) of a protected
 *    name from a module that is not protected is a violation. Plain imports of a same-named export
 *    outside the visual layer are left alone, because Classic Mode has its own unrelated `replay`.
 * 4. In the visual layer, loading something through a non-literal dynamic path is a violation (the
 *    whole-src rule, nonLiteralLoadingViolations, applies to every file).
 * 5. A file that mentions the protected modules or names and has statements this scanner could not
 *    parse fails loudly.
 *
 * Limits: this reads text with regular expressions; it is not a TypeScript parser. It cannot see a
 * computed property name (for example ns[key] with key built at run time), a protected value copied
 * into a new variable inside an allowlisted file and exported without naming it on the same line,
 * a first-party alias that is not "@/", "src/" or "game/", a path suffix such as "?raw" or "#x" (not
 * removed; the TypeScript resolver does not resolve such a path, and whether the Next.js bundler does is
 * not verified), or a file whose extension is neither a source
 * extension nor listed in NON_CODE_EXTENSIONS (that fails the coverage test instead). Every chain of
 * re-exports must begin with an import of a protected module, and that import is what is checked.
 */
export function protectedImportViolations(rel: string, source: string): string[] {
  const v: string[] = [];
  const bad = (msg: string) => v.push(`${rel}: ${msg}`);
  const parsed = parseImports(source);
  const stripped = stripComments(source);
  const entry = IMPORTER_ALLOWLIST[rel];
  const inVisualLayer = rel.startsWith(VISUAL_LAYER_PREFIX);
  const who = inVisualLayer ? `only ${EXCEPTION_FILE} may (owner decision V14)` : "this file is not on the protected-module importer allowlist";

  // Same consumer lookup as the static rule below. VISUAL_CONSUMER_EXCEPTIONS is deliberately not
  // consulted for loading: the two approved exceptions are static named imports of FlightSession only.
  const consumerOf = (id: string) => Object.keys(IMPORTER_ALLOWLIST).find((k) => sameId(k.replace(/\.[cm]?[tj]sx?$/, ""), id));
  for (const lit of parsed.dynamicLiterals) {
    const t = resolveTarget(rel, lit);
    const mod = t.internal ? protectedModuleOf(t.id) : undefined;
    if (mod) bad(`dynamic loading of protected module "${mod}" is not allowed anywhere`);
    const consumer = inVisualLayer && t.internal && !mod ? consumerOf(t.id) : undefined;
    if (consumer && consumer !== rel) {
      bad(`dynamic loading of "${t.id}", an allowlisted consumer of protected modules that could pass protected names on; the approved exceptions allow a static named import only`);
    }
  }
  for (const lit of parsed.requireLiterals) {
    const t = resolveTarget(rel, lit);
    const mod = t.internal ? protectedModuleOf(t.id) : undefined;
    if (mod) bad(`require of protected module "${mod}" is not allowed anywhere`);
    const consumer = inVisualLayer && t.internal && !mod ? consumerOf(t.id) : undefined;
    if (consumer && consumer !== rel) {
      bad(`require of "${t.id}", an allowlisted consumer of protected modules that could pass protected names on; the approved exceptions allow a static named import only`);
    }
  }
  if (inVisualLayer && parsed.dynamicNonLiteral) bad("non-literal dynamic loading could reach a protected module");
  if (parsed.badSpecifiers > 0) bad("an import or re-export path could not be read as a complete string literal (malformed escape or unterminated), so it could name a protected module; rewrite in a standard form");
  if (parsed.unparsed > 0 && MENTIONS_PROTECTED.test(source)) {
    bad("could not be parsed and it mentions protected names; rewrite the imports in a standard form");
  }

  // An allowlisted file may use the names but must not hand them on.
  if (entry && EXPORT_OF_PROTECTED.some((re) => re.test(stripped))) {
    bad("exports a protected name; allowlisted files may import protected names but never re-export or pass them on");
  }
  // Namespace, barrel and destructuring access in the visual layer.
  if (inVisualLayer && rel !== EXCEPTION_FILE && rel !== SCANNER_SELF) {
    for (const [re, what] of NAME_ACCESS_HINTS) if (re.test(stripped)) bad(`${what}; ${who}`);
  }

  for (const item of parsed.imports) {
    const t = resolveTarget(rel, item.spec);
    if (!t.internal) continue;
    const mod = protectedModuleOf(t.id);
    const protectedNames = item.names.filter((n) => PROTECTED_NAMES.includes(n.name)).map((n) => n.name);

    if (mod) {
      const allowed = entry?.[mod];
      if (!allowed) {
        bad(`${item.isExport ? "re-exports from" : "imports"} protected module "${mod}"; ${who}`);
        continue;
      }
      if (item.isExport) bad(`re-exports from protected module "${mod}"; allowlisted files may import protected names but never re-export them`);
      if (item.names.length === 0) bad(`side-effect import of "${mod}"`);
      for (const n of item.names) {
        if (!allowed.includes(n.name)) bad(`"${n.name}" from "${mod}" is outside the approved names [${allowed.join(", ")}] for this file`);
      }
      continue;
    }

    // Not a protected module.
    if (inVisualLayer) {
      for (const n of protectedNames) bad(`takes protected name "${n}" from "${t.id}", not from the protected module; ${who}`);
      if (entry?.[t.id]) bad(`"${t.id}" is not an approved module`);
      // An allowlisted consumer could pass protected names on, so the visual layer may not import one,
      // except through the two exact entries in VISUAL_CONSUMER_EXCEPTIONS (exact file, module and names).
      const consumer = consumerOf(t.id);
      if (consumer && consumer !== rel) {
        const approved = Object.prototype.hasOwnProperty.call(VISUAL_CONSUMER_EXCEPTIONS, rel)
          ? Object.entries(VISUAL_CONSUMER_EXCEPTIONS[rel] ?? {}).find(([m]) => sameId(m, t.id))?.[1]
          : undefined;
        if (!approved) {
          bad(`imports "${t.id}", an allowlisted consumer of protected modules that could pass protected names on; ${who}`);
        } else {
          if (item.isExport) bad(`re-export of ${t.id}; the approved exception allows an import only`);
          if (item.names.length === 0) bad(`side-effect import of ${t.id}; the approved exception allows only [${approved.join(", ")}]`);
          for (const n of item.names) {
            if (!approved.includes(n.name)) bad(`"${n.name}" from "${t.id}" is outside the approved exception [${approved.join(", ")}] for this file`);
          }
        }
      }
      // The approved exception file may also take FlightState, as a type only.
      if (rel === EXCEPTION_FILE && t.id === "game/world3d/flight") {
        for (const n of item.names) if (EXCEPTION_TYPE_ONLY.has(n.name) && !n.isType) bad(`${n.name} must be imported as a type`);
      }
    } else if (item.isExport) {
      for (const n of protectedNames) bad(`re-exports protected name "${n}" from "${t.id}"; ${who}`);
    }
  }
  return v;
}

/**
 * Fail-closed loading rule for EVERY file under src/: a non-literal dynamic import() or require()
 * could reach any module, including a protected one or scene/, and cannot be checked statically, so
 * it is refused unless the exact file is on `allow` (NON_LITERAL_LOADING_ALLOWLIST, empty today).
 */
export function nonLiteralLoadingViolations(rel: string, source: string, allow: readonly string[] = NON_LITERAL_LOADING_ALLOWLIST): string[] {
  if (allow.includes(rel)) return [];
  const parsed = parseImports(source);
  const v: string[] = [];
  const hint = "loading must use a literal path (fail-closed; an exception needs owner review and an exact entry in NON_LITERAL_LOADING_ALLOWLIST)";
  if (parsed.dynamicNonLiteral) v.push(`${rel}: non-literal dynamic import call; ${hint}`);
  if (parsed.requireNonLiteral) v.push(`${rel}: non-literal require call; ${hint}`);
  return v;
}

/**
 * Reverse direction for one file OUTSIDE scene/ (the Temple Lab route is governed by checkFile):
 * it may not reach scene/ by a static import, a re-export, a side-effect import, a literal dynamic
 * import() or a literal require(). Non-literal loading is refused by nonLiteralLoadingViolations.
 */
export function sceneReachViolations(rel: string, source: string): string[] {
  if (rel.startsWith(`${SCENE}/`) || rel === ROUTE) return [];
  const v: string[] = [];
  const parsed = parseImports(source);
  const reach = (spec: string, how: string) => {
    const t = resolveTarget(rel, spec);
    if (t.internal && isSceneId(t.id)) v.push(`${rel}: ${how} "${spec}" reaches scene/ from outside it`);
  };
  if (parsed.badSpecifiers > 0) v.push(`${rel}: an import or re-export path could not be read as a complete string literal (malformed escape or unterminated), so it could reach scene/; rewrite in a standard form`);
  if (parsed.unparsed > 0 && /scene/i.test(source)) v.push(`${rel}: could not be parsed and it mentions scene/; rewrite the imports in a standard form`);
  for (const i of parsed.imports) reach(i.spec, i.isExport ? "re-exports from" : "imports");
  for (const lit of parsed.dynamicLiterals) reach(lit, "dynamically imports");
  for (const lit of parsed.requireLiterals) reach(lit, "requires");
  return v;
}

/** Cycles in an import graph, each as a path that returns to its first node. */
export function findCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const cycles: string[][] = [];
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (n: string) => {
    state.set(n, 1);
    stack.push(n);
    for (const m of graph.get(n) ?? []) {
      if (state.get(m) === 1) cycles.push([...stack.slice(stack.indexOf(m)), m]);
      else if (!state.has(m)) visit(m);
    }
    stack.pop();
    state.set(n, 2);
  };
  for (const n of graph.keys()) if (!state.has(n)) visit(n);
  return cycles;
}

// ---------------------------------------------------------------------------------------------
// Reading the real tree

/**
 * Source-code extensions: TypeScript and JavaScript, their JSX forms and the module-specific variants
 * (.d.ts is covered by .ts). Matched in any letter case, so a file named X.TS is scanned too.
 */
const SOURCE_EXTENSION = /\.(?:[cm]?[tj]s|[tj]sx)$/i;
/**
 * Extensions deliberately NOT scanned, because such a file cannot contain an import, a dynamic load or
 * a require: stylesheets, data, documentation, images and fonts. This list is the explicit boundary.
 * An extension that is in neither set (for example .vue, .svelte, .mdx or .wasm) is "unknown", and the
 * coverage test fails until an owner-reviewed decision adds it to one of the two.
 */
const NON_CODE_EXTENSIONS: ReadonlySet<string> = new Set([".css", ".json", ".md", ".txt", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".ico", ".woff", ".woff2", ".ttf", ".otf"]);

export type ExtensionKind = "source" | "non-code" | "unknown";
export function extensionKind(path: string): ExtensionKind {
  if (SOURCE_EXTENSION.test(path)) return "source";
  const ext = /\.[^./\\]+$/.exec(path)?.[0]?.toLowerCase();
  return ext !== undefined && NON_CODE_EXTENSIONS.has(ext) ? "non-code" : "unknown";
}

/** Every file (not directory) under dir, relative to it, with forward slashes. */
const walkFiles = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[])
    .map((p) => p.replace(/\\/g, "/"))
    .filter((p) => statSync(join(dir, p)).isFile())
    .sort();

/** Every source-code file under dir (see SOURCE_EXTENSION). */
const walk = (dir: string): string[] => walkFiles(dir).filter((p) => extensionKind(p) === "source");

const sceneFiles = walk(SCENE_DIR).map((p) => `${SCENE}/${p}`);
const routeFile = existsSync(join(SRC_DIR, ROUTE)) ? [ROUTE] : [];
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");

// ---------------------------------------------------------------------------------------------
// Tests. Sample sources are assembled from pieces so this file never contains an import-looking
// string that the scanner could mistake for a real import.

const FROM = "fr" + "om";
const IMPORT = "imp" + "ort";
const imp = (names: string, spec: string, type = false) => `${IMPORT} ${type ? "type " : ""}{ ${names} } ${FROM} ${JSON.stringify(spec)};`;
const pathFor = (sceneRel: string) => `${SCENE}/${sceneRel}`;

describe("boundary: the real scene tree (K1.9)", () => {
  it("finds the K1 files", () => {
    for (const f of ["snapshot.ts", "snapshot.test.ts", "cosmeticRng.ts", "cosmeticRng.test.ts", "boundary.test.ts", "nonInterference.test.ts"]) {
      expect(sceneFiles, f).toContain(`${SCENE}/${f}`);
    }
  });

  it("every file is classified in the manifest", () => {
    const unclassified = sceneFiles.filter((f) => classify(f) === "unclassified");
    expect(unclassified).toEqual([]);
  });

  it("no file breaks the tier, name, package or forbidden-call rules", () => {
    const violations = [...sceneFiles, ...routeFile].flatMap((f) => checkFile(f, read(f)));
    expect(violations).toEqual([]);
  });

  it("has no import cycles inside scene/", () => {
    const graph = new Map<string, string[]>();
    for (const f of sceneFiles) {
      const edges: string[] = [];
      for (const i of parseImports(read(f)).imports) {
        const t = resolveTarget(f, i.spec);
        if (!t.internal || !t.id.startsWith(SCENE + "/")) continue;
        edges.push(sceneFiles.find((s) => s.replace(/\.(tsx?)$/, "") === t.id) ?? t.id);
      }
      graph.set(f, edges);
    }
    expect(findCycles(graph)).toEqual([]);
  });

  it("only nonInterference.test.ts imports the replay and scripted-flight modules (V14)", () => {
    const offenders: string[] = [];
    for (const f of sceneFiles) {
      for (const i of parseImports(read(f)).imports) {
        const t = resolveTarget(f, i.spec);
        if (protectedModuleOf(t.id) && !f.endsWith(`/${NON_INTERFERENCE}`)) offenders.push(f);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("whole-src scan: every protected-module import under src/ is on the exact allowlist", () => {
    const all = walk(SRC_DIR);
    expect(all.length).toBeGreaterThan(50);
    expect(all).toContain(EXCEPTION_FILE);
    const violations = all.flatMap((f) => protectedImportViolations(f, readFileSync(join(SRC_DIR, f), "utf8")));
    expect(violations).toEqual([]);
  });

  it("whole-src scan: each visual-layer consumer exception is exact, exists, and is still needed", () => {
    for (const [file, mods] of Object.entries(VISUAL_CONSUMER_EXCEPTIONS)) {
      expect(existsSync(join(SRC_DIR, file)), file).toBe(true);
      const src = readFileSync(join(SRC_DIR, file), "utf8");
      const taken = parseImports(src).imports.filter((i) => Object.keys(mods).some((m) => sameId(m, resolveTarget(file, i.spec).id)));
      expect(taken.length, `${file} must import the approved module`).toBeGreaterThan(0);
      for (const i of taken) {
        expect(i.isExport, file).toBe(false);
        expect(i.names.map((n) => n.name), file).toEqual(["FlightSession"]);
      }
      // The file passes with its exception, and the same import from a neighbouring file name would fail
      expect(protectedImportViolations(file, src), file).toEqual([]);
      has2(protectedImportViolations(file.replace(/\.test\.ts$/, "Copy.test.ts"), imp("FlightSession", "../flight/session")), "allowlisted consumer");
    }
    // No other file in the visual layer imports a consumer, a FlightScene or session.test
    const consumers = Object.keys(IMPORTER_ALLOWLIST).filter((k) => !k.startsWith(VISUAL_LAYER_PREFIX)).map((k) => k.replace(/\.[cm]?[tj]sx?$/, ""));
    const offenders: string[] = [];
    for (const f of walk(SRC_DIR).filter((x) => x.startsWith(VISUAL_LAYER_PREFIX))) {
      for (const i of parseImports(readFileSync(join(SRC_DIR, f), "utf8")).imports) {
        const id = resolveTarget(f, i.spec).id;
        if (consumers.some((c) => sameId(c, id)) && !(f in VISUAL_CONSUMER_EXCEPTIONS)) offenders.push(`${f} -> ${id}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("whole-src scan: no non-literal dynamic import call or require call anywhere (fail-closed)", () => {
    const all = walk(SRC_DIR);
    expect(NON_LITERAL_LOADING_ALLOWLIST).toEqual([]);
    expect(all.flatMap((f) => nonLiteralLoadingViolations(f, readFileSync(join(SRC_DIR, f), "utf8")))).toEqual([]);
    // Every entry that is ever added must still be needed, and must be an exact existing path.
    for (const f of NON_LITERAL_LOADING_ALLOWLIST) {
      expect(existsSync(join(SRC_DIR, f)), f).toBe(true);
      expect(nonLiteralLoadingViolations(f, readFileSync(join(SRC_DIR, f), "utf8"), []).length, `${f} no longer needs its exception`).toBeGreaterThan(0);
    }
  });

  it("whole-src scan: the allowlist is exact, with no stale or missing entries", () => {
    const found = new Map<string, Set<string>>();
    for (const f of walk(SRC_DIR)) {
      for (const i of parseImports(readFileSync(join(SRC_DIR, f), "utf8")).imports) {
        const id = protectedModuleOf(resolveTarget(f, i.spec).id);
        if (id) found.set(f, (found.get(f) ?? new Set()).add(id));
      }
    }
    const actual = Object.fromEntries([...found].map(([f, mods]) => [f, [...mods].sort()]));
    const declared = Object.fromEntries(Object.entries(IMPORTER_ALLOWLIST).map(([f, mods]) => [f, Object.keys(mods).sort()]));
    expect(actual).toEqual(declared);
  });

  it("the allowlist holds exact file paths (no patterns) and the visual layer has exactly one entry", () => {
    for (const f of Object.keys(IMPORTER_ALLOWLIST)) {
      expect(/^[\w./-]+\.tsx?$/.test(f), f).toBe(true);
      expect(/[*?]/.test(f), f).toBe(false);
      expect(existsSync(join(SRC_DIR, f)), f).toBe(true);
    }
    expect(Object.keys(IMPORTER_ALLOWLIST).filter((f) => f.startsWith(VISUAL_LAYER_PREFIX))).toEqual([EXCEPTION_FILE]);
    expect(Object.keys(IMPORTER_ALLOWLIST).sort()).toEqual([
      "game/dragon/scene/nonInterference.test.ts",
      "game/flight/FlightClient.tsx",
      "game/flight/FlightScene.tsx",
      "game/flight/cameraRig.test.ts",
      "game/flight/session.test.ts",
      "game/flight/session.ts",
      "game/world3d/replay.test.ts",
    ]);
  });

  it("Classic Mode's own replay module is not a protected importer", () => {
    expect(resolveTarget("game/engine.test.ts", "./replay").id).toBe("game/replay");
    expect(PROTECTED_MODULES).not.toContain("game/replay");
    expect(protectedImportViolations("game/engine.test.ts", imp("replay", "./replay"))).toEqual([]);
  });

  it("the V14 exception file imports exactly the approved names and FlightState only as a type", () => {
    const f = `${SCENE}/${NON_INTERFERENCE}`;
    const found: Record<string, string[]> = {};
    for (const i of parseImports(read(f)).imports) {
      const t = resolveTarget(f, i.spec);
      if (t.internal && !t.id.startsWith(SCENE + "/")) {
        found[t.id] = [...(found[t.id] ?? []), ...i.names.map((n) => n.name)].sort();
        if (t.id === "game/world3d/flight") expect(i.typeOnly).toBe(true);
      }
    }
    expect(found).toEqual({
      "game/world3d/flight": ["FlightState"],
      "game/world3d/replay": ["hashHex", "replay"],
      "game/world3d/scripted": ["GOLDEN", "SCRIPTED_FLIGHTS"],
    });
  });
});

describe("boundary: nothing outside scene/ imports scene/ (reverse direction)", () => {
  const outside = walk(SRC_DIR).filter((p) => !p.startsWith(`${SCENE}/`) && p !== ROUTE);
  // Static imports, re-exports, side-effect imports, literal dynamic import() and literal require().
  const offenders = outside.filter((p) => sceneReachViolations(p, readFileSync(join(SRC_DIR, p), "utf8")).length > 0);
  const under = (prefix: string) => offenders.filter((p) => p.startsWith(prefix));

  it("scans the whole source tree", () => {
    expect(outside.length).toBeGreaterThan(20);
  });
  it("world3d/ never imports scene/", () => expect(under("game/world3d/")).toEqual([]));
  it("the rest of the dragon layer never imports scene/", () => expect(under("game/dragon/")).toEqual([]));
  it("flight/ does not import scene/ (Gate F must update this rule, with owner approval)", () => expect(under("game/flight/")).toEqual([]));
  it("Classic code never imports scene/", () => {
    expect([...under("components/game/"), ...offenders.filter((p) => /^game\/[^/]+\.tsx?$/.test(p) || p.startsWith("game/courses/"))]).toEqual([]);
  });
  it("nothing else does either", () => expect(offenders).toEqual([]));
});

describe("boundary: the checker catches violations (self-test)", () => {
  const has = (v: string[], text: string) => expect(v.join("\n")).toContain(text);

  it("accepts the approved imports", () => {
    expect(checkFile(pathFor("snapshot.ts"), imp("TICK_MS", "../../world3d/flight"))).toEqual([]);
    expect(checkFile(pathFor("fx/overSpeedStreaks.ts"), imp("FLIGHT", "../../../world3d/flight"))).toEqual([]);
    expect(checkFile(pathFor("env/theme.ts"), imp("SKINS, type SkinId", "../../skins"))).toEqual([]);
    expect(checkFile(pathFor("structure.ts"), imp("Mesh", "three"))).toEqual([]);
  });

  it("rejects a name that is not on the allowlist", () => {
    has(checkFile(pathFor("snapshot.ts"), imp("TICK_MS, FLIGHT", "../../world3d/flight")), "found FLIGHT");
  });

  it("rejects a forbidden first-party module", () => {
    has(checkFile(pathFor("snapshot.ts"), imp("FlightSession", "../../flight/session")), "forbidden");
    has(checkFile(pathFor("snapshot.ts"), imp("stepFlight", "../../world3d/flight")), "found stepFlight");
    has(checkFile(pathFor("lab/TempleLabScene.tsx"), imp("followStep", "../../follow")), "forbidden");
    has(checkFile(pathFor("snapshot.ts"), imp("x", "../../../components/game/renderer")), "forbidden");
  });

  it("keeps the engine unimportable from env/ and from the RNG", () => {
    has(checkFile(pathFor("env/templeBuild.ts"), imp("SANDBOX", "../../../world3d/world")), "not in the allowlist");
    has(checkFile(pathFor("cosmeticRng.ts"), imp("TICK_MS", "../../world3d/flight")), "not in the allowlist");
  });

  it("allows the lab-only dragon modules in lab/ and nowhere else", () => {
    expect(checkFile(pathFor("lab/TempleLabScene.tsx"), imp("Dragon", "../../Dragon"))).toEqual([]);
    has(checkFile(pathFor("env/Lighting.tsx"), imp("Dragon", "../../Dragon")), "not in the allowlist");
    has(checkFile(pathFor("fx/ContactSparks.tsx"), imp("PerfProbe", "../../DragonLabScene")), "not in the allowlist");
  });

  it("enforces tier order and keeps lab/ unreachable from other tiers", () => {
    has(checkFile(pathFor("snapshot.ts"), imp("useOwned", "./useOwned")), "higher tiers may not be imported");
    has(checkFile(pathFor("env/Mist.tsx"), imp("TempleLabScene", "../lab/TempleLabScene")), "higher tiers may not be imported");
    expect(checkFile(pathFor("lab/TempleLabClient.tsx"), imp("budget", "../budget"))).toEqual([]);
  });

  it("restricts third-party packages by tier and name", () => {
    has(checkFile(pathFor("snapshot.ts"), imp("Vector3", "three")), 'package "three" is not allowed');
    has(checkFile(pathFor("structure.ts"), imp("useFrame", "@react-three/fiber")), "not allowed");
    has(checkFile(pathFor("env/Mist.tsx"), imp("Sparkles", "@react-three/drei")), "not allowed");
    expect(checkFile(pathFor("env/Embers.tsx"), imp("Sparkles", "@react-three/drei"))).toEqual([]);
    has(checkFile(pathFor("env/Embers.tsx"), imp("Sparkles, Float", "@react-three/drei")), "found Float");
    has(checkFile(pathFor("snapshot.ts"), imp("x", "node:fs")), "not allowed");
  });

  it("allows the test-only exception in exactly one file, and FlightState only as a type", () => {
    const ok = [imp("replay, hashHex", "../../world3d/replay"), imp("SCRIPTED_FLIGHTS, GOLDEN", "../../world3d/scripted"), imp("FlightState", "../../world3d/flight", true)].join("\n");
    expect(checkFile(pathFor(NON_INTERFERENCE), ok)).toEqual([]);
    has(checkFile(pathFor(NON_INTERFERENCE), imp("FlightState", "../../world3d/flight")), "must be imported as a type");
    has(checkFile(pathFor(NON_INTERFERENCE), imp("stepFlight", "../../world3d/flight")), "found stepFlight");
    has(checkFile(pathFor(NON_INTERFERENCE), imp("createFlight", "../../world3d/replay")), "found createFlight");
    has(checkFile(pathFor("snapshot.test.ts"), imp("replay", "../../world3d/replay")), "V14");
    has(checkFile(pathFor("snapshot.ts"), imp("GOLDEN", "../../world3d/scripted")), "V14");
    has(checkFile(pathFor("cosmeticRng.test.ts"), imp("SCRIPTED_FLIGHTS", "../../world3d/scripted")), "V14");
  });

  it("rejects Math.random and Date in production code, but not in comments or tests", () => {
    const rnd = "Math" + ".random()";
    const date = "Da" + "te.now()";
    has(checkFile(pathFor("snapshot.ts"), `const a = ${rnd};`), "Math.random");
    has(checkFile(pathFor("snapshot.ts"), `const a = ${date};`), "Date");
    expect(checkFile(pathFor("snapshot.ts"), `// uses ${rnd} and ${date}\n/* ${rnd} */ const a = 1;`)).toEqual([]);
    expect(checkFile(pathFor("snapshot.test.ts"), `const a = ${rnd};`)).toEqual([]);
  });

  it("rejects require calls, stray dynamic loading and production imports of tests", () => {
    const req = "req" + "uire";
    const dyn = (spec: string) => `const m = ${IMPORT}(${JSON.stringify(spec)});`;
    has(checkFile(pathFor("snapshot.ts"), `const a = ${req}("x");`), "require calls");
    has(checkFile(pathFor("snapshot.ts"), dyn("./cosmeticRng")), "only allowed inside lab/");
    expect(checkFile(pathFor("lab/TempleLabClient.tsx"), dyn("./TempleLabScene"))).toEqual([]);
    has(checkFile(pathFor("lab/TempleLabClient.tsx"), dyn("../snapshot")), "only allowed inside lab/");
    has(checkFile(pathFor("lab/TempleLabClient.tsx"), `const m = ${IMPORT}(name);`), "literal path");
    has(checkFile(pathFor("snapshot.ts"), imp("x", "./snapshot.test")), "imports a test file");
  });

  it("reads dynamic loading correctly (literal, non-literal, permitted, forbidden)", () => {
    const dyn = (arg: string) => `const m = ${IMPORT}(${arg});`;
    const lit = (src: string) => parseImports(src).dynamicLiterals;
    const nonLit = (src: string) => parseImports(src).dynamicNonLiteral;
    // Literal forms
    expect(lit(dyn('"./TempleLabScene"'))).toEqual(["./TempleLabScene"]);
    expect(lit(dyn("'./TempleLabScene'"))).toEqual(["./TempleLabScene"]);
    expect(lit(dyn("`./TempleLabScene`"))).toEqual(["./TempleLabScene"]);
    expect(lit(`const m = ${IMPORT} ( "./TempleLabScene" );`)).toEqual(["./TempleLabScene"]);
    expect(lit(dyn('"./TempleLabScene", { with: { type: "json" } }'))).toEqual(["./TempleLabScene"]);
    expect(nonLit(dyn('"./TempleLabScene"'))).toBe(false);
    // Non-literal forms
    for (const arg of ["modulePath", '"./a" + name', "`./a/${name}`", "cond ? \"./a\" : \"./b\"", "String(x)"]) {
      expect(nonLit(dyn(arg)), arg).toBe(true);
      expect(lit(dyn(arg)), arg).toEqual([]);
    }
    // Mixed: one literal and one variable is still non-literal
    expect(nonLit(`${dyn('"./a"')}\n${dyn("x")}`)).toBe(true);
    // A static import is not dynamic loading
    expect(nonLit(imp("a", "./a"))).toBe(false);

    const lab = "lab/TempleLabClient.tsx";
    // Permitted: literal path inside lab/, to a classified module
    expect(checkFile(pathFor(lab), dyn('"./TempleLabScene"'))).toEqual([]);
    expect(checkFile(pathFor(lab), dyn("`./TempleLabScene`"))).toEqual([]);
    expect(checkFile(pathFor(lab), dyn('"./TempleLabScene.tsx"'))).toEqual([]);
    // Forbidden targets
    has(checkFile(pathFor(lab), dyn('"../snapshot"')), "only allowed inside lab/");
    has(checkFile(pathFor(lab), dyn('"../../../flight/session"')), "only allowed inside lab/");
    has(checkFile(pathFor(lab), dyn('"../../Dragon"')), "only allowed inside lab/");
    has(checkFile(pathFor(lab), dyn('"three"')), "only allowed inside lab/");
    has(checkFile(pathFor(lab), dyn('"./TempleLabScene.test"')), "test file");
    has(checkFile(pathFor(lab), dyn('"./TempleLabScene.test.tsx"')), "test file");
    has(checkFile(pathFor(lab), dyn('"./Unlisted"')), "not a classified scene module");
    // Forbidden places and forms
    has(checkFile(pathFor("snapshot.ts"), dyn('"./lab/TempleLabScene"')), "only allowed inside lab/");
    has(checkFile(pathFor("env/Mist.tsx"), dyn("`./Embers`")), "only allowed inside lab/");
    has(checkFile(pathFor(lab), dyn("modulePath")), "literal path");
    has(checkFile(pathFor(lab), dyn("`./${name}`")), "literal path");
  });

  it("reads every import and re-export form without missing a name or module", () => {
    const names = (src: string) => parseImports(src).imports.map((i) => [i.spec, i.names.map((n) => `${n.isType ? "type " : ""}${n.name}`).sort(), i.typeOnly] as const);

    // Default + namespace (this form used to lose the default name)
    expect(names(`${IMPORT} Foo, * as ns ${FROM} "m";`)).toEqual([["m", ["*", "default"], false]]);
    // Default + named, named + type modifier
    expect(names(`${IMPORT} Foo, { a, type B } ${FROM} "m";`)).toEqual([["m", ["a", "default", "type B"], false]]);
    // Named only, namespace only, default only
    expect(names(`${IMPORT} { a, b as c } ${FROM} "m";`)).toEqual([["m", ["a", "b"], false]]);
    expect(names(`${IMPORT} * as ns ${FROM} "m";`)).toEqual([["m", ["*"], false]]);
    expect(names(`${IMPORT} Foo ${FROM} "m";`)).toEqual([["m", ["default"], false]]);
    // Side-effect
    expect(names(`${IMPORT} "m";`)).toEqual([["m", [], false]]);
    expect(names(`${IMPORT}'m';`)).toEqual([["m", [], false]]);
    // Type-only and mixed
    expect(names(`${IMPORT} type { A, B } ${FROM} "m";`)).toEqual([["m", ["type A", "type B"], true]]);
    expect(names(`${IMPORT} type Foo ${FROM} "m";`)).toEqual([["m", ["type default"], true]]);
    expect(names(`${IMPORT} { type A, b } ${FROM} "m";`)).toEqual([["m", ["b", "type A"], false]]);
    expect(names(`${IMPORT} { type A, type B } ${FROM} "m";`)).toEqual([["m", ["type A", "type B"], true]]);
    // Re-exports
    expect(names(`export * ${FROM} "m";`)).toEqual([["m", ["*"], false]]);
    expect(names(`export * as ns ${FROM} "m";`)).toEqual([["m", ["*"], false]]);
    expect(names(`export { a, b as c } ${FROM} "m";`)).toEqual([["m", ["a", "b"], false]]);
    expect(names(`export { default } ${FROM} "m";`)).toEqual([["m", ["default"], false]]);
    expect(names(`export type { A } ${FROM} "m";`)).toEqual([["m", ["type A"], true]]);
    // Multi-line, CRLF, and several statements in one file
    expect(names(`${IMPORT} {\r\n  a,\r\n  b,\r\n} ${FROM} "m";\r\n${IMPORT} "n";`).map((r) => r[0])).toEqual(["m", "n"]);
    // Comments are ignored, and do not hide a real statement after them
    expect(names(`// ${IMPORT} { x } ${FROM} "c";\n/* ${IMPORT} "d"; */\n${IMPORT} { a } ${FROM} "m";`)).toEqual([["m", ["a"], false]]);
    // Nothing unparsed in any of the above
    expect(parseImports(`${IMPORT} Foo, * as ns ${FROM} "m";\nexport * ${FROM} "n";\n${IMPORT} "o";`).unparsed).toBe(0);
  });

  it("flags unapproved names in every import form", () => {
    const mod = "../../world3d/flight";
    const file = pathFor("snapshot.ts");
    has(checkFile(file, `${IMPORT} Foo, * as ns ${FROM} "${mod}";`), "found *, default");
    has(checkFile(file, `${IMPORT} Foo, { TICK_MS } ${FROM} "${mod}";`), "found default");
    has(checkFile(file, `${IMPORT} * as flight ${FROM} "${mod}";`), "found *");
    has(checkFile(file, `${IMPORT} flight ${FROM} "${mod}";`), "found default");
    has(checkFile(file, `${IMPORT} "${mod}";`), "side-effect");
    has(checkFile(file, `export * ${FROM} "${mod}";`), "found *");
    has(checkFile(file, `export { stepFlight } ${FROM} "${mod}";`), "found stepFlight");
    has(checkFile(file, `export { stepFlight as TICK_MS } ${FROM} "${mod}";`), "found stepFlight");
    has(checkFile(file, imp("type FlightState", mod)), "found FlightState");
    has(checkFile(file, imp("TICK_MS, type FlightState", mod)), "found FlightState");
    has(checkFile(file, imp("FlightState", mod, true)), "found FlightState");
    has(checkFile(file, `export * ${FROM} "../../flight/session";`), "forbidden");
    has(checkFile(file, `${IMPORT} "../../flight/session";`), "forbidden");
    expect(checkFile(file, imp("TICK_MS", mod))).toEqual([]);
    expect(checkFile(file, `export { TICK_MS } ${FROM} "${mod}";`)).toEqual([]);
  });

  it("fails loudly on an import statement it cannot parse", () => {
    const odd = `${IMPORT} Foo, Bar ${FROM} "../../flight/session";`; // not valid TypeScript, still must not pass
    expect(parseImports(odd).unparsed).toBe(1);
    has(checkFile(pathFor("snapshot.ts"), odd), "could not be parsed");
    const odd2 = `${IMPORT} { a ${FROM} "x";`;
    has(checkFile(pathFor("snapshot.ts"), odd2), "could not be parsed");
    expect(parseImports(`const a = 1;\n${IMPORT}.meta.url;`).unparsed).toBe(0);
    expect(parseImports(`${IMPORT}("./a");`).unparsed).toBe(0);
  });

  it("blocks production imports of test files in every spelling", () => {
    const prod = pathFor("snapshot.ts");
    const aliasBase = `@/${SCENE}`;
    const specs = [
      "./snapshot.test",
      "./snapshot.test.ts",
      "./snapshot.test.tsx",
      "./snapshot.test.js",
      "./snapshot.test.mts",
      "./snapshot.spec",
      "./snapshot.spec.ts",
      "./fx/../snapshot.test",
      "../scene/snapshot.test.ts",
      "./boundary.test",
      "./nonInterference.test.ts",
      "./__tests__/anything",
      `${aliasBase}/snapshot.test`,
      `${aliasBase}/snapshot.test.ts`,
      `${aliasBase}/snapshot.test.tsx`,
      `${aliasBase}/fx/pool.test`,
    ];
    for (const spec of specs) {
      has(checkFile(prod, imp("x", spec)), "test file");
      has(checkFile(pathFor("lab/TempleLabScene.tsx"), imp("x", spec.startsWith(".") ? "." + spec : spec)), "test file");
    }
    // Other spellings of the same import forms
    has(checkFile(prod, `${IMPORT} * as t ${FROM} "./snapshot.test.ts";`), "test file");
    has(checkFile(prod, `export * ${FROM} "./snapshot.test";`), "test file");
    has(checkFile(prod, `${IMPORT} "./snapshot.test.tsx";`), "test file");
    // A test may import its own module, and a test file name is recognised only by its suffix
    expect(checkFile(pathFor("snapshot.test.ts"), imp("writeSnapshot", "./snapshot"))).toEqual([]);
    expect(isTestTarget(`${SCENE}/snapshot`)).toBe(false);
    expect(isTestTarget(`${SCENE}/contest`)).toBe(false);
    expect(isTestTarget(`${SCENE}/latest/x`)).toBe(false);
    expect(isTestTarget(`${SCENE}/snapshot.test`)).toBe(true);
    expect(isTestTarget(`${SCENE}/a.spec`)).toBe(true);
  });

  const GOOD_EXCEPTION_SRC = [imp("replay, hashHex", "../../world3d/replay"), imp("SCRIPTED_FLIGHTS, GOLDEN", "../../world3d/scripted"), imp("FlightState", "../../world3d/flight", true)].join("\n");

  it("allowlist: every existing legitimate importer passes with its exact names", () => {
    const relTo = (from: string, mod: string) => {
      const r = posix.relative(posix.dirname(from), mod);
      return r.startsWith(".") ? r : `./${r}`;
    };
    for (const [file, mods] of Object.entries(IMPORTER_ALLOWLIST)) {
      const src = Object.entries(mods)
        .map(([mod, names]) => imp(names.join(", "), relTo(file, mod)))
        .join("\n");
      expect(protectedImportViolations(file, src), file).toEqual([]);
      // The same file asking for one extra name, or the whole namespace, fails.
      for (const [mod, names] of Object.entries(mods)) {
        has(protectedImportViolations(file, imp([...names, "extraName"].join(", "), relTo(file, mod))), "extraName");
        has(protectedImportViolations(file, `${IMPORT} * as all ${FROM} "${relTo(file, mod)}";`), "outside the approved names");
        has(protectedImportViolations(file, `${IMPORT} "${relTo(file, mod)}";`), "side-effect");
        // A strict subset is fine.
        if (names.length > 1) expect(protectedImportViolations(file, imp(names[0] ?? "", relTo(file, mod))), file).toEqual([]);
      }
    }
    // The six engine-side entries, spelled out: the exact names that make them legitimate.
    const V2ALL = ["GOLDEN", "GOLDEN_V2", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2"];
    expect(IMPORTER_ALLOWLIST["game/flight/FlightClient.tsx"]).toEqual({ "game/world3d/replay": ["hashHex", "replay"], "game/world3d/scripted": V2ALL });
    expect(IMPORTER_ALLOWLIST["game/flight/FlightScene.tsx"]).toEqual({ "game/world3d/replay": ["logSetup"] });
    expect(IMPORTER_ALLOWLIST["game/flight/session.ts"]).toEqual({ "game/world3d/replay": ["logSetup"] });
    expect(IMPORTER_ALLOWLIST["game/flight/cameraRig.test.ts"]).toEqual({ "game/world3d/scripted": ["SCRIPTED_FLIGHTS_V2"] });
    expect(IMPORTER_ALLOWLIST["game/flight/session.test.ts"]).toEqual({ "game/world3d/replay": ["replay"], "game/world3d/scripted": ["SCRIPTED_FLIGHTS_V2"] });
    expect(IMPORTER_ALLOWLIST["game/world3d/replay.test.ts"]).toEqual({ "game/world3d/replay": ["hashHex", "replay", "validateLog"], "game/world3d/scripted": V2ALL });
    // Exact entries only: protected modules as keys, plain identifiers as names, no wildcard or pattern
    for (const [file, mods] of Object.entries(IMPORTER_ALLOWLIST)) {
      expect(file.includes("*"), file).toBe(false);
      for (const [mod, names] of Object.entries(mods)) {
        expect(PROTECTED_MODULES, `${file}: ${mod}`).toContain(mod);
        for (const n of names) expect(/^[A-Za-z_$][\w$]*$/.test(n), `${file}: ${n}`).toBe(true);
      }
    }
    // Each newly listed file passes with its approved names and fails with anything else
    const here = (f: string, mod: string) => relTo(f, mod);
    for (const f of ["game/flight/FlightScene.tsx", "game/flight/session.ts"]) {
      expect(protectedImportViolations(f, imp("logSetup", here(f, "game/world3d/replay"))), f).toEqual([]);
      has(protectedImportViolations(f, imp("replay", here(f, "game/world3d/replay"))), "outside the approved names");
      has(protectedImportViolations(f, imp("SCRIPTED_FLIGHTS_V2", here(f, "game/world3d/scripted"))), "not on the protected-module importer allowlist");
    }
    expect(protectedImportViolations("game/flight/cameraRig.test.ts", imp("SCRIPTED_FLIGHTS_V2", "../world3d/scripted"))).toEqual([]);
    expect(protectedImportViolations("game/flight/session.test.ts", `${imp("replay", "../world3d/replay")}\n${imp("SCRIPTED_FLIGHTS_V2", "../world3d/scripted")}`)).toEqual([]);
  });

  it("allowlist: an importer that is not listed fails, wherever it is outside the visual layer", () => {
    const src = imp("replay", "@/game/world3d/replay");
    for (const f of ["game/flight/FlightHud.tsx", "game/flight/sessionHelpers.ts", "game/flight/FlightScene.test.tsx", "game/flight/cameraRig.ts", "game/other/FlightScene.tsx", "game/other/session.ts", "game/world3d/flight.test.ts", "game/world3d/world.ts", "game/engine.ts", "components/game/Anything.tsx", "app/flight/page.tsx", "lib/util.ts", "game/flight/NewFlightClient.tsx", "game/flight/FlightClient.test.tsx"]) {
      has(protectedImportViolations(f, src), "not on the protected-module importer allowlist");
    }
    // Both modules, and every import form
    has(protectedImportViolations("game/flight/Extra.ts", imp("GOLDEN", "../world3d/scripted")), "not on the protected-module importer allowlist");
    has(protectedImportViolations("game/flight/Extra.ts", `export * ${FROM} "../world3d/replay";`), "re-exports from protected module");
    has(protectedImportViolations("game/flight/Extra.ts", `${IMPORT} "../world3d/scripted";`), "not on the protected-module importer allowlist");
    has(protectedImportViolations("game/flight/Extra.ts", imp("x", "@/game/world3d/replay")), "not on the protected-module importer allowlist");
    // A listed file may not use a module or a name it was not listed for
    has(protectedImportViolations("game/flight/session.test.ts", imp("GOLDEN", "../world3d/scripted")), "outside the approved names");
    has(protectedImportViolations("game/flight/session.test.ts", imp("SCRIPTED_FLIGHTS", "../world3d/scripted")), "outside the approved names");
    has(protectedImportViolations("game/flight/cameraRig.test.ts", imp("replay", "../world3d/replay")), "not on the protected-module importer allowlist");
    has(protectedImportViolations("game/flight/cameraRig.test.ts", imp("GOLDEN_V2", "../world3d/scripted")), "outside the approved names");
    has(protectedImportViolations("game/flight/FlightScene.tsx", imp("logSetup, hashHex", "../world3d/replay")), "outside the approved names");
    // A listed path in another folder is a different file
    has(protectedImportViolations("game/other/FlightClient.tsx", imp("replay", "../world3d/replay")), "not on the protected-module importer allowlist");
  });

  it("V14: the approved file works only at its exact path, with exactly the approved imports", () => {
    expect(protectedImportViolations(EXCEPTION_FILE, GOOD_EXCEPTION_SRC)).toEqual([]);
    expect(checkFile(EXCEPTION_FILE, GOOD_EXCEPTION_SRC)).toEqual([]);
    expect(protectedImportViolations(EXCEPTION_FILE, imp("replay", "../../world3d/replay"))).toEqual([]); // a subset is fine
    expect(EXCEPTION).toEqual({
      "game/world3d/replay": ["replay", "hashHex"],
      "game/world3d/scripted": ["SCRIPTED_FLIGHTS", "GOLDEN"],
      "game/world3d/flight": ["FlightState"],
    });
    expect(IMPORTER_ALLOWLIST[EXCEPTION_FILE]).toEqual({ "game/world3d/replay": ["replay", "hashHex"], "game/world3d/scripted": ["SCRIPTED_FLIGHTS", "GOLDEN"] });
    // V14 is not widened: the V2 names and logSetup are not approved for the visual layer
    for (const n of ["GOLDEN_V2", "SCRIPTED_FLIGHTS_V2", "logSetup", "validateLog"]) {
      expect(Object.values(EXCEPTION).flat(), n).not.toContain(n);
      expect(Object.values(IMPORTER_ALLOWLIST[EXCEPTION_FILE] ?? {}).flat(), n).not.toContain(n);
    }
    has(protectedImportViolations(EXCEPTION_FILE, imp("GOLDEN_V2", "../../world3d/scripted")), "outside the approved names");
    has(protectedImportViolations(EXCEPTION_FILE, imp("SCRIPTED_FLIGHTS_V2", "../../world3d/scripted")), "outside the approved names");
    has(protectedImportViolations(EXCEPTION_FILE, imp("logSetup", "../../world3d/replay")), "outside the approved names");
    expect(PROTECTED_NAMES).toEqual(["replay", "hashHex", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2", "GOLDEN", "GOLDEN_V2"]);
    expect(EXCEPTION_FILE).toBe("game/dragon/scene/nonInterference.test.ts");
    expect([...PROTECTED_MODULES].sort()).toEqual(["game/world3d/replay", "game/world3d/scripted"]);
    // Same file name anywhere else gets nothing, even in the visual layer
    for (const [f, spec] of [
      ["game/dragon/scene/lab/nonInterference.test.ts", "../../../world3d/replay"],
      ["game/dragon/nonInterference.test.ts", "../world3d/replay"],
      ["game/dragon/scene/nonInterference.test.tsx", "../../world3d/replay"],
      ["game/dragon/scene/NonInterference.test.ts", "../../world3d/replay"],
      ["game/world3d/nonInterference.test.ts", "./replay"],
    ] as const) {
      has(protectedImportViolations(f, imp("replay", spec)), f.startsWith("game/dragon/") ? "only game/dragon/scene/nonInterference.test.ts may" : "importer allowlist");
    }
  });

  it("V14: the exception cannot be widened to more names, modules or forms, or used by production code", () => {
    const viol = (src: string) => protectedImportViolations(EXCEPTION_FILE, src);
    has(viol(imp("replay, validateLog", "../../world3d/replay")), "validateLog");
    has(viol(imp("createFlight", "../../world3d/replay")), "createFlight");
    has(viol(imp("SCRIPTED_FLIGHTS, SCRIPTED", "../../world3d/scripted")), "outside the approved");
    has(viol(`${IMPORT} * as r ${FROM} "../../world3d/replay";`), "outside the approved");
    has(viol(`${IMPORT} r ${FROM} "../../world3d/scripted";`), "outside the approved");
    has(viol(`${IMPORT} "../../world3d/replay";`), "side-effect");
    has(viol(imp("FlightState", "../../world3d/flight")), "must be imported as a type");
    has(viol(`export { replay, validateLog } ${FROM} "../../world3d/replay";`), "validateLog");
    has(viol(`const m = ${IMPORT}("../../world3d/replay");`), "dynamic loading of protected module");
    has(viol(imp("GOLDEN", "./barrel")), 'protected name "GOLDEN"');
    // The whole-file check refuses names and modules beyond the exception as well
    has(checkFile(EXCEPTION_FILE, imp("stepFlight", "../../world3d/flight")), "found stepFlight");
    has(checkFile(EXCEPTION_FILE, imp("createFlight", "../../world3d/replay")), "found createFlight");
    has(checkFile(EXCEPTION_FILE, imp("SANDBOX", "../../world3d/world")), "not in the allowlist");
    has(checkFile(EXCEPTION_FILE, imp("PerfProbe", "../../DragonLabScene")), "not in the allowlist");
    // Production code and other tests in scene/ cannot use it
    for (const f of ["snapshot.ts", "cosmeticRng.ts", "snapshot.test.ts", "cosmeticRng.test.ts", "boundary.test.ts", "env/theme.ts", "env/Mist.tsx", "fx/ContactSparks.tsx", "budget.ts", "lab/TempleLabScene.tsx"]) {
      const rel = pathFor(f);
      const depth = "../".repeat(f.split("/").length + 1);
      const src = [imp("replay", `${depth}world3d/replay`), imp("GOLDEN", `${depth}world3d/scripted`)].join("\n");
      has(protectedImportViolations(rel, src), "only game/dragon/scene/nonInterference.test.ts may");
      expect(checkFile(rel, src).length, rel).toBeGreaterThan(0);
    }
  });

  it("an unauthorized importer elsewhere inside game/dragon/ fails", () => {
    for (const f of ["game/dragon/Dragon.tsx", "game/dragon/DragonLabClient.tsx", "game/dragon/follow.ts", "game/dragon/quality.ts", "game/dragon/scene/snapshot.ts", "game/dragon/scene/lab/TempleLabScene.tsx"]) {
      const up = "../".repeat(f.split("/").length - 2);
      has(protectedImportViolations(f, imp("replay", `${up}world3d/replay`)), "only game/dragon/scene/nonInterference.test.ts may");
      has(protectedImportViolations(f, imp("SCRIPTED_FLIGHTS", `${up}world3d/scripted`)), "only game/dragon/scene/nonInterference.test.ts may");
    }
  });

  it("re-exports, side-effect imports, dynamic imports and require cannot bypass the rule", () => {
    const vis = pathFor("snapshot.ts");
    const out = "game/flight/Unlisted.ts";
    for (const f of [vis, out]) {
      const up = f === vis ? "../../" : "../";
      has(protectedImportViolations(f, `export * ${FROM} "${up}world3d/scripted";`), "re-exports from protected module");
      has(protectedImportViolations(f, `export { replay } ${FROM} "${up}world3d/replay";`), "re-exports from protected module");
      has(protectedImportViolations(f, `export * as r ${FROM} "${up}world3d/replay";`), "re-exports from protected module");
      has(protectedImportViolations(f, `${IMPORT} "${up}world3d/scripted";`), "protected module");
      has(protectedImportViolations(f, `const m = ${IMPORT}("${up}world3d/scripted");`), "dynamic loading of protected module");
      has(protectedImportViolations(f, `const m = ${IMPORT}(\`${up}world3d/replay\`);`), "dynamic loading of protected module");
      has(protectedImportViolations(f, `const m = ${IMPORT}("${up}world3d/replay", { with: {} });`), "dynamic loading of protected module");
      has(protectedImportViolations(f, `const m = ${"req" + "uire"}("${up}world3d/replay");`), "require of protected module");
      has(protectedImportViolations(f, `${IMPORT} type { FlightLog } ${FROM} "${up}world3d/replay";`), "protected module");
    }
    // Non-literal dynamic loading is refused where it can matter most, and parse failures fail loudly
    has(protectedImportViolations(vis, `const m = ${IMPORT}(name);`), "non-literal dynamic");
    has(protectedImportViolations(out, `${IMPORT} replay, Foo ${FROM} "../world3d/replay";`), "could not be parsed");
    expect(protectedImportViolations(out, `const m = ${IMPORT}(name);`)).toEqual([]); // documented limit: not followed outside the visual layer
    // Allowlisted files are not exempt from the dynamic rule
    has(protectedImportViolations("game/flight/FlightClient.tsx", `const m = ${IMPORT}("../world3d/replay");`), "dynamic loading of protected module");
  });

  it("a barrel file cannot launder protected names into the visual layer", () => {
    const vis = pathFor("env/theme.ts");
    has(protectedImportViolations(vis, imp("GOLDEN", "./barrel")), 'takes protected name "GOLDEN"');
    has(protectedImportViolations(vis, imp("replay, hashHex", "../barrel")), 'protected name "replay"');
    has(protectedImportViolations(vis, `export { hashHex } ${FROM} "../barrel";`), 'protected name "hashHex"');
    has(protectedImportViolations(vis, `${IMPORT} Foo, { SCRIPTED_FLIGHTS } ${FROM} "@/game/anything";`), 'protected name "SCRIPTED_FLIGHTS"');
    has(protectedImportViolations("game/dragon/barrel.ts", `export { replay } ${FROM} "../world3d/replay";`), "re-exports from protected module");
    // The exception file itself must also take them only from the protected modules
    has(protectedImportViolations(EXCEPTION_FILE, imp("replay", "./barrel")), 'protected name "replay"');
    // Outside the visual layer a barrel is caught where it re-exports a protected name or imports the module
    has(protectedImportViolations("game/flight/barrel.ts", `export { replay } ${FROM} "./other";`), 're-exports protected name "replay"');
    has(protectedImportViolations("game/flight/barrel.ts", `export { replay } ${FROM} "../world3d/replay";`), "re-exports from protected module");
    // Same-named exports used as ordinary imports outside the visual layer are not flagged (Classic Mode)
    expect(protectedImportViolations("game/engine.test.ts", imp("replay", "./replay"))).toEqual([]);
    expect(protectedImportViolations("game/flight/Other.ts", imp("replay", "./helpers"))).toEqual([]);
    // Ordinary imports are unaffected everywhere
    expect(protectedImportViolations(pathFor("snapshot.ts"), imp("TICK_MS", "../../world3d/flight"))).toEqual([]);
    expect(protectedImportViolations(pathFor("snapshot.ts"), imp("writeSnapshot", "./snapshot"))).toEqual([]);
  });

  it("reverse direction: files outside scene/ cannot reach it by a literal dynamic import call or require call", () => {
    const outsideFiles = ["game/world3d/x.ts", "game/flight/FlightClient.tsx", "components/game/Z.tsx", "game/dragon/Dragon.tsx", "app/p/page.tsx", "lib/a.ts", "game/engine.test.ts"];
    const forms = (spec: string): Record<string, string> => ({
      "static": imp("x", spec),
      "re-export": `export { x } ${FROM} ${JSON.stringify(spec)};`,
      "export all": `export * ${FROM} ${JSON.stringify(spec)};`,
      "side-effect": `${IMPORT} ${JSON.stringify(spec)};`,
      "dynamic, double quotes": `const m = ${IMPORT}(${JSON.stringify(spec)});`,
      "dynamic, single quotes": `const m = ${IMPORT}('${spec}');`,
      "dynamic, backticks": `const m = ${IMPORT}(\`${spec}\`);`,
      "dynamic, with options": `const m = ${IMPORT}(${JSON.stringify(spec)}, { with: {} });`,
      "dynamic, inside next/dynamic": `const C = dynamic(() => ${IMPORT}(${JSON.stringify(spec)}), { ssr: false });`,
      "dynamic, awaited": `const { a } = await ${IMPORT}(${JSON.stringify(spec)});`,
      "require": `const m = ${"req" + "uire"}(${JSON.stringify(spec)});`,
      "require, backticks": `const m = ${"req" + "uire"}(\`${spec}\`);`,
    });
    for (const f of outsideFiles) {
      for (const spec of ["@/game/dragon/scene/snapshot", "@/game/dragon/scene/lab/TempleLabClient", "@/game/dragon/scene", "src/game/dragon/scene/snapshot", "@/Game/Dragon/Scene/snapshot", "@/game/dragon/scene/", "@/game/dragon/./scene/snapshot", "@/game/dragon/other/../scene/snapshot"]) {
        for (const [form, src] of Object.entries(forms(spec))) {
          expect(sceneReachViolations(f, src).length, `${f} | ${form} | ${spec}`).toBeGreaterThan(0);
        }
      }
    }
    // Two slashes in a row inside a string hide the rest of the line from the comment stripper; those forms still fail
    for (const src of [imp("x", "@/game/dragon//scene/snapshot"), `export * ${FROM} "@/game/dragon/scene//snapshot";`, `${IMPORT} "@/game/dragon//scene/a";`, `const m = ${IMPORT}("@/game/dragon//scene/a");`, `const m = ${"req" + "uire"}("@/game/dragon//scene/a");`]) {
      const found = [...sceneReachViolations("game/flight/X.tsx", src), ...nonLiteralLoadingViolations("game/flight/X.tsx", src)];
      expect(found.length, src).toBeGreaterThan(0);
    }
    // Relative spellings, from where a relative path can actually reach scene/
    has(sceneReachViolations("game/dragon/Dragon.tsx", `const m = ${IMPORT}("./scene/snapshot");`), "reaches scene/");
    has(sceneReachViolations("game/flight/X.tsx", `const m = ${IMPORT}("../dragon/scene/lab/TempleLabClient");`), "reaches scene/");
    has(sceneReachViolations("game/flight/X.tsx", `const m = ${"req" + "uire"}("../dragon/scene/snapshot.ts");`), "reaches scene/");
    // Ordinary loading elsewhere is not affected
    expect(sceneReachViolations("game/flight/FlightClient.tsx", `const S = dynamic(() => ${IMPORT}("./FlightScene"), { ssr: false });`)).toEqual([]);
    expect(sceneReachViolations("game/dragon/DragonLabClient.tsx", `const S = dynamic(() => ${IMPORT}("./DragonLabScene"), { ssr: false });`)).toEqual([]);
    expect(sceneReachViolations("game/dragon/Dragon.tsx", `const m = ${"req" + "uire"}("./quality");`)).toEqual([]);
    expect(sceneReachViolations("game/dragon/scenery.ts", imp("x", "./scenery2"))).toEqual([]); // a sibling name that merely starts with "scene"
    expect(sceneReachViolations("game/dragon/Dragon.tsx", imp("x", "@/game/dragon/sceneStuff/a"))).toEqual([]);
    // Files inside scene/ and the Temple Lab route are governed by checkFile, not by this rule
    expect(sceneReachViolations(pathFor("snapshot.ts"), imp("x", "./cosmeticRng"))).toEqual([]);
    expect(sceneReachViolations(ROUTE, imp("x", "@/game/dragon/scene/lab/TempleLabClient"))).toEqual([]);
    has(checkFile(ROUTE, `const m = ${IMPORT}("@/game/dragon/scene/lab/TempleLabClient");`), "only allowed inside lab/");
  });

  it("fail-closed: non-literal dynamic import calls and require calls are refused in every file, with exact exceptions only", () => {
    const dyn = (arg: string) => `const m = ${IMPORT}(${arg});`;
    const req = (arg: string) => `const m = ${"req" + "uire"}(${arg});`;
    const files = ["game/flight/X.ts", "game/world3d/y.tsx", "components/game/Z.tsx", "app/p/page.tsx", "lib/a.ts", "game/engine.test.ts", pathFor("snapshot.ts"), pathFor("lab/TempleLabClient.tsx"), pathFor("snapshot.test.ts"), ROUTE];
    for (const f of files) {
      for (const arg of ["modulePath", '"./a" + name', "`./a/${name}`", 'cond ? "./a" : "./b"', "String(x)", "...args", "(await get())"]) {
        has(nonLiteralLoadingViolations(f, dyn(arg)), "non-literal dynamic import call");
        has(nonLiteralLoadingViolations(f, req(arg)), "non-literal require call");
      }
      // Literals are fine for this rule (other rules decide where they may point)
      expect(nonLiteralLoadingViolations(f, dyn('"./a"')), f).toEqual([]);
      expect(nonLiteralLoadingViolations(f, dyn("`./a`")), f).toEqual([]);
      expect(nonLiteralLoadingViolations(f, req('"./a"')), f).toEqual([]);
    }
    // A mix is still refused, even when a literal comes first
    has(nonLiteralLoadingViolations("game/flight/X.ts", `${dyn('"./a"')}\n${dyn("x")}`), "non-literal dynamic import call");
    // The real usage in this codebase is fine
    expect(nonLiteralLoadingViolations("game/flight/FlightClient.tsx", `const S = dynamic(() => ${IMPORT}("./FlightScene"), { ssr: false });`)).toEqual([]);
    expect(nonLiteralLoadingViolations("game/flight/session.test.ts", `const { Playback } = await ${IMPORT}("./session");`)).toEqual([]);
    // Exceptions are exact paths: a listed file passes, near misses do not
    const allow = ["game/x/loader.ts"];
    expect(nonLiteralLoadingViolations("game/x/loader.ts", dyn("p"), allow)).toEqual([]);
    expect(nonLiteralLoadingViolations("game/x/loader.ts", req("p"), allow)).toEqual([]);
    has(nonLiteralLoadingViolations("game/x/loader.tsx", dyn("p"), allow), "non-literal");
    has(nonLiteralLoadingViolations("game/x/other.ts", dyn("p"), allow), "non-literal");
    has(nonLiteralLoadingViolations("game/y/loader.ts", dyn("p"), allow), "non-literal");
    has(nonLiteralLoadingViolations("game/x/Loader.ts", dyn("p"), allow), "non-literal");
    // The shipped allowlist is empty, so nothing is exempt today
    has(nonLiteralLoadingViolations("game/x/loader.ts", dyn("p")), "non-literal");
    // Comments and strings do not trigger it
    expect(nonLiteralLoadingViolations("game/x/a.ts", `// ${IMPORT}(name)\n/* ${"req" + "uire"}(name) */`)).toEqual([]);
  });

  it("protected names cannot be re-exported by allowlisted files, nor taken from them by the visual layer", () => {
    const fc = "game/flight/FlightClient.tsx";
    // Re-exporting from a protected module is refused even for a listed file
    has(protectedImportViolations(fc, `export { replay } ${FROM} "../world3d/replay";`), "never re-export");
    has(protectedImportViolations(fc, `export * ${FROM} "../world3d/replay";`), "never re-export");
    has(protectedImportViolations(fc, `export * as r ${FROM} "../world3d/scripted";`), "never re-export");
    has(protectedImportViolations(EXCEPTION_FILE, `export { replay } ${FROM} "../../world3d/replay";`), "never re-export");
    has(protectedImportViolations("game/world3d/replay.test.ts", `export { GOLDEN } ${FROM} "./scripted";`), "never re-export");
    // Passing a protected name on without a "from"
    const legit = imp("replay, hashHex", "../world3d/replay");
    expect(protectedImportViolations(fc, legit)).toEqual([]);
    for (const tail of ["export { replay };", "export { hashHex as h };", "export {\n  replay,\n};", "export default replay;", "export const run = replay;", "export const g = GOLDEN;", "export type { GOLDEN };", "export const x = { SCRIPTED_FLIGHTS };", "export { GOLDEN_V2 };", "export {\n  SCRIPTED_FLIGHTS_V2,\n};", "export const g2 = GOLDEN_V2;", "export default SCRIPTED_FLIGHTS_V2;", "export type { SCRIPTED_FLIGHTS_V2 as S };", "export {\r\n  hashHex as h,\r\n  replay,\r\n};"]) {
      has(protectedImportViolations(fc, `${legit}\n${tail}`), "exports a protected name");
    }
    // Ordinary exports in a listed file are fine
    expect(protectedImportViolations(fc, `${legit}\nexport default function FlightClient() { return null; }\nexport const replayLabel = "x";`)).toEqual([]);
    // The visual layer cannot import a listed consumer (which could pass names on), by any form or spelling
    for (const [f, spec] of [
      ["game/dragon/Dragon.tsx", "../flight/FlightClient"],
      ["game/dragon/scene/snapshot.ts", "../../flight/FlightClient.tsx"],
      ["game/dragon/scene/env/x.ts", "@/game/flight/FlightClient"],
      ["game/dragon/Dragon.tsx", "@/Game/Flight/flightclient"],
      ["game/dragon/Dragon.tsx", "../world3d/replay.test"],
      ["game/dragon/scene/snapshot.ts", "./nonInterference.test"],
      ["game/dragon/Dragon.tsx", "../flight/session.test.ts"],
      ["game/dragon/Dragon.tsx", "../flight/cameraRig.test.ts"],
      ["game/dragon/Dragon.tsx", "../flight/FlightScene.tsx"],
      ["game/dragon/Dragon.tsx", "../flight/session.ts"],
      ["game/dragon/scene/env/x.ts", "@/game/flight/session"],
      ["game/dragon/DragonLabScene.tsx", "../flight/FlightScene"],
      ["game/dragon/scene/snapshot.ts", "../../flight/cameraRig.test"],
    ] as const) {
      for (const src of [imp("x", spec), `${IMPORT} * as ns ${FROM} "${spec}";`, `${IMPORT} d ${FROM} "${spec}";`, `export * ${FROM} "${spec}";`, `export { x } ${FROM} "${spec}";`, `${IMPORT} "${spec}";`]) {
        has(protectedImportViolations(f, src), "allowlisted consumer");
      }
    }
    // A listed file importing itself or a non-listed neighbour is not flagged by this rule
    expect(protectedImportViolations("game/dragon/scene/snapshot.ts", imp("x", "./cosmeticRng"))).toEqual([]);
    expect(protectedImportViolations("game/flight/FlightClient.tsx", imp("x", "./FlightScene"))).toEqual([]);
    // The strict rule covers every allowlisted consumer, including the two logSetup-only ones
    for (const [f, up] of [["game/dragon/Dragon.tsx", "../"], ["game/dragon/follow.ts", "../"], ["game/dragon/scene/env/theme.ts", "../../../"]] as const) {
      for (const spec of [`${up}flight/FlightScene`, `${up}flight/session`, "@/game/flight/FlightScene", "@/game/flight/session"]) {
        has(protectedImportViolations(f, imp("x", spec)), "allowlisted consumer");
      }
    }
    // A protected-name holder in a listed file cannot be passed on from there either
    has(protectedImportViolations("game/flight/session.ts", `${imp("logSetup", "../world3d/replay")}\nexport { logSetup };\nexport const r = replay;`), "exports a protected name");
  });

  const PAIR_FILES = ["game/dragon/follow.test.ts", "game/dragon/bodySupport.test.ts"] as const;

  it("round 6: the visual layer has exactly two consumer exceptions, each one exact file, module and name", () => {
    expect(VISUAL_CONSUMER_EXCEPTIONS).toEqual({
      "game/dragon/follow.test.ts": { "game/flight/session": ["FlightSession"] },
      "game/dragon/bodySupport.test.ts": { "game/flight/session": ["FlightSession"] },
    });
    for (const [file, mods] of Object.entries(VISUAL_CONSUMER_EXCEPTIONS)) {
      expect(file.startsWith("game/dragon/") && !file.startsWith(`${SCENE}/`), file).toBe(true);
      expect(/[*?[\]{}()|\\]/.test(file), file).toBe(false);
      expect(IMPORTER_ALLOWLIST[file], `${file} must not be a protected-module importer`).toBe(undefined);
      expect(file).not.toBe(EXCEPTION_FILE);
      for (const [mod, names] of Object.entries(mods)) {
        expect(mod).toBe("game/flight/session");
        expect(names).toEqual(["FlightSession"]);
        for (const n of names) expect(PROTECTED_NAMES, n).not.toContain(n);
      }
    }
    // Round 5's rule is gone: logSetup-only consumers are blocked exactly like the others
    expect(Object.keys(IMPORTER_ALLOWLIST).filter((k) => k.startsWith(VISUAL_LAYER_PREFIX))).toEqual([EXCEPTION_FILE]);
  });

  // ---- Round 7: literal dynamic loading and require of allowlisted consumers -------------------
  const REQ = "req" + "uire";
  const dynOf = (spec: string, tail = ")") => `const m = ${IMPORT}(${JSON.stringify(spec)}${tail};`;
  const reqOf = (spec: string) => `const m = ${REQ}(${JSON.stringify(spec)});`;
  const CONSUMER_SPECS = ["../flight/session", "../flight/session.ts", "@/game/flight/session", "../flight/FlightScene", "../flight/FlightClient", "../flight/session.test", "../flight/cameraRig.test", "../world3d/replay.test"] as const;

  it("round 7: both approved static imports still pass, alone and with the other imports these files have", () => {
    for (const f of PAIR_FILES) {
      expect(protectedImportViolations(f, imp("FlightSession", "../flight/session")), f).toEqual([]);
      const real = [imp("NEUTRAL, type InputFrame", "../world3d/controls"), imp("FlightSession", "../flight/session"), imp("createFollowState, followStep", "./follow")].join("\n");
      expect(protectedImportViolations(f, real), f).toEqual([]);
      // loading something that is not an allowlisted consumer is still allowed
      expect(protectedImportViolations(f, `${imp("FlightSession", "../flight/session")}\n${dynOf("./follow")}\n${reqOf("./dragonBuild")}`), f).toEqual([]);
    }
  });

  it("round 7: a literal dynamic import of game/flight/session is rejected in every visual-layer file, including both approved files and V14", () => {
    const files = [...PAIR_FILES, EXCEPTION_FILE, "game/dragon/Dragon.tsx", "game/dragon/follow.ts", "game/dragon/scene/snapshot.ts", "game/dragon/scene/lab/TempleLabClient.tsx"];
    for (const f of files) {
      const up = "../".repeat(f.split("/").length - 2);
      for (const spec of [`${up}flight/session`, `${up}flight/session.ts`, `${up}flight/Session`, "@/game/flight/session", "src/game/flight/session", "game/flight/session"]) {
        has2(protectedImportViolations(f, dynOf(spec)), "dynamic loading of");
        has2(protectedImportViolations(f, dynOf(spec, ", { with: { type: 'json' } })")), "dynamic loading of"); // options argument
        has2(protectedImportViolations(f, `const m = ${IMPORT}(\n  ${JSON.stringify(spec)},\n);`), "dynamic loading of"); // multi-line
        has2(protectedImportViolations(f, `const m = await ${IMPORT}('${spec}');`), "dynamic loading of"); // single quotes
        has2(protectedImportViolations(f, `const m = ${IMPORT}(\`${spec}\`);`), "dynamic loading of"); // template without substitution
      }
    }
  });

  it("round 7: a literal require of game/flight/session is rejected in every visual-layer file, including both approved files and V14", () => {
    const files = [...PAIR_FILES, EXCEPTION_FILE, "game/dragon/Dragon.tsx", "game/dragon/follow.ts", "game/dragon/scene/snapshot.ts", "game/dragon/scene/lab/TempleLabClient.tsx"];
    for (const f of files) {
      const up = "../".repeat(f.split("/").length - 2);
      for (const spec of [`${up}flight/session`, `${up}flight/session.ts`, `${up}flight/Session`, "@/game/flight/session", "src/game/flight/session", "game/flight/session"]) {
        has2(protectedImportViolations(f, reqOf(spec)), "require of");
        has2(protectedImportViolations(f, `const m = ${REQ}(\n  ${JSON.stringify(spec)}\n);`), "require of"); // multi-line
        has2(protectedImportViolations(f, `const m = ${REQ}('${spec}');`), "require of");
        has2(protectedImportViolations(f, `const m = ${REQ}(\`${spec}\`);`), "require of");
      }
    }
  });

  it("round 7: dynamic loading and require of any other allowlisted consumer is rejected", () => {
    const files = [...PAIR_FILES, EXCEPTION_FILE, "game/dragon/Dragon.tsx"];
    for (const f of files) {
      const up = "../".repeat(f.split("/").length - 2); // reaches game/ from this file
      for (const spec of CONSUMER_SPECS) {
        const at = spec.replace("../", up);
        has2(protectedImportViolations(f, dynOf(at)), "an allowlisted consumer");
        has2(protectedImportViolations(f, reqOf(at)), "an allowlisted consumer");
      }
    }
  });

  it("round 7: the approved exceptions do not extend to loading, whatever the static import says", () => {
    for (const f of PAIR_FILES) {
      const stat = imp("FlightSession", "../flight/session");
      const v1 = protectedImportViolations(f, `${stat}\n${dynOf("../flight/session")}`);
      const v2 = protectedImportViolations(f, `${stat}\n${reqOf("../flight/session")}`);
      expect(v1.length, f).toBe(1);
      expect(v2.length, f).toBe(1);
      has2(v1, "dynamic loading of");
      has2(v2, "require of");
      // each message names the file, so a failure points at the right place
      expect(v1[0]?.startsWith(`${f}: `)).toBe(true);
    }
    // Every other visual file has no exception, with or without a static import
    for (const f of ["game/dragon/Dragon.tsx", "game/dragon/follow.test.tsx", "game/dragon/scene/snapshot.test.ts"]) {
      const up = "../".repeat(f.split("/").length - 2);
      has2(protectedImportViolations(f, dynOf(`${up}flight/session`)), "dynamic loading of");
    }
  });

  it("round 7: loading a protected module and a non-literal load stay refused, and are reported once each", () => {
    for (const f of [...PAIR_FILES, "game/dragon/Dragon.tsx"]) {
      has2(protectedImportViolations(f, dynOf("../world3d/replay")), "dynamic loading of protected module");
      has2(protectedImportViolations(f, reqOf("../world3d/scripted")), "require of protected module");
      has2(protectedImportViolations(f, `const m = ${IMPORT}(name);`), "non-literal dynamic loading");
    }
    // a protected module is reported by the protected rule alone, not twice
    expect(protectedImportViolations("game/dragon/Dragon.tsx", dynOf("../world3d/replay")).length).toBe(1);
    expect(protectedImportViolations("game/dragon/Dragon.tsx", reqOf("../world3d/replay")).length).toBe(1);
    // the whole-src rule for non-literal loading is unchanged and still applies to every file
    has2(nonLiteralLoadingViolations("game/dragon/follow.test.ts", `const m = ${IMPORT}(name);`), "non-literal dynamic import call");
    has2(nonLiteralLoadingViolations("game/dragon/follow.test.ts", `const m = ${REQ}(name);`), "non-literal require call");
  });

  it("round 7: outside the visual layer, and for a visual file loading itself or a non-consumer, the new check does not fire", () => {
    // Not the visual layer: this rule is a visual-layer rule, as the static rule is
    expect(protectedImportViolations("game/other/loader.ts", dynOf("../flight/session"))).toEqual([]);
    expect(protectedImportViolations("game/other/loader.ts", reqOf("../flight/session"))).toEqual([]);
    // Not a consumer
    for (const spec of ["./follow", "../world3d/flight", "../world3d/world", "three", "./dragonBuild.ts"]) {
      expect(protectedImportViolations("game/dragon/Dragon.tsx", dynOf(spec)), spec).toEqual([]);
      expect(protectedImportViolations("game/dragon/Dragon.tsx", reqOf(spec)), spec).toEqual([]);
    }
    // A consumer loading itself is skipped, as in the static rule (V14 is the only visual consumer)
    expect(protectedImportViolations(EXCEPTION_FILE, dynOf(`./${EXCEPTION_FILE.split("/").pop()}`))).toEqual([]);
    // Text that is not a call is not a load
    expect(protectedImportViolations("game/dragon/Dragon.tsx", `// ${IMPORT}("../flight/session")\nconst s = 1;`)).toEqual([]);
  });

  it("round 7: the new check also runs through the full per-file checker, and the exception table is unchanged", () => {
    has2(checkFile(pathFor("snapshot.ts"), dynOf("../../flight/session")), "dynamic loading of");
    has2(checkFile(pathFor("snapshot.ts"), reqOf("../../flight/session")), "require");
    expect(VISUAL_CONSUMER_EXCEPTIONS).toEqual({
      "game/dragon/follow.test.ts": { "game/flight/session": ["FlightSession"] },
      "game/dragon/bodySupport.test.ts": { "game/flight/session": ["FlightSession"] },
    });
    expect(Object.keys(IMPORTER_ALLOWLIST).filter((k) => k.startsWith(VISUAL_LAYER_PREFIX))).toEqual([EXCEPTION_FILE]);
    expect([...PROTECTED_NAMES].sort()).toEqual(["GOLDEN", "GOLDEN_V2", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2", "hashHex", "replay"]);
  });

  // ---- Round 8: module paths are read the way the compiler reads them -----------------------------
  // Raw source text of a path: each backslash below is a character of the source file, so "\\x73" is the
  // four characters backslash, x, 7, 3 (an escape the compiler turns into the letter s).
  const R8_SESSION = ["@/game/flight/\\x73ession", "@/game/flight/ses\\u0073ion", "@/game/flight/\\u{73}ession", "@/game\\\\flight\\\\session", "@\\\\game/flight/\\x73ession", "@/game\\\\flight\\\\s\\u0065ssion"] as const;
  const R8_PROTECTED = ["@/game/world3d/\\x72eplay", "@/game/world3d/\\u0072eplay", "@/game\\\\world3d\\\\replay", "@/game/world3d/scr\\x69pted", "@/game/world3d/\\u{73}cripted", "@/game\\\\world3d\\\\scr\\u0069pted"] as const;
  const R8_MALFORMED = ["@/game/flight/\\x7", "@/game/flight/\\u00", "@/game/flight/\\u{110000}", "@/game/flight/\\163ession", "@/game/flight/\\8", "@/game/flight/\\u{}", "@/game/flight/session\\"] as const;
  const stat = (names: string, raw: string, q = '"') => `${IMPORT} { ${names} } ${FROM} ${q}${raw}${q};`;
  const dynRaw = (raw: string, q = '"') => `const m = ${IMPORT}(${q}${raw}${q});`;
  const reqRaw = (raw: string, q = '"') => `const m = ${REQ}(${q}${raw}${q});`;
  const R8_VISUAL = [...PAIR_FILES, EXCEPTION_FILE, "game/dragon/Dragon.tsx", "game/dragon/follow.ts", "game/dragon/scene/snapshot.ts", "game/dragon/scene/lab/TempleLabClient.tsx"] as const;

  it("round 8: cookSpecifier reads a path as the compiler does, and refuses anything it cannot read completely", () => {
    expect(cookSpecifier('"', "../flight/session")).toBe("../flight/session");
    expect(cookSpecifier('"', "../flight/\\x73ession")).toBe("../flight/session");
    expect(cookSpecifier('"', "../flight/ses\\u0073ion")).toBe("../flight/session");
    expect(cookSpecifier('"', "../flight/\\u{73}ession")).toBe("../flight/session");
    expect(cookSpecifier("'", "../flight/\\x73ession")).toBe("../flight/session");
    expect(cookSpecifier("`", "../flight/\\x73ession")).toBe("../flight/session");
    expect(cookSpecifier('"', "..\\\\flight\\\\session")).toBe("..\\flight\\session"); // two source backslashes are one character
    expect(cookSpecifier('"', "a\\\"b")).toBe('a"b'); // an escaped quote is part of the string
    for (const raw of R8_MALFORMED) expect(cookSpecifier('"', raw), raw).toBe(null);
    expect(cookSpecifier('"', "a\nb")).toBe(null); // a raw line break
    expect(cookSpecifier("`", "a${b}c")).toBe(null); // a substitution is not a plain literal
    expect(cookSpecifier('"', 'a" + "b')).toBe(null); // text left over after the first literal
  });

  it("round 8: resolveTarget treats a backslash as a separator and leaves the allowlist rules alone", () => {
    expect(resolveTarget("game/dragon/Dragon.tsx", "..\\flight\\session").id).toBe("game/flight/session");
    expect(resolveTarget("game/dragon/Dragon.tsx", "..\\flight/session").id).toBe("game/flight/session");
    expect(resolveTarget("game/dragon/Dragon.tsx", "@\\game\\flight\\session")).toEqual({ internal: true, id: "game/flight/session" });
    expect(resolveTarget("game/dragon/Dragon.tsx", "src\\game\\world3d\\replay").id).toBe("game/world3d/replay");
    expect(resolveTarget("game/dragon/Dragon.tsx", "three")).toEqual({ internal: false, id: "three" });
    expect(resolveTarget("game/dragon/Dragon.tsx", "../flight/session").id).toBe("game/flight/session");
  });

  it("round 8: parseImports returns the compiler's reading of every path form", () => {
    const p = parseImports([stat("a", "./a\\x62"), `export * ${FROM} "./c\\u0064";`, `${IMPORT} "./e\\x66";`, dynRaw("./g\\x68"), reqRaw("./i\\x6a")].join("\n"));
    expect(p.imports.map((i) => i.spec)).toEqual(["./ab", "./cd", "./ef"]);
    expect(p.dynamicLiterals).toEqual(["./gh"]);
    expect(p.requireLiterals).toEqual(["./ij"]);
    expect(p.badSpecifiers).toBe(0);
    expect(p.dynamicNonLiteral).toBe(false);
    expect(p.requireNonLiteral).toBe(false);
  });

  it("round 8: ordinary approved static imports still pass", () => {
    for (const f of PAIR_FILES) {
      expect(protectedImportViolations(f, imp("FlightSession", "../flight/session")), f).toEqual([]);
      expect(protectedImportViolations(f, imp("FlightSession", "@/game/flight/session")), f).toEqual([]);
    }
    const v14 = [imp("replay, hashHex", "../../world3d/replay"), imp("SCRIPTED_FLIGHTS, GOLDEN", "../../world3d/scripted"), imp("FlightState", "../../world3d/flight", true)].join("\n");
    expect(checkFile(pathFor(NON_INTERFERENCE), v14)).toEqual([]);
  });

  it("round 8: an escaped or backslash path to a protected module is refused in every static form", () => {
    for (const raw of R8_PROTECTED) {
      const forms = [stat("replay", raw), stat("GOLDEN", raw), `${IMPORT} * as ns ${FROM} "${raw}";`, `${IMPORT} d ${FROM} "${raw}";`, `${IMPORT} "${raw}";`, `export * ${FROM} "${raw}";`, `export { replay } ${FROM} "${raw}";`, `${IMPORT} type { FlightState } ${FROM} "${raw}";`, stat("replay", raw, "'")];
      for (const src of forms) {
        has2(protectedImportViolations("game/dragon/Dragon.tsx", src), "protected module");
        has2(protectedImportViolations("game/other/loader.ts", src), "importer allowlist");
      }
    }
  });

  it("round 8: an escaped or backslash path to the session consumer is refused for other files and held to the exact name for the approved two", () => {
    for (const raw of R8_SESSION) {
      for (const f of R8_VISUAL) {
        if ((PAIR_FILES as readonly string[]).includes(f)) {
          expect(protectedImportViolations(f, stat("FlightSession", raw)), `${f} ${raw}`).toEqual([]);
          expect(protectedImportViolations(f, stat("FlightSession", raw, "'")), `${f} ${raw}`).toEqual([]);
          has2(protectedImportViolations(f, stat("REPLAY_TICKS", raw)), "outside the approved exception");
          has2(protectedImportViolations(f, stat("FlightSession, resimulate", raw)), "outside the approved exception");
          has2(protectedImportViolations(f, `${IMPORT} "${raw}";`), "side-effect import of");
          has2(protectedImportViolations(f, `export { FlightSession } ${FROM} "${raw}";`), "approved exception allows an import only");
          has2(protectedImportViolations(f, `${IMPORT} * as s ${FROM} "${raw}";`), "outside the approved exception");
        } else {
          has2(protectedImportViolations(f, stat("FlightSession", raw)), "allowlisted consumer");
          has2(protectedImportViolations(f, `${IMPORT} "${raw}";`), "allowlisted consumer");
          has2(protectedImportViolations(f, `export * ${FROM} "${raw}";`), "allowlisted consumer");
        }
      }
    }
  });

  it("round 8: an escaped or backslash dynamic import is refused, for protected modules and for consumers, in every visual file", () => {
    for (const raw of R8_PROTECTED) {
      for (const f of ["game/dragon/Dragon.tsx", "game/other/loader.ts", ...PAIR_FILES]) {
        has2(protectedImportViolations(f, dynRaw(raw)), "dynamic loading of protected module");
        has2(protectedImportViolations(f, dynRaw(raw, "`")), "dynamic loading of protected module");
        has2(protectedImportViolations(f, `const m = ${IMPORT}(\n  '${raw}',\n);`), "dynamic loading of protected module");
      }
    }
    for (const raw of R8_SESSION) {
      for (const f of R8_VISUAL) {
        has2(protectedImportViolations(f, dynRaw(raw)), "dynamic loading of");
        has2(protectedImportViolations(f, dynRaw(raw, "'")), "dynamic loading of");
        has2(protectedImportViolations(f, dynRaw(raw, "`")), "dynamic loading of");
        has2(protectedImportViolations(f, `const m = ${IMPORT}("${raw}", { with: {} });`), "dynamic loading of");
      }
    }
  });

  it("round 8: an escaped or backslash require is refused, for protected modules and for consumers, in every visual file", () => {
    for (const raw of R8_PROTECTED) {
      for (const f of ["game/dragon/Dragon.tsx", "game/other/loader.ts", ...PAIR_FILES]) {
        has2(protectedImportViolations(f, reqRaw(raw)), "require of protected module");
        has2(protectedImportViolations(f, reqRaw(raw, "`")), "require of protected module");
        has2(protectedImportViolations(f, `const m = module.${REQ}(\n  '${raw}'\n);`), "require of protected module");
      }
    }
    for (const raw of R8_SESSION) {
      for (const f of R8_VISUAL) {
        has2(protectedImportViolations(f, reqRaw(raw)), "require of");
        has2(protectedImportViolations(f, reqRaw(raw, "'")), "require of");
      }
    }
  });

  it("round 8: the escaped and backslash spellings are also seen by the scene-reach and tier rules", () => {
    has2(sceneReachViolations("game/other/loader.ts", stat("x", "@/game/dragon/scene/\\x73napshot")), "reaches scene/");
    has2(sceneReachViolations("game/other/loader.ts", stat("x", "@/game\\\\dragon\\\\scene\\\\snapshot")), "reaches scene/");
    has2(sceneReachViolations("game/other/loader.ts", dynRaw("@/game/dragon/scene/\\u0073napshot")), "reaches scene/");
    has2(sceneReachViolations("game/other/loader.ts", reqRaw("@/game\\\\dragon\\\\scene\\\\snapshot")), "reaches scene/");
    has2(checkFile(pathFor("snapshot.ts"), stat("x", "../../flight/\\x73ession")), "forbidden");
    has2(checkFile(pathFor("snapshot.ts"), stat("x", "..\\\\..\\\\flight\\\\session")), "forbidden");
  });

  it("round 8: a malformed or unterminated static path is refused in every file, and a malformed loading path counts as non-literal", () => {
    for (const raw of R8_MALFORMED) {
      for (const src of [stat("a", raw), `${IMPORT} "${raw}";`, `export * ${FROM} "${raw}";`]) {
        has2(protectedImportViolations("game/dragon/Dragon.tsx", src), "could not be read as a complete string literal");
        has2(protectedImportViolations("game/other/loader.ts", src), "could not be read as a complete string literal");
        has2(checkFile(pathFor("snapshot.ts"), src), "could not be read as a complete string literal");
        has2(sceneReachViolations("game/other/loader.ts", src), "could not be read as a complete string literal");
        expect(parseImports(src).badSpecifiers, `${raw}`).toBeGreaterThan(0);
      }
      for (const src of [dynRaw(raw), reqRaw(raw)]) {
        expect(parseImports(src).dynamicLiterals).toEqual([]);
        expect(parseImports(src).requireLiterals).toEqual([]);
        expect(nonLiteralLoadingViolations("game/other/loader.ts", src).length, raw).toBeGreaterThan(0);
        expect(nonLiteralLoadingViolations("game/other/loader.ts", src, ["game/other/loader.ts"]), raw).toEqual([]); // only the exact allowlist entry relaxes it
      }
      has2(protectedImportViolations("game/dragon/Dragon.tsx", dynRaw(raw)), "non-literal dynamic loading");
    }
  });

  it("round 8: only captured module paths are read: other strings and prose are never decoded or flagged", () => {
    const quiet = [
      'const s = "\\x73ession"; const p = "..\\\\flight\\\\session"; const bad = "\\x7"; const t = `\\u0073`;',
      `const label = "rendering library ${IMPORT}"],\n];\n\ndescribe("x", () => {});`, // a word at the end of a label, then more text
      `const a = ["${IMPORT}", "${FROM}"];`,
    ];
    for (const src of quiet) {
      expect(parseImports(src).badSpecifiers, src).toBe(0);
      expect(protectedImportViolations("game/dragon/Dragon.tsx", src), src).toEqual([]);
      expect(sceneReachViolations("game/other/loader.ts", src), src).toEqual([]);
    }
  });

  it("round 8: nothing else moved: exceptions, protected names, V14 and the engine checks are as in Round 7", () => {
    expect(VISUAL_CONSUMER_EXCEPTIONS).toEqual({
      "game/dragon/follow.test.ts": { "game/flight/session": ["FlightSession"] },
      "game/dragon/bodySupport.test.ts": { "game/flight/session": ["FlightSession"] },
    });
    expect([...PROTECTED_NAMES].sort()).toEqual(["GOLDEN", "GOLDEN_V2", "SCRIPTED_FLIGHTS", "SCRIPTED_FLIGHTS_V2", "hashHex", "replay"]);
    expect(Object.keys(IMPORTER_ALLOWLIST).filter((k) => k.startsWith(VISUAL_LAYER_PREFIX))).toEqual([EXCEPTION_FILE]);
    // logSetup and validateLog stay intentionally unprotected
    expect(PROTECTED_NAMES).not.toContain("logSetup");
    expect(PROTECTED_NAMES).not.toContain("validateLog");
    expect(protectedImportViolations("game/flight/FlightScene.tsx", imp("logSetup", "../world3d/replay"))).toEqual([]);
  });

  // ---- Round 9: a line continuation is read as the compiler reads it; a raw line break fails closed -------------
  // A backslash followed by a line break inside the quotes is a valid continuation: the compiler joins the two lines.
  const NL = ["\n", "\r\n", "\r"] as const; // LF, CRLF, CR
  const NL_ALL = [...NL, "\u2028", "\u2029"] as const; // plus the Unicode line and paragraph separators
  const cont = (before: string, after: string, nl: string) => `${before}\\${nl}${after}`; // before + backslash + line break + after
  const R9_PROTECTED = (nl: string) => [cont("@/game/world3d/", "replay", nl), cont("@/game/world3d/re", "play", nl), cont("@/game/world3d/scr", "ipted", nl), cont("@/game/wor", `ld3d/${cont("rep", "lay", nl)}`, nl), cont("../world3d/", "replay", nl)];
  const R9_SESSION = (nl: string) => [cont("@/game/flight/", "session", nl), cont("@/game/flight/ses", "sion", nl), cont("@/game/fl", "ight/session", nl)];

  it("round 9: cookSpecifier joins a valid line continuation and refuses a raw line break", () => {
    for (const nl of NL_ALL) {
      for (const q of ['"', "'", "`"]) expect(cookSpecifier(q, cont("../world3d/", "replay", nl)), `${JSON.stringify(nl)} ${q}`).toBe("../world3d/replay");
      expect(cookSpecifier('"', cont("../wor", `ld3d/${cont("re", "play", nl)}`, nl))).toBe("../world3d/replay"); // twice
    }
    for (const nl of NL) {
      expect(cookSpecifier('"', `../world3d/${nl}replay`), JSON.stringify(nl)).toBe(null);
      expect(cookSpecifier("'", `../world3d/replay${nl}`), JSON.stringify(nl)).toBe(null);
    }
    // A raw U+2028 inside quotes is an ordinary character of a path that is not the protected module's
    expect(cookSpecifier('"', "../world3d/\u2028replay")).not.toBe("../world3d/replay");
  });

  it("round 9: a static import through a line continuation is read as the protected module and refused (LF and CRLF)", () => {
    for (const nl of NL_ALL) {
      for (const raw of R9_PROTECTED(nl)) {
        const forms = [stat("replay", raw), stat("GOLDEN", raw), stat("replay", raw, "'"), `${IMPORT} * as ns ${FROM} "${raw}";`, `${IMPORT} d ${FROM} "${raw}";`, `${IMPORT} type { FlightState } ${FROM} "${raw}";`];
        for (const src of forms) {
          const parsed = parseImports(src);
          expect(parsed.badSpecifiers, JSON.stringify(src)).toBe(0);
          expect(parsed.imports.length, JSON.stringify(src)).toBe(1); // never dropped
          has2(protectedImportViolations("game/dragon/Dragon.tsx", src), "protected module");
          has2(protectedImportViolations("game/other/loader.ts", src), "importer allowlist");
        }
      }
    }
  });

  it("round 9: a re-export through a line continuation is refused", () => {
    for (const nl of NL_ALL) {
      for (const raw of R9_PROTECTED(nl)) {
        for (const src of [`export * ${FROM} "${raw}";`, `export { replay } ${FROM} "${raw}";`, `export * as ns ${FROM} '${raw}';`]) {
          expect(parseImports(src).imports.length, JSON.stringify(src)).toBe(1);
          has2(protectedImportViolations("game/dragon/Dragon.tsx", src), "protected module");
          has2(protectedImportViolations("game/other/loader.ts", src), "importer allowlist");
        }
      }
    }
  });

  it("round 9: a side-effect import through a line continuation is refused, wherever the statement starts", () => {
    for (const nl of NL_ALL) {
      for (const raw of R9_PROTECTED(nl)) {
        const start = `${IMPORT} "${raw}";`;
        for (const src of [start, `const a = 1;\n${start}`, `const a = 1; ${start}`, `if (a) {} ${start}`, `${IMPORT} '${raw}'`, `\n\n  ${start}`]) {
          expect(parseImports(src).imports.length, JSON.stringify(src)).toBe(1);
          has2(protectedImportViolations("game/dragon/Dragon.tsx", src), "protected module");
          has2(protectedImportViolations("game/other/loader.ts", src), "importer allowlist");
        }
      }
      for (const raw of R9_SESSION(nl)) has2(protectedImportViolations("game/dragon/Dragon.tsx", `${IMPORT} "${raw}";`), "allowlisted consumer");
    }
  });

  it("round 9: a line continuation to the session consumer keeps the exact two-file, exact-name exception", () => {
    for (const nl of NL_ALL) {
      for (const raw of R9_SESSION(nl)) {
        for (const f of PAIR_FILES) {
          expect(protectedImportViolations(f, stat("FlightSession", raw)), `${f} ${JSON.stringify(raw)}`).toEqual([]);
          expect(protectedImportViolations(f, stat("FlightSession", raw, "'")), `${f}`).toEqual([]);
          has2(protectedImportViolations(f, stat("REPLAY_TICKS", raw)), "outside the approved exception");
          has2(protectedImportViolations(f, stat("FlightSession, resimulate", raw)), "outside the approved exception");
          has2(protectedImportViolations(f, `${IMPORT} * as s ${FROM} "${raw}";`), "outside the approved exception");
          has2(protectedImportViolations(f, `${IMPORT} "${raw}";`), "side-effect import of");
          has2(protectedImportViolations(f, `export { FlightSession } ${FROM} "${raw}";`), "approved exception allows an import only");
          has2(protectedImportViolations(f, stat("FlightScene", cont("@/game/flight/Flight", "Scene", nl))), "allowlisted consumer");
        }
        for (const f of ["game/dragon/Dragon.tsx", "game/dragon/follow.ts", "game/dragon/scene/snapshot.ts", EXCEPTION_FILE]) {
          has2(protectedImportViolations(f, stat("FlightSession", raw)), "allowlisted consumer");
        }
      }
    }
  });

  it("round 9: a line continuation in a dynamic import or require cannot bypass the loading rules", () => {
    // The loading patterns stop at a line feed, so a continuation made with LF or CRLF is not a plain literal and counts as
    // non-literal loading; one made with CR, U+2028 or U+2029 is read as a complete literal and then resolved to the module.
    // Either way the load is refused: that is what is asserted for every spelling.
    const refused = (f: string, src: string) => protectedImportViolations(f, src).length + nonLiteralLoadingViolations(f, src).length;
    for (const nl of NL_ALL) {
      for (const raw of R9_PROTECTED(nl)) {
        for (const f of ["game/dragon/Dragon.tsx", "game/other/loader.ts", ...PAIR_FILES, EXCEPTION_FILE]) {
          if (f === EXCEPTION_FILE && raw.startsWith("../")) continue; // a relative path written for game/dragon/ does not reach world3d/ from scene/
          for (const src of [dynRaw(raw), dynRaw(raw, "'"), reqRaw(raw), reqRaw(raw, "'")]) expect(refused(f, src), `${f} ${JSON.stringify(src)}`).toBeGreaterThan(0);
        }
      }
      for (const raw of R9_SESSION(nl)) {
        for (const f of ["game/dragon/Dragon.tsx", ...PAIR_FILES, EXCEPTION_FILE]) {
          for (const src of [dynRaw(raw), dynRaw(raw, "'"), reqRaw(raw), reqRaw(raw, "'")]) expect(refused(f, src), `${f} ${JSON.stringify(src)}`).toBeGreaterThan(0);
        }
      }
    }
    for (const nl of ["\n", "\r\n"]) {
      const raw = cont("@/game/world3d/", "replay", nl);
      expect(parseImports(dynRaw(raw)).dynamicLiterals).toEqual([]);
      expect(parseImports(reqRaw(raw)).requireLiterals).toEqual([]);
      has2(nonLiteralLoadingViolations("game/other/loader.ts", dynRaw(raw)), "non-literal dynamic import call");
      has2(nonLiteralLoadingViolations("game/other/loader.ts", reqRaw(raw)), "non-literal require call");
      has2(protectedImportViolations("game/dragon/Dragon.tsx", dynRaw(raw)), "non-literal dynamic loading");
    }
    for (const nl of ["\r", "\u2028", "\u2029"]) {
      const raw = cont("@/game/world3d/", "replay", nl);
      expect(parseImports(dynRaw(raw)).dynamicLiterals).toEqual(["@/game/world3d/replay"]);
      has2(protectedImportViolations("game/dragon/Dragon.tsx", dynRaw(raw)), "dynamic loading of protected module");
      has2(protectedImportViolations("game/dragon/Dragon.tsx", reqRaw(raw)), "require of protected module");
    }
  });

  it("round 9: a raw line break inside a static, re-export or side-effect path fails closed and the statement never disappears", () => {
    for (const nl of NL) {
      for (const raw of [`@/game/world3d/${nl}replay`, `@/game/world3d/replay${nl}`, `${nl}@/game/world3d/replay`, `@/game/flight/session${nl}`]) {
        for (const src of [stat("replay", raw), stat("FlightSession", raw, "'"), `${IMPORT} * as ns ${FROM} "${raw}";`, `export * ${FROM} "${raw}";`, `export { replay } ${FROM} '${raw}';`, `${IMPORT} "${raw}";`, `const a = 1;\n${IMPORT} '${raw}';`]) {
          const p = parseImports(src);
          expect(p.badSpecifiers, JSON.stringify(src)).toBeGreaterThan(0);
          expect(p.imports, JSON.stringify(src)).toEqual([]);
          for (const f of ["game/dragon/Dragon.tsx", "game/other/loader.ts", ...PAIR_FILES]) {
            has2(protectedImportViolations(f, src), "could not be read as a complete string literal");
          }
          has2(sceneReachViolations("game/other/loader.ts", src), "could not be read as a complete string literal");
          has2(checkFile(pathFor("snapshot.ts"), src), "could not be read as a complete string literal");
        }
      }
    }
  });

  it("round 9: a malformed dynamic import or require path, with or without a raw line break, stays refused", () => {
    for (const nl of NL) {
      for (const raw of [`@/game/world3d/${nl}replay`, `@/game/flight/session${nl}`, "@/game/flight/\\x7", "@/game/flight/\\u00", "@/game/flight/session\\"]) {
        for (const src of [dynRaw(raw), dynRaw(raw, "'"), reqRaw(raw), reqRaw(raw, "'")]) {
          expect(nonLiteralLoadingViolations("game/other/loader.ts", src).length, JSON.stringify(src)).toBeGreaterThan(0);
          const p = parseImports(src);
          expect(p.dynamicLiterals).toEqual([]);
          expect(p.requireLiterals).toEqual([]);
        }
        has2(protectedImportViolations("game/dragon/Dragon.tsx", dynRaw(raw)), "non-literal dynamic loading");
      }
    }
  });

  it("round 9: every captured static statement is either read or counted as malformed, never lost", () => {
    const paths = ["@/game/world3d/replay", "@/game/world3d/\\x72eplay", ...R9_PROTECTED("\n"), ...R9_PROTECTED("\r\n"), "@/game/world3d/\nreplay", "@/game/world3d/\\x7", "@/game/flight/session\\"];
    for (const raw of paths) {
      for (const src of [stat("replay", raw), `export * ${FROM} "${raw}";`, `${IMPORT} "${raw}";`]) {
        const p = parseImports(src);
        expect(p.imports.length + p.badSpecifiers, JSON.stringify(src)).toBe(1);
      }
    }
    // Several statements in one file: each is read or counted
    const many = [stat("a", "./a"), stat("b", cont("./b", "b", "\n")), stat("c", "./c\nc"), `${IMPORT} "./d";`, `export * ${FROM} "./e";`].join("\n");
    const p = parseImports(many);
    expect(p.imports.map((i) => i.spec)).toEqual(["./a", "./bb", "./e", "./d"]); // static imports, then re-exports, then side-effect imports
    expect(p.badSpecifiers).toBe(1);
  });

  it("round 9: a label that ends in the word import is still not read as an import, and a real import after it is still found", () => {
    const label = `const label = "rendering library ${IMPORT}"],\n];\n\ndescribe("x", () => {});`;
    expect(parseImports(label).badSpecifiers).toBe(0);
    expect(parseImports(label).imports).toEqual([]);
    expect(protectedImportViolations("game/dragon/Dragon.tsx", label)).toEqual([]);
    const withReal = `${label}\n${IMPORT} "@/game/world3d/replay";`;
    expect(parseImports(withReal).imports.map((i) => i.spec)).toEqual(["@/game/world3d/replay"]);
    has2(protectedImportViolations("game/dragon/Dragon.tsx", withReal), "protected module");
    // Prose in other places is not a statement either
    for (const src of [`const a = ["${IMPORT}", "${FROM}"];`, `const t = \`see ${IMPORT} "x" in the docs\`;`, `log("${IMPORT} \\"x\\"");`]) {
      expect(parseImports(src).badSpecifiers, src).toBe(0);
    }
  });

  it("round 6: both exact file, module and symbol pairs pass", () => {
    for (const f of PAIR_FILES) {
      expect(protectedImportViolations(f, imp("FlightSession", "../flight/session")), f).toEqual([]);
      expect(protectedImportViolations(f, imp("FlightSession", "@/game/flight/session")), f).toEqual([]);
      expect(protectedImportViolations(f, imp("FlightSession", "../flight/session.ts")), f).toEqual([]);
      expect(protectedImportViolations(f, imp("FlightSession", "../flight/session", true)), f).toEqual([]); // type-only form
      expect(protectedImportViolations(f, `${IMPORT} {\n  FlightSession,\n} ${FROM} "../flight/session";`), f).toEqual([]); // multi-line
      // together with the other imports these files really have
      const real = [imp("NEUTRAL, type InputFrame", "../world3d/controls"), imp("FlightSession", "../flight/session"), imp("BODY_LENGTH", "./dragonBuild"), imp("createFollowState, followStep", "./follow")].join("\n");
      expect(protectedImportViolations(f, real), f).toEqual([]);
    }
  });

  it("round 6: any other visual-layer file importing FlightSession from session fails", () => {
    const others = ["game/dragon/Dragon.tsx", "game/dragon/follow.ts", "game/dragon/bodySupport.ts", "game/dragon/bodyPath.test.ts", "game/dragon/bodySupport.test.tsx", "game/dragon/Bodysupport.test.ts", "game/dragon/FOLLOW.test.ts", "game/dragon/other/follow.test.ts", "game/dragon/follow.test.tsx", "game/dragon/follow.spec.ts", "game/dragon/scene/follow.test.ts", "game/dragon/scene/lab/bodySupport.test.ts", "game/dragon/scene/env/theme.ts", "game/dragon/follow.test.ts.bak"];
    for (const f of others) {
      const up = "../".repeat(f.split("/").length - 2); // every file here sits under game/, so this reaches game/
      for (const spec of [`${up}flight/session`, `${up}flight/session.ts`, "@/game/flight/session"]) {
        has(protectedImportViolations(f, imp("FlightSession", spec)), "allowlisted consumer");
      }
    }
    // The same file name outside the visual layer is a different file and is not governed by this rule
    expect(protectedImportViolations("game/other/follow.test.ts", imp("FlightSession", "../flight/session"))).toEqual([]);
  });

  it("round 6: an approved file may take no other name, form or module from session", () => {
    for (const f of PAIR_FILES) {
      const out = "outside the approved exception";
      has(protectedImportViolations(f, imp("FlightSession, REPLAY_TICKS", "../flight/session")), out);
      has(protectedImportViolations(f, imp("REPLAY_TICKS", "../flight/session")), out);
      has(protectedImportViolations(f, imp("resimulate", "../flight/session")), out);
      has(protectedImportViolations(f, imp("Playback", "../flight/session")), out);
      has(protectedImportViolations(f, imp("FlightSession, type Playback", "../flight/session")), out);
      has(protectedImportViolations(f, imp("FlightSessions", "../flight/session")), out);
      has(protectedImportViolations(f, `${IMPORT} {\n  FlightSession,\n  REPLAY_TICKS,\n} ${FROM} "../flight/session";`), out); // multi-line
      has(protectedImportViolations(f, `${IMPORT} * as s ${FROM} "../flight/session";`), out);
      has(protectedImportViolations(f, `${IMPORT} s ${FROM} "../flight/session";`), out);
      has(protectedImportViolations(f, `${IMPORT} s, { FlightSession } ${FROM} "../flight/session";`), out);
      has(protectedImportViolations(f, `${IMPORT} "../flight/session";`), "side-effect import of");
      has(protectedImportViolations(f, `export { FlightSession } ${FROM} "../flight/session";`), "approved exception allows an import only");
      has(protectedImportViolations(f, `export {\n  FlightSession,\n} ${FROM} "../flight/session";`), "approved exception allows an import only");
      has(protectedImportViolations(f, `export * ${FROM} "../flight/session";`), "approved exception allows an import only");
      has(protectedImportViolations(f, `export * as s ${FROM} "../flight/session";`), "approved exception allows an import only");
      // a different consumer module is not covered by the pair for session
      has(protectedImportViolations(f, imp("FlightSession", "../flight/session.test")), "allowlisted consumer");
      has(protectedImportViolations(f, imp("FlightSession", "../flight/FlightClient")), "allowlisted consumer");
      has(protectedImportViolations(f, imp("FlightSession", "../flight/cameraRig.test")), "allowlisted consumer");
      has(protectedImportViolations(f, imp("FlightSession", "../world3d/replay.test")), "allowlisted consumer");
    }
  });

  it("round 6: an approved file cannot import FlightScene, in any form", () => {
    for (const f of PAIR_FILES) {
      for (const spec of ["../flight/FlightScene", "../flight/FlightScene.tsx", "@/game/flight/FlightScene", "../flight/flightscene"]) {
        for (const src of [imp("FlightScene", spec), imp("Hud", spec), imp("FlightSession", spec), `${IMPORT} * as fs ${FROM} "${spec}";`, `${IMPORT} fs ${FROM} "${spec}";`, `${IMPORT} "${spec}";`, `export { Hud } ${FROM} "${spec}";`, `export * ${FROM} "${spec}";`, `${IMPORT} {\n  Hud,\n} ${FROM} "${spec}";`]) {
          has(protectedImportViolations(f, src), "allowlisted consumer");
        }
      }
    }
  });

  it("round 6: neither pair permits protected replay or scripted names, including the V2 names", () => {
    const names: readonly [string, string][] = [["replay", "replay"], ["hashHex", "replay"], ["SCRIPTED_FLIGHTS", "scripted"], ["GOLDEN", "scripted"], ["SCRIPTED_FLIGHTS_V2", "scripted"], ["GOLDEN_V2", "scripted"]];
    for (const f of PAIR_FILES) {
      for (const [n, m] of names) {
        // straight from the protected module: the visual layer has no access (only V14 does)
        has(protectedImportViolations(f, imp(n, `../world3d/${m}`)), "imports protected module");
        has(protectedImportViolations(f, imp(n, `@/game/world3d/${m}`)), "imports protected module");
        has(protectedImportViolations(f, `${imp("FlightSession", "../flight/session")}\n${imp(n, `../world3d/${m}`)}`), "imports protected module");
        // taken through the allowed module, as a barrel
        has(protectedImportViolations(f, imp(n, "../flight/session")), "takes protected name");
        has(protectedImportViolations(f, imp(`FlightSession, ${n}`, "../flight/session")), "takes protected name");
        has(protectedImportViolations(f, `${IMPORT} {\n  FlightSession,\n  ${n},\n} ${FROM} "../flight/session";`), "takes protected name");
        has(protectedImportViolations(f, `export { ${n} } ${FROM} "../flight/session";`), "protected name");
        has(protectedImportViolations(f, `export {\n  ${n},\n} ${FROM} "../flight/session";`), "protected name");
        // re-exported or used by name next to the approved import
        if (n !== "replay") has(protectedImportViolations(f, `${imp("FlightSession", "../flight/session")}\nexport { ${n} };`), "protected name");
      }
      // namespace / destructuring reach for a protected name through the approved import
      for (const body of ["ns.GOLDEN_V2;", "ns.replay(log);", 'ns["SCRIPTED_FLIGHTS_V2"];', "const { GOLDEN } = ns;", "const { replay: r } = ns;"]) {
        expect(protectedImportViolations(f, `${imp("FlightSession", "../flight/session")}\n${imp("x", "./barrel")}\n${body}`).length, `${f}: ${body}`).toBeGreaterThan(0);
      }
      // dynamic loading of a protected module and non-literal loading stay refused
      has(protectedImportViolations(f, `const m = ${IMPORT}("../world3d/replay");`), "dynamic loading of protected module");
      has(protectedImportViolations(f, `const m = ${"req" + "uire"}("../world3d/scripted");`), "require of protected module");
      has(protectedImportViolations(f, `const m = ${IMPORT}(name);`), "non-literal dynamic loading");
    }
  });

  it("adversarial: namespace objects, barrels and destructuring cannot carry protected names into the visual layer", () => {
    const vis = pathFor("env/theme.ts");
    const ns = `${IMPORT} * as ns ${FROM} "./barrel";\n`;
    // Namespace and member access, in every spelling this scanner can read
    for (const body of ["ns.replay(log);", "ns . replay(log);", "ns?.replay(log);", 'ns["replay"](log);', "ns['replay'](log);", "ns[`replay`](log);", "const { replay } = ns;", "const { replay: run } = ns;", "const { a, replay, b } = ns;", "ns.hashHex(1);", 'ns["hashHex"];', "ns.GOLDEN;", "const { SCRIPTED_FLIGHTS } = ns;", "const g = ns.GOLDEN.x;", "ns.GOLDEN_V2;", "ns.SCRIPTED_FLIGHTS_V2[0];", 'ns["GOLDEN_V2"];', "const { SCRIPTED_FLIGHTS_V2 } = ns;", "const { GOLDEN_V2: g } = ns;"]) {
      expect(protectedImportViolations(vis, ns + body).length, body).toBeGreaterThan(0);
    }
    // Default and namespace imports of a protected module, in every form
    for (const src of [`${IMPORT} * as e ${FROM} "../../world3d/replay";`, `${IMPORT} e ${FROM} "../../world3d/scripted";`, `${IMPORT} e, * as f ${FROM} "../../world3d/replay";`, `${IMPORT} e, { replay } ${FROM} "../../world3d/replay";`, `${IMPORT} type * as e ${FROM} "../../world3d/replay";`, `export * as e ${FROM} "../../world3d/replay";`]) {
      for (const f of [vis, "game/dragon/Dragon.tsx", "game/dragon/scene/lab/TempleLabScene.tsx"]) {
        const adj = src.replace("../../world3d", "@/game/world3d");
        expect(protectedImportViolations(f, adj).length, `${f} | ${adj}`).toBeGreaterThan(0);
      }
    }
    // Barrels: re-export forms of protected names from any module, anywhere in the visual layer
    for (const src of [`export { replay } ${FROM} "./barrel";`, `export { hashHex as h } ${FROM} "./barrel";`, `export type { GOLDEN } ${FROM} "./barrel";`, imp("SCRIPTED_FLIGHTS", "./barrel"), `${IMPORT} Foo, { GOLDEN } ${FROM} "./barrel";`, `export { GOLDEN_V2 } ${FROM} "./barrel";`, `export { SCRIPTED_FLIGHTS_V2 as S } ${FROM} "./barrel";`, `export {\n  SCRIPTED_FLIGHTS_V2,\n} ${FROM} "./barrel";`, `export {\n  replay,\n} ${FROM} "./barrel";`, imp("GOLDEN_V2", "./barrel"), imp("SCRIPTED_FLIGHTS_V2", "../barrel")]) {
      has(protectedImportViolations(vis, src), "protected name");
    }
    // Barrels outside the visual layer are caught where they re-export a protected name or a protected module
    for (const f of ["game/flight/barrel.ts", "game/world3d/index.ts", "lib/barrel.ts"]) {
      has(protectedImportViolations(f, `export { replay } ${FROM} "./other";`), "re-exports protected name");
      has(protectedImportViolations(f, `export * ${FROM} "@/game/world3d/replay";`), "re-exports from protected module");
      has(protectedImportViolations(f, `export * as everything ${FROM} "@/game/world3d/scripted";`), "re-exports from protected module");
    }
    // A barrel that only re-exports other barrels exposes nothing new: the chain's first link is what is checked
    expect(protectedImportViolations("lib/barrel.ts", `export * ${FROM} "./other";`)).toEqual([]);
    // V2 names are protected exactly like the originals (a word boundary does not see GOLDEN inside GOLDEN_V2)
    for (const m of ["const x = GOLDEN_V2;", "const y = SCRIPTED_FLIGHTS_V2;"]) {
      has(protectedImportViolations(vis, m), "mentions a protected name");
      has(protectedImportViolations("game/dragon/scene/snapshot.ts", m), "mentions a protected name");
    }
    // The exemptions are exact: the V14 file and this scanner skip the name-access rule, nothing else does
    const mention = "const x = GOLDEN;";
    expect(protectedImportViolations(EXCEPTION_FILE, mention).join()).not.toContain("mentions");
    expect(protectedImportViolations(SCANNER_SELF, mention)).toEqual([]);
    for (const f of ["game/dragon/scene/boundary.test.tsx", "game/dragon/scene/lab/boundary.test.ts", "game/dragon/boundary.test.ts", "game/dragon/scene/nonInterference.test.tsx", "game/dragon/scene/snapshot.test.ts"]) {
      has(protectedImportViolations(f, mention), "mentions a protected name");
    }
    // Ordinary words are not flagged
    expect(protectedImportViolations(vis, "const replayButton = 1; const replayed = 2; const GOLDEN_RATIO = 1.618; // replay GOLDEN hashHex\nconst s = a.replayLog;")).toEqual([]);
    // Everything outside the visual layer may still use the names for other purposes (Classic Mode, engine code)
    expect(protectedImportViolations("game/engine.test.ts", `${imp("replay", "./replay")}\nconst r = ns.replay(x);`)).toEqual([]);
    // Documented limits: a computed property name cannot be read statically, so this passes the scanner
    expect(protectedImportViolations(vis, `${ns}const k = ["re", "play"].join(""); (ns as any)[k](log);`)).toEqual([]);
  });

  it("adversarial: path spellings cannot hide a protected module", () => {
    const unlisted = "game/flight/Unlisted.ts";
    for (const spec of [
      "../world3d/replay",
      "../world3d/replay.ts",
      "../world3d/replay.js",
      "../world3d/replay.mts",
      "../world3d/replay/",
      "../world3d/replay/index",
      "../world3d/./replay",
      "../world3d/../world3d/replay",
      "../world3d/Replay",
      "../WORLD3D/REPLAY",
      "../world3d//replay",
      "@/game/world3d/replay",
      "@/game/world3d/../world3d/replay",
      "@/game/world3d/scripted",
      "@/Game/World3D/Scripted.ts",
      "src/game/world3d/replay",
      "game/world3d/scripted",
      "game/world3d/scripted.ts",
    ]) {
      for (const src of [imp("x", spec), `${IMPORT} "${spec}";`, `export * ${FROM} "${spec}";`, `const m = ${IMPORT}("${spec}");`, `const m = ${"req" + "uire"}("${spec}");`]) {
        // Two slashes in a row inside a string look like the start of a comment to this scanner, so the rest of
        // that line is unreadable. Such a line must still fail, through the parse-failure or fail-closed rules.
        const found = [...protectedImportViolations(unlisted, src), ...nonLiteralLoadingViolations(unlisted, src)];
        expect(found.length, `${spec} | ${src}`).toBeGreaterThan(0);
      }
    }
    // The same spellings from inside the visual layer (relative paths adjusted by depth)
    for (const spec of ["../../world3d/Replay", "../../world3d/replay/", "../../world3d/./replay.ts", "@/GAME/world3d/replay", "src/game/world3d/scripted"]) {
      has(protectedImportViolations(pathFor("snapshot.ts"), imp("x", spec)), "protected module");
    }
    // A case variant is the same module, so the exact approved names still pass for a listed file
    expect(protectedImportViolations("game/flight/session.test.ts", imp("replay", "../world3d/Replay"))).toEqual([]);
    has(protectedImportViolations("game/flight/session.test.ts", imp("GOLDEN", "../world3d/Replay")), "outside the approved");
    // The V14 check inside scene/ also sees a case variant
    has(checkFile(pathFor("snapshot.ts"), imp("replay", "../../world3d/Replay")), "V14");
    // Resolution itself
    expect(resolveTarget("a/b.ts", "src/game/x")).toEqual({ internal: true, id: "game/x" });
    expect(resolveTarget("a/b.ts", "game/x/")).toEqual({ internal: true, id: "game/x" });
    expect(resolveTarget("a/b.ts", "@/game/a/../x")).toEqual({ internal: true, id: "game/x" });
    expect(resolveTarget("a/b.ts", "react")).toEqual({ internal: false, id: "react" });
    expect(resolveTarget("a/b.ts", "next/dynamic")).toEqual({ internal: false, id: "next/dynamic" });
    // Documented limit: an alias this test does not know about (tsconfig is not visible) looks like a package
    expect(resolveTarget("a/b.ts", "~/game/world3d/replay").internal).toBe(false);
  });

  it("requires every file to be in the manifest and every test to sit beside a module", () => {
    has(checkFile(pathFor("surprise.ts"), "export const a = 1;"), "not in the boundary manifest");
    has(checkFile(pathFor("surprise.test.ts"), "export const a = 1;"), "not in the boundary manifest");
    expect(checkFile(pathFor("fx/pool.test.ts"), imp("a", "../snapshot"))).toEqual([]);
    expect(checkFile("game/flight/session.ts", imp("a", "../dragon/scene/snapshot"))).toEqual([]); // governed by the reverse scan instead
  });

  it("limits the Temple Lab route to lab/ modules", () => {
    expect(checkFile(ROUTE, imp("TempleLabClient", "@/game/dragon/scene/lab/TempleLabClient"))).toEqual([]);
    has(checkFile(ROUTE, imp("snapshot", "@/game/dragon/scene/snapshot")), "only lab/ modules");
    has(checkFile(ROUTE, imp("SANDBOX", "@/game/world3d/world")), "may not import first-party");
    has(checkFile(ROUTE, imp("x", "three")), "not allowed");
  });

  it("parses the import forms used in this codebase", () => {
    const multi = `${IMPORT} type {\r\n  A,\r\n  B as C,\r\n} ${FROM} "x";\n${IMPORT} def, { type D, E } ${FROM} "y";\nexport * ${FROM} "z";\n${IMPORT} "side";`;
    const p = parseImports(multi);
    expect(p.imports.map((i) => i.spec).sort()).toEqual(["side", "x", "y", "z"]);
    const x = p.imports.find((i) => i.spec === "x");
    expect(x?.names.map((n) => n.name)).toEqual(["A", "B"]);
    expect(x?.typeOnly).toBe(true);
    const y = p.imports.find((i) => i.spec === "y");
    expect(y?.names).toEqual([
      { name: "D", isType: true },
      { name: "E", isType: false },
      { name: "default", isType: false },
    ]);
    expect(y?.typeOnly).toBe(false);
  });

  it("resolves relative and alias specifiers", () => {
    expect(resolveTarget(`${SCENE}/snapshot.ts`, "../../world3d/flight")).toEqual({ internal: true, id: "game/world3d/flight" });
    expect(resolveTarget(`${SCENE}/lab/A.tsx`, "../snapshot")).toEqual({ internal: true, id: `${SCENE}/snapshot` });
    expect(resolveTarget("app/x/page.tsx", "@/game/dragon/Dragon")).toEqual({ internal: true, id: "game/dragon/Dragon" });
    expect(resolveTarget("a.ts", "three")).toEqual({ internal: false, id: "three" });
  });

  it("detects import cycles", () => {
    const g = new Map<string, string[]>([
      ["a", ["b"]],
      ["b", ["c"]],
      ["c", ["a"]],
      ["d", ["a"]],
    ]);
    expect(findCycles(g)).toEqual([["a", "b", "c", "a"]]);
    expect(findCycles(new Map([["a", ["b"]], ["b", []]]))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Review round 4: comment stripping must not hide code, and every source extension is scanned.

describe("boundary: comments are found with the TypeScript tokenizer, so strings cannot hide code", () => {
  const REQ = "req" + "uire";
  /** The previous implementation, kept only to show that the adversarial sources below really fooled it. */
  const legacyStripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\'"`])\/\/[^\n]*/g, "$1");
  const OUT = "game/flight/Unlisted.ts";

  type Payload = { label: string; path: string; src: string; marker: string; check: (s: string) => string[] };
  const payloads: Payload[] = [
    { label: "protected static import statement", path: OUT, src: imp("replay", "../world3d/replay"), marker: "world3d/replay", check: (s) => protectedImportViolations(OUT, s) },
    { label: "protected dynamic import call", path: OUT, src: `const m = ${IMPORT}("../world3d/replay");`, marker: "world3d/replay", check: (s) => protectedImportViolations(OUT, s) },
    { label: "protected require call", path: OUT, src: `const m = ${REQ}("../world3d/scripted");`, marker: "world3d/scripted", check: (s) => protectedImportViolations(OUT, s) },
    { label: "protected re-export", path: OUT, src: `export * ${FROM} "../world3d/scripted";`, marker: "world3d/scripted", check: (s) => protectedImportViolations(OUT, s) },
    { label: "scene static import statement", path: OUT, src: imp("x", "@/game/dragon/scene/snapshot"), marker: "dragon/scene/snapshot", check: (s) => sceneReachViolations(OUT, s) },
    { label: "scene dynamic import call", path: OUT, src: `const m = ${IMPORT}("@/game/dragon/scene/snapshot");`, marker: "dragon/scene/snapshot", check: (s) => sceneReachViolations(OUT, s) },
    { label: "scene require call", path: OUT, src: `const m = ${REQ}("../dragon/scene/snapshot");`, marker: "dragon/scene/snapshot", check: (s) => sceneReachViolations(OUT, s) },
    { label: "non-literal dynamic import call", path: OUT, src: `const m = ${IMPORT}(secretName);`, marker: "secretName", check: (s) => nonLiteralLoadingViolations(OUT, s) },
    { label: "non-literal require call", path: OUT, src: `const m = ${REQ}(secretName);`, marker: "secretName", check: (s) => nonLiteralLoadingViolations(OUT, s) },
    { label: "namespace access to replay in the visual layer", path: "game/dragon/Ns.ts", src: "const r = ns.replay;", marker: "ns.replay", check: (s) => protectedImportViolations("game/dragon/Ns.ts", s) },
  ];

  /** Valid source in which a comment opener sits inside a string, template, regex or JSX text. `hides` records whether the old stripper lost the payload. */
  const carriers: { label: string; wrap: (p: string) => string; hides: boolean }[] = [
    { label: "double-quoted string with //", wrap: (p) => `const a = "a//b"; ${p}`, hides: true },
    { label: "single-quoted string with //", wrap: (p) => `const a = 'a//b'; ${p}`, hides: true },
    { label: "template literal with //", wrap: (p) => `const a = \`a//b\`; ${p}`, hides: true },
    { label: "template substitution holding a string with //", wrap: (p) => `const a = \`x\${"a//b"}y\`; ${p}`, hides: true },
    { label: "nested template with //", wrap: (p) => `const a = \`\${\`a//b\`}\`; ${p}`, hides: true },
    { label: "object property string with //", wrap: (p) => `const o = { u: "a//b", v: 1 }; ${p}`, hides: true },
    { label: "url in a string, then a block opener", wrap: (p) => `const u = "https://example.com/*"; ${p}\nconst v = "*/x";`, hides: true },
    { label: "string block opener, then a closer in another string", wrap: (p) => `const a = "/*"; ${p}\nconst b = "*/";`, hides: true },
    { label: "multi-line template with a block opener", wrap: (p) => `const a = \`\n/* open\n\`; ${p}\nconst b = "*/";`, hides: true },
    { label: "JSX text with //", wrap: (p) => `const a = <p>a // b</p>; ${p}`, hides: true },
    { label: "JSX text with a block opener", wrap: (p) => `const a = <p>/*</p>; ${p}\nconst b = <p>*/</p>;`, hides: true },
    { label: "string with an escaped quote, then //", wrap: (p) => `const a = "q\\"//"; ${p}`, hides: false },
    { label: "regular expression with a quote and slashes", wrap: (p) => String.raw`const r = /"\/\//; ${p}` + "\nconst q = /'/;", hides: false },
    { label: "division, no comment", wrap: (p) => `const x = a / b / c; ${p}`, hides: false },
    { label: "real comment on the previous line", wrap: (p) => `const a = 1; // note\n${p}`, hides: false },
  ];

  it("keeps the code that follows a comment opener inside a string, template, regex or JSX text", () => {
    for (const c of carriers) {
      for (const p of payloads) {
        const src = c.wrap(p.src);
        const kept = stripComments(src);
        expect(kept.includes(p.marker), `${c.label} | ${p.label}: stripComments must keep the statement`).toBe(true);
        expect(p.check(src).length, `${c.label} | ${p.label}: violation must be detected`).toBeGreaterThan(0);
        // The old stripper lost the statement in exactly the carriers flagged here, so these tests discriminate.
        expect(!legacyStripComments(src).includes(p.marker), `${c.label} | ${p.label}: old stripper behaviour`).toBe(c.hides);
      }
    }
    expect(carriers.filter((c) => c.hides).length).toBeGreaterThanOrEqual(10);
  });

  it("still removes real comments, wherever they sit", () => {
    for (const p of payloads) {
      const sources = [
        `// ${p.src}`,
        `/* ${p.src} */`,
        `/**\n * ${p.src}\n */\nconst z = 1;`,
        `const a = "x"; // ${p.src}`,
        `const a = "a//b"; // ${p.src}`,
        `const a = "a//b"; /* ${p.src} */ const b = 1;`,
        `const a = \`\${/* ${p.src} */ 1}\`;`,
        `const a = <p>{/* ${p.src} */}</p>;`,
        `const a = 1; /* it's "quoted" \` ${p.src} */ const b = 2;`,
        `const a = 1; // it's "quoted" \` ${p.src}`,
        `const a = "a//b";\n// ${p.src}\nconst b = "*/";`,
        `const a = { x: 1 /* ${p.src} */, y: 2 };`,
        `${"const k = 1;"}\n// ${p.src}`, // comment on the last line, no newline after it
      ];
      for (const src of sources) {
        expect(stripComments(src).includes(p.marker), `${p.label} | ${src}`).toBe(false);
        expect(p.check(src), `${p.label} | ${src}`).toEqual([]);
      }
    }
  });

  it("keeps length and line breaks, so other rules see the same layout", () => {
    const samples = [`const a = "a//b"; // c\n/* d\ne */ const f = 1;\r\nconst g = \`h//i\`;`, "", "// only a comment", "const a = 1;\n"];
    for (const s of samples) {
      const out = stripComments(s);
      expect(out.length).toBe(s.length);
      expect(out.split("\n").length).toBe(s.split("\n").length);
    }
    // A comment between tokens leaves a gap, so the tokens on both sides do not fuse
    expect(parseImports(`${IMPORT}/**/{ a }/**/${FROM}/**/"m";`).imports.map((i) => i.spec)).toEqual(["m"]);
  });

  it("reads every file in the real tree without changing its length", () => {
    for (const f of walk(SRC_DIR)) {
      const text = read(f);
      expect(stripComments(text).length, f).toBe(text.length);
    }
  });

  it("documented limit: text inside a string that looks like an import is still read as one (fails closed)", () => {
    const asString = `const s = '${imp("replay", "../world3d/replay")}';`;
    expect(protectedImportViolations(OUT, asString).length).toBeGreaterThan(0);
    expect(parseImports(asString).imports.length).toBe(1);
  });

  it("the compiler is only available to this one test file", () => {
    const useTs = imp("createSourceFile", "typescript");
    expect(checkFile(pathFor("boundary.test.ts"), useTs)).toEqual([]);
    expect(checkFile(pathFor("boundary.test.ts"), imp("createRequire", "node:module"))).toEqual([]);
    has2(checkFile(pathFor("boundary.test.ts"), imp("Module", "node:module")), "found Module");
    has2(checkFile(pathFor("snapshot.test.ts"), useTs), 'package "typescript" is not allowed');
    has2(checkFile(pathFor(NON_INTERFERENCE), useTs), 'package "typescript" is not allowed');
    has2(checkFile(pathFor("snapshot.ts"), useTs), 'package "typescript" is not allowed');
    has2(checkFile(pathFor("snapshot.test.ts"), imp("createRequire", "node:module")), 'package "node:module" is not allowed');
  });
});

function has2(v: string[], text: string) {
  expect(v.join("\n")).toContain(text);
}

describe("boundary: every source extension is scanned, and the excluded ones are explicit", () => {
  const SOURCE = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".d.ts", ".TS", ".Js", ".JSX"];
  const OUT = "game/flight/Unlisted";

  it("classifies extensions", () => {
    for (const ext of SOURCE) expect(extensionKind(`a/b/file${ext}`), ext).toBe("source");
    for (const ext of [".css", ".json", ".md", ".svg", ".png", ".woff2", ".ICO", ".Json"]) expect(extensionKind(`a/file${ext}`), ext).toBe("non-code");
    // Anything else must be classified by an owner-reviewed edit to NON_CODE_EXTENSIONS
    for (const name of ["a/file.vue", "a/file.svelte", "a/file.mdx", "a/file.astro", "a/file.wasm", "a/file.node", "a/file.graphql", "a/Makefile", "a/file", "a/.env", "a/file.tsx.bak", "a/file.ts.txt.zip"]) {
      expect(extensionKind(name), name).toBe("unknown");
    }
    // A name that only looks like source
    expect(extensionKind("a/ts")).toBe("unknown");
    expect(extensionKind("a/file.test")).toBe("unknown");
    expect(NON_CODE_EXTENSIONS.has(".ts")).toBe(false);
    for (const ext of NON_CODE_EXTENSIONS) expect(extensionKind(`x${ext}`)).toBe("non-code");
  });

  it("the real tree has only source files and explicitly non-code files", () => {
    const files = walkFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((f) => extensionKind(f) === "unknown")).toEqual([]);
    expect(walk(SRC_DIR).length).toBe(files.filter((f) => extensionKind(f) === "source").length);
  });

  it("the whole-src rules apply the same way to every source extension", () => {
    for (const ext of SOURCE) {
      const f = `${OUT}${ext}`;
      has2(protectedImportViolations(f, imp("replay", "../world3d/replay")), "not on the protected-module importer allowlist");
      has2(protectedImportViolations(f, `const m = ${IMPORT}("../world3d/scripted");`), "dynamic loading of protected module");
      has2(protectedImportViolations(f, `const m = ${"req" + "uire"}("../world3d/scripted");`), "require of protected module");
      has2(sceneReachViolations(f, imp("x", "@/game/dragon/scene/snapshot")), "reaches scene/");
      has2(sceneReachViolations(f, `const m = ${IMPORT}("@/game/dragon/scene/snapshot");`), "reaches scene/");
      has2(nonLiteralLoadingViolations(f, `const m = ${IMPORT}(name);`), "non-literal dynamic import call");
      has2(nonLiteralLoadingViolations(f, `const m = ${"req" + "uire"}(name);`), "non-literal require call");
    }
    // The listed path in any other extension is a different file, so it is not on the allowlist
    for (const ext of SOURCE.filter((e) => e !== ".tsx")) {
      has2(protectedImportViolations(`game/flight/FlightClient${ext}`, imp("replay", "../world3d/replay")), "importer allowlist");
    }
    // Visual layer
    for (const ext of SOURCE) {
      has2(protectedImportViolations(`game/dragon/Ns${ext}`, "const r = ns.replay;"), "uses member access .replay");
      has2(protectedImportViolations(`game/dragon/Ns${ext}`, imp("replay", "../world3d/replay")), "only game/dragon/scene/nonInterference.test.ts may");
    }
  });

  it("a new file of any other source extension inside scene/ is unclassified, and a lookalike of the V14 file gets nothing", () => {
    for (const ext of [".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"]) {
      expect(classify(pathFor(`extra${ext}`)), ext).toBe("unclassified");
      expect(classify(pathFor(`extra.test${ext}`)), ext).toBe("unclassified");
      expect(classify(pathFor(`lab/extra${ext}`)), ext).toBe("unclassified");
      has2(checkFile(pathFor(`extra${ext}`), "export const a = 1;"), "not in the boundary manifest");
      has2(protectedImportViolations(pathFor(`nonInterference.test${ext}`), imp("replay", "../../world3d/replay")), "only game/dragon/scene/nonInterference.test.ts may");
    }
  });

  it("the scene tree and the protected-importer allowlist hold only .ts and .tsx today", () => {
    expect(sceneFiles.every((f) => /\.tsx?$/.test(f))).toBe(true);
    for (const f of Object.keys(IMPORTER_ALLOWLIST)) expect(/\.tsx?$/.test(f), f).toBe(true);
  });
});

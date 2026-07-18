import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import {
  semanticConfigSchema,
  type Model,
  type SemanticConfig,
  type Source,
} from "./schema.js";

/** Loads and validates the semantic layer. Fails loudly on a malformed file. */
export function loadSemanticConfig(path: string): SemanticConfig {
  let raw: unknown;
  try {
    raw = parseYaml(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`Failed to read/parse semantic file at ${path}: ${(err as Error).message}`);
  }

  const parsed = semanticConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid semantic config (${path}):\n${parsed.error.message}`);
  }

  const config = parsed.data;

  // Cross-reference checks the schema can't express on its own.
  const sourceNames = new Set(config.sources.map((s) => s.name));
  for (const model of config.models) {
    if (!sourceNames.has(model.source)) {
      throw new Error(`Model "${model.name}" references unknown source "${model.source}".`);
    }
  }

  return config;
}

/** Convenience lookups used by the engine. */
export class SemanticIndex {
  private readonly models = new Map<string, Model>();
  private readonly sources = new Map<string, Source>();

  constructor(public readonly config: SemanticConfig) {
    for (const s of config.sources) this.sources.set(s.name, s);
    for (const m of config.models) this.models.set(m.name, m);
  }

  model(name: string): Model {
    const m = this.models.get(name);
    if (!m) {
      throw new Error(`Unknown model "${name}". Available: ${[...this.models.keys()].join(", ")}`);
    }
    return m;
  }

  sourceForModel(model: Model): Source {
    const s = this.sources.get(model.source);
    if (!s) throw new Error(`Model "${model.name}" references unknown source "${model.source}".`);
    return s;
  }

  listModels(): Model[] {
    return [...this.models.values()];
  }
}

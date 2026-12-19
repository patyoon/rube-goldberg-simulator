/** Writes the saved-state JSON Schema to schema/app-state.schema.json. */
import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { AppState } from "../src/model/schema";

const out = new URL("../schema/app-state.schema.json", import.meta.url);
mkdirSync(new URL(".", out), { recursive: true });
const schema = z.toJSONSchema(AppState, { io: "input", unrepresentable: "any" });
writeFileSync(out, JSON.stringify(schema, null, 2) + "\n");
console.log(`wrote ${out.pathname}`);

import { expect, test } from "bun:test";
import policies from "../gateway/policies.json";
import local from "../gateway/local.toml";

interface LocalConfig {
  "local-dev": { routes: { policies: { id: string }[] }[] };
}

/** The local gateway spells the same policy with snake_case keys and its own keyspace field. */
function inLocalSpelling(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inLocalSpelling);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key === "keyspaces" ? "key_space_ids" : key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`),
      inLocalSpelling(inner),
    ]),
  );
}

test("the local gateway runs the same policies as a deployment", () => {
  const deployed = policies.map(({ name: _name, ...policy }) => policy);
  const { routes } = (local as LocalConfig)["local-dev"];
  const onYourMachine = routes[0]?.policies.map(({ id: _id, ...policy }): unknown =>
    JSON.parse(JSON.stringify(policy).replace("${UNKEY_KEYSPACE_ID}", "ks_REPLACE_ME")),
  );
  expect(inLocalSpelling(deployed)).toEqual(onYourMachine);
});

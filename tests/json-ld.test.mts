import assert from "node:assert/strict";
import { test } from "node:test";

import { serializeJsonLd } from "../lib/json-ld.ts";

test("escapes < so a value cannot close the script tag, and round-trips", () => {
  const input = { name: 'a </script><b> "q"' };
  const out = serializeJsonLd(input);
  assert.ok(!out.includes("</script"));
  assert.ok(!out.includes("<"));
  assert.deepEqual(JSON.parse(out), input);
});

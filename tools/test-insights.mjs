import assert from "node:assert/strict";
import { summarize } from "../client/features/insights/summary.ts";
const row = { agent_id:"demo", squad_id:"group", task_count:1, input_tokens:3, output_tokens:2 };
const other = { ...row, agent_id:"second", cost_usd_ticks:45 };
const result = summarize([row,other], [row], [{...row, total_seconds:21}], "squad");
assert.deepEqual(result,[{id:"group", count:2, tokens:10, ticks:45, failed:1, seconds:21}]);
assert.equal(summarize([row,other],[],[],"agent").length,2);
assert.equal(summarize([row],[],[],"agent")[0].ticks,undefined);
console.log("usage aggregation passed");

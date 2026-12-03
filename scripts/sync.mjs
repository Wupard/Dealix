import { sync } from '../lib/sync.mjs';

const result = await sync();
console.log(JSON.stringify(result));
if (result.busy) process.exitCode = 75;

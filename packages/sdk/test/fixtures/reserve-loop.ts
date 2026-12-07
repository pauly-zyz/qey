// Child process for the crash test: reserves leaves forever and prints each index only AFTER the
// reservation is durable (exactly where a real signer would start signing).
import { LeafStateManager } from "../../src/index.js";
import { FileStateBackend } from "../../src/node.js";

const path = process.argv[2]!;
const s = await LeafStateManager.open(new FileStateBackend(path), {
  keysetKey: "99801:0xabc:2",
  size: 1024,
});
for (;;) {
  const i = await s.reserve();
  process.stdout.write(`${i}\n`);
}

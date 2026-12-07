import { LeafStateManager, StateLockedError } from "../../src/index.js";
import { FileStateBackend } from "../../src/node.js";

const path = process.argv[2]!;
try {
  const s = await LeafStateManager.open(new FileStateBackend(path), {
    keysetKey: "99801:0xabc:2",
    size: 64,
  });
  const i = await s.reserve();
  process.stdout.write(`LEAF ${i}\n`);
  await new Promise((r) => setTimeout(r, 300));
  await s.close();
} catch (e) {
  if (e instanceof StateLockedError) {
    process.stdout.write("LOCKED\n");
    process.exit(3);
  }
  throw e;
}

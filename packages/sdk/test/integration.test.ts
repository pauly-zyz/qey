import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeFunctionData, erc20Abi, parseEther, type Address, type Hex } from "viem";
import {
  Keyset,
  LeafStateManager,
  MemoryStateBackend,
  NATIVE,
  OwnerClient,
  PolicyViolationError,
  QkeyClient,
  agentVaultAbi,
  createVaultArgs,
  keysetKey,
  predictVaultAddress,
  vaultFactoryAbi,
  type PolicyInput,
} from "../src/index.js";
import {
  anvilBinary,
  deploy,
  devAccount,
  haveArtifacts,
  startAnvil,
  type Anvil,
} from "./helpers/anvil.js";

const enabled = !!anvilBinary() && haveArtifacts();

describe.skipIf(!enabled)("SDK <-> contracts on anvil", () => {
  let a: Anvil;
  let factory: Address;
  let token: Address;
  let vault: Address;
  let agent: QkeyClient;
  let owner: OwnerClient;
  let agentKs: Keyset;
  const recipient = devAccount(5).address;
  const guardian = devAccount(6);
  let stateN = 0;

  async function stateFor(ks: Keyset) {
    return LeafStateManager.open(new MemoryStateBackend(`int-${stateN++}`), {
      keysetKey: keysetKey(ks.info.chainId, ks.info.vault, ks.info.keysetId),
      size: ks.size,
    });
  }

  beforeAll(async () => {
    a = await startAnvil();
    const deployer = devAccount(0).address;
    factory = await deploy(a, "VaultFactory.sol", "VaultFactory", [
      deployer,
      NATIVE,
      2n ** 256n - 1n,
      2n ** 256n - 1n,
    ]);
    token = await deploy(a, "QKEYToken.sol", "QKEYToken", [deployer]);

    const salt = `0x${"01".repeat(32)}` as Hex;
    vault = await predictVaultAddress(a.publicClient, factory, deployer, salt);
    const chainId = BigInt(a.chain.id);
    const ownerKs = Keyset.generate({ chainId, vault, keysetId: 1n, height: 4 });
    agentKs = Keyset.generate({ chainId, vault, keysetId: 2n, height: 4 });
    const policy: PolicyInput = {
      config: {
        expiry: 0n,
        paused: false,
        allowAnyNativeRecipient: false,
        maxRelayerFee: parseEther("0.01"),
      },
      limits: [
        { token: NATIVE, maxPerTx: parseEther("1"), dailyLimit: parseEther("2") },
        { token, maxPerTx: parseEther("100"), dailyLimit: parseEther("150") },
      ],
      allows: [
        { target: recipient, selector: "0x00000000", allowed: true },
        { target: token, selector: "0xa9059cbb", allowed: true },
      ],
    };
    const w = a.wallet(0);
    const hash = await w.writeContract({
      address: factory,
      abi: vaultFactoryAbi,
      functionName: "createVault",
      args: createVaultArgs({
        salt,
        ownerRoot: ownerKs.info.root,
        ownerHeight: 4,
        agentRoot: agentKs.info.root,
        agentHeight: 4,
        guardian: guardian.address,
        policy,
      }),
      account: w.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash });
    await w.sendTransaction({
      to: vault,
      value: parseEther("10"),
      account: w.account!,
      chain: a.chain,
    });
    const mint = await w.writeContract({
      address: token,
      abi: [
        {
          type: "function",
          name: "mint",
          stateMutability: "nonpayable",
          inputs: [{ type: "address" }, { type: "uint256" }],
          outputs: [],
        },
      ],
      functionName: "mint",
      args: [vault, parseEther("1000")],
      account: w.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash: mint });

    // Any ECDSA account can submit (it only pays gas; it never controls funds).
    const submitter = { type: "direct" as const, wallet: a.wallet(1) };
    agent = new QkeyClient({
      publicClient: a.publicClient,
      vault,
      keyset: agentKs,
      state: await stateFor(agentKs),
      submitter,
      trackedTokens: [token],
    });
    owner = new OwnerClient({
      publicClient: a.publicClient,
      vault,
      keyset: ownerKs,
      state: await stateFor(ownerKs),
      submitter,
    });
  }, 60_000);

  afterAll(() => a?.stop());

  it("reports status", async () => {
    const s = await agent.getStatus();
    expect(s.keysetActive).toBe(true);
    expect(s.keysLeftOnChain).toBe(16n);
    expect(s.keysLeftLocal).toBe(16);
    expect(s.assets[0]!.balance).toBe(parseEther("10"));
    expect(s.assets[1]!.symbol).toBe("tQKEY");
    expect(s.assets[1]!.remainingDaily).toBe(parseEther("150"));
  });

  it("transfers HYPE and burns exactly one leaf", async () => {
    const before = await a.publicClient.getBalance({ address: recipient });
    const r = await agent.transfer({ to: recipient, amount: parseEther("0.5") });
    expect(r.leafIndex).toBe(0);
    expect(await a.publicClient.getBalance({ address: recipient })).toBe(
      before + parseEther("0.5"),
    );
    expect(
      await a.publicClient.readContract({
        address: vault,
        abi: agentVaultAbi,
        functionName: "isLeafUsed",
        args: [2n, 0n],
      }),
    ).toBe(true);
    expect(agent.state.remaining()).toBe(15);
  });

  it("transfers ERC-20 within limits", async () => {
    const r = await agent.transfer({ to: recipient, amount: parseEther("60"), token });
    expect(r.leafIndex).toBe(1);
    const bal = await a.publicClient.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [recipient],
    });
    expect(bal).toBe(parseEther("60"));
  });

  it("rejects policy violations locally without using a leaf", async () => {
    const left = agent.state.remaining();
    await expect(
      agent.transfer({ to: recipient, amount: parseEther("1.5") }),
    ).rejects.toBeInstanceOf(PolicyViolationError);
    await expect(agent.transfer({ to: devAccount(7).address, amount: 1n })).rejects.toThrow(
      /not allowlisted/,
    );
    await expect(
      agent.transfer({ to: recipient, amount: parseEther("100"), token }),
    ).rejects.toThrow(/remaining daily/);
    expect(agent.state.remaining()).toBe(left);
  });

  it("simulate() explains the outcome", async () => {
    const res = await agent.simulate({ target: recipient, value: parseEther("0.1"), data: "0x" });
    expect(res.ok).toBe(true);
    expect(res.spends[0]!.remainingAfter).toBe(parseEther("1.4"));
  });

  it("freeze blocks the agent; owner unfreezes", async () => {
    const g = a.wallet(6);
    const h = await g.writeContract({
      address: vault,
      abi: agentVaultAbi,
      functionName: "freeze",
      account: g.account!,
      chain: a.chain,
    });
    await a.publicClient.waitForTransactionReceipt({ hash: h });
    await expect(agent.transfer({ to: recipient, amount: 1n })).rejects.toThrow(/frozen/);
    await owner.unfreeze();
    expect(
      await a.publicClient.readContract({
        address: vault,
        abi: agentVaultAbi,
        functionName: "frozen",
      }),
    ).toBe(false);
  });

  it("owner withdraws and updates policy", async () => {
    const to = devAccount(8).address;
    const before = await a.publicClient.getBalance({ address: to });
    await owner.withdraw({ to, amount: parseEther("1") });
    expect(await a.publicClient.getBalance({ address: to })).toBe(before + parseEther("1"));
    await owner.setPolicy({
      config: { expiry: 0n, paused: false, allowAnyNativeRecipient: true, maxRelayerFee: 0n },
      limits: [],
      allows: [],
    });
    await agent.transfer({ to: devAccount(9).address, amount: 1n });
  });

  it("exhausts the keyset, then refill restores the agent", async () => {
    while (agent.state.remaining() > 0) {
      await agent.call({
        target: token,
        value: 0n,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "transfer",
          args: [recipient, 1n],
        }),
      });
    }
    await expect(agent.transfer({ to: recipient, amount: 1n })).rejects.toThrow(/no unused keys/);
    const nextId = await owner.nextKeysetId();
    const fresh = Keyset.generate({
      chainId: BigInt(a.chain.id),
      vault,
      keysetId: nextId,
      height: 5,
    });
    await owner.refill({ root: fresh.info.root, height: 5, expectedKeysetId: nextId });
    const agent2 = new QkeyClient({
      publicClient: a.publicClient,
      vault,
      keyset: fresh,
      state: await stateFor(fresh),
      submitter: { type: "direct", wallet: a.wallet(2) },
    });
    const s = await agent2.getStatus();
    expect(s.keysetActive).toBe(true);
    expect(s.keysLeftOnChain).toBe(32n);
    await agent2.transfer({ to: recipient, amount: 1n });
    const old = await agent.simulate({ target: recipient, value: 1n, data: "0x" });
    expect(old.reasons.join()).toMatch(/not the active agent keyset/);
  }, 60_000);
});

"use client";

import { useEffect, useRef, useState } from "react";
import { useBlockNumber, useReadContracts } from "wagmi";
import { formatEther } from "viem";
import { vaultFactoryAbi } from "@qey/sdk";
import { publicConfig } from "@/lib/config";

function Ticker({ value }: { value: bigint | undefined }) {
  const [flash, setFlash] = useState(false);
  const prev = useRef<bigint | undefined>(undefined);
  useEffect(() => {
    if (value === undefined || prev.current === value) return;
    const first = prev.current === undefined;
    prev.current = value;
    if (first) return;
    const on = setTimeout(() => setFlash(true), 0);
    const off = setTimeout(() => setFlash(false), 600);
    return () => {
      clearTimeout(on);
      clearTimeout(off);
    };
  }, [value]);
  return (
    <span className={`transition-colors duration-500 ${flash ? "text-accent" : "text-white"}`}>
      {value === undefined ? "—" : `#${value.toLocaleString("en-US")}`}
    </span>
  );
}

/** Live numbers read straight from the chain: latest block and vaults created. */
export function LiveStats({ createFeeWei }: { createFeeWei: string }) {
  const { data: block } = useBlockNumber({ watch: true, query: { refetchInterval: 2000 } });
  const factory = publicConfig.factory;
  const { data } = useReadContracts({
    allowFailure: true,
    contracts: factory
      ? [
          { address: factory, abi: vaultFactoryAbi, functionName: "vaultCount" },
          { address: factory, abi: vaultFactoryAbi, functionName: "maxVaults" },
        ]
      : [],
    query: { enabled: !!factory, refetchInterval: 15_000 },
  });
  const count = data?.[0]?.result as bigint | undefined;
  const max = data?.[1]?.result as bigint | undefined;
  const network = publicConfig.chainId === 99901 ? "Elysium mainnet" : "Elysium";

  const cells: [string, React.ReactNode][] = [
    [
      "Network",
      <span key="n" className="text-white">
        {network}
      </span>,
    ],
    ["Latest block", <Ticker key="b" value={block} />],
    [
      "Vaults created",
      <span key="v" className="text-white">
        {count === undefined ? "—" : count.toString()}
        {max !== undefined && max > 0n ? (
          <span className="text-neutral-500"> / {max.toString()} cap</span>
        ) : null}
      </span>,
    ],
    [
      "Create fee",
      <span key="f" className="text-white">
        {formatEther(BigInt(createFeeWei))} HYPE
      </span>,
    ],
  ];

  return (
    <div className="card spot flex flex-col gap-4 !p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-2 font-mono text-xs tracking-[0.2em] text-accent uppercase">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
        </span>
        Live
      </div>
      <dl className="grid flex-1 grid-cols-2 gap-4 sm:grid-cols-4 sm:pl-6">
        {cells.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-neutral-500">{k}</dt>
            <dd className="mt-0.5 font-mono text-sm tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

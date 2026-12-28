import path from "node:path";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

const repoRoot = path.join(process.cwd(), "../..");

/** @type {(phase: string) => import('next').NextConfig} */
export default function nextConfig(phase) {
	const isDev = phase === PHASE_DEVELOPMENT_SERVER;

	return {
		agentRules: false,
		experimental: {
			agentUpgrade: false,
		},
		images: {
			unoptimized: true,
		},
		...(isDev
			? {
					outputFileTracingRoot: repoRoot,
					turbopack: {
						root: repoRoot,
					},
				}
			: {
					outputFileTracingRoot: process.cwd(),
				}),
	};
}

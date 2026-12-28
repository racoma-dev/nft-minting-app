import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
	...nextVitals,
	...nextTs,
	{
		rules: {
			// Legacy client components trigger this React Compiler advisory rule
			// from async data-loading effects. Keep it disabled to avoid a broad
			// behavior-changing refactor during the framework migration.
			"react-hooks/set-state-in-effect": "off",
		},
	},
	globalIgnores([
		".next/**",
		"out/**",
		"build/**",
		".open-next/**",
		".wrangler/**",
		"next-env.d.ts",
		"cloudflare-env.d.ts",
	]),
]);

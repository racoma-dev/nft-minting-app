"use client";

import { Button } from "@/components/ui/button";
import { useWalletAvailable, useWeb3ModalTheme } from "@/context/web3modal";
import { AppKitButton } from "@reown/appkit/react";
import { useTheme } from "next-themes";
import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";
import { MobileNav } from "./mobile-nav";
import { ModeToggle } from "./mode-toggle";
import NavMenu from "./nav-menu";

export default function Header() {
	const { theme } = useTheme();
	const { setThemeMode } = useWeb3ModalTheme();
	const isWalletAvailable = useWalletAvailable();

	useEffect(() => {
		if (theme) {
			const mode = theme === "system" ? "light" : (theme as "light" | "dark");
			setThemeMode(mode);
		}
	}, [theme, setThemeMode]);

	return (
		<header className="border-b">
			<div className="h-16 container flex items-center justify-between">
				<h1>
					<div className="lg:hidden">
						<MobileNav />
					</div>
					<div className="hidden lg:block">
						<Link href="/">
							<Image src="/image/logo.svg" alt="logo" width={40} height={40} />
						</Link>
					</div>
				</h1>
				<div className="flex items-center gap-4">
					<div className="hidden lg:block">
						<NavMenu />
					</div>
					{isWalletAvailable ? (
						<AppKitButton />
					) : (
						<Button
							variant="outline"
							size="sm"
							disabled
							title="Wallet connection is unavailable because NEXT_PUBLIC_PROJECT_ID is not configured."
						>
							Wallet Unavailable
						</Button>
					)}
					<ModeToggle />
				</div>
			</div>
		</header>
	);
}

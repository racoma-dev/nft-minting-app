import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}

const withProtocol = (url: string) =>
	url.startsWith("http://") || url.startsWith("https://")
		? url
		: `https://${url}`;

export const getURL = () => {
	const url = process.env.NEXT_PUBLIC_SITE_URL;

	return url ? withProtocol(url) : `http://localhost:${process.env.PORT || 3000}`;
};
